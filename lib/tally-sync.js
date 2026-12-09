// Sync with Tally (the ERP is live): brings Receipts, Payments Out and Journals in line with Tally's registers as they
// are now, without wiping the ERP. Upload the Receipt, Payment, Contra and Journal Registers for one period.
//
// For every Tally voucher in that period (rows <ref>, <ref>/1, /2 …, <ref>-1 …):
//   · the ERP already has it with the same date, bank and ledger amounts → left exactly as it is (heads, units, bill
//     details, splits staff made all stay);
//   · the ERP has it but it differs → its rows are replaced by Tally's; head, unit and bill details staff filled are
//     carried over to the new row for the same ledger;
//   · the ERP does not have it → added.
// Rows brought in from Tally earlier whose voucher is no longer in Tally are removed (Tally deleted or renumbered it).
// Entries made in the ERP (Payment ID PO…, Receipt ID BL…) are matched to Tally by their ID in the narration, or by
// bank, amount and a date within 3 days; ones Tally does not have yet are listed, never deleted.
// Journals in the period are replaced by Tally's. Dates after today are left alone (post-dated cheques).
const db = require('./db');
const tally = require('./tally-import');

const BOOK = 'signature';
const n = (v) => Number(v) || 0;
const r2 = (x) => Math.round(Number(x) * 100) / 100;
const iso = (d) => (d instanceof Date ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : String(d || '').slice(0, 10));
const VKEY = /^([RPC]\d{4}-[^-/.]+)/; // any voucher number: 1509, N2026102601, 15A … // the Tally voucher a row comes from
const vkey = (ref) => { const m = String(ref || '').match(VKEY); return m ? m[1] : null; };
const party = (side, r) => (side === 'payment' ? r.payee : r.payer_name) || r.head || '';
// what must agree for a voucher to count as the same: its date, and the amount per bank and ledger
const print = (side, rows) => {
  const m = {};
  for (const r of rows) { const k = `${iso(r.txn_date)}|${r.bank}|${party(side, r)}`; m[k] = r2((m[k] || 0) + n(r.amount)); }
  return Object.entries(m).filter(([, v]) => v).map(([k, v]) => `${k}|${v.toFixed(2)}`).sort().join('\n');
};
const SYS = new Set(['id', 'book', 'ref_id', 'txn_date', 'bank', 'description', 'reference', 'amount', 'remark', 'source', 'imported', 'created_by', 'created_at', 'updated_by', 'updated_at',
  'payee', 'payer_name', 'tally_at', 'tally_note', 'tally_pulled_at']);
const TABLE = { receipt: 'acc_receipts', payment: 'acc_payments' };
const PREFIX = { receipt: 'BL', payment: 'PO' };

function periodOf(p, today) {
  const ps = p.registers.map((r) => r.period).filter(Boolean);
  const dates = [...p.receipts, ...p.payments, ...p.journals].map((x) => x.txn_date).sort();
  let from = ps.length ? ps.map((x) => x.from).sort().pop() : dates[0];
  let to = ps.length ? ps.map((x) => x.to).sort()[0] : dates[dates.length - 1];
  if (to > today) to = today; // post-dated payments are PDCs, not Payments Out
  return { from, to, sameForAll: new Set(ps.map((x) => x.from + x.to)).size <= 1 && ps.length === p.registers.length };
}

// Works out what would change. t: a db (or transaction) handle.
async function plan(t, p, today) {
  const per = periodOf(p, today);
  if (!per.from || !per.to || per.from > per.to) throw Object.assign(new Error('The registers have no vouchers in one common period.'), { status: 400 });
  const out = { period: per, sides: {}, journals: {} };
  for (const side of ['receipt', 'payment']) {
    const target = (side === 'receipt' ? p.receipts : p.payments).filter((r) => r.txn_date >= per.from && r.txn_date <= per.to);
    const T = new Map(); for (const r of target) { const k = vkey(r.ref_id); (T.get(k) || T.set(k, []).get(k)).push(r); }
    // the period's rows, and any row of the same Tally vouchers dated outside it (Tally may have changed its date)
    const erp = await t.q(`select * from ${TABLE[side]} where book = $1 and (txn_date between $2 and $3 or substring(ref_id from '^[RPC][0-9]{4}-[^-/.]+') = any($4::text[])) order by id`, [BOOK, per.from, per.to, [...T.keys()]]);
    const E = new Map(), mine = [], erpOnly = [];
    // rows an earlier import brought in from Tally vouchers with no number (ID like R2627-): the numberless Tally
    // voucher of the same date, bank and amount, else Tally no longer has it
    const blank = (r) => /^[RPC]\d{4}-(?:$|[-/.])/.test(r.ref_id || '');
    const olds = await t.q(`select * from ${TABLE[side]} where book = $1 and ref_id ~ '^[RPC][0-9]{4}-($|[-/.])' order by id`, [BOOK]);
    for (const r of olds) if (!erp.some((x) => x.id === r.id)) erp.push(r);
    for (const r of erp.filter(blank)) {
      const k = [...T.keys()].find((v) => /-N\d{10}$/.test(v) && T.get(v)[0].txn_date === iso(r.txn_date) && Math.abs(r2(T.get(v).filter((x) => x.bank === r.bank).reduce((a, x) => a + n(x.amount), 0)) - r2(r.amount)) < 0.01 && !(E.get(v) || []).length);
      if (k) E.set(k, [r]); else E.set('blank:' + r.id, [r]);
    }
    for (const r of erp) {
      if (blank(r)) continue; const k = vkey(r.ref_id); if (k && (r.imported || r.source === 'Tally' || T.has(k))) (E.get(k) || E.set(k, []).get(k)).push(r); else mine.push(r); }
    // ERP entries Tally already has: by their ID in the narration, else by bank + amount + date (±3 days)
    const linked = new Map(); // voucher key → ERP rows
    const free = [...T.keys()].filter((k) => !E.has(k));
    for (const r of mine) {
      let k = r.ref_id ? free.find((v) => !linked.has(v) && T.get(v).some((x) => new RegExp(`\\b${r.ref_id.replace(/[^A-Za-z0-9]/g, '')}\\b`).test(String(x.description || '')))) : null;
      if (!k) {
        const c = free.filter((v) => !linked.has(v)).filter((v) => { const rows = T.get(v); const sum = r2(rows.filter((x) => x.bank === r.bank).reduce((a, x) => a + n(x.amount), 0));
          return Math.abs(sum - r2(r.amount)) < 0.01 && Math.abs((Date.parse(iso(r.txn_date)) - Date.parse(rows[0].txn_date)) / 864e5) <= 3; });
        // several Tally vouchers fit (two payments of the same amount that week): the nearest date, then the same party
        // (17 Nov 2026: picking none made the voucher come in a second time beside the ERP's row)
        const dd = (v) => Math.abs((Date.parse(iso(r.txn_date)) - Date.parse(T.get(v)[0].txn_date)) / 864e5);
        const same = (v) => (party(side, r) && T.get(v).some((x) => party(side, x).toLowerCase() === party(side, r).toLowerCase()) ? 0 : 1);
        if (c.length) k = c.sort((a, b) => dd(a) - dd(b) || same(a) - same(b))[0];
      }
      if (k) linked.set(k, [r]); else erpOnly.push(r);
    }
    // An ERP row (bank statement or entered by hand) for a payment Tally's voucher had already brought in on its own:
    // the same bank line twice. Matched one to one (same bank and amount, within 3 days, nearest first); on apply the
    // ERP row's filled details go onto the Tally row and the ERP row is removed. Split rows (…/1, /2) are left listed.
    const twins = [], twinned = new Set();
    for (const r of erpOnly.slice()) {
      if (/\/\d+$/.test(r.ref_id || '')) continue;
      const dd = (x) => Math.abs((Date.parse(iso(r.txn_date)) - Date.parse(iso(x.txn_date))) / 864e5);
      const c = [...E.entries()].filter(([v]) => T.has(v)).flatMap(([v, rows]) => rows.map((x) => ({ v, x })))
        .filter(({ x }) => !twinned.has(x.id) && x.bank === r.bank && Math.abs(r2(x.amount) - r2(r.amount)) < 0.01 && dd(x) <= 3)
        .sort((a, b) => dd(a.x) - dd(b.x));
      if (!c.length) continue;
      twinned.add(c[0].x.id); twins.push({ k: c[0].v, erp: r, tally: c[0].x }); erpOnly.splice(erpOnly.indexOf(r), 1);
    }
    // The same for an ERP entry split into parts (…/1, /2: a jodi receipt, a salary file, a TDS challan) whose voucher
    // Tally has, split the same way or as one entry (9 Dec 2026: 45 parts stayed beside Tally's vouchers and were
    // counted twice). The parts together must equal Tally's voucher on that bank, within 3 days; each part goes onto
    // Tally's row for the same flat and amount, or onto Tally's single row when Tally has it as one entry.
    const parts = new Map();
    for (const r of erpOnly) { const g = String(r.ref_id || '').match(/^(.+)\/\d+$/); if (g) (parts.get(g[1]) || parts.set(g[1], []).get(g[1])).push(r); }
    const usedV = new Set(twins.map((y) => y.k));
    for (const [, rs] of parts) {
      if (new Set(rs.map((r) => r.bank)).size !== 1) continue;
      const bank = rs[0].bank, sum = r2(rs.reduce((a, r) => a + n(r.amount), 0)), d0 = iso(rs[0].txn_date);
      const dd = (v) => Math.abs((Date.parse(d0) - Date.parse(T.get(v)[0].txn_date)) / 864e5);
      const c = [...T.keys()].filter((v) => !usedV.has(v) && !linked.has(v) && dd(v) <= 3
        && Math.abs(r2(T.get(v).filter((x) => x.bank === bank).reduce((a, x) => a + n(x.amount), 0)) - sum) < 0.01).sort((a, b) => dd(a) - dd(b));
      if (!c.length) continue;
      const v = c[0], trs = T.get(v).filter((x) => x.bank === bank), taken = new Set();
      usedV.add(v);
      for (const r of rs) {
        const fits = trs.filter((x) => !taken.has(x.ref_id) && Math.abs(r2(x.amount) - r2(r.amount)) < 0.01);
        const pick = fits.find((x) => r.unit_no && x.unit_no && r.unit_no === x.unit_no) || fits.find((x) => party(side, x).toLowerCase() === party(side, r).toLowerCase()) || fits[0];
        const x = trs.length === rs.length && pick ? pick : (pick || trs[0]);
        if (trs.length === rs.length && pick) taken.add(pick.ref_id);
        twins.push({ k: v, erp: r, tally: x }); erpOnly.splice(erpOnly.indexOf(r), 1);
      }
    }
    const s = { same: 0, replace: [], add: [], remove: [], linkedSame: 0, linkedReplace: [], linked: [], erpOnly, twins };
    for (const [k, rows] of T) {
      const have = E.get(k) || linked.get(k);
      if (!have) { s.add.push({ k, rows }); continue; }
      if (print(side, have) === print(side, rows)) { if (E.has(k)) s.same++; else { s.linkedSame++; s.linked.push({ k, rows, old: have }); } continue; }
      (E.has(k) ? s.replace : s.linkedReplace).push({ k, rows, old: have });
    }
    for (const [k, rows] of E) if (!T.has(k)) s.remove.push({ k, old: rows });
    out.sides[side] = s;
  }
  // only the journal rows these registers cover: without the Debit Note Register the debit notes stay as they are
  const scope = tally.journalScope(p.registers);
  const jOld = await t.one(`select count(*)::int as n, count(distinct ref_id)::int as v from acc_journals where book = $1 and txn_date between $2 and $3 and ${scope}`, [BOOK, per.from, per.to]);
  const jNew = p.journals.filter((j) => j.txn_date >= per.from && j.txn_date <= per.to);
  out.journals = { old: jOld.v, now: new Set(jNew.map((j) => j.ref_id)).size, lines: jNew.length, rows: jNew, scope };
  return out;
}

const brief = (side, x) => ({ voucher: x.k, date: iso((x.rows || x.old)[0].txn_date), tally: x.rows ? r2(x.rows.reduce((a, r) => a + n(r.amount), 0)) : null, erp: x.old ? r2(x.old.reduce((a, r) => a + n(r.amount), 0)) : null,
  ledgers: [...new Set((x.rows || x.old).map((r) => party(side, r)))].slice(0, 4).join('; '), erpIds: x.old ? x.old.map((r) => r.ref_id).join(', ') : '' });
function summary(pl) {
  const s = {}; for (const side of ['receipt', 'payment']) {
    const x = pl.sides[side];
    s[side] = { same: x.same + x.linkedSame, replace: x.replace.length + x.linkedReplace.length, add: x.add.length, remove: x.remove.length, erpOnly: x.erpOnly.length,
      changes: [...x.replace, ...x.linkedReplace].map((y) => ({ what: 'Different in the ERP: replaced by Tally', ...brief(side, y) }))
        .concat(x.add.map((y) => ({ what: 'In Tally, not in the ERP: added', ...brief(side, y) })))
        .concat(x.remove.map((y) => ({ what: 'Not in Tally any more: removed from the ERP', ...brief(side, y) }))).slice(0, 400),
      twins: (x.twins || []).map((y) => ({ erp: y.erp.ref_id, tally: y.tally.ref_id, date: iso(y.tally.txn_date), bank: y.tally.bank, amount: n(y.tally.amount), who: party(side, y.tally) || party(side, y.erp) })),
      erpOnlyRows: x.erpOnly.map((r) => ({ id: r.ref_id, date: iso(r.txn_date), bank: r.bank, amount: n(r.amount), who: party(side, r), source: r.source })).slice(0, 200) };
  }
  return { period: pl.period, receipts: s.receipt, payments: s.payment, journals: { before: pl.journals.old, now: pl.journals.now, lines: pl.journals.lines } };
}

async function apply(t, pl, { user }) {
  const done = { removed: 0, added: 0, replaced: 0, carried: 0 };
  for (const side of ['receipt', 'payment']) {
    const x = pl.sides[side], table = TABLE[side];
    const cols = (await t.q(`select column_name as c from information_schema.columns where table_name = $1`, [table])).map((r) => r.c);
    const ins = async (r) => {
      const clash = await t.one(`select ref_id, txn_date, amount from ${table} where book = $1 and ref_id = $2`, [BOOK, r.ref_id]);
      if (clash) throw Object.assign(new Error(`${side === 'payment' ? 'Payment' : 'Receipt'} ID ${r.ref_id} is already in the ERP (${iso(clash.txn_date)}, ₹${n(clash.amount).toLocaleString('en-IN')}) and is not the same Tally voucher. Nothing was changed. Send this message to the ERP team.`), { status: 409 });
      const keys = Object.keys(r).filter((k) => cols.includes(k) && !['id', 'book', 'imported', 'created_by', 'created_at'].includes(k) && r[k] !== undefined);
      await t.q(`insert into ${table} (book, imported, created_by, ${keys.join(', ')}) values ($1, true, $2, ${keys.map((_, i) => '$' + (i + 3)).join(', ')})`, [BOOK, user.id, ...keys.map((k) => r[k])]);
    };
    const drop = async (rows) => { if (rows.length) await t.q(`delete from ${table} where id = any($1::int[])`, [rows.map((r) => r.id)]); done.removed += rows.length; };
    for (const y of x.remove) await drop(y.old);
    // the ERP's own entries Tally has: Tally's date, bank and amount, the ERP's ID kept; marked as in Tally so the Tally
    // link never sends them again (that would make a second voucher)
    const vno = (y) => `In Tally as ${side === 'payment' ? 'Payment' : 'Receipt'} ${y.k.split('-')[1]}`;
    for (const y of x.linked) await t.q(`update ${table} set tally_at = coalesce(tally_at, now()), tally_note = $2 where id = $1`, [y.old[0].id, vno(y)]);
    for (const y of x.linkedReplace.filter((z) => z.old.length === 1 && z.rows.length === 1)) {
      const r = y.rows[0];
      await t.q(`update ${table} set txn_date = $2, bank = $3, amount = $4, ${side === 'payment' ? 'payee' : 'payer_name'} = $5, tally_at = now(), tally_note = $6, updated_by = $7, updated_at = now() where id = $1`,
        [y.old[0].id, r.txn_date, r.bank, r.amount, side === 'payment' ? r.payee : r.payer_name, vno(y), user.id]);
      done.replaced++;
    }
    for (const y of [...x.replace, ...x.linkedReplace.filter((z) => !(z.old.length === 1 && z.rows.length === 1))]) {
      await drop(y.old); done.removed -= y.old.length;
      const used = new Set();
      for (const r of y.rows) {
        // what staff filled on the old row for the same ledger stays (head, unit, bill and TDS details, cheque status…)
        const o = y.old.find((z) => !used.has(z.id) && party(side, z) === party(side, r));
        const row = { ...r, source: 'Tally' };
        if (o) { used.add(o.id); for (const c of cols) if (!SYS.has(c) && o[c] != null && o[c] !== '') row[c] = o[c]; done.carried++; }
        await ins(row);
      }
      done.replaced++;
    }
    for (const y of x.add) { for (const r of y.rows) await ins({ ...r, source: 'Tally' }); done.added++; }
    // the same payment entered twice (an ERP row and Tally's): one row stays, Tally's, with what staff filled on the other
    done.merged = done.merged || 0;
    for (const y of x.twins || []) {
      const e = await t.one(`select * from ${table} where id = $1`, [y.erp.id]);
      // the Tally row may have just been replaced (a new id): found again by its ID
      const tr = await t.one(`select * from ${table} where book = $1 and ref_id = $2`, [BOOK, y.tally.ref_id]);
      if (!e || !tr) continue;
      const set = cols.filter((c) => !SYS.has(c) && e[c] != null && e[c] !== '' && (tr[c] == null || tr[c] === ''));
      await t.q(`update ${table} set ${[...set.map((c, i) => `${c} = $${i + 3}`), `remark = concat_ws(' ', nullif(remark, ''), $2::text)`].join(', ')}, updated_by = ${'$' + (set.length + 3)}, updated_at = now() where id = $1`,
        [tr.id, `Was also in the ERP as ${e.ref_id} (merged by Sync with Tally).`, ...set.map((c) => e[c]), user.id]);
      // a buyer's receipt linked to the ERP's bank line now points at Tally's row
      if (side === 'receipt') await t.q('update receipts set bank_acc_id = $2, bank_ref = $3 where bank_acc_id = $1', [e.id, tr.id, tr.ref_id]);
      if (side === 'payment') {
        await t.q('update acc_bill_links set payment_id = $2 where payment_id = $1 and not exists (select 1 from acc_bill_links z where z.payment_id = $2 and z.bill_id = acc_bill_links.bill_id)', [e.id, tr.id]);
        await t.q('update acc_jv_links set payment_ref = $3 where book = $1 and payment_ref = $2 and not exists (select 1 from acc_jv_links z where z.book = $1 and z.payment_ref = $3 and z.journal_ref = acc_jv_links.journal_ref)', [BOOK, e.ref_id, tr.ref_id]);
        await t.q('update acc_rent_links set payment_ref = $3 where book = $1 and payment_ref = $2', [BOOK, e.ref_id, tr.ref_id]);
        await t.q(`update portal_kv set value = jsonb_set(value, '{payment,erpPayment}', to_jsonb($2::text)), updated_at = now() where key = 'po:orders' and value->'payment'->>'erpPayment' = $1`, [e.ref_id, tr.ref_id]);
      }
      await t.q(`delete from ${table} where id = $1`, [e.id]);
      await t.q(`insert into audit_log (user_id, action, entity, entity_id, before, after) values ($1, 'tally-merge', $2, $3, $4, $5)`, [user.id, table, tr.id, JSON.stringify(e), JSON.stringify({ kept: tr.ref_id, removed: e.ref_id, filled: set })]);
      done.merged++;
    }
  }
  // journals in the period: exactly Tally's
  const per = pl.period;
  done.journalsRemoved = (await t.q(`delete from acc_journals where book = $1 and txn_date between $2 and $3 and ${pl.journals.scope || 'true'} returning 1 as x`, [BOOK, per.from, per.to])).length;
  await tally.insJournals(t, pl.journals.rows, user);
  done.journalLines = pl.journals.rows.length;
  // heads Tally uses that the ERP does not list yet
  // bounced cheques: Tally's cheque return paired with the receipt it reverses (lib/tally-bounce.js)
  done.bounces = (await require('./tally-bounce').run(t)).paired;
  for (const side of ['receipt', 'payment']) {
    const heads = new Set([...pl.sides[side].add, ...pl.sides[side].replace, ...pl.sides[side].linkedReplace].flatMap((y) => y.rows.map((r) => r.head)).filter(Boolean));
    for (const h of heads) await t.q("insert into acc_heads (book, side, name, note) values ($1, $2, $3, 'From Tally') on conflict (book, side, name) do nothing", [BOOK, side, h]);
  }
  return done;
}

// Every ledger: Tally's debit and credit for the period against the ERP's (Payments Out by payee, Receipts by payer,
// Journals by ledger). Bank and cash ledgers are left out (they are the other side of every row).
async function ledgers(t, p, per) {
  const T = {};
  const add = (m, k, dr, cr) => { const x = (m[k] ||= { ledger: k, dr: 0, cr: 0 }); x.dr = r2(x.dr + dr); x.cr = r2(x.cr + cr); };
  for (const r of p.payments) if (r.txn_date >= per.from && r.txn_date <= per.to && r.head !== 'Internal transfer') add(T, r.payee || r.head, n(r.amount) > 0 ? n(r.amount) : 0, n(r.amount) < 0 ? -n(r.amount) : 0);
  for (const r of p.receipts) if (r.txn_date >= per.from && r.txn_date <= per.to && r.head !== 'Internal transfer') add(T, r.payer_name || r.head, n(r.amount) < 0 ? -n(r.amount) : 0, n(r.amount) > 0 ? n(r.amount) : 0);
  for (const j of p.journals) if (j.txn_date >= per.from && j.txn_date <= per.to) add(T, j.ledger, n(j.debit), n(j.credit));
  const E = {};
  for (const r of await t.q(`select coalesce(nullif(payee, ''), head) as k, sum(greatest(amount, 0)) as dr, sum(greatest(-amount, 0)) as cr from acc_payments where book = $1 and txn_date between $2 and $3 and coalesce(head, '') <> 'Internal transfer' group by 1`, [BOOK, per.from, per.to])) add(E, r.k, n(r.dr), n(r.cr));
  for (const r of await t.q(`select coalesce(nullif(payer_name, ''), head) as k, sum(greatest(-amount, 0)) as dr, sum(greatest(amount, 0)) as cr from acc_receipts where book = $1 and txn_date between $2 and $3 and coalesce(head, '') <> 'Internal transfer' group by 1`, [BOOK, per.from, per.to])) add(E, r.k, n(r.dr), n(r.cr));
  for (const r of await t.q(`select ledger as k, sum(coalesce(debit, 0)) as dr, sum(coalesce(credit, 0)) as cr from acc_journals where book = $1 and txn_date between $2 and $3 and ${tally.journalScope(p.registers)} group by 1`, [BOOK, per.from, per.to])) add(E, r.k, n(r.dr), n(r.cr));
  const keys = [...new Set([...Object.keys(T), ...Object.keys(E)])].filter(Boolean);
  const rows = keys.map((k) => { const a = T[k] || { dr: 0, cr: 0 }, b = E[k] || { dr: 0, cr: 0 }; return { ledger: k, tallyDr: a.dr, tallyCr: a.cr, erpDr: b.dr, erpCr: b.cr, diff: r2((b.dr - b.cr) - (a.dr - a.cr)) }; })
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff) || x.ledger.localeCompare(y.ledger));
  return { period: per, ledgers: rows.length, matching: rows.filter((r) => Math.abs(r.diff) < 0.01).length, different: rows.filter((r) => Math.abs(r.diff) >= 0.01) };
}

module.exports = { plan, apply, summary, ledgers, periodOf, vkey, print };
