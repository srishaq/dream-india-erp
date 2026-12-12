// What Claude can ask the ERP through the Claude link (Rafi Sir, 12 Dec 2026). Read only: every tool runs inside
// db.readOnly(), so each query is a READ ONLY transaction and Postgres refuses any change. Each answer carries only
// what the question needs: buyer names, never phone numbers, emails, PAN, Aadhaar, addresses or bank account numbers.
const db = require('./db');
const { has } = require('./roles');

const n = (v) => Math.round(Number(v) || 0);
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : '');
const istNow = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') + ' IST';
const istToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const fail = (msg) => Object.assign(new Error(msg), { toolError: true });
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const days = (a, b) => Math.round((Date.parse(iso(b)) - Date.parse(iso(a))) / 864e5);
const wingKey = (w) => String(w || '').replace(/wing/i, '').replace(/[^a-z0-9]/gi, '').toUpperCase();
const flatKey = (f) => String(f || '').replace(/[^a-z0-9]/gi, '').toUpperCase();
const sum = (rows, k) => rows.reduce((a, r) => a + n(r[k]), 0);

function need(u, ...perms) { if (!perms.some((p) => has(u, p))) throw fail('Your ERP role does not allow this.'); }

// the project asked for (by name or code, e.g. "Signature", "Aspire"), among the login's projects; Dream Signature if none
async function project(u, want) {
  const list = await db.q('select p.id, p.code, p.name from projects p where p.id = any($1::int[]) and p.active order by p.id', [u.projects]);
  if (!list.length) throw fail('This login has no projects.');
  const w = String(want || '').trim().toLowerCase().replace(/^dream\s+/, '');
  if (!w) return list.find((p) => p.code === 'SIGNATURE') || list[0];
  const hit = list.filter((p) => p.code.toLowerCase() === w || p.name.toLowerCase() === w || p.name.toLowerCase().replace(/^dream\s+/, '') === w);
  const loose = hit.length ? hit : list.filter((p) => p.name.toLowerCase().includes(w) || p.code.toLowerCase().includes(w));
  if (loose.length === 1) return loose[0];
  throw fail(`Which project? ${loose.length ? 'More than one matches' : 'None matches'} "${want}". Projects: ${list.map((p) => p.name).join(', ')}.`);
}
async function wingsOf(pid) { return db.q("select code, name, kind from buildings where project_id = $1 order by code", [pid]); }
async function wingFilter(pid, wing) {
  if (!wing) return null;
  const W = await wingsOf(pid), k = wingKey(wing);
  const w = W.find((x) => wingKey(x.code) === k || wingKey(x.name) === k);
  if (!w) throw fail(`No wing "${wing}" in this project. Wings: ${W.map((x) => x.name).join(', ')}.`);
  return w.code;
}
// dues per flat (the Dues & actions list), without phone numbers
async function dues(pid) {
  return (await require('../api/dues').rows(pid)).map(({ phone, id, ...r }) => ({ booking_id: id, ...r }));
}
function dateRange(a) {
  const from = String(a.from || ''), to = String(a.to || '');
  if (!DATE.test(from) || !DATE.test(to)) throw fail('Give from and to as YYYY-MM-DD.');
  if (to < from) throw fail('"to" is before "from".');
  if (days(from, to) > 400) throw fail('Ask for at most about a year at a time.');
  return { from, to };
}
const proj = { type: 'string', description: 'Project name or code, e.g. "Signature", "Aspire". Leave out for Dream Signature.' };
const wingP = { type: 'string', description: 'Wing, e.g. "A" or "A Wing". Leave out for all wings.' };

const TOOLS = [
  {
    name: 'erp_projects',
    description: 'List the projects this login can see, with their wings and flat counts. Use first when unsure of a project name.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: async (u) => {
      const P = await db.q(`select p.id, p.code, p.name, p.rera_no, (select count(*)::int from units x where x.project_id = p.id and not coalesce(x.sample, false)) as units
        from projects p where p.id = any($1::int[]) and p.active order by p.id`, [u.projects]);
      return { projects: await Promise.all(P.map(async (p) => ({ name: p.name, code: p.code, rera_no: p.rera_no || null, units: p.units, wings: (await wingsOf(p.id)).map((w) => `${w.name} (${w.kind})`) }))) };
    },
  },
  {
    name: 'collections_summary',
    description: 'Money position of a project\'s live bookings, in rupees: agreement value, demanded, received, balance due (pending), overdue and GST due, in total, by wing and by CRM follow-up status. Answers "how much is pending from A Wing?".',
    inputSchema: { type: 'object', properties: { project: proj, wing: wingP }, additionalProperties: false },
    run: async (u, a) => {
      need(u, 'ledger.view', 'accounts.view');
      const p = await project(u, a.project), wing = await wingFilter(p.id, a.wing);
      const R = (await dues(p.id)).filter((r) => !wing || r.wing === wing);
      const tot = (rows) => ({ flats: rows.length, agreement_value: sum(rows, 'av'), demanded_with_gst: sum(rows, 'demanded'), received_with_gst: sum(rows, 'received'),
        balance_due_av: sum(rows, 'avDue'), gst_due: sum(rows, 'gstDue'), balance_due_total: sum(rows, 'due'), overdue_now: sum(rows, 'overdue'),
        flats_with_balance: rows.filter((r) => r.due > 0).length, flats_overdue: rows.filter((r) => r.overdue > 1000).length });
      const by = (k) => Object.entries(R.reduce((m, r) => ((m[r[k] || 'Not set'] ||= []).push(r), m), {})).map(([key, rows]) => ({ [k === 'wing' ? 'wing' : 'follow_up_status']: key, ...tot(rows) })).sort((x, y) => y.balance_due_total - x.balance_due_total);
      return { project: p.name, wing: wing || 'all', as_of: istNow(),
        meaning: 'balance_due_av = agreement value demanded so far minus AV and TDS received; gst_due is separate; overdue_now = demands past their due date not yet paid. Unsold units are not included.',
        total: tot(R), by_wing: wing ? undefined : by('wing'), by_follow_up_status: by('status') };
    },
  },
  {
    name: 'find_flat',
    description: 'Look up flats by flat number (e.g. "A-1203" or "1203") or buyer name: buyer name, agreement value, demanded, received, balance due, overdue, the demands raised and the latest receipts.',
    inputSchema: { type: 'object', properties: { project: proj, query: { type: 'string', description: 'Flat number or part of the buyer\'s name.' } }, required: ['query'], additionalProperties: false },
    run: async (u, a) => {
      need(u, 'ledger.view', 'accounts.view');
      const p = await project(u, a.project), qq = String(a.query || '').trim();
      if (qq.length < 2) throw fail('Give a flat number or at least 2 letters of the name.');
      const k = flatKey(qq), low = qq.toLowerCase();
      const R = await dues(p.id);
      let hit = R.filter((r) => flatKey(r.unit) === k);
      if (!hit.length && /\d/.test(k)) hit = R.filter((r) => flatKey(r.unit).endsWith(k));
      if (!hit.length && qq.length >= 3) hit = R.filter((r) => String(r.buyer || '').toLowerCase().includes(low));
      if (!hit.length) {
        const unit = await db.one(`select u.unit_no, u.status, b.code as wing from units u join buildings b on b.id = u.building_id where u.project_id = $1 and upper(regexp_replace(u.unit_no, '[^a-zA-Z0-9]', '', 'g')) = $2`, [p.id, k]);
        return unit ? { project: p.name, matches: [], note: `Flat ${unit.unit_no} has no live booking (status: ${unit.status}).` } : { project: p.name, matches: [], note: 'No flat or buyer matches.' };
      }
      const detail = hit.slice(0, 5), ids = detail.map((r) => r.booking_id);
      const D = await db.q("select booking_id, stage_name, demand_date, due_date, amount, gst from demands where status = 'raised' and booking_id = any($1::int[]) order by booking_id, due_date, id", [ids]);
      const Rc = await db.q("select booking_id, received_on, amount, mode, status from receipts where booking_id = any($1::int[]) and not opening order by received_on desc, id desc", [ids]);
      return { project: p.name, as_of: istNow(), matches_found: hit.length, matches: detail.map((r) => ({
        flat: r.unit, wing: r.wing, typology: r.typology, buyer: r.buyer, booked_on: r.booked, registration: r.registration, follow_up_status: r.status, channel_partner: r.cp || null,
        agreement_value: r.av, demanded_with_gst: r.demanded, received_with_gst: r.received, balance_due_av: r.avDue, gst_due: r.gstDue, balance_due_total: r.due, overdue_now: r.overdue,
        last_demand: r.lastDemand || null, last_receipt: r.lastReceipt || null,
        demands: D.filter((d) => d.booking_id === r.booking_id).map((d) => ({ stage: d.stage_name, demanded_on: iso(d.demand_date), due_on: iso(d.due_date), amount: n(d.amount), gst: n(d.gst) })),
        latest_receipts: Rc.filter((x) => x.booking_id === r.booking_id).slice(0, 10).map((x) => ({ date: iso(x.received_on), amount: n(x.amount), mode: x.mode, status: x.status })),
      })), more: hit.length > 5 ? hit.slice(5, 30).map((r) => `${r.unit} ${r.buyer}`) : undefined };
    },
  },
  {
    name: 'overdue_flats',
    description: 'Flats with money past its due date, largest first, with how many days overdue (from the oldest unpaid demand). Optional wing and minimum days.',
    inputSchema: { type: 'object', properties: { project: proj, wing: wingP, min_days: { type: 'integer', minimum: 0, description: 'Only flats overdue at least this many days.' }, limit: { type: 'integer', minimum: 1, maximum: 50, description: 'How many flats (default 20).' } }, additionalProperties: false },
    run: async (u, a) => {
      need(u, 'ledger.view', 'accounts.view');
      const p = await project(u, a.project), wing = await wingFilter(p.id, a.wing), t = istToday();
      const R = (await dues(p.id)).filter((r) => (!wing || r.wing === wing) && r.overdue > 1000);
      const D = R.length ? await db.q("select d.booking_id, d.amount, d.due_date from demands d join bookings b on b.id = d.booking_id where d.status = 'raised' and d.booking_id = any($1::int[]) order by d.booking_id, d.due_date, d.id", [R.map((r) => r.booking_id)]) : [];
      const C = R.length ? await db.q('select booking_id, credit_av from booking_balances where booking_id = any($1::int[])', [R.map((r) => r.booking_id)]) : [];
      const credit = Object.fromEntries(C.map((c) => [c.booking_id, Number(c.credit_av) || 0]));
      const list = R.map((r) => {
        let left = credit[r.booking_id] || 0, since = null;
        for (const d of D.filter((x) => x.booking_id === r.booking_id)) { if (left >= Number(d.amount) - 1) { left -= Number(d.amount); continue; } since = d.due_date; break; }
        return { flat: r.unit, wing: r.wing, buyer: r.buyer, overdue_now: r.overdue, balance_due_total: r.due, days_overdue: since ? Math.max(0, days(since, t)) : 0, overdue_since: since ? iso(since) : null, last_receipt: r.lastReceipt || null, follow_up_status: r.status };
      }).filter((x) => x.days_overdue >= (+a.min_days || 0)).sort((x, y) => y.overdue_now - x.overdue_now);
      const ages = { '1-30 days': 0, '31-60 days': 0, '61-90 days': 0, 'over 90 days': 0 };
      for (const x of list) ages[x.days_overdue <= 30 ? '1-30 days' : x.days_overdue <= 60 ? '31-60 days' : x.days_overdue <= 90 ? '61-90 days' : 'over 90 days'] += x.overdue_now;
      return { project: p.name, wing: wing || 'all', as_of: istNow(), flats_overdue: list.length, total_overdue: list.reduce((s, x) => s + x.overdue_now, 0), by_age: ages, flats: list.slice(0, Math.min(+a.limit || 20, 50)) };
    },
  },
  {
    name: 'demands_due',
    description: 'Demands (payment stages raised to buyers) falling due between two dates: total and flat by flat, with each flat\'s balance still due. Dates YYYY-MM-DD.',
    inputSchema: { type: 'object', properties: { project: proj, wing: wingP, from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' } }, required: ['from', 'to'], additionalProperties: false },
    run: async (u, a) => {
      need(u, 'ledger.view', 'accounts.view');
      const p = await project(u, a.project), wing = await wingFilter(p.id, a.wing), { from, to } = dateRange(a);
      const rows = await db.q(`select d.booking_id, u.unit_no, bl.code as wing, d.stage_name, d.demand_date, d.due_date, d.amount, d.gst, bb.outstanding, bb.gst_outstanding,
          (select y.name from booking_applicants x join buyers y on y.id = x.buyer_id where x.booking_id = b.id order by x.seq limit 1) as buyer
        from demands d join bookings b on b.id = d.booking_id join units u on u.id = b.unit_id join buildings bl on bl.id = u.building_id left join booking_balances bb on bb.booking_id = b.id
        where u.project_id = $1 and d.status = 'raised' and b.status = 'active' and not coalesce(b.sample, false) and d.due_date between $2 and $3 and ($4::text is null or bl.code = $4)
        order by d.due_date, u.unit_no`, [p.id, from, to, wing]);
      const stages = {}; for (const r of rows) { const s = (stages[r.stage_name] ||= { stage: r.stage_name, flats: 0, amount: 0, gst: 0 }); s.flats++; s.amount += n(r.amount); s.gst += n(r.gst); }
      return { project: p.name, wing: wing || 'all', from, to, as_of: istNow(), demands: rows.length, amount: sum(rows, 'amount'), gst: sum(rows, 'gst'), by_stage: Object.values(stages),
        flats: rows.slice(0, 150).map((r) => ({ flat: r.unit_no, wing: r.wing, buyer: r.buyer, stage: r.stage_name, demanded_on: iso(r.demand_date), due_on: iso(r.due_date), amount: n(r.amount), gst: n(r.gst), flat_balance_due_now: n(r.outstanding) + n(r.gst_outstanding) })),
        cut: rows.length > 150 ? `Showing 150 of ${rows.length}.` : undefined };
    },
  },
  {
    name: 'receipts',
    description: 'Payments received from buyers as entered in the CRM (receipts), between two dates: totals by status and mode, and the list (date, flat, buyer, amount, mode, status). Optional wing or flat.',
    inputSchema: { type: 'object', properties: { project: proj, wing: wingP, flat: { type: 'string', description: 'One flat number.' }, from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' } }, required: ['from', 'to'], additionalProperties: false },
    run: async (u, a) => {
      need(u, 'ledger.view', 'accounts.view');
      const p = await project(u, a.project), wing = await wingFilter(p.id, a.wing), { from, to } = dateRange(a), fk = a.flat ? flatKey(a.flat) : null;
      const rows = await db.q(`select r.received_on, r.amount, r.mode, r.status, u.unit_no, bl.code as wing,
          (select y.name from booking_applicants x join buyers y on y.id = x.buyer_id where x.booking_id = r.booking_id order by x.seq limit 1) as buyer
        from receipts r left join bookings b on b.id = r.booking_id left join units u on u.id = b.unit_id left join buildings bl on bl.id = u.building_id
        where r.project_id = $1 and not r.opening and r.received_on between $2 and $3 and ($4::text is null or bl.code = $4)
          and ($5::text is null or upper(regexp_replace(u.unit_no, '[^a-zA-Z0-9]', '', 'g')) = $5)
        order by r.received_on desc, r.id desc`, [p.id, from, to, wing, fk]);
      const group = (k) => Object.values(rows.reduce((m, r) => { const x = (m[r[k] || 'not set'] ||= { [k]: r[k] || 'not set', count: 0, amount: 0 }); x.count++; x.amount += n(r.amount); return m; }, {}));
      const good = rows.filter((r) => ['approved', 'pending'].includes(r.status));
      return { project: p.name, wing: wing || 'all', from, to, as_of: istNow(), meaning: 'approved = checked by Accounts; pending = entered, not yet approved. Bounced and reversed are listed but not counted in received.',
        received: { count: good.length, amount: sum(good, 'amount') }, by_status: group('status'), by_mode: group('mode'),
        list: rows.slice(0, 100).map((r) => ({ date: iso(r.received_on), flat: r.unit_no || null, wing: r.wing || null, buyer: r.buyer || null, amount: n(r.amount), mode: r.mode, status: r.status })),
        cut: rows.length > 100 ? `Showing the latest 100 of ${rows.length}.` : undefined };
    },
  },
  {
    name: 'management_summary',
    description: 'The Management dashboard for a project: cash in bank (by bank), today\'s and this month\'s collections, overdue from buyers, PDCs due, inventory sold and available, demands vs received, follow-ups, approvals waiting, Tally vs CRM, compliance and taxes.',
    inputSchema: { type: 'object', properties: { project: proj }, additionalProperties: false },
    run: async (u, a) => {
      need(u, 'mgmt.view');
      const p = await project(u, a.project);
      const m = await require('./mgmt').build({ projectId: p.id });
      const tile = (t) => ({ title: t.title, value: t.value, detail: t.sub || undefined, lines: (t.lines || []).map((l) => `${l[0]}: ${l[1]}`), list: t.list ? { heading: t.list.h, rows: (t.list.rows || []).map((r) => r.join(': ')) } : undefined });
      return { project: p.name, as_of: istNow(), sections: (m.sections || []).map((s) => ({ section: s.title, tiles: s.tiles.map(tile) })) };
    },
  },
  {
    name: 'erp_status',
    description: 'Whether the ERP\'s scheduled jobs ran (nightly backup, bank check, mailbox, reminders, reports): last run, last success and any problem the watchdog sees.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: async (u) => {
      if (u.role !== 'admin' && !has(u, 'mgmt.view')) throw fail('Your ERP role does not allow this.');
      const W = require('./watchdog');
      const marks = Object.fromEntries((await db.q("select key, info, done_at from job_marks where key like 'cron-last:%' or key like 'cron-good:%'")).map((r) => [r.key, r]));
      const at = (d) => (d ? new Date(new Date(d).getTime() + 5.5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') + ' IST' : null);
      const jobs = Object.entries(W.NAMES).map(([k, name]) => { const l = marks['cron-last:' + k], g = marks['cron-good:' + k];
        return { job: name, last_run: at(l && l.done_at), last_run_ok: l ? (l.info && l.info.ok !== false && !(l.info.steps || []).length) : null, last_success: at(g && g.done_at), error: (l && l.info && (l.info.error || (l.info.steps || []).join('; '))) || null }; });
      const problems = await W.problems().catch(() => null);
      const backup = await db.one("select key, done_at from job_marks where key like 'backup:%' order by key desc limit 1").catch(() => null);
      return { as_of: istNow(), problems: problems ? problems.map((x) => x.text) : 'could not be checked', last_backup: backup ? { which: backup.key.replace(/^backup:/, ''), at: at(backup.done_at) } : null, jobs };
    },
  },
];

const list = () => TOOLS.map((t) => ({ name: t.name, title: t.name.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()), description: t.description, inputSchema: t.inputSchema, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } }));

// runs one tool for the signed-in owner, read only; returns { result } or { error } (an answer Claude can show)
async function call(u, name, args) {
  const t = TOOLS.find((x) => x.name === name);
  if (!t) return { unknown: true };
  const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  try { return { result: await db.readOnly(() => t.run(u, a)) }; }
  catch (e) {
    if (e.toolError) return { error: e.message };
    console.error('mcp tool', name, e);
    return { error: 'The ERP could not work this out just now.' };
  }
}

module.exports = { list, call, TOOLS };
