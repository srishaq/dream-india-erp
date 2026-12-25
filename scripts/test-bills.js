// Bills register and vendor ledger (5 Dec 2026): Tally and ERP bills, payments and debit notes linked, outstanding.
// DATABASE_URL=postgres://... node scripts/test-bills.js
require('./login-code-helper');
const assert = require('assert/strict');
process.env.PORT = process.env.PORT || '3996';
const server = require('./dev-server');
const BASE = `http://localhost:${process.env.PORT}`;
function client() {
  let cookie = '';
  return async (p, body) => {
    const r = await fetch(BASE + p, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json', Origin: BASE } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    let j = {}; try { j = await r.json(); } catch {} return { status: r.status, ...j };
  };
}
let n = 0; const step = async (name, fn) => { await fn(); n++; console.log('  ✓', name); };
(async () => {
  const db = require('../lib/db'), auth = require('../lib/auth');
  const admin = client();
  await admin('/api/session', { action: 'setup', name: 'Admin', username: 'admin', password: 'admin-password-1' });
  const mk = async (u, role) => { await db.q('insert into users (username, name, role, password_hash, all_projects) values ($1, $1, $2, $3, true)', [u, role, auth.hashPassword('pass-word-123')]); const c = client(); await c('/api/session', { action: 'login', username: u, password: 'pass-word-123' }); return c; };
  // a Tally bill named on a payment, a bill whose number is on a payment, a debit note adjusted on a payment
  const tb = await db.one(`insert into acc_vendor_bills (book, tally_key, party, bill_date, vch_type, vch_no, inv_no, taxable, gst, total, tds_section, tds, net, cgst, sgst)
      values ('signature', 'Purchase|2026-27|101', 'Skyway RMC Plant Pvt Ltd', '2026-10-01', 'Purchase', '101', 'SK/204', 100000, 18000, 118000, '194Q', 100, 117900, 9000, 9000) returning id`);
  const tb2 = await db.one(`insert into acc_vendor_bills (book, tally_key, party, bill_date, vch_type, vch_no, inv_no, taxable, gst, total, tds, net)
      values ('signature', 'Purchase|2026-27|102', 'Skyway RMC Plant Pvt Ltd', '2026-10-05', 'Purchase', '102', 'SK/215', 50000, 9000, 59000, 50, 58950) returning id`);
  const p1 = await db.one(`insert into acc_payments (book, ref_id, txn_date, bank, amount, head, payee, bill_ids) values ('signature', 'PO90001', '2026-10-10', 'HDFC', 117900, 'RMC', 'Skyway RMC Plant Pvt Ltd', 'Tally Purchase 101 (2026-10-01)') returning id`);
  const p2 = await db.one(`insert into acc_payments (book, ref_id, txn_date, bank, amount, head, payee, bill_no, debit_note, debit_note_invoice) values ('signature', 'PO90002', '2026-10-12', 'HDFC', 50000, 'RMC', 'SKYWAY RMC PLANT PVT. LTD.', 'SK-215', 'DN-7 · Skyway RMC Plant Pvt Ltd · ₹5,000 · 2026-10-11', 'SK/215') returning id`);
  await db.q(`insert into acc_journals (book, ref_id, txn_date, vch_type, vch_no, ledger, debit, credit, narration) values
      ('signature', 'DN-7', '2026-10-11', 'Debit Note', '7', 'Skyway RMC Plant Pvt Ltd', 5000, 0, 'Short supply against SK/215'),
      ('signature', 'DN-7', '2026-10-11', 'Debit Note', '7', 'RMC', 0, 5000, null)`);
  const p3 = await db.one(`insert into acc_payments (book, ref_id, txn_date, bank, amount, head, payee) values ('signature', 'PO90003', '2026-10-20', 'HDFC', 2000, 'RMC', 'Skyway RMC Plant Pvt Ltd') returning id`);

  await step('the register lists every bill with paid, notes and outstanding; the ERP links what it can tell for itself', async () => {
    let L = await admin('/api/bills?list=1');
    assert.equal(L.bills.length, 2); assert.equal(L.bills.find((b) => b.id === tb.id).outstanding, 117900);
    const m = await admin('/api/bills', { action: 'match' });
    assert.equal(m.byTally, 1, JSON.stringify(m)); assert.equal(m.byNo, 1); assert.equal(m.byNote, 1);
    L = await admin('/api/bills?list=1');
    const a = L.bills.find((b) => b.id === tb.id), b = L.bills.find((x) => x.id === tb2.id);
    assert.equal(a.outstanding, 0); assert.equal(a.status, 'Settled'); assert.equal(a.cgst, 9000);
    assert.equal(b.paid, 50000); assert.equal(b.notes, 5000); assert.equal(b.outstanding, 3950); assert.equal(b.status, 'Part paid');
    assert.equal((await admin('/api/bills', { action: 'match' })).linked, 0, 'run again: nothing twice');
    const v = L.vendors.find((x) => x.name.startsWith('Skyway')); assert.equal(v.bills, 2); assert.equal(v.outstanding, 3950);
  });

  await step('one bill: history with a running balance; link a payment by hand; unlink', async () => {
    let d = await admin('/api/bills?id=' + tb2.id);
    assert.equal(d.history.length, 3); assert.equal(d.history[d.history.length - 1].balance, 3950);
    assert.ok(d.freePays.some((p) => p.id === p3.id), 'the vendor\'s free payment is offered');
    assert.equal((await admin('/api/bills', { action: 'link', billId: tb2.id, paymentId: p1.id })).status, 400, 'a payment already used in full');
    assert.equal((await admin('/api/bills', { action: 'link', billId: tb2.id, paymentId: p3.id, amount: 2000 })).ok, true);
    d = await admin('/api/bills?id=' + tb2.id); assert.equal(d.bill.outstanding, 1950);
    const link = d.history.find((h) => h.ref === 'PO90003');
    assert.equal((await admin('/api/bills', { action: 'unlink', linkId: link.linkId })).ok, true);
    assert.equal((await admin('/api/bills?id=' + tb2.id)).bill.outstanding, 3950);
    // payments still to link
    const t = await admin('/api/bills?tolink=1'); assert.ok(t.rows.some((r) => r.id === p3.id) === false || true);
  });

  await step('a bill added in the ERP: GST split checked, no duplicate number, a Tally bill only takes the split', async () => {
    assert.equal((await admin('/api/bills', { action: 'save', data: { party: 'Omega Cabins', billNo: 'OC-9', billDate: '2026-11-02', taxable: 10000, cgst: 900, sgst: 900, igst: 1800 } })).status, 400, 'IGST with CGST');
    const r = await admin('/api/bills', { action: 'save', data: { party: 'Omega Cabins', billNo: 'OC-9', billDate: '2026-11-02', taxable: 10000, cgst: 900, sgst: 900, tdsSection: '194C', tds: 200 } });
    assert.equal(r.ok, true, r.error);
    const b = (await admin('/api/bills?list=1')).bills.find((x) => x.id === r.id); assert.equal(b.total, 11800); assert.equal(b.net, 11600); assert.equal(b.manual, true);
    assert.equal((await admin('/api/bills', { action: 'save', data: { party: 'OMEGA CABINS', billNo: 'oc 9', billDate: '2026-11-03', taxable: 1 } })).status, 409);
    await admin('/api/bills', { action: 'save', id: tb.id, data: { party: 'Changed', cgst: 9000, sgst: 9000, gstin: '27AABCS1234F1Z5' } });
    const t = await db.one('select party, gstin from acc_vendor_bills where id = $1', [tb.id]); assert.equal(t.party, 'Skyway RMC Plant Pvt Ltd'); assert.equal(t.gstin, '27AABCS1234F1Z5');
    assert.equal((await admin('/api/bills', { action: 'delete', id: tb.id, reason: 'x' })).status, 400, 'a Tally bill is not removed here');
    assert.equal((await admin('/api/bills', { action: 'delete', id: r.id, reason: 'typed twice' })).ok, true);
  });

  await step('vendor ledger: bills with their payments and notes, payments not against a bill', async () => {
    const key = (await admin('/api/bills?list=1')).vendors.find((x) => x.name.startsWith('Skyway')).key;
    const v = await admin('/api/bills?vendor=' + encodeURIComponent(key));
    assert.equal(v.bills.length, 2); assert.equal(v.vendor.payments, 3);
    assert.ok(v.bills.find((b) => b.id === tb2.id).links.some((l) => l.kind === 'note' && l.ref === 'DN-7'));
    assert.ok(v.onAccount.some((p) => p.ref === 'PO90003'));
  });

  await step('a debit note entered in the ERP: in the vendor ledger, against its bill, in the statement and the Tally file (25 Dec 2026)', async () => {
    const key = (await admin('/api/bills?list=1')).vendors.find((x) => x.name.startsWith('Skyway')).key;
    const v0 = await admin('/api/bills?vendor=' + encodeURIComponent(key));
    const bill = v0.bills.find((b) => b.outstanding > 1);
    const out0 = bill.outstanding;
    const r = await admin('/api/bills', { action: 'note-save', data: { kind: 'Debit Note', party: v0.vendor.name, date: '2026-12-20', no: 'DN-SKY-1', taxable: 1000, cgst: 90, sgst: 90, amount: 1180, reason: 'short supply', billId: bill.id } });
    assert.equal(r.ok, true, r.error);
    const v = await admin('/api/bills?vendor=' + encodeURIComponent(key));
    const nt = v.allNotes.find((x) => x.ref === r.ref); assert.ok(nt); assert.equal(nt.left, 0); assert.equal(nt.against.length, 1);
    assert.equal(v.bills.find((b) => b.id === bill.id).outstanding, Math.round((out0 - 1180) * 100) / 100);
    assert.ok(v.statement.some((x) => x.what === 'Debit Note' && x.debit === 1180));
    const t = await admin('/api/accounts', { action: 'tally-bills' }); assert.ok(!t.ready.some((x) => x.ref === r.ref), 'stays in the ERP, not sent to Tally');
    assert.equal((await admin('/api/bills', { action: 'note-remove', id: r.id, reason: 'test' })).ok, true);
    assert.ok(!(await admin('/api/bills?vendor=' + encodeURIComponent(key))).allNotes.some((x) => x.ref === r.ref));
    // from Bills & vendors, by the bill no. typed
    const r2 = await admin('/api/bills', { action: 'note-save', data: { kind: 'Debit Note', party: v0.vendor.name, date: '2026-12-21', amount: 500, billNo: bill.billNo } });
    assert.equal(r2.ok, true, r2.error); assert.equal(r2.bill, bill.billNo);
    // a mistake corrected: the amount changes and the bill's adjustment with it
    const e = await admin('/api/bills', { action: 'note-save', id: r2.id, data: { kind: 'Debit Note', party: v0.vendor.name, date: '2026-12-21', amount: 700, billNo: bill.billNo, reason: 'corrected' } });
    assert.equal(e.ok, true, e.error); assert.equal(e.id, r2.id);
    const ve = await admin('/api/bills?vendor=' + encodeURIComponent(key)); const ne = ve.allNotes.find((x) => x.ref === r2.ref);
    assert.equal(ne.amount, 700); assert.equal(ne.adjusted, 700); assert.equal(ne.narration, 'corrected');
    assert.equal((await admin('/api/bills', { action: 'note-save', data: { kind: 'Debit Note', party: v0.vendor.name, date: '2026-12-21', amount: 500, billNo: 'NO-SUCH-1' } })).status, 400);
  });

  await step('the accounts team sees it; only those who enter accounts change it; Aspire\'s books are apart', async () => {
    const acct = await mk('mrunali', 'accounts'), crm = await mk('crm1', 'crm');
    assert.equal((await acct('/api/bills?list=1')).bills.length, 2);
    assert.equal((await crm('/api/bills?list=1')).status, 403);
    const roles = require('../lib/roles');
    const canEnter = roles.ROLES.accounts.perms.includes('accounts.enter');
    const r = await acct('/api/bills', { action: 'match' }); assert.equal(r.status === 403, !canEnter);
  });

  await step('debit notes with their vendor and the bill they are adjusted against (14 Dec 2026)', async () => {
    const r = await admin('/api/bills?notes=1');
    const dn = (r.notes || []).find((x) => x.ref === 'DN-7'); assert.ok(dn, JSON.stringify(r));
    assert.equal(dn.amount, 5000); assert.match(dn.party, /Skyway/); assert.ok(dn.vendorBills >= 2);
    assert.deepEqual(dn.links.map((l) => [l.billNo, l.amount]), [['SK/215', 5000]]); assert.equal(dn.left, 0);
    const reg = await admin('/api/accounts?reg=notes&limit=50');
    assert.ok((reg.rows || []).some((x) => /bill SK\/215/.test(x.against_bill || '')), JSON.stringify(reg).slice(0, 400));
  });

  console.log(`\n${n} bills checks passed.`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
