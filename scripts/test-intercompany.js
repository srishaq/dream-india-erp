// Inter-company transfers (8 Dec 2026): Prime <-> Dream India Builders in both books, matched; Apex from one side.
// DATABASE_URL=postgres://... node scripts/test-intercompany.js
require('./login-code-helper');
const assert = require('assert/strict');
process.env.PORT = process.env.PORT || '3995';
const server = require('./dev-server');
const BASE = `http://localhost:${process.env.PORT}`;
function client() {
  let cookie = '';
  return async (p, body) => {
    const r = await fetch(BASE + p, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json', Origin: BASE } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    if (/spreadsheet/.test(ct)) return { status: r.status, xlsx: Buffer.from(await r.arrayBuffer()) };
    let j = {}; try { j = await r.json(); } catch {} return { status: r.status, ...j };
  };
}
let n = 0; const step = async (name, fn) => { await fn(); n++; console.log('  ✓', name); };
(async () => {
  const db = require('../lib/db'), auth = require('../lib/auth');
  const admin = client();
  await admin('/api/session', { action: 'setup', name: 'Admin', username: 'admin', password: 'admin-password-1' });
  const P = (book, ref, d, amt, head, payee, desc) => db.q('insert into acc_payments (book, ref_id, txn_date, bank, amount, head, payee, description) values ($1,$2,$3,$4,$5,$6,$7,$8)', [book, ref, d, 'Test Bank', amt, head, payee, desc]);
  const R = (book, ref, d, amt, head, payer, desc, st) => db.q('insert into acc_receipts (book, ref_id, txn_date, bank, amount, head, payer_name, description, cheque_status) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [book, ref, d, 'Test Bank', amt, head, payer, desc, st || null]);
  // Prime lends DIB 1 Cr (in both books) and 50 L (only in Prime's), DIB pays back 30 L (both); Prime pays a 20,000 bill for Aspire
  await P('signature', 'PX1', '2026-10-01', 10000000, 'Dream India Builders', 'Dream India Builders', 'RTGS-YES-DREAM INDIA BUILDERS');
  await R('aspire', 'AX1', '2026-10-02', 10000000, 'Loan Received from Prime Realtors', null, 'RTGS PRIME REALTORS');
  await P('signature', 'PX2', '2026-10-15', 5000000, null, null, 'NEFT-DREAM INDIA BUILDERS');
  await P('aspire', 'AX2', '2026-11-01', 3000000, 'Loan Refund to Prime Realtors', 'Prime Realtors', 'RTGS PRIME REALTORS');
  await R('signature', 'PX3', '2026-11-01', 3000000, 'Dream India Builders', 'Dream India Builders', 'RTGS DREAM INDIA BUILDERS');
  await P('signature', 'PX4', '2026-11-07', 20000, 'Dream India Builders', 'Dream India Builders', 'Dream India Builders · ASPIRE EXP housekeeping');
  // Apex; a bounced cheque from Apex is left out; a vendor named Prime Toll is not Prime
  await P('signature', 'PX5', '2026-09-01', 4000000, 'DREAM INDIA APEX', 'DREAM INDIA APEX', 'RTGS APEX');
  await P('signature', 'PX9', '2026-09-02', 500000, 'Rera Application Fees', 'Rera Application Fees', 'RTGS Dr-UTIB0002924-APEX BUSINESS SOL');
  await R('signature', 'PX6', '2026-09-20', 1000000, 'DREAM INDIA APEX', 'DREAM INDIA APEX', 'CHQ APEX');
  await R('signature', 'PX7', '2026-09-25', 500000, 'DREAM INDIA APEX', 'DREAM INDIA APEX', 'CHQ APEX', 'Bounced');
  await P('aspire', 'AX3', '2026-11-03', 50000, 'Site Expense', 'Prime Toll And Metal', 'NEFT PRIME TOLL');
  // own-account transfers are not inter-company
  await P('signature', 'PX8', '2026-11-05', 700000, 'Internal transfer', null, 'TRF TO PRIME REALTORS RERA 70%');

  await step('pairs: Prime ↔ DIB from both books, matched; Apex from Prime\'s side; balances and who owes', async () => {
    const M = await admin('/api/intercompany');
    assert.equal(M.status, 200, M.error);
    const pd = M.pairs.find((p) => p.key === 'PRIME|DIB');
    const prime = pd.sides.find((s) => s.books === 'Prime Realtors'), dib = pd.sides.find((s) => s.books === 'Dream India Builders');
    assert.equal(prime.sent, 15020000); assert.equal(prime.back, 3000000); assert.equal(prime.balance, 12020000);
    assert.equal(dib.sent, 10000000); assert.equal(dib.back, 3000000); assert.equal(dib.balance, 7000000);
    assert.equal(pd.recon.matched, 2); assert.equal(pd.recon.onlyA, 2); assert.equal(pd.recon.onlyAAmt, 5020000); assert.equal(pd.recon.onlyB, 0);
    assert.equal(prime.ledger.find((x) => x.ref === 'PX4').kind, 'Paid on its behalf');
    assert.equal(prime.ledger.find((x) => x.ref === 'PX1').kind, 'Bank transfer');
    const ap = M.pairs.find((p) => p.key === 'PRIME|APEX');
    assert.equal(ap.sides.length, 1); assert.equal(ap.sides[0].sent, 4000000); assert.equal(ap.sides[0].back, 1000000); assert.equal(ap.sides[0].balance, 3000000);
    assert.ok(M.pairs.find((p) => p.key === 'DIB|APEX'), 'the third pair is always shown');
    assert.ok(!JSON.stringify(M).includes('PX8') && !JSON.stringify(M).includes('AX3') && !JSON.stringify(M).includes('PX9'), 'own transfers and Prime Toll are not inter-company');
    assert.equal(prime.byFy[0].key, 'FY 2026-27'); assert.equal(prime.byMonth.length, 2);
  });

  await step('Excel download; a login without both companies\' projects cannot see it', async () => {
    const x = await admin('/api/intercompany?xlsx=1'); assert.ok(x.xlsx && x.xlsx.length > 500);
    await db.q("insert into users (username, name, role, password_hash, all_projects) values ('acct1', 'acct1', 'accounts', $1, false)", [auth.hashPassword('pass-word-123')]);
    if (!(await db.one("select 1 from projects where code = 'ASPIRE'"))) await db.q("insert into projects (code, name, company_id) select 'ASPIRE', 'Dream Aspire', company_id from projects where code = 'SIGNATURE'");
    const sig = await db.one("select id from projects where code = 'SIGNATURE'");
    if (sig) await db.q("insert into user_projects (user_id, project_id) select id, $1 from users where username = 'acct1'", [sig.id]).catch(() => {});
    const c = client(); await c('/api/session', { action: 'login', username: 'acct1', password: 'pass-word-123' });
    const r = await c('/api/intercompany'); assert.equal(r.status, 403);
  });
  console.log(`\n${n} inter-company checks passed.`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
