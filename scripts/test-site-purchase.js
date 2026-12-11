// Site Today page and purchase approvals: site asks for material, Management approves by the one-tap link or a WhatsApp
// reply, Purchase orders, site receives with a photo of the challan (also logged as a site delivery), money stays
// hidden from site logins, a request waiting 24 hours gets a reminder to Management only (not the Admin), and the 10 am summary.
// DATABASE_URL=postgres://... (EMPTY database) node scripts/test-site-purchase.js
require('./login-code-helper'); // staff sign-in: password, then the code (ERP_TEST_OTP)
const assert = require('assert/strict');
process.env.PORT = process.env.PORT || '3997';
const server = require('./dev-server');
const net = require('net'), http = require('http');
const mails = [];
const smtp = net.createServer((sock) => {
  sock.setEncoding('utf8'); let data = false, buf = '', authStep = 0, cur = { to: [], body: '' };
  sock.write('220 test\r\n');
  sock.on('data', (d) => {
    buf += d;
    if (data) { const i = buf.indexOf('\r\n.\r\n'); if (i >= 0) { cur.body = buf.slice(0, i); mails.push(cur); cur = { to: [], body: '' }; data = false; buf = buf.slice(i + 5); sock.write('250 ok\r\n'); } return; }
    let i; while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (/^EHLO/i.test(line)) sock.write('250 hello\r\n');
      else if (/^AUTH LOGIN/i.test(line)) sock.write('334 VXNlcm5hbWU6\r\n');
      else if (/^RCPT TO:<(.+)>/i.test(line)) { cur.to.push(line.match(/<(.+)>/)[1]); sock.write('250 ok\r\n'); }
      else if (/^MAIL FROM/i.test(line) || /^RSET/i.test(line)) sock.write('250 ok\r\n');
      else if (/^DATA/i.test(line)) { data = true; sock.write('354 go\r\n'); return sock.emit('data', ''); }
      else if (/^QUIT/i.test(line)) { sock.write('221 bye\r\n'); sock.end(); }
      else if (line.length && !/^\s/.test(line)) sock.write(authStep ? '235 ok\r\n' : ((authStep = 1), '334 UGFzc3dvcmQ6\r\n'));
    }
  });
}).listen(2536);
const wa = []; // what the ERP sent to Click Connect
const ccm = http.createServer((req, res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { wa.push({ url: req.url, body: b ? JSON.parse(b) : null }); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ success: true, results: [{ transaction_id: 'TX' + wa.length }] })); }); }).listen(2537);
const BASE = `http://localhost:${process.env.PORT}`;
Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: '2536', SMTP_TLS: '0', SMTP_USER: 'erp@test.local', SMTP_PASS: 'x', CCM_API_KEY: 'k', CCM_SENDER: '919811100000', CCM_API: 'http://127.0.0.1:2537', ERP_URL: BASE });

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
const anon = client();
let passed = 0;
const step = async (name, fn) => { await fn(); passed++; console.log('  ✓', name); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// a real (tiny) JPEG
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

(async () => {
  const admin = client();
  await admin('/api/session', { action: 'setup', name: 'Rafi', username: 'admin', password: 'admin-password-1' });
  const m = await admin('/api/masters'), sig = m.projects.find((p) => p.code === 'SIGNATURE');
  await require('../lib/db').q("update users set email = 'rafi@test.local', phone = '9800000009' where username = 'admin'");
  const people = {};
  for (const [username, role, phone, email] of [['siteeng', 'site_engineer', '9800000001', ''], ['sameer', 'management', '9800000002', 'sameer@test.local'], ['buyer1', 'purchase_team', '', ''], ['acc', 'head_accounts', '', ''], ['headcrm', 'head_crm', '', '']]) {
    const r = await admin('/api/users', { action: 'create', name: username === 'sameer' ? 'Sameer' : username, username, role, phone, email, projects: [sig.id] });
    const c = client();
    await c('/api/session', { action: 'login', username, password: r.tempPassword });
    await c('/api/session', { action: 'password', current: r.tempPassword, next: `${username}-password-1` });
    people[username] = c;
  }
  const { siteeng, sameer, buyer1, acc, headcrm } = people;
  const P = (c, body) => c('/api/me?purchase=1', body);
  { const ls = await headcrm('/api/letters', { action: 'settings', testEmail: 'test@test.local', testMobile: '9800000002' }); assert.equal(ls.ok, true, JSON.stringify(ls)); }
  const sa = require('../lib/staff-alerts'), kv = require('../lib/portal/kv');

  let pr1;
  await step('Site sees quantities and BOQ lines but no rates; asks for steel in two sizes', async () => {
    const g = await P(siteeng);
    assert.equal(g.status, 200, JSON.stringify(g).slice(0,300)); assert.equal(g.can.request, true, JSON.stringify(g).slice(0,400)); assert.equal(g.can.approve, false); assert.equal(g.can.readChallan, false);
    assert.ok(g.budget.lines.length > 5); assert.ok(g.budget.lines.every((l) => l.rmcRate == null && l.cementRate == null)); assert.equal(g.budget.steelRate, undefined);
    const line = g.budget.lines.find((l) => l.steel > 0).key;
    const r = await P(siteeng, { op: 'request', data: { material: 'Steel', items: [{ spec: '12 mm', qty: 4 }, { spec: '16 mm', qty: 6 }], line, wing: g.wings[line.split('|')[0]][0], neededBy: '' } });
    assert.equal(r.status, 200, r.error); pr1 = r.doc; assert.equal(pr1.status, 'pending_approval'); assert.equal(pr1.budgetRate, undefined);
  });

  await step('Management is emailed straight away with a one-tap link (test version: the test address only)', async () => {
    const o = await kv.hget('po:orders', pr1.id);
    assert.ok(o.notifiedAt); assert.equal(o.notified.email, true);
    const mail = mails.find((x) => x.body.includes(pr1.no));
    assert.deepEqual(mail.to, ['test@test.local']);
    const decoded = (mail.body.match(/(?:^|\r\n\r\n)((?:[A-Za-z0-9+/=]{20,}\r\n)+)/g) || []).map((b) => Buffer.from(b.replace(/\s+/g, ''), 'base64').toString('utf8')).join('\n') + mail.body;
    assert.match(decoded, /\/approve\?t=/);
  });

  await step('The link shows the request, refuses a rejection without a reason, approves in one tap, and cannot be reused or forged', async () => {
    const t = await sa.token(pr1.id, 'sameer');
    const v = await anon(`/api/me?purchase=1&t=${encodeURIComponent(t)}`);
    assert.equal(v.status, 200); assert.equal(v.approver, 'Sameer'); assert.equal(v.order.no, pr1.no); assert.equal(v.order.items.length, 2);
    assert.equal((await anon(`/api/me?purchase=1&t=${encodeURIComponent(t.slice(0, -2) + 'xx')}`)).status, 410);
    assert.equal((await anon('/api/me?purchase=1', { op: 'link', t, ok: false, note: '' })).status, 409);
    const ok = await anon('/api/me?purchase=1', { op: 'link', t, ok: true });
    assert.equal(ok.status, 200, ok.error); assert.equal(ok.status === 200 && ok.ok, true);
    const o = await kv.hget('po:orders', pr1.id); assert.equal(o.status, 'requested'); assert.equal(o.approval.by, 'sameer'); assert.match(o.history.at(-1).did, /approval link/);
    assert.equal((await anon('/api/me?purchase=1', { op: 'link', t, ok: true })).status, 409);
    // a site login's link (it cannot approve) does nothing
    const pr = await P(siteeng, { op: 'request', data: { material: 'Cement', items: [{ spec: 'OPC 53', qty: 50 }], line: 'Project|Cement', wing: '—' } });
    const bad = await anon('/api/me?purchase=1', { op: 'link', t: await sa.token(pr.doc.id, 'siteeng'), ok: true });
    assert.equal(bad.status, 409); assert.match(bad.error, /Only Management/);
    await P(sameer, { op: 'reject', id: pr.doc.id, data: { note: 'Use the cement at site first' } });
  });

  let pr2;
  await step('Sameer can also approve by replying on WhatsApp; a message from anyone else is a normal message', async () => {
    const g = await P(siteeng), line = g.budget.lines.find((l) => l.rmc > 0).key;
    pr2 = (await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M40', qty: 30 }], line, wing: g.wings[line.split('|')[0]][0] } })).doc;
    const W = require('../lib/whatsapp');
    const msg = (from, body, id) => fetch(`${BASE}/api/whatsapp?k=${W.hookKey()}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: { messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), text: { body }, type: 'text' }] } }) });
    wa.length = 0;
    await msg('919800000002', `approve ${pr2.no}`, 'w1');
    let o = await kv.hget('po:orders', pr2.id);
    assert.equal(o.status, 'requested'); assert.match(o.history.at(-1).did, /WhatsApp/);
    const reply = wa.find((x) => x.url.includes('agent-reply'));
    assert.ok(reply && /approved/.test(reply.body.reply.message) && reply.body.to === '+919800000002');
    await msg('919800000077', `approve ${pr2.no}`, 'w2'); // not an approver: stays a normal incoming message
    const db = require('../lib/db');
    assert.ok(await db.one("select 1 as x from communications where provider_id = 'w2'"));
    assert.ok(!(await db.one("select 1 as x from communications where provider_id = 'w1'")));
  });

  await step('Purchase orders with rates; site receives with the challan photo; it lands in the site materials log too', async () => {
    const o1 = await P(buyer1, { op: 'order', id: pr1.id, data: { vendor: 'Kamdhenu Steel', items: [{ spec: '12 mm', qty: 4, rate: 60000 }, { spec: '16 mm', qty: 6, rate: 59000 }], amount: 594000, billNo: 'B-77' } });
    assert.equal(o1.status, 200, o1.error);
    const g = await P(siteeng), so = g.orders[pr1.id];
    assert.equal(so.order.vendor, 'Kamdhenu Steel'); assert.equal(so.order.amount, undefined); assert.equal(so.order.rate, undefined); assert.ok(so.order.items.every((i) => i.rate == null));
    assert.ok(so.history.every((h) => !/₹/.test(h.note || '')));
    assert.equal((await P(siteeng, { op: 'receive', id: pr1.id, data: { items: [{ spec: '12 mm', qty: 4 }, { spec: '16 mm', qty: 5.8 }], challan: 'DC-1182', date: '2999-01-01', photo: JPEG } })).status, 400);
    const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    const r = await P(siteeng, { op: 'receive', id: pr1.id, data: { items: [{ spec: '12 mm', qty: 4 }, { spec: '16 mm', qty: 5.8 }], challan: 'DC-1182', date: today, photo: JPEG, vehicle: 'MH04 AB 1234' } });
    assert.equal(r.status, 200, r.error); assert.equal(r.doc.receipt.photo, true); assert.equal(r.doc.order.amount, undefined); assert.equal(r.doc.flags.short, true);
    const ph = await siteeng(`/api/me?purchase=1&photo=${pr1.id}`, null, true);
    assert.equal(ph.headers.get('content-type'), 'image/jpeg');
    const day = await kv.hget('site:materials', today);
    const it = day.items['po' + pr1.id];
    assert.equal(it.type, 'in'); assert.equal(it.material, 'steel'); assert.equal(it.qty, 9.8); assert.equal(it.challan, 'DC-1182'); assert.equal(it.po, pr1.no); assert.equal(it.supplier, 'Kamdhenu Steel');
    const am = await P(acc); assert.equal(am.orders[pr1.id].order.amount, 594000); // Accounts still sees the bill
  });

  await step('Different vendors for different grades: each vendor gets its own order, bill and PO no.', async () => {
    const g = await P(siteeng), line = g.budget.lines.find((l) => l.rmc > 0).key;
    const pr = (await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M35', qty: 17.5 }, { spec: 'M60', qty: 14 }], line, wing: g.wings[line.split('|')[0]][0] } })).doc;
    assert.equal((await P(sameer, { op: 'approve', id: pr.id, data: {} })).status, 200);
    const r = await P(buyer1, { op: 'order', id: pr.id, data: { billDate: '2026-11-16', items: [
      { spec: 'M35', qty: 17.5, rate: 7700, vendor: 'Skyway RMC', billNo: 'SK-11', poNo: 'PO-501' },
      { spec: 'M60', qty: 14, rate: 9100, vendor: 'Ultratech RMC', amount: 127400, billNo: 'UT-9', poNo: 'PO-502' }] } });
    assert.equal(r.status, 200, r.error); assert.equal(r.split.length, 2);
    const [a, b] = r.split;
    assert.equal(a.id, pr.id); assert.equal(a.no, pr.no); assert.equal(b.no, pr.no + '-B');
    assert.deepEqual([a.order.vendor, a.order.poNo, a.order.billNo, a.order.amount, a.qty, a.spec], ['Skyway RMC', 'PO-501', 'SK-11', 134750, 17.5, 'M35']);
    assert.deepEqual([b.order.vendor, b.order.poNo, b.order.billNo, b.order.amount, b.qty, b.spec, b.status], ['Ultratech RMC', 'PO-502', 'UT-9', 127400, 14, 'M60', 'ordered']);
    assert.ok(b.approval.ok); assert.match(b.history.find((h) => /Split from/.test(h.did)).did, /Ultratech RMC supplies M60/);
    // the site confirms each vendor's delivery on its own
    const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    assert.equal((await P(siteeng, { op: 'receive', id: b.id, data: { qty: 14, challan: 'UT-DC-4', date: today } })).status, 200);
    // one vendor for all, given on the first line only: one order, as before
    const pr3 = (await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M35', qty: 5 }, { spec: 'M60', qty: 3 }], line, wing: g.wings[line.split('|')[0]][0] } })).doc;
    await P(sameer, { op: 'approve', id: pr3.id, data: {} });
    const one = await P(buyer1, { op: 'order', id: pr3.id, data: { items: [{ spec: 'M35', qty: 5, rate: 7700, vendor: 'Skyway RMC', poNo: 'PO-600' }, { spec: 'M60', qty: 3, rate: 9100 }] } });
    assert.equal(one.status, 200, one.error); assert.ok(!one.split); assert.deepEqual([one.doc.order.vendor, one.doc.order.poNo, one.doc.order.amount], ['Skyway RMC', 'PO-600', 65800]);
  });

  await step('One grade split between vendors: 18 m³ of M25 from three plants, each its own order and bill', async () => {
    const g = await P(siteeng), line = g.budget.lines.find((l) => l.rmc > 0).key;
    const pr = (await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M25', qty: 18 }], line, wing: g.wings[line.split('|')[0]][0] } })).doc;
    assert.equal((await P(sameer, { op: 'approve', id: pr.id, data: {} })).status, 200);
    // more than approved across the vendors: refused for the buyer
    const over = await P(buyer1, { op: 'order', id: pr.id, data: { parts: [{ spec: 'M25', qty: 10, rate: 7000, vendor: 'Plant A' }, { spec: 'M25', qty: 10, rate: 7100, vendor: 'Plant B' }] } });
    assert.equal(over.status, 409); assert.match(over.error, /add up to 20/);
    const r = await P(buyer1, { op: 'order', id: pr.id, data: { billDate: '2026-11-24', parts: [
      { spec: 'M25', qty: 6, rate: 7000, vendor: 'Plant A', billNo: 'A-1' },
      { spec: 'M25', qty: 6, rate: 7100, vendor: 'Plant B', billNo: 'B-1', poNo: 'PO-B' },
      { spec: 'M25', qty: 6, rate: 7200, vendor: 'Plant C', amount: 43200 }] } });
    assert.equal(r.status, 200, r.error); assert.equal(r.split.length, 3);
    assert.deepEqual(r.split.map((x) => x.no), [pr.no, pr.no + '-B', pr.no + '-C']);
    assert.deepEqual(r.split.map((x) => [x.order.vendor, x.qty, x.order.qty, x.order.rate, x.order.amount, x.status]),
      [['Plant A', 6, 6, 7000, 42000, 'ordered'], ['Plant B', 6, 6, 7100, 42600, 'ordered'], ['Plant C', 6, 6, 7200, 43200, 'ordered']]);
    assert.deepEqual([r.split[1].order.billNo, r.split[1].order.poNo], ['B-1', 'PO-B']);
    assert.ok(r.split.every((x) => x.approval.ok));
    // two rows of the same vendor: one ordinary order
    const pr2 = (await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M25', qty: 8 }], line, wing: g.wings[line.split('|')[0]][0] } })).doc;
    await P(sameer, { op: 'approve', id: pr2.id, data: {} });
    const one = await P(buyer1, { op: 'order', id: pr2.id, data: { parts: [{ spec: 'M25', qty: 4, rate: 7000, vendor: 'Plant A' }, { spec: 'M25', qty: 4, rate: 7000, vendor: 'plant a' }] } });
    assert.equal(one.status, 200, one.error); assert.ok(!one.split); assert.deepEqual([one.doc.order.vendor, one.doc.order.qty, one.doc.order.amount], ['Plant A', 8, 56000]);
  });

  await step('Part of an approval ordered now: the balance stays approved as its own request and can be ordered later', async () => {
    const g = await P(siteeng), line = g.budget.lines.find((l) => l.rmc > 0).key;
    const pr = (await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M30', qty: 18 }], line, wing: g.wings[line.split('|')[0]][0] } })).doc;
    assert.equal((await P(sameer, { op: 'approve', id: pr.id, data: {} })).status, 200);
    const r = await P(buyer1, { op: 'order', id: pr.id, data: { qty: 6, rate: 7000, vendor: 'Plant A', amount: 42000 } });
    assert.equal(r.status, 200, r.error);
    assert.deepEqual([r.doc.status, r.doc.qty, r.doc.order.qty], ['ordered', 6, 6]);
    assert.equal(r.balance.length, 1);
    const b = r.balance[0];
    assert.deepEqual([b.no, b.status, b.qty, b.items[0].spec, b.items[0].qty, !!b.approval.ok, !!b.order], [pr.no + '-B', 'requested', 12, 'M30', 12, true, false]);
    // the balance is ordered later, from two vendors
    const r2 = await P(buyer1, { op: 'order', id: b.id, data: { parts: [{ spec: 'M30', qty: 6, rate: 7050, vendor: 'Plant B' }, { spec: 'M30', qty: 6, rate: 7100, vendor: 'Plant C' }] } });
    assert.equal(r2.status, 200, r2.error); assert.equal(r2.split.length, 2); assert.ok(!r2.balance);
    assert.deepEqual(r2.split.map((x) => [x.order.vendor, x.order.qty]), [['Plant B', 6], ['Plant C', 6]]);
    assert.notEqual(r2.split[1].no, pr.no + '-B');
    // a size left at 0 on a two-grade order becomes the balance too
    const pr2 = (await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M35', qty: 10 }, { spec: 'M60', qty: 4 }], line, wing: g.wings[line.split('|')[0]][0] } })).doc;
    await P(sameer, { op: 'approve', id: pr2.id, data: {} });
    const r3 = await P(buyer1, { op: 'order', id: pr2.id, data: { vendor: 'Plant A', amount: 77000, items: [{ spec: 'M35', qty: 10, rate: 7700 }, { spec: 'M60', qty: 0, rate: '' }] } });
    assert.equal(r3.status, 200, r3.error);
    assert.deepEqual([r3.doc.spec, r3.doc.qty], ['M35', 10]);
    assert.deepEqual(r3.balance[0].items.map((x) => [x.spec, x.qty]), [['M60', 4]]);
  });

  await step('An order placed short of the approval before balances existed: "Order the rest" makes the remainder its own request', async () => {
    const g = await P(siteeng), line = g.budget.lines.find((l) => l.rmc > 0).key;
    const pr = (await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M10', qty: 18 }], line, wing: g.wings[line.split('|')[0]][0] } })).doc;
    await P(sameer, { op: 'approve', id: pr.id, data: {} });
    // as on the old portal: the order carries 6 and the request still says 18
    const kv = require('../lib/portal/kv'); const doc = await kv.hget('po:orders', pr.id);
    Object.assign(doc, { status: 'ordered', order: { vendor: 'unwal rmc llp', qty: 6, rate: 6018, amount: 36108, items: [{ spec: 'M10', qty: 6, rate: 6018 }] } });
    await kv.hset('po:orders', pr.id, doc);
    assert.equal((await P(siteeng, { op: 'rest', id: pr.id, data: {} })).status, 403);
    const r = await P(buyer1, { op: 'rest', id: pr.id, data: {} });
    assert.equal(r.status, 200, r.error);
    assert.deepEqual([r.doc.qty, r.doc.restNo, r.balance[0].qty, r.balance[0].status, !!r.balance[0].approval.ok], [6, r.balance[0].no, 12, 'requested', true]);
    assert.equal((await P(buyer1, { op: 'rest', id: pr.id, data: {} })).status, 409);
    const o2 = await P(buyer1, { op: 'order', id: r.balance[0].id, data: { qty: 12, rate: 6018, vendor: 'Plant B', amount: 72216 } });
    assert.equal(o2.status, 200, o2.error); assert.ok(!o2.balance);
  });

  await step('One order, bills from several vendors and part still to come: each bill its own entry, the rest awaiting delivery (11 Dec 2026)', async () => {
    const g = await P(siteeng), line = g.budget.lines.find((l) => l.rmc > 0).key;
    const pr = (await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M25', qty: 10 }], line, wing: g.wings[line.split('|')[0]][0] } })).doc;
    await P(sameer, { op: 'approve', id: pr.id, data: {} });
    assert.equal((await P(buyer1, { op: 'order', id: pr.id, data: { qty: 10, rate: 6000, vendor: 'Plant G', poNo: 'PO-88' } })).status, 200);
    const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    assert.equal((await P(siteeng, { op: 'receive', id: pr.id, data: { qty: 6, challan: 'DC-1, DC-2', date: today } })).status, 200);
    const bad = await P(buyer1, { op: 'bill_check', id: pr.id, data: { bills: [{ vendor: 'Plant G', qty: 4, billNo: 'G-1', amount: 24000, billDate: today }, { vendor: 'Plant S', qty: 1, billNo: 'S-9', amount: 6000, billDate: today }], pending: 4 } });
    assert.match(bad.error, /add up to 5/);
    assert.match((await P(buyer1, { op: 'bill_check', id: pr.id, data: { bills: [{ vendor: 'Plant G', qty: 4, billNo: 'G-1', amount: 24000, billDate: today }, { vendor: 'Plant S', qty: 2, billNo: 'S-9', amount: 12000, billDate: today }], pending: 9 } })).error, /Only 4 /);
    const r = await P(buyer1, { op: 'bill_check', id: pr.id, data: { bills: [{ vendor: 'Plant G', qty: 4, billNo: 'G-1', amount: 24000, billDate: today, challan: 'DC-1' }, { vendor: 'Plant S', qty: 2, billNo: 'S-9', amount: 12000, billDate: today, challan: 'DC-2' }], pending: 4 } });
    assert.equal(r.status, 200, r.error);
    assert.deepEqual([r.doc.status, r.doc.order.vendor, r.doc.qty, r.doc.bill.billNo, r.doc.bill.team], ['bill_approval', 'Plant G', 4, 'G-1', 'purchase']);
    const b2 = r.balance.find((x) => x.status === 'bill_approval'), rest = r.balance.find((x) => x.status === 'ordered');
    assert.deepEqual([b2.no, b2.order.vendor, b2.qty, b2.order.amount, b2.receipt.challan, b2.order.orderedFrom], [pr.no + '-B', 'Plant S', 2, 12000, 'DC-2', 'Plant G']);
    assert.deepEqual([rest.no, rest.order.vendor, rest.qty, rest.order.amount, !!rest.receipt], [pr.no + '-C', 'Plant G', 4, 24000, false]);
    // each goes on by itself: Management approves the second vendor's bill and says when to pay; the rest is received later
    const be = await P(sameer, { op: 'bill_ok', id: b2.id, data: { payOn: '2026-12-20' } });
    assert.equal(be.status, 200, be.error); assert.deepEqual([be.doc.status, be.doc.bill.vendor, be.doc.accounts.payOn], ['accounts_ok', 'Plant S', '2026-12-20']);
    assert.equal((await P(siteeng, { op: 'receive', id: rest.id, data: { qty: 4, challan: 'DC-3', date: today } })).status, 200);
    // one bill for all of it from the ordered vendor still works the old way
    const one = await P(buyer1, { op: 'bill_check', id: rest.id, data: { billNo: 'G-2', billAmount: 24000, billDate: today } });
    assert.equal(one.status, 200, one.error); assert.ok(!one.balance);
  });

  await step('Delivered 8, bill for 4 so far: the rest waits for its bill; an order placed can be cancelled with a reason (11 Dec 2026)', async () => {
    const g = await P(siteeng), line = g.budget.lines.find((l) => l.rmc > 0).key;
    const mk = async (qty) => { const pr = (await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M30', qty }], line, wing: g.wings[line.split('|')[0]][0] } })).doc; await P(sameer, { op: 'approve', id: pr.id, data: {} }); await P(buyer1, { op: 'order', id: pr.id, data: { qty, rate: 6000, vendor: 'Plant K' } }); return pr; };
    const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    const a = await mk(8);
    await P(siteeng, { op: 'receive', id: a.id, data: { qty: 8, challan: 'DC-8', date: today } });
    const r = await P(buyer1, { op: 'bill_check', id: a.id, data: { bills: [{ vendor: 'Plant K', qty: 4, billNo: 'K-1', amount: 24000, billDate: today }], billLater: true } });
    assert.equal(r.status, 200, r.error);
    assert.deepEqual([r.doc.qty, r.doc.status, r.balance.length, r.balance[0].status, r.balance[0].qty, r.balance[0].receipt.qty], [4, 'bill_approval', 1, 'received', 4, 4]);
    // cancelling: not before ordering this way, and not once something was received
    const b = await mk(5);
    assert.equal((await P(siteeng, { op: 'cancel', id: b.id, data: { reason: 'Vendor delay' } })).status, 403);
    assert.match((await P(buyer1, { op: 'cancel', id: b.id, data: {} })).error, /Choose why/);
    assert.match((await P(buyer1, { op: 'cancel', id: b.id, data: { reason: 'Other' } })).error, /Say why/);
    const cx = await P(buyer1, { op: 'cancel', id: b.id, data: { reason: 'Found a cheaper price', note: 'Plant L quoted less' } });
    assert.equal(cx.status, 200, cx.error); assert.deepEqual([cx.doc.status, cx.doc.cancelled.reason], ['cancelled', 'Found a cheaper price']);
    assert.notEqual((await P(buyer1, { op: 'cancel', id: a.id, data: { reason: 'Not required' } })).status, 200);
    // a site request not needed: the purchase head cancels it before ordering, with the reason
    const c = (await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M30', qty: 2 }], line, wing: g.wings[line.split('|')[0]][0] } })).doc;
    assert.match((await P(buyer1, { op: 'cancel', id: c.id, data: {} })).error, /Choose why/);
    const cc = await P(buyer1, { op: 'cancel', id: c.id, data: { reason: 'Not required' } });
    assert.equal(cc.status, 200, cc.error); assert.deepEqual([cc.doc.status, cc.doc.cancelled.reason], ['cancelled', 'Not required']);
  });

  await step('The site corrects a receipt (wrong challan) until Purchase checks the bill', async () => {
    const g = await P(siteeng), line = g.budget.lines.find((l) => l.rmc > 0).key;
    const pr = (await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M40', qty: 6 }], line, wing: g.wings[line.split('|')[0]][0] } })).doc;
    await P(sameer, { op: 'approve', id: pr.id, data: {} }); await P(buyer1, { op: 'order', id: pr.id, data: { qty: 6, rate: 6000, vendor: 'Plant A' } });
    const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    await P(siteeng, { op: 'receive', id: pr.id, data: { qty: 6, challan: 'WRONG-1', date: today } });
    assert.equal((await P(buyer1, { op: 'receipt_edit', id: pr.id, data: { challan: 'A-77' } })).status, 403);
    assert.match((await P(siteeng, { op: 'receipt_edit', id: pr.id, data: { challan: 'A-77' } })).error, /what was wrong/);
    const e = await P(siteeng, { op: 'receipt_edit', id: pr.id, data: { challan: 'A-77, A-78', qty: '6.5', note: 'Typed another order\'s challan' } });
    assert.equal(e.status, 200, e.error); assert.deepEqual([e.doc.receipt.challan, e.doc.receipt.qty, e.doc.receipt.edited.was.includes('WRONG-1')], ['A-77, A-78', 6.5, true]);
    await P(buyer1, { op: 'bill_check', id: pr.id, data: { billNo: 'A-1', billAmount: 39000, billDate: today } });
    assert.equal((await P(siteeng, { op: 'receipt_edit', id: pr.id, data: { challan: 'X', note: 'x' } })).status, 409);
  });

  await step('Sameer replies just "Approved" on WhatsApp: the last request or bill sent to him is approved (11 Dec 2026)', async () => {
    const SA = require('../lib/staff-alerts'), kv = require('../lib/portal/kv');
    const g = await P(siteeng), line = g.budget.lines.find((l) => l.rmc > 0).key;
    const pr = (await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M50', qty: 3 }], line, wing: g.wings[line.split('|')[0]][0] } })).doc;
    await kv.hset('wa:lastApproval', '9800000002', { id: pr.id, no: pr.no, at: new Date().toISOString() });
    assert.equal(await SA.handleReply('919800000009', 'Approved'), null, 'not from another mobile with nothing sent to it');
    const r = await SA.handleReply('919800000002', 'Approved');
    assert.ok(r && r.handled, JSON.stringify(r));
    assert.equal((await kv.hget('po:orders', pr.id)).status, 'requested');
    // a bill: "Approved 15/12" sets the day to pay
    const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    await P(buyer1, { op: 'order', id: pr.id, data: { qty: 3, rate: 6000, vendor: 'Plant W' } });
    await P(siteeng, { op: 'receive', id: pr.id, data: { qty: 3, challan: 'W-1', date: today } });
    await P(buyer1, { op: 'bill_check', id: pr.id, data: { billNo: 'W-9', billAmount: 18000, billDate: today } });
    await kv.hset('wa:lastApproval', '9800000002', { id: pr.id, no: pr.no, at: new Date().toISOString() });
    await SA.handleReply('919800000002', 'Approved 15/12');
    const o = await kv.hget('po:orders', pr.id);
    assert.equal(o.status, 'accounts_ok'); assert.match(o.accounts.payOn, /-12-15$/);
    // the test message
    await kv.hset('wa:lastApproval', '9800000002', { test: true, no: 'TEST', at: new Date().toISOString() });
    assert.match((await SA.handleReply('919800000002', 'Approved')).reply, /Test received/);
  });

  await step('The bill: ordered without a bill, the site signs it, Purchase checks it, Accounts enter it, Management approves it, then it can be paid', async () => {
    const g = await P(siteeng), line = g.budget.lines.find((l) => l.rmc > 0).key;
    const pr = (await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M20', qty: 10 }], line, wing: g.wings[line.split('|')[0]][0] } })).doc;
    await P(sameer, { op: 'approve', id: pr.id, data: {} });
    // the order: vendor, quantity, rate and PO, no bill yet
    const o = await P(buyer1, { op: 'order', id: pr.id, data: { qty: 10, rate: 6000, vendor: 'Plant Z', poNo: 'PO-77' } });
    assert.equal(o.status, 200, o.error); assert.equal(o.doc.order.amount, 60000);
    const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    assert.equal((await P(siteeng, { op: 'receive', id: pr.id, data: { qty: 9.5, challan: 'DC-9', date: today } })).status, 200);
    // Accounts cannot enter it before Purchase has checked it; Purchase checks it
    assert.equal((await P(acc, { op: 'bill_enter', id: pr.id, data: {} })).status, 409);
    assert.equal((await P(siteeng, { op: 'bill_check', id: pr.id, data: {} })).status, 403);
    assert.match((await P(buyer1, { op: 'bill_check', id: pr.id, data: { billNo: 'Z-101' } })).error, /bill amount/);
    assert.match((await P(buyer1, { op: 'bill_check', id: pr.id, data: { billNo: 'Z-101', billAmount: 59000 } })).error, /more than the delivered quantity/);
    assert.match((await P(buyer1, { op: 'bill_check', id: pr.id, data: { billNo: 'Z-101', billAmount: 59000, note: 'Pump charges extra' } })).error, /bill date/);
    // Purchase enters the bill (11 Dec 2026): it goes straight to Management for approval
    const ck = await P(buyer1, { op: 'bill_check', id: pr.id, data: { billNo: 'Z-101', billAmount: 59000, billDate: today, gst: 9000, scan: JPEG, note: 'Pump charges extra' } });
    assert.equal(ck.status, 200, ck.error);
    assert.deepEqual([ck.doc.status, ck.doc.bill.team, ck.doc.bill.vendor, ck.doc.bill.poNo, ck.doc.bill.amount, ck.doc.bill.expect, ck.doc.bill.over], ['bill_approval', 'purchase', 'Plant Z', 'PO-77', 59000, 57000, true]);
    // not payable yet; Accounts cannot approve it; Management sends it back to Purchase, then approves it from the link with a date to pay
    assert.equal((await P(acc, { op: 'bill_ok', id: pr.id, data: {} })).status, 403);
    assert.equal((await P(acc, { op: 'accounts_ok', id: pr.id, data: {} })).status, 409);
    const back = await P(sameer, { op: 'bill_back', id: pr.id, data: { note: 'Pay for 9.5 m³ only' } });
    assert.equal(back.status, 200, back.error); assert.equal(back.doc.status, 'received');
    await P(buyer1, { op: 'bill_check', id: pr.id, data: { billNo: 'Z-101', billAmount: 57000, billDate: today } });
    const r = await require('../lib/portal/purchase-api').decideById(pr.id, 'sameer', true, '', 'from the approval link', '2026-12-18');
    assert.equal(r.ok, true, r.error); assert.deepEqual([r.state, r.payOn], ['accounts_ok', '2026-12-18']);
    const bills = await require('../lib/book').run('signature', () => require('../lib/accounts').approvedBills());
    const b = bills.find((x) => x.id === pr.id);
    assert.deepEqual([b.vendor, b.billNo, b.poNo, b.amount, b.payOn], ['Plant Z', 'Z-101', 'PO-77', 57000, '2026-12-18']);
    // site logins never see the bill; the approver's link opens the scan
    const sv = (await P(siteeng)).orders[pr.id]; assert.ok(!sv.bill && !sv.accounts);
    const tok = await require('../lib/staff-alerts').token(pr.id, 'sameer');
    const sc = await fetch(`http://localhost:${process.env.PORT}/api/me?purchase=1&scan=1&t=${encodeURIComponent(tok)}`);
    assert.equal(sc.status, 200); assert.equal(sc.headers.get('content-type'), 'image/jpeg');
  });

  await step('A problem report can carry a photo, kept apart from the entry', async () => {
    const r = await siteeng('/api/site', { op: 'add', col: 'hindrances', data: { tower: 'A', category: 'Labour shortage', from: '2026-10-30', description: 'Only 20 men today', status: 'open', photo: JPEG } });
    assert.equal(r.status, 200, r.error); assert.ok(r.doc.photo); assert.ok(!String(JSON.stringify(r.doc)).includes('base64'));
    const ph = await siteeng(`/api/site?photo=${encodeURIComponent(r.doc.photo)}`, null, true);
    assert.equal(ph.headers.get('content-type'), 'image/jpeg');
    assert.equal((await siteeng('/api/site', { op: 'add', col: 'hindrances', data: { description: 'x', photo: 'data:text/html;base64,PGI+' } })).status, 400);
  });

  await step('A request waiting more than 24 hours gets one reminder to Management, and nothing to the Admin', async () => {
    const g = await P(siteeng), line = g.budget.lines.find((l) => l.rmc > 0).key;
    const pr = (await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M25', qty: 12 }], line, wing: g.wings[line.split('|')[0]][0] } })).doc;
    const o = await kv.hget('po:orders', pr.id); o.requestedAt = new Date(Date.now() - 25 * 3600e3).toISOString(); await kv.hset('po:orders', pr.id, o);
    const before = mails.length;
    const r = await sa.runApprovals();
    assert.equal(r.escalated, 1);
    assert.equal(mails.length, before + 1); // the reminder to Management only
    assert.ok((await kv.hget('po:orders', pr.id)).escalatedAt);
    assert.equal((await sa.runApprovals()).escalated, 0);
  });

  await step('The 10 am summary: attention items, over-budget requests, cash needed in 14 days; once a day unless sent by hand', async () => {
    const s = await sa.buildSummary();
    assert.match(s.text, /NEEDS ATTENTION/); assert.match(s.text, /CASH NEEDED IN THE NEXT 14 DAYS/); assert.match(s.subject, /10 am summary/);
    assert.equal(s.wa.length, 5); assert.ok(s.wa.every((v) => !/\n/.test(v)));
    const before = mails.length;
    const r1 = await sa.sendSummary(); assert.equal(r1.email.sent, true); assert.deepEqual(r1.email.to, ['test@test.local']);
    assert.match((await sa.sendSummary()).skipped, /Already sent/);
    assert.equal(mails.length, before + 1);
    const v = await sameer('/api/mgmt', { action: 'summary' }); assert.equal(v.ok, true); assert.ok(v.approvers.some((p) => p.name === 'Sameer'));
    assert.equal((await sameer('/api/mgmt', { action: 'summary-settings', settings: { summaryTemplate: 'x' } })).status, 403);
    assert.equal((await admin('/api/mgmt', { action: 'summary-settings', settings: { summaryTemplate: 'daily_ab', approvalTemplate: 'appr_cd' } })).settings.approvalTemplate, 'appr_cd');
    wa.length = 0; await sa.sendSummary({ force: true });
    const t = wa.find((x) => x.body && x.body.template_id === 'daily_ab'); assert.ok(t); assert.equal(t.body.to, '919800000002'); assert.equal(t.body.sample.bodyvar.length, 5);
  });

  await step('With the approval template set, the request also goes on WhatsApp with six values', async () => {
    wa.length = 0;
    const g = await P(siteeng), line = g.budget.lines.find((l) => l.steel > 0).key;
    await P(siteeng, { op: 'request', data: { material: 'Steel', items: [{ spec: '8 mm', qty: 2 }], line, wing: g.wings[line.split('|')[0]][0] } });
    const t = wa.find((x) => x.body && x.body.template_id === 'appr_cd');
    assert.ok(t); assert.equal(t.body.sample.bodyvar.length, 6); assert.match(t.body.sample.bodyvar[5], /\/approve\?t=/);
  });

  await step('Contractor per sq ft: steel and cement checked against norms, recovered at our cost; final measurement settles and releases retention', async () => {
    const C = (c, body, qs = '') => c('/api/me?contracts=1' + qs, body);
    const g = await C(buyer1); assert.equal(g.status, 200, g.error);
    // Mandal's signed work order is already entered, waiting for Management (once only)
    const md = Object.values(g.wos).find((x) => /Mandal/.test(x.contractor));
    assert.ok(md); assert.equal(md.status, 'pending_approval'); assert.equal(md.area * md.sqftRate, 884488500); assert.equal(md.items.length, 15); assert.equal(md.advance, 44224425);
    assert.equal(md.advanceAt, md.items[2].id); assert.equal(md.areaFactors.length, 20); assert.equal(md.wastage.steelPct, 3); assert.equal(md.gstPct, 18);
    assert.equal(Object.values((await C(buyer1)).wos).filter((x) => /Mandal/.test(x.contractor)).length, 1);
    const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 test').toString('base64');
    assert.equal((await C(buyer1, { op: 'wo_file', id: md.id, data: { data: pdf, name: 'Mandal_WO.pdf' } })).status, 200);
    const fr = await buyer1(`/api/me?contracts=1&file=${md.id}`, null, true); assert.equal(fr.headers.get('content-type'), 'application/pdf');
    const tower = Object.keys(g.cast)[0] || 'T1';
    const w = await C(buyer1, { op: 'wo_save', data: { contractor: 'Test Builders', scope: 'RCC labour', retentionPct: 5, tdsPct: 1, towers: [tower],
      norms: { steelKgPerSqft: 4, cementBagsPerSqft: 0.4 }, wastage: { steelPct: 3, steelRate: 60000, cementPct: 2, cementRate: 400 },
      items: [{ desc: 'RCC structure labour', unit: 'sq ft', rate: 300, qty: 10000 }] } });
    assert.equal(w.status, 200, w.error); const wo = w.wo || Object.values((await C(buyer1)).wos).find((x) => x.contractor === 'Test Builders');
    assert.equal((await C(sameer, { op: 'wo_approve', id: wo.id })).status, 200);
    const day = '2026-10-29';
    await kv.hset('site:materials', day, { date: day, items: { a: { type: 'used', material: 'steel', qty: 9, tower }, b: { type: 'used', material: 'cement', qty: 900, tower } } });
    // bill 1: 2,000 sq ft; recovery suggestion from the norms
    const item = wo.items[0].id;
    const sg = (await C(buyer1, null, `&suggest=${wo.id}&from=2026-10-01&to=2026-10-30`)).suggestion;
    assert.ok(sg.normCalc && sg.normCalc.issued.steel === 9 && sg.normCalc.prevArea === 0); // the form works the recovery out from the sq ft typed
    const b1 = await C(buyer1, { op: 'bill_save', data: { woId: wo.id, from: '2026-10-01', to: '2026-10-30', lines: [{ itemId: item, qty: 2000 }], materialRecovery: 0 } });
    assert.equal(b1.status, 200, b1.error); assert.equal(b1.bill.totals.gross, 600000); assert.equal(b1.bill.totals.retention, 30000);
    const sg2 = (await C(buyer1, null, `&suggest=${wo.id}&from=2026-10-01&to=2026-10-30`)).suggestion; // the draft counts as billed area
    assert.equal(sg2.check.steel.allowed, 8.24); assert.equal(sg2.check.steel.excess, 0.76); assert.equal(sg2.check.cement.excess, 84);
    assert.equal(sg2.material, 45600 + 33600);
    await C(buyer1, { op: 'bill_save', id: b1.bill.id, data: { from: '2026-10-01', to: '2026-10-30', lines: [{ itemId: item, qty: 2000 }], materialRecovery: sg2.material } });
    assert.equal((await C(buyer1, { op: 'bill_submit', id: b1.bill.id, data: {} })).status, 200);
    assert.equal((await C(sameer, { op: 'bill_approve', id: b1.bill.id, data: {} })).status, 200);
    // nothing more to recover once it was deducted
    assert.equal((await C(buyer1, null, `&suggest=${wo.id}&from=2026-10-01&to=2026-10-30`)).suggestion.material, 0);
    // final measurement: 2,100 sq ft certified → 100 sq ft more, retention released
    const f = await C(buyer1, { op: 'bill_save', data: { woId: wo.id, final: true, from: '2026-10-31', to: '2026-10-31', lines: [{ itemId: item, final: 2100 }] } });
    assert.equal(f.status, 200, f.error); assert.match(f.bill.no, /FINAL$/);
    assert.equal(f.bill.totals.gross, 30000); assert.equal(f.bill.totals.retention, 0); assert.equal(f.bill.totals.released, 30000); assert.equal(f.bill.totals.net, 30000 - 300 + 30000);
    assert.equal((await C(buyer1, { op: 'bill_save', data: { woId: wo.id, from: '2026-11-01', to: '2026-11-02', lines: [{ itemId: item, qty: 10 }] } })).status, 409);
    await C(buyer1, { op: 'bill_submit', id: f.bill.id, data: {} }); await C(sameer, { op: 'bill_approve', id: f.bill.id, data: {} });
    assert.equal((await C(acc, { op: 'bill_paid', id: f.bill.id, data: { amount: f.bill.totals.net, ref: 'UTR1', date: '2026-10-31' } })).status, 200);
    assert.equal((await C(buyer1)).wos[wo.id].status, 'closed');
  });

  await step('Payment schedule (Mandal): % of contract value by stage and slab, GST, advance in full at plinth, Mivan instalments, final by area statement, retention released', async () => {
    const C = (c, body, qs = '') => c('/api/me?contracts=1' + qs, body);
    const r2 = (n) => Math.round(n * 100) / 100;
    const stages = [['Excavation', 3, 1], ['Foundation completion', 6, 1], ['Plinth completion', 9, 1], ['Completion of 11th to 34th slab', 28.8, 24], ['Everything else', 53.2, 1]];
    const w = await C(buyer1, { op: 'wo_save', data: { mode: 'schedule', contractor: 'Mandal Infrastructure', area: 982765, sqftRate: 900, gstPct: 18, retentionPct: 5, tdsPct: 2, payDays: 15,
      advance: 44224425, advanceAtIndex: 2, recoveries: [{ name: 'Mivan formwork', total: 1000000, perBill: 250000 }], areaFactors: [{ name: 'Residential', factor: 100 }, { name: 'Basement', factor: 150 }],
      items: stages.map(([desc, pct, count]) => ({ desc, pct, count })) } });
    assert.equal(w.status, 200, w.error);
    const wo = w.wo, V = 982765 * 900, id = (i) => wo.items[i].id;
    assert.equal(wo.advanceAt, id(2)); assert.equal(wo.items[3].unit, 'slab'); assert.equal(wo.items[3].rate, r2(V * 28.8 / 100 / 24));
    assert.equal((await C(buyer1, { op: 'wo_save', data: { mode: 'schedule', contractor: 'X', area: 1, sqftRate: 1, items: [{ desc: 'a', pct: 50 }] } })).status, 400); // must add up to 100%
    await C(sameer, { op: 'wo_approve', id: wo.id });
    const bill = async (data) => { const r = await C(buyer1, { op: 'bill_save', data: { woId: wo.id, from: '2026-01-01', to: '2026-01-31', ...data } }); assert.equal(r.status, 200, r.error); await C(buyer1, { op: 'bill_submit', id: r.bill.id, data: {} }); assert.equal((await C(sameer, { op: 'bill_approve', id: r.bill.id, data: {} })).status, 200); return r.bill; };
    // RA 1: excavation
    const b1 = await bill({ lines: [{ itemId: id(0), qty: 1 }], recoveries: [{ id: wo.recoveries[0].id, amount: 250000 }] });
    const g1 = r2(V * 0.03);
    assert.equal(b1.totals.gross, g1); assert.equal(b1.totals.gst, r2(g1 * 0.18)); assert.equal(b1.totals.retention, r2(g1 * 0.05)); assert.equal(b1.totals.tds, r2(g1 * 0.02)); assert.equal(b1.totals.advance, 0);
    assert.equal(b1.totals.recovery, 250000); assert.equal(b1.totals.net, r2(g1 + g1 * 0.18 - g1 * 0.05 - g1 * 0.02 - 250000));
    // RA 2: foundation + plinth + 3 slabs: the advance comes back in full; Mivan suggestion is the next instalment
    const sg = (await C(buyer1, null, `&suggest=${wo.id}&from=2026-02-01&to=2026-02-28`)).suggestion;
    assert.equal(sg.recoveries[0].amount, 250000); assert.equal(sg.recoveries[0].left, 750000);
    const pv = await C(buyer1, { op: 'bill_preview', data: { woId: wo.id, lines: [{ itemId: id(1), qty: 1 }, { itemId: id(2), qty: 1 }, { itemId: id(3), qty: 3 }] } });
    assert.equal(pv.totals.advance, 44224425); assert.equal(pv.totals.gross, r2(r2(V * 0.06) + r2(V * 0.09) + 3 * wo.items[3].rate));
    const b2 = await bill({ lines: [{ itemId: id(1), qty: 1 }, { itemId: id(2), qty: 1 }, { itemId: id(3), qty: 3 }], recoveries: [{ id: wo.recoveries[0].id, amount: 900000 }] });
    assert.equal(b2.totals.advance, 44224425); assert.equal(b2.totals.recovery, 750000); // never more than is left
    // final: area statement 9,00,000 residential + 60,000 basement at 150% = 9,90,000 sq ft
    const before = r2(b1.totals.gross + b2.totals.gross);
    const f = await bill({ final: true, areaRows: [{ name: 'Residential', area: 900000, factor: 100 }, { name: 'Basement', area: 60000, factor: 150 }], extras: [{ name: 'Floor height extra', amount: 100000 }] });
    assert.equal(f.lines[0].qty, 990000); assert.equal(f.totals.gross, r2(990000 * 900 + 100000 - before)); assert.equal(f.totals.retention, r2(f.totals.gross * 0.05)); assert.equal(f.totals.released, 0);
    await C(acc, { op: 'bill_paid', id: f.id, data: { amount: f.totals.net, ref: 'UTR9', date: '2026-03-01' } });
    // retention back in two halves, never more than held
    const held = r2(b1.totals.retention + b2.totals.retention + f.totals.retention);
    const rs = (await C(buyer1, null, `&suggest=${wo.id}`)).suggestion.retention; assert.equal(rs.held, held); assert.equal(rs.left, held);
    const rel1 = await bill({ kind: 'release', releaseAmount: r2(held / 2), releaseNote: 'RCC complete' });
    assert.match(rel1.no, /RET-1$/); assert.equal(rel1.totals.net, r2(held / 2));
    const rel2 = await bill({ kind: 'release', releaseAmount: held });
    assert.equal(rel2.totals.released, r2(held - r2(held / 2)));
  });

  await step('The challan reader\'s answer is cleaned (numbers, dates, lengths); it is off without an API key', async () => {
    const R = require('../lib/challan-read');
    assert.equal(R.configured(), false);
    const p = R.parse('Here: {"challan":"DC 991","date":"2026-10-30","vendor":"Kamdhenu","vehicle":"MH04","items":[{"description":"TMT 12 mm","qty":"4,000","unit":"kg"}],"unclear":""}');
    assert.equal(p.challan, 'DC 991'); assert.equal(p.items[0].qty, 4000); assert.equal(p.date, '2026-10-30');
    assert.equal(R.parse('{"date":"30/10/2026","items":[]}').date, '');
  });

  await step('BOQ of 16 Nov: one combined structure, checked by grade and bar size; old floor lines count on the new ones; Management sets the rates', async () => {
    const g = await P(sameer);
    assert.equal(g.budget.version, '2026-11-16'); assert.ok(Math.abs(g.budget.totals.rmc - 63243.667) < 0.01);
    const f3 = g.budget.lines.find((l) => l.key === 'Structure|Floor 3'); assert.ok(f3 && f3.grades.M60 > 0 && f3.rmcRate > 0);
    const ok = await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M60', qty: 10 }], line: 'Structure|Floor 3', wing: 'A wing' } });
    assert.equal(ok.status, 200, ok.error); assert.equal(ok.doc.budgetAtRequest.specs[0].spec, 'M60'); assert.ok(Math.abs(ok.doc.budgetAtRequest.specs[0].budget - f3.grades.M60) < 0.001); assert.equal(ok.doc.budgetAtRequest.over, false);
    assert.equal((await kv.hget('po:orders', ok.doc.id)).budgetRates.M60, 7758);
    const bad = await P(siteeng, { op: 'request', data: { material: 'RMC', items: [{ spec: 'M35', qty: 5 }], line: 'Structure|Floor 3', wing: 'A wing' } });
    assert.equal(bad.doc.budgetAtRequest.specs[0].notInBoq, true); assert.equal(bad.doc.budgetAtRequest.over, true);
    await kv.hset('po:orders', 'oldline1', { id: 'oldline1', no: 'PR-9001', material: 'RMC', spec: 'M60', qty: 100, line: 'Sale|Floor 6 (podium parking)', building: 'Sale', floor: 'Floor 6 (podium parking)', status: 'received', receipt: { qty: 100 }, history: [] });
    const g2 = await P(sameer); assert.equal(g2.orders.oldline1.line, 'Structure|Floor 6'); assert.equal(g2.orders.oldline1.building, 'Structure');
    assert.equal((await P(siteeng, { op: 'boq_rates', data: { rmc: { M60: 8000 } } })).status, 403);
    const ch = await P(sameer, { op: 'boq_rates', data: { rmc: { M60: '8,000' }, steel: { 25: 61500 } } });
    assert.equal(ch.status, 200, ch.error); assert.equal(ch.changed.length, 2);
    const g3 = await P(sameer); assert.equal(g3.budget.rates.rmc.M60, 8000); assert.equal(g3.budget.rates.steel['25'], 61500); assert.equal(g3.budget.rates.history[0].changes[0].from, 7758);
    assert.equal((await P(siteeng)).budget.rates, undefined); // site never sees rates
  });

  console.log(`\nAll ${passed} site and purchase checks passed.`);
  server.close(); smtp.close(); ccm.close(); await wait(50); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
