// Customer documents: scanned and signed papers for each flat (agreement, Index II, KYC, signed letters...) and the
// signed agreements of SRA tenants, kept in Google Drive (lib/gdrive.js) and listed here.
// GET  ?status=1                  → is Google Drive connected (and the folder link)
// GET  ?oauth=start               → Admin: off to Google to connect the Drive;  /oauth/google → the way back
// GET  ?project=ID                → every live booking with which documents it has (the checklist)
// GET  ?booking=ID | ?tenant=ID   → that booking's / tenant's documents
// GET  ?tenants=1                 → SRA tenants with their documents
// GET  ?file=ID&part=N            → one piece of the file (pieces of 2.5 MB; ?file=ID&info=1 → name, type, size, pieces)
// POST {action:'start', owner, id, kind, title?, fileName, mime, size} → a new document, ready for its pieces
// POST {action:'part', docId, index, data (base64)}                   → one piece; the last makes it ready
// POST {action:'remove', docId, reason}  · {action:'disconnect'} (Admin)
// GET  ?crmfolder=PROJECT  → the Signature CRM's shared Drive folder: what is new and where it would go (lib/custdocs-import.js)
// POST {action:'crmfolder', projectId} → copy the next new files onto their flats (run again until nothing is left)
const db = require('../lib/db');
const auth = require('../lib/auth');
const audit = require('../lib/audit');
const gd = require('../lib/gdrive');
const { has } = require('../lib/roles');
const { needProject, bookingFor } = require('../lib/access');
const { route, fail, str, intOr } = require('../lib/http');

const PART = 10 * 256 * 1024; // 2.5 MB: a multiple of 256 KB, and under Vercel's 4.5 MB request limit once in base64
const MAX = 40 * 1024 * 1024;
const TYPES = { 'application/pdf': 'PDF', 'image/jpeg': 'JPG', 'image/png': 'PNG', 'image/webp': 'WEBP', 'image/heic': 'HEIC',
  'application/msword': 'DOC', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
  'application/vnd.ms-excel': 'XLS', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'XLSX' };
const KINDS = {
  booking: ['Booking form (signed)', 'Cost sheet (signed)', 'Allotment letter (signed)', 'KYC: PAN, Aadhaar, photo', 'Agreement for sale (registered)', 'Index II / registration receipt',
    'Stamp duty and registration challans', 'Home loan sanction / bank NOC', 'Payment proof', 'Cancellation or transfer papers', 'Letter to or from the buyer', 'Other'],
  tenant: ['Agreement (signed)', 'KYC: PAN, Aadhaar, photo', 'Rent receipt', 'Eligibility / annexure papers', 'Other'],
  cp: ['CP bill / invoice', 'Agreement with the partner', 'PAN / GST / RERA certificate', 'Payment advice', 'Other'],
  project: require('../lib/project-docs').SECTIONS, // a project's own papers (lib/project-docs.js)
  // filed tax returns of the company whose books are open (CA / Tax page, 5 Dec 2026)
  tax: ['Income tax return (ITR)', 'GST return (GSTR-1 / GSTR-3B)', 'GST annual return (GSTR-9 / 9C)', 'TDS return (24Q / 26Q / 27Q)', 'Tax audit report (3CA / 3CB / 3CD)',
    'Tax challan / payment proof', 'Notice or order from the department', 'Other'],
};
// filed tax returns: the CA, Accounts and Management see them; Head Accounts, the accounts team and Management add them
const TAX = { see: (u) => has(u, 'ca.view') || has(u, 'accounts.view') || has(u, 'mgmt.view'), add: (u) => has(u, 'accounts.enter') || has(u, 'accounts.manage') || has(u, 'mgmt.view') || u.role === 'admin' };
// The papers every flat should have; the checklist shows which are missing.
const CHECK = ['Booking form (signed)', 'Allotment letter (signed)', 'KYC: PAN, Aadhaar, photo', 'Agreement for sale (registered)', 'Index II / registration receipt'];

// a project's own papers: Management, the Admin and Accounts see them; Management, the Admin and Head Accounts add them
const PROJ = { see: (u) => has(u, 'mgmt.view') || has(u, 'masters.edit') || has(u, 'accounts.view'), add: (u) => has(u, 'mgmt.view') || has(u, 'masters.edit') || has(u, 'accounts.manage') };
const canSee = (u, kind) => (kind === 'tax' ? TAX.see(u) : kind === 'project' ? PROJ.see(u) : kind === 'tenant' ? has(u, 'accounts.view') : kind === 'cp' ? has(u, 'ledger.view') || has(u, 'accounts.view') : has(u, 'buyer.kyc'));
const canAdd = (u, kind) => (kind === 'tax' ? TAX.add(u) : kind === 'project' ? PROJ.add(u) : kind === 'tenant' ? has(u, 'accounts.enter') : kind === 'cp' ? has(u, 'brokerage.bill') || has(u, 'accounts.enter') : has(u, 'buyer.kyc'));
const canRemove = (u, kind) => has(u, 'users.manage') || ((kind === 'project' || kind === 'tax') && has(u, 'mgmt.view')) || (kind === 'tax' && has(u, 'accounts.manage')) || (kind === 'tenant' || kind === 'cp' ? has(u, 'accounts.manage') : has(u, 'booking.approve'));
const cols = 'd.id, d.owner_kind, d.booking_id, d.tenant_id, d.cp_id, d.label, d.kind, d.title, d.file_name, d.mime, d.size, d.status, d.created_at, d.ready_at, x.name as by_name';

async function bookingLabel(bookingId) {
  return db.one(`select b.id, u.unit_no, u.project_id, p.name as project, (select string_agg(y.name, ' & ' order by a.seq) from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = b.id) as buyers
    from bookings b join units u on u.id = b.unit_id join projects p on p.id = u.project_id where b.id = $1`, [bookingId]);
}
// the shared CRM folder holds Dream Signature's flat files only
// each project with a shared CRM folder (lib/custdocs-import.js FOLDERS): its code, or null
async function crmFolderProject(pid) { const p = await db.one('select code from projects where id = $1', [pid]); return p && require('../lib/custdocs-import').FOLDER(p.code) ? p.code : null; }
async function docFor(u, id) {
  const d = await db.one('select d.*, coalesce(d.project_id, u2.project_id) as project_id from customer_docs d left join bookings b on b.id = d.booking_id left join units u2 on u2.id = b.unit_id where d.id = $1', [id]);
  if (!d) throw fail(404, 'That document is not there.');
  if (!canSee(u, d.owner_kind)) throw fail(403, 'Your role does not see these documents.');
  if (d.owner_kind === 'booking' || d.owner_kind === 'project') needProject(u, d.project_id);
  return d;
}

module.exports = route({
  GET: async (req, res) => {
    const q = req.query || {};
    const u = await auth.guard(req, res); if (!u) return;
    if (q.oauth === 'start') {
      if (!has(u, 'users.manage')) throw fail(403, 'Only the Admin can connect Google Drive.');
      res.statusCode = 302; res.setHeader('Location', await gd.authUrl(req, u.id)); return res.end();
    }
    if (q.oauth === 'callback' && String(q.state || '').startsWith('ga.')) { // Google Ads, for the Marketing page
      if (!has(u, 'marketing.edit') && u.role !== 'admin') throw fail(403, 'Only the marketing team connects Google Ads.');
      let back;
      try { await require('../lib/gads').callback(req, u.id); await audit.record(db.q, { user: u, action: 'connect', entity: 'google-ads' }); back = '/?social=' + encodeURIComponent('Google Ads connected. Pulling the last 12 months…') + '#/marketing'; require('../lib/gads').sync({ full: true }).catch(() => {}); }
      catch (e) { back = '/?social=' + encodeURIComponent(e.message) + '#/marketing'; }
      res.statusCode = 302; res.setHeader('Location', back); return res.end();
    }
    if (q.oauth === 'callback' && String(q.state || '').startsWith('yt.')) { // the same Google sign-in, for YouTube on the Marketing page
      if (!has(u, 'marketing.edit') && u.role !== 'admin') throw fail(403, 'Only the marketing team connects YouTube.');
      let back;
      const social = require('../lib/social');
      try { const r = await social.ytCallback(req, u.id); await audit.record(db.q, { user: u, action: 'connect', entity: 'youtube', after: r }); back = `/?social=${encodeURIComponent(`YouTube connected: ${r.channel}. Pulling the last 12 months…`)}#/marketing`; }
      catch (e) { back = '/?social=' + encodeURIComponent(e.message) + '#/marketing'; }
      res.statusCode = 302; res.setHeader('Location', back); return res.end();
    }
    if (q.oauth === 'callback') {
      if (!has(u, 'users.manage')) throw fail(403, 'Only the Admin can connect Google Drive.');
      let back = '/?drive=connected#/custdocs';
      try { const r = await gd.callback(req, u.id); await audit.record(db.q, { user: u, action: 'connect', entity: 'google-drive', after: { email: r.email } }); }
      catch (e) { back = '/?drive=' + encodeURIComponent(e.message) + '#/custdocs'; }
      res.statusCode = 302; res.setHeader('Location', back); return res.end();
    }
    if (q.status) {
      const s = await gd.status();
      return res.json({ ...s, folder: s.rootId ? gd.folderLink(s.rootId) : null, redirectUri: gd.redirectUri(req), canConnect: has(u, 'users.manage'), kinds: KINDS, check: CHECK, part: PART, max: MAX, types: TYPES });
    }
    if (q.crmfolder) {
      const pid = needProject(u, intOr(q.crmfolder));
      if (!canAdd(u, 'booking')) throw fail(403, 'Your role cannot add buyer documents.');
      const code = await crmFolderProject(pid); if (!code) return res.json({ available: false });
      const p = await require('../lib/custdocs-import').plan(pid);
      return res.json({ available: true, folder: gd.folderLink(require('../lib/custdocs-import').FOLDER(code)), total: p.total, already: p.already, ready: p.ready.length,
        noFlat: p.noFlat, noBooking: p.noBooking, skipped: p.skipped, kinds: p.ready.reduce((m, f) => ((m[f.kind] = (m[f.kind] || 0) + 1), m), {}) });
    }
    if (q.file) {
      const d = await docFor(u, intOr(q.file));
      if (d.status !== 'ready') throw fail(409, 'This document is not ready to open.');
      const parts = Math.ceil(Number(d.size) / PART);
      if (q.info) return res.json({ id: d.id, name: d.file_name, mime: d.mime, size: Number(d.size), parts, part: PART });
      // a PDF or picture up to 4 MB opens straight in the browser tab (a page made from pieces does not open in every
      // browser, e.g. the Claude app's own browser): the whole file in one answer, shown inline
      if (q.inline && Number(d.size) <= 4000000 && /^(application\/pdf|image\/)/.test(d.mime)) {
        const buf = await gd.getPart(d.drive_file_id, 0, Number(d.size) - 1);
        await audit.record(db.q, { user: u, action: 'view', entity: 'customer-doc', entityId: d.id, projectId: d.project_id || null, after: { label: d.label, kind: d.kind } });
        res.setHeader('Content-Type', d.mime); res.setHeader('Content-Length', buf.length); res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Disposition', `inline; filename="${String(d.file_name || 'document').replace(/[^\w.\- ]+/g, '_')}"`);
        return res.end(buf);
      }
      const i = intOr(q.part, 0); if (i < 0 || i >= parts) throw fail(400, 'No such piece.');
      const start = i * PART, end = Math.min(Number(d.size), start + PART) - 1;
      const buf = await gd.getPart(d.drive_file_id, start, end);
      if (i === 0) await audit.record(db.q, { user: u, action: 'view', entity: 'customer-doc', entityId: d.id, projectId: d.project_id || null, after: { label: d.label, kind: d.kind } });
      res.setHeader('Content-Type', 'application/octet-stream'); res.setHeader('Content-Length', buf.length);
      return res.end(buf);
    }
    if (q.projdocs) {
      if (!PROJ.see(u)) throw fail(403, 'Your role does not see project documents.');
      const pid = needProject(u, intOr(q.projdocs)), PD = require('../lib/project-docs');
      const f = await PD.folderOf(pid);
      return res.json({ ...(await PD.list(pid)), canAdd: PROJ.add(u), canRemove: canRemove(u, 'project'), folder: f ? gd.folderLink(f) : null, canLink: has(u, 'users.manage') || has(u, 'mgmt.view') });
    }
    if (q.projfolder) {
      if (!PROJ.add(u)) throw fail(403, 'Your role cannot add project documents.');
      const p = await require('../lib/project-docs').plan(needProject(u, intOr(q.projfolder)));
      return res.json(p.available ? { available: true, folder: gd.folderLink(p.folder), total: p.total, already: p.already, ready: p.ready.length, skipped: p.skipped,
        sections: p.ready.reduce((m, f) => ((m[f.section] = (m[f.section] || 0) + 1), m), {}) } : p);
    }
    if (q.booking) {
      if (!has(u, 'buyer.kyc')) throw fail(403, 'Your role does not see buyer documents.');
      await bookingFor(u, intOr(q.booking));
      const rows = await db.q(`select ${cols} from customer_docs d left join users x on x.id = d.uploaded_by where d.booking_id = $1 and d.status = 'ready' order by d.created_at desc`, [intOr(q.booking)]);
      return res.json({ rows, canAdd: canAdd(u, 'booking'), canRemove: canRemove(u, 'booking') });
    }
    // filed tax returns of the company whose books are open (Prime Realtors; Dream India Builders for Aspire and Legacy)
    if (q.tax) {
      if (!TAX.see(u)) throw fail(403, 'Your role does not see the filed returns.');
      const co = require('../lib/book').info().company;
      const rows = await db.q(`select ${cols} from customer_docs d left join users x on x.id = d.uploaded_by where d.owner_kind = 'tax' and d.label = $1 and d.status = 'ready' order by d.title desc nulls last, d.kind, d.created_at desc`, [co]);
      return res.json({ company: co, rows, kinds: KINDS.tax, canAdd: TAX.add(u), canRemove: canRemove(u, 'tax'), part: PART, max: MAX, types: TYPES });
    }
    if (q.tenant) {
      if (!has(u, 'accounts.view')) throw fail(403, 'Your role does not see tenant documents.');
      const rows = await db.q(`select ${cols} from customer_docs d left join users x on x.id = d.uploaded_by where d.tenant_id = $1 and d.status = 'ready' order by d.created_at desc`, [intOr(q.tenant)]);
      return res.json({ rows, canAdd: canAdd(u, 'tenant'), canRemove: canRemove(u, 'tenant') });
    }
    if (q.cp) {
      if (!canSee(u, 'cp')) throw fail(403, 'Your role does not see partner documents.');
      const rows = await db.q(`select ${cols} from customer_docs d left join users x on x.id = d.uploaded_by where d.cp_id = $1 and d.status = 'ready' order by d.created_at desc`, [intOr(q.cp)]);
      return res.json({ rows, canAdd: canAdd(u, 'cp'), canRemove: canRemove(u, 'cp') });
    }
    if (q.tenants) {
      if (!has(u, 'accounts.view')) throw fail(403, 'Your role does not see tenant documents.');
      const rows = await db.q(`select t.id, t.survey_no, t.name, t.area, t.status,
          (select count(*)::int from customer_docs d where d.tenant_id = t.id and d.status = 'ready') as docs,
          (select count(*)::int from customer_docs d where d.tenant_id = t.id and d.status = 'ready' and d.kind = 'Agreement (signed)') as agreements
        from acc_sra_tenants t where t.book = $1 order by t.survey_no nulls last, t.id`, [require('../lib/book').cur()]); // this project's tenants only
      return res.json({ rows, canAdd: canAdd(u, 'tenant') });
    }
    if (q.project) {
      if (!has(u, 'buyer.kyc')) throw fail(403, 'Your role does not see buyer documents.');
      const pid = needProject(u, intOr(q.project));
      const rows = await db.q(`select b.id as booking_id, u.unit_no, b.registration_date, b.registration_status,
          (select string_agg(y.name, ' & ' order by a.seq) from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = b.id) as buyers,
          coalesce((select jsonb_object_agg(k.kind, k.n) from (select d.kind, count(*)::int as n from customer_docs d where d.booking_id = b.id and d.status = 'ready' group by d.kind) k), '{}') as kinds
        from bookings b join units u on u.id = b.unit_id where u.project_id = $1 and b.status = 'active' order by u.unit_no`, [pid]);
      return res.json({ rows, check: CHECK });
    }
    throw fail(400, 'Nothing asked for.');
  },
  POST: async (req, res, b) => {
    const u = await auth.guard(req, res); if (!u) return;
    if (b.action === 'disconnect') {
      if (!has(u, 'users.manage')) throw fail(403, 'Only the Admin can disconnect Google Drive.');
      await gd.disconnect();
      await audit.record(db.q, { user: u, action: 'disconnect', entity: 'google-drive' });
      return res.json({ ok: true });
    }
    if (b.action === 'start') {
      const owner = b.owner === 'tenant' ? 'tenant' : b.owner === 'cp' ? 'cp' : b.owner === 'project' ? 'project' : b.owner === 'tax' ? 'tax' : 'booking';
      if (!canAdd(u, owner)) throw fail(403, 'Your role cannot add these documents.');
      const kind = KINDS[owner].includes(b.kind) ? b.kind : null; if (!kind) throw fail(400, 'Choose what the document is.');
      const mime = TYPES[b.mime] ? b.mime : null; if (!mime) throw fail(400, 'Upload a PDF, a photo (JPG, PNG) or a Word or Excel file.');
      const size = intOr(b.size); if (!(size > 0)) throw fail(400, 'That file is empty.'); if (size > MAX) throw fail(400, 'That file is over 40 MB. Scan it at a lower resolution, or in black and white.');
      const fileName = str(b.fileName, 160).replace(/[\\/:*?"<>|]+/g, '-') || 'document';
      let label, parent, bookingId = null, tenantId = null, cpId = null, projectId = null;
      if (owner === 'tax') {
        label = require('../lib/book').info().company;
        if (!str(b.title, 160)) throw fail(400, 'Write the year or period (e.g. AY 2024-25, or GSTR-3B Oct 2026).');
        parent = await gd.folder(`tax:${label}`, `${label} - Filed tax returns`, 'tax-returns', 'Filed tax returns');
      } else if (owner === 'project') {
        const pj = await db.one('select id, name from projects where id = $1', [needProject(u, intOr(b.id))]); if (!pj) throw fail(404, 'Project not found.');
        projectId = pj.id; label = pj.name;
        parent = await gd.folder(`projectdocs:${pj.id}`, `${pj.name} - Project documents`, `project:${pj.id}`, pj.name);
      } else if (owner === 'cp') {
        const f = await db.one('select id, name from channel_partners where id = $1', [intOr(b.id)]); if (!f) throw fail(404, 'Partner firm not found.');
        cpId = f.id; label = f.name;
        parent = await gd.folder(`cp:${f.id}`, f.name, 'channel-partners', 'Channel Partners');
      } else if (owner === 'booking') {
        const bk = await bookingFor(u, intOr(b.id)); const L = await bookingLabel(bk.id);
        bookingId = bk.id; projectId = L.project_id; label = L.unit_no;
        parent = await gd.folder(`booking:${bk.id}`, `${L.unit_no} - ${L.buyers || 'buyer'}`, `project:${L.project_id}`, L.project);
      } else {
        const t = await db.one('select id, survey_no, name from acc_sra_tenants where id = $1', [intOr(b.id)]); if (!t) throw fail(404, 'Tenant not found.');
        tenantId = t.id; label = `Survey ${t.survey_no == null ? '—' : Number(t.survey_no)} · ${t.name || ''}`.trim();
        parent = await gd.folder(`tenant:${t.id}`, `${t.survey_no == null ? '' : Number(t.survey_no) + ' - '}${t.name || 'tenant'}`, 'tenants', 'SRA Tenants');
      }
      const title = str(b.title, 160) || null;
      const driveName = `${kind.replace(/[:/]/g, ' -')}${title ? ' - ' + title : ''} - ${fileName}`.slice(0, 200);
      const url = await gd.startUpload({ name: driveName, mime, size, parent });
      const r = await db.one(`insert into customer_docs (owner_kind, booking_id, tenant_id, cp_id, label, kind, title, file_name, mime, size, upload_url, uploaded_by, project_id)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`, [owner, bookingId, tenantId, cpId, label, kind, title, fileName, mime, size, url, u.id, owner === 'project' ? projectId : null]);
      return res.json({ docId: r.id, part: PART, parts: Math.ceil(size / PART), projectId });
    }
    if (b.action === 'part') {
      const d = await db.one('select * from customer_docs where id = $1', [intOr(b.docId)]);
      if (!d || d.uploaded_by !== u.id) throw fail(404, 'That upload is not yours or has gone.');
      if (d.status !== 'uploading') throw fail(409, 'That upload is already finished.');
      const i = intOr(b.index, -1), start = i * PART;
      if (i < 0 || start !== Number(d.received)) throw fail(409, `Send piece ${Math.floor(Number(d.received) / PART) + 1} next.`);
      const buf = Buffer.from(String(b.data || ''), 'base64');
      const want = Math.min(PART, Number(d.size) - start);
      if (buf.length !== want) throw fail(400, 'That piece of the file did not arrive whole. Try again.');
      let r;
      try { r = await gd.putPart(d.upload_url, buf, start, Number(d.size)); }
      catch (e) { await db.q("update customer_docs set status = 'failed' where id = $1", [d.id]); throw e; }
      if (!r.done) { await db.q('update customer_docs set received = $2 where id = $1', [d.id, start + buf.length]); return res.json({ ok: true, done: false }); }
      await db.q("update customer_docs set status = 'ready', received = size, drive_file_id = $2, upload_url = null, ready_at = now() where id = $1", [d.id, r.id]);
      const pj = d.booking_id ? (await db.one('select u.project_id from bookings b join units u on u.id = b.unit_id where b.id = $1', [d.booking_id])).project_id : d.project_id || null;
      await audit.record(db.q, { user: u, action: 'upload', entity: 'customer-doc', entityId: d.id, projectId: pj, after: { label: d.label, kind: d.kind, file: d.file_name, size: Number(d.size) } });
      return res.json({ ok: true, done: true, id: d.id });
    }
    if (b.action === 'crmfolder') {
      const pid = needProject(u, intOr(b.projectId));
      if (!canAdd(u, 'booking')) throw fail(403, 'Your role cannot add buyer documents.');
      if (!(await crmFolderProject(pid))) throw fail(400, 'This project has no CRM documents folder.');
      if (!(await gd.status()).connected) throw fail(400, 'Google Drive is not connected yet. Ask the Admin to connect it at the top of this page.');
      const r = await require('../lib/custdocs-import').run(pid, u, 20000, Math.min(Math.max(intOr(b.max) || 5, 1), 20),
        Array.isArray(b.slice) && intOr(b.slice[1]) > 1 && intOr(b.slice[1]) <= 8 && intOr(b.slice[0]) >= 0 && intOr(b.slice[0]) < intOr(b.slice[1]) ? [intOr(b.slice[0]), intOr(b.slice[1])] : null); // a few files a call, so each answer comes back quickly
      if (r.imported.length) await audit.record(db.q, { user: u, action: 'import', entity: 'customer-doc', projectId: pid, after: { from: 'crm-folder', files: r.imported.length, failed: r.failed.length } });
      return res.json({ ok: true, imported: r.imported.length, list: r.imported, failed: r.failed, left: r.left, noFlat: r.noFlat.length, noBooking: r.noBooking.length });
    }
    // a project's shared Drive folder: link it (Admin / Management), and copy its new files in (run again until nothing is left)
    if (b.action === 'projfolder.link') {
      if (!(has(u, 'users.manage') || has(u, 'mgmt.view'))) throw fail(403, 'Only the Admin or Management links a project folder.');
      const pid = needProject(u, intOr(b.projectId));
      const m = String(b.folder || '').match(/(?:folders\/|id=)?([A-Za-z0-9_-]{20,80})/);
      await require('../lib/project-docs').linkFolder(pid, m ? m[1] : null);
      await audit.record(db.q, { user: u, action: 'link-folder', entity: 'project-docs', entityId: pid, projectId: pid, after: { folder: m ? m[1] : null } });
      return res.json({ ok: true });
    }
    if (b.action === 'projfolder') {
      if (!PROJ.add(u)) throw fail(403, 'Your role cannot add project documents.');
      const pid = needProject(u, intOr(b.projectId));
      const r = await require('../lib/project-docs').run(pid, u, 40000);
      if (r.imported && r.imported.length) await audit.record(db.q, { user: u, action: 'import', entity: 'project-docs', entityId: pid, projectId: pid, after: { files: r.imported.length } });
      return res.json({ ok: true, ...r });
    }
    // a filed return already in the connected Google Drive (put there for the ERP): copied into the company's
    // Filed tax returns folder and listed, so a large scan need not come up through the browser
    if (b.action === 'tax.fromdrive') {
      if (!TAX.add(u)) throw fail(403, 'Your role cannot add filed returns.');
      const kind = KINDS.tax.includes(b.kind) ? b.kind : null; if (!kind) throw fail(400, 'Choose what the document is.');
      const title = str(b.title, 160); if (!title) throw fail(400, 'Write the year or period.');
      const fid = String(b.fileId || '').trim(); if (!/^[\w-]{10,}$/.test(fid)) throw fail(400, 'Give the Drive file id.');
      const label = require('../lib/book').info().company;
      const parent = await gd.folder(`tax:${label}`, `${label} - Filed tax returns`, 'tax-returns', 'Filed tax returns');
      // the ERP's own Drive sees only files it made; a file shared with the ERP's service account (Viewer) is read
      // through that, then uploaded into the ERP's folder
      let src = await gd.call(`/drive/v3/files/${encodeURIComponent(fid)}?fields=id,name,mimeType,size&supportsAllDrives=true`).catch(() => null), cp, size;
      const dname = (nm) => `${kind.replace(/[:/]/g, ' -')} - ${title} - ${nm}`.slice(0, 200);
      if (src) {
        if (!TYPES[src.mimeType]) throw fail(400, 'That file is not a PDF, photo, Word or Excel file.');
        cp = await gd.call(`/drive/v3/files/${encodeURIComponent(fid)}/copy?fields=id,size&supportsAllDrives=true`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: dname(str(b.fileName, 160) || src.name), parents: [parent] }) });
        size = Number(cp.size || src.size || 0);
      } else {
        const tok = await require('../lib/sheets').accessToken('https://www.googleapis.com/auth/drive.readonly');
        const mr = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fid)}?fields=id,name,mimeType,size&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${tok}` } });
        if (!mr.ok) throw fail(404, 'The ERP cannot see that file. Share it with the ERP\'s service account as Viewer.');
        src = await mr.json();
        if (!TYPES[src.mimeType]) throw fail(400, 'That file is not a PDF, photo, Word or Excel file.');
        const fr = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fid)}?alt=media&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${tok}` } });
        if (!fr.ok) throw fail(502, 'Could not read the file from Drive.');
        const buf = Buffer.from(await fr.arrayBuffer()); size = buf.length;
        if (size > MAX) throw fail(400, 'That file is over 40 MB.');
        const url = await gd.startUpload({ name: dname(str(b.fileName, 160) || src.name), mime: src.mimeType, size, parent });
        let r = null; for (let i = 0; i < size; i += PART) r = await gd.putPart(url, buf.subarray(i, Math.min(size, i + PART)), i, size);
        if (!r || !r.done) throw fail(502, 'Google Drive did not finish the upload.');
        cp = { id: r.id };
      }
      const name = str(b.fileName, 160) || src.name;
      const row = await db.one(`insert into customer_docs (owner_kind, label, kind, title, file_name, mime, size, drive_file_id, received, status, uploaded_by, ready_at)
          values ('tax', $1, $2, $3, $4, $5, $6, $7, $6, 'ready', $8, now()) returning id`, [label, kind, title, name, src.mimeType, size, cp.id, u.id]);
      await audit.record(db.q, { user: u, action: 'add', entity: 'customer-doc', entityId: row.id, after: { label, kind, title, from: 'drive' } });
      return res.json({ ok: true, id: row.id });
    }
    if (b.action === 'remove') {
      const d = await docFor(u, intOr(b.docId));
      if (!canRemove(u, d.owner_kind)) throw fail(403, d.owner_kind === 'tax' ? 'Only Head Accounts, Management or the Admin can remove a filed return.' : d.owner_kind === 'tenant' ? 'Only Head Accounts or the Admin can remove a tenant document.' : 'Only Head CRM or the Admin can remove a buyer document.');
      const reason = str(b.reason, 300); if (!reason) throw fail(400, 'Say why it is being removed.');
      await db.q("update customer_docs set status = 'removed', removed_by = $2, removed_at = now(), remove_reason = $3 where id = $1", [d.id, u.id, reason]);
      await audit.record(db.q, { user: u, action: 'remove', entity: 'customer-doc', entityId: d.id, projectId: d.project_id || null, after: { label: d.label, kind: d.kind, reason } });
      return res.json({ ok: true });
    }
    throw fail(400, 'Unknown action.');
  },
});
