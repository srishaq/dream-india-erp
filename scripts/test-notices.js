// Ageing report and notices of default (lib/cancel-notice.js, api/notices.js): the right wording for registered and
// allotment-only flats, saving without email, the print PDF, and who may send. Synthetic data only.
// DATABASE_URL=postgres://... node scripts/test-notices.js   (an empty database)
require('./login-code-helper');
const assert = require('assert/strict');
process.env.PORT = process.env.PORT || '3993';
delete process.env.LEGAL_SMTP_USER; delete process.env.LEGAL_SMTP_PASS;
const server = require('./dev-server');
const db = require('../lib/db');
const BASE = `http://localhost:${process.env.PORT}`;
function client() {
  let cookie = '';
  return async (p, body, raw) => {
    const r = await fetch(BASE + p, { method: body ? 'POST' : 'GET', headers: { 'X-Project': '1', ...(body ? { 'Content-Type': 'application/json', Origin: BASE } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    if (raw) return r;
    let j = {}; try { j = await r.json(); } catch {} return { status: r.status, ...j };
  };
}
let n = 0; const step = async (name, fn) => { await fn(); n++; console.log('  ✓', name); };
(async () => {
  try {
    await new Promise((r) => setTimeout(r, 300));
    const admin = client();
    await admin('/api/session', { action: 'setup', name: 'Admin', username: 'admin', password: 'admin-password-1' });
    const N = require('../lib/cancel-notice');
    const P = await db.one("select id from projects where code = 'SIGNATURE'");
    const bld = await db.one("insert into buildings (project_id, code, name, kind) values ($1, 'T', 'Wing T', 'sale') returning id", [P.id]);
    const plan = (await db.one("insert into payment_plans (project_id, name) values ($1, 'Test plan') returning id", [P.id])).id;
    const bk = {};
    for (const [no, reg] of [['T-101', '2025-03-01'], ['T-102', null]]) {
      const u = (await db.one("insert into units (project_id, building_id, unit_no, floor, status) values ($1, $2, $3, 1, 'booked') returning id", [P.id, bld.id, no])).id;
      bk[no] = (await db.one("insert into bookings (unit_id, plan_id, booking_date, agreement_value, gst_rate, status, registration_date, created_by) values ($1, $2, '2025-01-10', 10000000, 5, 'active', $3, 1) returning id", [u, plan, reg])).id;
      const y = (await db.one("insert into buyers (name, email, phone) values ($1, $2, '9800000000') returning id", ['Test Buyer ' + no, no.toLowerCase() + '@example.test'])).id;
      await db.q('insert into booking_applicants (booking_id, buyer_id, seq) values ($1, $2, 1)', [bk[no], y]);
      await db.q("insert into demands (booking_id, stage_name, pct, amount, gst, demand_date, due_date, status) values ($1, 'On plinth', 10, 1000000, 50000, '2026-05-01', '2026-05-15', 'raised')", [bk[no]]);
    }

    await step('a registered flat is told "as per your Agreement for Sale", an allotment-only flat "as per allotment letter"; no clause numbers', async () => {
      const a = await N.figures(bk['T-101']), b = await N.figures(bk['T-102']);
      assert.equal(a.kind, 'agreement'); assert.equal(b.kind, 'allotment');
      assert.ok(a.outstanding >= 1000000, 'the unpaid instalment is outstanding'); assert.ok(a.days > 90);
      const src = require('fs').readFileSync(require.resolve('../lib/cancel-notice'), 'utf8');
      assert.match(src, /as per your Agreement for Sale/); assert.match(src, /as per (our|your) allotment letter/); assert.doesNotMatch(src, /[Cc]lause \d/);
    });

    await step('the draft PDF opens without saving anything', async () => {
      const r = await admin('/api/notices?preview=' + bk['T-102'], null, true);
      assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'application/pdf');
      assert.equal((await r.arrayBuffer()).byteLength > 2000, true);
      assert.equal((await db.one('select count(*)::int c from cancel_notices')).c, 0);
    });

    await step('the report says the legal@ mailbox is not connected; email is refused, saving and printing work', async () => {
      const g = await admin('/api/notices?project=' + P.id);
      assert.equal(g.status, 200, g.error); assert.equal(g.legal, null); assert.equal(g.canSend, true); assert.equal(g.cureDays, 15);
      const e = await admin('/api/notices', { action: 'send', bookingIds: [bk['T-101']] });
      assert.equal(e.status, 409); assert.match(e.error, /legal@/);
      const s = await admin('/api/notices', { action: 'send', bookingIds: [bk['T-101'], bk['T-102']], email: false });
      assert.equal(s.status, 200, s.error); assert.equal(s.results.length, 2);
      assert.match(s.results[0].ref, /^DIR\/LEGAL\/SIGNATURE\/\d{4}-\d{2}\/\d{4}$/);
      const p = await admin('/api/notices?print=' + s.results.map((x) => x.noticeId).join(','), null, true);
      assert.equal(p.status, 200); assert.equal(p.headers.get('content-type'), 'application/pdf');
      assert.equal((await db.one('select count(*)::int c from cancel_notices where printed_at is not null')).c, 2);
      const l = await admin('/api/notices?project=' + P.id); assert.equal(l.rows.length, 2);
      assert.equal((await db.one("select count(*)::int c from audit_log where action = 'cancel-notice'")).c, 2);
    });

    await step('booking and registration instalments get 15 days, other stages 7; the notice lists them in the plan order', async () => {
      const D = require('../lib/demands');
      assert.equal(D.daysFor('On Booking (5%)', 7), 15); assert.equal(D.daysFor('On Registration', 7), 15); assert.equal(D.daysFor('On Completion of Plinth', 7), 7);
      await db.q("insert into plan_stages (plan_id, name, pct, seq) values ($1, 'On Booking', 5, 1), ($1, 'On Registration', 5, 2), ($1, 'On plinth', 10, 3)", [plan]);
      await db.q("insert into demands (booking_id, stage_name, pct, amount, gst, demand_date, due_date, status) values ($1, 'On Registration', 5, 500000, 25000, '2025-08-08', '2025-08-15', 'raised'), ($1, 'On Booking', 5, 500000, 25000, '2025-08-08', '2025-08-15', 'raised')", [bk['T-102']]);
      const M = require('../lib/migrations'); await db.script(M.find((x) => x.id === '126_booking_registration_15_days').sql);
      const due = await db.q("select stage_name, due_date::text d from demands where booking_id = $1 order by stage_name", [bk['T-102']]);
      assert.deepEqual(due.map((x) => [x.stage_name, x.d]).sort(), [['On Booking', '2025-08-23'], ['On Registration', '2025-08-23'], ['On plinth', '2026-05-15']]);
      const f = await N.figures(bk['T-102']); assert.deepEqual(f.demands.map((x) => x.stage), ['On Booking', 'On Registration', 'On plinth']);
    });

    await step('a sales login cannot send notices', async () => {
      await admin('/api/users', { action: 'create', name: 'Sales Test', username: 'salestest', password: 'sales-password-1', role: 'sales', projects: [P.id] });
      const s = client(); await s('/api/session', { action: 'login', username: 'salestest', password: 'sales-password-1' });
      const r = await s('/api/notices', { action: 'send', bookingIds: [bk['T-101']], email: false });
      assert.ok([401, 403].includes(r.status), 'refused: ' + r.status);
    });
    console.log(`test-notices: ${n} checks passed`); process.exit(0);
  } catch (e) { console.error(e); process.exit(1); }
})();
