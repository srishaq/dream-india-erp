// Public availability for the website's tower explorer: only flat number, floor, type, size and available / sold.
require('./login-code-helper');
const assert = require('assert/strict');
process.env.PORT = process.env.PORT || '3997';
const server = require('./dev-server');
const db = require('../lib/db');
const BASE = `http://localhost:${process.env.PORT}`;
let n = 0; const step = async (name, fn) => { await fn(); n++; console.log('  ✓', name); };
(async () => {
  await fetch(BASE + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE }, body: JSON.stringify({ action: 'setup', name: 'Admin', username: 'admin', password: 'admin-password-1' }) });
  const p = await db.one("select id from projects where code = 'SIGNATURE'");
  const bld = Object.fromEntries((await db.q('select code, id from buildings where project_id = $1', [p.id])).map((b) => [b.code, b.id]));
  await db.q("delete from units where project_id = $1", [p.id]).catch(() => {});
  const ins = [['A-1601', 'A', 16, '2 BHK', 532, 'available'], ['A-1602', 'A', 16, '1 BHK', 411, 'registered'], ['B-1603', 'B', 16, '1 BHK', 450, 'booked'], ['B-1604', 'B', 16, '1 BHK', 450, 'held'], ['R-101', 'REHAB', 1, '1 RK', 300, 'rehab']];
  for (const [no, w, f, t, s, st] of ins) await db.q('insert into units (project_id, building_id, unit_no, floor, typology, carpet_sqft, status) values ($1, $2, $3, $4, $5, $6, $7)', [p.id, bld[w], no, f, t, s, st]);
  await step('no sign-in needed; only the sale towers, with available / sold / not available', async () => {
    const r = await fetch(BASE + '/api/availability?project=signature', { headers: { Origin: 'https://www.dreamindiarealty.com' } });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('access-control-allow-origin'), 'https://www.dreamindiarealty.com');
    assert.match(r.headers.get('cache-control'), /public/);
    const j = await r.json();
    assert.deepEqual(j.units.map((u) => [u.no, u.status]), [['A-1601', 'available'], ['A-1602', 'sold'], ['B-1603', 'sold'], ['B-1604', 'unavailable']]);
    assert.deepEqual(Object.keys(j.units[0]).sort(), ['floor', 'no', 'sqft', 'status', 'type', 'wing']);
  });
  await step('other sites get no CORS; unknown projects are not found', async () => {
    const r = await fetch(BASE + '/api/availability?project=SIGNATURE', { headers: { Origin: 'https://evil.example.com' } });
    assert.equal(r.headers.get('access-control-allow-origin'), null);
    assert.equal((await fetch(BASE + '/api/availability?project=LEGACY')).status, 404);
  });
  console.log(`${n} passed`);
  server.close?.(); await db.end?.(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
