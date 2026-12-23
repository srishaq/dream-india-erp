// Books against the CRM, flat by flat: what the accounts registers (Tally or the Master Accounts sheet) show as received
// from each buyer, against the receipts in the CRM ledger. Bounced cheques are left out on both sides; TDS is shown
// apart (it never comes through the bank).
const db = require('./db');
const cancellations = require('./cancellations');
const { RECEIVED_SQL, received, needBookProject } = require('./accounts');

const books_ = require('./book'); // the request's books (Prime Realtors or Dream India Builders)
const n = (v) => Number(v) || 0;
const r0 = (x) => Math.round(n(x));
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10));
const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
const TOL = 1000;
// What the buyer paid before the bank or UPI charges taken off the credit (Tally books those to a charges ledger in the
// same voucher; the CRM credits the buyer the full amount). TDS is not added: the CRM leaves it out of the receipt too.
function grossOf(r) {
  const rm = String(r.remark || '');
  const part = rm.match(/\(₹([\d,.]+) before charges\)/);
  if (part) return Number(part[1].replace(/,/g, ''));
  let add = 0; for (const m of rm.matchAll(/(?:Bank Charges|UPI\/Transaction Charges) ₹([\d,.]+)/gi)) add += Number(m[1].replace(/,/g, ''));
  return n(r.amount) + add;
}
// The flat's ledger in Tally carries the buyer's name. Money from a ledger whose name is not one of the present buyers,
// and that was also paid back to that person, is an earlier buyer's (as with cancelled flats): the CRM never has it.
const stripUnit = (s) => String(s || '').replace(/^\s*[AB]\s*[-/. ]?\s*\d{3,4}\s*[-–]?\s*/i, '').replace(/\s*₹.*$/, ''); // a flat agrees when the totals are within ₹1,000

// The CRM's SDR side is stamp duty + registration + legal & documentation ("other"): Tally books all three on the flat's
// SDR ledger (Rafi Sir, 23 Dec 2026)
async function bookings(projectId) {
  return db.q(`select b.id, u.unit_no, b.agreement_value, b.crm_status,
      (select y.name from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = b.id order by a.seq limit 1) as buyer,
      coalesce(bb.received_av, 0) as av, coalesce(bb.received_gst, 0) as gst, coalesce(bb.received_sdr, 0) + coalesce((select sum(s.amount) from receipts r join receipt_splits s on s.receipt_id = r.id where r.booking_id = b.id and r.status = 'approved' and s.head = 'other'), 0) as sdr, coalesce(bb.received_tds, 0) as tds
    from bookings b join units u on u.id = b.unit_id left join booking_balances bb on bb.booking_id = b.id
    where u.project_id = $1 and b.status = 'active' and not b.sample order by u.unit_no`, [projectId]);
}

// A cheque that came back: the books have the deposit as a receipt and the return as a payment to the same flat's
// ledger (same amount, up to 30 days later). The CRM leaves bounced cheques out, so the pair is set aside on the books side.
const RETN = /chq\s*ret(n|urn)\b(?!\s*(chgs|chr|charges))|cheque\s*return(?!\s*(chgs|chr|charges))|bounce/i;
// An earlier buyer's ledger: the flat has more than one buyer ledger in Tally, this one is not a present applicant, and at
// least half of what came from it was paid back to it (a refund, not stamp duty paid or a cheque that came back).
const key = (s) => stripUnit(s).toUpperCase().replace(/[^A-Z]/g, '');
function earlierLedgers(recs, current, pays) {
  const by = {};
  for (const r of recs) { const k = key(r.payer); if (k) (by[k] ||= { name: stripUnit(r.payer), got: 0 }).got += r.amount; }
  if (Object.keys(by).length < 2) return new Set();
  const out = new Set();
  for (const [k, v] of Object.entries(by)) {
    if (current.some((c) => cancellations.sameName(v.name, c))) continue;
    const back = pays.filter((p) => key(p.payee || p.desc) === k && !isSdrPay(p) && !RETN.test(p.desc || '')).reduce((a, p) => a + p.amount, 0);
    if (back >= 0.5 * v.got) out.add(k);
  }
  return out;
}
// stamp duty / registration paid to the government for a flat
const SDR_RE = /\bsdr\b|stamp|regist|\bigr\b|gras|e-?challan/i;
const isSdrPay = (p) => p.head === 'SDR' || SDR_RE.test(`${p.head || ''} ${p.desc || ''}`);
function pairReturns(recs, pays) {
  const used = new Set(), returned = new Set();
  for (const r of recs.slice().sort((x, y) => x.date.localeCompare(y.date))) {
    // a payment Tally marks as a cheque return ("CHQ RETN - FUNDS INSUFFICIENT") is one whatever its head (on the
    // 111 / SDR account every payment to a flat is headed SDR); otherwise SDR paid and refunds are not returns
    // Stamp duty paid on to the government is not a return either, whatever account it went from or however it is headed
    // (Mrunali, 9 Dec 2026: B-2902's ₹7,71,000 SDR, paid on from a bank-statement entry with no head, was taken off as
    // returned), nor is a payment with no head yet: only one Tally or the bank calls a return, or one headed as a refund.
    const p = pays.find((q) => !used.has(q.key) && (RETN.test(q.desc || '') || (r.ph !== 'SDR' && (q.head || r.bounced) && !isSdrPay(q) && q.head !== 'Flat - Cancelled Refunded')) && Math.abs(q.amount - r.amount) < 1 && dayDiff(q.date, r.date) >= (RETN.test(q.desc || "") ? -3 : 0) && dayDiff(q.date, r.date) <= 30);
    if (p) { used.add(p.key); returned.add(r.key); r.returnedOn = p.date; p.returnOf = r.key; }
  }
  return { used, returned };
}

// Money a buyer paid into another company's account and moved to the flat by a Tally journal (Mrunali, 14 Dec 2026: B-1308
// paid on Dream India Builders' PhonePe; DIB transferred it to Prime and a JV credits the flat). A Journal voucher that
// credits a flat's own ledger while every debit is a ledger that is not a flat (no GST / SDR move between the flat's
// ledgers, no commission) counts as that flat's collection, as AV.
const FLAT_LEDGER = /^\s*([AB])\s*[-/. ]?\s*(\d{3,4})(?!\d)/i;
async function journalReceipts(units = null) {
  const L = await db.q(`select id, ref_id, txn_date, ledger, debit, credit, narration from acc_journals where book = $1 and coalesce(vch_type, '') ~* '^journal' order by ref_id, id`, [books_.cur()]).catch(() => []);
  const V = new Map(); for (const l of L) (V.get(l.ref_id) || V.set(l.ref_id, []).get(l.ref_id)).push(l);
  const out = [];
  for (const [ref, ls] of V) {
    const flatCr = ls.filter((l) => n(l.credit) > 0 && FLAT_LEDGER.test(l.ledger || '') && !/gst|sdr|stamp|regist|tds/i.test(l.ledger || ''));
    const dr = ls.filter((l) => n(l.debit) > 0);
    if (!flatCr.length || !dr.length || dr.some((l) => FLAT_LEDGER.test(l.ledger || '') || /commission|brokerage|tds|discount|cancel|refund/i.test(l.ledger || ''))) continue;
    for (const l of flatCr) {
      const m = FLAT_LEDGER.exec(l.ledger); const unit = `${m[1].toUpperCase()}-${m[2]}`;
      if (units && !units.includes(unit)) continue;
      out.push({ id: 'j' + l.id, unit, ref, date: iso(l.txn_date), amount: n(l.credit), ledger: l.ledger, from: dr.map((d) => d.ledger).join(', '), narration: l.narration || '' });
    }
  }
  return out;
}

async function booksByUnit(projectId) {
  const rec = await db.q(`select id, unit_no, coalesce(payment_head, 'Unclassified') as ph, payer_type, payer_name, amount, txn_date, remark from acc_receipts
    where book = $1 and coalesce(unit_no, '') <> '' and ${RECEIVED_SQL} and coalesce(head, '') <> 'Internal transfer'`, [books_.cur()]);
  const pay = await db.q(`select id, unit_no, head, amount, txn_date, description, payee from acc_payments where book = $1 and coalesce(unit_no, '') <> ''`, [books_.cur()]);
  // receipts marked Bounced are already left out above; their "cheque returned" payment in Tally is theirs, so it must not be
  // paired with the cheque deposited again (Mrunali, 5 Dec 2026: B-4205's ₹11,75,279 was taken off twice)
  const bouncedRec = await db.q(`select id, unit_no, amount, txn_date from acc_receipts where book = $1 and coalesce(unit_no, '') <> '' and cheque_status = 'Bounced' and coalesce(head, '') <> 'Internal transfer'`, [books_.cur()]);
  const BR = {}; for (const r of bouncedRec) (BR[r.unit_no] ||= []).push({ key: 'b' + r.id, amount: n(r.amount), date: iso(r.txn_date) });
  const tds = await db.q('select unit_no, sum(tds_amount) as amt from acc_tds_entries where book = $1 group by 1', [books_.cur()]);
  // money of buyers whose booking was cancelled (Cancelled flats register): not the present buyer's
  // (a cancellation whose buyer the CRM still shows as the buyer of that flat is left in: the CRM has his money too)
  const curRows = await db.q(`select u.unit_no, (select y.name from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = b.id order by a.seq limit 1) as buyer,
      (select json_agg(y.name) from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = b.id) as names
    from bookings b join units u on u.id = b.unit_id where b.status = 'active' and u.project_id = $1`, [projectId]);
  const cur = Object.fromEntries(curRows.map((x) => [x.unit_no, x.buyer]));
  const names = Object.fromEntries(curRows.map((x) => [x.unit_no, Array.isArray(x.names) ? x.names : []]));
  const canc = (await db.q('select * from acc_cancellations where book = $1 order by cancel_date nulls last, id', [books_.cur()])).filter((c) => !(cur[c.unit_no] && cancellations.sameName(c.client, cur[c.unit_no])));
  const { receiptIds: cancelledIds } = await cancellations.inBooks(canc);
  const R = {}, P = {};
  for (const r of rec) (R[r.unit_no] ||= []).push({ key: r.id, ph: r.ph, payer: r.payer_name, sdrRefund: /^SDR refund/.test(r.payer_type || ''), other: r.payer_type === 'Other / earlier buyer', amount: grossOf(r), date: iso(r.txn_date) });
  for (const j of await journalReceipts()) (R[j.unit] ||= []).push({ key: j.id, ph: 'AV', payer: j.ledger, other: false, amount: j.amount, date: j.date, journal: true });
  for (const p of pay) (P[p.unit_no] ||= []).push({ key: p.id, head: p.head, desc: p.description, payee: p.payee, amount: n(p.amount), date: iso(p.txn_date) });
  // receipts that are a cancelled buyer's payment (Developer Tracker → Cancellation Payment): set aside like cancelled flats
  const CP = await cancellations.cancelPayments();
  if (CP.length) { const CPo = CP.filter((c) => !(names[c.unit_no] || []).some((nm) => cancellations.sameName(c.name, nm))); const mo = cancellations.matchOld(rec.filter((r) => !cancelledIds.has(r.id)).map((r) => ({ key: r.id, unit: r.unit_no, amount: n(r.amount), gross: grossOf(r), date: iso(r.txn_date), payer: stripUnit(r.payer_name), current: names[r.unit_no] || [] })), CPo); for (const k of mo.keys()) cancelledIds.add(k); }
  for (const [unit, rs] of Object.entries(R)) { const nm = names[unit]; if (!nm || !nm.length) continue; const E = earlierLedgers(rs.filter((r) => !r.other), nm, P[unit] || []); for (const r of rs) if (!r.other && E.has(key(r.payer))) r.other = true; }
  // Tally's split into AV, GST and SDR follows the bank account the money came into (before the RERA accounts opened, stamp
  // duty came into the 111 account with everything else). A Tally receipt that is the same payment as a CRM receipt (same
  // amount, up to 45 days apart) takes the head the CRM gave it, so the AV, GST and SDR columns compare like with like.
  const crmR = await db.q(`select u.unit_no, r.received_on, r.amount - coalesce((select sum(s.amount) from receipt_splits s where s.receipt_id = r.id and s.head = 'tds'), 0) as amount,
      (select s.head from receipt_splits s where s.receipt_id = r.id and s.head <> 'tds' order by s.amount desc limit 1) as head
    from receipts r join bookings b on b.id = r.booking_id join units u on u.id = b.unit_id where u.project_id = $1 and b.status = 'active' and r.status = 'approved'`, [projectId]);
  const CR = {}; for (const c of crmR) (CR[c.unit_no] ||= []).push({ date: iso(c.received_on), amount: n(c.amount), ph: { av: 'AV', gst: 'GST', stamp_duty: 'SDR', registration: 'SDR', other: 'SDR', sdr: 'SDR' }[c.head] || null });
  for (const [unit, rs] of Object.entries(R)) {
    const cs = CR[unit]; if (!cs) continue; const usedC = new Set();
    for (const r of rs.slice().sort((a, b) => a.date.localeCompare(b.date))) {
      const c = cs.find((y, i) => !usedC.has(i) && y.ph && Math.abs(y.amount - r.amount) < Math.max(1, 0.01 * y.amount) && Math.abs(dayDiff(y.date, r.date)) <= 45);
      if (c) { usedC.add(cs.indexOf(c)); r.ph = c.ph; }
    }
  }
  const M = {};
  const u = (k) => (M[k] ||= { av: 0, gst: 0, sdr: 0, un: 0, other: 0, k: 0, back: 0, sdrPaid: 0, refund: 0, tds: 0, returned: 0, nReturned: 0, cancelled: 0, nCancelled: 0 });
  for (const unit of new Set([...Object.keys(R), ...Object.keys(P)])) {
    const x = u(unit), rs = R[unit] || [], ps0 = P[unit] || [];
    const own = BR[unit] ? pairReturns(BR[unit].map((b) => ({ ...b, bounced: true })), ps0).used : new Set(); // the bounce entries of cheques already marked Bounced
    const ps = ps0.filter((p) => !own.has(p.key));
    const { used, returned } = pairReturns(rs.filter((r) => !r.other && !r.sdrRefund), ps);
    for (const r of rs) {
      if (r.other) { x.other += r.amount; continue; }
      // stamp duty paid twice and refunded by the government (B-3904, Rafi Sir 23 Dec 2026): not the buyer's money; it
      // nets off the SDR paid out, and is not a collection
      if (r.sdrRefund) { x.sdrPaid -= r.amount; continue; }
      if (returned.has(r.key)) { x.returned += r.amount; x.nReturned++; continue; }
      if (cancelledIds.has(r.key)) { x.cancelled += r.amount; x.nCancelled++; continue; }
      x.k++; x[{ AV: 'av', GST: 'gst', SDR: 'sdr' }[r.ph] || 'un'] += r.amount;
    }
    for (const p of ps) {
      if (used.has(p.key)) continue;
      if (isSdrPay(p)) x.sdrPaid += p.amount;
      else if (p.head === 'Flat - Cancelled Refunded') x.refund += p.amount;
      else x.back += p.amount; // other money paid to the flat's ledger
    }
  }
  for (const t of tds) u(t.unit_no).tds += n(t.amt);
  return M;
}

async function summary(projectId) {
  await needBookProject(projectId);
  await cancellations.loadAliases();
  const [bk, M] = await Promise.all([bookings(projectId), booksByUnit(projectId)]);
  const old = await crmOld(projectId);
  const seen = new Set();
  const rows = bk.map((b) => {
    seen.add(b.unit_no);
    const m = M[b.unit_no] || {};
    const books = r0((m.av || 0) + (m.gst || 0) + (m.sdr || 0) + (m.un || 0));
    const crm = r0(n(b.av) + n(b.gst) + n(b.sdr));
    const co = old[b.unit_no];
    const diff = books - crm;
    const state = !books && !crm ? 'Nothing received' : !books ? 'Only in the CRM' : !crm ? 'Only in the books' : Math.abs(diff) <= TOL ? 'Agrees' : diff > 0 ? 'More in the books' : 'More in the CRM';
    return { unit: b.unit_no, buyer: b.buyer || '', status: b.crm_status || '', av: r0(b.agreement_value),
      booksAv: r0(m.av), booksGst: r0(m.gst), booksSdr: r0(m.sdr), booksUn: r0(m.un), books, crmAv: r0(b.av), crmGst: r0(b.gst), crmSdr: r0(b.sdr), crm, diff,
      paidBack: r0(m.back), returned: r0(m.returned), nReturned: m.nReturned || 0, cancelled: r0(m.cancelled), nCancelled: m.nCancelled || 0, refund: r0(m.refund), other: r0(m.other), booksTds: r0(m.tds), crmTds: r0(b.tds), crmOld: co ? r0(co.amount) : 0, crmOldN: co ? co.n : 0, state: co && Math.abs(diff + co.amount) <= TOL && state !== 'Agrees' ? 'CRM has the cancelled buyer\'s money' : state };
  });
  // flats with money in the books but no live booking in the CRM
  for (const [unit, m] of Object.entries(M)) {
    if (seen.has(unit)) continue;
    const books = r0(m.av + m.gst + m.sdr + m.un);
    if (!books && !m.other && !m.back && !m.cancelled) continue;
    rows.push({ unit, buyer: '', status: 'No booking in the CRM', av: 0, booksAv: r0(m.av), booksGst: r0(m.gst), booksSdr: r0(m.sdr), booksUn: r0(m.un), books, crmAv: 0, crmGst: 0, crmSdr: 0, crm: 0,
      diff: books, paidBack: r0(m.back), returned: r0(m.returned), nReturned: m.nReturned || 0, cancelled: r0(m.cancelled), nCancelled: m.nCancelled || 0, refund: r0(m.refund), other: r0(m.other), booksTds: r0(m.tds), crmTds: 0, state: Math.abs(books) <= TOL ? 'Nothing received' : 'No booking in the CRM' });
  }
  // jodi flats (lib/joint-flats.js): Tally often keeps one ledger for the pair, so the pair is compared together, as one row
  const JG = await require('./joint-flats').groups(projectId);
  for (const g of JG) {
    const mine = rows.filter((r) => g.units.includes(r.unit)); if (mine.length < 2) continue;
    const sumK = (k) => mine.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    const m = { ...mine[0], unit: mine.map((r) => r.unit).join(' + '), jodi: true, buyer: [...new Set(mine.map((r) => r.buyer).filter(Boolean))].join(' / '), status: [...new Set(mine.map((r) => r.status).filter(Boolean))].join(' / ') };
    for (const k of ['av', 'booksAv', 'booksGst', 'booksSdr', 'booksUn', 'books', 'crmAv', 'crmGst', 'crmSdr', 'crm', 'paidBack', 'returned', 'nReturned', 'cancelled', 'nCancelled', 'refund', 'other', 'booksTds', 'crmTds', 'crmOld', 'crmOldN']) m[k] = sumK(k);
    m.diff = m.books - m.crm;
    m.state = !m.books && !m.crm ? 'Nothing received' : !m.books ? 'Only in the CRM' : !m.crm ? 'Only in the books' : Math.abs(m.diff) <= TOL ? 'Agrees' : m.diff > 0 ? 'More in the books' : 'More in the CRM';
    for (const r of mine) rows.splice(rows.indexOf(r), 1);
    rows.push(m);
  }
  const noUnit = await db.one(`select count(*)::int as k, coalesce(sum(amount), 0) as amt from acc_receipts where book = $1 and coalesce(payment_head, '') <> '' and coalesce(unit_no, '') = '' and not (coalesce(head, '') ~* 'eoi' or coalesce(payer_name, '') ~* 'eoi' or coalesce(payer_type, '') ~* 'eoi' or coalesce(remark, '') ~* '\\meoi\\M') and ${RECEIVED_SQL}`, [books_.cur()]);
  const src = await db.one("select source, count(*)::int as k from acc_receipts where book = $1 group by 1 order by 2 desc limit 1", [books_.cur()]);
  const tot = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  const by = {}; for (const r of rows) { const x = (by[r.state] ||= { n: 0, diff: 0 }); x.n++; x.diff += r.diff; }
  return { rows: rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)), totals: { books: tot('books'), crm: tot('crm'), booksAv: tot('booksAv'), crmAv: tot('crmAv'), booksGst: tot('booksGst'), crmGst: tot('crmGst'),
    booksSdr: tot('booksSdr'), crmSdr: tot('crmSdr'), booksUn: tot('booksUn'), paidBack: tot('paidBack'), returned: tot('returned'), nReturned: tot('nReturned'), cancelled: tot('cancelled'), nCancelled: tot('nCancelled'), refund: tot('refund'), other: tot('other'), booksTds: tot('booksTds'), crmTds: tot('crmTds') },
  byState: by, noUnit: { k: noUnit.k, amt: r0(noUnit.amt) }, source: src ? src.source : null };
}

// CRM receipts on a present booking that are a cancelled buyer's payment (the old buyer's money moved onto the new booking).
async function crmOld(projectId, unit = null) {
  if (unit != null && !Array.isArray(unit)) unit = [unit];
  const CP = await cancellations.cancelPayments(); if (!CP.length) return {};
  const rows = await db.q(`select r.id, u.unit_no, r.received_on, r.amount, r.instrument_no,
      (select json_agg(y.name) from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = b.id) as names from receipts r join bookings b on b.id = r.booking_id join units u on u.id = b.unit_id
     where u.project_id = $1 and b.status = 'active' and r.status = 'approved' ${unit ? 'and u.unit_no = any($2::text[])' : ''}`, unit ? [projectId, unit] : [projectId]);
  const mo = cancellations.matchOld(rows.map((r) => ({ key: r.id, unit: r.unit_no, amount: n(r.amount), date: iso(r.received_on), ref: r.instrument_no })), CP);
  const out = {};
  // a cancelled buyer who is the present buyer too (moved to this flat, or the flat renumbered) is not an old buyer here
  for (const r of rows) { const c = mo.get(r.id); if (!c || (Array.isArray(r.names) && r.names.some((nm) => cancellations.sameName(c.name, nm)))) continue; const x = (out[r.unit_no] ||= { amount: 0, n: 0, ids: [], list: [] }); x.amount += n(r.amount); x.n++; x.ids.push(r.id); x.list.push({ id: r.id, date: iso(r.received_on), amount: n(r.amount), name: c.name, old: c.old_unit, by: c.by, ref: r.instrument_no, txn: c.txn }); }
  return out;
}

// One flat: every receipt on both sides, paired by amount (dates up to 7 days apart, then up to 45 days as "date differs").
async function detail(projectId, unit) {
  await needBookProject(projectId);
  await cancellations.loadAliases();
  // a jodi pair comes as "A-802 + A-803": both flats' receipts, on both sides, are matched together
  const units = String(unit).split('+').map((x) => x.trim()).filter(Boolean);
  const bks = (await bookings(projectId)).filter((x) => units.includes(x.unit_no));
  const b = bks.length ? { ...bks[0], ids: bks.map((x) => x.id), buyer: [...new Set(bks.map((x) => x.buyer).filter(Boolean))].join(' / '), agreement_value: bks.reduce((a, x) => a + n(x.agreement_value), 0) } : null;
  const books = (await db.q(`select id, unit_no, ref_id, txn_date, bank, amount, payment_head, payer_name, payer_type, cheque_status, description, remark, source from acc_receipts
    where book = $1 and unit_no = any($2::text[]) and coalesce(head, '') <> 'Internal transfer' order by txn_date, id`, [books_.cur(), units]))
    .map((r) => ({ id: r.id, unit: r.unit_no, ref: r.ref_id, date: iso(r.txn_date), bank: r.bank, amount: n(r.amount), head: r.payment_head || 'Unclassified', payer: r.payer_name, other: r.payer_type === 'Other / earlier buyer', gross: (() => { const g = grossOf(r); return Math.abs(g - n(r.amount)) > 0.009 ? g : null; })(), bounced: !received(r.cheque_status), notFound: r.cheque_status === 'Not found on statement', desc: r.description, remark: r.remark }));
  for (const j of await journalReceipts(units)) books.push({ id: j.id, unit: j.unit, ref: j.ref, date: j.date, bank: 'Journal (from ' + j.from + ')', amount: j.amount, head: 'AV', payer: j.ledger, other: false, gross: null, journal: true, source: 'Tally journal', remark: j.narration });
  const paid = (await db.q('select ref_id, txn_date, bank, amount, head, description, remark from acc_payments where book = $1 and unit_no = any($2::text[]) order by txn_date, id', [books_.cur(), units]))
    .map((p) => ({ ref: p.ref_id, date: iso(p.txn_date), bank: p.bank, amount: n(p.amount), head: p.head, desc: p.description, remark: p.remark }));
  if (b) {
    const nm = (await db.q('select y.name from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = any($1::int[])', [b.ids])).map((x) => x.name);
    const pp = (await db.q('select payee, description, amount from acc_payments where book = $1 and unit_no = any($2::text[])', [books_.cur(), units])).map((p) => ({ payee: p.payee, desc: p.description, amount: n(p.amount) }));
    const E = earlierLedgers(books.filter((x) => !x.other && !x.bounced).map((x) => ({ payer: x.payer, amount: x.amount })), nm, pp);
    for (const x of books) if (!x.other && E.has(key(x.payer))) { x.other = true; x.earlier = true; }
  }
  const crm = b ? (await db.q(`select r.id, r.received_on, r.amount, r.mode, r.bank, r.instrument_no, r.status, r.note,
      coalesce((select sum(s.amount) from receipt_splits s where s.receipt_id = r.id and s.head = 'tds'), 0) as tds,
      (select string_agg(s.head || ' ' || s.amount::text, ', ' order by s.head) from receipt_splits s where s.receipt_id = r.id and s.amount > 0) as split
    from receipts r where r.booking_id = any($1::int[]) order by r.received_on, r.id`, [b.ids]))
    .map((r) => ({ id: r.id, date: iso(r.received_on), amount: n(r.amount) - n(r.tds), tds: n(r.tds), mode: r.mode, bank: r.bank, ref: r.instrument_no, status: r.status, split: r.split, note: r.note })) : [];
  // cheques that came back (deposit and return both in the books) are set aside, as the CRM leaves them out
  const rk = books.filter((x) => !x.bounced && !x.other).map((x) => ({ key: x.id, amount: x.amount, date: x.date, ref: x }));
  const pk0 = paid.map((p, i) => ({ key: 'p' + i, head: p.head, desc: p.desc, amount: p.amount, date: p.date, ref: p }));
  // a cheque already marked Bounced takes its own return entry first (not the same cheque deposited again)
  const ownRet = pairReturns(books.filter((x) => x.bounced && !x.other).map((x) => ({ key: 'b' + x.id, amount: x.amount, date: x.date, bounced: true })), pk0).used;
  for (const p of pk0) if (ownRet.has(p.key)) p.ref.isReturn = true;
  const pk = pk0.filter((p) => !ownRet.has(p.key));
  pairReturns(rk, pk);
  for (const r of rk) if (r.returnedOn) r.ref.returnedOn = r.returnedOn;
  const { receiptIds: cIds } = await cancellations.inBooks((await db.q('select * from acc_cancellations where book = $1 and unit_no = any($2::text[]) order by cancel_date nulls last, id', [books_.cur(), units])).filter((c) => !(b && b.buyer && cancellations.sameName(c.client, b.buyer))));
  for (const x of books) if (cIds.has(x.id) && !x.returnedOn) x.cancelledBuyer = true;
  const cancelled = await db.q('select cancel_date, client, received, refund_status from acc_cancellations where book = $1 and unit_no = any($2::text[]) order by cancel_date nulls last, id', [books_.cur(), units]);
  for (const p of pk) if (p.returnOf) p.ref.isReturn = true;
  // pair
  const CPs = await cancellations.cancelPayments();
  if (CPs.length) {
    const nm2 = b ? (await db.q('select y.name from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = any($1::int[])', [b.ids])).map((x) => x.name) : [];
    const mb = cancellations.matchOld(books.filter((x) => !x.cancelledBuyer && !x.bounced).map((x) => ({ key: x.id, unit: x.unit, amount: x.amount, gross: x.gross, date: x.date, payer: stripUnit(x.payer), current: nm2 })), CPs.filter((c) => !nm2.some((y) => cancellations.sameName(c.name, y))));
    for (const x of books) if (mb.has(x.id)) { x.cancelledBuyer = true; x.oldName = mb.get(x.id).name; }
    const coAll = await crmOld(projectId, units);
    const co = { list: units.flatMap((x) => (coAll[x] ? coAll[x].list : [])) };
    if (co.list.length) for (const c of crm) { const o = co.list.find((y) => y.id === c.id); if (o) { c.oldBuyer = o.name || true; } }
  }
  const L = books.filter((x) => !x.bounced && !x.other && !x.returnedOn && !x.cancelledBuyer), C = crm.filter((x) => x.status === 'approved' && x.amount > 0 && !x.oldBuyer);
  const usedC = new Set();
  for (const tol of [7, 45]) for (const x of L) {
    if (x.pair) continue;
    const hit = C.filter((c) => !usedC.has(c.id) && (Math.abs(c.amount - x.amount) < 1 || (x.gross && Math.abs(c.amount - x.gross) < 1)) && Math.abs(dayDiff(c.date, x.date)) <= tol).sort((p, q) => Math.abs(dayDiff(p.date, x.date)) - Math.abs(dayDiff(q.date, x.date)))[0];
    if (hit) { usedC.add(hit.id); x.pair = hit.id; hit.pair = x.id; x.days = hit.days = dayDiff(hit.date, x.date); }
  }
  // one entry on one side for several on the other (a deposit entered once in Tally, split into AV, GST and SDR in the
  // CRM, or two cheques banked together): up to 6 entries within 7 days that add up, to the rupee or within the charges
  const combo = (one, many, amt) => {
    const cand = many.filter((m) => !m.pair && Math.abs(dayDiff(m.date, one.date)) <= 7 && m.amount < amt(one) + 1).slice(0, 20);
    const want = amt(one), tol = Math.max(1, Math.min(5000, want * 0.01));
    let found = null, steps = 0;
    const dfs = (k, sum, pick) => { if (found || ++steps > 5000) return; if (pick.length > 1 && Math.abs(sum - want) <= tol) { found = pick.slice(); return; } if (k >= cand.length || pick.length >= 6 || sum > want + tol) return; pick.push(cand[k]); dfs(k + 1, sum + cand[k].amount, pick); pick.pop(); dfs(k + 1, sum, pick); };
    dfs(0, 0, []);
    return found;
  };
  for (const x of L) { if (x.pair) continue; const f = combo(x, C, (y) => y.gross || y.amount); if (f) { x.pair = f.map((c) => c.id).join(','); x.split = f.length; for (const c of f) { c.pair = x.id; c.split = f.length; } } }
  for (const c of C) { if (c.pair) continue; const f = combo(c, L, (y) => y.amount); if (f) { c.pair = f.map((x) => x.id).join(','); c.split = f.length; for (const x of f) { x.pair = c.id; x.split = f.length; } } }
  return { cancelled: cancelled.map((c) => ({ ...c, cancel_date: iso(c.cancel_date), received: n(c.received) })), booking: b ? { unit, jodi: units.length > 1, buyer: b.buyer, av: r0(b.agreement_value), status: b.crm_status } : { unit, buyer: '', av: 0, status: 'No booking in the CRM' }, books, paid, crm,
    unmatched: { books: L.filter((x) => !x.pair).length, crm: C.filter((c) => !c.pair).length } };
}

module.exports = { summary, detail, crmOld };
