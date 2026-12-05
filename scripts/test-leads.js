// Pre-sales & Sales (/leads): a lead comes in and goes to the pre-sales caller; she calls it, notes the call and what
// they want, hands it to sales with a site-visit date; the sales person sees only his leads, records the visit and closes
// it as booked; the roles that may not see leads cannot.
// DATABASE_URL=postgres://... node scripts/test-leads.js   (an empty database)
require('./login-code-helper');
const assert = require('assert/strict');
process.env.PORT = process.env.PORT || '3997';
delete process.env.ANTHROPIC_API_KEY;
require('./dev-server');
const db = require('../lib/db');
const auth = require('../lib/auth');
const BASE = `http://localhost:${process.env.PORT}`;
function client() {
  let cookie = '';
  return async (p, body) => {
    const r = await fetch(BASE + p, { redirect: 'manual', method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json', Origin: BASE } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    let j = {}; try { j = await r.json(); } catch {} return { status: r.status, ...j };
  };
}
let n = 0; const step = async (name, fn) => { await fn(); n++; console.log('  ✓', name); };

(async () => {
  await new Promise((r) => setTimeout(r, 500));
  const admin = client();
  await admin('/api/session', { action: 'setup', name: 'Admin', username: 'admin', password: 'admin-password-1' });
  await admin('/api/session', { action: 'login', username: 'admin', password: 'admin-password-1' });
  const sig = (await admin('/api/masters')).projects.find((p) => p.code === 'SIGNATURE');
  const mk = async (u, role) => { const r = await db.one('insert into users (username, name, role, password_hash, all_projects) values ($1, $1, $2, $3, true) returning id', [u, role, auth.hashPassword('pass-word-123')]); const c = client(); await c('/api/session', { action: 'login', username: u, password: 'pass-word-123' }); c.id = r.id; return c; };
  const asma = await mk('asma', 'presales'), amaan = await mk('amaan', 'sales'), crm = await mk('crm1', 'crm'), sameer = await mk('sameer', 'management');
  // new leads go to Asma (Marketing → follow-up settings)
  await db.q("insert into settings (key, value) values ('marketing', $1) on conflict (key) do update set value = settings.value || excluded.value", [{ follow: { people: { company: [asma.id] }, welcome: false, alertHours: 2 } }]);

  let leadId;
  await step('A lead from the IVR lands with the pre-sales caller; the CRM team does not open Pre-sales & Sales', async () => {
    const r = await require('../lib/mkt-leads').add({ phone: '98200 11111', source: 'ivr', welcome: false });
    leadId = r.id;
    assert.equal((await db.one('select assigned_to from mkt_leads where id = $1', [leadId])).assigned_to, asma.id);
    const g = await asma('/api/leads');
    assert.equal(g.status, 200, g.error); assert.ok(g.leads.some((l) => l.id === leadId && l.status === 'new' && !l.first_contact_at));
    assert.ok(g.summary && g.summary.leads >= 1, 'pre-sales sees the figures');
    assert.equal((await crm('/api/leads')).status, 403);
  });

  await step('She calls: no answer moves it to tomorrow; then she speaks to them and notes what they want', async () => {
    const x = await asma('/api/leads', { action: 'log', id: leadId, outcome: 'no_answer' });
    assert.equal(x.ok, true, x.error); assert.equal(x.status, 'new');
    const y = await asma('/api/leads', { action: 'log', id: leadId, outcome: 'spoke', name: 'Ravi Shah', projectId: sig.id, note: 'Wants a 2 BHK near the metro',
      qualify: { bhk: '2 BHK', budget: '1.8 Cr', purpose: 'Own use', timeline: 'Within 3 months', area: 'Andheri West' } });
    assert.equal(y.ok, true, y.error); assert.equal(y.status, 'contacted');
    const l = await db.one('select name, project_id, qualify, first_contact_at, next_date from mkt_leads where id = $1', [leadId]);
    assert.equal(l.name, 'Ravi Shah'); assert.equal(l.project_id, sig.id); assert.equal(l.qualify.bhk, '2 BHK'); assert.ok(l.first_contact_at); assert.ok(l.next_date);
    assert.equal((await asma('/api/leads', { action: 'log', id: leadId })).status, 400, 'how the call went is required');
    assert.equal((await asma('/api/leads', { action: 'log', id: leadId, outcome: 'visit_booked' })).status, 400, 'a visit needs its date');
    const one = await asma('/api/leads?id=' + leadId);
    assert.equal(one.events.filter((e) => e.kind === 'call').length, 2, 'every call is kept');
  });

  await step('She hands it to Amaan with the site-visit date; Amaan sees only his leads', async () => {
    const other = await require('../lib/mkt-leads').add({ phone: '98200 22222', source: 'website', welcome: false });
    assert.equal((await amaan('/api/leads')).leads.length, 0, 'nothing is his yet');
    const visit = new Date(Date.now() + 2 * 864e5 + 5.5 * 3600e3).toISOString().slice(0, 10);
    const h = await asma('/api/leads', { action: 'handover', id: leadId, to: amaan.id, visitDate: visit, note: 'Coming with his wife' });
    assert.equal(h.ok, true, h.error); assert.equal(h.to, 'amaan');
    const g = await amaan('/api/leads');
    assert.deepEqual(g.leads.map((l) => l.id), [leadId]); assert.equal(g.summary, null, 'sales does not see the team figures');
    assert.equal(g.leads[0].qualify.budget, '1.8 Cr', 'with what pre-sales learnt');
    assert.equal((await amaan('/api/leads?id=' + other.id)).status, 404, 'not someone else\'s lead');
    assert.equal((await amaan('/api/leads', { action: 'log', id: other.id, outcome: 'spoke' })).status, 404);
    assert.equal((await amaan('/api/leads', { action: 'assign', id: leadId, to: amaan.id })).status, 403);
  });

  await step('Amaan records the visit and the booking; management sees it in the figures', async () => {
    assert.equal((await amaan('/api/leads', { action: 'log', id: leadId, outcome: 'visit_done', note: 'Liked the 21st floor' })).status, 'visit');
    assert.equal((await amaan('/api/leads', { action: 'log', id: leadId, outcome: 'booked' })).status, 'booked');
    const l = await db.one('select status, visit_at, booked_at, next_date from mkt_leads where id = $1', [leadId]);
    assert.equal(l.status, 'booked'); assert.ok(l.visit_at); assert.ok(l.booked_at); assert.equal(l.next_date, null);
    const s = (await sameer('/api/leads')).summary;
    assert.equal(s.handed, 1); assert.equal(s.visits, 1); assert.equal(s.booked, 1);
    assert.equal((await amaan('/api/leads', { action: 'log', id: leadId, outcome: 'not_interested' })).status, 400, 'lost needs a reason');
  });

  await step('A lead typed in by the caller is hers; the same number twice stays one lead', async () => {
    const a = await asma('/api/leads', { action: 'add', phone: '9820033333', name: 'Walk-in', source: 'walk_in', welcome: false });
    assert.equal(a.ok, true, a.error); assert.equal(a.duplicate, false);
    const b = await asma('/api/leads', { action: 'add', phone: '+91 98200 33333', source: 'ivr', welcome: false });
    assert.equal(b.id, a.id); assert.equal(b.duplicate, true);
  });

  await step('Dream Aspire is ready for sales: 13 unsold flats, the 70% plan, the quoting price list matching the cost sheet', async () => {
    // the live ERP has Dream Aspire; a new test database does not: add it and run its set-up step again
    if (!(await db.one("select id from projects where code = 'ASPIRE'"))) {
      await db.q("insert into projects (code, name, company_id) select 'ASPIRE', 'Dream Aspire', company_id from projects where code = 'SIGNATURE'");
      for (const st of require('../lib/migrations').find((m) => m.id === '072_aspire_inventory').sql.split(/;\s*\n/).map((x) => x.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean)) await db.q(st);
    }
    const asp = await db.one("select id from projects where code = 'ASPIRE'");
    await db.q('update users set all_projects = true');
    assert.equal((await db.one("select count(*)::int as n from units where project_id = $1 and status = 'available'", [asp.id])).n, 13);
    assert.equal((await db.one('select sum(s.pct)::int as p from plan_stages s join payment_plans pp on pp.id = s.plan_id where pp.project_id = $1', [asp.id])).p, 100);
    const O = require('../lib/mkt-offers');
    const pr = await O.price((await db.one("select id from units where unit_no = 'A-605'")).id, { parking: 1 });
    assert.equal(pr.listAv, 14081500, '459 sq ft × ₹28,500 + ₹10 L parking'); assert.equal(pr.total, 16019994, 'the cost sheet says ₹1,60,19,984 (stamp duty rounds up to ₹100)');
    assert.equal(pr.floorRate, 27500);
  });

  let offerLead;
  await step('Sales offers within 1% at once; above 1% it needs the customer\'s ask and waits for the approver', async () => {
    const r = await require('../lib/mkt-leads').add({ phone: '98200 44444', name: 'Meera Rao', source: 'instagram', welcome: false });
    offerLead = r.id;
    await asma('/api/leads', { action: 'handover', id: offerLead, to: amaan.id });
    const unit = await db.one("select id from units where unit_no = 'A-605'");
    // no offer on the phone: only after the site visit (Rafi Sir, 24 Nov 2026)
    const early = await amaan('/api/leads', { action: 'offer.make', id: offerLead, unitId: unit.id, parking: 1, discount: 0 });
    assert.equal(early.status, 400); assert.match(early.error, /site visit/);
    assert.equal((await amaan('/api/leads', { action: 'offer.price', id: offerLead, unitId: unit.id })).status, 400);
    assert.equal((await amaan('/api/leads', { action: 'log', id: offerLead, outcome: 'visit_done', note: 'Saw the sample flat' })).ok, true);
    const small = await amaan('/api/leads', { action: 'offer.make', id: offerLead, unitId: unit.id, parking: 1, discount: 140000 });
    assert.equal(small.ok, true, small.error); assert.equal(small.status, 'given', 'just under 1%');
    assert.equal((await amaan('/api/leads', { action: 'offer.make', id: offerLead, unitId: unit.id, parking: 1, discount: 500000 })).status, 400, 'above 1% needs what the customer asks');
    const big = await amaan('/api/leads', { action: 'offer.make', id: offerLead, unitId: unit.id, parking: 1, discount: 500000, clientAsk: 'Wants 1.55 Cr all inclusive' });
    assert.equal(big.status, 'pending');
    assert.equal((await db.one('select status from mkt_offers where id = $1', [small.id])).status, 'void', 'the newer offer replaces the earlier one');
    const o = await db.one('select discount_pct, floor_rate, list_total, total from mkt_offers where id = $1', [big.id]);
    assert.ok(Number(o.discount_pct) > 3.5 && Number(o.discount_pct) < 3.6); assert.equal(Number(o.floor_rate), 27500);
    assert.ok((await admin('/api/leads')).approvals.some((x) => x.id === big.id), 'the approver sees it to approve');
    assert.equal((await amaan('/api/leads', { action: 'offer.decide', id: offerLead, offerId: big.id, approve: true })).status, 403, 'sales cannot approve his own');
    assert.equal((await sameer('/api/leads', { action: 'offer.decide', id: offerLead, offerId: big.id, approve: true })).status, 403, 'only the approver');
    assert.equal((await admin('/api/leads', { action: 'offer.decide', id: offerLead, offerId: big.id, approve: false })).status, 400, 'a rejection needs a reason');
    const ok = await admin('/api/leads', { action: 'offer.decide', id: offerLead, offerId: big.id, approve: true });
    assert.equal(ok.status, 'approved', ok.error);
    // and by WhatsApp reply, from the approver's own mobile
    await db.q("update users set phone = '9876500000' where username = 'admin'");
    const third = await amaan('/api/leads', { action: 'offer.make', id: offerLead, unitId: unit.id, parking: 1, discount: 450000, clientAsk: 'Final: 1.56 Cr' });
    const reply = await require('../lib/mkt-offers').handleReply('919876500000', `APPROVE OF-${third.id}`);
    assert.ok(reply && reply.handled); assert.equal((await db.one('select status from mkt_offers where id = $1', [third.id])).status, 'approved');
    assert.equal(await require('../lib/mkt-offers').handleReply('919999999999', `APPROVE OF-${third.id}`), null, 'not from a stranger\'s mobile');
  });

  await step('Sales holds the flat for 72 hours; nobody else can take it; the hold ends by itself', async () => {
    const unit = await db.one("select id from units where unit_no = 'A-605'");
    const h = await amaan('/api/leads', { action: 'hold', id: offerLead, unitId: unit.id });
    assert.equal(h.ok, true, h.error);
    const u1 = await db.one('select status, held_lead_id, held_until from units where id = $1', [unit.id]);
    assert.equal(u1.status, 'held'); assert.equal(u1.held_lead_id, offerLead);
    assert.ok(Math.abs(new Date(u1.held_until) - Date.now() - 72 * 3600e3) < 120e3, '72 hours');
    const other = await asma('/api/leads', { action: 'add', phone: '9820055555', welcome: false });
    await asma('/api/leads', { action: 'handover', id: other.id, to: amaan.id });
    await amaan('/api/leads', { action: 'log', id: other.id, outcome: 'visit_done' });
    assert.equal((await amaan('/api/leads', { action: 'hold', id: other.id, unitId: unit.id })).status, 409, 'held for someone else');
    assert.equal((await amaan('/api/leads', { action: 'offer.make', id: other.id, unitId: unit.id })).status, 409);
    const u2 = await db.one("select id from units where unit_no = 'A-606'");
    await amaan('/api/leads', { action: 'hold', id: other.id, unitId: u2.id });
    await db.q("update units set held_until = now() - interval '1 minute' where id = $1", [u2.id]);
    assert.equal((await require('../lib/mkt-offers').releaseHolds()).released, 1);
    assert.equal((await db.one('select status from units where id = $1', [u2.id])).status, 'available');
    assert.equal((await db.one('select status from units where id = $1', [unit.id])).status, 'held', 'the live hold stays');
  });

  await step('The cost sheet of a standing offer goes to the customer by email; a pending one does not', async () => {
    const o = await db.one("select id from mkt_offers where lead_id = $1 and status = 'approved'", [offerLead]);
    assert.equal((await amaan('/api/leads', { action: 'offer.email', id: offerLead, offerId: o.id })).status, 400, 'no email on the lead yet');
    const r = await amaan('/api/leads', { action: 'offer.email', id: offerLead, offerId: o.id, email: 'meera@example.com' });
    assert.equal(r.ok, true, r.error); assert.equal(r.to, 'meera@example.com');
    assert.equal((await db.one('select email from mkt_leads where id = $1', [offerLead])).email, 'meera@example.com', 'kept on the lead');
    assert.ok((await amaan('/api/leads?id=' + offerLead)).events.some((e) => e.kind === 'offer' && e.outcome === 'emailed'));
  });

  let sid;
  await step('Three tabs: each login opens on its own; managers see Pre-sales, Sales and Sourcing', async () => {
    assert.deepEqual((await asma('/api/leads')).me.tabs, ['presales']);
    assert.deepEqual((await amaan('/api/leads')).me.tabs, ['sales']);
    assert.deepEqual((await sameer('/api/leads')).me.tabs, ['presales', 'sales', 'sourcing']);
    sid = await mk('sid', 'sourcing');
    const g = await sid('/api/leads');
    assert.equal(g.status, 200, g.error); assert.deepEqual(g.me.tabs, ['sourcing']); assert.equal(g.leads.length, 0, 'no leads for the sourcing team');
    assert.equal((await sid('/api/leads', { action: 'add', phone: '9820099999' })).status, 403);
  });

  await step('Transfer to Sales with a reason; "whose turn" picks the sales person handed a lead longest ago', async () => {
    const zoya = await mk('zoya', 'sales');
    const L = require('../lib/mkt-leads');
    const a1 = (await L.add({ phone: '98200 70001', source: 'website', projectId: sig.id, welcome: false })).id;
    const r = await asma('/api/leads', { action: 'handover', id: a1, to: 'auto', reason: 'info' });
    assert.equal(r.ok, true, r.error); assert.equal(r.to, 'zoya', 'Zoya has never been given one; Amaan has');
    const l = await db.one('select handed_to, handover_reason from mkt_leads where id = $1', [a1]);
    assert.equal(l.handover_reason, 'info');
    const a2 = (await L.add({ phone: '98200 70002', source: 'website', welcome: false })).id;
    const r2 = await asma('/api/leads', { action: 'handover', id: a2, to: 'auto', reason: 'costsheet' });
    assert.equal(r2.to, 'amaan', 'next turn: Amaan');
    assert.equal((await db.one('select handover_reason from mkt_leads where id = $1', [a2])).handover_reason, 'visit', 'a cost sheet is not a phone reason any more');
    // the sales person sends one back with a reason; it returns to the caller who handed it
    assert.equal((await zoya('/api/leads', { action: 'sendback', id: a1 })).status, 400, 'needs why');
    assert.equal((await amaan('/api/leads', { action: 'sendback', id: a1, note: 'x' })).status, 404, 'not his');
    const sb = await zoya('/api/leads', { action: 'sendback', id: a1, note: 'Not reachable after 4 calls' });
    assert.equal(sb.ok, true, sb.error); assert.equal(sb.to, 'asma');
    const b = await db.one('select handed_to, assigned_to, sent_back_at from mkt_leads where id = $1', [a1]);
    assert.equal(b.handed_to, null); assert.equal(b.assigned_to, asma.id); assert.ok(b.sent_back_at);
    assert.ok(!(await zoya('/api/leads')).leads.some((x) => x.id === a1), 'gone from her list');
  });

  await step('A walk-in goes straight into the sales person\'s pipeline with the visit done; a customer of another stays theirs', async () => {
    const w = await amaan('/api/leads', { action: 'walkin', name: 'Kiran Desai', phone: '98200 80001', projectId: sig.id, note: 'Came with family', qualify: { bhk: '3 BHK', budget: '3 Cr' } });
    assert.equal(w.ok, true, w.error); assert.equal(w.with, 'amaan');
    const l = await db.one('select status, handed_to, handover_reason, visit_at, source, qualify from mkt_leads where id = $1', [w.id]);
    assert.equal(l.status, 'visit'); assert.equal(l.handed_to, amaan.id); assert.equal(l.handover_reason, 'walkin'); assert.ok(l.visit_at); assert.equal(l.source, 'walk_in'); assert.equal(l.qualify.bhk, '3 BHK');
    assert.ok((await amaan('/api/leads')).leads.some((x) => x.id === w.id));
    // an existing lead of Amaan's walks in and meets someone else: it stays Amaan's
    const zoya = await db.one("select id from users where username = 'zoya'");
    const again = await admin('/api/leads', { action: 'walkin', name: 'Kiran Desai', phone: '9820080001', to: zoya.id });
    assert.equal(again.kept, true); assert.equal(again.with, 'amaan');
    assert.equal((await crm('/api/leads', { action: 'walkin', phone: '9820080002' })).status, 403);
    // Rafi Sir, 2 Dec 2026: the GRE enters the site visit and passes the customer to sales (whoever's turn it is)
    const gw = await asma('/api/leads', { action: 'walkin', name: 'Rohit Jain', phone: '9820080003', projectId: sig.id });
    assert.equal(gw.ok, true, gw.error); assert.notEqual(gw.with, 'asma', 'the GRE does not keep it: it goes to sales');
    const gl = await db.one('select handed_to, visit_at, status from mkt_leads where id = $1', [gw.id]);
    assert.ok(gl.visit_at); assert.equal(gl.status, 'visit'); assert.ok(gl.handed_to && gl.handed_to !== asma.id);
    assert.equal((await asma('/api/leads')).me.walkin, true);
  });

  await step('Sourcing: first visit needs a photo and saves the office; later visits are verified within 150 m', async () => {
    const photo = 'data:image/jpeg;base64,' + Buffer.from('fake-jpeg-bytes').toString('base64');
    const base = { purpose: 'new_partner', personName: 'Rakesh Mehta', personPhone: '9820012345', personRole: 'Owner', lat: 19.1197, lng: 72.8468, accuracy: 20 };
    assert.equal((await sid('/api/sourcing', { action: 'visit', ...base, newName: 'Skyline Realty' })).status, 400, 'first visit needs the photo');
    assert.equal((await sid('/api/sourcing', { action: 'visit', ...base, newName: 'Skyline Realty', photo, lat: null })).status, 400, 'needs the location');
    const v1 = await sid('/api/sourcing', { action: 'visit', ...base, newName: 'Skyline Realty', photo, notes: 'Has 40 clients in Andheri', nextDate: '2099-01-05' });
    assert.equal(v1.ok, true, v1.error); assert.equal(v1.savedOffice, true); assert.equal(v1.first, true);
    const cp = await db.one('select id, office_lat from channel_partners where id = $1', [v1.cpId]); assert.ok(cp.office_lat);
    // 50 m north: verified; no photo needed now
    const v2 = await sid('/api/sourcing', { action: 'visit', ...base, cpId: cp.id, purpose: 'launch', lat: 19.1197 + 0.00045 });
    assert.equal(v2.ok, true, v2.error); assert.equal(v2.verified, true); assert.ok(v2.distance >= 45 && v2.distance <= 55, String(v2.distance));
    // 1 km away: kept, but unverified
    const v3 = await sid('/api/sourcing', { action: 'visit', ...base, cpId: cp.id, purpose: 'client', lat: 19.1287 });
    assert.equal(v3.verified, false); assert.ok(v3.distance > 900);
    const g = await sid('/api/sourcing');
    assert.equal(g.visits.length, 3); assert.equal(g.team, undefined, 'the team view is for the manager');
    assert.ok(g.partners.find((p) => p.id === cp.id).next_date);
    const ph = await fetch(`${BASE}/api/sourcing?photo=${(await db.one('select id from cp_visits where first_visit and cp_id = $1', [cp.id])).id}`, { headers: { Cookie: (await (async () => { const r = await fetch(BASE + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE }, body: JSON.stringify({ action: 'login', username: 'sid', password: 'pass-word-123' }) }); return r.headers.get('set-cookie').split(';')[0]; })()) } });
    assert.equal(ph.status, 200); assert.equal(ph.headers.get('content-type'), 'image/jpeg');
    // the manager: each person's day, the unverified visit, what each partner brings in; resets the office
    const m = await sameer('/api/sourcing');
    assert.equal(m.status, 200, m.error); assert.ok(m.team.some((x) => x.name === 'sid' && x.visits === 3 && x.verified === 2));
    assert.equal(m.unverified.length, 1); assert.ok(m.byPartner.some((x) => x.id === cp.id && x.visits === 3));
    assert.equal((await sid('/api/sourcing', { action: 'office.reset', cpId: cp.id })).status, 403);
    assert.equal((await sameer('/api/sourcing', { action: 'office.reset', cpId: cp.id })).ok, true);
    assert.equal((await db.one('select office_lat from channel_partners where id = $1', [cp.id])).office_lat, null);
    assert.equal((await amaan('/api/sourcing')).status, 403, 'sales does not open Sourcing');
  });

  await step('Book this flat: the held flat is booked for this customer, goes to the CRM, and the lead closes as booked', async () => {
    const unit = await db.one("select id from units where unit_no = 'A-605'");
    const o = await db.one("select av from mkt_offers where lead_id = $1 and status = 'approved'", [offerLead]);
    const b = await amaan('/api/bookings', { action: 'create', leadId: offerLead, unitId: unit.id, agreementValue: Number(o.av), parking: 1, bookingDate: new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10),
      applicants: [{ name: 'Meera Rao', phone: '9820044444', pan: 'ABCDE1234F' }], source: 'Instagram', rmName: 'amaan' });
    assert.equal(b.ok, true, b.error);
    const l = await db.one('select status, booking_id, hold_unit_id from mkt_leads where id = $1', [offerLead]);
    assert.equal(l.status, 'booked'); assert.equal(l.booking_id, b.id); assert.equal(l.hold_unit_id, null);
    assert.equal((await db.one('select status, held_lead_id from units where id = $1', [unit.id])).status, 'blocked', 'waiting for CRM approval, like every booking');
    assert.equal((await db.one("select count(*)::int as n from mkt_offers where lead_id = $1 and status = 'booked'", [offerLead])).n, 1);
    const s = (await admin('/api/leads')).summary;
    assert.ok(s.offers >= 1 && s.booked >= 2); assert.ok(s.bySales.find((x) => x.name === 'amaan'));
  });

  await step('ERP set-up for staff (2 Dec 2026): the sales team sees no Sales & CRM, targets, verify or Set-up; GRE adds callers; sourcing makes sheets and adds partners', async () => {
    const saniya = await mk('saniya', 'sales'), anas = await mk('anasshaikh', 'sourcing');
    for (const [who, c] of [['asma', asma], ['saniya', saniya], ['anas', anas], ['amaan', amaan]]) {
      assert.equal((await c('/api/bookings?project=' + sig.id)).status, 403, who + ': no bookings list');
      assert.equal((await c('/api/units?project=' + sig.id)).status, 403, who + ': no inventory page');
      assert.equal((await c('/api/verify')).status, 403, who + ': no data to verify');
      assert.equal((await c('/api/targets?project=' + sig.id)).status, 403, who + ': no sales targets');
      const s = await c('/api/session');
      assert.ok(!(s.user.sections || []).some((x) => ['site', 'purchase', 'drawings'].includes(x)), who + ': no Site & purchase');
    }
    assert.notEqual((await crm('/api/units?project=' + sig.id)).status, 403, 'the CRM team still opens inventory');
    // the closing manager sees every lead whose site visit is done, and can call it
    const visited = await db.one("select id from mkt_leads where visit_at is not null and handed_to <> $1 and status in ('visit', 'contacted') limit 1", [saniya.id]);
    assert.ok((await saniya('/api/leads')).leads.some((l) => l.id === visited.id), 'closing manager sees visited leads');
    const call = await saniya('/api/leads', { action: 'log', id: visited.id, outcome: 'spoke', note: 'Called after the visit' });
    assert.equal(call.ok, true, call.error);
    // the GRE adds a new telecaller; sourcing cannot
    const tc = await asma('/api/tm', { action: 'caller-save', name: 'Nida Khan', mobile: '9820099001', dailyRate: 800 });
    assert.ok(tc.id, tc.error); assert.ok((await asma('/api/tm?callers=1')).rows.some((r) => r.name === 'Nida Khan'));
    assert.equal((await anas('/api/tm', { action: 'caller-save', name: 'X', mobile: '9820099002' })).status, 403);
    assert.equal((await asma('/api/tm?overview=1')).status, 403, 'the GRE does not open the rest of telemarketing');
    // sourcing opens call sheets (and may make them), but not a project's full report
    assert.equal((await anas('/api/tm?sheets=1')).status, 200);
    const tp = await db.one("insert into tm_projects (name, status) values ('Test launch', 'open') returning id").catch(() => null);
    if (tp) assert.equal((await anas('/api/tm?results=' + tp.id)).status, 403, 'no project report for sourcing');
    // sourcing adds a channel partner without a visit
    const cp = await anas('/api/sourcing', { action: 'partner.add', name: 'Harbour View Realty', contactPerson: 'Imran Shaikh', phone: '98200 55667', officeArea: 'Jogeshwari' });
    assert.equal(cp.ok, true, cp.error);
    assert.equal((await anas('/api/sourcing', { action: 'partner.add', name: 'harbour view realty', contactPerson: 'X', phone: '9820055668' })).status, 409, 'same firm twice');
    assert.equal((await anas('/api/sourcing', { action: 'partner.add', name: 'Other Firm', contactPerson: 'X', phone: '9820055667' })).status, 409, 'same mobile twice');
    assert.ok((await anas('/api/sourcing')).partners.some((p) => p.id === cp.id));
  });

  await step('ERP set-up for staff (5 Dec 2026): site visit source, CP and managers; edit a lead; edit a partner; OBM/IBM; Aspire call sheets; no Lookup for sourcing', async () => {
    const anas = await mk('anas5', 'sourcing'), fahad = await mk('fahad5', 'sourcing');
    const cpRow = await db.one("select id, name, contact_person, phone from channel_partners where name = 'Harbour View Realty'");
    // the GRE's site visit: the source is needed; a channel partner's visit needs firm, person and mobile
    assert.equal((await asma('/api/leads', { action: 'walkin', name: 'Sara Ali', phone: '9820081001', projectId: sig.id, source: 'nonsense' })).status, 400, 'source must be from the list');
    assert.equal((await asma('/api/leads', { action: 'walkin', name: 'Sara Ali', phone: '9820081001', projectId: sig.id, source: 'channel_partner', cpFirm: 'Harbour View Realty' })).status, 400, 'CP name and mobile needed');
    const w = await asma('/api/leads', { action: 'walkin', name: 'Sara Ali', phone: '9820081001', projectId: sig.id, source: 'channel_partner', cpFirm: 'harbour view realty', cpName: 'Imran Shaikh', cpPhone: '9820055667', sourcingBy: anas.id, to: amaan.id });
    assert.equal(w.ok, true, w.error);
    let l = await db.one('select * from mkt_leads where id = $1', [w.id]);
    assert.equal(l.visit_source, 'channel_partner'); assert.equal(l.owner_cp_id, cpRow.id, 'matched to the partner list'); assert.equal(l.visit_via, 'partner');
    assert.equal(l.sourcing_by, anas.id); assert.equal(l.closing_by, amaan.id); assert.equal(l.visit_cp_name, 'Imran Shaikh');
    const one = await asma('/api/leads?id=' + w.id);
    assert.equal(one.lead.sourcing_name, 'anas5'); assert.equal(one.lead.closing_name, (await db.one('select name from users where id = $1', [amaan.id])).name);
    const g = await asma('/api/leads');
    assert.ok(g.sourcers.some((x) => x.id === anas.id) && g.partners.some((x) => x.id === cpRow.id), 'the form lists sourcing managers and partners');
    // a clashed partner is noted, not made the owner
    const c2 = await asma('/api/leads', { action: 'walkin', name: 'Zubair K', phone: '9820081002', projectId: sig.id, source: 'clashed_cp', cpFirm: 'Harbour View Realty', cpName: 'Imran', cpPhone: '9820055667' });
    assert.equal(c2.ok, true, c2.error);
    l = await db.one('select * from mkt_leads where id = $1', [c2.id]); assert.equal(l.visit_source, 'clashed_cp'); assert.equal(l.owner_cp_id, null);
    // correct a name or number typed wrong; a number of another lead is refused
    const e1 = await asma('/api/leads', { action: 'edit', id: w.id, name: 'Sara Ali Khan', phone: '98200 81009' });
    assert.equal(e1.changed, true, e1.error);
    l = await db.one('select name, phone from mkt_leads where id = $1', [w.id]); assert.equal(l.name, 'Sara Ali Khan'); assert.equal(l.phone, '9820081009');
    assert.equal((await asma('/api/leads', { action: 'edit', id: w.id, phone: '9820081002' })).status, 409, 'number already another lead');
    assert.ok(await db.one("select 1 from audit_log where action = 'lead-edit' and entity_id = $1", [String(w.id)]));
    // sourcing edits a partner; the list shows who added it
    const ed = await fahad('/api/sourcing', { action: 'partner.edit', cpId: cpRow.id, name: 'Harbour View Realty LLP', contactPerson: 'Imran Shaikh', phone: '9820055667', officeArea: 'Andheri West', reason: 'firm renamed' });
    assert.equal(ed.ok, true, ed.error); assert.deepEqual(ed.changed.sort(), ['name', 'office_area']);
    const src = await anas('/api/sourcing');
    const pr = src.partners.find((x) => x.id === cpRow.id); assert.equal(pr.name, 'Harbour View Realty LLP'); assert.ok(pr.added_by);
    assert.ok(src.managers.some((x) => x.id === fahad.id));
    const other = await db.one("insert into channel_partners (name, name_key, phone) values ('Sea Breeze Homes', 'seabreezehomes', '9820055600') returning id");
    assert.equal((await fahad('/api/sourcing', { action: 'partner.edit', cpId: other.id, name: 'Harbour View Realty LLP', contactPerson: 'X', phone: '9820055601' })).status, 409, 'cannot take another firm\'s name');
    // IBM: the partner at our site office, no location needed, office not saved; met by another sourcing manager
    const ibm = await anas('/api/sourcing', { action: 'visit', meeting: 'ibm', smId: fahad.id, cpId: other.id, personName: 'Joseph', purpose: 'launch' });
    assert.equal(ibm.ok, true, ibm.error); assert.equal(ibm.meeting, 'ibm');
    assert.equal((await db.one('select office_lat from channel_partners where id = $1', [other.id])).office_lat, null, 'office not saved from our site');
    const vv = await db.one('select meeting, sm_id, user_id from cp_visits where id = $1', [ibm.id]); assert.equal(vv.meeting, 'ibm'); assert.equal(vv.sm_id, fahad.id); assert.equal(vv.user_id, anas.id);
    assert.ok((await fahad('/api/sourcing')).visits.some((x) => x.id === ibm.id && x.sm_name === 'fahad5'), 'the sourcing manager sees the visit as theirs');
    assert.equal((await anas('/api/sourcing', { action: 'visit', meeting: 'obm', cpId: other.id, personName: 'Joseph', purpose: 'launch' })).status, 400, 'OBM needs the location');
    // call sheets: Dream Aspire is there; sourcing sees the project list and uploads numbers, but no Lookup, Overview or Partners
    const asp = await db.one("select id from projects where code = 'ASPIRE'");
    // the migration adds it on the live database (where Dream Aspire exists before it runs); here the project comes later
    if (asp) await db.q("insert into tm_projects (name, project_id, status) select 'Dream Aspire, Lokhandwala', $1, 'calling' where not exists (select 1 from tm_projects where project_id = $1)", [asp.id]);
    if (asp) assert.ok((await anas('/api/tm?projects=1')).rows.some((r) => r.project_id === asp.id), 'Dream Aspire for call sheets');
    assert.equal((await anas('/api/tm?lookup=9820081001')).status, 403, 'no Lookup for sourcing');
    assert.equal((await anas('/api/tm?overview=1')).status, 403);
    assert.equal((await anas('/api/tm?partners=1')).status, 403);
    const tpid = (await anas('/api/tm?projects=1')).rows.find((r) => !r.history).id;
    const up = await anas('/api/tm', { action: 'import', projectId: tpid, rows: [{ mobile: '9820077001', name: 'A' }, { mobile: '9820077002', name: 'B' }] });
    assert.equal(up.added, 2, up.error);
    assert.equal((await anas('/api/tm', { action: 'import-clear', projectId: tpid })).status, 403, 'only management clears numbers');
  });

  console.log(`\n${n} pre-sales & sales checks passed.`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
