// The Help page: ask (without the API key: a plain pointer to Report a problem), report a problem with a screenshot,
// see my reports; Admin sees everyone's open reports and closes them with a note.
require('./login-code-helper');
const assert = require('assert/strict');
process.env.PORT = process.env.PORT || '3996';
delete process.env.ANTHROPIC_API_KEY;
const server = require('./dev-server');
const db = require('../lib/db');
const BASE = `http://localhost:${process.env.PORT}`;
function client() { let cookie = ''; return async (p, body) => { const r = await fetch(BASE + p, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json', Origin: BASE } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }); const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0]; let j = {}; try { j = await r.json(); } catch {} return { status: r.status, ...j }; }; }
let n = 0; const step = async (name, fn) => { await fn(); n++; console.log('  ✓', name); };
(async () => {
  const admin = client();
  await admin('/api/session', { action: 'setup', name: 'Admin', username: 'admin', password: 'admin-password-1' });
  await admin('/api/session', { action: 'login', username: 'admin', password: 'admin-password-1' });
  const auth = require('../lib/auth');
  await db.q("insert into users (username, name, role, password_hash, all_projects) values ('acx', 'Acx', 'accounts', $1, true)", [auth.hashPassword('pass-word-123')]);
  const ac = client(); await ac('/api/session', { action: 'login', username: 'acx', password: 'pass-word-123' });
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  await step('ask without the key points to Report a problem; report with a screenshot; my list', async () => {
    const a = await ac('/api/help', { action: 'ask', question: 'How do I add a head?' }); assert.equal(a.status, 200); assert.match(a.answer, /Report a problem/);
    const r = await ac('/api/help', { action: 'report', text: 'Entry PO00012 did not reach Tally', page: '#/accounts', image: png }); assert.equal(r.status, 200, r.error);
    assert.equal((await ac('/api/help', { action: 'report', text: 'x', image: 'data:text/html;base64,AAAA' })).status, 400);
    const mine = await ac('/api/help'); assert.equal(mine.rows.length, 1); assert.equal(mine.rows[0].has_image, true); assert.equal(mine.canAll, false);
    assert.equal((await ac('/api/help', { action: 'close', id: r.id })).status, 403);
  });
  await step('Admin sees open reports and closes one with a note the person sees', async () => {
    const all = await admin('/api/help?all=1'); assert.equal(all.rows.length, 1);
    assert.equal((await admin('/api/help', { action: 'close', id: all.rows[0].id, note: 'Fixed: it went to Tally on the next Sync.' })).status, 200);
    assert.equal((await admin('/api/help?all=1')).rows.length, 0);
    const mine = await ac('/api/help'); assert.equal(mine.rows[0].status, 'closed'); assert.match(mine.rows[0].note, /Fixed/);
    assert.ok((await ac('/api/help?image=' + mine.rows[0].id)).image.startsWith('data:image/png'));
  });
  await step('Admin sees every question asked, the closed reports and the counts (23 Dec 2026)', async () => {
    await db.q("insert into help_asks (user_id, question, answer) values (null, 'How do I enter a refund?', 'From the Cancelled flats list.')");
    const q = await admin('/api/help?asks=1'); assert.equal(q.status, 200, q.error); assert.ok(q.rows.some((x) => /refund/.test(x.question) && x.created_at));
    const c = await admin('/api/help?count=1'); assert.equal(c.status, 200, c.error); assert.ok(c.asksToday >= 1);
    const cl = await admin('/api/help?closed=1'); assert.equal(cl.status, 200, cl.error); assert.ok(cl.rows.length >= 1);
    assert.equal((await ac('/api/help?asks=1')).status, 403);
  });
  console.log(`${n} passed`); server.close?.(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
