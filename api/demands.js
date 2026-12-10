// Construction stages and demand runs.
// GET ?project=ID → stages done per building and the runs; GET ?run=ID → who the run will charge and how much.
// POST {action}: stage.complete, run.create, run.approve, run.cancel, settings.
const db = require('../lib/db');
const auth = require('../lib/auth');
const audit = require('../lib/audit');
const { has } = require('../lib/roles');
const { needProject, notOwn } = require('../lib/access');
const { raise, daysToPay, addDays, today } = require('../lib/demands');
const { route, fail, str, intOr } = require('../lib/http');

const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function overview(projectId) {
  const buildings = await db.q("select id, code, name, kind from buildings where project_id = $1 and kind <> 'rehab' order by code", [projectId]);
  const plan = await db.one('select id from payment_plans where project_id = $1 and active order by id limit 1', [projectId]);
  const stages = plan ? await db.q('select seq, name, pct from plan_stages where plan_id = $1 and construction_linked order by seq', [plan.id]) : [];
  const done = await db.q(`select c.id, c.building_id, c.stage_name, c.completed_on, c.certified_by, u.name as recorded_by,
      exists (select 1 from demands d join bookings bk on bk.id = d.booking_id join units un on un.id = bk.unit_id where un.building_id = c.building_id and d.stage_name = c.stage_name) as raised
    from stage_completions c join buildings b on b.id = c.building_id left join users u on u.id = c.recorded_by where b.project_id = $1`, [projectId]);
  const runs = await db.q(
    `select r.id, r.building_id, b.code as building, r.stage_name, r.demand_date, r.due_date, r.status, r.created_by, c.name as created_by_name, a.name as approved_by_name, r.approved_at,
            (select count(*)::int from demands d where d.run_id = r.id) as letters, (select coalesce(sum(d.amount), 0) from demands d where d.run_id = r.id) as total
       from demand_runs r left join buildings b on b.id = r.building_id left join users c on c.id = r.created_by left join users a on a.id = r.approved_by
      where r.project_id = $1 order by r.created_at desc`, [projectId]);
  const days = await daysToPay(db);
  return { buildings, stages, done, runs, daysToPay: days };
}

// Active bookings in the run's building that do not yet have this stage demanded.
async function eligible(run) {
  return db.q(
    `select b.id as booking_id, u.unit_no, b.agreement_value, s.pct,
            round(b.agreement_value * s.pct / 100, 2) as amount, round(round(b.agreement_value * s.pct / 100, 2) * b.gst_rate / 100, 2) as gst,
            (select string_agg(y.name, ' & ' order by ap.seq) from booking_applicants ap join buyers y on y.id = ap.buyer_id where ap.booking_id = b.id) as buyers
       from bookings b join units u on u.id = b.unit_id join plan_stages s on s.plan_id = b.plan_id and s.name = $2
      where u.building_id = $1 and b.status = 'active'
        and not exists (select 1 from demands d where d.booking_id = b.id and d.stage_name = $2)
      order by u.unit_no`, [run.building_id, run.stage_name]);
}

module.exports = route({
  GET: async (req, res) => {
    const u = await auth.guard(req, res); if (!u) return;
    if (!['demand.raise', 'demand.approve', 'stage.record', 'ledger.view'].some((p) => has(u, p))) return res.status(403).json({ error: 'Your role does not allow this.' });
    // Site staff record stages only: no percentages, demand runs, amounts or payment schedule
    const money = ['demand.raise', 'demand.approve', 'ledger.view'].some((p) => has(u, p));
    if ((req.query.run || req.query.pre || req.query.prePdf || req.query.prePreview) && !money) throw fail(403, 'Your role does not allow this.');
    const PRE = require('../lib/predemand');
    if (req.query.prePdf || req.query.prePreview) {
      const p = req.query.prePreview
        ? await PRE.pdfFor({ preview: { noticeId: intOr(req.query.prePreview), bookingId: intOr(req.query.booking) } })
        : await PRE.pdfFor({ itemIds: String(req.query.prePdf).split(',').map((x) => intOr(x)).filter(Boolean).slice(0, 300) });
      needProject(u, p.projectId);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${p.name.replace(/[^A-Za-z0-9._-]+/g, '_')}"`);
      return res.end(p.buf);
    }
    if (req.query.pre) {
      const d = await PRE.detail(intOr(req.query.pre));
      needProject(u, d.notice.project_id);
      const L = require('../lib/letters'), set = await L.settings();
      return res.json({ ...d, mail: { live: L.live(), testEmail: set.testEmail || null, cannot: L.cannotEmail(set) } });
    }
    if (req.query.run) {
      const run = await db.one('select r.*, b.code as building from demand_runs r left join buildings b on b.id = r.building_id where r.id = $1', [intOr(req.query.run)]);
      if (!run) throw fail(404, 'Run not found.');
      needProject(u, run.project_id);
      const rows = run.status === 'draft' ? await eligible(run)
        : await db.q(`select d.booking_id, u.unit_no, d.pct, d.amount, d.gst, (select string_agg(y.name, ' & ' order by ap.seq) from booking_applicants ap join buyers y on y.id = ap.buyer_id where ap.booking_id = d.booking_id) as buyers
                        from demands d join bookings b on b.id = d.booking_id join units u on u.id = b.unit_id where d.run_id = $1 order by u.unit_no`, [run.id]);
      const att = await db.one('select count(*)::int as pages from demand_run_pages where run_id = $1', [run.id]);
      const L = require('../lib/letters'), wa = require('../lib/whatsapp'), set = await L.settings();
      const letters = run.status === 'approved' ? await db.one(`select count(*)::int as n, count(*) filter (where sent_via = 'email')::int as emailed, count(*) filter (where wa_sent_at is not null)::int as whatsapp,
          count(*) filter (where wa_error is not null and wa_sent_at is null)::int as wa_failed, max(wa_error) filter (where wa_sent_at is null) as wa_error from demand_letters where run_id = $1`, [run.id]) : null;
      return res.json({ run, rows, attach: att.pages ? { name: run.attach_name || "Architect's certificate", pages: att.pages } : null, letters,
        whatsapp: { connected: wa.configured(), provider: wa.provider(), template: !!(set.waPdfTemplate || set.waEmailTemplate), live: L.live(), testMobile: set.testMobile || null },
        mail: { cannot: L.cannotEmail(set), live: L.live(), testEmail: set.testEmail || null } });
    }
    // a booking's payment plan: its stages, and which are demanded
    if (req.query.planOf) {
      const bk = await db.one('select b.id, b.plan_id, u.project_id, p.name as plan from bookings b join units un on un.id = b.unit_id join buildings u on u.id = un.building_id join payment_plans p on p.id = b.plan_id where b.id = $1', [intOr(req.query.planOf)]);
      if (!bk) throw fail(404, 'Booking not found.');
      needProject(u, bk.project_id);
      const stages = await db.q(`select s.seq, s.name, s.pct, s.construction_linked, (select d.demand_date from demands d where d.booking_id = $2 and d.stage_name = s.name) as demanded
        from plan_stages s where s.plan_id = $1 order by s.seq`, [bk.plan_id, bk.id]);
      const users = await db.q('select b.id, un.unit_no from bookings b join units un on un.id = b.unit_id where b.plan_id = $1 order by un.unit_no', [bk.plan_id]);
      return res.json({ plan: bk.plan, planId: bk.plan_id, stages, bookings: users });
    }
    // who a stage would charge in a building, before anything is recorded (to check a sheet against the ERP)
    if (req.query.preview) {
      const bld = await db.one('select id, project_id from buildings where id = $1', [intOr(req.query.building)]);
      if (!bld) throw fail(404, 'Building not found.');
      needProject(u, bld.project_id);
      return res.json({ rows: await eligible({ building_id: bld.id, stage_name: str(req.query.stage, 120) }) });
    }
    if (req.query.runAttach) {
      const run = await db.one('select project_id, attach_name from demand_runs where id = $1', [intOr(req.query.runAttach)]);
      if (!run) throw fail(404, 'Run not found.');
      needProject(u, run.project_id);
      const pages = await require('../lib/letters').runPages(intOr(req.query.runAttach));
      if (!pages.length) throw fail(404, 'No certificate on this run.');
      res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', 'inline; filename="Architect_Certificate.pdf"');
      return res.end(require('../lib/demand-letter').buildAnnex(pages, run.attach_name || 'Architect certificate'));
    }
    const pid = needProject(u, intOr(req.query.project));
    const o = await overview(pid);
    if (!money || req.query.site) return res.json({ buildings: o.buildings, stages: o.stages.map((x) => ({ seq: x.seq, name: x.name })), done: o.done.map(({ raised, ...x }) => x), site: true });
    if (has(u, 'ledger.view')) o.schedule = await require('../lib/dashboard').schedule(pid);
    o.pre = await PRE.overview(pid);
    return res.json(o);
  },
  POST: async (req, res, b) => {
    const u = await auth.guard(req, res); if (!u) return;
    const need = (p) => { if (!has(u, p)) throw fail(403, 'Your role does not allow this.'); };

    if (b.action === 'stage.complete') {
      need('stage.record');
      const bld = await db.one('select id, project_id, code from buildings where id = $1', [intOr(b.buildingId)]);
      if (!bld) throw fail(404, 'Building not found.');
      needProject(u, bld.project_id);
      const stage = await db.one('select s.name from plan_stages s join payment_plans p on p.id = s.plan_id where p.project_id = $1 and p.active and s.construction_linked and s.name = $2 limit 1', [bld.project_id, str(b.stageName, 120)]);
      if (!stage) throw fail(400, 'Choose a construction stage from the payment plan.');
      const on = DATE.test(b.completedOn || '') ? b.completedOn : null;
      if (!on || on > today()) throw fail(400, 'Enter the date the stage was completed (not in the future).');
      await db.tx(async (t) => {
        const row = await t.one('insert into stage_completions (building_id, stage_name, completed_on, certified_by, recorded_by) values ($1, $2, $3, $4, $5) returning id', [bld.id, stage.name, on, str(b.certifiedBy, 120) || null, u.id]);
        await audit.record(t.q, { user: u, action: 'stage-complete', entity: 'stage', entityId: row.id, projectId: bld.project_id, after: { building: bld.code, stage: stage.name, completedOn: on, certifiedBy: str(b.certifiedBy, 120) || null } });
      });
      return res.json({ ok: true, ...(await overview(bld.project_id)) });
    }

    // A stage recorded by mistake: removed only while no demand has been raised on it for that building. Any draft run
    // for it is cancelled. The audit log keeps what was removed and by whom.
    if (b.action === 'stage.undo') {
      if (!has(u, 'stage.record') && !has(u, 'demand.approve')) throw fail(403, 'Your role does not allow this.');
      const sc = await db.one('select c.*, bl.project_id, bl.code from stage_completions c join buildings bl on bl.id = c.building_id where c.id = $1', [intOr(b.id)]);
      if (!sc) throw fail(404, 'That stage record is not there.');
      needProject(u, sc.project_id);
      const raised = await db.one(`select count(*)::int as n from demands d join bookings bk on bk.id = d.booking_id join units un on un.id = bk.unit_id
        where un.building_id = $1 and d.stage_name = $2`, [sc.building_id, sc.stage_name]);
      const approved = await db.one("select count(*)::int as n from demand_runs where building_id = $1 and stage_name = $2 and status = 'approved'", [sc.building_id, sc.stage_name]);
      if (raised.n || approved.n) throw fail(409, `Demands have already been raised on this stage for ${sc.code} Wing (${raised.n}), so it cannot be removed.`);
      const reason = str(b.reason, 300); if (!reason) throw fail(400, 'Give the reason (e.g. recorded by mistake, a test).');
      await db.tx(async (t) => {
        const runs = await t.q("update demand_runs set status = 'cancelled' where building_id = $1 and stage_name = $2 and status = 'draft' returning id", [sc.building_id, sc.stage_name]);
        await t.q('delete from stage_completions where id = $1', [sc.id]);
        await audit.record(t.q, { user: u, action: 'stage-undo', entity: 'stage', entityId: sc.id, projectId: sc.project_id, before: { building: sc.code, stage: sc.stage_name, completedOn: sc.completed_on, certifiedBy: sc.certified_by }, after: { draftRunsCancelled: runs.map((r) => r.id) }, note: reason });
      });
      return res.json({ ok: true, ...(await overview(sc.project_id)) });
    }

    if (b.action === 'run.create') {
      need('demand.raise');
      const bld = await db.one('select id, project_id, code from buildings where id = $1', [intOr(b.buildingId)]);
      if (!bld) throw fail(404, 'Building not found.');
      needProject(u, bld.project_id);
      const stageName = str(b.stageName, 120);
      const done = await db.one('select completed_on from stage_completions where building_id = $1 and stage_name = $2', [bld.id, stageName]);
      if (!done) throw fail(400, 'Site has not recorded this stage as complete for this building yet.');
      const demandDate = DATE.test(b.demandDate || '') ? b.demandDate : today();
      const due = addDays(demandDate, await daysToPay(db));
      const id = await db.tx(async (t) => {
        const open = await t.one("select id from demand_runs where building_id = $1 and stage_name = $2 and status = 'draft'", [bld.id, stageName]);
        if (open) throw fail(409, 'A draft run for this stage is already waiting for approval.');
        const row = await t.one('insert into demand_runs (project_id, building_id, stage_name, demand_date, due_date, created_by) values ($1, $2, $3, $4, $5, $6) returning id', [bld.project_id, bld.id, stageName, demandDate, due, u.id]);
        await audit.record(t.q, { user: u, action: 'create', entity: 'demand-run', entityId: row.id, projectId: bld.project_id, after: { building: bld.code, stage: stageName, demandDate, dueDate: due } });
        return row.id;
      });
      return res.json({ ok: true, id, ...(await overview(bld.project_id)) });
    }

    // The architect's certificate for the run's stage (19 Nov 2026): the browser turns the PDF or photo into page images
    // and sends them one by one (i = 0 replaces any earlier certificate). It goes with every letter of the run.
    if (b.action === 'run.page' || b.action === 'run.unattach' || b.action === 'run.whatsapp') {
      const run = await db.one('select * from demand_runs where id = $1', [intOr(b.id)]);
      if (!run) throw fail(404, 'Run not found.');
      needProject(u, run.project_id);
      if (!has(u, 'demand.raise') && !has(u, 'demand.approve')) throw fail(403, 'Your role does not allow this.');
      if (run.status === 'cancelled') throw fail(409, 'This run was cancelled.');
      if (b.action === 'run.whatsapp') {
        if (run.status !== 'approved') throw fail(409, 'Approve the run first; the letters are made then.');
        const ids = (await db.q('select id from demand_letters where run_id = $1 and wa_sent_at is null order by id limit 40', [run.id])).map((x) => x.id);
        if (!ids.length) return res.json({ ok: true, sent: 0, left: 0 });
        await db.q('update demand_letters set wa_error = null where id = any($1::int[])', [ids]); // tried again
        const r = await require('../lib/letters').whatsappLetters(ids, { userId: u.id });
        if (r.skipped) throw fail(409, `WhatsApp: ${r.skipped}.`);
        const left = await db.one('select count(*)::int as n from demand_letters where run_id = $1 and wa_sent_at is null and wa_error is null', [run.id]);
        return res.json({ ok: true, ...r, left: left.n });
      }
      if (b.action === 'run.unattach') {
        await db.q('delete from demand_run_pages where run_id = $1', [run.id]); await db.q('update demand_runs set attach_name = null where id = $1', [run.id]);
        await audit.record(db.q, { user: u, action: 'remove-certificate', entity: 'demand-run', entityId: run.id, projectId: run.project_id });
        return res.json({ ok: true });
      }
      const i = intOr(b.i), total = intOr(b.total);
      if (!(i >= 0) || !(total >= 1) || total > 12 || i >= total) throw fail(400, 'Up to 12 pages.');
      const buf = Buffer.from(String(b.data || ''), 'base64');
      if (buf.length < 1000 || buf[0] !== 0xff || buf[1] !== 0xd8) throw fail(400, 'The page did not come through as a picture. Please try again.');
      if (buf.length > 2.5e6) throw fail(400, 'A page is too large.');
      if (i === 0) { await db.q('delete from demand_run_pages where run_id = $1', [run.id]); await db.q('update demand_runs set attach_name = $2 where id = $1', [run.id, str(b.name, 160) || "Architect's certificate"]); }
      await db.q('insert into demand_run_pages (run_id, i, data) values ($1, $2, $3) on conflict (run_id, i) do update set data = excluded.data', [run.id, i, buf]);
      if (i === total - 1) await audit.record(db.q, { user: u, action: 'add-certificate', entity: 'demand-run', entityId: run.id, projectId: run.project_id, after: { name: str(b.name, 160), pages: total } });
      return res.json({ ok: true, i });
    }
    if (b.action === 'run.approve' || b.action === 'run.cancel') {
      const run = await db.one('select * from demand_runs where id = $1', [intOr(b.id)]);
      if (!run) throw fail(404, 'Run not found.');
      needProject(u, run.project_id);
      if (run.status !== 'draft') throw fail(409, 'This run is no longer a draft.');
      if (b.action === 'run.cancel') {
        if (!has(u, 'demand.raise') && !has(u, 'demand.approve')) throw fail(403, 'Your role does not allow this.');
        await db.tx(async (t) => {
          await t.q("update demand_runs set status = 'cancelled' where id = $1", [run.id]);
          await audit.record(t.q, { user: u, action: 'cancel', entity: 'demand-run', entityId: run.id, projectId: run.project_id });
        });
        return res.json({ ok: true, ...(await overview(run.project_id)) });
      }
      need('demand.approve');
      notOwn(u, run.created_by);
      let count = 0; const charged = [];
      await db.tx(async (t) => {
        const locked = await t.one("select status from demand_runs where id = $1 for update", [run.id]);
        if (locked.status !== 'draft') throw fail(409, 'This run is no longer a draft.');
        const rows = await t.q(
          `select b.id from bookings b join units u on u.id = b.unit_id where u.building_id = $1 and b.status = 'active'
             and not exists (select 1 from demands d where d.booking_id = b.id and d.stage_name = $2)`, [run.building_id, run.stage_name]);
        // approved after its due date would leave the buyer no time to pay: the demand is dated today instead
        const iso = (d) => String(d instanceof Date ? d.toISOString() : d).slice(0, 10);
        // (not when the letters already went out by hand on the run's date: the buyers have had them since)
        if (iso(run.due_date) <= today() && !b.lettersSent) {
          run.demand_date = today(); run.due_date = addDays(today(), require('../lib/demands').daysFor(run.stage_name, await daysToPay(t)));
          await t.q('update demand_runs set demand_date = $2, due_date = $3 where id = $1', [run.id, run.demand_date, run.due_date]);
        }
        // flats CRM is holding back for now (10 Dec 2026: A-302 waits for Mubeen's approval) stay out of this run
        const skip = new Set((Array.isArray(b.skipBookings) ? b.skipBookings : []).map((x) => intOr(x)));
        for (const r of rows) if (!skip.has(r.id) && await raise(t, { bookingId: r.id, stageName: run.stage_name, demandDate: run.demand_date, dueDate: run.due_date, runId: run.id })) { count++; charged.push(r.id); }
        await t.q("update demand_runs set status = 'approved', approved_by = $2, approved_at = now() where id = $1", [run.id, u.id]);
        await audit.record(t.q, { user: u, action: 'approve', entity: 'demand-run', entityId: run.id, projectId: run.project_id, after: { demandsRaised: count, lettersSentOutside: !!b.lettersSent, skipped: [...(Array.isArray(b.skipBookings) ? b.skipBookings : [])] } });
      });
      // The letters go out by themselves, with a first follow-up on the due date. A problem here never undoes the demands.
      // CRM sometimes sends a stage's letters by hand (10 Dec 2026, Aspire's external plumbing stage: many queries); the
      // demands then go on the buyers' ledgers without the ERP sending them again
      const letters = b.lettersSent ? { skipped: 'Letters were sent outside the ERP' }
        : charged.length ? await require('../lib/letters').afterRun({ run, bookingIds: charged, user: u }).catch((e) => ({ error: e.message })) : null;
      return res.json({ ok: true, raised: count, letters, ...(await overview(run.project_id)) });
    }

    // Pre-demand notices (lib/predemand.js): CRM prepares, Head CRM approves and they are sent.
    if (b.action === 'pre.create') {
      need('demand.raise');
      const bld = await db.one('select project_id from buildings where id = $1', [intOr(b.buildingId)]);
      if (!bld) throw fail(404, 'Building not found.');
      needProject(u, bld.project_id);
      const r = await require('../lib/predemand').create({ user: u, buildingId: intOr(b.buildingId), stageName: str(b.stageName, 120), expectedDate: b.expectedDate, note: str(b.note, 600) });
      return res.json({ ok: true, id: r.id });
    }
    if (b.action === 'pre.approve' || b.action === 'pre.cancel' || b.action === 'pre.couriered') {
      const PRE = require('../lib/predemand');
      const n = await db.one('select project_id from predemand_notices where id = $1', [intOr(b.id)]);
      if (!n) throw fail(404, 'Pre-demand notice not found.');
      needProject(u, n.project_id);
      if (b.action === 'pre.approve') { need('demand.approve'); return res.json({ ok: true, ...(await PRE.approve({ user: u, id: intOr(b.id) })) }); }
      if (!has(u, 'demand.raise') && !has(u, 'demand.approve')) throw fail(403, 'Your role does not allow this.');
      if (b.action === 'pre.cancel') return res.json(await PRE.cancel({ user: u, id: intOr(b.id) }));
      return res.json({ ok: true, ...(await PRE.markCouriered({ user: u, id: intOr(b.id), itemIds: Array.isArray(b.itemIds) ? b.itemIds : undefined })) });
    }

    if (b.action === 'settings') {
      need('demand.approve');
      const days = intOr(b.daysToPay);
      if (!(days >= 1 && days <= 90)) throw fail(400, 'Days to pay: 1 to 90.');
      await db.tx(async (t) => {
        await t.q("insert into settings (key, value) values ('days_to_pay', $1) on conflict (key) do update set value = excluded.value", [JSON.stringify(days)]);
        await audit.record(t.q, { user: u, action: 'update', entity: 'settings', entityId: 'days_to_pay', after: { daysToPay: days } });
      });
      return res.json({ ok: true });
    }
    throw fail(400, 'Unknown action.');
  },
});
