// Sync with Tally: the ERP brought in line with Tally's four registers without losing what staff filled.
// DATABASE_URL=postgres://... node scripts/test-tally-sync.js   (a fresh database)
require('./login-code-helper');
const assert = require('assert/strict');
process.env.PORT = process.env.PORT || '3994';
const server = require('./dev-server');
const db = require('../lib/db');
const XW = require('../lib/xlsx-write');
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
const R30 = 'Yes Bank Ltd RERA 092872400000501 - 30%', HD = 'HDFC Bank A/c No. 99907178678650', RAFI = 'Syed Rafi Ishaq - Current A/c', MUB = 'Mubeen Sir – Reimbursement';
const reg = (title, vouchers, period = '1-Oct-26 to 31-Oct-26') => XW.write([{ name: 'Sheet1', rows: [['M/S. PRIME REALTORS'], ['Maharashtra,India'], [title], [period],
  ['Date', 'Particulars', '', '', 'Vch Type', 'Vch No.', 'Debit', 'Credit'], ['', '', '', '', '', '', 'Amount', 'Amount'], ...vouchers.flat(), ['Total:', null, null, null, null, null, null, 1]] }]);
const V = (date, type, no, lines) => lines.map(([ledger, dr, cr], i) => (i === 0 ? [date, ledger, '', '', type, String(no), dr, cr] : ['', ledger, '', '', '', '', dr, cr]));
const b64 = (b) => b.toString('base64');

(async () => {
  const admin = client();
  await admin('/api/session', { action: 'setup', name: 'Admin', username: 'admin', password: 'admin-password-1' });
  const files = (R, P, C, J) => [['Receipts.xlsx', R], ['Payments.xlsx', P], ['Contra.xlsx', C], ...(J ? [['Journal.xlsx', J]] : [])].map(([name, x]) => ({ name, data: b64(x) }));
  // what the ERP had: the first Tally import (October)
  const R1 = reg('Receipt Register', [V('2026-10-03', 'Receipt', 6, [[RAFI, null, 1000000], [HD, 1000000, null]])]);
  const P1 = reg('Payment Register', [
    V('2026-10-05', 'Payment', 1734, [['SKYWAY RMC PLANTS PVT LTD', 400000, null], [R30, null, 400000]]),
    V('2026-10-06', 'Payment', 1509, [[RAFI, 300000, null], ['Mubeen Sir', 200000, null], [R30, null, 500000]]),
    V('2026-10-07', 'Payment', 1510, [['Old Vendor', 25000, null], [R30, null, 25000]]),
    V('2026-10-08', 'Payment', 1511, [['Cement Co', 90000, null], [R30, null, 90000]]),
  ]);
  const C1 = reg('Contra Register', [V('2026-10-09', 'Contra', 12, [[R30, 100000, null], [HD, null, 100000]])]);
  let pay;
  await step('the first import (before Sync existed): a voucher with two ledgers is now one row per ledger', async () => {
    const im = await admin('/api/accounts', { action: 'tally-import', files: files(R1, P1, C1) });
    assert.equal(im.ok, true, im.error);
    pay = (await admin('/api/accounts?reg=payments&limit=100')).rows;
    const v = pay.filter((r) => /^P2627-1509\//.test(r.ref_id)).sort((a, b) => a.ref_id.localeCompare(b.ref_id));
    assert.deepEqual(v.map((r) => [r.payee, Number(r.amount)]), [[RAFI, 300000], ['Mubeen Sir', 200000]]);
    assert.equal(v[0]._split.total, 500000);
    // each part names only its own ledger, so searching one ledger finds only its own part (16 Nov 2026)
    assert.ok(!/Mubeen/.test(v[0].description) && !/Rafi/.test(v[1].description), v.map((x) => x.description).join(' | '));
    assert.equal((await admin('/api/accounts?reg=payments&q=Mubeen Sir')).amount, 200000);
  });
  await step('the ERP as it was on the live site: old single rows, staff work, ERP entries', async () => {
    const u = (await db.one("select id from users where username = 'admin'")).id;
    // the old import kept a two-ledger voucher as one row under its biggest ledger
    await db.q("delete from acc_payments where ref_id like 'P2627-1509/%'");
    await db.q("insert into acc_payments (book, imported, source, ref_id, txn_date, bank, amount, head, payee, remark, created_by) values ('signature', true, 'Tally', 'P2627-1509', '2026-10-06', 'Yes RERA 30% (0501)', 500000, $1, $1, 'Tally Payment 1509 · several ledgers in one voucher', $2)", [RAFI, u]);
    // the old import gave a voucher Tally keeps without a number the ID R2627-
    const rb = await db.one("select bank from acc_receipts where ref_id = 'R2627-6'");
    await db.q("insert into acc_receipts (book, imported, source, ref_id, txn_date, bank, amount, head, payer_name, created_by) values ('signature', true, 'Tally', 'R2627-', '2026-10-26', $1, 1861000, 'Loan', 'Partner Loan A/c', $2)", [rb.bank, u]);
    // staff split Skyway's payment with invoice numbers, and filled a bill on Cement Co
    const sky = pay.find((r) => r.ref_id === 'P2627-1734');
    const s = await admin('/api/accounts', { action: 'split-row', reg: 'payments', id: sky.id, parts: [{ head: 'RMC', amount: 150000, bill_no: 'INV-1' }, { head: 'RMC', amount: 250000, bill_no: 'INV-2' }] });
    assert.equal(s.ok, true, s.error);
    await db.q("update acc_payments set head = 'Cement', bill_no = 'CB-77', vendor_pan = 'AAAPC1234C' where ref_id = 'P2627-1511'");
    // two entries made in the ERP: one Tally later took (a day later), one it has not
    for (const [d, a, p] of [['2026-10-20', 70000, 'Electric Co'], ['2026-10-21', 12000, 'Tea Stall']]) {
      const r = await admin('/api/accounts', { action: 'save', reg: 'payments', data: { txn_date: d, bank: 'Yes RERA 30% (0501)', amount: a, payee: p } });
      assert.ok(r.ok || r.id || r.row, JSON.stringify(r).slice(0, 200));
    }
  });
  // Tally now: 1510 deleted, 1511 changed, 1512 new, 1520 = the ERP's Electric Co entry, and a journal
  const P2 = reg('Payment Register', [
    V('2026-10-05', 'Payment', 1734, [['SKYWAY RMC PLANTS PVT LTD', 400000, null], [R30, null, 400000]]),
    V('2026-10-06', 'Payment', 1509, [[RAFI, 300000, null], ['Mubeen Sir', 200000, null], [R30, null, 500000]]),
    V('2026-10-08', 'Payment', 1511, [['Cement Co', 95000, null], [R30, null, 95000]]),
    V('2026-10-12', 'Payment', 1512, [['Steel Co', 60000, null], ['TDS on Contract', null, 1200], [R30, null, 58800]]),
    V('2026-10-21', 'Payment', 1520, [['Electric Co', 70000, null], [R30, null, 70000]]),
    V('2026-10-22', 'Payment (HDFC)', 1511, [['Courier Co', 3000, null], [HD, null, 3000]]), // a second voucher type numbered alike
  ]);
  const R2 = reg('Receipt Register', [V('2026-10-03', 'Receipt', 6, [[RAFI, null, 1000000], [HD, 1000000, null]]),
    V('2026-10-26', 'Receipt', '', [['Partner Loan A/c', null, 1861000], [HD, 1861000, null]]), V('2026-10-27', 'Receipt', '', [['Partner Loan A/c', null, 5000], [HD, 5000, null]])]);
  const J2 = reg('Journal Register', [V('2026-10-16', 'Journal', 314, [[RAFI, 50000, null], [MUB, null, 50000]])]);
  let pv;
  await step('check against Tally: nothing changes, and it says what would', async () => {
    pv = await admin('/api/accounts', { action: 'tally-sync-preview', files: files(R2, P2, C1, J2) });
    assert.equal(pv.status, 200, pv.error);
    assert.deepEqual(pv.period, { from: '2026-10-01', to: '2026-10-31', sameForAll: true });
    const p = pv.payments; if (process.env.DBG) console.log(JSON.stringify(p, null, 1));
    assert.equal(p.same, 2); // Skyway (split by staff, same ledger total) and the contra
    assert.equal(p.replace, 3); // 1509 (old single row), 1511 (amount changed), Electric Co (the ERP's entry, a day off in Tally) assert.equal(p.add, 1); assert.equal(p.remove, 1); assert.equal(p.erpOnly, 1);
    assert.equal(p.erpOnlyRows[0].who, 'Tea Stall');
    assert.equal(pv.journals.now, 1);
    assert.deepEqual([pv.receipts.same, pv.receipts.add, pv.receipts.remove], [3, 1, 0]); // receipt 6, the contra, the numberless voucher found as R2627-; the new numberless one added
    assert.equal((await admin('/api/accounts?reg=payments&q=Steel')).total, 0);
  });
  await step('sync: the ERP follows Tally, staff work stays, every ledger matches but the ERP-only entry', async () => {
    // the files go up in parts first, as the page sends them
    const parts = [];
    for (const f of files(R2, P2, C1, J2)) { const id = 'x' + Math.random().toString(36).slice(2, 10); const half = Math.ceil(f.data.length / 2);
      for (let i = 0; i < 2; i++) assert.equal((await admin('/api/accounts', { action: 'file-part', id, part: i, of: 2, data: f.data.slice(i * half, (i + 1) * half) })).ok, true);
      parts.push({ name: f.name, fileId: id }); }
    const r = await admin('/api/accounts', { action: 'tally-sync', files: parts });
    assert.equal(r.ok, true, r.error);
    const rows = (await admin('/api/accounts?reg=payments&limit=200')).rows, by = (re) => rows.filter((x) => re.test(x.ref_id || '')).sort((a, b) => a.ref_id.localeCompare(b.ref_id));
    assert.deepEqual(by(/^P2627-1734\//).map((x) => x.bill_no), ['INV-1', 'INV-2']); // staff split untouched
    assert.deepEqual(by(/^P2627-1509/).map((x) => [x.ref_id, x.payee, Number(x.amount)]), [['P2627-1509/1', RAFI, 300000], ['P2627-1509/2', 'Mubeen Sir', 200000]]);
    assert.equal(by(/^P2627-1510/).length, 0);
    const c = by(/^P2627-1511$/)[0]; assert.equal(Number(c.amount), 95000); assert.equal(c.head, 'Cement'); assert.equal(c.bill_no, 'CB-77'); assert.equal(c.vendor_pan, 'AAAPC1234C');
    assert.deepEqual(by(/^P2627-1512\//).map((x) => [x.payee, Number(x.amount)]), [['Steel Co', 60000], ['TDS on Contract', -1200]]);
    assert.equal(rows.find((x) => x.payee === 'Courier Co').ref_id, 'P2627-1511.2'); // numbered alike in Tally: still its own row
    const el = rows.filter((x) => x.payee === 'Electric Co'); assert.equal(el.length, 1); // not added twice
    assert.equal(el[0].ref_id, 'PO00001'); assert.equal(el[0].txn_date.slice(0, 10), '2026-10-21'); // its ERP ID kept, Tally's date
    assert.ok((await db.one("select tally_at from acc_payments where ref_id = 'PO00001'")).tally_at); // never sent to Tally again
    const j = (await admin('/api/accounts?reg=journals')).rows; assert.equal(j.length, 2); assert.ok(j.every((x) => x.ref_id === 'J2627-314'));
    assert.deepEqual(r.check.different.map((x) => x.ledger), ['Tea Stall']);
    const rafiT = (r.check.different.find((x) => x.ledger === RAFI)); assert.equal(rafiT, undefined);
    // a second sync with the same registers changes nothing
    const again = await admin('/api/accounts', { action: 'tally-sync-preview', files: files(R2, P2, C1, J2) });
    assert.equal(again.payments.replace + again.payments.add + again.payments.remove, 0); assert.equal(again.receipts.replace + again.receipts.add + again.receipts.remove, 0);
    const rr = (await admin('/api/accounts?reg=receipts&limit=50')).rows.map((x) => x.ref_id).sort();
    assert.ok(rr.includes('R2627-N2026102701'), rr.join(','));
    const page = await admin('/api/accounts?view=import'); assert.equal(page.lastSync.after.period.from, '2026-10-01');
  });
  await step('journals are read only in the ERP', async () => {
    const j = (await admin('/api/accounts?reg=journals')).rows[0];
    const r = await admin('/api/accounts', { action: 'save', reg: 'journals', id: j.id, data: { ledger: 'X' } }); assert.equal(r.status, 400);
    assert.equal((await admin('/api/accounts?reg=journals')).can.enter, false);
  });
  // Tally's Debit Note Register, as Prime Realtors exports it (14 Nov 2026), plus one October note to test Sync leaves it alone
  const DN = reg('Debit Note Register', [
    [...V('2026-06-18', 'Debit Note', 1, [['UMESH CHANDRA VISHW(Narayan Patra)', 39459, null], ['Khadi, Reti, Cement, M.S Plate, Patra', null, 39459]]), ['', 'Debit Note Recd from Umeshchandra Vishwakarma']],
    [...V('2026-06-18', 'Debit Note', 2, [['SKYWAY RMC PLANTS PVT LTD', 15340, null], ['RMC - M - 60', null, 13000], ['CGST - Purchase', null, 1170], ['SGST - Purchase', null, 1170]]), ['', 'Credit Note Recd from Party Agst. Inv.No.2026-27060406 Vide Credit Note No.CN-00143/26-27 dt.30/06/26']],
    [...V('2026-08-07', 'Debit Note', 3, [['N M Creation LLP', 237400, null], ['RMC - M -35', null, 237400]]), ['', 'Column Concrete Break with Staging Total Rs.2,37,400/-']],
    V('2026-10-15', 'Debit Note', 4, [['Cement Co', 5000, null], ['Cement', null, 5000]]),
  ], '1-Apr-24 to 31-Mar-27');
  await step('Debit Note Register: read and checked, then brought in under Debit / Credit notes (not Journals)', async () => {
    const pv2 = await admin('/api/accounts', { action: 'tally-notes-preview', files: [{ name: 'Debit_Note.xlsx', data: b64(DN) }] });
    assert.equal(pv2.status, 200, pv2.error);
    assert.deepEqual(pv2.period, { from: '2024-04-01', to: '2027-03-31' });
    assert.equal(pv2.summary.debitNotes, 4); assert.equal(pv2.summary.amount, 297199);
    const sky = pv2.vouchers.find((v) => v.no === '2');
    assert.deepEqual([sky.voucher, sky.party, sky.amount, sky.items], ['J2627-D2', 'SKYWAY RMC PLANTS PVT LTD', 15340, 'RMC - M - 60; CGST - Purchase; SGST - Purchase']);
    assert.match(sky.narration, /CN-00143/);
    assert.equal((await admin('/api/accounts?reg=notes')).total, 0); // the check changes nothing
    const r = await admin('/api/accounts', { action: 'tally-notes', files: [{ name: 'Debit_Note.xlsx', data: b64(DN) }] });
    assert.equal(r.ok, true, r.error); assert.equal(r.done.added, 10);
    const notes = await admin('/api/accounts?reg=notes&limit=50');
    assert.equal(notes.total, 10); assert.equal(notes.can.enter, false);
    assert.equal(notes.rows.filter((x) => x.ref_id === 'J2627-D3').map((x) => Number(x.debit || 0)).reduce((a, b) => a + b, 0), 237400);
    assert.ok((await admin('/api/accounts?reg=journals&limit=50')).rows.every((x) => x.vch_type === 'Journal')); // notes are not in Journals
    // the same register again replaces, never doubles
    const r2 = await admin('/api/accounts', { action: 'tally-notes', files: [{ name: 'Debit_Note.xlsx', data: b64(DN) }] });
    assert.equal(r2.before, 4); assert.equal((await admin('/api/accounts?reg=notes')).total, 10);
    assert.equal((await admin('/api/accounts?view=import')).lastNotes.after.vouchers, 4);
  });
  await step('Sync with Tally (without the Debit Note Register) leaves the debit notes alone', async () => {
    const pv3 = await admin('/api/accounts', { action: 'tally-sync-preview', files: files(R2, P2, C1, J2) });
    assert.equal(pv3.journals.before, 1); // only the journal, not the October debit note
    const r = await admin('/api/accounts', { action: 'tally-sync', files: files(R2, P2, C1, J2) });
    assert.equal(r.ok, true, r.error);
    assert.equal((await admin('/api/accounts?reg=notes')).total, 10);
    assert.ok(!r.check.different.some((x) => x.ledger === 'Cement'), 'a note in the ERP is not a ledger difference when its register was not uploaded');
    // a sync that includes it covers the notes too
    const all = await admin('/api/accounts', { action: 'tally-sync-preview', files: [...files(R2, P2, C1, J2).slice(0, 3), { name: 'DN.xlsx', data: b64(DN) }] });
    assert.equal(all.status, 200, all.error); assert.equal(all.journals.before, 2); assert.equal(all.journals.now, 1); // October: the journal and the debit note are covered; this upload has only the debit note
  });
  await step('a journal is linked to the payment that pays it back, and shows under it', async () => {
    const r = await admin('/api/accounts', { action: 'save', reg: 'payments', data: { txn_date: '2026-10-20', bank: 'Yes RERA 30% (0501)', amount: '50000', payee: MUB } });
    const id = r.id || (r.row && r.row.id);
    const v = await admin(`/api/accounts?view=jv&id=${id}`);
    assert.equal(v.suggest[0].ref, 'J2627-314'); assert.equal(v.suggest[0].exact, true);
    const l = await admin('/api/accounts', { action: 'jv-link', id, journal: 'J2627-314' });
    assert.equal(l.ok, true, l.error); assert.equal(l.linkedTotal, 50000); assert.equal(l.suggest.length, 0);
    const pay = (await admin('/api/accounts?reg=payments&q=Reimbursement')).rows.find((x) => x.id === id);
    assert.equal(pay._jv[0].ref, 'J2627-314'); assert.deepEqual(pay._jv[0].lines.filter((x) => x.debit).map((x) => [x.ledger, x.debit]), [[RAFI, 50000]]);
    assert.ok((await admin('/api/accounts?reg=journals')).rows.every((x) => x._paidBy && x._paidBy[0] === pay.ref_id));
    // the link survives a Sync with Tally (kept by Payment ID and voucher)
    const again = await admin('/api/accounts', { action: 'tally-sync', files: files(R2, P2, C1, J2) }); assert.equal(again.ok, true, again.error);
    assert.equal((await admin('/api/accounts?reg=payments&q=Reimbursement')).rows.find((x) => x.ref_id === pay.ref_id)._jv[0].ref, 'J2627-314');
    const u = await admin('/api/accounts', { action: 'jv-unlink', id, journal: 'J2627-314' }); assert.equal(u.linked.length, 0);
  });
  await step('a payment in the ERP twice (bank row + Tally voucher) is merged; two same-amount payments in a week each find their voucher', async () => {
    // the bank statement run added Cement Co's payment again after Tally's voucher (P2627-1511) was already in
    const d = await admin('/api/accounts', { action: 'save', reg: 'payments', data: { txn_date: '2026-10-09', bank: 'Yes RERA 30% (0501)', amount: 95000, payee: 'Cement Co', bill_no: 'DUP-1', vendor_gstin: '27AAAPC1234C1Z5' } });
    const dupRef = d.ref_id || (d.row && d.row.ref_id); assert.ok(dupRef, JSON.stringify(d).slice(0, 200));
    // two RMC payments of the same amount two days apart, entered in the ERP first, then in Tally
    for (const dt of ['2026-10-23', '2026-10-25']) assert.ok((await admin('/api/accounts', { action: 'save', reg: 'payments', data: { txn_date: dt, bank: 'Yes RERA 30% (0501)', amount: 44000, payee: 'RMC Co' } })).ok !== false);
    const P4 = reg('Payment Register', [
      V('2026-10-05', 'Payment', 1734, [['SKYWAY RMC PLANTS PVT LTD', 400000, null], [R30, null, 400000]]),
      V('2026-10-06', 'Payment', 1509, [[RAFI, 300000, null], ['Mubeen Sir', 200000, null], [R30, null, 500000]]),
      V('2026-10-08', 'Payment', 1511, [['Cement Co', 95000, null], [R30, null, 95000]]),
      V('2026-10-12', 'Payment', 1512, [['Steel Co', 60000, null], ['TDS on Contract', null, 1200], [R30, null, 58800]]),
      V('2026-10-21', 'Payment', 1520, [['Electric Co', 70000, null], [R30, null, 70000]]),
      V('2026-10-22', 'Payment (HDFC)', 1511, [['Courier Co', 3000, null], [HD, null, 3000]]),
      V('2026-10-24', 'Payment', 1530, [['RMC Co', 44000, null], [R30, null, 44000]]),
      V('2026-10-25', 'Payment', 1531, [['RMC Co', 44000, null], [R30, null, 44000]]),
    ]);
    const pv = await admin('/api/accounts', { action: 'tally-sync-preview', files: files(R2, P4, C1, J2) });
    assert.equal(pv.status, 200, pv.error);
    assert.deepEqual(pv.payments.twins.map((x) => [x.erp, x.tally]), [[dupRef, 'P2627-1511']]);
    assert.equal(pv.payments.add, 0); // both RMC vouchers found the ERP's rows, nothing added beside them
    const r = await admin('/api/accounts', { action: 'tally-sync', files: files(R2, P4, C1, J2) }); assert.equal(r.ok, true, r.error);
    const rows = (await admin('/api/accounts?reg=payments&limit=300')).rows;
    const cem = rows.filter((x) => x.payee === 'Cement Co'); assert.equal(cem.length, 1);
    assert.equal(cem[0].ref_id, 'P2627-1511'); assert.equal(cem[0].bill_no, 'CB-77'); assert.equal(cem[0].vendor_gstin, '27AAAPC1234C1Z5'); assert.match(cem[0].remark, new RegExp(dupRef));
    assert.equal(rows.filter((x) => x.payee === 'RMC Co').length, 2);
    assert.ok(!r.check.different.some((x) => x.ledger === 'Cement Co' || x.ledger === 'RMC Co'), JSON.stringify(r.check.different));
  });
  await step('a bounced cheque (Tally: the receipt, then a cheque-return payment) is left out of the flat\'s total', async () => {
    const BUY = 'A-2602 Mohammad Salim Ansari';
    const R5 = reg('Receipt Register', [V('2026-10-03', 'Receipt', 6, [[RAFI, null, 1000000], [HD, 1000000, null]]),
      V('2026-10-26', 'Receipt', '', [['Partner Loan A/c', null, 1861000], [HD, 1861000, null]]), V('2026-10-27', 'Receipt', '', [['Partner Loan A/c', null, 5000], [HD, 5000, null]]),
      V('2026-10-10', 'Receipt', 2057, [[BUY, null, 821700], [R30, 821700, null]]), V('2026-10-18', 'Receipt', 2096, [[BUY, null, 821700], [R30, 821700, null]])]);
    const P5v = [
      V('2026-10-05', 'Payment', 1734, [['SKYWAY RMC PLANTS PVT LTD', 400000, null], [R30, null, 400000]]),
      V('2026-10-06', 'Payment', 1509, [[RAFI, 300000, null], ['Mubeen Sir', 200000, null], [R30, null, 500000]]),
      V('2026-10-08', 'Payment', 1511, [['Cement Co', 95000, null], [R30, null, 95000]]),
      V('2026-10-12', 'Payment', 1512, [['Steel Co', 60000, null], ['TDS on Contract', null, 1200], [R30, null, 58800]]),
      V('2026-10-21', 'Payment', 1520, [['Electric Co', 70000, null], [R30, null, 70000]]),
      V('2026-10-22', 'Payment (HDFC)', 1511, [['Courier Co', 3000, null], [HD, null, 3000]]),
      V('2026-10-24', 'Payment', 1530, [['RMC Co', 44000, null], [R30, null, 44000]]),
      V('2026-10-25', 'Payment', 1531, [['RMC Co', 44000, null], [R30, null, 44000]]),
      V('2026-10-12', 'Payment', 1571, [[BUY, 821700, null], [R30, null, 821700]]), // the 10 Oct cheque came back
    ];
    const P5 = reg('Payment Register', P5v);
    const r = await admin('/api/accounts', { action: 'tally-sync', files: files(R5, P5, C1, J2) }); assert.equal(r.ok, true, r.error);
    assert.equal(r.done.bounces, 1);
    const f = await admin('/api/accounts?reg=receipts&q=A-2602');
    assert.equal(f.rows.length, 2); assert.equal(f.amount, 821700); assert.equal(f.notReceived.amount, 821700);
    assert.equal(f.rows.find((x) => x.ref_id === 'R2627-2057').cheque_status, 'Bounced');
    const p = (await admin('/api/accounts?reg=payments&q=A-2602')).rows[0]; assert.equal(p.head, 'Cheque returned (bounce)');
    // again: the pair stays, nothing new
    const again = await admin('/api/accounts', { action: 'tally-sync', files: files(R5, P5, C1, J2) }); assert.equal(again.ok, true, again.error);
    assert.equal(again.done.bounces, 0); assert.equal((await admin('/api/accounts?reg=receipts&q=A-2602')).amount, 821700);

    // an ERP entry split into parts (the bank check's salary file, a cheque for several bills) that Tally has split the
    // same way, or as one payment: the parts are merged onto Tally's rows, not left beside them (9 Dec 2026)
    const B30 = 'Yes RERA 30% (0501)';
    await db.q(`insert into acc_payments (book, ref_id, txn_date, bank, amount, payee, head, description, source, imported) values
      ('signature', 'PO09001/1', '2026-10-15', $1, 30000, 'Salary One', 'Salary', 'MULTIPLE PAYEE NEFT', 'Bank statement auto 15-Oct-2026', false),
      ('signature', 'PO09001/2', '2026-10-15', $1, 20000, 'Salary Two', 'Salary', 'MULTIPLE PAYEE NEFT', 'Bank statement auto 15-Oct-2026', false),
      ('signature', 'PO09002/1', '2026-10-16', $1, 10000, 'CP Firm', 'CP Commission', 'CTS CLG CP FIRM', 'Bank statement auto 16-Oct-2026', false),
      ('signature', 'PO09002/2', '2026-10-16', $1, 5000, 'CP Firm', 'CP Commission', 'CTS CLG CP FIRM', 'Bank statement auto 16-Oct-2026', false)`, [B30]);
    const P6 = reg('Payment Register', [...P5v,
      V('2026-10-15', 'Payment', 1540, [['Salary One', 30000, null], ['Salary Two', 20000, null], [R30, null, 50000]]),
      V('2026-10-16', 'Payment', 1541, [['CP Firm', 15000, null], [R30, null, 15000]])]);
    const pv6 = await admin('/api/accounts', { action: 'tally-sync-preview', files: files(R5, P6, C1, J2) });
    assert.equal(pv6.status, 200, pv6.error);
    assert.deepEqual(pv6.payments.twins.map((x) => [x.erp, x.tally]).sort(), [['PO09001/1', 'P2627-1540/1'], ['PO09001/2', 'P2627-1540/2'], ['PO09002/1', 'P2627-1541'], ['PO09002/2', 'P2627-1541']]);
    assert.ok(!pv6.payments.erpOnlyRows.some((x) => /^PO0900/.test(x.id)), JSON.stringify(pv6.payments.erpOnlyRows));
    const r6 = await admin('/api/accounts', { action: 'tally-sync', files: files(R5, P6, C1, J2) }); assert.equal(r6.ok, true, r6.error);
    const left = await db.q("select ref_id from acc_payments where ref_id like 'PO0900%'"); assert.equal(left.length, 0);
    const sal = await db.q("select ref_id, amount, remark from acc_payments where payee in ('Salary One', 'Salary Two') order by ref_id");
    assert.deepEqual(sal.map((x) => [x.ref_id, Number(x.amount)]), [['P2627-1540/1', 30000], ['P2627-1540/2', 20000]]); assert.match(sal[0].remark, /PO09001\/1/);
    const cp = await db.q("select ref_id, amount from acc_payments where payee = 'CP Firm'"); assert.deepEqual(cp.map((x) => [x.ref_id, Number(x.amount)]), [['P2627-1541', 15000]]);
  });
  console.log(`Sync with Tally: ${n} checks passed`);
  server.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
