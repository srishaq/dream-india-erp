// The ERP–Tally link from inside TallyPrime (9 Dec 2026). Prime Realtors' Tally runs on RDP Tally Cloud's shared server,
// opened as a locked RemoteApp: nothing can be installed there, so the link is a TDL add-on loaded in TallyPrime itself.
// Its "Sync with ERP" button (Gateway of Tally) does, in order:
//   1. sends Tally's vouchers of the last 45 days to the ERP (POST /api/tally?what=daybook): the ERP lines its Receipts,
//      Payments Out and Journals up with Tally (lib/tally-sync.js, as the register upload does), and marks the ERP's own
//      entries that Tally already has, so they are not sent back;
//   2. fetches the ERP's entries Tally does not have yet (GET /api/tally?what=feed) and makes them vouchers;
//   3. tells the ERP which it made (POST /api/tally?what=ack).
// The key is the Tally link key (lib/tally-feed.js), in the add-on file the ERP builds when Head Accounts makes the key.
const db = require('./db');
const TF = require('./tally-feed');
const tally = require('./tally-import');

const n = (v) => Number(v) || 0;
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10));
const x = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const tallyDate = (d) => { const [y, m, dd] = iso(d).split('-'); return `${+dd}-${MON[+m - 1]}-${y}`; };

// The ledger in Tally for an ERP entry: a buyer's receipt goes to the flat's party ledger as Tally already has it (the
// last receipt brought in from Tally for that flat), a payment to a payee Tally already pays by that name; otherwise the
// head as matched on the Tally link page. The add-on uses "ERP Suspense" when Tally has no such ledger.
async function ledgerFor(list) {
  // a cheque return is paid back to the buyer's own ledger, as Tally books it (12 Dec 2026)
  const isReturn = (v) => v.vtype === 'Payment' && v.unit_no && (v.bounce_of || /cheque returned/i.test(v.ledger || ''));
  const units = [...new Set(list.filter((v) => (v.vtype === 'Receipt' || isReturn(v)) && v.unit_no).map((v) => v.unit_no))];
  const party = new Map();
  if (units.length) for (const r of await db.q(`select distinct on (unit_no) unit_no, payer_name from acc_receipts where book = $1 and source = 'Tally' and unit_no = any($2::text[]) and coalesce(payer_name, '') <> '' order by unit_no, txn_date desc`, [require('./book').cur(), units])) party.set(r.unit_no, r.payer_name);
  const payees = [...new Set(list.filter((v) => v.vtype === 'Payment' && v.party).map((v) => v.party))];
  const known = new Set();
  if (payees.length) for (const r of await db.q(`select distinct payee from acc_payments where book = $1 and source = 'Tally' and payee = any($2::text[])`, [require('./book').cur(), payees])) known.add(r.payee);
  // the flat's present buyers: a ledger (or the last Tally receipt) in another person's name is an earlier buyer's, so
  // a new buyer's money is not put there (14 Dec 2026, Accounts: "posted to the previous buyer's ledger")
  const buyers = new Map();
  if (units.length) {
    const pid = await require('./book').projectId().catch(() => null);
    for (const r of await db.q(`select u.unit_no, string_agg(y.name, ' ') as names from bookings b join units u on u.id = b.unit_id
        join booking_applicants a on a.booking_id = b.id join buyers y on y.id = a.buyer_id
        where b.status in ('active', 'pending') and u.unit_no = any($1::text[]) and ($2::int is null or u.project_id = $2) group by u.unit_no`, [units, pid])) buyers.set(r.unit_no, r.names);
  }
  const words = (s) => String(s || '').toLowerCase().replace(/^\s*[a-z]\s*[-/ ]?\s*\d{3,4}\s*[-–]?\s*/, '').split(/[^a-z]+/).filter((w) => w.length > 2 && !/^(mohd|mohammed|muhammad|mohammad|shaikh|sheikh|khan|syed|sayed|ali|bano|begum|and|the|gst|sdr)$/.test(w));
  const ofBuyer = (ledger, unit) => { const b = buyers.get(unit); if (!b || !ledger) return true; const bw = words(b); return words(ledger).some((w) => bw.some((x) => x === w || (w.length > 4 && x.length > 4 && (x.startsWith(w.slice(0, 5)) || w.startsWith(x.slice(0, 5)))))); };
  for (const [u, p] of party) if (!ofBuyer(p, u)) party.delete(u);
  const tnames = (await tallyNames()).names || [], fit0 = resolver(tnames), inTally = new Set(tnames);
  const fit = (guess, unit) => { const l = fit0(guess, unit); return unit && l !== guess && !ofBuyer(l, unit) ? guess : l; };
  for (const v of list) if (v.vtype === 'Payment' && v.party && inTally.has(v.party)) known.add(v.party); // a payee that is a Tally ledger by name (e.g. the RMC supplier)
  return list.map((v) => {
    const flat = (v.vtype === 'Receipt' || isReturn(v)) && v.unit_no;
    const guess = (flat && party.get(v.unit_no)) || (v.vtype === 'Payment' && known.has(v.party) ? v.party : v.ledger);
    // every client collection goes to the flat's main (principal) ledger, whatever the bank (12 Dec 2026, Accounts):
    // the GST and SDR parts are moved to the flat's -GST / -SDR ledgers in Tally by journal voucher
    return { ...v, ledger: fit(guess, flat ? v.unit_no : null) };
  });
}

// What the add-on reads: one <VOUCHER> per entry, plain tags, the date as Tally writes it (8-Dec-2026).
function feedXml(list) {
  const one = (v) => `<VOUCHER><ID>${x(v.ref_id)}</ID><VTYPE>${x(v.vtype)}</VTYPE><VDATE>${tallyDate(v.txn_date)}</VDATE><BANK>${x(v.bank)}</BANK><LEDGER>${x(v.ledger)}</LEDGER>`
    + `<AMT>${n(v.amount).toFixed(2)}</AMT><NARR>${x(TF.narration(v))}</NARR><CANCEL>${v.cancelled ? 'Yes' : 'No'}</CANCEL></VOUCHER>`;
  return `<ENVELOPE>${list.map(one).join('')}</ENVELOPE>`;
}

// Tally's vouchers as the add-on sends them:
// <ENVELOPE><VOUCHER><DATE>8-Dec-2026</DATE><VTYPE>Receipt</VTYPE><PARENT>Receipt</PARENT><VNO>123</VNO><NARR>…</NARR>
//   <LINE><LEDGER>…</LEDGER><AMT>1000.00</AMT><DR>Yes</DR></LINE>…</VOUCHER>…</ENVELOPE>
// → the registers the Excel upload gives (lib/tally-import.js readRegister): { kind, vouchers: [{ date, no, type, lines: [{ ledger, dr, cr }] }] }
const tag = (s, t) => { const m = new RegExp(`<${t}>([\\s\\S]*?)</${t}>`, 'i').exec(s); return m ? m[1] : ''; };
const unx = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
function dateOf(s) {
  const t = unx(s);
  let m = t.match(/^(\d{4})(\d{2})(\d{2})$/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})[- ]([A-Za-z]{3})[a-z]*[- ](\d{2,4})$/);
  if (m) { const mo = MON.map((x) => x.toLowerCase()).indexOf(m[2].toLowerCase()) + 1; if (mo) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${String(mo).padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  return null;
}
const KIND = (parent, type) => {
  const p = `${parent} ${type}`.toLowerCase();
  if (/debit\s*note/.test(p)) return 'debitnote'; if (/credit\s*note/.test(p)) return 'creditnote';
  if (/journal/.test(p)) return 'journal'; if (/contra/.test(p)) return 'contra';
  if (/payment/.test(p)) return 'payment'; if (/receipt/.test(p)) return 'receipt';
  return null; // sales, purchase and the rest are not in the bank registers
};
function parseDaybook(xml, period) {
  const regs = { receipt: [], payment: [], contra: [], journal: [], debitnote: [], creditnote: [] };
  let skipped = 0;
  for (const m of String(xml || '').matchAll(/<VOUCHER>([\s\S]*?)<\/VOUCHER>/gi)) {
    const v = m[1], kind = KIND(unx(tag(v, 'PARENT')), unx(tag(v, 'VTYPE'))), date = dateOf(tag(v, 'DATE'));
    if (!kind || !date || (period && (date < period.from || date > period.to))) { skipped++; continue; }
    const lines = [];
    for (const l of v.matchAll(/<LINE>([\s\S]*?)<\/LINE>/gi)) {
      const ledger = unx(tag(l[1], 'LEDGER')), amt = Math.abs(n(unx(tag(l[1], 'AMT')).replace(/[,\s]/g, '').replace(/(Dr|Cr)$/i, ''))), dr = /^y/i.test(unx(tag(l[1], 'DR')));
      if (ledger && amt) lines.push({ ledger, dr: dr ? amt : 0, cr: dr ? 0 : amt });
    }
    const narr = unx(tag(v, 'NARR'));
    if (narr) lines.push({ ledger: narr, dr: 0, cr: 0 }); // the register export carries the narration as a line with no amount
    regs[kind].push({ date, no: unx(tag(v, 'VNO')), type: unx(tag(v, 'VTYPE')), row: 0, lines });
  }
  const title = { receipt: 'Receipt Register', payment: 'Payment Register', contra: 'Contra Register', journal: 'Journal Register', debitnote: 'Debit Note Register', creditnote: 'Credit Note Register' };
  const registers = Object.entries(regs).filter(([k, vs]) => vs.length || ['receipt', 'payment', 'contra', 'journal'].includes(k))
    .map(([k, vs]) => ({ file: `Tally (Sync with ERP) ${title[k]}`, kind: k, title: title[k], period, vouchers: vs }));
  return { registers, skipped, count: Object.values(regs).reduce((a, vs) => a + vs.length, 0) };
}

// Tally's own ledger names, letter for letter, from the vouchers it sends at each Sync (12 Dec 2026: entries went to
// "ERP Suspense" because the name the ERP sent was not exactly Tally's), and the ERP's vouchers sitting in ERP Suspense.
const raw = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
async function captureLedgers(xml) {
  const names = new Set(), suspense = [];
  for (const m of String(xml || '').matchAll(/<VOUCHER>([\s\S]*?)<\/VOUCHER>/gi)) {
    const v = m[1]; let susp = null;
    for (const l of v.matchAll(/<LINE>([\s\S]*?)<\/LINE>/gi)) {
      const name = raw(tag(l[1], 'LEDGER'));
      if (!name.trim()) continue;
      if (/^erp suspense$/i.test(name.trim())) susp = n(unx(tag(l[1], 'AMT')).replace(/[,\s]/g, ''));
      else names.add(name);
    }
    if (susp != null) suspense.push({ vno: unx(tag(v, 'VNO')), date: dateOf(tag(v, 'DATE')), type: unx(tag(v, 'VTYPE')), amount: susp });
  }
  if (!names.size) return { names: 0, suspense: 0 };
  return addNames([...names], suspense);
}
// names from Tally's own ledger list (Excel export, uploaded on the Tally link page), or from its vouchers at a Sync
// replace: true for Tally's whole ledger list (the Excel upload): it is then the list, and a name Tally no longer has
// (renamed or deleted since) is dropped. 22 Dec 2026: the ERP still knew a flat's old ledger name from an earlier Sync,
// sent it, and Tally's Import stopped at "Ledger '…' does not exist!". Names seen at a Sync are added to the list.
async function addNames(list, suspense = null, { replace = false } = {}) {
  const old = (await db.one("select value from settings where key = 'tally-ledgers'"))?.value || {};
  const clean = list.map((x) => String(x == null ? '' : x)).filter((x) => x.trim() && x.length <= 200);
  const all = [...new Set([...(replace ? [] : old.names || []), ...clean])].slice(-20000);
  const dropped = replace ? (old.names || []).filter((x) => !all.includes(x)).length : 0;
  await db.q("insert into settings (key, value) values ('tally-ledgers', $1) on conflict (key) do update set value = excluded.value", [{ at: new Date().toISOString(), names: all, suspense: suspense || old.suspense || [] }]);
  return { names: clean.length, total: all.length, dropped, suspense: (suspense || old.suspense || []).length };
}
const keyOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
// the exact Tally ledger for a name the ERP worked out: the same name, else the same letters and digits ignoring spaces,
// dashes and case; for a flat, else the one ledger naming that flat (not its SDR / GST / TDS ledger)
function resolver(names) {
  const exact = new Set(names), byKey = new Map();
  for (const t of names) { const k = keyOf(t); byKey.set(k, byKey.has(k) && byKey.get(k) !== t ? null : t); }
  const flatOf = (unit) => {
    const m = /^([A-Z])\s*[-/ ]?\s*(\d{3,4})$/i.exec(String(unit || '').trim()); if (!m) return null;
    const re = new RegExp(`(^|[^A-Z0-9])${m[1]}\\s*[-/ ]?\\s*0*${m[2]}([^0-9]|$)`, 'i');
    const hits = names.filter((t) => re.test(t) && !/sdr|stamp|\bgst\b|\btds\b|registration/i.test(t));
    return hits.length === 1 ? hits[0] : null;
  };
  // Tally keeps a flat's GST and SDR money on their own ledgers ("A-1004 -Mohd Sayed Mohd Yusuf Shah-GST", "…-SDR"):
  // money into a GST or SDR bank goes there (12 Dec 2026)
  const subOf = (main, unit, kind) => {
    const re = kind === 'GST' ? /gst/i : /sdr/i, km = keyOf(main);
    const own = names.filter((t) => re.test(t) && !/receivable|payable|tds|bounce/i.test(t));
    const byMain = own.filter((t) => keyOf(t).startsWith(km) && km.length > 4);
    if (byMain.length === 1) return byMain[0];
    const m = /^([A-Z])\s*[-/ ]?\s*(\d{3,4})$/i.exec(String(unit || '').trim()); if (!m) return null;
    const ur = new RegExp(`(^|[^A-Z0-9])${m[1]}\\s*[-/ ]?\\s*0*${m[2]}([^0-9]|$)`, 'i');
    const hits = own.filter((t) => ur.test(t));
    return hits.length === 1 ? hits[0] : null;
  };
  return (name, unit, kind = null) => {
    if (!names.length || !name) return name;
    let main = exact.has(name) ? name : byKey.get(keyOf(name)) || (unit && flatOf(unit)) || name;
    if (kind && unit) main = subOf(main, unit, kind) || main;
    return main;
  };
}
async function tallyNames() { return (await db.one("select value from settings where key = 'tally-ledgers'"))?.value || { names: [], suspense: [] }; }

// "Sync with ERP" step 1: the ERP lined up with Tally's vouchers of the period (as the register upload does)
async function syncDaybook(xml, period, today) {
  const p = parseDaybook(xml, period);
  if (!p.count) return { ok: true, vouchers: 0, skipped: p.skipped, note: 'No vouchers in the period.' };
  const b = tally.build(p.registers, today);
  const sum = (a) => Math.round(a.reduce((s, r) => s + r.amount, 0) * 100) / 100;
  const parsed = { ...b, registers: p.registers.map((r) => ({ file: r.file, kind: r.kind, title: r.title, period: r.period, vouchers: r.vouchers.length })), summary: { receipts: b.receipts.length, payments: b.payments.length, receiptsTotal: sum(b.receipts), paymentsTotal: sum(b.payments) } };
  const TS = require('./tally-sync'), audit = require('./audit'), user = { id: null, name: 'Sync with ERP (TallyPrime)', role: 'system', perms: [] };
  const r = await db.tx(async (t) => {
    const pl = await TS.plan(t, parsed, today);
    const done = await TS.apply(t, pl, { user });
    const s = TS.summary(pl);
    await audit.record(t.q, { user, action: 'tally-sync', entity: 'accounts', entityId: require('./book').cur(), note: 'Sync with ERP button in TallyPrime',
      after: { period: pl.period, vouchers: p.count, done, receipts: { ...s.receipts, changes: s.receipts.changes.slice(0, 100) }, payments: { ...s.payments, changes: s.payments.changes.slice(0, 100) }, journals: s.journals } });
    const brief = (x) => ({ same: x.same, replaced: x.replace, added: x.add, removed: x.remove, onlyInErp: x.erpOnly });
    return { period: pl.period, done, receipts: brief(s.receipts), payments: brief(s.payments) };
  });
  await db.q("insert into job_marks (key, info) values ('tally-last-daybook', $1) on conflict (key) do update set info = excluded.info, done_at = now()", [{ vouchers: p.count, skipped: p.skipped, ...r }]);
  return { ok: true, vouchers: p.count, skipped: p.skipped, ...r };
}

// "Sync with ERP" step 3: <ENVELOPE><DONE>PO00172:ok;BS00440:error:ledger missing;…</DONE></ENVELOPE>
function parseAck(xml) {
  const s = unx(tag(String(xml || ''), 'DONE'));
  return s.split(';').map((p) => p.trim()).filter(Boolean).map((p) => { const [id, result, ...note] = p.split(':'); return { id: (id || '').trim(), result: /^ok$/i.test((result || '').trim()) ? 'ok' : 'error', note: note.join(':').trim() || null }; }).filter((d) => d.id);
}

module.exports = { addNames, captureLedgers, tallyNames, resolver, ledgerFor, feedXml, parseDaybook, syncDaybook, parseAck, tallyDate, dateOf };
