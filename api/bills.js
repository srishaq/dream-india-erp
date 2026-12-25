// Bills register and vendor ledger (lib/bills.js). The accounts team (accounts.view) sees it; accounts.enter adds bills
// and links payments and notes.
// GET  ?list=1                 every bill and every vendor, with paid, adjusted and outstanding
// GET  ?id=ID                  one bill: its history (payments, notes, running balance) and the vendor's unlinked ones
// GET  ?vendor=KEY             a vendor's ledger
// GET  ?notes=1               debit / credit notes with their vendor, the bills they are adjusted against, the vendor's open bills
// GET  ?tolink=1               payments with bill details (or under a head needing a bill) not yet against a bill
// POST {action:'save', id?, data}       add a bill (or correct one added here; a Tally bill takes only GST split, GSTIN, note)
//      {action:'link', billId, paymentId | noteRef, amount?}   {action:'unlink', linkId}   {action:'match'}
//      {action:'delete', id, reason}    a bill added here, with nothing linked
const db = require('../lib/db');
const auth = require('../lib/auth');
const audit = require('../lib/audit');
const books = require('../lib/book');
const B = require('../lib/bills');
const { has } = require('../lib/roles');
const { route, fail, str, intOr } = require('../lib/http');

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const num = (v) => { if (v == null || v === '') return null; const x = Number(String(v).replace(/[,₹\s]/g, '')); return Number.isFinite(x) ? Math.round(x * 100) / 100 : NaN; };
const view = (u) => has(u, 'accounts.view');
const edit = (u) => has(u, 'accounts.enter') || has(u, 'accounts.manage') || u.role === 'admin';

module.exports = route({
  GET: async (req, res) => {
    const u = await auth.guard(req, res, null); if (!u) return;
    if (!view(u)) throw fail(403, 'Your role does not allow this.');
    const q = req.query || {}, book = books.cur();
    if (q.id) { const d = await B.detail(intOr(q.id), book); if (!d) throw fail(404, 'That bill is not there.'); return res.json({ ...d, can: { edit: edit(u) } }); }
    if (q.notes) return res.json({ notes: await B.notesView(book), can: { edit: edit(u) } });
    if (q.vendor) return res.json({ ...(await B.vendor(String(q.vendor), book)), can: { edit: edit(u) } });
    if (q.ledgers) { // Tally's ledger names: vendors (parties of its bills) and the expense ledgers its bills use, then the rest
      const L = await require('../lib/bill-tally').known(book);
      const vend = (await db.q('select party, count(*)::int as k from acc_vendor_bills where book = $1 and not manual group by party order by k desc', [book])).map((r) => r.party);
      const exp = new Map(); for (const r of await db.q('select expense from acc_vendor_bills where book = $1 and not manual and expense is not null', [book])) for (const e of String(r.expense).split(/\s*,\s*/)) exp.set(e, (exp.get(e) || 0) + 1);
      const ex = [...exp.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
      return res.json({ vendors: vend, expense: [...new Set([...ex, ...L.filter((x) => !/^[AB]\s*-?\s*\d{3}|\d{6,}/i.test(x))])] });
    }
    if (q.tolink) return res.json({ rows: await B.toLink(book) });
    { const BT = require('../lib/bill-tally'); await BT.fromPdc(book).catch(() => null); await BT.pending(book).catch(() => null); } // PDC invoices are bills too; why a bill is not ready for Tally
    const list = await B.all(book);
    const tot = (k) => Math.round(list.reduce((a, b) => a + b[k], 0) * 100) / 100;
    return res.json({ book: books.info(book), bills: list, vendors: B.vendors(list), totals: { bills: list.length, total: tot('total'), tds: tot('tds'), paid: tot('paid'), notes: tot('notes'), outstanding: tot('outstanding') }, can: { edit: edit(u) } });
  },
  POST: async (req, res, body) => {
    const u = await auth.guard(req, res, null); if (!u) return;
    if (!edit(u)) throw fail(403, 'Only the accounts team can change bills.');
    const d = body || {}, a = d.action, book = books.cur();
    const log = (action, id, before, after, note) => audit.record(db.q, { user: u, action, entity: 'vendor-bill', entityId: id, before, after, note });

    if (a === 'save') {
      const x = d.data || {}, id = intOr(d.id);
      const cur = id ? await db.one('select * from acc_vendor_bills where id = $1 and book = $2', [id, book]) : null;
      if (id && !cur) throw fail(404, 'That bill is not there.');
      const v = {};
      for (const k of ['taxable', 'cgst', 'sgst', 'igst', 'tds', 'tds_rate']) { const val = num(x[k]); if (Number.isNaN(val)) throw fail(400, `${k.toUpperCase()} is not a number.`); v[k] = val; }
      const gstin = str(x.gstin, 20) || null, note = str(x.note, 500) || null;
      if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/i.test(gstin)) throw fail(400, 'That GSTIN does not look right (15 characters).');
      if (cur && !cur.manual) {
        // a Tally bill: the GST split, GSTIN and a note only (the rest changes in Tally)
        await db.q('update acc_vendor_bills set cgst = $2, sgst = $3, igst = $4, gstin = $5, note = $6, updated_by = $7, updated_at = now() where id = $1', [id, v.cgst, v.sgst, v.igst, gstin, note, u.id]);
        await log('bill-edit', id, { cgst: cur.cgst, sgst: cur.sgst, igst: cur.igst, gstin: cur.gstin, note: cur.note }, { cgst: v.cgst, sgst: v.sgst, igst: v.igst, gstin, note });
        return res.json({ ok: true, id });
      }
      const party = str(x.party, 160); if (!party) throw fail(400, 'Write the vendor\'s name.');
      const billNo = str(x.billNo, 60); if (!billNo) throw fail(400, 'Write the bill number.');
      const date = String(x.billDate || ''); if (!DATE.test(date)) throw fail(400, 'Give the bill date.');
      if (v.taxable == null || v.taxable <= 0) throw fail(400, 'Give the taxable value.');
      if (v.igst && (v.cgst || v.sgst)) throw fail(400, 'A bill has either CGST + SGST (Maharashtra) or IGST (other state), not both.');
      const gst = Math.round(((v.cgst || 0) + (v.sgst || 0) + (v.igst || 0)) * 100) / 100;
      const total = num(x.total) != null && !Number.isNaN(num(x.total)) ? num(x.total) : Math.round((v.taxable + gst) * 100) / 100;
      if (Math.abs(total - v.taxable - gst) > 2) throw fail(400, `The total (${total}) should be the taxable value plus GST (${Math.round((v.taxable + gst) * 100) / 100}).`);
      const tds = v.tds || 0, sec = str(x.tdsSection, 60) || null;
      if (tds > total) throw fail(400, 'TDS cannot be more than the bill.');
      // the same vendor's bill number twice
      const dup = await db.one(`select id from acc_vendor_bills where book = $1 and id <> coalesce($4, 0) and regexp_replace(lower(party), '[^a-z0-9]', '', 'g') = regexp_replace(lower($2), '[^a-z0-9]', '', 'g')
          and regexp_replace(lower(coalesce(inv_no, vch_no, '')), '[^a-z0-9]', '', 'g') = regexp_replace(lower($3), '[^a-z0-9]', '', 'g')`, [book, party, billNo, id]);
      if (dup) throw fail(409, `${party}'s bill ${billNo} is already in the register.`);
      const row = [party, billNo, date, str(x.expense, 200) || null, v.taxable, gst, total, sec, v.tds_rate, tds, Math.round((total - tds) * 100) / 100, str(x.pan, 10) || null, gstin, note, v.cgst, v.sgst, v.igst];
      if (cur) {
        await db.q(`update acc_vendor_bills set party = $2, inv_no = $3, inv_date = $4, bill_date = $4, expense = $5, taxable = $6, gst = $7, total = $8, tds_section = $9, tds_rate = $10, tds = $11, net = $12, pan = $13,
            gstin = $14, note = $15, cgst = $16, sgst = $17, igst = $18, updated_by = $19, updated_at = now() where id = $1`, [id, ...row, u.id]);
        await log('bill-edit', id, { party: cur.party, inv_no: cur.inv_no, total: cur.total, tds: cur.tds }, { party, inv_no: billNo, total, tds });
        return res.json({ ok: true, id });
      }
      const r = await db.one(`insert into acc_vendor_bills (book, tally_key, manual, party, inv_no, inv_date, bill_date, expense, taxable, gst, total, tds_section, tds_rate, tds, net, pan, gstin, note, cgst, sgst, igst, source, created_by)
          values ($1, 'erp:' || md5(random()::text || clock_timestamp()::text), true, $2, $3, $4, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, 'Added in the ERP', $19) returning id`, [book, ...row, u.id]);
      await log('bill-add', r.id, null, { party, inv_no: billNo, total, tds });
      return res.json({ ok: true, id: r.id });
    }

    // a debit / credit note received from a vendor, entered here (25 Dec 2026): in the vendor's ledger and against a bill
    // if one is chosen; it stays in the ERP (not sent to Tally)
    if (a === 'note-save') {
      const x = d.data || {};
      const kind = x.kind === 'Credit Note' ? 'Credit Note' : 'Debit Note';
      const party = str(x.party, 200); if (!party) throw fail(400, 'Which vendor is the note from?');
      if (!DATE.test(String(x.date || ''))) throw fail(400, 'Enter the date of the note.');
      const v = {}; for (const k of ['taxable', 'cgst', 'sgst', 'igst', 'amount']) { const val = num(x[k]); if (Number.isNaN(val)) throw fail(400, `${k.toUpperCase()} is not a number.`); v[k] = val; }
      if (v.amount == null) v.amount = Math.round(((v.taxable || 0) + (v.cgst || 0) + (v.sgst || 0) + (v.igst || 0)) * 100) / 100;
      if (!(v.amount > 0)) throw fail(400, 'Enter the amount of the note.');
      if (v.taxable == null) v.taxable = Math.round((v.amount - (v.cgst || 0) - (v.sgst || 0) - (v.igst || 0)) * 100) / 100;
      if (Math.abs(v.taxable + (v.cgst || 0) + (v.sgst || 0) + (v.igst || 0) - v.amount) > 1) throw fail(400, 'Amount before GST + GST must add up to the note amount.');
      let billId = intOr(x.billId) || null;
      // or the bill no. typed (the vendor's invoice no.), among this vendor's bills
      if (!billId && str(x.billNo, 80)) {
        const k = B.invKey(x.billNo), mine = (await B.all(book)).filter((b) => b.vendor === B.norm(party) && (B.invKey(b.billNo) === k));
        if (!mine.length) throw fail(400, `No bill ${x.billNo} of ${party} in Bills & vendors. Check the bill no., or leave it empty.`);
        billId = mine[0].id;
      }
      const bill = billId ? await db.one('select * from acc_vendor_bills where id = $1 and book = $2', [billId, book]) : null;
      if (billId && !bill) throw fail(404, 'That bill is not there.');
      // editing a note entered here (a mistake corrected, 25 Dec 2026): the same checks; its adjustment is made again
      const editId = intOr(d.id);
      const before = editId ? await db.one('select * from acc_vendor_notes where id = $1 and book = $2 and not removed', [editId, book]) : null;
      if (editId && !before) throw fail(404, 'That note is not there.');
      const row = before
        ? await db.one(`update acc_vendor_notes set kind = $2, note_no = $3, note_date = $4, party = $5, taxable = $6, cgst = $7, sgst = $8, igst = $9, amount = $10, reason = $11, bill_id = $12 where id = $1 returning id`,
          [before.id, kind, str(x.no, 60) || null, x.date, party, v.taxable, v.cgst, v.sgst, v.igst, v.amount, str(x.reason, 500) || null, billId])
        : await db.one(`insert into acc_vendor_notes (book, kind, note_no, note_date, party, taxable, cgst, sgst, igst, amount, reason, bill_id, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
          [book, kind, str(x.no, 60) || null, x.date, party, v.taxable, v.cgst, v.sgst, v.igst, v.amount, str(x.reason, 500) || null, billId, u.id]);
      if (before) await db.q("delete from acc_bill_links where book = $1 and kind = 'note' and note_ref = $2", [book, 'VN' + row.id]);
      if (bill && kind === 'Debit Note') await B.addLink(db, { book, billId: bill.id, noteRef: 'VN' + row.id, amount: v.amount, how: 'linked by hand', user: u });
      await log(before ? 'vendor-note-edit' : 'vendor-note', row.id, before, { kind, party, amount: v.amount, bill: bill ? bill.inv_no || bill.vch_no : null });
      return res.json({ ok: true, id: row.id, ref: 'VN' + row.id, bill: bill ? bill.inv_no || bill.vch_no : null });
    }
    if (a === 'note-remove') {
      const m = await db.one('select * from acc_vendor_notes where id = $1 and book = $2 and not removed', [intOr(d.id), book]); if (!m) throw fail(404, 'That note is not there.');
      const reason = str(d.reason, 300); if (!reason) throw fail(400, 'Why is the note removed?');
      await db.q("delete from acc_bill_links where book = $1 and kind = 'note' and note_ref = $2", [book, 'VN' + m.id]);
      await db.q('update acc_vendor_notes set removed = true where id = $1', [m.id]);
      await log('vendor-note-remove', m.id, m, null, reason);
      return res.json({ ok: true });
    }
    if (a === 'link') {
      const bill = await db.one('select * from acc_vendor_bills where id = $1 and book = $2', [intOr(d.billId), book]); if (!bill) throw fail(404, 'That bill is not there.');
      const b = (await B.all(book)).find((x) => x.id === bill.id);
      let amount = num(d.amount);
      if (Number.isNaN(amount) || (amount != null && amount <= 0)) throw fail(400, 'Give the amount this settles.');
      if (d.paymentId) {
        const p = await db.one(`select p.*, coalesce((select sum(amount) from acc_bill_links where payment_id = p.id), 0) as used from acc_payments p where p.id = $1 and p.book = $2`, [intOr(d.paymentId), book]);
        if (!p) throw fail(404, 'That payment is not there.');
        const left = Math.round((Number(p.amount) - Number(p.used)) * 100) / 100;
        if (left <= 1) throw fail(400, `${p.ref_id} is already set against bills in full.`);
        if (amount == null) amount = Math.min(left, Math.max(b.outstanding, 0)) || left;
        if (amount > left + 1) throw fail(400, `Only ₹${left.toLocaleString('en-IN')} of ${p.ref_id} is not yet against a bill.`);
        const r = await B.addLink(db, { book, billId: bill.id, paymentId: p.id, amount, how: 'linked by hand', user: u });
        if (!r) throw fail(409, `${p.ref_id} is already linked to this bill.`);
        await log('bill-link', bill.id, null, { payment: p.ref_id, amount });
        return res.json({ ok: true });
      }
      const ref = str(d.noteRef, 80); if (!ref) throw fail(400, 'Choose the payment or the note.');
      const note = (await B.notes(book)).find((x) => x.ref === ref); if (!note) throw fail(404, 'That note is not there.');
      const used = Number((await db.one('select coalesce(sum(amount), 0) as s from acc_bill_links where book = $1 and note_ref = $2', [book, ref])).s);
      const left = Math.round((note.amount - used) * 100) / 100;
      if (left <= 1) throw fail(400, `${ref} is already adjusted in full.`);
      if (amount == null) amount = left;
      if (amount > left + 1) throw fail(400, `Only ₹${left.toLocaleString('en-IN')} of ${ref} is not yet adjusted.`);
      const r = await B.addLink(db, { book, billId: bill.id, noteRef: ref, amount, how: 'linked by hand', user: u });
      if (!r) throw fail(409, `${ref} is already adjusted against this bill.`);
      await log('bill-link', bill.id, null, { note: ref, amount });
      return res.json({ ok: true });
    }

    if (a === 'unlink') {
      const l = await db.one('select l.*, p.ref_id from acc_bill_links l left join acc_payments p on p.id = l.payment_id where l.id = $1 and l.book = $2', [intOr(d.linkId), book]);
      if (!l) throw fail(404, 'That link is not there.');
      await db.q('delete from acc_bill_links where id = $1', [l.id]);
      await log('bill-unlink', l.bill_id, { payment: l.ref_id, note: l.note_ref, amount: l.amount }, null);
      return res.json({ ok: true });
    }

    if (a === 'match') {
      const r = await B.matchAll(book, u);
      await log('bill-match', book, null, r);
      return res.json({ ok: true, ...r });
    }

    if (a === 'delete') {
      const b = await db.one('select * from acc_vendor_bills where id = $1 and book = $2', [intOr(d.id), book]); if (!b) throw fail(404, 'That bill is not there.');
      if (!b.manual) throw fail(400, 'A bill from Tally changes only in Tally.');
      if (await db.one('select 1 from acc_bill_links where bill_id = $1 limit 1', [b.id])) throw fail(400, 'Unlink its payments and notes first.');
      const reason = str(d.reason, 300); if (!reason) throw fail(400, 'Say why this bill is removed.');
      await db.q('delete from acc_vendor_bills where id = $1', [b.id]);
      await log('bill-delete', b.id, { party: b.party, inv_no: b.inv_no, total: b.total }, null, reason);
      return res.json({ ok: true });
    }
    throw fail(400, 'Unknown action.');
  },
});
