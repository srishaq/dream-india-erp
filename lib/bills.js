// Bills register (Mrunali, 5 Dec 2026): every vendor bill with its GST split and TDS, the Payments Out made against it,
// the debit / credit notes adjusted against it, and what is still outstanding; a vendor's whole ledger on one page.
//
// The bills are acc_vendor_bills: Tally's Purchase and Journal bills (lib/tally-bills.js, Banks, heads & import →
// Vendor bills from Tally) and bills added here. A payment or a note is tied to a bill in acc_bill_links, with the
// amount it settles there (one payment may settle several bills, one bill may take several payments).
//
// Outstanding = the bill's net payable (total − TDS) − payments linked − notes adjusted.
// matchAll() links what it can tell for itself: a payment whose Bill ID(s) name the Tally voucher, a payment whose bill
// no. is one bill of that payee, and a debit note adjusted on a payment against that invoice. The rest are listed to link.
const db = require('./db');
const books = require('./book');
const { norm } = require('./tally-bills');

const n = (v) => (v == null || v === '' ? 0 : Number(v) || 0);
const r2 = (x) => Math.round(x * 100) / 100;
const iso = (d) => (d == null ? null : d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const invKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^0+/, '');
// a vendor bill: a Purchase voucher, a bill added here, or a Tally journal with GST or TDS on it, whose party is not a sale,
// tax, loan, investment or partner ledger (5 Dec 2026: Aspire's journals put "Sale of Flats" and "GST Payable" in as bills)
const NOT_VENDOR = "(sale of flat|sales? a\\/?c|gst payable|tds payable|output|investment|loan|capital|partner|drawing|provision|suspense|sundry debtor)";
const BILL_SQL = `(b.manual or coalesce(b.vch_type, '') ~* 'purchase' or coalesce(b.gst, 0) > 0 or coalesce(b.tds, 0) > 0) and b.party !~* '${NOT_VENDOR}'`;
const netOf = (b) => r2(b.net != null ? n(b.net) : n(b.total) - n(b.tds));

// every bill of the book, with what is paid and adjusted
async function all(book = books.cur()) {
  const rows = await db.q(`select b.*, coalesce(l.paid, 0) as paid, coalesce(l.notes, 0) as notes, coalesce(l.np, 0) as n_pay, coalesce(l.nn, 0) as n_note
      from acc_vendor_bills b left join (select bill_id, sum(amount) filter (where kind = 'payment') as paid, sum(amount) filter (where kind = 'note') as notes,
        count(*) filter (where kind = 'payment') as np, count(*) filter (where kind = 'note') as nn from acc_bill_links group by bill_id) l on l.bill_id = b.id
     where b.book = $1 and ${BILL_SQL} order by coalesce(b.inv_date, b.bill_date) desc nulls last, b.id desc`, [book]);
  return rows.map(shape);
}
function shape(b) {
  const net = netOf(b), paid = r2(n(b.paid)), notes = r2(n(b.notes));
  const out = r2(net - paid - notes);
  return { id: b.id, party: b.party, vendor: norm(b.party), billNo: b.inv_no || b.vch_no || '', billDate: iso(b.inv_date || b.bill_date), entered: iso(b.bill_date),
    tally: b.manual ? null : `${b.vch_type || ''} ${b.vch_no || ''}`.trim(), manual: !!b.manual, expense: b.expense || '', taxable: n(b.taxable), cgst: b.cgst == null ? null : n(b.cgst),
    sgst: b.sgst == null ? null : n(b.sgst), igst: b.igst == null ? null : n(b.igst), gst: n(b.gst), total: n(b.total), tdsSection: b.tds_section || '', tdsRate: b.tds_rate == null ? null : n(b.tds_rate),
    tds: n(b.tds), net, paid, notes, outstanding: out, nPay: Number(b.n_pay || 0), nNote: Number(b.n_note || 0), pan: b.pan || '', gstin: b.gstin || '', note: b.note || '', narration: b.narration || '',
    tallyState: b.manual ? (b.tally_at ? (String(b.tally_note || '').startsWith('Already') ? b.tally_note : 'In Tally') : b.tally_pulled_at ? 'Sent to Tally' : b.tally_note || 'Goes to Tally at the next sync') : null, pdc: !!b.pdc_id,
    status: Math.abs(out) < 1 ? 'Settled' : out < 0 ? 'Paid more than the bill' : paid + notes > 0 ? 'Part paid' : 'Not paid' };
}

// the vendors: one line per party, from the bills
function vendors(list) {
  const V = new Map();
  for (const b of list) {
    const v = V.get(b.vendor) || V.set(b.vendor, { key: b.vendor, name: b.party, bills: 0, billed: 0, tds: 0, paid: 0, notes: 0, outstanding: 0, last: null }).get(b.vendor);
    v.bills++; v.billed = r2(v.billed + b.total); v.tds = r2(v.tds + b.tds); v.paid = r2(v.paid + b.paid); v.notes = r2(v.notes + b.notes); v.outstanding = r2(v.outstanding + b.outstanding);
    if (!v.last || (b.billDate && b.billDate > v.last)) v.last = b.billDate;
  }
  return [...V.values()].sort((a, b) => b.outstanding - a.outstanding);
}

// a note voucher (Tally Debit Note / Credit Note): its party line (the vendor) and amount
async function notes(book = books.cur()) {
  const L = await db.q(`select ref_id, txn_date, vch_type, vch_no, ledger, debit, credit, narration from acc_journals where book = $1 and coalesce(vch_type, '') ~* '^(debit|credit)\\s*note' order by txn_date, ref_id, id`, [book]);
  const V = new Map();
  for (const l of L) {
    const v = V.get(l.ref_id) || V.set(l.ref_id, { ref: l.ref_id, date: iso(l.txn_date), type: l.vch_type, no: l.vch_no, lines: [], narration: '' }).get(l.ref_id);
    v.lines.push({ ledger: l.ledger, debit: n(l.debit), credit: n(l.credit) }); if (l.narration && !v.narration) v.narration = l.narration;
  }
  // the party: on a debit note the vendor is debited (the largest debit line); on a credit note, credited
  // and the notes entered in the ERP (acc_vendor_notes, 25 Dec 2026)
  const M = (await db.q('select * from acc_vendor_notes where book = $1 and not removed order by note_date, id', [book]).catch(() => []))
    .map((m) => ({ ref: 'VN' + m.id, date: iso(m.note_date), type: m.kind, no: m.note_no || '', party: m.party, vendor: norm(m.party), amount: r2(n(m.amount)), narration: m.reason || '', manual: true, id: m.id, tally: 'entered in the ERP',
      taxable: m.taxable == null ? null : n(m.taxable), cgst: m.cgst == null ? null : n(m.cgst), sgst: m.sgst == null ? null : n(m.sgst), igst: m.igst == null ? null : n(m.igst), billId: m.bill_id }));
  return [...V.values()].map((v) => {
    const dn = /^debit/i.test(v.type || '');
    const p = v.lines.filter((x) => (dn ? x.debit : x.credit) > 0 && !/gst|round|tds/i.test(x.ledger || '')).sort((a, b) => (dn ? b.debit - a.debit : b.credit - a.credit))[0]
      || v.lines.slice().sort((a, b) => Math.max(b.debit, b.credit) - Math.max(a.debit, a.credit))[0] || {};
    return { ref: v.ref, date: v.date, type: v.type, no: v.no, party: p.ledger || '', vendor: norm(p.ledger || ''), amount: r2(Math.max(n(p.debit), n(p.credit))), narration: v.narration };
  }).concat(M);
}

// links of the book, with the payment or note behind each
async function links(book = books.cur(), billIds = null) {
  return db.q(`select l.*, p.ref_id as pay_ref, p.txn_date as pay_date, p.bank as pay_bank, p.amount as pay_amount, p.payee, p.head as pay_head, p.description as pay_desc, p.tds_deducted as pay_tds,
      u.name as by_name from acc_bill_links l left join acc_payments p on p.id = l.payment_id left join users u on u.id = l.created_by
     where l.book = $1 ${billIds ? 'and l.bill_id = any($2::int[])' : ''} order by coalesce(p.txn_date, l.created_at::date), l.id`, billIds ? [book, billIds] : [book]);
}

// one bill: the bill, its payments and notes, and the payments and notes of the same vendor not yet linked to any bill
async function detail(id, book = books.cur()) {
  const raw = await db.one(`select b.*, (select sum(amount) from acc_bill_links where bill_id = b.id and kind = 'payment') as paid,
      (select sum(amount) from acc_bill_links where bill_id = b.id and kind = 'note') as notes from acc_vendor_bills b where b.id = $1 and b.book = $2`, [id, book]);
  if (!raw) return null;
  const b = shape(raw);
  const L = await links(book, [id]);
  const N = await notes(book), NB = new Map(N.map((x) => [x.ref, x]));
  const hist = L.map((l) => (l.kind === 'payment'
    ? { linkId: l.id, kind: 'payment', ref: l.pay_ref, paymentId: l.payment_id, date: iso(l.pay_date), bank: l.pay_bank, payment: n(l.pay_amount), amount: n(l.amount), head: l.pay_head, payee: l.payee, desc: l.pay_desc, how: l.how, by: l.by_name }
    : { linkId: l.id, kind: 'note', ref: l.note_ref, date: (NB.get(l.note_ref) || {}).date || null, type: (NB.get(l.note_ref) || {}).type || 'Note', amount: n(l.amount), desc: (NB.get(l.note_ref) || {}).narration || '', how: l.how, by: l.by_name }));
  // running balance, in date order
  let bal = b.net; const history = [{ kind: 'bill', date: b.billDate, ref: b.billNo, amount: b.net, balance: bal, desc: `Bill ${b.billNo || ''}: total ${b.total}${b.tds ? `, TDS ${b.tds}` : ''}` }];
  for (const h of hist.sort((x, y) => String(x.date || '').localeCompare(String(y.date || '')))) { bal = r2(bal - h.amount); history.push({ ...h, balance: bal }); }
  // suggestions: this vendor's payments and notes not linked to any bill (or with money left on them)
  const pays = await db.q(`select p.id, p.ref_id, p.txn_date, p.bank, p.amount, p.head, p.payee, p.bill_no, p.description, coalesce((select sum(amount) from acc_bill_links where payment_id = p.id), 0) as used
      from acc_payments p where p.book = $1 and coalesce(p.payee, '') <> '' order by p.txn_date desc`, [book]);
  // the payee as Tally names the vendor, or close to it (the first letters of the name, either way round)
  const near = (k) => k === b.vendor || (b.vendor.length >= 6 && k.length >= 6 && (k.startsWith(b.vendor.slice(0, 8)) || b.vendor.startsWith(k.slice(0, 8))));
  const freePays = pays.filter((p) => near(norm(p.payee)) && n(p.amount) - n(p.used) > 1)
    .sort((x, y) => (norm(y.payee) === b.vendor) - (norm(x.payee) === b.vendor))
    .map((p) => ({ id: p.id, ref: p.ref_id, date: iso(p.txn_date), bank: p.bank, amount: n(p.amount), left: r2(n(p.amount) - n(p.used)), head: p.head, billNo: p.bill_no || '', desc: p.description })).slice(0, 50);
  const usedN = new Map((await db.q('select note_ref, sum(amount) as amt from acc_bill_links where book = $1 and kind = $2 group by 1', [book, 'note'])).map((x) => [x.note_ref, n(x.amt)]));
  const freeNotes = N.filter((x) => x.vendor === b.vendor && x.amount - (usedN.get(x.ref) || 0) > 1).map((x) => ({ ...x, left: r2(x.amount - (usedN.get(x.ref) || 0)) }));
  return { bill: b, history, freePays, freeNotes };
}

// a vendor's ledger: every bill with its payments and notes, and payments / notes to them not yet against a bill
async function vendor(key, book = books.cur()) {
  const list = (await all(book)).filter((b) => b.vendor === key);
  const L = list.length ? await links(book, list.map((b) => b.id)) : [];
  const N = await notes(book);
  const NB = new Map(N.map((x) => [x.ref, x]));
  const byBill = {}; for (const l of L) (byBill[l.bill_id] ||= []).push(l.kind === 'payment'
    ? { kind: 'payment', ref: l.pay_ref, date: iso(l.pay_date), amount: n(l.amount), bank: l.pay_bank }
    : { kind: 'note', ref: l.note_ref, date: (NB.get(l.note_ref) || {}).date || null, type: (NB.get(l.note_ref) || {}).type || 'Note', amount: n(l.amount) });
  const pays = await db.q(`select p.id, p.ref_id, p.txn_date, p.bank, p.amount, p.head, p.payee, p.bill_no, coalesce((select sum(amount) from acc_bill_links where payment_id = p.id), 0) as used
      from acc_payments p where p.book = $1 and coalesce(p.payee, '') <> '' order by p.txn_date`, [book]);
  const mine = pays.filter((p) => norm(p.payee) === key);
  const usedN = new Map((await db.q('select note_ref, sum(amount) as amt from acc_bill_links where book = $1 and kind = $2 group by 1', [book, 'note'])).map((x) => [x.note_ref, n(x.amt)]));
  const myNotes = N.filter((x) => x.vendor === key);
  const v = vendors(list)[0] || { key, name: (mine[0] || {}).payee || (myNotes[0] || {}).party || key, bills: 0, billed: 0, tds: 0, paid: 0, notes: 0, outstanding: 0 };
  const onAccount = mine.filter((p) => n(p.amount) - n(p.used) > 1).map((p) => ({ id: p.id, ref: p.ref_id, date: iso(p.txn_date), amount: n(p.amount), left: r2(n(p.amount) - n(p.used)), head: p.head, billNo: p.bill_no || '', bank: p.bank }));
  const freeNotes = myNotes.filter((x) => x.amount - (usedN.get(x.ref) || 0) > 1).map((x) => ({ ...x, left: r2(x.amount - (usedN.get(x.ref) || 0)) }));
  // every note of this vendor, adjusted or not, with the bills it is set against (Accounts, 25 Dec 2026)
  const nl = myNotes.length ? await db.q(`select l.note_ref, l.amount, coalesce(b.inv_no, b.vch_no) as bill from acc_bill_links l join acc_vendor_bills b on b.id = l.bill_id where l.book = $1 and l.kind = 'note' and l.note_ref = any($2)`, [book, myNotes.map((x) => x.ref)]) : [];
  const allNotes = myNotes.map((x) => { const L2 = nl.filter((l) => l.note_ref === x.ref); const used = r2(L2.reduce((a, l) => a + n(l.amount), 0)); return { ...x, adjusted: used, left: r2(x.amount - used), against: L2.map((l) => ({ bill: l.bill || '', amount: n(l.amount) })) }; })
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  // the vendor's statement, date by date, for the download (Accounts, 25 Dec 2026): bills (net of TDS) are what we owe;
  // payments and debit notes reduce it; credit notes add to it
  const st = [
    ...list.map((b) => ({ date: b.billDate, what: 'Bill', ref: b.billNo || '', detail: [b.expense, b.tds ? `total ${b.total}, TDS ${b.tds}` : ''].filter(Boolean).join(' · '), credit: r2(netOf({ net: b.net, total: b.total, tds: b.tds })), debit: 0 })),
    ...mine.map((p) => ({ date: iso(p.txn_date), what: 'Payment', ref: p.ref_id, detail: [p.bank, p.bill_no ? 'bill ' + p.bill_no : '', p.head].filter(Boolean).join(' · '), debit: r2(n(p.amount)), credit: 0 })),
    ...myNotes.map((x) => ({ date: x.date, what: x.type, ref: x.no || x.ref, detail: x.narration || '', debit: /^debit/i.test(x.type || '') ? x.amount : 0, credit: /^credit/i.test(x.type || '') ? x.amount : 0 })),
  ].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.what === 'Bill' ? -1 : 1));
  let run = 0; const statement = st.map((r) => { run = r2(run + r.credit - r.debit); return { ...r, balance: run }; });
  return { statement, allNotes, vendor: { ...v, paidAll: r2(mine.reduce((a, p) => a + n(p.amount), 0)), payments: mine.length, onAccount: r2(onAccount.reduce((a, p) => a + p.left, 0)) },
    bills: list.sort((a, b) => String(a.billDate || '').localeCompare(String(b.billDate || ''))).map((b) => ({ ...b, links: byBill[b.id] || [] })), onAccount, freeNotes };
}

// ---- links ----
async function addLink(t, { book, billId, paymentId = null, noteRef = null, amount, how, user }) {
  return t.one(`insert into acc_bill_links (book, bill_id, kind, payment_id, note_ref, amount, how, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict do nothing returning id`, [book, billId, paymentId ? 'payment' : 'note', paymentId, noteRef, r2(amount), how, user ? user.id : null]);
}

// what can be linked without asking: see the top of this file
async function matchAll(book = books.cur(), user = null) {
  const N = await notes(book); // read before the transaction (it holds its own connection)
  return db.tx(async (t) => {
    // links the ERP made earlier to entries that are not vendor bills are taken off
    await t.q(`delete from acc_bill_links l using acc_vendor_bills b where l.bill_id = b.id and b.book = $1 and coalesce(l.how, '') <> 'linked by hand' and not (${BILL_SQL})`, [book]);
    const B = (await t.q(`select b.*, coalesce((select sum(amount) from acc_bill_links where bill_id = b.id), 0) as used from acc_vendor_bills b where b.book = $1 and ${BILL_SQL}`, [book]));
    const left = new Map(B.map((b) => [b.id, r2(netOf(b) - n(b.used))]));
    const byVch = new Map(); for (const b of B) if (b.vch_no) byVch.set(`${String(b.vch_type || '').toLowerCase()}|${b.vch_no}|${iso(b.bill_date)}`, b);
    const byVendorInv = new Map(); for (const b of B) for (const k of [invKey(b.inv_no), invKey(b.vch_no)].filter(Boolean)) { const key = `${norm(b.party)}|${k}`; (byVendorInv.get(key) || byVendorInv.set(key, []).get(key)).push(b); }
    const P = await t.q(`select p.id, p.ref_id, p.payee, p.amount, p.bill_ids, p.bill_no, p.debit_note, p.debit_note_invoice, coalesce((select sum(amount) from acc_bill_links where payment_id = p.id), 0) as used
        from acc_payments p where p.book = $1 and (coalesce(p.bill_ids, '') <> '' or coalesce(p.bill_no, '') <> '' or coalesce(p.debit_note, '') <> '') order by p.txn_date, p.id`, [book]);
    let byTally = 0, byNo = 0, byNote = 0;
    const take = async (p, bills, how) => {
      let rest = r2(n(p.amount) - n(p.used)); if (rest <= 0) return 0;
      let k = 0;
      for (let i = 0; i < bills.length && rest > 0; i++) {
        const b = bills[i], room = left.get(b.id);
        const amt = i === bills.length - 1 ? rest : Math.min(rest, Math.max(room, 0));
        if (amt <= 0) continue;
        const r = await addLink(t, { book, billId: b.id, paymentId: p.id, amount: amt, how, user });
        if (r) { k++; rest = r2(rest - amt); left.set(b.id, r2(room - amt)); }
      }
      return k;
    };
    for (const p of P) {
      if (n(p.amount) - n(p.used) <= 1) continue;
      // 1. the Tally voucher named on the payment ("Tally Purchase 123 (2026-04-01), …")
      const named = [...String(p.bill_ids || '').matchAll(/Tally\s+(.+?)\s+(\S+)\s+\((\d{4}-\d{2}-\d{2})\)/g)].map((m) => byVch.get(`${m[1].toLowerCase()}|${m[2]}|${m[3]}`)).filter(Boolean);
      if (named.length) { if (await take(p, named, 'Tally voucher on the payment')) byTally++; continue; }
      // 2. the bill no. typed on the payment, one bill of that payee with that number
      const nos = String(p.bill_no || '').split(/[,;&]+/).map(invKey).filter(Boolean);
      const hits = [...new Set(nos.flatMap((k) => byVendorInv.get(`${norm(p.payee)}|${k}`) || []))];
      if (hits.length && nos.every((k) => (byVendorInv.get(`${norm(p.payee)}|${k}`) || []).length <= 1)) { if (await take(p, hits, 'bill no. on the payment')) byNo++; }
    }
    // 3. debit notes adjusted on a payment, against an invoice of that vendor
    const NB = new Map(N.map((x) => [x.ref, x]));
    for (const p of P) {
      if (!p.debit_note) continue;
      const ref = String(p.debit_note).split(' · ')[0].trim(), note = NB.get(ref); if (!note) continue;
      const inv = invKey(p.debit_note_invoice || p.bill_no);
      const cand = (inv && byVendorInv.get(`${norm(p.payee)}|${inv}`)) || [];
      if (cand.length !== 1) continue;
      const r = await addLink(t, { book, billId: cand[0].id, noteRef: ref, amount: note.amount, how: 'debit note on the payment', user });
      if (r) byNote++;
    }
    return { byTally, byNo, byNote, linked: byTally + byNo + byNote };
  });
}

// payments that carry bill details, or are under a head that needs a bill, and are not (fully) against a bill
async function toLink(book = books.cur()) {
  const rows = await db.q(`select p.id, p.ref_id, p.txn_date, p.bank, p.amount, p.head, p.payee, p.bill_no, p.bill_ids, p.total_bill, (coalesce(h.needs_bill, false) and not (coalesce(h.bill_exempt_below, 0) > 0 and p.amount < h.bill_exempt_below)) as needs_bill,
        coalesce((select sum(amount) from acc_bill_links where payment_id = p.id), 0) as used
      from acc_payments p left join acc_heads h on h.side = 'payment' and h.name = p.head
     where p.book = $1 and p.amount > 0 and coalesce(p.head, '') <> 'Internal transfer'
       and (coalesce(p.bill_no, '') <> '' or coalesce(p.bill_ids, '') <> '' or (coalesce(h.needs_bill, false) and not (coalesce(h.bill_exempt_below, 0) > 0 and p.amount < h.bill_exempt_below)))
     order by p.txn_date desc, p.id desc`, [book]).catch(() => []);
  const vend = new Set((await db.q(`select party from acc_vendor_bills b where book = $1 and ${BILL_SQL}`, [book])).map((x) => norm(x.party)));
  return rows.filter((p) => n(p.amount) - n(p.used) > 1).map((p) => ({ id: p.id, ref: p.ref_id, date: iso(p.txn_date), bank: p.bank, amount: n(p.amount), left: r2(n(p.amount) - n(p.used)), head: p.head, payee: p.payee || '',
    billNo: p.bill_no || '', vendorHasBills: vend.has(norm(p.payee || '')), why: p.bill_no || p.bill_ids ? 'Has bill details' : 'Head needs a bill' }));
}

// Debit / credit notes with their vendor, the bills they are adjusted against and that vendor's open bills (Mrunali,
// 14 Dec 2026: "debit notes should be linked to the respective vendors and bills")
async function notesView(book = books.cur()) {
  const N = await notes(book), B = await all(book);
  const L = await db.q(`select l.id, l.note_ref, l.amount, l.how, b.inv_no, b.vch_no, b.party, coalesce(b.inv_date, b.bill_date) as d from acc_bill_links l join acc_vendor_bills b on b.id = l.bill_id where l.book = $1 and l.kind = 'note'`, [book]);
  const byVendor = new Map(); for (const b of B) (byVendor.get(b.vendor) || byVendor.set(b.vendor, []).get(b.vendor)).push(b);
  // a note's party may be spelt a little differently from the bills' (M/s, dots, spaces): matched by the same key
  return N.map((x) => {
    const mine = L.filter((l) => l.note_ref === x.ref), used = r2(mine.reduce((a, l) => a + n(l.amount), 0));
    const open = (byVendor.get(x.vendor) || []).filter((b) => b.outstanding > 1).map((b) => ({ id: b.id, billNo: b.billNo, date: b.billDate, outstanding: b.outstanding }));
    return { ...x, adjusted: used, left: r2(x.amount - used), links: mine.map((l) => ({ id: l.id, billNo: l.inv_no || l.vch_no || '', date: iso(l.d), amount: n(l.amount), how: l.how })),
      vendorBills: (byVendor.get(x.vendor) || []).length, open };
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

module.exports = { notesView, all, vendors, notes, detail, vendor, matchAll, toLink, addLink, netOf, shape, norm, invKey };
