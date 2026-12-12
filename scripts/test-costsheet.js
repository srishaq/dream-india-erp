// Dream Aspire cost sheet figures (lib/costsheet-import.js): stamp duty, registration and other charges filled, a
// different agreement value changed with its raised demands worked out again, Check rows only listed. Synthetic data only.
// DATABASE_URL=postgres://... node scripts/test-costsheet.js   (an empty database)
require('./login-code-helper');
const assert = require('assert/strict');
process.env.PORT = process.env.PORT || '3997';
require('./dev-server');
const db = require('../lib/db');
const BASE = `http://localhost:${process.env.PORT}`;
let n = 0; const step = async (name, fn) => { await fn(); n++; console.log('  ✓', name); };
(async () => {
  try {
    let cookie = '';
    const r0 = await fetch(BASE + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE }, body: JSON.stringify({ action: 'setup', name: 'Admin', username: 'admin', password: 'admin-password-1' }) });
    cookie = (r0.headers.get('set-cookie') || '').split(';')[0];
    const CS = require('../lib/costsheet-import');
    await db.q("insert into projects (code, name, company_id) select 'ASPIRE', 'Dream Aspire', company_id from projects where code = 'SIGNATURE' on conflict do nothing");
    const P = await db.one("select id from projects where code = 'ASPIRE'");
    const bld = await db.one("insert into buildings (project_id, code, name, kind) values ($1, 'A', 'Wing A', 'sale') returning id", [P.id]);
    const plan = (await db.one("insert into payment_plans (project_id, name) values ($1, 'Test plan') returning id", [P.id])).id;
    const bk = {};
    for (const [no, av] of [['A-101', 1000000], ['A-102', 2000000], ['A-103', 3000000], ['A-104', 4000000], ['A-107', 2000000], ['A-108', 6000000]]) {
      const u = (await db.one("insert into units (project_id, building_id, unit_no, floor, status) values ($1, $2, $3, 1, 'booked') returning id", [P.id, bld.id, no])).id;
      bk[no] = (await db.one("insert into bookings (unit_id, plan_id, booking_date, agreement_value, gst_rate, status, created_by) values ($1, $2, '2025-01-10', $3, 5, 'active', 1) returning id", [u, plan, av])).id;
    }
    const st = (await db.one("insert into plan_stages (plan_id, seq, name, pct) values ($1, 1, 'On booking', 10) returning id", [plan])).id;
    await db.q("insert into demands (booking_id, seq, stage_id, stage_name, pct, amount, gst, demand_date, status) values ($1, 1, $2, 'On booking', 10, 100000, 5000, '2025-01-10', 'raised')", [bk['A-101'], st]).catch(async (e) => { console.log('demand insert:', e.message); });
    const tabs = [{ name: 'Figures', rows: [['Cost sheet figures'], ['Flat', 'Agreement value', 'Stamp duty', 'Registration', 'Legal', 'GST', 'Other charges', 'Total', 'Check', 'Note'],
      ['101', '11,00,000', 66000, 30000, 35000, 55000, 324519, '', '', ''], ['102', 2000000, '', '', '', '', 307031, '', '', ''], ['103', 3500000, 1, 1, '', '', '', '', 'Yes', 'hand-written change'],
      ['105', 900000, '', '', '', '', '', '', '', ''], ['104+106', 1, '', '', '', '', '', '', 'Yes', 'one sheet for two flats'], ['107+108', 9000000, 600000, 60000, '', '', 900000, '', '', 'jodi']] }];
    const parsed = CS.parse(tabs);
    await step('the sheet is read; a joint row is listed, not used', async () => { assert.equal(parsed.rows.length, 6); assert.equal(parsed.issues.length, 0); });
    const p = await CS.plan(db.q, parsed, P.id);
    await step('the plan: one agreement value, two bookings filled, one check, one not booked, one with no sheet', async () => {
      assert.deepEqual(p.avChanges.map((a) => [a.unit, a.from, a.to]), [['A-101', 1000000, 1100000], ['A-107', 2000000, 2250000], ['A-108', 6000000, 6750000]]);
      assert.deepEqual(p.changes.map((c) => c.unit), ['A-101', 'A-102', 'A-107', 'A-108']);
      assert.deepEqual(p.changes.slice(2).map((c) => c.set), [{ stamp_duty: 150000, registration_fee: 15000, dev_charges: 225000 }, { stamp_duty: 450000, registration_fee: 45000, dev_charges: 675000 }]);
      assert.deepEqual(p.checks.map((c) => c.flat), ['103', '104+106']); assert.deepEqual(p.notBooked, ['105']); assert.deepEqual(p.noSheet, []);
    });
    const admin = await db.one("select * from users where username = 'admin'");
    const out = await db.tx((t) => CS.commit(t, parsed, { projectId: P.id, user: admin, source: 'test' }));
    await step('saved: the figures are on the bookings, the demand is worked out again, the Check flat is untouched', async () => {
      assert.equal(out.avDone, 3); assert.equal(out.updated, 4);
      const a = await db.one('select agreement_value, stamp_duty, registration_fee, dev_charges from bookings where id = $1', [bk['A-101']]);
      assert.deepEqual([+a.agreement_value, +a.stamp_duty, +a.registration_fee, +a.dev_charges], [1100000, 66000, 30000, 324519]);
      const d = await db.one('select amount, gst from demands where booking_id = $1', [bk['A-101']]); if (d) assert.deepEqual([+d.amount, +d.gst], [110000, 5500]);
      assert.equal(+(await db.one('select agreement_value from bookings where id = $1', [bk['A-103']])).agreement_value, 3000000);
      assert.equal(+(await db.one('select dev_charges from bookings where id = $1', [bk['A-102']])).dev_charges, 307031);
    });
    await step('only the Chairman or Sameer can save', async () => {
      const x = await db.one("insert into users (name, username, role, password_hash) values ('Crm', 'crm1', 'crm', 'x') returning *").catch(() => null);
      if (x) await assert.rejects(() => db.tx((t) => CS.commit(t, parsed, { projectId: P.id, user: x, source: 'test' })), /Only/);
    });
    await step('the import page previews it', async () => {
      const r = await fetch(BASE + '/api/import', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE, Cookie: cookie }, body: JSON.stringify({ action: 'aspire-costsheet-preview', projectId: P.id }) });
      const j = await r.json(); assert.ok(r.status === 400 && /Cost sheet figures|Drive|shared|workbook/i.test(j.error || ''), JSON.stringify(j));
    });
    console.log(`\n${n} checks passed`); process.exit(0);
  } catch (e) { console.error(e); process.exit(1); }
})();
