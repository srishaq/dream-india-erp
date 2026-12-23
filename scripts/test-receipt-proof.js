// Payment proof on receipts (9 Dec 2026): attached at entry or later, required once switched on, read to fill the form,
// bank and UTR corrected while waiting for approval. Synthetic data only.
// DATABASE_URL=postgres://... node scripts/test-receipt-proof.js
require('./login-code-helper');
const assert = require('assert/strict');
process.env.PORT = process.env.PORT || '3994';
process.env.PROOF_READ_FAKE = JSON.stringify({ mode: 'neft', amount: '1,05,000', date: '2026-12-08', reference: 'YESBN52026120812345', payerName: 'Test Buyer', payerBank: 'HDFC Bank', note: null });
const server = require('./dev-server');
const db = require('../lib/db');
const BASE = `http://localhost:${process.env.PORT}`;
function client() {
  let cookie = '';
  return async (p, body) => {
    const r = await fetch(BASE + p, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json', Origin: BASE } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    if ((r.headers.get('content-type') || '').startsWith('image/')) return { status: r.status, image: Buffer.from(await r.arrayBuffer()) };
    let j = {}; try { j = await r.json(); } catch {} return { status: r.status, ...j };
  };
}
// a small real JPEG (white 8x8)
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAAIAAgBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
const page = Buffer.concat([JPEG, Buffer.alloc(1200)]).toString('base64');
let n = 0; const step = async (name, fn) => { await fn(); n++; console.log('  ✓', name); };
(async () => {
  try {
    const admin = client();
    await admin('/api/session', { action: 'setup', name: 'Admin', username: 'admin', password: 'admin-password-1' });
    const P = await db.one("select id from projects where code = 'SIGNATURE'");
    const bld = await db.one("insert into buildings (project_id, code, name, kind) values ($1, 'Z', 'Wing Z', 'sale') returning id", [P.id]);
    const plan = (await db.one("insert into payment_plans (project_id, name) values ($1, 'Test plan') returning id", [P.id])).id;
    const un = (await db.one("insert into units (project_id, building_id, unit_no, floor, status) values ($1, $2, 'Z-101', 1, 'booked') returning id", [P.id, bld.id])).id;
    const bk = (await db.one("insert into bookings (unit_id, plan_id, booking_date, agreement_value, gst_rate, status, created_by) values ($1, $2, '2025-01-10', 10000000, 5, 'active', 1) returning id", [un, plan])).id;
    const base = { action: 'create', bookingId: bk, receivedOn: '2026-12-08', amount: '105000', mode: 'bank', bank: 'HDFC', instrumentNo: 'APP123', splits: { av: '100000', gst: '5000' } };

    await step('the proof is read to fill the form; a receipt keeps its proof and shows it', async () => {
      const r = await admin('/api/receipts', { action: 'read-proof', data: page });
      assert.equal(r.status, 200, r.error); assert.equal(r.read.amount, 105000); assert.equal(r.read.reference, 'YESBN52026120812345'); assert.equal(r.read.date, '2026-12-08');
      const c = await admin('/api/receipts', { ...base, proof: [page, page], proofName: 'gpay.jpg', proofRead: r.read });
      assert.equal(c.status, 200, c.error);
      const row = (await admin(`/api/receipts?project=${P.id}`)).rows.find((x) => x.id === c.id);
      assert.equal(row.proof_pages, 2); assert.equal(row.proof_read.reference, 'YESBN52026120812345');
      const img = await admin(`/api/receipts?proof=${c.id}&i=1`); assert.equal(img.status, 200); assert.ok(img.image.length > 1000);
      assert.equal((await admin('/api/receipts', { action: 'read-proof', data: Buffer.from('not a picture at all, just text padding padding').toString('base64') })).status, 400);
    });

    await step('once switched on, a receipt cannot be saved without its proof; one can be attached afterwards', async () => {
      const off = await admin('/api/receipts', { ...base, instrumentNo: 'NOPROOF1' }); assert.equal(off.status, 200, 'not required until switched on');
      assert.equal((await admin('/api/receipts', { action: 'settings', proofRequired: true })).proofRequired, true);
      assert.equal((await admin('/api/receipts?cfg=1')).proofRequired, true);
      const no = await admin('/api/receipts', { ...base, instrumentNo: 'NOPROOF2' }); assert.equal(no.status, 400); assert.match(no.error, /payment proof/);
      const att = await admin('/api/receipts', { action: 'proof', id: off.id, pages: [page], name: 'cheque.jpg' }); assert.equal(att.status, 200, att.error);
      assert.equal((await admin(`/api/receipts?project=${P.id}`)).rows.find((x) => x.id === off.id).proof_pages, 1);
    });

    await step('an old transfer the bank check no longer reaches is approved by hand once the ERP\'s statement shows it, quietly; without the line it is refused (23 Dec 2026)', async () => {
      const keep = await db.one("select value from acc_settings where book = 'signature' and key = 'statement_start'");
      await db.q("insert into acc_settings (book, key, value) values ('signature', 'statement_start', '2024-01-01') on conflict (book, key) do update set value = excluded.value");
      await admin('/api/receipts', { action: 'settings', proofRequired: false });
      try {
        const c = await admin('/api/receipts', { action: 'create', bookingId: bk, receivedOn: '2025-03-24', amount: '55555', mode: 'bank', bank: 'HDFC', instrumentNo: '900000000001', splits: { av: '55555' } });
        assert.equal(c.status, 200, c.error);
        const no = await admin('/api/receipts', { action: 'approve', id: c.id }); assert.equal(no.status, 409); assert.match(no.error, /not on the statement/);
        await db.q(`insert into acc_receipts (book, ref_id, txn_date, bank, amount, description, source) values ('signature', 'BSOLD1', '2025-03-24', 'HDFC', 55555, 'IMPS-900000000001-TEST BUYER-PRINCIPAL', 'Bank statement auto')`);
        const ok = await admin('/api/receipts', { action: 'approve', id: c.id });
        assert.equal(ok.status, 200, ok.error); assert.equal(ok.whatsapp, null); assert.equal(ok.mail, null);
        const row = await db.one('select status, bank_match, bank_ref from receipts where id = $1', [c.id]);
        assert.equal(row.status, 'approved'); assert.equal(row.bank_match, 'checked by hand'); assert.equal(row.bank_ref, 'BSOLD1');
      } finally {
        if (keep) await db.q("update acc_settings set value = $1 where book = 'signature' and key = 'statement_start'", [keep.value]); else await db.q("delete from acc_settings where book = 'signature' and key = 'statement_start'");
        await admin('/api/receipts', { action: 'settings', proofRequired: true });
      }
    });

    await step('bank and UTR corrected while waiting for approval, not after; a twin UTR is refused', async () => {
      const rows = (await admin(`/api/receipts?project=${P.id}`)).rows;
      const a = rows.find((x) => x.instrument_no === 'APP123'), b = rows.find((x) => x.instrument_no === 'NOPROOF1');
      const e = await admin('/api/receipts', { action: 'edit-ref', id: a.id, bank: 'HDFC Bank', instrumentNo: 'YESBN52026120812345' }); assert.equal(e.status, 200, e.error);
      assert.equal((await db.one('select instrument_no, bank from receipts where id = $1', [a.id])).instrument_no, 'YESBN52026120812345');
      assert.equal((await admin('/api/receipts', { action: 'edit-ref', id: b.id, instrumentNo: 'YESBN52026120812345' })).status, 409);
      // after entry only Accounts, the approvers and the CRM wing managers correct it (14 Dec 2026)
      const auth = require('../lib/auth');
      for (const [un, extra] of [['crmx', '{}'], ['wingx', '{receipt.fix}']]) await db.q("insert into users (username, name, role, password_hash, all_projects, extra_perms) values ($1, $1, 'crm', $2, true, $3)", [un, auth.hashPassword('pass-word-123'), extra]);
      const crm = client(); await crm('/api/session', { action: 'login', username: 'crmx', password: 'pass-word-123' });
      const wing = client(); await wing('/api/session', { action: 'login', username: 'wingx', password: 'pass-word-123' });
      assert.equal((await crm('/api/receipts', { action: 'edit-ref', id: a.id, bank: 'X' })).status, 403);
      assert.equal((await crm('/api/receipts', { action: 'proof', id: a.id, pages: [page], name: 'x.jpg' })).status, 403);
      const w = await wing('/api/receipts', { action: 'edit-ref', id: a.id, bank: 'HDFC Bank', instrumentNo: 'YESBN52026120812345' }); assert.equal(w.status, 200, w.error);
      // the date paid, wrongly entered, is corrected while the receipt waits (18 Dec 2026); never a future date
      const dw = await wing('/api/receipts', { action: 'edit-ref', id: a.id, bank: 'HDFC Bank', instrumentNo: 'YESBN52026120812345', receivedOn: '2026-11-28' }); assert.equal(dw.status, 200, dw.error);
      assert.equal(String((await db.one('select received_on::text as d from receipts where id = $1', [a.id])).d), '2026-11-28');
      assert.equal((await wing('/api/receipts', { action: 'edit-ref', id: a.id, receivedOn: '2099-01-01' })).status, 400);
      await db.q("update receipts set status = 'approved' where id = $1", [a.id]);
      // an approved receipt (yesterday's, approved by the bank check) can still have its UTR / bank corrected (16 Dec 2026)
      const ap = await wing('/api/receipts', { action: 'edit-ref', id: a.id, bank: 'ICICI Bank', instrumentNo: 'X1' }); assert.equal(ap.status, 200, ap.error);
      assert.equal((await wing('/api/receipts', { action: 'edit-ref', id: a.id, bank: 'ICICI Bank', instrumentNo: 'X1', receivedOn: '2026-11-20' })).status, 409); // approved: the date is the bank's
      const after = await db.one('select status, bank, instrument_no from receipts where id = $1', [a.id]);
      assert.deepEqual([after.status, after.bank, after.instrument_no], ['approved', 'ICICI Bank', 'X1']);
      await db.q("update receipts set status = 'rejected' where id = $1", [a.id]);
      assert.equal((await admin('/api/receipts', { action: 'edit-ref', id: a.id, instrumentNo: 'X2' })).status, 409);
    });
    await step('a transfer without its UTR on the statement is found by name, amount and date; approved once switched on', async () => {
      const y = await db.one("insert into buyers (name, phone) values ('Zoya Shabbir Mistry', '9000000001') returning id");
      await db.q('insert into booking_applicants (booking_id, buyer_id, seq) values ($1, $2, 1)', [bk, y.id]);
      const c = await admin('/api/receipts', { ...base, amount: '210000', splits: { av: '200000', gst: '10000' }, receivedOn: '2026-12-07', instrumentNo: 'GPAY-ORDER-998877', proof: [page] });
      assert.equal(c.status, 200, c.error);
      // the bank line: another reference, the buyer's name cut short; and one for someone else with the same amount
      await db.q(`insert into acc_receipts (book, ref_id, txn_date, bank, amount, description, reference) values
        ('signature', 'BSZ1', '2026-12-08', 'Yes RERA Collection 100% (0700)', 210000, 'NEFT-HDFCN52026120899-ZOYA SHABBIR MIST-HDFC0000001', 'HDFCN52026120899'),
        ('signature', 'BSZ2', '2026-12-08', 'Yes RERA Collection 100% (0700)', 210000, 'NEFT-SBIN0001-RAHUL VERMA', 'SBIN0001')`);
      const dry = await admin('/api/receipts?namedry=1'); assert.equal(dry.status, 200, dry.error);
      assert.ok(dry.wouldLink.some((w) => w.id === c.id && w.line === 'BSZ1'), JSON.stringify(dry));
      let r = await admin('/api/receipts', { action: 'bankcheck' }); assert.equal(r.status, 200, r.error);
      let row = await db.one('select status, bank_match, bank_ref from receipts where id = $1', [c.id]);
      assert.equal(row.bank_match, 'name, amount and date'); assert.equal(row.bank_ref, 'BSZ1'); assert.equal(row.status, 'pending', 'waits until switched on');
      await admin('/api/receipts', { action: 'settings', nameMatch: true });
      r = await admin('/api/receipts', { action: 'bankcheck' });
      row = await db.one('select status from receipts where id = $1', [c.id]); assert.equal(row.status, 'approved');
    });
    console.log(`\n${n} receipt proof checks passed.`);
    process.exit(0);
  } catch (e) { console.error(e); process.exit(1); }
})();
