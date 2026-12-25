// Accounts: the registers of the Master Accounts sheet, and everything the sheet works out from them
// (the green columns, To Do, Daily Bank Balance, Checks and the report tabs).
const db = require('./db');
const { REGISTERS, LISTS } = require('./acc-schema');
const { today: istToday } = require('./demands');

const books_ = require('./book'); // the request's books (Prime Realtors or Dream India Builders)
const n = (v) => (v == null || v === '' ? 0 : Number(v));
const r0 = (x) => Math.round(Number(x) || 0);
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const addDays = (iso, k) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
const monthStart = (iso) => iso.slice(0, 8) + '01';
const UNIT = /^[A-Z]{1,2}-\d{3,5}$/;
const fail = (status, message) => Object.assign(new Error(message), { status });
// A receipt whose cheque came back, or that never showed on the bank statement, is not money received.
// One rule for every report: NOT_RECEIVED / received() in JS, RECEIVED_SQL as a condition on acc_receipts.cheque_status.
const NOT_RECEIVED = ['Bounced', 'Not found on statement'];
const RECEIVED_SQL = "coalesce(cheque_status, '') not in ('Bounced', 'Not found on statement')";
// A cheque we issued that came back unpaid (Rafi Sir, 25 Dec 2026): the payment and the bank's credit that reverses it
// stay in the books, in the bank book and in Tally, both greyed, and neither is counted in the totals or cash flow, as a
// bounced receipt is not.
const COUNTED_R = `${RECEIVED_SQL} and coalesce(reverses, '') = ''`;
const COUNTED_P = "coalesce(returned_by, '') = ''";
const received = (status) => !NOT_RECEIVED.includes(status || '');
// A project's figures come from its own books only.
async function needBookProject(projectId) {
  if (!projectId) return projectId;
  const p = await db.one('select code, name from projects where id = $1', [projectId]);
  // each project has its own books now (Dream Aspire's since Nov 2026): the project asked for must be the one whose books are open
  if (!p || p.code !== require('./book').code()) throw fail(400, `These are ${require('./book').info().label || 'this project'}'s books, so ${p ? p.name : 'that project'} cannot be worked out from them. Pick ${p ? p.name : 'it'} at the top.`);
  return projectId;
}

// ---------- lists (the dropdowns) ----------
async function lists() {
  const banks = await db.q('select name from acc_banks where book = $1 and active order by name', [books_.cur()]);
  const daily = await db.q('select name from acc_daily_banks where book = $1 and active order by seq, name', [books_.cur()]);
  const heads = await db.q('select side, name from acc_heads where book = $1 and active order by name', [books_.cur()]);
  const payees = await db.q("select payee as name, count(*)::int as n from acc_payments where book = $1 and coalesce(payee, '') <> '' group by payee order by count(*) desc, payee limit 3000", [books_.cur()]);
  // debit notes, one per voucher: the party (the line debited the most) and the amount, for "Debit note adjusted" on Payments Out
  const dn = await db.q(`select distinct on (ref_id) ref_id, ledger, debit, txn_date from acc_journals where book = $1 and coalesce(vch_type, '') ~* '^debit\\s*note' and debit > 0
      order by ref_id, debit desc`, [books_.cur()]).catch(() => []);
  // invoice numbers already on Payments Out and PDCs, for "Debit note against invoice" (any vendor)
  const inv = await db.q(`select distinct x from (select bill_no as x from acc_payments where book = $1 union all select invoice_no from acc_pdc where book = $1) z where coalesce(x, '') <> '' order by x limit 5000`, [books_.cur()]).catch(() => []);
  const jl = await db.q("select ledger as name from acc_journals where book = $1 and coalesce(ledger, '') <> '' group by ledger order by count(*) desc, ledger limit 3000", [books_.cur()]).catch(() => []);
  return { ...LISTS, jledger: jl.map((x) => x.name), bank: banks.map((x) => x.name), dailyBank: daily.map((x) => x.name), receiptHead: heads.filter((h) => h.side === 'receipt').map((h) => h.name),
    paymentHead2: heads.filter((h) => h.side === 'payment').map((h) => h.name), payee: payees.map((p) => p.name),
    invoiceNo: inv.map((x) => x.x),
    debitNote: dn.map((x) => `${x.ref_id} · ${x.ledger} · ₹${Number(x.debit).toLocaleString('en-IN')} · ${String(x.txn_date instanceof Date ? x.txn_date.toISOString() : x.txn_date).slice(0, 10)}`) };
}

// ---------- one spelling for every head and bank (Rafi Sir, 10 Dec 2026) ----------
// A head or bank typed in any case, spacing, punctuation or with a small spelling slip ("FLAT-GST", "flat gst",
// "Recipts from customers") is the head on the list. Only a single clear match counts; anything else is left as typed.
const nameKey = (v) => String(v || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
function editDistance(a, b, cap) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); best = Math.min(best, cur[j]); }
    if (best > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length];
}
function canonical(allowed, v) {
  if (v == null || v === '' || !allowed || !allowed.length) return v;
  if (allowed.includes(v)) return v;
  const k = nameKey(v); if (!k) return v;
  const same = allowed.filter((a) => nameKey(a) === k);
  if (same.length === 1) return same[0];
  if (same.length > 1) return v;
  const cap = k.length < 6 ? 0 : k.length < 12 ? 1 : k.length < 25 ? 2 : 3;
  if (!cap) return v;
  let best = null, bestD = cap + 1, tie = false;
  for (const a of allowed) { const d = editDistance(k, nameKey(a), cap); if (d < bestD) { best = a; bestD = d; tie = false; } else if (d === bestD) tie = true; }
  return best && bestD <= cap && !tie ? best : v;
}
// heads already saved in another spelling are put to the one on the list (run by the checks and the night job)
async function normalizeHeads() {
  const L = await lists(); let fixed = 0;
  for (const [table, list] of [['acc_receipts', L.receiptHead], ['acc_payments', L.paymentHead2]]) {
    const used = await db.q(`select distinct head from ${table} where book = $1 and coalesce(head, '') <> ''`, [books_.cur()]);
    for (const { head } of used) {
      const c = canonical(list, head);
      if (c !== head) fixed += (await db.q(`update ${table} set head = $3 where book = $1 and head = $2 returning id`, [books_.cur(), head, c])).length;
    }
  }
  return { fixed };
}

// ---------- validating one row ----------
function cleanValue(c, v) {
  if (v === undefined) return undefined;
  if (v === null || String(v).trim() === '') return null;
  const s = String(v).trim();
  switch (c.type) {
    case 'date': if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw fail(400, `${c.label}: enter a date.`); return s;
    case 'money': case 'num': { const x = Number(s.replace(/[₹,\s]/g, '')); if (!Number.isFinite(x)) throw fail(400, `${c.label}: enter a number.`); return Math.round(x * 100) / 100; }
    case 'pct': { const x = Number(s.replace(/[%\s]/g, '')); if (!Number.isFinite(x) || x < 0 || x > 100) throw fail(400, `${c.label}: enter a percentage, e.g. 1% or 0.1%.`); return Math.round(x * 1e6) / 1e8; } // what is typed is always a percentage: 1 or 1% = 0.01
    default: return s.slice(0, c.type === 'long' ? 1000 : 300);
  }
}
async function cleanRow(regKey, data, { partial = false } = {}) {
  const reg = REGISTERS[regKey]; if (!reg) throw fail(400, 'Unknown register.');
  const L = await lists();
  const out = {};
  for (const c of reg.cols) {
    if (c.calc) continue;
    let v = cleanValue(c, data[c.key]);
    if (v === undefined) { if (!partial && c.required) throw fail(400, `${c.label} is required.`); continue; }
    if (v === null && c.required) throw fail(400, `${c.label} is required.`);
    if (v !== null && c.unit) { v = v.toUpperCase().replace(/\s/g, '').replace(/^DI-/, ''); if (!UNIT.test(v)) throw fail(400, `${c.label}: use the Wing-Number format, like A-1001.`); }
    if (v !== null && c.type === 'list' && !c.free) {
      const allowed = L[c.list] || [];
      v = canonical(allowed, v);
      if (allowed.length && !allowed.includes(v)) throw fail(400, `${c.label}: "${v}" is not on the list. ${['receiptHead', 'paymentHead2', 'bank', 'dailyBank'].includes(c.list) ? 'Pick one from the list. A new head is added by Head Accounts, Mrunali or Dixita: they can type it straight in. New banks are set up by Head Accounts.' : ''}`);
    }
    out[c.key] = v;
  }
  return out;
}

async function nextRef(t, reg) {
  if (!reg.prefix) return null;
  const w = reg.idWidth || 5;
  // max + 1 is safe only one at a time: the lock (held to the end of the caller's transaction) makes a second save wait
  await t.q('select pg_advisory_xact_lock(hashtext($1))', ['acc-ref:' + reg.table]);
  const r = await t.one(`select coalesce(max(nullif(regexp_replace(regexp_replace(ref_id, '/.*$', ''), '\\D', '', 'g'), '')::int), 0) as m from ${reg.table} where book = $1 and ref_id like $2`, [books_.cur(), reg.prefix + '%']);
  return reg.prefix + String(r.m + 1).padStart(w, '0');
}

// ---------- the green columns ----------
async function headMap() {
  const heads = await db.q('select * from acc_heads where book = $1', [books_.cur()]);
  // looked up in any spelling: H.payment['FLAT-GST'] finds "Flat - GST"
  const side = (sd) => {
    const m = Object.fromEntries(heads.filter((h) => h.side === sd).map((h) => [h.name, h])), names = Object.keys(m);
    return new Proxy(m, { get: (o, k) => (typeof k !== 'string' || k in o ? o[k] : o[canonical(names, k)]), has: (o, k) => (typeof k === 'string' && (k in o || canonical(names, k) in o)) });
  };
  return { payment: side('payment'), receipt: side('receipt') };
}
// A vendor's bill and what was paid on it (Rafi Sir, 23 Nov 2026):
//   Total bill (the invoice) = taxable value + GST;  TDS = taxable value × rate;  amount paid = total bill − TDS.
// The bank statement gives the amount paid, so with the TDS known the total bill is amount paid + TDS, and with the
// rate known the taxable value is TDS ÷ rate and the GST the rest. Only empty figures are worked out; typed ones stay.
const has_ = (v) => v != null && v !== '' && Number.isFinite(Number(v));
function billMath(data, before = {}) {
  const v = (k) => (has_(data[k]) ? Number(data[k]) : has_(before[k]) && !(k in data) ? Number(before[k]) : null);
  const set = (k, x) => { if (x == null || !Number.isFinite(x) || x < 0) return; if (!has_(data[k]) && !(has_(before[k]) && !(k in data))) data[k] = Math.round(x * 100) / 100; };
  const r2 = (x) => Math.round(x * 100) / 100;
  let tax = v('taxable_value'), gst = v('gst_on_bill'), tot = v('total_bill'), rate = v('tds_rate'), tds = v('tds_deducted'), amt = v('amount');
  if (tax != null && gst != null && tot == null) { set('total_bill', tax + gst); tot = v('total_bill'); }
  if (tax != null && rate != null && tds == null) { set('tds_deducted', Math.round(tax * rate)); tds = v('tds_deducted'); }
  if (tot == null && tds != null && amt != null && (tds > 0 || tax != null)) { set('total_bill', amt + tds); tot = v('total_bill'); }
  if (tot != null && tax == null && gst != null) { set('taxable_value', tot - gst); tax = v('taxable_value'); }
  if (tot != null && tax == null && rate > 0 && tds > 0) { const t0 = r2(tds / rate); if (t0 <= tot) { set('taxable_value', t0); tax = v('taxable_value'); } }
  if (tot != null && tax != null && gst == null) set('gst_on_bill', tot - tax);
  if (tot != null && tds != null) set('net_payable', tot - tds);
  return data;
}
// An expense head (marketing, ads, events, repairs, office and the like) needs no vendor invoice for a payment under
// ₹50,000: it may have been paid by card (Rafi Sir, 17 Dec 2026). The limit is per head (acc_heads.bill_exempt_below).
const needsBill = (head, amount) => {
  if (!head || !head.needs_bill) return false;
  const lim = Number(head.bill_exempt_below), a = Number(String(amount == null ? '' : amount).replace(/[,₹\s]/g, ''));
  return !(lim > 0 && Number.isFinite(a) && a !== 0 && Math.abs(a) < lim);
};
function billNeeds(p, head) {
  if (!needsBill(head, p.amount)) return '';
  const miss = [];
  if (!p.bill_date) miss.push('Bill date');
  // PAN and the challan only where TDS was deducted (24 Nov 2026: Facebook ads, tickets and card spends carry no TDS)
  const hasTds = n(p.tds_deducted) > 0;
  if (!p.vendor_pan && (hasTds || p.tds_deducted == null)) miss.push('PAN');
  if (!p.bill_no) miss.push('Bill no.');
  if (p.taxable_value == null) miss.push('Taxable value');
  if (p.total_bill == null) miss.push('Total bill (taxable value + GST)');
  if (p.gst_on_bill == null) miss.push('GST on bill (0 if none)');
  if (p.tds_deducted == null) miss.push('TDS deducted (0 if none)');
  if (!p.tds_challan && hasTds) miss.push('Challan no.');
  if (!p.tds_deposited_on && !/^na$/i.test(p.tds_challan || '') && n(p.tds_deducted) > 0) miss.push('TDS deposit date');
  const off = [];
  const N = (x) => Number(x) || 0;
  if (p.total_bill != null && p.taxable_value != null && p.gst_on_bill != null && Math.abs(N(p.taxable_value) + N(p.gst_on_bill) - N(p.total_bill)) > 1) off.push('total bill is not taxable value + GST');
  if (p.total_bill != null && p.tds_deducted != null && p.amount != null && !p.bill_ids && Math.abs(N(p.total_bill) - N(p.tds_deducted) - N(p.amount)) > 1) off.push('amount paid is not total bill − TDS (part payment? say so in Bill note)');
  const off2 = /part|advance|balance|instal/i.test(p.bill_note || '') ? off.filter((x) => !/amount paid/.test(x)) : off;
  return [miss.length ? 'Add: ' + miss.join(', ') : '', off2.length ? 'Check: ' + off2.join('; ') : ''].filter(Boolean).join('. ');
}
const rentYear = (date, given) => (given ? Number(given) : +date.slice(5, 7) >= 10 ? +date.slice(0, 4) + 1 : +date.slice(0, 4));

async function withCalc(regKey, rows) {
  const t = istToday();
  if (regKey === 'cancellations') return require('./cancellations').calc(rows);
  if (regKey === 'payments') { const H = await headMap(); for (const r of rows) r.needs = billNeeds(r, H.payment[r.head]); }
  // a debit note is shown with the Payment Out it was adjusted in (Mrunali, 30 Nov 2026: which invoice it was against)
  if (regKey === 'notes' && rows.length) {
    const ps = await db.q(`select ref_id, debit_note, coalesce(nullif(debit_note_invoice, ''), bill_no) as inv from acc_payments where book = $1 and coalesce(debit_note, '') <> ''`, [books_.cur()]);
    for (const r of rows) {
      const hit = ps.filter((p) => String(p.debit_note).split(' · ')[0] === r.ref_id);
      r.adjusted_in = hit.map((p) => `${p.ref_id}${p.inv ? ' (invoice ' + p.inv + ')' : ''}`).join(', ') || null;
    }
    // and the vendor's bill it is adjusted against (Bills & vendor ledger)
    const bl = await db.q(`select l.note_ref, coalesce(b.inv_no, b.vch_no) as inv, l.amount from acc_bill_links l join acc_vendor_bills b on b.id = l.bill_id where l.book = $1 and l.kind = 'note'`, [books_.cur()]).catch(() => []);
    for (const r of rows) { const h = bl.filter((l) => l.note_ref === r.ref_id); r.against_bill = h.map((l) => `bill ${l.inv} (₹${Number(l.amount).toLocaleString('en-IN')})`).join(', ') || null; }
  }
  if (regKey === 'pdc') {
    const PM = require('./pdc-math');
    for (const r of rows) { const c = PM.calc(r); r.invoice_total = c ? c.total : null; r.amount_check = PM.check(r); }
    for (const r of rows) { r.days = days(t, r.due_date); r.state = r.days < 0 ? 'Past due date' : r.days === 0 ? 'Due today' : r.days <= 7 ? 'Due this week' : 'Upcoming'; }
    // matched against the whole register, so a payment already taken by one cheque is not shown against another
    const all = await db.q('select * from acc_pdc where book = $1', [books_.cur()]);
    await pdcClearing(all);
    const by = new Map(all.map((x) => [x.id, x]));
    const K = ['cleared_date', 'cleared', 'tds_check', 'tds_flag', '_paid'];
    for (const r of rows) { const x = by.get(r.id); if (x) for (const k of [...K, 'cheque_total', 'cheque_lines']) r[k] = x[k]; if (!(r.cheque_lines > 1)) r.cheque_total = null; }
    const d10 = (v) => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : '');
    for (const r of rows) {
      if (r.cheque_status === 'Not issued yet') { r.state = 'Cheque not given yet'; continue; }
      if (['Cleared', 'Bounced', 'Cancelled'].includes(r.cheque_status) || r.cleared_date) { r.state = r.cheque_status === 'Bounced' || r.cheque_status === 'Cancelled' ? r.cheque_status : 'Cleared'; r.days = null; continue; }
      // the same cheque entered twice (by hand and again from Tally): another row, same amount and due date, already cleared
      const twin = all.find((x) => x.id !== r.id && !(chequeKey(x) && chequeKey(x) === chequeKey(r)) && Math.abs(n(x.amount) - n(r.amount)) <= 1 && d10(x.due_date) === d10(r.due_date) && (x.cheque_status === 'Cleared' || x.cleared_date));
      const same = !twin && chequeKey(r) && all.find((x) => x.id < r.id && chequeKey(x) === chequeKey(r) && String(x.invoice_no || '') === String(r.invoice_no || '') && Math.abs(n(x.amount) - n(r.amount)) <= 1);
      if (same) { r.state = 'Duplicate?'; r.cleared = `The same invoice under the same cheque is entered twice (row #${same.id}): delete this row or mark it Cancelled`; }
      if (twin) { r.state = 'Duplicate?'; r.cleared = `Looks like a second entry of a cheque already cleared (row ${twin.cheque_no || '#' + twin.id}): delete this row or mark it Cancelled`; }
    }
  }
  if (regKey === 'recon') for (const r of rows) {
    r.age = r.item_date ? days(r.item_date, t) : null;
    r.bucket = r.age == null ? '' : r.age <= 30 ? '0-30 days' : r.age <= 60 ? '31-60 days' : r.age <= 90 ? '61-90 days' : 'Over 90 days';
    const amt = Math.abs(n(r.amount));
    r.escalation = r.status === 'Resolved' ? '' : amt > 500000 || (r.age || 0) > 90 ? 'Management review' : amt > 100000 || (r.age || 0) > 60 ? 'Supervisor review' : '';
  }
  if (regKey === 'compliance') for (const r of rows) r.late = r.status === 'Pending' || !r.status ? Math.max(0, days(r.due_date, t)) || null : r.date_complied && r.date_complied > r.due_date ? days(r.due_date, r.date_complied) : null;
  if (regKey === 'rentLinks' || regKey === 'tenants') {
    const pays = Object.fromEntries((await db.q("select ref_id, txn_date, bank, description, amount from acc_payments where book = $1 and head = 'Tenant Rent'", [books_.cur()])).map((p) => [p.ref_id, p]));
    const links = regKey === 'rentLinks' ? rows : await db.q('select * from acc_rent_links where book = $1', [books_.cur()]);
    for (const l of links) {
      const p = pays[l.payment_ref];
      l.p_date = p ? p.txn_date : null; l.p_bank = p ? p.bank : null; l.p_desc = p ? p.description : null;
      l.counted = p ? (l.split_amount != null ? n(l.split_amount) : n(p.amount)) : 0;
      l.year_counted = p ? rentYear(p.txn_date, l.rent_year) : null;
    }
    if (regKey === 'tenants') {
      const year = +t.slice(0, 4);
      for (const r of rows) {
        const inc = n(r.yearly_increase);
        r.rent_2025 = r.rent_2025 != null && r.rent_2025 !== '' ? r0(r.rent_2025) : r0(n(r.monthly_rent) * n(r.months)); r.rent_2026 = r0(r.rent_2025 * (1 + inc)); r.rent_2027 = r0(r.rent_2026 * (1 + inc));
        const mine = links.filter((l) => Number(l.survey_no) === Number(r.survey_no));
        const paidIn = (y) => mine.filter((l) => l.year_counted === y).reduce((a, l) => a + l.counted, 0);
        r.paid_2025 = paidIn(2025); r.paid_2026 = paidIn(2026); r.paid_2027 = paidIn(2027);
        r.paid_total = mine.reduce((a, l) => a + l.counted, 0);
        r.due_to_date = (year >= 2025 ? r.rent_2025 : 0) + (year >= 2026 ? r.rent_2026 : 0) + (year >= 2027 ? r.rent_2027 : 0) + n(r.other_amount);
        r.balance = r0(r.due_to_date - r.paid_total);
        r.position = r.status && r.status !== 'Active' ? r.status : Math.abs(r.balance) <= 1 ? 'Paid in full' : r.balance < 0 ? 'Paid extra' : r.paid_total ? 'Short paid' : 'Not paid';
        r.n_payments = mine.filter((l) => l.counted).length;
      }
    }
  }
  return rows;
}

// Columns a register can be filtered and totalled by: its dropdown columns and the unit (plus the month, for totals).
const filterCols = (reg) => reg.cols.filter((c) => !c.calc && (c.type === 'list' || c.unit));
const BLANK = '(blank)';

// One register's rows narrowed the same way as list() (search, dates, tab filter and column filters): where + args.
function whereFor(regKey, { q = '', from, to, filter, match = {} } = {}) {
  const reg = REGISTERS[regKey]; if (!reg) throw fail(400, 'Unknown register.');
  const where = ['book = $1'], args = [books_.cur()];
  if (reg.base) where.push(reg.base); // a tab that shows part of a table (Journals / Debit & credit notes)
  const add = (sql, v) => { args.push(v); where.push(sql.replace('?', '$' + args.length)); };
  if (reg.dateKey && from) add(`${reg.dateKey} >= ?`, from);
  if (reg.dateKey && to) add(`${reg.dateKey} <= ?`, to);
  if (q) { const textCols = reg.cols.filter((c) => !c.calc && ['text', 'long', 'list'].includes(c.type)).map((c) => `coalesce(${c.key}, '')`); if (reg.prefix) textCols.push("coalesce(ref_id, '')"); add(`(${textCols.join(" || ' ' || ")}) ilike ?`, `%${q}%`); }
  const F = {
    noHead: "coalesce(head, '') = ''", noUnit: "coalesce(payment_head, '') <> '' and coalesce(unit_no, '') = '' and not (coalesce(head, '') ~* 'eoi' or coalesce(payer_name, '') ~* 'eoi' or coalesce(payer_type, '') ~* 'eoi' or coalesce(remark, '') ~* '\\meoi\\M')", bounced: "cheque_status = 'Bounced'", noPayee: "coalesce(payee, '') = ''",
    open: "coalesce(status, 'Open') <> 'Resolved'", notRefunded: "upper(coalesce(refund_status, '')) not like 'DONE%'", refundedRows: "upper(coalesce(refund_status, '')) like 'DONE%'", pending: "coalesce(status, 'Pending') = 'Pending'", customer: "coalesce(payment_head, '') <> ''",
    pdcPending: "coalesce(cheque_status, 'Issued') = 'Issued'", pdcCleared: "cheque_status = 'Cleared'", pdcBounced: "cheque_status in ('Bounced', 'Cancelled')",
    pdcNotIssued: "cheque_status = 'Not issued yet'", pdcPurchase: "pdc_type = 'Purchase' and coalesce(cheque_status, 'Issued') in ('Issued', 'Not issued yet')",
    pdcSra: "pdc_type = 'SRA' and coalesce(cheque_status, 'Issued') in ('Issued', 'Not issued yet')", pdcContractor: "pdc_type in ('Contractor', 'Other') and coalesce(cheque_status, 'Issued') in ('Issued', 'Not issued yet')",
  };
  if (filter && F[filter]) where.push(F[filter]);
  // column filters, e.g. {head: ['Salary', 'Rent']}: any of the values; "(blank)" is an empty cell
  const fc = filterCols(reg);
  for (const [k, vals] of Object.entries(match || {})) {
    const c = fc.find((x) => x.key === k); if (!c || !vals || !vals.length) continue;
    add(`coalesce(${c.unit ? 'upper(' + k + ')' : k}, '') = any(?)`, vals.map((v) => (v === BLANK ? '' : c.unit ? String(v).toUpperCase() : String(v))));
  }
  return { reg, where, args, F };
}

async function list(regKey, { q = '', from, to, filter, match = {}, limit = 200, offset = 0 } = {}) {
  if (regKey === 'pdc') await pdcSettle();
  const { reg, where, args } = whereFor(regKey, { q, from, to, filter, match });
  const order = reg.dateKey ? `${reg.dateKey} desc nulls last, id desc` : regKey === 'tenants' ? 'survey_no, id' : 'id desc';
  const amtCol = reg.cols.some((c) => c.key === 'amount' && !c.calc) ? 'amount' : regKey === 'cancellations' ? 'received' : null;
  // receipts: the total counts only money that came in; bounced cheques (and lines not found on the statement) are
  // shown beside it, not added (17 Nov 2026, Mrunali). The Bounced filter itself still totals the bounced cheques.
  const outRec = (regKey === 'receipts' && filter !== 'bounced') || regKey === 'payments';
  const CNT = regKey === 'payments' ? COUNTED_P : COUNTED_R;
  const total = await db.one(`select count(*)::int as n${amtCol ? `, coalesce(sum(${amtCol})${outRec ? ` filter (where ${CNT})` : ''}, 0) as amount` : ''}${outRec ? `, count(*) filter (where not (${CNT}))::int as xn, coalesce(sum(amount) filter (where not (${CNT})), 0) as xamt` : ''} from ${reg.table} where ${where.join(' and ')}`, args);
  let rows = await db.q(`select * from ${reg.table} where ${where.join(' and ')} order by ${order} limit ${Math.min(+limit || 200, 2000)} offset ${Math.max(+offset || 0, 0)}`, args);
  rows = await withCalc(regKey, rows);
  if (filter === 'needsBill') rows = rows.filter((r) => r.needs);
  if (['payments', 'receipts'].includes(regKey)) await splitInfo(reg, rows);
  if (regKey === 'payments') await jvOf(rows);
  if (regKey === 'journals') await paidBy(rows);
  return { rows, total: total.n, amount: total.amount != null ? n(total.amount) : null, ...(outRec && total.xn ? { notReceived: { n: total.xn, amount: n(total.xamt) } } : {}) };
}

// Journal vouchers linked to a payment out (acc_jv_links): each payment gets _jv = [{ ref, date, lines }], the lines
// being the journal's debits (what the money was for), so the list shows them under the payment.
async function jvLines(refs) {
  if (!refs.length) return {};
  const L = await db.q('select ref_id, txn_date, ledger, debit, credit, narration from acc_journals where book = $1 and ref_id = any($2) order by ref_id, id', [books_.cur(), refs]);
  const by = {};
  for (const l of L) (by[l.ref_id] ||= { ref: l.ref_id, date: l.txn_date, narration: l.narration, lines: [] }).lines.push({ ledger: l.ledger, debit: l.debit != null ? n(l.debit) : null, credit: l.credit != null ? n(l.credit) : null });
  return by;
}
async function jvOf(rows) {
  const refs = rows.map((r) => r.ref_id).filter(Boolean);
  if (!refs.length) return rows;
  const links = await db.q('select payment_ref, journal_ref from acc_jv_links where book = $1 and payment_ref = any($2) order by id', [books_.cur(), refs]).catch(() => []);
  if (!links.length) return rows;
  const J = await jvLines([...new Set(links.map((l) => l.journal_ref))]);
  for (const r of rows) { const js = links.filter((l) => l.payment_ref === r.ref_id).map((l) => J[l.journal_ref] || { ref: l.journal_ref, lines: [], missing: true }); if (js.length) r._jv = js; }
  return rows;
}
async function paidBy(rows) {
  const refs = [...new Set(rows.map((r) => r.ref_id).filter(Boolean))];
  if (!refs.length) return rows;
  const links = await db.q('select payment_ref, journal_ref from acc_jv_links where book = $1 and journal_ref = any($2)', [books_.cur(), refs]).catch(() => []);
  for (const r of rows) { const p = links.filter((l) => l.journal_ref === r.ref_id).map((l) => l.payment_ref); if (p.length) r._paidBy = p; }
  return rows;
}
// For one payment: the journals linked to it, and suggestions — journals that credit the payee's ledger (expenses
// someone paid first), dated up to the payment, not linked to another payment yet. An exact amount comes first.
async function jvSuggest(paymentId) {
  const p = await db.one('select id, ref_id, txn_date, amount, payee, head from acc_payments where id = $1 and book = $2', [paymentId, books_.cur()]);
  if (!p) return null;
  const links = await db.q('select journal_ref from acc_jv_links where book = $1 and payment_ref = $2 order by id', [books_.cur(), p.ref_id]);
  const linked = Object.values(await jvLines(links.map((l) => l.journal_ref)));
  const who = [p.payee, p.head].filter(Boolean);
  const cand = who.length ? await db.q(`select j.ref_id, min(j.txn_date) as txn_date, sum(coalesce(j.credit, 0)) as credit from acc_journals j
      where j.book = $1 and j.ledger = any($2) and coalesce(j.credit, 0) > 0 and j.txn_date <= $3::date + 7
        and not exists (select 1 from acc_jv_links l where l.book = j.book and l.journal_ref = j.ref_id)
      group by j.ref_id order by min(j.txn_date) desc limit 40`, [books_.cur(), who, p.txn_date]) : [];
  const J = await jvLines(cand.map((c) => c.ref_id));
  const amt = n(p.amount);
  const suggest = cand.map((c) => ({ ...J[c.ref_id], credit: n(c.credit), exact: Math.abs(n(c.credit) - amt) < 0.01 })).sort((a, b) => b.exact - a.exact);
  return { payment: { id: p.id, ref_id: p.ref_id, amount: amt, payee: p.payee, txn_date: p.txn_date }, linked, linkedTotal: linked.reduce((a, j) => a + j.lines.reduce((s, l) => s + (l.debit || 0), 0), 0), suggest };
}

// Split rows (<ref>/1, /2 …): each part gets _split = { base, part, n, total }, where total is the original payment
// (all its parts in the books, not only the ones the search shows), so the list can show it Tally style.
async function splitInfo(reg, rows) {
  const part = (r) => { const m = String(r.ref_id || '').match(/^(.+)\/(\d+)$/); return m ? { base: m[1], part: +m[2] } : null; };
  const bases = [...new Set(rows.map(part).filter(Boolean).map((x) => x.base))];
  if (!bases.length) return rows;
  const T = await db.q(`select regexp_replace(ref_id, '/\\d+$', '') as base, count(*)::int as n, coalesce(sum(amount), 0) as total from ${reg.table} where book = $1 and regexp_replace(ref_id, '/\\d+$', '') = any($2) and ref_id ~ '/\\d+$' group by 1`, [books_.cur(), bases]);
  const by = Object.fromEntries(T.map((t) => [t.base, t]));
  for (const r of rows) { const x = part(r); const t = x && by[x.base]; if (t && t.n > 1) r._split = { base: x.base, part: x.part, n: t.n, total: n(t.total) }; }
  return rows;
}

// The rows in Tally order for print and Excel: the original payment on one line ({ _head: true }), its parts under it.
function arrangeSplits(rows) {
  const groups = new Map();
  for (const r of rows) if (r._split) { if (!groups.has(r._split.base)) groups.set(r._split.base, []); groups.get(r._split.base).push(r); }
  const out = [], done = new Set();
  for (const r of rows) {
    if (!r._split) { out.push(r); continue; }
    const b = r._split.base; if (done.has(b)) continue; done.add(b);
    const parts = groups.get(b).sort((x, y) => x._split.part - y._split.part), same = (k) => (parts.every((p) => (p[k] || '') === (parts[0][k] || '')) ? parts[0][k] : '');
    out.push({ _head: true, ref_id: b, txn_date: parts[0].txn_date, bank: parts[0].bank, amount: r._split.total, head: same('head'), payee: same('payee'), payer_name: same('payer_name'), unit_no: same('unit_no'),
      reference: parts[0].reference, description: parts.map((p) => p.description).find(Boolean) || '', remark: `Split into ${r._split.n} parts${parts.length < r._split.n ? ` (${parts.length} shown)` : ''}`, _n: r._split.n, _shown: parts.length });
    out.push(...parts);
  }
  return out;
}

// Totals by one column (or by month) for the rows list() would show: "all payments by head" and the like.
async function groups(regKey, opts = {}, by) {
  const reg = REGISTERS[regKey]; if (!reg) throw fail(400, 'Unknown register.');
  const c = by === 'month' ? null : filterCols(reg).find((x) => x.key === by);
  if (by !== 'month' && !c) return null;
  if (by === 'month' && !reg.dateKey) return null;
  const { where, args } = whereFor(regKey, opts);
  const amtCol = reg.cols.some((x) => x.key === 'amount' && !x.calc) ? 'amount' : regKey === 'cancellations' ? 'received' : null;
  const key = by === 'month' ? `to_char(${reg.dateKey}, 'YYYY-MM')` : c.unit ? `upper(coalesce(${by}, ''))` : `coalesce(${by}, '')`;
  const sumA = amtCol ? `coalesce(sum(${amtCol})${regKey === 'receipts' && opts.filter !== 'bounced' ? ` filter (where ${COUNTED_R})` : regKey === 'payments' ? ` filter (where ${COUNTED_P})` : ''}, 0)` : null; // same as list(): cleared money only
  const rows = await db.q(`select ${key} as k, count(*)::int as n${amtCol ? `, ${sumA} as amount` : ''} from ${reg.table} where ${where.join(' and ')} group by 1 order by ${by === 'month' ? '1 desc' : amtCol ? '3 desc' : '2 desc'}`, args);
  const out = { by, label: by === 'month' ? 'Month' : c.label, rows: rows.map((r) => ({ name: r.k || BLANK, n: r.n, amount: r.amount != null ? n(r.amount) : null })) };
  // with dates chosen: each line also shows the project till date (same filters, no From date, up to today)
  if (by !== 'month' && (opts.from || opts.to)) {
    const T = whereFor(regKey, { ...opts, from: null, to: null });
    const all = await db.q(`select ${key} as k, count(*)::int as n${amtCol ? `, ${sumA} as amount` : ''} from ${reg.table} where ${T.where.join(' and ')} group by 1`, T.args);
    const M = new Map(all.map((r) => [r.k || BLANK, r]));
    for (const g of out.rows) { const t = M.get(g.name); g.tdN = t ? t.n : 0; g.tdAmount = t && t.amount != null ? n(t.amount) : 0; M.delete(g.name); }
    for (const [k, t] of M) out.rows.push({ name: k, n: 0, amount: 0, tdN: t.n, tdAmount: t.amount != null ? n(t.amount) : 0 }); // heads paid earlier but not in these dates
    out.tillDate = { n: all.reduce((a, r) => a + r.n, 0), amount: all.reduce((a, r) => a + n(r.amount), 0) };
  }
  return out;
}

// ---------- Daily Bank Balance ----------
async function balances(date) {
  const d = date || istToday();
  const banks = await db.q('select * from acc_daily_banks where book = $1 and active order by seq, id', [books_.cur()]);
  const ent = await db.q(`select bank, sum(coalesce(receipts, 0)) filter (where entry_date < $2) as r_before, sum(coalesce(payments, 0)) filter (where entry_date < $2) as p_before,
                                 sum(coalesce(receipts, 0)) filter (where entry_date = $2) as r_day, sum(coalesce(payments, 0)) filter (where entry_date = $2) as p_day, min(entry_date) as first, max(entry_date) as last
                            from acc_daily_entries e where book = $1 and entry_date <= $2 group by bank`, [books_.cur(), d]);
  const stated = await db.q('select distinct on (daily_bank_id) daily_bank_id, on_date, balance from acc_bank_stated where on_date <= $1 order by daily_bank_id, on_date desc', [d]);
  // For a bank read from its statement: the balance the statement shows at the end of the last day before the report
  // date, plus any entries after that day (normally none). That is the real opening; the books' running total from the
  // old sheet and Tally misses sweeps and transfers, so it drifts.
  const prev = await db.q(`select distinct on (s.daily_bank_id) s.daily_bank_id, s.on_date, s.balance,
      (select coalesce(sum(coalesce(e.receipts, 0)), 0) - coalesce(sum(coalesce(e.payments, 0)), 0) from acc_daily_entries e join acc_daily_banks b on b.id = s.daily_bank_id
        where e.book = $2 and e.bank = b.name and e.entry_date > s.on_date and e.entry_date < $1) as after
    from acc_bank_stated s where s.on_date < $1 order by s.daily_bank_id, s.on_date desc`, [d, books_.cur()]);
  const E = Object.fromEntries(ent.map((e) => [e.bank, e])), S = Object.fromEntries(stated.map((s) => [s.daily_bank_id, s])), P = Object.fromEntries(prev.map((p) => [p.daily_bank_id, p]));
  const rows = banks.map((b) => {
    const e = E[b.name] || {}, p = b.auto_from_statement ? P[b.id] : null;
    // Opening = the statement's balance (above), or else balance brought forward plus every entry before the report date.
    const opening = p ? n(p.balance) + n(p.after) : n(b.bf_balance) + n(e.r_before) - n(e.p_before);
    const closing = opening + n(e.r_day) - n(e.p_day);
    const s = S[b.id] && S[b.id].on_date === d ? S[b.id] : null;
    return { id: b.id, bank: b.name, account_no: b.account_no, grp: b.grp, opening, receipts: n(e.r_day), payments: n(e.p_day), closing,
      perBank: s ? n(s.balance) : null, difference: s ? Math.round((n(s.balance) - closing) * 100) / 100 : null, bf: n(b.bf_balance), bf_date: b.bf_date, auto: b.auto_from_statement, openingFrom: p ? String(p.on_date).slice(0, 10) : null,
      // the day this balance is good for: the latest bank statement for a bank read from statements, else the latest entry (25 Dec 2026)
      asOf: b.auto_from_statement ? (S[b.id] ? String(S[b.id].on_date).slice(0, 10) : null) : (e.last ? String(e.last).slice(0, 10) : (b.bf_date ? String(b.bf_date).slice(0, 10) : null)) };
  });
  const groups = [...new Set(rows.map((r) => r.grp))].map((g) => {
    const x = rows.filter((r) => r.grp === g), s = (k) => x.reduce((a, r) => a + (r[k] || 0), 0);
    return { grp: g, opening: s('opening'), receipts: s('receipts'), payments: s('payments'), closing: s('closing'), perBank: s('perBank'), bf: s('bf') };
  });
  const entries = await db.q('select * from acc_daily_entries where book = $1 order by entry_date desc, id desc limit 60', [books_.cur()]);
  return { date: d, rows, groups, entries, bfDate: banks.find((b) => b.bf_date)?.bf_date || null };
}

// ---------- To Do ----------
async function todo() {
  const t = istToday(), m0 = monthStart(t);
  const one = (sql, a = []) => db.one(sql, [books_.cur(), ...a]);
  const lastR = await one('select max(txn_date) as d from acc_receipts where book = $1'), lastP = await one('select max(txn_date) as d from acc_payments where book = $1');
  const lastD = await one('select max(entry_date) as d from acc_daily_entries where book = $1');
  const c = async (table, cond, a = []) => (await one(`select count(*)::int as n from ${table} where book = $1 and ${cond}`, a)).n;
  // the IDs behind a count, so the To-Do can name them (as the old dashboard did)
  const ids = async (table, cond, a = []) => (await db.q(`select ref_id from ${table} where book = $1 and ${cond} order by txn_date desc, id desc limit 40`, [books_.cur(), ...a])).map((x) => x.ref_id);
  const H = await headMap();
  const pays = await db.q('select * from acc_payments where book = $1', [books_.cur()]);
  const needBill = pays.map((p) => ({ ...p, needs: billNeeds(p, H.payment[p.head]) })).filter((p) => p.needs).sort((a, b) => (b.txn_date || '').localeCompare(a.txn_date || ''));
  const bal = await balances(t);
  const bankOff = bal.rows.filter((r) => r.difference != null && Math.abs(r.difference) > 1).length;
  const ch = await checks();
  const items = [
    { task: 'Days since the last receipt was entered', n: lastR.d ? days(lastR.d, t) : null, go: 'receipts', what: 'One row for every credit on the bank statement.', good: (x) => x <= 1 },
    { task: 'Days since the last payment was entered', n: lastP.d ? days(lastP.d, t) : null, go: 'payments', what: 'One row for every debit on the bank statement.', good: (x) => x <= 1 },
    { task: 'Days since the last Daily Bank Balance entry', n: lastD.d ? days(lastD.d, t) : null, go: 'balances', what: 'Add one row per bank for each day, then type the bank\'s balance in Balance per Bank.', good: (x) => x <= 1 },
    { task: `Receipts with no Cash Flow Head (since ${m0})`, n: await c('acc_receipts', "txn_date >= $2 and coalesce(head, '') = ''", [m0]), refs: await ids('acc_receipts', "txn_date >= $2 and coalesce(head, '') = ''", [m0]), go: 'receipts', filter: 'noHead', what: 'Pick the head from the list.' },
    { task: `Customer receipts with no Unit (since ${m0})`, n: await c('acc_receipts', "txn_date >= $2 and coalesce(payment_head, '') <> '' and coalesce(unit_no, '') = '' and not (coalesce(head, '') ~* 'eoi' or coalesce(payer_name, '') ~* 'eoi' or coalesce(payer_type, '') ~* 'eoi' or coalesce(remark, '') ~* '\\meoi\\M')", [m0]), refs: await ids('acc_receipts', "txn_date >= $2 and coalesce(payment_head, '') <> '' and coalesce(unit_no, '') = '' and not (coalesce(head, '') ~* 'eoi' or coalesce(payer_name, '') ~* 'eoi' or coalesce(payer_type, '') ~* 'eoi' or coalesce(remark, '') ~* '\\meoi\\M')", [m0]), go: 'receipts', filter: 'noUnit', what: 'Type the flat, like A-1001.' },
    { task: `Payments with no Cash Flow Head (since ${m0})`, n: await c('acc_payments', "txn_date >= $2 and coalesce(head, '') = ''", [m0]), refs: await ids('acc_payments', "txn_date >= $2 and coalesce(head, '') = ''", [m0]), go: 'payments', filter: 'noHead', what: 'Pick the head from the list.' },
    { task: `Payments with no Payee (since ${m0})`, n: await c('acc_payments', "txn_date >= $2 and coalesce(payee, '') = ''", [m0]), refs: await ids('acc_payments', "txn_date >= $2 and coalesce(payee, '') = ''", [m0]), go: 'payments', filter: 'noPayee', what: 'Pick or type who was paid.' },
    { task: 'Payments still needing bill details', n: needBill.length, refs: needBill.slice(0, 40).map((p) => p.ref_id), go: 'payments', filter: 'needsBill', what: 'Fill the bill columns on that payment.' },
    { task: 'Compliance items overdue', n: await c('acc_compliance', "coalesce(status, 'Pending') = 'Pending' and due_date < $2", [t]), go: 'compliance', filter: 'pending', what: 'If already filed or paid, set Status to Complied with the date and acknowledgement.' },
    { task: 'Compliance items due in the next 7 days', n: await c('acc_compliance', "coalesce(status, 'Pending') = 'Pending' and due_date between $2 and $3", [t, addDays(t, 7)]), go: 'compliance', filter: 'pending', what: 'Make sure these are filed or paid on time.' },
    { task: 'Bank items not yet matched', n: await c('acc_recon_items', "coalesce(status, 'Open') <> 'Resolved'"), go: 'recon', filter: 'open', what: 'Fill Owner, then Status and Resolution Note as each is cleared.' },
    { task: 'Banks whose balance does not agree', n: bankOff, go: 'balances', what: 'Difference must be blank or zero. Find the missing entry for that bank.' },
    { task: 'Checks not OK', n: ch.filter((x) => x.result === 'Check').length, go: 'checks', what: 'Read the line that says Check; fix the entry it points to.' },
    { task: 'Bank Auto Check: differences in the last run', n: await db.one("select jsonb_array_length(differences) + jsonb_array_length(tagging) as n from acc_stmt_runs where book = $1 and ok and trigger <> 'compare' order by run_at desc limit 1", [books_.cur()]).then((r) => (r ? r.n : null)).catch(() => null), go: 'bankauto', what: 'Statements are checked at 3:10 pm. Work through each difference and tag the new receipts.' },
    { task: 'PDC cheques due in the next 7 days', n: await c('acc_pdc', "coalesce(cheque_status, 'Issued') = 'Issued' and due_date between $2 and $3", [t, addDays(t, 7)]), go: 'pdc', what: 'Keep enough balance in that bank for each one.' },
  ].map((x) => ({ ...x, ok: x.n == null ? false : x.good ? x.good(x.n) : x.n === 0, good: undefined }));
  const comp = await db.q("select compliance, period, due_date from acc_compliance where book = $1 and coalesce(status, 'Pending') = 'Pending' and due_date <= $2 order by due_date limit 15", [books_.cur(), addDays(t, 7)]);
  return { today: t, items, compliance: comp.map((x) => ({ ...x, late: Math.max(0, days(x.due_date, t)) })), needBill: needBill.slice(0, 25).map((p) => ({ ref_id: p.ref_id, id: p.id, txn_date: p.txn_date, payee: p.payee, amount: n(p.amount), head: p.head, needs: p.needs })), balances: bal };
}

// ---------- money by unit, from the bank registers (the Bookings / Unit Receipts / GST / SDR tabs) ----------
async function unitMoney() {
  const rec = await db.q(`select unit_no, payment_head, payer_type, cheque_status, sum(amount) as amt, count(*)::int as k from acc_receipts
                           where book = $1 and coalesce(unit_no, '') <> '' and coalesce(payment_head, '') <> '' group by 1, 2, 3, 4`, [books_.cur()]);
  const pay = await db.q("select unit_no, head, sum(amount) as amt from acc_payments where book = $1 and coalesce(unit_no, '') <> '' group by 1, 2", [books_.cur()]);
  const tds = await db.q('select unit_no, sum(tds_amount) as amt from acc_tds_entries where book = $1 group by 1', [books_.cur()]);
  const M = {};
  const u = (k) => (M[k] ||= { av: 0, gst: 0, sdr: 0, unclassified: 0, other: 0, bounced: 0, notFound: 0, receipts: 0, sdrPaid: 0, refunds: 0, cp: 0, tds: 0 });
  for (const r of rec) {
    const x = u(r.unit_no);
    if (!received(r.cheque_status)) { if (r.cheque_status === 'Bounced') x.bounced += n(r.amt); else x.notFound += n(r.amt); continue; }
    x.receipts += r.k;
    if (r.payer_type === 'Other / earlier buyer') { x.other += n(r.amt); continue; }
    if (/^SDR refund/.test(r.payer_type || '')) { x.sdrPaid -= n(r.amt); continue; } // a double challan refunded: not a collection (23 Dec 2026)
    const h = { AV: 'av', GST: 'gst', SDR: 'sdr' }[r.payment_head] || 'unclassified'; x[h] += n(r.amt);
  }
  for (const p of pay) { const x = u(p.unit_no); if (p.head === 'SDR') x.sdrPaid += n(p.amt); else if (p.head === 'Flat - Cancelled Refunded') x.refunds += n(p.amt); else if (/commission/i.test(p.head || '')) x.cp += n(p.amt); }
  for (const t of tds) u(t.unit_no).tds += n(t.amt);
  return M;
}
async function unitsWithBookings(projectId) {
  await needBookProject(projectId);
  return db.q(`select u.unit_no, u.sheet_status, u.status as ustatus, b.id as booking_id, b.agreement_value, b.gst_rate, b.stamp_duty, b.registration_fee, b.registration_status, b.registration_date,
                      (select y.name from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = b.id and a.seq = 1) as applicant,
                      bb.received_av as crm_av, bb.received_gst as crm_gst, bb.received_sdr as crm_sdr, bb.received_tds as crm_tds
                 from units u join buildings bl on bl.id = u.building_id left join bookings b on b.unit_id = u.id and b.status = 'active' left join booking_balances bb on bb.booking_id = b.id
                where u.project_id = $1 and bl.kind <> 'rehab' order by u.unit_no`, [projectId]);
}

// ---------- Checks ----------
async function checks(projectId) {
  const out = [];
  const add = (check, figure, result, means, detail) => out.push({ check, figure, result, means, ...(detail && detail.length ? { detail } : {}) });
  // The breakdown behind a check (6 Nov 2026): one line per head / unit, with the number of entries, the amount and the IDs.
  // reg + col + value let the screen open that register filtered to exactly those entries.
  const breakdown = async (table, reg, col, cond, args = []) => (await db.q(`select ${col} as v, count(*)::int as k, coalesce(sum(amount), 0) as amt,
      to_json((array_agg(ref_id order by txn_date desc, id desc))[1:30]) as ids from ${table} where book = $1 and ${cond} group by 1 order by 3 desc`, [books_.cur(), ...args]))
    .map((x) => ({ label: x.v || '(blank)', count: x.k, amount: r0(x.amt), ids: (x.ids || []).filter(Boolean), reg, col, value: x.v || '' }));
  await normalizeHeads().catch(() => null);
  const H = await headMap();
  const usedR = await db.q("select distinct head from acc_receipts where book = $1 and coalesce(head, '') <> ''", [books_.cur()]);
  const usedP = await db.q("select distinct head from acc_payments where book = $1 and coalesce(head, '') <> ''", [books_.cur()]);
  const newR = usedR.map((x) => x.head).filter((h) => !H.receipt[h]), newP = usedP.map((x) => x.head).filter((h) => !H.payment[h]);
  add('Every receipt head used is on the head map (CA Settings)', newR.length, newR.length ? 'Check' : 'OK', newR.length ? 'Not on the head map: ' + newR.slice(0, 8).join(', ') + '. Fix: change the head on these entries to the right one, or add the head in CA Settings.' : 'All heads are set up.',
    newR.length ? await breakdown('acc_receipts', 'receipts', 'head', 'head = any($2)', [newR]) : null);
  add('Every payment head used is on the head map (CA Settings)', newP.length, newP.length ? 'Check' : 'OK', newP.length ? 'Not on the head map: ' + newP.slice(0, 8).join(', ') + '. Fix: change the head on these entries to the right one, or add the head in CA Settings.' : 'All heads are set up.',
    newP.length ? await breakdown('acc_payments', 'payments', 'head', 'head = any($2)', [newP]) : null);
  const bad = await db.one(`select count(*)::int as n from acc_receipts where book = $1 and coalesce(unit_no, '') <> '' and unit_no !~ '^[A-Z]{1,2}-[0-9]{3,5}$'`, [books_.cur()]);
  const badCond = "coalesce(unit_no, '') <> '' and unit_no !~ '^[A-Z]{1,2}-[0-9]{3,5}$'";
  add('Units are in Wing-Number format (A-1001)', bad.n, bad.n ? 'Check' : 'OK', 'No DI- prefix or spaces.', bad.n ? await breakdown('acc_receipts', 'receipts', 'unit_no', badCond) : null);
  const noUnit = await db.one(`select count(*)::int as n, coalesce(sum(amount), 0) as amt from acc_receipts where book = $1 and coalesce(payment_head, '') <> '' and coalesce(unit_no, '') = '' and not (coalesce(head, '') ~* 'eoi' or coalesce(payer_name, '') ~* 'eoi' or coalesce(payer_type, '') ~* 'eoi' or coalesce(remark, '') ~* '\\meoi\\M') and ${RECEIVED_SQL}`, [books_.cur()]);
  add('Customer receipts all carry a unit', noUnit.n, noUnit.n ? 'Check' : 'OK', noUnit.n ? `${noUnit.n} receipts (₹${r0(noUnit.amt).toLocaleString('en-IN')}) have a payment head but no unit. Fix: put the flat on each. EOI money (no flat yet) is not counted: give it an EOI head.` : '',
    noUnit.n ? (await breakdown('acc_receipts', 'receipts', 'payer_name', `coalesce(payment_head, '') <> '' and coalesce(unit_no, '') = '' and not (coalesce(head, '') ~* 'eoi' or coalesce(payer_name, '') ~* 'eoi' or coalesce(payer_type, '') ~* 'eoi' or coalesce(remark, '') ~* '\\meoi\\M') and ${RECEIVED_SQL}`)).map((x) => ({ ...x, col: null })) : null);
  if (projectId) {
    await needBookProject(projectId);
    const units = new Set((await db.q('select unit_no from units where project_id = $1', [projectId])).map((x) => x.unit_no));
    const notIn = (await db.q("select distinct unit_no from acc_receipts where book = $1 and coalesce(unit_no, '') <> ''", [books_.cur()])).map((x) => x.unit_no).filter((x) => !units.has(x));
    add('Every unit in Receipts exists in the ERP', notIn.length, notIn.length ? 'Check' : 'OK', notIn.length ? 'Units not in the ERP: ' + notIn.slice(0, 10).join(', ') : '',
      notIn.length ? await breakdown('acc_receipts', 'receipts', 'unit_no', 'unit_no = any($2)', [notIn]) : null);
    const M = await unitMoney();
    const bk = (await unitsWithBookings(projectId)).filter((x) => x.booking_id);
    const bankAv = bk.reduce((a, x) => a + ((M[x.unit_no] || {}).av || 0), 0), crmAv = bk.reduce((a, x) => a + n(x.crm_av), 0);
    add('CRM AV received (ERP customer ledgers) vs bank AV received from current buyers', Math.round(bankAv - crmAv), 'For review', `Bank ₹${r0(bankAv).toLocaleString('en-IN')} against CRM ₹${r0(crmAv).toLocaleString('en-IN')}. Not expected to be zero; explained unit by unit on the GST and Unit receipts reports.`);
  }
  const bal = await balances(istToday());
  for (const r of bal.rows.filter((x) => x.difference != null)) add(`Daily Bank Balance agrees with the bank: ${r.bank}`, r.difference, Math.abs(r.difference) <= 1 ? 'OK' : 'Check', 'Closing per entries against the balance the bank shows.');
  const pt = await pdcTdsIssues();
  add('TDS on PDC payments paid only after the cheque cleared', pt.length, pt.length ? 'Check' : 'OK', pt.length ? pt.slice(0, 4).map((r) => `${r.issued_to} ₹${r0(r.amount).toLocaleString('en-IN')}: ${r.tds_check}`).join('; ') : 'No TDS paid on a cheque that had not cleared.');
  // customer receipts too: the same reference, date, amount, payment head and flat twice is a double entry (a cheque split
  // into AV and GST rows has different heads or amounts, so it is not counted)
  const dupe = await db.q(`select reference, txn_date, amount, count(*)::int as k, json_agg(ref_id order by id) as ids from acc_receipts where book = $1 and coalesce(reference, '') <> '' and ${RECEIVED_SQL} group by reference, txn_date, amount, coalesce(payment_head, ''), coalesce(unit_no, '') having count(*) > 1 limit 20`, [books_.cur()]);
  add('No receipt entered twice (same reference, date and amount, not a split cheque)', dupe.length, dupe.length ? 'Check' : 'OK', dupe.length ? 'For example ' + dupe.slice(0, 3).map((x) => x.reference).join(', ') : '',
    dupe.map((x) => ({ label: `${x.reference} · ${String(x.txn_date instanceof Date ? x.txn_date.toISOString() : x.txn_date).slice(0, 10)}`, count: x.k, amount: r0(n(x.amount) * x.k), ids: (x.ids || []).filter(Boolean), reg: 'receipts', col: null, value: '' })));
  return out;
}

// ---------- PDC: cleared in the bank, and TDS not paid before it cleared ----------
// A cheque is cleared when Cheque Status says so (with Cleared On), or when its debit is found in Payments Out:
// the cheque number in the reference or description, or the same bank and amount from 5 days before the due date
// to 30 days after it. Each payment is matched to one cheque only.
// the cheque a row belongs to: its bank and number (rows without a number are each their own cheque)
const chequeKey = (r) => { const no = String(r.cheque_no || '').replace(/\D/g, '').replace(/^0+/, ''); return no.length >= 4 ? `${r.bank || ''}|${no}` : null; };
async function pdcClearing(rows) {
  if (!rows.length) return rows;
  const pays = await db.q("select id, ref_id, txn_date, bank, amount, reference, description from acc_payments where book = $1 and txn_date >= $2::date - 10 order by txn_date, id",
    [books_.cur(), rows.reduce((m, r) => (r.due_date && (!m || String(r.due_date) < m) ? String(r.due_date).slice(0, 10) : m), null) || '2000-01-01']);
  // one cheque split over several heads in Payments Out (P2627-1741/1 … /10): also matched as one debit, its total
  const parts = new Map();
  for (const p of pays) { const m = /^(.+)\/\d+$/.exec(p.ref_id || ''); if (m) { if (!parts.has(m[1])) parts.set(m[1], []); parts.get(m[1]).push(p); } }
  for (const [base, ps] of parts) if (ps.length > 1) pays.push({ ...ps[0], id: 'v:' + base, ref_id: base, amount: ps.reduce((a, x) => a + n(x.amount), 0), parts: ps.map((x) => x.id) });
  const used = new Set();
  const d10 = (v) => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : null);
  // one cheque that pays several invoices is several rows with the same cheque number: matched as one cheque (its total)
  const groups = new Map();
  for (const r of rows) { const k = chequeKey(r) || 'row:' + r.id; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const matchOf = new Map();
  for (const g of [...groups.values()].sort((a, b) => String(a[0].due_date).localeCompare(String(b[0].due_date)))) {
    const r = g[0];
    if (g.every((x) => x.cheque_status === 'Not issued yet')) { for (const x of g) matchOf.set(x.id, null); continue; }
    const amt = g.reduce((s, x) => s + n(x.amount), 0), due = d10(r.due_date), no = String(r.cheque_no || '').replace(/\D/g, '');
    const fit = (p) => !used.has(p.id) && !(p.parts || []).some((x) => used.has(x)) && Math.abs(n(p.amount) - amt) <= 1;
    let m = no.length >= 4 ? pays.find((p) => fit(p) && (String(p.reference || '') + ' ' + String(p.description || '')).replace(/\D+/g, ' ').split(' ').some((x) => x && x.endsWith(no))) : null;
    if (!m && due) m = pays.find((p) => fit(p) && (!r.bank || p.bank === r.bank) && days(due, d10(p.txn_date)) >= -5 && days(due, d10(p.txn_date)) <= 30);
    if (m) { used.add(m.id); for (const x of m.parts || []) used.add(x); const b = /^(.+)\/\d+$/.exec(m.ref_id || ''); if (b) used.add('v:' + b[1]); }
    for (const x of g) { matchOf.set(x.id, m || null); x.cheque_total = amt; x.cheque_lines = g.length; }
  }
  for (const r of rows) {
    const m = matchOf.get(r.id);
    r._paid = m ? { ref: m.ref_id || 'payment ' + m.id, date: d10(m.txn_date) } : null;
    const st = r.cheque_status || '';
    if (st === 'Not issued yet') { r.cleared_date = null; r.cleared = 'Cheque not given yet'; r.tds_check = n(r.tds_amount) ? 'Wait: the cheque is not given yet' : ''; r.tds_flag = false; continue; }
    r.cleared_date = st === 'Cleared' ? d10(r.cleared_on) || (m ? d10(m.txn_date) : null) : !st || st === 'Issued' ? (m ? d10(m.txn_date) : null) : null;
    r.cleared = st === 'Bounced' ? 'Bounced' : st === 'Cancelled' ? 'Cancelled' : r.cleared_date ? `Yes, ${r.cleared_date}${m ? ' (' + (m.ref_id || 'payment ' + m.id) + ')' : ''}` : st === 'Cleared' ? 'Yes (date not entered)' : 'Not yet';
    const tp = d10(r.tds_paid_on);
    r.tds_check = !tp ? (n(r.tds_amount) ? (r.cleared_date ? 'TDS to deposit now' : 'Wait: deposit TDS after the cheque clears') : '')
      : ['Bounced', 'Cancelled'].includes(st) ? `TDS paid but the cheque was ${st.toLowerCase()}: claim or adjust it`
      : !r.cleared_date ? (st === 'Cleared' ? 'OK' : 'TDS paid before the cheque cleared')
      : tp < r.cleared_date ? `TDS paid ${days(tp, r.cleared_date)} day(s) before the cheque cleared` : 'OK';
    r.tds_flag = /before the cheque|was (bounced|cancelled)/.test(r.tds_check);
  }
  return rows;
}
// A cheque whose debit is found in Payments Out is marked Cleared on the PDC row itself (Cleared On = the debit's
// date), so the PDC tab's "Pending" view shows only cheques still to clear, and no reminder goes out for it
// (26 Nov 2026, Mrunali). A status someone has set (Cleared, Bounced, Cancelled) is never changed.
async function pdcSettle(userId = null) {
  const all = await db.q('select * from acc_pdc where book = $1', [books_.cur()]);
  await pdcClearing(all);
  const done = all.filter((r) => (!r.cheque_status || r.cheque_status === 'Issued') && r._paid);
  if (done.length) await db.q(`update acc_pdc p set cheque_status = 'Cleared', cleared_on = x.d::date, updated_by = coalesce($2, p.updated_by), updated_at = now()
      from json_to_recordset($1::json) as x(id int, d text) where p.id = x.id and coalesce(p.cheque_status, 'Issued') = 'Issued'`,
    [JSON.stringify(done.map((r) => ({ id: r.id, d: r._paid.date }))), userId]);
  return done.map((r) => ({ id: r.id, issued_to: r.issued_to, amount: n(r.amount), cleared_on: r._paid.date, payment: r._paid.ref }));
}
async function pdcTdsIssues() {
  const rows = await db.q("select * from acc_pdc where book = $1 and (tds_paid_on is not null or coalesce(tds_amount, 0) > 0) order by due_date, id", [books_.cur()]);
  await pdcClearing(rows);
  return rows.filter((r) => r.tds_flag);
}

// ---------- reports ----------
const FY = (iso) => { const y = +iso.slice(0, 4), m = +iso.slice(5, 7); return m >= 4 ? y : y - 1; };
const monthsOfFy = (y) => Array.from({ length: 12 }, (_, i) => { const m = ((i + 3) % 12) + 1, yr = m >= 4 ? y : y + 1; return `${yr}-${String(m).padStart(2, '0')}`; });

async function report(name, opts = {}) {
  if (name === 'gst' || name === 'sdr') {
    const M = await unitMoney();
    const rows = (await unitsWithBookings(opts.projectId)).map((u) => {
      const m = M[u.unit_no] || {}, av = n(u.agreement_value), gstPay = Math.round(av * n(u.gst_rate || 5)) / 100;
      const base = { unit: u.unit_no, applicant: u.applicant || '', status: u.sheet_status || u.ustatus, av };
      if (name === 'gst') {
        const due = av ? (m.av || 0) * gstPay / av : 0, short = (due || 0) - (m.gst || 0);
        return { ...base, gstPayable: gstPay, avReceived: m.av || 0, gstDueOnReceived: Math.round(due), gstReceived: m.gst || 0, shortfall: Math.round(short), outstanding: Math.round(gstPay - (m.gst || 0)), crm: n(u.crm_gst),
          state: !av ? 'No booking value' : short > 100 ? 'GST short on received' : 'OK so far' };
      }
      if (name === 'sdr') {
        const payable = n(u.stamp_duty) + n(u.registration_fee), rec = m.sdr || 0, paid = m.sdrPaid || 0;
        return { ...base, registration: u.registration_status || (u.registration_date ? 'Done' : ''), stampDuty: n(u.stamp_duty), registrationFee: n(u.registration_fee), payable, received: rec, paidOut: paid,
          held: rec - paid, toCollect: payable - rec, crm: n(u.crm_sdr), state: !payable ? 'No SDR amount' : rec >= payable - 10 ? 'SDR fully received' : rec ? 'SDR part received' : 'SDR pending' };
      }
    });
    return { rows };
  }
  if (name === 'payees') {
    const H = await headMap();
    const pays = await db.q('select payee, head, amount, vendor_pan, vendor_gstin, total_bill, tds_deducted from acc_payments where book = $1', [books_.cur()]);
    const P = {};
    for (const p of pays) {
      const k = p.payee || '(no payee)', x = (P[k] ||= { payee: k, pan: '', gstin: '', heads: {}, n: 0, paid: 0, billed: 0, tds: 0 });
      x.n++; x.paid += n(p.amount); x.billed += n(p.total_bill); x.tds += n(p.tds_deducted); x.heads[p.head || ''] = (x.heads[p.head || ''] || 0) + 1;
      if (p.vendor_pan) x.pan = p.vendor_pan; if (p.vendor_gstin) x.gstin = p.vendor_gstin;
    }
    return { rows: Object.values(P).map((x) => { const usual = Object.entries(x.heads).sort((a, b) => b[1] - a[1])[0]?.[0] || '', h = H.payment[usual] || {};
      return { payee: x.payee, type: h.payee_type || '', pan: x.pan, gstin: x.gstin, tdsSection: h.tds_section || '', usualHead: usual, needsInvoice: h.needs_bill ? 'Yes' : 'No', n: x.n, paid: x.paid, billed: x.billed, tds: x.tds, balance: x.billed - x.paid - x.tds }; })
      .sort((a, b) => b.paid - a.paid) };
  }
  if (name === 'partners') {
    // Channel partner account: per CP firm, what the CRM says is owed and paid, against what the books show was paid
    // (Payments Out under a commission / brokerage head, matched by the CP's flats or by the firm's name).
    // CRM payments count once verified, as on the Channel partner ledger (lib/cp.js).
    if (!opts.projectId) return { rows: [], unmatched: { n: 0, amount: 0 } };
    await needBookProject(opts.projectId);
    const ruleRow = await db.one("select value from settings where key = 'brokerage_rule'");
    const R = { afterRegistration: true, minReceivedPct: 10, ...(ruleRow ? ruleRow.value : {}) };
    const bk = await db.q(`select b.id, u.unit_no, b.cp_name, b.brokerage, b.brokerage_released, b.agreement_value, b.registration_date, coalesce(bb.credit_av, 0) as received,
        coalesce((select sum(amount) from brokerage_entries e where e.booking_id = b.id and e.kind = 'bill' and e.cancelled_at is null), 0) as billed,
        coalesce((select sum(amount) from brokerage_entries e where e.booking_id = b.id and e.kind = 'payment' and e.cancelled_at is null and e.verified_at is not null), 0) as paid
      from bookings b join units u on u.id = b.unit_id left join booking_balances bb on bb.booking_id = b.id
      where u.project_id = $1 and b.status = 'active' and coalesce(b.cp_name, '') <> ''`, [opts.projectId]);
    const key = (x) => String(x || '').toLowerCase().replace(/\b(m\/s|pvt|private|ltd|limited|llp|realty|realtors?|properties|property|estate|consultants?|associates|and|&|the)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
    const F = {}, unitFirm = {};
    for (const b of bk) {
      const k = key(b.cp_name) || b.cp_name.toLowerCase();
      const f = (F[k] ||= { firm: b.cp_name.trim(), key: k, units: [], av: 0, received: 0, agreed: 0, billed: 0, paidCrm: 0, paidBooks: 0, tdsBooks: 0, dueNow: 0, nPayments: 0, lastPaid: null });
      if (b.cp_name.trim().length > f.firm.length) f.firm = b.cp_name.trim();
      f.units.push(b.unit_no); unitFirm[b.unit_no] = k;
      const amt = n(b.brokerage), paid = Math.max(n(b.paid), b.brokerage_released ? amt : 0);
      f.av += n(b.agreement_value); f.received += n(b.received); f.agreed += amt; f.billed += n(b.billed); f.paidCrm += paid;
      const pct = n(b.agreement_value) ? (n(b.received) / n(b.agreement_value)) * 100 : 0;
      if ((!R.afterRegistration || b.registration_date) && pct + 1e-9 >= n(R.minReceivedPct)) f.dueNow += Math.max(0, amt - paid);
    }
    const pays = await db.q("select ref_id, txn_date, payee, unit_no, amount, tds_deducted, head from acc_payments where book = $1 and (head ~* '(commission|brokerage|channel partner|\\mcp\\M)')", [books_.cur()]);
    const keys = Object.keys(F);
    const unmatched = { n: 0, amount: 0 };
    for (const p of pays) {
      let k = p.unit_no && unitFirm[String(p.unit_no).toUpperCase()];
      if (!k && p.payee) { const pk = key(p.payee); k = keys.find((x) => x && (pk === x || (x.length >= 4 && pk.includes(x)) || (pk.length >= 4 && x.includes(pk)))); }
      if (!k) { unmatched.n++; unmatched.amount += n(p.amount); continue; }
      const f = F[k]; f.paidBooks += n(p.amount); f.tdsBooks += n(p.tds_deducted); f.nPayments++;
      const d = p.txn_date ? String(p.txn_date instanceof Date ? p.txn_date.toISOString() : p.txn_date).slice(0, 10) : null;
      if (d && (!f.lastPaid || d > f.lastPaid)) f.lastPaid = d;
    }
    const rows = Object.values(F).map((f) => ({ firm: f.firm, flats: f.units.length, units: f.units.sort().join(', '), av: f.av, received: f.received, agreed: f.agreed, billed: f.billed,
      paidCrm: f.paidCrm, paidBooks: f.paidBooks, tdsBooks: f.tdsBooks, difference: f.paidBooks + f.tdsBooks - f.paidCrm, balance: Math.max(0, f.agreed - Math.max(f.paidCrm, f.paidBooks + f.tdsBooks)), dueNow: f.dueNow,
      nPayments: f.nPayments, lastPaid: f.lastPaid, state: Math.abs(f.paidBooks + f.tdsBooks - f.paidCrm) <= 1000 ? 'Agrees' : f.paidBooks + f.tdsBooks > f.paidCrm ? 'More paid in the books' : 'More paid in the CRM' }))
      .sort((a, b) => b.agreed - a.agreed);
    return { rows, unmatched, rule: R };
  }
  if (name === 'vendorBills') {
    const H = await headMap();
    const rows = (await db.q('select * from acc_payments where book = $1 order by txn_date desc, id desc', [books_.cur()])).filter((p) => needsBill(H.payment[p.head], p.amount))
      .map((p) => ({ ...p, needs: billNeeds(p, H.payment[p.head]), tdsSectionUsual: H.payment[p.head].tds_section, tdsRateUsual: H.payment[p.head].tds_rate }));
    return { rows };
  }
  // Payments by Head (the sheet's pivot): one row per cash flow head, one column per month, the total for the months
  // chosen and the project till date. Three blocks as on the sheet: receipts by cash flow head and customer receipts by
  // AV / GST / SDR (bounced cheques left out), and payments by cash flow head. Optional: one bank account only.
  if (name === 'byHead') {
    const span = await db.one(`select least((select min(txn_date) from acc_receipts where book = $1), (select min(txn_date) from acc_payments where book = $1)) as a,
                                      greatest((select max(txn_date) from acc_receipts where book = $1), (select max(txn_date) from acc_payments where book = $1)) as b`, [books_.cur()]);
    const ym = (d) => (d ? (d instanceof Date ? d.toISOString() : String(d)).slice(0, 7) : null);
    const first = ym(span.a) || istToday().slice(0, 7), last = ym(span.b) && ym(span.b) > istToday().slice(0, 7) ? ym(span.b) : istToday().slice(0, 7);
    const from = /^\d{4}-\d{2}$/.test(opts.from || '') ? opts.from : first, to = /^\d{4}-\d{2}$/.test(opts.to || '') ? opts.to : last;
    const months = []; for (let [y, m] = from.split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= to && months.length < 240; m === 12 ? (y++, m = 1) : m++) months.push(`${y}-${String(m).padStart(2, '0')}`);
    const bank = opts.bank || null;
    const block = async (table, col, extra) => {
      const rows = await db.q(`select coalesce(nullif(${col}, ''), '(no head)') as head, to_char(txn_date, 'YYYY-MM') as m, sum(amount) as amt from ${table}
                                where book = $1 and txn_date is not null ${extra} and ($2::text is null or bank = $2) group by 1, 2`, [books_.cur(), bank]);
      const H = {};
      for (const r of rows) {
        const x = (H[r.head] ||= { head: r.head, months: {}, total: 0, tillDate: 0 });
        x.tillDate += n(r.amt);
        if (r.m >= from && r.m <= to) { x.months[r.m] = (x.months[r.m] || 0) + n(r.amt); x.total += n(r.amt); }
      }
      const list = Object.values(H).sort((a, b) => b.total - a.total || b.tillDate - a.tillDate);
      const sum = { head: 'Total', months: Object.fromEntries(months.map((m) => [m, list.reduce((a, x) => a + (x.months[m] || 0), 0)])), total: list.reduce((a, x) => a + x.total, 0), tillDate: list.reduce((a, x) => a + x.tillDate, 0) };
      return { rows: list, total: sum };
    };
    const notBounced = "and coalesce(cheque_status, '') <> 'Bounced'";
    return { from, to, first, last, bank, months,
      receipts: await block('acc_receipts', 'head', notBounced),
      customer: await block('acc_receipts', 'payment_head', notBounced + " and coalesce(payment_head, '') <> ''"),
      payments: await block('acc_payments', 'head', '') };
  }
  if (name === 'register') {
    const y = opts.fy ? +opts.fy : FY(istToday()), months = monthsOfFy(y), head = opts.head || 'Salary';
    const rows = await db.q(`select coalesce(nullif(payee, ''), '(no payee)') as payee, max(vendor_pan) as pan, to_char(txn_date, 'YYYY-MM') as m, sum(amount) as amt from acc_payments
                              where book = $1 and head = $2 and txn_date between $3 and $4 group by 1, 3`, [books_.cur(), head, `${y}-04-01`, `${y + 1}-03-31`]);
    const P = {}; for (const r of rows) { const x = (P[r.payee] ||= { payee: r.payee, pan: r.pan || '', total: 0 }); x[r.m] = n(r.amt); x.total += n(r.amt); }
    return { head, fy: y, months, rows: Object.values(P).sort((a, b) => b.total - a.total) };
  }
  throw fail(400, 'Unknown report.');
}

// ---------- Tally: receipts and payments as Tally vouchers (XML for Import Data, and a CSV day book) ----------
// The same vouchers as the Tally link (lib/tally-feed.js): each with REMOTEID "DIERP-<ID>", so importing the file and
// the link both alter one voucher, never make two; rows brought in from Tally or the old sheet are left out (Tally has them);
// a cheque that did not come through goes only as a cancelled voucher, and only if Tally already has it.
async function tally(from, to, format) {
  const TF = require('./tally-feed');
  const s = await TF.settings();
  const all = TF.mapped(await TF.rows({ from, to, manual: true }), s.ledgerMap);
  if (format === 'csv') {
    const q = (v) => { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    return ['Date,Voucher Type,Voucher No,Remote ID,Action,Ledger,Bank Ledger,Amount,Narration',
      ...TF.json(all).map((v) => [v.date, v.type, v.id || '', v.remoteId, v.action, v.ledger, v.bankLedger, n(v.amount).toFixed(2), v.narration].map(q).join(','))].join('\n');
  }
  return TF.xml(all, s.company);
}

// ---------- Approved purchase bills, to pay from Payments Out ----------
// The Purchase flow keeps orders in the portal store (po:orders). Bills approved for payment (accounts_ok: by Management
// since 24 Nov 2026, after Accounts entered them) are offered
// on a new Payments Out row; saving the row marks the order Paid with the payment's reference.
async function approvedBills() {
  const kv = require('./portal/kv');
  let all = {}; try { all = await kv.hgetall('po:orders'); } catch { all = {}; }
  const heads = await db.q("select name, tds_section, tds_rate from acc_heads where book = $1 and side = 'payment' and active is not false", [books_.cur()]);
  const headFor = (m) => (heads.find((h) => new RegExp('\\b' + String(m || '').replace(/[^A-Za-z]/g, '') + '\\b', 'i').test(h.name)) || {}).name || '';
  return Object.entries(all || {}).map(([id, o]) => [id, o]).filter(([, o]) => o && o.status === 'accounts_ok').map(([id, o]) => {
    const amount = Number((o.accounts && o.accounts.payable) || (o.order && o.order.amount) || 0);
    // the bill Accounts entered (approved by Management), else the one entered with the order (older orders)
    const B = o.bill || {}, O = o.order || {};
    return { id: o.id || id, material: o.material, line: o.line, vendor: B.vendor || O.vendor || '', billNo: B.billNo || O.billNo || '', billDate: B.billDate || O.billDate || '',
      poNo: B.poNo || O.poNo || '', amount, gst: B.gst != null ? Number(B.gst) : null, head: headFor(o.material), approvedBy: o.accounts && o.accounts.by, approvedAt: o.accounts && o.accounts.at, payOn: (o.accounts && o.accounts.payOn) || null };
  }).sort((a, b) => String(a.payOn || '9999').localeCompare(String(b.payOn || '9999')) || String(a.approvedAt || '').localeCompare(String(b.approvedAt || '')));
}
// Before the Payments Out row is saved, inside the same transaction (t): the bill is locked, must be approved by
// Accounts and not paid yet, the one paying is not the one who approved it (the Admin excepted), and the amount is
// what was approved, or that less the TDS deducted on the row (₹1 either way for rounding).
const BILL_TOL = 1;
async function billToPay(t, poId, { amount, tds, user }) {
  const r = await t.one("select value from portal_kv where key = 'po:orders' and field = $1 for update", [String(poId || '')]);
  const o = r && r.value;
  if (!o) throw fail(404, 'That purchase bill was not found.');
  if (o.status === 'paid' || o.payment) throw fail(409, `That purchase bill is already paid${o.payment && o.payment.erpPayment ? ` (Payments Out ${o.payment.erpPayment})` : ''}.`);
  if (o.status !== 'accounts_ok' || !o.accounts) throw fail(409, 'That purchase bill is not approved for payment yet.');
  const me = String(user.username || '').toLowerCase();
  if (o.accounts.by && me && String(o.accounts.by).toLowerCase() === me && user.role !== 'admin') throw fail(403, 'You approved this bill for payment, so someone else in Accounts must pay it.');
  const payable = Number(o.accounts.payable || (o.order && o.order.amount) || 0);
  const a = Number(amount) || 0, d = Number(tds) || 0;
  if (!(a > 0)) throw fail(400, 'Enter the amount paid.');
  if (!(Math.abs(a - payable) <= BILL_TOL || (d > 0 && Math.abs(a + d - payable) <= BILL_TOL)))
    throw fail(400, `The bill was approved for ₹${payable.toLocaleString('en-IN')}${d > 0 ? ` (₹${(payable - d).toLocaleString('en-IN')} after the TDS of ₹${d.toLocaleString('en-IN')})` : ''}, but the amount here is ₹${a.toLocaleString('en-IN')}. Pay the approved amount, or ask Accounts to approve the bill again.`);
  return o;
}
async function markBillPaid(t, poId, o, { amount, ref, date, paymentId, user }) {
  const now = new Date().toISOString();
  o.payment = { amount: Number(amount), ref: ref || paymentId, date, by: user.username || user.name, at: now, erpPayment: paymentId };
  o.status = 'paid';
  o.history = [...(o.history || []), { at: now, by: user.username || user.name, did: 'Paid', note: `₹${amount}, ${ref || paymentId} (Payments Out ${paymentId} in the ERP)` }];
  o.updatedAt = now; o.updatedBy = user.username || user.name;
  await t.q("update portal_kv set value = $2, updated_at = now() where key = 'po:orders' and field = $1", [String(poId), JSON.stringify(o)]);
  return o;
}
// TDS section and rate for a payment head (set on the head in Accounts set-up / the CA settings).
async function headTds() {
  const rows = await db.q("select name, tds_section, tds_rate from acc_heads where book = $1 and side = 'payment' and tds_section is not null and tds_section <> ''", [books_.cur()]);
  return Object.fromEntries(rows.map((r) => [r.name, { sec: r.tds_section, rate: r.tds_rate == null ? null : Number(r.tds_rate) }]));
}

module.exports = { COUNTED_R, COUNTED_P, needsBill, canonical, nameKey, normalizeHeads, chequeKey, headMap, billMath, jvSuggest, arrangeSplits, splitInfo, NOT_RECEIVED, RECEIVED_SQL, received, needBookProject, approvedBills, billToPay, markBillPaid, headTds, pdcClearing, pdcSettle, pdcTdsIssues, lists, cleanRow, nextRef, list, groups, filterCols, withCalc, balances, todo, checks, report, tally, billNeeds, rentYear, headMap, unitMoney };
Object.defineProperty(module.exports, 'BOOK', { get: () => books_.cur(), enumerable: true });
