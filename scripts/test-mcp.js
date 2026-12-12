// The Claude link (api/mcp.js, lib/mcp-auth.js, lib/mcp-tools.js): OAuth sign-in with PKCE, only the owner's login,
// read-only answers, token rotation and replay, limits, and the end of the link when the login's session ends.
// DATABASE_URL=postgres://... (EMPTY database) node scripts/test-mcp.js
require('./login-code-helper'); // ERP_TEST_OTP: the sign-in code
const assert = require('assert/strict');
const crypto = require('crypto');
process.env.PORT = process.env.PORT || '3988';
const server = require('./dev-server');
const BASE = `http://localhost:${process.env.PORT}`;
const db = require('../lib/db');
const auth = require('../lib/auth');
const CODE = process.env.ERP_TEST_OTP;
const CB = 'https://claude.ai/api/mcp/auth_callback';

let passed = 0;
const step = async (name, fn) => { await fn(); passed++; console.log('  ✓', name); };
const form = (o) => new URLSearchParams(o).toString();
const unesc = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const post = (path, body, headers = {}) => fetch(BASE + path, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: BASE, ...headers }, body: form(body) });
const pkce = () => { const v = crypto.randomBytes(40).toString('base64url'); return { verifier: v, challenge: crypto.createHash('sha256').update(v).digest('base64url') }; };
let rpcId = 0;
async function mcp(tokenOrNull, method, params, headers = {}) {
  const r = await fetch(BASE + '/api/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(tokenOrNull ? { Authorization: 'Bearer ' + tokenOrNull } : {}), ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }) });
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, headers: r.headers, body: j };
}
const tool = async (tok, name, args = {}) => { const r = await mcp(tok, 'tools/call', { name, arguments: args }); assert.equal(r.status, 200); return r.body.result; };
const data = async (tok, name, args) => { const r = await tool(tok, name, args); assert.ok(!r.isError, name + ': ' + JSON.stringify(r.content)); return JSON.parse(r.content[0].text); };

// one full sign-in: register, authorize (password + code, or the ERP session cookie), Allow, then the code
async function signIn({ username = 'rafi', password = 'very-long-password-1', cookie = null } = {}) {
  const reg = await fetch(BASE + '/oauth/mcp/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [CB], token_endpoint_auth_method: 'none' }) });
  assert.equal(reg.status, 201);
  const client = await reg.json();
  const pk = pkce(), state = 'st' + Math.random();
  const p = { client_id: client.client_id, redirect_uri: CB, response_type: 'code', code_challenge: pk.challenge, code_challenge_method: 'S256', state, scope: 'erp.read', resource: BASE + '/api/mcp' };
  let html;
  if (cookie) html = await (await fetch(BASE + '/oauth/mcp/authorize?' + form(p), { headers: { Cookie: cookie } })).text();
  else {
    const first = await (await fetch(BASE + '/oauth/mcp/authorize?' + form(p))).text();
    assert.match(first, /name="password"/);
    const step1 = await (await post('/oauth/mcp/authorize', { ...p, step: 'password', username, password })).text();
    const tok = (step1.match(/name="token" value="([^"]+)"/) || [])[1];
    if (!tok) return { refused: step1 };
    html = await (await post('/oauth/mcp/authorize', { ...p, step: 'code', token: unesc(tok), code: CODE })).text();
  }
  const allow = (html.match(/href="([^"]*allow=1[^"]*)"/) || [])[1];
  if (!allow) return { refused: html };
  const r = await fetch(BASE + unesc(allow), { redirect: 'manual' });
  assert.equal(r.status, 302);
  const back = new URL(r.headers.get('location'));
  assert.equal(back.origin + back.pathname, CB); assert.equal(back.searchParams.get('state'), state); assert.equal(back.searchParams.get('iss'), BASE);
  return { client, pk, code: back.searchParams.get('code'), p };
}
const exchange = (s, extra = {}) => post('/oauth/mcp/token', { grant_type: 'authorization_code', code: s.code, redirect_uri: CB, client_id: s.client.client_id, code_verifier: s.pk.verifier, resource: BASE + '/api/mcp', ...extra }, { Origin: '' });

(async () => {
  // the owner's Admin login (username rafi), another Admin, and a little of Dream Signature's money
  let s = await (await fetch(BASE + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE }, body: JSON.stringify({ action: 'setup', name: 'Syed Rafi Ishaq', username: 'rafi', password: 'very-long-password-1' }) })).json();
  assert.equal(s.ok, true);
  await db.q("insert into users (username, name, role, password_hash, all_projects) values ('other', 'Other Admin', 'admin', $1, true)", [auth.hashPassword('very-long-password-2')]);
  const pj = await db.one("select id from projects where code = 'SIGNATURE'");
  const plan = await db.one('select id from payment_plans where project_id = $1 limit 1', [pj.id]);
  const W = Object.fromEntries((await db.q('select code, id from buildings where project_id = $1', [pj.id])).map((r) => [r.code, r.id]));
  const flat = async (wing, no, name, av, demands, paid) => {
    const u = await db.one("insert into units (project_id, building_id, unit_no, status) values ($1, $2, $3, 'booked') returning id", [pj.id, W[wing], no]);
    const b = await db.one("insert into bookings (unit_id, plan_id, booking_date, agreement_value, status) values ($1, $2, '2025-01-10', $3, 'active') returning id", [u.id, plan.id, av]);
    const y = await db.one("insert into buyers (name, phone, pan) values ($1, '9999900000', 'ABCDE1234F') returning id", [name]);
    await db.q('insert into booking_applicants (booking_id, seq, buyer_id) values ($1, 1, $2)', [b.id, y.id]);
    for (const [st, due, amt] of demands) await db.q("insert into demands (booking_id, stage_name, pct, demand_date, due_date, amount, gst) values ($1, $2, 10, $3::date - 15, $3, $4, $4 * 0.05)", [b.id, st, due, amt]);
    if (paid) { const r = await db.one("insert into receipts (project_id, booking_id, received_on, amount, mode, status) values ($1, $2, '2026-12-01', $3, 'bank', 'approved') returning id", [pj.id, b.id, paid]); await db.q("insert into receipt_splits (receipt_id, head, amount) values ($1, 'av', $2)", [r.id, paid]); }
  };
  await flat('A', 'A-101', 'Asha Khan', 10000000, [['On booking', '2025-02-01', 1000000], ['Plinth', '2026-10-01', 500000]], 1000000); // 5 L overdue
  await flat('A', 'A-102', 'Bilal Shaikh', 8000000, [['On booking', '2025-02-01', 800000], ['Plinth', '2099-01-01', 400000]], 800000); // 4 L due, not yet overdue
  await flat('B', 'B-201', 'Chitra Rao', 9000000, [['On booking', '2025-02-01', 900000]], 0); // 9 L overdue

  let rafi, tokens;
  await step('discovery: the 401 points to the resource metadata, which names the sign-in server', async () => {
    const r = await mcp(null, 'initialize', {});
    assert.equal(r.status, 401);
    const m = r.headers.get('www-authenticate').match(/resource_metadata="([^"]+)"/);
    assert.ok(m);
    const meta = await (await fetch(m[1])).json();
    assert.equal(meta.resource, BASE + '/api/mcp'); assert.deepEqual(meta.authorization_servers, [BASE]);
    const as = await (await fetch(BASE + '/.well-known/oauth-authorization-server')).json();
    assert.equal(as.issuer, BASE); assert.deepEqual(as.code_challenge_methods_supported, ['S256']); assert.ok(as.registration_endpoint.endsWith('/oauth/mcp/register'));
  });
  await step('registration takes only Claude\'s own callback address', async () => {
    const r = await fetch(BASE + '/oauth/mcp/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['https://evil.example/cb'] }) });
    assert.equal(r.status, 400);
    const bad = await fetch(BASE + '/oauth/mcp/authorize?' + form({ client_id: 'nope', redirect_uri: 'https://evil.example/cb', response_type: 'code', code_challenge: 'x', code_challenge_method: 'S256' }), { redirect: 'manual' });
    assert.equal(bad.status, 400); // shown as a page, never sent to the unknown address
  });
  await step('another Admin login cannot connect; a wrong password is refused', async () => {
    const o = await signIn({ username: 'other', password: 'very-long-password-2' });
    assert.match(o.refused, /cannot connect Claude/);
    const w = await signIn({ password: 'wrong-password-123' });
    assert.match(w.refused, /Wrong username or password/);
  });
  await step('the owner signs in with password and code, allows, and gets tokens (PKCE checked)', async () => {
    rafi = await signIn();
    const r = await exchange(rafi);
    assert.equal(r.status, 200);
    tokens = await r.json();
    assert.equal(tokens.token_type, 'Bearer'); assert.ok(tokens.access_token.startsWith('erpat_')); assert.ok(tokens.refresh_token.startsWith('erprt_'));
    const again = await exchange(rafi); // a code works once
    assert.equal(again.status, 400); assert.equal((await again.json()).error, 'invalid_grant');
  });
  await step('a code replayed ends that connection; a wrong PKCE verifier is refused', async () => {
    const r = await mcp(tokens.access_token, 'tools/list', {});
    assert.equal(r.status, 401); // the replay above revoked the family
    const s2 = await signIn();
    const bad = await exchange(s2, { code_verifier: pkce().verifier });
    assert.equal(bad.status, 400);
    const s3 = await signIn();
    tokens = await (await exchange(s3)).json();
    rafi = s3;
  });
  await step('initialize and the list of read-only tools', async () => {
    const i = await mcp(tokens.access_token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(i.status, 200); assert.equal(i.body.result.protocolVersion, '2025-06-18'); assert.ok(i.body.result.capabilities.tools);
    const n = await fetch(BASE + '/api/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokens.access_token }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
    assert.equal(n.status, 202);
    const l = await mcp(tokens.access_token, 'tools/list', {});
    const names = l.body.result.tools.map((t) => t.name);
    assert.deepEqual(names, ['erp_projects', 'collections_summary', 'find_flat', 'overdue_flats', 'demands_due', 'receipts', 'management_summary', 'erp_status']);
    assert.ok(l.body.result.tools.every((t) => t.annotations.readOnlyHint === true));
  });
  await step('"how much is pending from A Wing?"', async () => {
    const a = await data(tokens.access_token, 'collections_summary', { wing: 'A Wing' });
    assert.equal(a.project, 'Dream Signature'); assert.equal(a.wing, 'A'); assert.equal(a.total.flats, 2);
    assert.equal(a.total.balance_due_av, 900000); // 5 L + 4 L
    assert.equal(a.total.overdue_now, 500000);
    assert.equal(a.total.gst_due, Math.round((1500000 + 1200000) * 0.05));
    const all = await data(tokens.access_token, 'collections_summary', {});
    assert.equal(all.total.balance_due_av, 1800000); assert.equal(all.by_wing.length, 2);
    const bad = await tool(tokens.access_token, 'collections_summary', { wing: 'Z' });
    assert.equal(bad.isError, true); assert.match(bad.content[0].text, /No wing/);
  });
  await step('a flat, by number or buyer name, without phone or PAN', async () => {
    const f = await data(tokens.access_token, 'find_flat', { query: 'a 101' });
    assert.equal(f.matches.length, 1); assert.equal(f.matches[0].buyer, 'Asha Khan'); assert.equal(f.matches[0].demands.length, 2); assert.equal(f.matches[0].latest_receipts[0].amount, 1000000);
    const txt = JSON.stringify(f);
    assert.ok(!txt.includes('9999900000') && !txt.includes('ABCDE1234F'));
    const byName = await data(tokens.access_token, 'find_flat', { query: 'chitra' });
    assert.equal(byName.matches[0].flat, 'B-201'); assert.equal(byName.matches[0].overdue_now, 900000);
  });
  await step('overdue flats, demands due and receipts', async () => {
    const o = await data(tokens.access_token, 'overdue_flats', {});
    assert.deepEqual(o.flats.map((x) => x.flat), ['B-201', 'A-101']); assert.ok(o.flats[0].days_overdue > 600);
    assert.equal(o.total_overdue, 1400000);
    const d = await data(tokens.access_token, 'demands_due', { from: '2026-10-01', to: '2026-10-31' });
    assert.equal(d.demands, 1); assert.equal(d.flats[0].flat, 'A-101'); assert.equal(d.amount, 500000);
    const r = await data(tokens.access_token, 'receipts', { from: '2026-12-01', to: '2026-12-31', wing: 'A' });
    assert.equal(r.received.count, 2); assert.equal(r.received.amount, 1800000);
    const bad = await tool(tokens.access_token, 'receipts', { from: '1 Dec', to: '2026-12-31' });
    assert.equal(bad.isError, true);
  });
  await step('projects, management summary and ERP job status answer', async () => {
    const p = await data(tokens.access_token, 'erp_projects', {});
    assert.ok(p.projects.some((x) => x.code === 'SIGNATURE'));
    const m = await data(tokens.access_token, 'management_summary', {});
    assert.ok(m.sections.length >= 3); assert.ok(m.sections[0].tiles.some((t) => t.title === 'Overdue from buyers'));
    const s = await data(tokens.access_token, 'erp_status', {});
    assert.ok(Array.isArray(s.jobs) && s.jobs.length >= 5);
  });
  await step('read only: inside the link\'s work the database refuses any change', async () => {
    await assert.rejects(db.readOnly(() => db.q("insert into settings (key, value) values ('mcp-test', '1')")), /read-only/);
    await assert.rejects(db.readOnly(() => db.tx((t) => t.q("update settings set value = '1' where key = 'mcp-test'"))), /read-only/);
    assert.equal(await db.one("select 1 from settings where key = 'mcp-test'"), null);
    assert.ok((await db.q('select 1 from mcp_calls')).length >= 8); // every question is logged
  });
  await step('refresh token rotates; using an old one again ends the connection', async () => {
    const r1 = await post('/oauth/mcp/token', { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: rafi.client.client_id }, { Origin: '' });
    assert.equal(r1.status, 200);
    const t2 = await r1.json();
    assert.notEqual(t2.refresh_token, tokens.refresh_token);
    assert.equal((await mcp(t2.access_token, 'ping', {})).status, 200);
    const replay = await post('/oauth/mcp/token', { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: rafi.client.client_id }, { Origin: '' });
    assert.equal(replay.status, 400);
    assert.equal((await mcp(t2.access_token, 'ping', {})).status, 401);
  });
  await step('the ERP session cookie skips the password; a page on another site is refused', async () => {
    const login = await fetch(BASE + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE }, body: JSON.stringify({ action: 'login', username: 'rafi', password: 'very-long-password-1' }) });
    const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('erp_session='));
    assert.ok(cookie);
    const s4 = await signIn({ cookie });
    tokens = await (await exchange(s4)).json();
    rafi = s4;
    const evil = await mcp(tokens.access_token, 'ping', {}, { Origin: 'https://evil.example' });
    assert.equal(evil.status, 403);
    const claude = await mcp(tokens.access_token, 'ping', {}, { Origin: 'https://claude.ai' });
    assert.equal(claude.status, 200);
  });
  await step('30 questions a minute at most', async () => {
    const fam = (await db.one("select family from mcp_grants where token_hash = $1", [crypto.createHash('sha256').update(tokens.access_token).digest('hex')])).family;
    await db.q("insert into mcp_calls (user_id, family, tool, ok) select 1, $1, 'x', true from generate_series(1, 30)", [fam]);
    const r = await tool(tokens.access_token, 'erp_projects');
    assert.equal(r.isError, true); assert.match(r.content[0].text, /Too many/);
    await db.q("delete from mcp_calls where tool = 'x'");
  });
  await step('a password change (or "Sign out all devices") ends the link', async () => {
    await db.q("update users set session_version = session_version + 1 where username = 'rafi'");
    assert.equal((await mcp(tokens.access_token, 'ping', {})).status, 401);
    const r = await post('/oauth/mcp/token', { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: rafi.client.client_id }, { Origin: '' });
    assert.equal(r.status, 400);
  });

  console.log(`\nAll ${passed} checks passed.`);
  server.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
