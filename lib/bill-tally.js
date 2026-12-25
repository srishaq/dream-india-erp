// Vendor bills from the ERP into Tally (Rafi Sir, 10 Dec 2026: "the tally didnt pick all invoices entered in erp").
// Receipts and payments already go to Tally from the start date; bills did not. Now every bill entered in the ERP
// (Bills & vendor ledger) that Tally does not have goes as a Purchase voucher when "Sync with ERP" is pressed:
//   Dr expense ledger (bill amount before GST), Dr CGST / SGST / IGST, Dr or Cr Round Off,
//   Cr TDS ledger of the section, Cr the vendor (total − TDS).
// A bill goes only when every ledger it needs is already in Tally (names as Tally spells them, matched in any case or
// spelling); otherwise it waits, with the reason on the bill, so Tally never gets a half voucher.
//
// PDC invoices (Rafi Sir, 10 Dec 2026: "Aparna enterprises limited all 122 invoices added in PDC tab ... bills are not
// added in bills and vendor tab"): every PDC line with an invoice no. and bill amount becomes a bill here, unless that
// vendor already has a bill with that invoice no. Those bills are held back from Tally until released, because Tally
// may already hold them as purchases.
const db = require('./db');
const books = require('./book');
const { canonical, nameKey } = require('./accounts');

const n = (v) => (v == null || v === '' ? 0 : Number(v) || 0);
const r2 = (x) => Math.round(x * 100) / 100;
const invKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^0+/, '');
const vKey = (s) => String(s || '').toLowerCase().replace(/\b(m\/s\.?|messrs\.?)\s*/g, '').replace(/[^a-z0-9]/g, '');
const sec = (s) => { const m = String(s || '').replace(/\s+/g, '').match(/194-?(IA|IB|Q|C|H|J|I|A|O)/i); return m ? '194' + m[1].toUpperCase() : null; };

// every ledger name Tally is known to have: its journals, its heads, and the parties and expense ledgers of its bills
async function known(book = books.cur()) {
  const q = async (sql) => (await db.q(sql, [book]).catch(() => [])).map((r) => r.x).filter(Boolean);
  const names = [
    ...(await q("select distinct ledger as x from acc_journals where book = $1")),
    ...(await q("select distinct name as x from acc_heads where book = $1 and note = 'From Tally'")),
    ...(await q("select distinct party as x from acc_vendor_bills where book = $1 and not manual")),
    ...(await q("select distinct payee as x from acc_payments where book = $1 and source = 'Tally'")),
    ...(await q("select distinct head as x from acc_payments where book = $1 and source = 'Tally'")),
  ];
  for (const e of await q("select distinct expense as x from acc_vendor_bills where book = $1 and not manual")) for (const p of e.split(/\s*,\s*/)) names.push(p);
  // and the ledger list Accounts uploaded from Tally (Chart of Accounts), so ledgers made in Tally since count too
  if (book === 'signature') names.push(...((await require('./tally-tdl').tallyNames().catch(() => null))?.names || []));
  return [...new Set(names.map((s) => String(s).trim()).filter(Boolean))];
}

const TDS_LEDGER = { '194Q': [/194\s*q/i], '194C': [/194\s*c\b/i, /contract/i], '194H': [/194\s*h\b/i, /commission/i], '194J': [/194\s*j\b/i, /profess/i], '194I': [/194\s*-?\s*i\b(?!a|b)/i, /\brent\b/i] };
function tdsLedger(section, L) {
  const s = sec(section); if (!s || !TDS_LEDGER[s]) return null;
  const tds = L.filter((x) => /^tds\b/i.test(x) && !/^[ab]\s*-?\s*\d{3}/i.test(x));
  for (const re of TDS_LEDGER[s]) { const hit = tds.filter((x) => re.test(x)); if (hit.length === 1) return hit[0]; if (hit.length > 1) return hit.sort((a, b) => a.length - b.length)[0]; }
  return null;
}
const pickOf = (L, names) => { for (const nm of names) { const c = canonical(L, nm); if (L.includes(c)) return c; } return null; };

// the voucher for one bill: { lines: [{ ledger, amt (+ debit, − credit) }], hold: reason or null }
// For the import file (Rafi Sir with Accounts, 25 Dec 2026: 36 bills entered in the ERP never reached Tally, most for an
// expense typed as the item, "M-45 FOR RAFT PUMP", or left empty): the expense goes to the ledger this vendor's bills
// already use in Tally, else to ERP Suspense (moved by journal in Tally, as with entries); a vendor Tally does not have
// yet is created in the file under Sundry Creditors. opts: { file: true, vendorExp: { vendorKey: ledger } }.
function plan(b, L, opts = {}) {
  const why = [];
  let party = canonical(L, b.party), newParty = null;
  if (!L.includes(party)) { if (opts.file && String(b.party || '').trim()) { party = String(b.party).trim(); newParty = party; } else why.push(`vendor "${b.party}" is not a ledger in Tally`); }
  let exp = canonical(L, b.expense || ''), viaSuspense = false;
  if (!L.includes(exp)) {
    const usual = opts.file && opts.vendorExp && opts.vendorExp[vKey(b.party)];
    if (usual && L.includes(usual)) exp = usual;
    else if (opts.file) { exp = 'ERP Suspense'; viaSuspense = true; }
    else { why.push(b.expense ? `expense "${b.expense}" is not a ledger in Tally: pick the Tally ledger` : 'no expense ledger'); exp = null; }
  }
  const taxable = r2(n(b.taxable)), total = r2(n(b.total)), tds = r2(n(b.tds));
  let cg = n(b.cgst), sg = n(b.sgst), ig = n(b.igst);
  if (!cg && !sg && !ig && n(b.gst)) { cg = r2(n(b.gst) / 2); sg = r2(n(b.gst) - cg); }
  const lines = [{ ledger: exp, amt: taxable }];
  if (cg) lines.push({ ledger: pickOf(L, ['CGST - Purchase', 'Input CGST', 'CGST']), amt: r2(cg), tax: 'CGST' });
  if (sg) lines.push({ ledger: pickOf(L, ['SGST - Purchase', 'Input SGST', 'SGST']), amt: r2(sg), tax: 'SGST' });
  if (ig) lines.push({ ledger: pickOf(L, ['IGST - Purchase', 'Input IGST', 'IGST']), amt: r2(ig), tax: 'IGST' });
  for (const l of lines) if (l.tax && !l.ledger) why.push(`no ${l.tax} ledger in Tally`);
  const round = r2(total - taxable - cg - sg - ig);
  if (Math.abs(round) >= 0.01) { if (Math.abs(round) > 5) why.push(`bill amount + GST is ₹${r2(taxable + cg + sg + ig)} but the total is ₹${total}`); lines.push({ ledger: pickOf(L, ['Round Off']), amt: round, tax: 'Round Off' }); }
  if (tds) { const t = tdsLedger(b.tds_section, L); if (!t) why.push(`no Tally TDS ledger for ${b.tds_section || 'the TDS'}`); lines.push({ ledger: t, amt: -tds }); }
  lines.push({ ledger: party, amt: -r2(total - tds) });
  if (!taxable || !total) why.push('no bill amount');
  if (lines.length > 8) why.push('too many lines');
  if (lines.some((l) => !l.ledger) && !why.length) why.push('a ledger is missing');
  const sum = r2(lines.reduce((a, l) => a + l.amt, 0)); if (Math.abs(sum) >= 0.01) why.push('the voucher does not balance');
  return { lines, hold: why.length ? why.join('; ') : null, newParty, viaSuspense };
}
// Debit / credit notes entered in the ERP (25 Dec 2026), for the bills file: a Debit Note debits the vendor and credits
// the vendor's usual expense ledger (else ERP Suspense) and the input GST; a Credit Note the other way round.
async function notesPending(book = books.cur(), ids = null) {
  const L = await known(book), vendorExp = await vendorExpenses(book);
  const rows = await db.q(`select * from acc_vendor_notes where book = $1 and not removed and ${ids ? 'id = any($2::int[])' : 'tally_at is null and tally_pulled_at is null'} order by note_date, id`, ids ? [book, ids] : [book]).catch(() => []);
  return rows.map((m) => {
    let party = canonical(L, m.party), newParty = null; if (!L.includes(party)) { party = String(m.party).trim(); newParty = party; }
    const usual = vendorExp[vKey(m.party)]; const exp = usual && L.includes(usual) ? usual : 'ERP Suspense';
    const dn = m.kind !== 'Credit Note', sgn = dn ? -1 : 1; // the vendor's line: debit on a debit note
    const lines = [{ ledger: exp, amt: sgn * r2(n(m.taxable)) }];
    if (n(m.cgst)) lines.push({ ledger: pickOf(L, ['CGST - Purchase', 'Input CGST', 'CGST']) || 'CGST', amt: sgn * r2(n(m.cgst)) });
    if (n(m.sgst)) lines.push({ ledger: pickOf(L, ['SGST - Purchase', 'Input SGST', 'SGST']) || 'SGST', amt: sgn * r2(n(m.sgst)) });
    if (n(m.igst)) lines.push({ ledger: pickOf(L, ['IGST - Purchase', 'Input IGST', 'IGST']) || 'IGST', amt: sgn * r2(n(m.igst)) });
    lines.push({ ledger: party, amt: -sgn * r2(n(m.amount)) });
    return { id: m.id, ref_id: 'VN' + m.id, vtype: m.kind, inv_no: m.note_no, inv_date: m.note_date, party: m.party, expense: m.reason, lines, newParty, viaSuspense: exp === 'ERP Suspense', note: true };
  });
}
async function markNotesPulled(list) { const ids = list.filter((x) => x.note).map((x) => x.id); if (ids.length) await db.q('update acc_vendor_notes set tally_pulled_at = now() where id = any($1::int[])', [ids]); }
// the expense ledger each vendor's bills use in Tally (the most used one)
async function vendorExpenses(book = books.cur()) {
  const rows = await db.q("select party, expense, count(*)::int as k from acc_vendor_bills where book = $1 and not manual and coalesce(expense, '') <> '' and expense !~ ',' group by 1, 2 order by 3 desc", [book]).catch(() => []);
  const m = {}; for (const r of rows) { const k = vKey(r.party); if (!m[k]) m[k] = r.expense.trim(); }
  return m;
}

// PDC invoices → bills (one per PDC line; skipped when the vendor has that invoice no. already)
async function fromPdc(book = books.cur()) {
  const have = await db.q('select party, inv_no, vch_no, pdc_id from acc_vendor_bills where book = $1', [book]);
  const seen = new Set(have.map((b) => vKey(b.party) + '|' + invKey(b.inv_no || b.vch_no)));
  const done = new Set(have.filter((b) => b.pdc_id).map((b) => b.pdc_id));
  const rows = await db.q("select * from acc_pdc where book = $1 and coalesce(invoice_no, '') <> '' and coalesce(invoice_amount, 0) > 0 and coalesce(issued_to, '') <> '' order by id", [book]);
  let added = 0;
  for (const p of rows) {
    if (done.has(p.id)) continue;
    const k = vKey(p.issued_to) + '|' + invKey(p.invoice_no); if (seen.has(k)) continue; seen.add(k);
    const gst = r2(n(p.cgst) + n(p.sgst) + n(p.igst)), total = r2(n(p.invoice_amount) + gst), tds = r2(n(p.tds_amount));
    await db.q(`insert into acc_vendor_bills (book, tally_key, party, bill_date, inv_no, inv_date, expense, taxable, cgst, sgst, igst, gst, total, tds_section, tds_rate, tds, net, manual, source, pdc_id, tally_send, note)
        values ($1, $2, $3, $4, $5, $4, $6, $7, $8, $9, $10, $11, $12, $13, null, $14, $15, true, 'PDC', $16, false, $17) on conflict (book, tally_key) do nothing`,
      [book, 'PDC-' + p.id, p.issued_to, p.invoice_date || p.issued_on || p.due_date, p.invoice_no, p.description || p.purpose || null, n(p.invoice_amount), p.cgst, p.sgst, p.igst, gst, total, sec(p.tds_section) || p.tds_section || null, tds, r2(total - tds), p.id,
        `From the PDC tab (cheque ${p.cheque_no || ''})`]);
    added++;
  }
  return { added };
}

// bills waiting for Tally, each with its voucher or the reason it waits; marks those Tally already has
async function pending(book = books.cur(), opts = {}) {
  const L = await known(book);
  if (opts.file) opts = { ...opts, vendorExp: await vendorExpenses(book) };
  const tallyBills = await db.q("select party, inv_no, vch_type, vch_no from acc_vendor_bills where book = $1 and not manual", [book]);
  const inTally = new Map(tallyBills.map((b) => [vKey(b.party) + '|' + invKey(b.inv_no), `${b.vch_type || ''} ${b.vch_no || ''}`.trim()]));
  const rows = await db.q("select * from acc_vendor_bills where book = $1 and manual and tally_at is null and tally_pulled_at is null order by coalesce(inv_date, bill_date), id", [book]);
  const out = [];
  for (const b of rows) {
    const t = inTally.get(vKey(b.party) + '|' + invKey(b.inv_no));
    if (t) { await db.q("update acc_vendor_bills set tally_at = now(), tally_note = $2 where id = $1", [b.id, 'Already in Tally: ' + t]); continue; }
    const p = plan(b, L, opts);
    const hold = b.tally_send === false ? 'From the PDC tab: held until released (Tally may already have it)' : p.hold;
    if ((b.tally_note || null) !== (hold ? 'Waiting: ' + hold : null)) await db.q('update acc_vendor_bills set tally_note = $2 where id = $1', [b.id, hold ? 'Waiting: ' + hold : null]);
    out.push({ ...b, ref_id: 'PB' + b.id, lines: p.lines, hold, newParty: p.newParty, viaSuspense: p.viaSuspense });
  }
  return out;
}

// what the add-on reads for a bill: the ledger lines as L1…L8 (name) and A1…A8 (+ debit, − credit)
function feedXml(list) {
  const x = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const td = (d) => { const s = d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10); return `${+s.slice(8, 10)}-${M[+s.slice(5, 7) - 1]}-${s.slice(0, 4)}`; };
  return list.map((b) => {
    const ls = [...b.lines, ...Array(8).fill({ ledger: '', amt: 0 })].slice(0, 8);
    const narr = [b.ref_id, b.party, b.inv_no ? 'Bill ' + b.inv_no : '', b.inv_date ? 'dated ' + td(b.inv_date) : '', b.expense, b.tds_section ? 'TDS ' + b.tds_section : ''].filter(Boolean).join(' | ').slice(0, 400);
    return `<VOUCHER><ID>${x(b.ref_id)}</ID><VTYPE>Purchase</VTYPE><VDATE>${td(b.inv_date || b.bill_date)}</VDATE><BANK></BANK><LEDGER></LEDGER><AMT>0</AMT><NARR>${x(narr)}</NARR><CANCEL>No</CANCEL><REF>${x(b.inv_no || '')}</REF>`
      + ls.map((l, i) => `<L${i + 1}>${x(l.ledger || '')}</L${i + 1}><A${i + 1}>${l.ledger ? r2(l.amt).toFixed(2) : '0'}</A${i + 1}>`).join('') + '</VOUCHER>';
  }).join('');
}

async function markPulled(list) { if (list.length) await db.q('update acc_vendor_bills set tally_pulled_at = now() where id = any($1::int[])', [list.map((b) => b.id)]); }
async function ack(id, good, note) {
  const v = String(id).match(/^VN(\d+)$/);
  if (v) { const r = await db.q(`update acc_vendor_notes set tally_at = ${good ? 'coalesce(tally_pulled_at, now())' : 'tally_at'}, tally_note = $2 where id = $1 returning id`, [+v[1], good ? note || 'In Tally' : 'Tally could not import: ' + (note || 'no reason given')]); return r.length > 0; }
  const m = String(id).match(/^PB(\d+)$/); if (!m) return false;
  const r = await db.q(`update acc_vendor_bills set tally_at = ${good ? 'coalesce(tally_pulled_at, now())' : 'tally_at'}, tally_note = $2 where id = $1 returning id`, [+m[1], good ? note || 'In Tally' : 'Tally could not import: ' + (note || 'no reason given')]);
  return r.length > 0;
}
async function status(book = books.cur()) {
  return db.one(`select count(*) filter (where tally_at is null and tally_pulled_at is null and coalesce(tally_send, true) and tally_note is null)::int as ready,
      count(*) filter (where tally_at is null and tally_pulled_at is null and tally_note like 'Waiting:%')::int as waiting,
      count(*) filter (where tally_pulled_at is not null or tally_at is not null)::int as done from acc_vendor_bills where book = $1 and manual`, [book]);
}
// Tally's own Import (Rafi Sir, 14 Dec 2026): the add-on that would carry bills crashed Tally on 10 Dec, so the bills go
// as one file that Accounts imports in TallyPrime (Gateway of Tally > Import > Transactions). Nothing runs on the Tally
// server. Debit is a negative AMOUNT with ISDEEMEDPOSITIVE Yes, credit positive with No; the vendor's line carries the
// bill no. as a New Ref, so the bill shows in the vendor's bill-wise outstanding.
// ledgers the file makes first: vendors Tally does not have yet (Sundry Creditors) and ERP Suspense
function masters(list, x) {
  const L = (name, parent) => `<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="${x(name)}" ACTION="Create"><NAME.LIST><NAME>${x(name)}</NAME></NAME.LIST><PARENT>${x(parent)}</PARENT><ISBILLWISEON>${parent === 'Sundry Creditors' ? 'Yes' : 'No'}</ISBILLWISEON></LEDGER></TALLYMESSAGE>`;
  const vendors = [...new Set(list.map((b) => b.newParty).filter(Boolean))];
  return vendors.map((v) => L(v, 'Sundry Creditors')).join('') + (list.some((b) => b.viaSuspense) ? L('ERP Suspense', 'Suspense A/c') : '');
}
function importXml(list, company) {
  const x = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
  const ymd = (d) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10).replace(/-/g, '');
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const td = (d) => { const s = (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10); return `${+s.slice(8, 10)}-${M[+s.slice(5, 7) - 1]}-${s.slice(0, 4)}`; };
  const vch = (b) => {
    const date = ymd(b.inv_date || b.bill_date), party = b.lines[b.lines.length - 1].ledger;
    const narr = [b.ref_id, b.inv_no ? (b.note ? b.vtype + ' ' : 'Bill ') + b.inv_no : '', b.inv_date ? 'dated ' + td(b.inv_date) : '', b.viaSuspense ? `ERP expense: ${b.expense || '(none)'}, move by journal` : b.expense, b.tds_section ? 'TDS ' + b.tds_section : '', 'from the ERP'].filter(Boolean).join(' | ');
    const lines = b.lines.map((l) => {
      const dr = l.amt > 0, amt = (dr ? -1 : 1) * Math.abs(r2(l.amt));
      const bill = l.ledger === party && b.inv_no ? `<BILLALLOCATIONS.LIST><NAME>${x(b.inv_no)}</NAME><BILLTYPE>New Ref</BILLTYPE><AMOUNT>${amt.toFixed(2)}</AMOUNT></BILLALLOCATIONS.LIST>` : '';
      return `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${x(l.ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${dr ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE><ISPARTYLEDGER>${l.ledger === party ? 'Yes' : 'No'}</ISPARTYLEDGER><AMOUNT>${amt.toFixed(2)}</AMOUNT>${bill}</ALLLEDGERENTRIES.LIST>`;
    }).join('');
    const vt = b.vtype || 'Purchase';
    return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER REMOTEID="DIERP-${x(b.ref_id)}" VCHTYPE="${x(vt)}" ACTION="Create" OBJVIEW="Accounting Voucher View"><DATE>${date}</DATE><EFFECTIVEDATE>${date}</EFFECTIVEDATE>`
      + `<VOUCHERTYPENAME>${x(vt)}</VOUCHERTYPENAME><REFERENCE>${x(b.inv_no || '')}</REFERENCE><REFERENCEDATE>${date}</REFERENCEDATE><PARTYLEDGERNAME>${x(party)}</PARTYLEDGERNAME>`
      + `<NARRATION>${x(narr.slice(0, 400))}</NARRATION><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW><ISINVOICE>No</ISINVOICE>${lines}</VOUCHER></TALLYMESSAGE>`;
  };
  return `<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME>`
    + `<STATICVARIABLES><SVCURRENTCOMPANY>${x(company || '')}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC><REQUESTDATA>${masters(list, x)}${list.map(vch).join('')}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
}

module.exports = { notesPending, markNotesPulled, vendorExpenses, importXml, known, plan, fromPdc, pending, feedXml, markPulled, ack, status, tdsLedger };
