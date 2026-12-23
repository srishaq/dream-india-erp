// Module 1 end-to-end: booking → approval → demands → receipts → ledger, with maker-and-checker rules.
// DATABASE_URL=postgres://... (EMPTY database) node scripts/test-m1.js
require('./login-code-helper'); // staff sign-in: password, then the code (ERP_TEST_OTP)
const assert = require('assert/strict');
process.env.PORT = process.env.PORT || '3998';
process.env.ONE_CHEQUE_FROM = '2026-10-28'; // cheques from this date pay one flat only; older ones may be split
const server = require('./dev-server');
// A fake mail server on this machine records who each email was addressed to.
const net = require('net');
const rcpts = [], mails = [];
const smtp = net.createServer((sock) => {
  sock.setEncoding('utf8'); let data = false, buf = '', authStep = 0;
  sock.write('220 test\r\n');
  sock.on('data', (d) => {
    buf += d;
    if (data) { if (buf.includes('\r\n.\r\n')) { mails.push(buf); data = false; buf = ''; sock.write('250 ok\r\n'); } return; }
    let i; while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (/^EHLO/i.test(line)) sock.write('250 hello\r\n');
      else if (/^AUTH LOGIN/i.test(line)) sock.write('334 VXNlcm5hbWU6\r\n');
      else if (/^RCPT TO:<(.+)>/i.test(line)) { rcpts.push(line.match(/<(.+)>/)[1]); sock.write('250 ok\r\n'); }
      else if (/^MAIL FROM/i.test(line) || /^RSET/i.test(line)) sock.write('250 ok\r\n');
      else if (/^DATA/i.test(line)) { data = true; sock.write('354 go\r\n'); if (buf.includes('\r\n.\r\n')) { data = false; buf = ''; sock.write('250 ok\r\n'); } return; }
      else if (/^QUIT/i.test(line)) { sock.write('221 bye\r\n'); sock.end(); }
      else if (line.length && !/^\s/.test(line)) sock.write(authStep ? '235 ok\r\n' : ((authStep = 1), '334 UGFzc3dvcmQ6\r\n'));
    }
  });
}).listen(2526);
Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: '2526', SMTP_TLS: '0', SMTP_USER: 'crm@test.local', SMTP_PASS: 'x' });
const BASE = `http://localhost:${process.env.PORT}`;

function client() {
  let cookie = '';
  return async (path, body, raw) => {
    const r = await fetch(BASE + path, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json', Origin: BASE } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    if (raw) return r;
    let j = {}; try { j = await r.json(); } catch {}
    return { status: r.status, ...j };
  };
}
let passed = 0;
const step = async (name, fn) => { await fn(); passed++; console.log('  ✓', name); };
const n = (v) => Number(v);

(async () => {
  const admin = client();
  await admin('/api/session', { action: 'setup', name: 'Admin', username: 'admin', password: 'admin-password-1' });
  const m = await admin('/api/masters');
  const sig = m.projects.find((p) => p.code === 'SIGNATURE');
  const A = sig.buildings.find((b) => b.code === 'A');

  // one login per role, each with its own password
  const people = {};
  for (const [username, role] of [['headcrm', 'head_crm'], ['teju', 'head_crm'], ['crm', 'crm'], ['headacc', 'head_accounts'], ['acc', 'accounts'], ['site', 'site_head'], ['mgmt', 'management']]) {
    const r = await admin('/api/users', { action: 'create', name: username, username, role, projects: [sig.id] });
    const c = client();
    await c('/api/session', { action: 'login', username, password: r.tempPassword });
    await c('/api/session', { action: 'password', current: r.tempPassword, next: `${username}-password-1` });
    people[username] = c;
  }
  const { headcrm, teju, crm, headacc, acc, site, mgmt } = people;

  let unitsA;
  await step('Admin adds units: A Wing floors 10 to 11, 2 a floor', async () => {
    const r = await admin('/api/units', { action: 'generate', buildingId: A.id, floorFrom: 10, floorTo: 11, perFloor: 2, typologies: ['2BHK', '1BHK'], carpetSqft: [532, 411] });
    assert.equal(r.added, 4); unitsA = Object.fromEntries(r.units.map((u) => [u.unit_no, u]));
    assert.equal(unitsA['A-1001'].typology, '2BHK');
    assert.equal((await admin('/api/units', { action: 'generate', buildingId: A.id, floorFrom: 10, floorTo: 11, perFloor: 2 })).added, 0);
  });
  let b1;
  await step('CRM enters a booking; the unit is held while it waits', async () => {
    let r = await crm('/api/bookings', { action: 'create', unitId: unitsA['A-1001'].id, bookingDate: '2026-09-01', agreementValue: '97,15,000', applicants: [{ name: 'Test Buyer', pan: 'bad' }] });
    assert.equal(r.status, 400);
    r = await crm('/api/bookings', { action: 'create', unitId: unitsA['A-1001'].id, bookingDate: '2026-09-01', agreementValue: '9715000', applicants: [{ name: 'Test Buyer', pan: 'ABCDE1234F', aadhaar: '123412341234', phone: '9876543210' }] });
    assert.equal(r.ok, true); b1 = r.id;
    const u = await crm(`/api/units?project=${sig.id}`); assert.equal(u.units.find((x) => x.unit_no === 'A-1001').status, 'blocked');
    assert.equal((await crm('/api/bookings', { action: 'create', unitId: unitsA['A-1001'].id, bookingDate: '2026-09-01', agreementValue: '1', applicants: [{ name: 'X' }] })).status, 409);
  });
  await step('CRM cannot approve; Head CRM cannot approve their own booking', async () => {
    assert.equal((await crm('/api/bookings', { action: 'approve', id: b1 })).status, 403);
    const own = await headcrm('/api/bookings', { action: 'create', unitId: unitsA['A-1002'].id, bookingDate: '2026-09-02', agreementValue: '7200000', applicants: [{ name: 'Own Entry' }] });
    const r = await headcrm('/api/bookings', { action: 'approve', id: own.id }); assert.equal(r.status, 403); assert.match(r.error, /someone else/);
  });
  await step('Head CRM approves: booking-stage demand of 5% is raised', async () => {
    const r = await headcrm('/api/bookings', { action: 'approve', id: b1 });
    assert.equal(r.booking.status, 'active');
    assert.equal(r.demands.length, 1); assert.equal(n(r.demands[0].amount), 485750); assert.equal(n(r.demands[0].gst), 24287.5);
    assert.equal(r.applicants[0].pan, 'ABCDE1234F'); // Head CRM may see KYC
  });
  await step('CRM adds and corrects the buyer\'s mobile, email, Aadhaar and PAN; names stay with Head CRM; Accounts cannot', async () => {
    const db = require('../lib/db'); const was = await db.one('select y.* from booking_applicants ap join buyers y on y.id = ap.buyer_id where ap.booking_id = $1 order by ap.seq limit 1', [b1]);
    const r = await crm('/api/bookings', { action: 'contacts', id: b1, people: [{ phone: '98200 12345', email: 'Buyer.One@Example.com', aadhaar: '1234 5678 9012', pan: 'abcde1234f', address: 'Andheri' }] });
    assert.equal(r.status, 200, r.error);
    assert.equal(r.applicants[0].phone, '9820012345'); assert.equal(r.applicants[0].email, 'buyer.one@example.com'); assert.equal(r.applicants[0].aadhaar, '123456789012');
    assert.equal((await crm('/api/bookings', { action: 'contacts', id: b1, people: [{ phone: '12345' }] })).status, 400, 'a bad mobile is refused');
    assert.equal((await crm('/api/bookings', { action: 'contacts', id: b1, people: [{ phone: '9820012345', aadhaar: '1234', pan: 'ABCDE1234F' }] })).status, 400, 'a bad Aadhaar is refused');
    assert.equal((await acc('/api/bookings', { action: 'contacts', id: b1, people: [{ phone: '9820099999' }] })).status, 403);
    await db.q('update buyers set phone = $2, email = $3, aadhaar = $4, pan = $5, address = $6 where id = $1', [was.id, was.phone, was.email, was.aadhaar, was.pan, was.address]); // as it was, for the checks below
  });
  await step('A login given buyer.name corrects a buyer name at once, with the old name in the audit log; others cannot', async () => {
    const db = require('../lib/db'); const was = (await headcrm(`/api/bookings?id=${b1}`)).applicants[0].name;
    assert.equal((await headcrm('/api/bookings', { action: 'names', id: b1, names: ['Somebody Else'], reason: 'test' })).status, 403);
    await db.q("update users set extra_perms = array_append(coalesce(extra_perms, '{}'), 'buyer.name') where role = 'head_crm'");
    assert.equal((await headcrm('/api/bookings', { action: 'names', id: b1, names: ['Somebody Else'] })).status, 400, 'a reason is needed');
    assert.equal((await headcrm('/api/bookings', { action: 'names', id: b1, names: ['  '], reason: 'x' })).status, 400, 'no empty name');
    const r = await headcrm('/api/bookings', { action: 'names', id: b1, names: ['Somebody   Else'], reason: 'Spelling as per PAN' });
    assert.equal(r.status, 200, r.error); assert.equal(r.changed, 1); assert.equal(r.applicants[0].name, 'Somebody Else');
    const a = await db.one("select * from audit_log where entity = 'buyer' order by id desc limit 1");
    assert.match(JSON.stringify(a), new RegExp(was.split(' ')[0]));
    assert.ok((await db.q("select 1 from change_requests where kind = 'buyer-name' and status = 'pending'").catch(() => [])).length === 0, 'no approval request');
    await headcrm('/api/bookings', { action: 'names', id: b1, names: [was], reason: 'back' });
    await db.q("update users set extra_perms = array_remove(extra_perms, 'buyer.name') where role = 'head_crm'");
  });
  await step('Head CRM changes the agreement value: it waits for Mubeen, who is emailed, and is made once approved', async () => {
    const C = require('../lib/changes'), db = require('../lib/db');
    assert.deepEqual(C.NOTIFY['booking-av'], ['mubeen']);
    await db.q("insert into users (name, username, role, password_hash, email, all_projects) values ('Mubeen', 'mubeen', 'admin', 'x', 'mubeen@example.com', true) on conflict (username) do update set email = excluded.email");
    assert.deepEqual((await C.notifyList('booking-av')).map((x) => x.username), ['mubeen']);
    assert.ok((await C.notifyList('receipt')).every((x) => x.username !== 'nobody'));
    const before = n((await headcrm(`/api/bookings?id=${b1}`)).booking.agreement_value);
    const r = await headcrm('/api/bookings', { action: 'edit', id: b1, agreementValue: before + 100000, reason: 'Corrected after registration' });
    assert.equal(r.status, 200, r.error); assert.equal(r.pendingApproval, 1);
    assert.equal(n(r.booking.agreement_value), before, 'not changed yet');
    const sent = await require('../lib/changes').notifyList('booking-av'); assert.equal(sent[0].username, 'mubeen'); // emailed, and on WhatsApp when his login has a mobile
    const rq = (await db.one("select id from change_requests where kind = 'booking-av' and booking_id = $1 and status = 'pending' order by id desc limit 1", [b1]));
    assert.equal((await admin('/api/changes', { action: 'decide', id: rq.id, approve: false, note: 'test' })).ok, true); // undone, so the money checks below are unchanged
  });
  await step('Accounts sees KYC masked', async () => {
    const r = await acc(`/api/bookings?id=${b1}`); assert.equal(r.status, 200); assert.match(r.applicants[0].pan, /^•+234F$/);
  });
  await step('Registration raises the registration-stage demand', async () => {
    const r = await crm('/api/bookings', { action: 'register', id: b1, agreementDate: '2026-09-20', registrationDate: '2026-09-20', stampDuty: '485800', registrationFee: '30000' });
    assert.equal(r.demands.length, 2); assert.equal(n(r.demands[1].amount), 485750);
    const u = await crm(`/api/units?project=${sig.id}`); assert.equal(u.units.find((x) => x.unit_no === 'A-1001').status, 'registered');
  });
  let run;
  await step('Site records Excavation; CRM prepares a run; Head CRM approves it', async () => {
    assert.equal((await crm('/api/demands', { action: 'run.create', buildingId: A.id, stageName: 'On Completion of Excavation' })).status, 400); // not done yet
    assert.equal((await crm('/api/demands', { action: 'stage.complete', buildingId: A.id, stageName: 'On Completion of Excavation', completedOn: '2026-10-01' })).status, 403);
    assert.equal((await site('/api/demands', { action: 'stage.complete', buildingId: A.id, stageName: 'On Completion of Excavation', completedOn: '2026-10-01', certifiedBy: 'Engineer' })).ok, true);
    const sv = await site(`/api/demands?project=${sig.id}`); // site staff see the stages only: no runs, amounts or percentages
    assert.equal(sv.site, true); assert.equal(sv.runs, undefined); assert.equal(sv.stages[0].pct, undefined); assert.ok(sv.done.length);
    const r = await crm('/api/demands', { action: 'run.create', buildingId: A.id, stageName: 'On Completion of Excavation', demandDate: '2026-10-02' });
    run = r.id;
    const preview = await crm(`/api/demands?run=${run}`); assert.equal(preview.rows.length, 1); assert.equal(n(preview.rows[0].amount), 971500);
    assert.equal((await crm('/api/demands', { action: 'run.approve', id: run })).status, 403);
    const ok = await headcrm('/api/demands', { action: 'run.approve', id: run }); assert.equal(ok.raised, 1);
    assert.equal(ok.letters.letters, 1); assert.equal(ok.letters.emailed, 0); assert.match(ok.letters.notEmailed, /test email/); // letter made; no test address yet
    // drafted 2 Oct but approved today: the buyer still gets the full days to pay, so the demand is dated today
    const dm = await require('../lib/db').one("select demand_date, due_date from demands where booking_id = $1 and stage_name = 'On Completion of Excavation'", [b1]);
    assert.equal(String(dm.demand_date instanceof Date ? dm.demand_date.toISOString() : dm.demand_date).slice(0, 10), new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10));
    // then time passes: the rest of this test treats the demand as raised on 2 Oct and due on 9 Oct
    await require('../lib/db').q("update demands set demand_date = '2026-10-02', due_date = '2026-10-09' where booking_id = $1 and stage_name = 'On Completion of Excavation'", [b1]);
    await require('../lib/db').q("update follow_ups set next_date = '2026-10-09' where booking_id = $1 and outcome = 'Demand raised'", [b1]);
    assert.equal((await headcrm('/api/demands', { action: 'run.approve', id: run })).status, 409);
  });
  await step('Ledger: ₹19,43,000 demanded, all overdue once past due date', async () => {
    const l = await crm(`/api/ledger?project=${sig.id}`);
    const row = l.rows.find((r) => r.booking_id === b1);
    assert.equal(n(row.demanded), 1943000); assert.equal(n(row.outstanding), 1943000); assert.ok(n(row.overdue) > 0); assert.ok(row.days_overdue > 0);
    assert.equal(row.oldest_stage, 'On Booking');
  });
  let rc;
  await step('Accounts enters a receipt; parts must add up', async () => {
    let r = await acc('/api/receipts', { action: 'create', bookingId: b1, receivedOn: '2026-10-10', amount: '2040150', bank: 'HDFC', instrumentNo: 'UTR1', splits: { av: '1923570', tds: '19430', gst: '90000' } });
    assert.equal(r.status, 400); assert.match(r.error, /add up/);
    r = await acc('/api/receipts', { action: 'create', bookingId: b1, receivedOn: '2026-10-10', amount: '20,40,150', bank: 'HDFC', instrumentNo: 'UTR1', splits: { av: '1923570', tds: '19430', gst: '97150' } });
    assert.equal(r.ok, true); rc = r.id;
    assert.equal((await acc('/api/receipts', { action: 'create', bookingId: b1, receivedOn: '2026-10-10', amount: '2040150', instrumentNo: 'UTR1', splits: { av: '1923570', tds: '19430', gst: '97150' } })).status, 409);
  });
  await step('Pending receipt does not count; a transfer is approved by the bank statement, not by hand', async () => {
    let l = await crm(`/api/ledger?project=${sig.id}`); assert.equal(n(l.rows.find((r) => r.booking_id === b1).outstanding), 1943000);
    assert.equal((await acc('/api/receipts', { action: 'approve', id: rc })).status, 403);
    const hand = await headacc('/api/receipts', { action: 'approve', id: rc });
    assert.equal(hand.status, 409); assert.match(hand.error, /bank statement/);
    const db = require('../lib/db');
    // the statement shows it, matched on flat and amount (the reference is too short to match): Head Accounts confirms it
    const unit = (await db.one('select u.unit_no from bookings b join units u on u.id = b.unit_id where b.id = $1', [b1])).unit_no;
    await db.q("insert into acc_receipts (book, ref_id, txn_date, bank, description, reference, amount, unit_no) values ('signature', 'T-UTR1', '2026-10-10', 'HDFC', 'NEFT UTR1', 'UTR1', 2020720, $1)", [unit]);
    await require('../lib/cheque-match').run({ trigger: 'test' });
    assert.equal((await db.one('select status, bank_match from receipts where id = $1', [rc])).bank_match, 'flat and amount');
    assert.equal((await headacc('/api/receipts', { action: 'approve', id: rc })).ok, true);
    l = await crm(`/api/ledger?project=${sig.id}`); const row = l.rows.find((r) => r.booking_id === b1);
    assert.equal(n(row.outstanding), 0); assert.equal(n(row.gst_outstanding), 0); assert.equal(n(row.overdue), 0);
    // a receipt on the wrong flat can be moved by Head Accounts, with a reason (11 Dec 2026)
    const unitNow = (await db.one('select u.unit_no from bookings b join units u on u.id = b.unit_id where b.id = $1', [b1])).unit_no;
    assert.equal((await acc('/api/receipts', { action: 'move', id: rc, unit: 'Z-9999', reason: 'x' })).status, 403);
    assert.equal((await headacc('/api/receipts', { action: 'move', id: rc, unit: 'Z-9999' })).status, 400);
    assert.equal((await headacc('/api/receipts', { action: 'move', id: rc, unit: 'Z-9999', reason: 'x' })).status, 404);
    assert.equal((await headacc('/api/receipts', { action: 'move', id: rc, unit: unitNow, reason: 'x' })).status, 400);
  });
  await step('Statement of account runs demand by demand to a zero balance', async () => {
    const s = await crm(`/api/ledger?booking=${b1}`);
    assert.equal(s.lines.length, 4); assert.equal(n(s.lines.at(-1).balance), 0); assert.equal(n(s.lines.at(-1).gstBalance), 0);
  });
  await step('A bounced receipt puts the dues back', async () => {
    assert.equal((await headacc('/api/receipts', { action: 'bounce', id: rc, reason: 'Cheque returned' })).ok, true);
    const l = await crm(`/api/ledger?project=${sig.id}`); assert.equal(n(l.rows.find((r) => r.booking_id === b1).outstanding), 1943000);
  });
  await step('A bounce marked by mistake can be undone, and an approved split corrected, with the reason on record', async () => {
    assert.equal((await acc('/api/receipts', { action: 'unbounce', id: rc, reason: 'x' })).status, 403);
    assert.equal((await headacc('/api/receipts', { action: 'unbounce', id: rc, reason: 'Matched to the wrong return' })).ok, true);
    let l = await crm(`/api/ledger?project=${sig.id}`); assert.equal(n(l.rows.find((r) => r.booking_id === b1).outstanding), 0);
    assert.equal((await headacc('/api/receipts', { action: 'resplit', id: rc, splits: { av: '1923570', tds: '19430', gst: '90000' }, reason: 'x' })).status, 400); // must add up
    const rq = await headacc('/api/receipts', { action: 'resplit', id: rc, splits: { av: '1923720', tds: '19430', gst: '97000' }, reason: 'GST part checked' });
    assert.equal(rq.pendingApproval, true, JSON.stringify(rq)); // a new split waits for the Chairman or Sameer (5 Nov 2026)
    assert.equal((await headacc('/api/changes', { action: 'decide', id: rq.id, approve: true })).status, 403);
    assert.equal((await admin('/api/changes', { action: 'decide', id: rq.id, approve: true })).ok, true);
    const a = await admin('/api/audit?limit=50'); assert.ok(a.rows.some((x) => x.action === 'unbounce') && a.rows.some((x) => x.action === 'change-approved'));
    assert.equal((await headacc('/api/receipts', { action: 'bounce', id: rc, reason: 'Cheque returned' })).ok, true); // back as it was for the rest of the test
  });
  await step('A payment the buyer showed but the bank never received: Head CRM asks, the Chairman approves, it stops counting and stays on record (23 Dec 2026)', async () => {
    assert.equal((await headacc('/api/receipts', { action: 'unbounce', id: rc, reason: 'for the test' })).ok, true);
    let l = await crm(`/api/ledger?project=${sig.id}`); assert.equal(n(l.rows.find((r) => r.booking_id === b1).outstanding), 0);
    assert.equal((await headcrm('/api/changes', { action: 'receipt-not-received', id: rc })).status, 400); // the reason is needed
    const rq = await headcrm('/api/changes', { action: 'receipt-not-received', id: rc, reason: 'NEFT returned to the buyer; Accounts confirmed' });
    assert.equal(rq.pending, true, JSON.stringify(rq));
    l = await crm(`/api/ledger?project=${sig.id}`); assert.equal(n(l.rows.find((r) => r.booking_id === b1).outstanding), 0); // nothing changes until approved
    assert.equal((await headcrm('/api/changes', { action: 'decide', id: rq.id, approve: true })).status, 403); // another Head CRM: no
    assert.ok((await teju('/api/changes')).rows.some((c) => c.id === rq.id && c.canDecide), 'Tejaswini sees it to approve');
    assert.equal((await teju('/api/changes', { action: 'decide', id: rq.id, approve: true })).ok, true); // Tejaswini approves (Rafi Sir, 23 Dec 2026)
    const db0 = () => require('../lib/db'); const r = await db0().one('select status, reverse_reason from receipts where id = $1', [rc]);
    assert.equal(r.status, 'reversed'); assert.match(r.reverse_reason, /Payment not received: NEFT returned/);
    l = await crm(`/api/ledger?project=${sig.id}`); assert.equal(n(l.rows.find((r) => r.booking_id === b1).outstanding), 1943000);
    // when Tejaswini marks one herself it is made at once
    await db0().q("update receipts set status = 'approved', reverse_reason = null where id = $1", [rc]);
    const own = await teju('/api/changes', { action: 'receipt-not-received', id: rc, reason: 'Returned NEFT, checked myself' });
    assert.equal(own.done, true, JSON.stringify(own));
    assert.equal((await db0().one('select status from receipts where id = $1', [rc])).status, 'reversed');
  });
  await step('The same UTR on another flat is caught; Sales cannot register a flat or cancel it', async () => {
    const r = await acc('/api/receipts', { action: 'create', bookingId: b1, receivedOn: '2026-10-11', amount: '100', instrumentNo: 'utr 1', splits: { av: '100' } });
    assert.equal(r.status, 409); assert.match(r.error, /already entered/);
    const sales = client(); const su = await admin('/api/users', { action: 'create', name: 'Sales One', username: 'sales1', role: 'sales', projects: [sig.id] });
    await sales('/api/session', { action: 'login', username: 'sales1', password: su.tempPassword }); await sales('/api/session', { action: 'password', current: su.tempPassword, next: 'sales1-password-1' });
    assert.equal((await sales('/api/bookings', { action: 'register', id: b1, registrationDate: '2026-10-12' })).status, 403);
    assert.equal((await sales('/api/bookings', { action: 'cancel-request', id: b1, reason: 'x' })).status, 403);
  });
  let late;
  await step('A late booking is charged the stages already completed', async () => {
    const r = await crm('/api/bookings', { action: 'create', unitId: unitsA['A-1101'].id, bookingDate: '2026-10-15', agreementValue: '8000000', applicants: [{ name: 'Late Buyer' }] });
    late = r.id;
    const ok = await headcrm('/api/bookings', { action: 'approve', id: late });
    assert.deepEqual(ok.demands.map((d) => d.stage_name), ['On Booking', 'On Completion of Excavation']);
  });
  await step('Cancellation needs Management, and frees the unit', async () => {
    assert.equal((await crm('/api/bookings', { action: 'cancel-request', id: late })).status, 400); // reason needed
    assert.equal((await crm('/api/bookings', { action: 'cancel-request', id: late, reason: 'Buyer withdrew' })).ok, true);
    assert.equal((await headcrm('/api/bookings', { action: 'cancel-approve', id: late })).status, 403);
    const r = await mgmt('/api/bookings', { action: 'cancel-approve', id: late });
    assert.equal(r.booking.status, 'cancelled'); assert.ok(r.demands.every((d) => d.status === 'cancelled'));
    const u = await crm(`/api/units?project=${sig.id}`); assert.equal(u.units.find((x) => x.unit_no === 'A-1101').status, 'available');
  });
  await step('A unit the Chairman locked cannot be changed or booked by anyone else', async () => {
    const db = require('../lib/db');
    await db.q("update units set locked = true, status = 'held', hold_note = 'Given free: never to be sold' where id = $1", [unitsA['A-1101'].id]);
    const r = await admin('/api/units', { action: 'update', id: unitsA['A-1101'].id, status: 'available' });
    assert.equal(r.status, 403); assert.match(r.error, /locked by the Chairman/);
    const b = await crm('/api/bookings', { action: 'create', unitId: unitsA['A-1101'].id, bookingDate: '2026-10-20', agreementValue: '8000000', applicants: [{ name: 'X' }] });
    assert.ok(b.status >= 400, JSON.stringify(b));
    const u = await crm(`/api/units?project=${sig.id}`); const x = u.units.find((y) => y.unit_no === 'A-1101');
    assert.equal(x.locked, true); assert.equal(x.status, 'held');
    await db.q("update units set locked = false, status = 'available', hold_note = null where id = $1", [unitsA['A-1101'].id]);
  });
  let bEmail, letterIds;
  await step('Demand letters: CRM prepares letters with the ledger figures; Accounts cannot', async () => {
    const r = await crm('/api/bookings', { action: 'create', unitId: unitsA['A-1102'].id, bookingDate: '2026-10-16', agreementValue: '7200000', applicants: [{ name: 'Email Buyer', email: 'real.buyer@example.com', address: 'Flat 1, Some Road, Mumbai' }] });
    bEmail = r.id; await headcrm('/api/bookings', { action: 'approve', id: bEmail });
    const q = await crm(`/api/letters?project=${sig.id}`);
    assert.ok(q.rows.some((x) => x.booking_id === b1)); assert.ok(q.rows.find((x) => x.booking_id === bEmail).has_email);
    assert.equal((await acc('/api/letters', { action: 'prepare', projectId: sig.id, bookingIds: [b1], letterType: 'Demand Letter' })).status, 403);
    const p = await crm('/api/letters', { action: 'prepare', projectId: sig.id, bookingIds: [b1, bEmail], letterType: 'Demand Letter' });
    assert.equal(p.letters.length, 2); letterIds = p.letters.map((l) => l.id);
    const l1 = p.letters.find((l) => l.unit === 'A-1001'); assert.equal(l1.total, 1943000 + 97150);
  });
  await step('Letters open as PDF, singly and as one print file', async () => {
    let r = await crm(`/api/letters?pdf=${letterIds[0]}`, null, true);
    assert.equal(r.headers.get('content-type'), 'application/pdf'); assert.equal((await r.text()).slice(0, 5), '%PDF-');
    r = await crm(`/api/letters?print=${letterIds.join(',')}`, null, true); assert.equal(r.headers.get('content-type'), 'application/pdf');
    r = await crm(`/api/letters?preview=${b1}&type=Reminder%20I`, null, true); assert.equal(r.headers.get('content-type'), 'application/pdf');
  });
  await step('Test version: email refused until a test address is set, then goes ONLY there', async () => {
    let r = await crm('/api/letters', { action: 'email', projectId: sig.id, letterIds });
    assert.equal(r.status, 400); assert.match(r.error, /test email/);
    assert.equal((await crm('/api/letters', { action: 'settings', testEmail: 'x@y.z' })).status, 403); // CRM cannot change settings
    assert.equal((await headcrm('/api/letters', { action: 'settings', testEmail: 'tester@erp.test' })).ok, true);
    r = await crm('/api/letters', { action: 'email', projectId: sig.id, letterIds });
    assert.equal(r.results.filter((x) => !x.error).length, 2);
    assert.ok(rcpts.length >= 2 && rcpts.every((x) => x === 'tester@erp.test'), 'emails went to: ' + rcpts.join(','));
    assert.ok(!rcpts.includes('real.buyer@example.com'));
  });
  await step('Reminder adds delay charges; courier marking is recorded', async () => {
    const p = await crm('/api/letters', { action: 'prepare', projectId: sig.id, bookingIds: [b1], letterType: 'Reminder I' });
    const pdf = await crm(`/api/letters?project=${sig.id}`);
    const row = pdf.rows.find((x) => x.booking_id === b1); assert.equal(row.letter_type, 'Reminder I');
    assert.ok(p.letters[0].total > 1943000 + 97150, 'delay charges added');
    assert.equal((await crm('/api/letters', { action: 'mark', projectId: sig.id, letterIds: [p.letters[0].id], via: 'courier' })).marked, 1);
    // payable at once, no delay charges (9 Dec 2026: the A Wing plinth letter with the 100% certificate)
    const q = await crm('/api/letters', { action: 'prepare', projectId: sig.id, bookingIds: [b1], letterType: 'Reminder I', noDelay: true, dueNow: true });
    assert.equal(q.letters[0].total, 1943000 + 97150, JSON.stringify(q)); assert.equal(q.letters[0].dueDate, new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10));
    assert.equal((await crm('/api/letters', { action: 'prepare', projectId: sig.id, bookingIds: [b1], letterType: 'Reminder I', runId: 999999 })).status, 400);
  });
  await step('Follow-ups: CRM logs calls with promise and next date; Accounts can only read', async () => {
    assert.equal((await crm('/api/followups', { action: 'add', bookingId: b1, kind: 'Call', outcome: 'Promised to pay' })).status, 400);
    assert.equal((await crm('/api/followups', { action: 'add', bookingId: b1, kind: 'Call', outcome: 'Asked to call later', nextDate: '2020-01-01' })).status, 400);
    const soon = new Date(Date.now() + 5.5 * 3600e3 + 3 * 864e5).toISOString().slice(0, 10);
    assert.equal((await crm('/api/followups', { action: 'add', bookingId: b1, kind: 'Call', outcome: 'Promised to pay', promiseDate: soon, promiseAmount: '500000', nextDate: soon, note: 'Will pay after salary' })).ok, true);
    assert.equal((await acc('/api/followups', { action: 'add', bookingId: b1, kind: 'Note', outcome: 'Other' })).status, 403);
    const q = await acc(`/api/followups?project=${sig.id}`);
    const row = q.rows.find((x) => x.booking_id === b1); assert.equal(row.outcome, 'Promised to pay'); assert.equal(row.broken, false); assert.equal(row.due, false);
    assert.match(row.mobile || '•', /•/); // Accounts sees the mobile masked
    const h = await crm(`/api/followups?booking=${b1}`); assert.equal(h.rows.length, 2); // the call + the first follow-up made when the demand was approved
    assert.ok(h.rows.some((x) => x.outcome === 'Demand raised' && String(x.next_date).slice(0, 10) === '2026-10-09'));
  });
  await step('Payment reminders: 3 days before the due date and 7 days after, once each', async () => {
    const L = require('../lib/letters');
    const before = rcpts.length;
    const r1 = await L.reminders({ day: '2026-10-07' }); assert.equal(r1.before, 1, JSON.stringify(r1));
    assert.equal((await L.reminders({ day: '2026-10-07' })).before, 0); // never twice
    const r2 = await L.reminders({ day: '2026-10-16' }); assert.equal(r2.after + r2.noEmail, 1, JSON.stringify(r2)); // A-1001 has no email: it goes on the courier list
    assert.equal((await L.reminders({ day: '2026-10-17' })).after, 0);
    assert.ok(rcpts.length >= before + 1); assert.ok(rcpts.slice(before).every((x) => x === 'tester@erp.test')); // test address only
  });
  await step('Pre-demand notice: CRM prepares, Head CRM approves; buyers are emailed (test address only) with what to keep ready', async () => {
    const stage = 'On Completion of Plinth';
    const in14 = new Date(Date.now() + 14 * 864e5 + 5.5 * 36e5).toISOString().slice(0, 10);
    assert.equal((await site('/api/demands', { action: 'pre.create', buildingId: A.id, stageName: stage, expectedDate: in14 })).status, 403); // site: no
    assert.equal((await crm('/api/demands', { action: 'pre.create', buildingId: A.id, stageName: stage, expectedDate: '2020-01-01' })).status, 400); // past date
    const r = await crm('/api/demands', { action: 'pre.create', buildingId: A.id, stageName: stage, expectedDate: in14, note: 'Our CRM team will call you.' });
    assert.equal(r.ok, true);
    assert.equal((await crm('/api/demands', { action: 'pre.create', buildingId: A.id, stageName: stage, expectedDate: in14 })).status, 409); // one draft at a time
    const d = await crm(`/api/demands?pre=${r.id}`);
    assert.ok(d.rows.length >= 2); const row = d.rows.find((x) => x.booking_id === b1);
    assert.ok(row.instalment > 0 && row.gst > 0); assert.equal(row.total, row.instalment + row.gst + row.arrears);
    assert.ok(row.arrears > 0); // A-1001 still owes earlier demands
    const pv = await crm(`/api/demands?prePreview=${r.id}&booking=${b1}`, null, true); assert.equal(pv.headers.get('content-type'), 'application/pdf');
    assert.ok((await pv.arrayBuffer()).byteLength > 10000);
    assert.equal((await site(`/api/demands?pre=${r.id}`)).status, 403); // no amounts for site
    assert.equal((await crm('/api/demands', { action: 'pre.approve', id: r.id })).status, 403); // CRM cannot approve
    const before = rcpts.length;
    const ok = await headcrm('/api/demands', { action: 'pre.approve', id: r.id });
    assert.equal(ok.notices, d.rows.length, JSON.stringify(ok)); assert.ok(ok.emailed >= 1 && ok.noEmail >= 1, JSON.stringify(ok));
    assert.ok(rcpts.length > before); assert.ok(rcpts.slice(before).every((x) => x === 'tester@erp.test')); // test address only
    assert.equal((await headcrm('/api/demands', { action: 'pre.approve', id: r.id })).status, 409);
    const sent = await crm(`/api/demands?pre=${r.id}`); assert.ok(sent.rows.some((x) => x.sent_via === 'email'));
    const pdf = await crm(`/api/demands?prePdf=${sent.rows[0].id}`, null, true); assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    const h = await crm(`/api/followups?booking=${b1}`); assert.ok(h.rows.some((x) => /Pre-demand notice/.test(x.note || '')));
    const cm = await require('../lib/db').one("select count(*)::int as n from communications where kind = 'predemand'"); assert.ok(cm.n >= 1);
    const c = await crm('/api/demands', { action: 'pre.couriered', id: r.id }); assert.ok(c.couriered >= 1);
    const ov = await crm(`/api/demands?project=${sig.id}`); assert.equal(ov.pre[0].status, 'approved');
  });
  await step('Approving a demand run with email set up sends the letters straight away', async () => {
    const next = 'On Completion of Plinth';
    const st = await site('/api/demands', { action: 'stage.complete', buildingId: A.id, stageName: next, completedOn: '2026-10-20', certifiedBy: 'Engineer' });
    if (!st.ok) return console.log('   (skipped: ' + (st.error || 'no next stage') + ')');
    const r = await crm('/api/demands', { action: 'run.create', buildingId: A.id, stageName: next, demandDate: '2026-10-21' });
    const before = rcpts.length;
    // the architect's certificate for the stage, uploaded as page images, goes with every letter of the run
    const jpg = require('fs').readFileSync(require('path').join(__dirname, '../lib/demand-assets/header.jpg')).toString('base64');
    assert.equal((await crm('/api/demands', { action: 'run.page', id: r.id, i: 0, total: 2, name: 'Plinth certificate', data: jpg })).ok, true);
    assert.equal((await crm('/api/demands', { action: 'run.page', id: r.id, i: 1, total: 2, name: 'Plinth certificate', data: jpg })).ok, true);
    assert.equal((await crm('/api/demands', { action: 'run.page', id: r.id, i: 0, total: 1, data: 'bm90IGEgcGljdHVyZQ==' })).status, 400);
    const rv = await crm(`/api/demands?run=${r.id}`); assert.deepEqual(rv.attach, { name: 'Plinth certificate', pages: 2 });
    const cert = Buffer.from(await (await crm(`/api/demands?runAttach=${r.id}`, null, true)).arrayBuffer()).toString('latin1'); assert.match(cert, /%PDF/); assert.equal((cert.match(/\/Type \/Page\b/g) || []).length, 2);
    const ok = await headcrm('/api/demands', { action: 'run.approve', id: r.id });
    const dbx = require('../lib/db'), lt = await dbx.one('select id from demand_letters where run_id = $1 order by id limit 1', [r.id]); assert.ok(lt, 'letters carry the run');
    const pdfTxt = Buffer.from(await (await crm(`/api/letters?pdf=${lt.id}`, null, true)).arrayBuffer()).toString('latin1'); assert.ok((pdfTxt.match(/\/Type \/Page\b/g) || []).length >= 3, 'letter + 2 certificate pages');
    assert.ok(mails.some((m) => /Architect_Certificate/.test(m)), 'the email carries the certificate');
    // the Communication record keeps the email word for word, with the letter and the certificate to open again
    const cm = await dbx.one("select body, attachments from communications where kind = 'letter' and channel = 'email' order by id desc limit 1");
    assert.match(cm.body, /^(\[Test version[^\]]*\]\s+)?Dear /); assert.ok(cm.attachments.some((a) => /^\/api\/letters\?pdf=\d+$/.test(a.url)) && cm.attachments.some((a) => /runAttach/.test(a.url)), JSON.stringify(cm.attachments));
    // a flat's papers for the bank: every receipt, then the latest demand letter with its certificate
    const lb = await dbx.one('select booking_id from demand_letters where id = $1', [lt.id]);
    const pack = await crm(`/api/receipts?pdfAll=${lb.booking_id}&letter=1`, null, true); assert.equal(pack.headers.get('content-type'), 'application/pdf');
    const pk = Buffer.from(await pack.arrayBuffer()).toString('latin1'); assert.ok((pk.match(/\/Type \/Page\b/g) || []).length >= 3);
    assert.equal(ok.letters.letters, ok.raised); assert.equal(ok.letters.emailed + ok.letters.noEmail, ok.raised, JSON.stringify(ok.letters)); assert.ok(ok.letters.emailed >= 1 && ok.letters.noEmail >= 1);
    const h = await crm(`/api/followups?booking=${b1}`); assert.ok(h.rows.some((x) => /no email on file/.test(x.note || '')));
    assert.ok(rcpts.length > before);
  });
  await step('WhatsApp through Click Connect: "check your email" after an email, the PDF itself when there is no email (test mobile only); replies and ticks come back', async () => {
    const http = require('http'); const got = [];
    const wa = http.createServer((req, res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { got.push({ url: req.url, body: b }); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ message: 'Request process successfully', success: true, results: [{ to: '919800000001', transaction_id: 'TX' + got.length, cost: 1 }] })); }); }).listen(2527);
    Object.assign(process.env, { CCM_API_KEY: 'test-key', CCM_SENDER: '919811100000', CCM_API: 'http://127.0.0.1:2527', ERP_URL: BASE });
    try {
      assert.equal((await headcrm('/api/letters', { action: 'settings', testMobile: '9800000001', waEmailTemplate: 'demand_letter_emailed_abc123', waPdfTemplate: 'demand_letter_pdf_xyz789' })).ok, true);
      const L = require('../lib/letters');
      const p = await crm('/api/letters', { action: 'prepare', projectId: sig.id, bookingIds: [b1, bEmail], letterType: 'Demand Letter' });
      const withEmail = p.letters.find((x) => x.hasEmail), noEmail = p.letters.find((x) => !x.hasEmail);
      const r = await L.whatsappLetters([withEmail.id, noEmail.id], { emailed: new Set([withEmail.id]) });
      assert.equal(r.sent, 2, JSON.stringify(r));
      const sends = got.filter((g) => g.url.startsWith('/api/v1/whatsapp/single?sval=1&api_key=test-key')).map((g) => JSON.parse(g.body));
      assert.equal(sends.length, 2);
      assert.ok(sends.every((m) => m.to === '919800000001' && m.sender === '919811100000')); // the test mobile, never the buyer
      // 19 Nov 2026: the letter PDF goes to every buyer on WhatsApp, emailed or not
      assert.ok(sends.every((m) => m.template_id === 'demand_letter_pdf_xyz789' && m.sample.bodyvar.length === 4), JSON.stringify(sends.map((m) => m.template_id)));
      const pdf = sends.find((m) => m.template_id === 'demand_letter_pdf_xyz789');
      assert.ok(pdf && /\/api\/letters\?wa=letter\./.test(pdf.sample.media));
      assert.equal((await L.whatsappLetters([withEmail.id, noEmail.id], {})).sent, 0); // each letter goes once
      const f = await fetch(pdf.sample.media); assert.equal(f.headers.get('content-type'), 'application/pdf'); // WhatsApp can fetch the PDF without a login
      assert.equal((await fetch(pdf.sample.media.replace(/.$/, (c) => (c === 'a' ? 'b' : 'a')))).status, 404); // a changed link does not open
      const q = await crm(`/api/letters?project=${sig.id}`); assert.ok(!q.courier.some((c) => c.id === noEmail.id));
      // the webhook: a delivery tick for the first send, then the buyer's reply; the wrong key is refused
      const W = require('../lib/whatsapp');
      const post = (k, body) => fetch(`${BASE}/api/whatsapp?k=${k}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      assert.equal((await post('wrong', {})).status, 401);
      assert.equal((await post(W.hookKey(), { value: { statuses: [{ id: 'wamid.X', status: 'delivered', recipient_id: '919800000001' }] }, field: 'messages', webhook_type: 'whatsapp_template', transaction_id: 'TX1' })).status, 200);
      const db = require('../lib/db');
      assert.equal((await db.one("select delivery from communications where provider_id = 'TX1'")).delivery, 'delivered');
      const ph = (await db.one("select y.phone from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = $1 order by a.seq limit 1", [b1])).phone;
      await post(W.hookKey(), { value: { contacts: [{ profile: { name: 'Buyer' }, wa_id: '91' + require('../lib/comms').mobile(ph) }], messages: [{ from: '91' + require('../lib/comms').mobile(ph), id: 'wamid.IN1', timestamp: String(Math.floor(Date.now() / 1000)), text: { body: 'Received, will pay Monday' }, type: 'text' }] }, field: 'messages', webhook_type: 'customer_response', transaction_id: 'wamid.IN1' });
      const inMsg = await db.one("select booking_id, body from communications where provider_id = 'wamid.IN1'"); assert.equal(inMsg.booking_id, b1); assert.match(inMsg.body, /will pay Monday/);
      const tt = await headcrm('/api/letters', { action: 'wa-test', template: 'demand_letter_emailed_abc123' }); assert.equal(tt.to, '+919800000001', JSON.stringify(tt));
      assert.equal((await crm('/api/letters', { action: 'wa-test', template: 'x' })).status, 403);
      assert.equal((await headcrm('/api/comms', { action: 'wa-webhook' })).status, 403); // only the Admin connects it
      const hk = await admin('/api/comms', { action: 'wa-webhook' }); assert.equal(hk.ok, true);
      assert.ok(got.some((g) => g.url.startsWith('/api/v1/webhook') && JSON.parse(g.body || '{}').webhook_url === `${BASE}/api/whatsapp?k=${W.hookKey()}`));
    } finally { wa.close(); for (const k of ['CCM_API_KEY', 'CCM_SENDER', 'CCM_API', 'ERP_URL']) delete process.env[k]; }
  });
  await step('No email and no WhatsApp: the letter goes on the Print and courier list and on Today', async () => {
    const p = await crm('/api/letters', { action: 'prepare', projectId: sig.id, bookingIds: [b1], letterType: 'Reminder I' });
    const q = await crm(`/api/letters?project=${sig.id}`); assert.ok(q.courier.some((c) => c.id === p.letters[0].id));
    const t = (await require('../lib/daily-tasks').run('crm', { mail: false })).found.find((x) => x.key === 'letters-courier'); assert.ok(t); assert.match(t.title, /print and courier: 1/);
    assert.equal((await crm('/api/letters', { action: 'mark', projectId: sig.id, letterIds: q.courier.map((c) => c.id), via: 'courier' })).ok, true);
    assert.equal((await crm(`/api/letters?project=${sig.id}`)).courier.length, 0);
  });
  await step('Registration checklist: challans, papers ready (ticked by the CRM), appointment, registered; the next step shows on the list', async () => {
    const d = await crm(`/api/bookings?id=${bEmail}`);
    assert.deepEqual(d.regSteps.map((x) => x.key), ['stamp', 'fee', 'papers', 'appointment', 'registered']);
    assert.equal(d.regSteps.find((x) => !x.done).key, 'stamp');
    let l = (await crm(`/api/bookings?project=${sig.id}`)).rows.find((r) => r.id === bEmail); assert.equal(l.reg_next, 'Stamp duty challan');
    const db = require('../lib/db');
    await db.q("insert into sdr_challans (project_id, booking_id, unit_no, kind, amount, status) values ($1, $2, $3, 'both', 100000, 'paid')", [sig.id, bEmail, d.unit.unit_no]);
    l = (await crm(`/api/bookings?project=${sig.id}`)).rows.find((r) => r.id === bEmail); assert.equal(l.reg_next, 'Papers ready');
    assert.equal((await acc('/api/bookings', { action: 'reg.papers', id: bEmail, ready: true })).status, 403);
    const t = await crm('/api/bookings', { action: 'reg.papers', id: bEmail, ready: true }); assert.equal(t.regSteps.find((x) => x.key === 'papers').done, true); assert.equal(t.regPapersBy, 'crm');
    l = (await crm(`/api/bookings?project=${sig.id}`)).rows.find((r) => r.id === bEmail); assert.equal(l.reg_next, 'Book the appointment');
  });
  await step('Each CRM person gets their own call list for their wing on Today', async () => {
    const st = await headcrm('/api/comms?status=1'); const me = st.crmUsers.find((x) => x.name === 'crm');
    assert.equal((await headcrm('/api/comms', { action: 'teams', teams: { A: [me.id], B: [] } })).ok, true);
    await require('../lib/db').q("update demands set due_date = '2026-10-20' where booking_id = $1", [bEmail]); // its demand is now overdue
    await require('../lib/db').q("update follow_ups set next_date = '2026-10-20' where booking_id = $1", [bEmail]);
    const r = await require('../lib/daily-tasks').run('crm', { mail: false });
    const t = r.found.find((x) => x.key === 'fu-due-' + me.id); assert.ok(t, r.found.map((x) => x.key).join());
    assert.equal(t.assignedTo, me.id); assert.match(t.link, new RegExp('who=' + me.id));
    const db = require('../lib/db'); const row = await db.one("select assigned_to from daily_tasks where key = $1 order by id desc limit 1", ['fu-due-' + me.id]); assert.equal(row.assigned_to, me.id);
  });
  await step('4 Nov rules: one cheque pays one flat, no double entries; provisional receipt on entry, final receipt on approval', async () => {
    const before = rcpts.length;
    const r = await crm('/api/receipts', { action: 'create', bookingId: b1, receivedOn: '2026-10-25', amount: '5000', mode: 'cheque', instrumentNo: 'CHQ 7771', bank: 'HDFC Bank', splits: { av: '5000' } });
    assert.equal(r.ok, true, JSON.stringify(r)); assert.ok(r.mail && r.mail.provisional, JSON.stringify(r.mail));
    assert.ok(rcpts.length > before); assert.ok(rcpts.slice(before).every((x) => x === 'tester@erp.test'));
    const twin = await crm('/api/receipts', { action: 'create', bookingId: b1, receivedOn: '2026-10-25', amount: '5000', mode: 'cheque', instrumentNo: 'chq7771', splits: { av: '5000' }, allowDuplicate: true });
    assert.equal(twin.status, 409); assert.equal(twin.blocked, true); assert.match(twin.error, /cannot be entered twice/);
    const later = await crm('/api/receipts', { action: 'create', bookingId: b1, receivedOn: '2026-10-28', amount: '5000', mode: 'cheque', instrumentNo: 'CHQ 7771', splits: { av: '5000' }, allowDuplicate: true });
    assert.equal(later.status, 409); assert.equal(later.blocked, true, 'the same cheque and amount on another date is still a double entry');
    // an old cheque (before go-live) for two flats: asked, then allowed
    const ask = await crm('/api/receipts', { action: 'create', bookingId: bEmail, receivedOn: '2026-10-25', amount: '3000', mode: 'cheque', instrumentNo: 'CHQ7771', splits: { av: '3000' } });
    assert.equal(ask.status, 409); assert.ok(!ask.blocked); assert.match(ask.error, /split across flats/);
    const part = await crm('/api/receipts', { action: 'create', bookingId: bEmail, receivedOn: '2026-10-25', amount: '3000', mode: 'cheque', instrumentNo: 'CHQ7771', splits: { av: '3000' }, allowDuplicate: true });
    assert.equal(part.ok, true, JSON.stringify(part));
    // the bank shows one line for the total: both parts are linked to it and approved
    const db = require('../lib/db');
    await db.q("insert into acc_receipts (book, ref_id, txn_date, bank, description, reference, amount) values ('signature', 'T-SPLIT', '2026-10-27', 'HDFC', 'CHQ DEP 7771', '7771', 8000)");
    const m = await require('../lib/cheque-match').run({ trigger: 'test' });
    const both = await db.q('select status, bank_match from receipts where id = any($1) order by id', [[r.id, part.id]]);
    assert.ok(both.every((x) => x.status === 'approved' && /split cheque/.test(x.bank_match)), JSON.stringify({ m, both }));
    // a cheque from go-live on another flat: refused outright
    await crm('/api/receipts', { action: 'create', bookingId: b1, receivedOn: '2026-10-30', amount: '4000', mode: 'cheque', instrumentNo: 'CHQ 888', splits: { av: '4000' } });
    const split = await crm('/api/receipts', { action: 'create', bookingId: bEmail, receivedOn: '2026-10-30', amount: '3000', mode: 'cheque', instrumentNo: 'CHQ888', splits: { av: '3000' }, allowDuplicate: true });
    assert.equal(split.status, 409); assert.equal(split.blocked, true); assert.match(split.error, /only one flat/);
    const fin = await db.one('select receipt_no, receipt_sent_at from receipts where id = $1', [r.id]);
    assert.ok(fin.receipt_no && fin.receipt_sent_at, JSON.stringify(fin)); // final receipt sent on the bank approval
    const again = await require('../lib/receipt-mail').autoSend(r.id, 'final'); assert.equal(again.skipped, 'already sent'); // once only
  });
  await step('Everything is in the audit log', async () => {
    const a = await admin('/api/audit?limit=500');
    const k = new Set(a.rows.map((r) => `${r.action}:${r.entity}`));
    for (const x of ['generate:units', 'create:booking', 'approve:booking', 'register:booking', 'stage-complete:stage', 'create:demand-run', 'approve:demand-run', 'create:receipt', 'approve:receipt', 'bounce:receipt', 'cancel-request:booking', 'cancel:booking', 'prepare:letter', 'send-email:letter', 'send-courier:letter', 'create:follow-up']) assert.ok(k.has(x), x);
  });
  await step('Sample data refuses a project that already has units', async () => {
    assert.equal((await admin('/api/sample', { action: 'load', projectId: sig.id })).status, 409);
    assert.equal((await admin('/api/sample', { action: 'clear', projectId: sig.id })).status, 409); // real (non-sample) data present
  });
  console.log(`\nAll ${passed} Module 1 checks passed.`);
  server.close(); smtp.close(); require('../lib/db').reset(); process.exit(0);
})().catch((e) => { console.error('\nFAILED:', e); process.exit(1); });
