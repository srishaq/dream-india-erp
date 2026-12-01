// Notices of default and intention to cancel, from the ageing report (lib/cancel-notice.js).
// GET ?project=ID → the latest notice of each flat. GET ?preview=BOOKING → the draft PDF (nothing saved).
// GET ?print=1,2,3 → the saved notices in one PDF with the registered-post address sheet.
// POST { action: 'send', bookingIds, email } → saves each notice, emails it from legal@ (unless email: false), logs it.
// Head CRM, Management and Admin send notices; anyone who sees the ledgers sees the report.
const auth = require('../lib/auth');
const db = require('../lib/db');
const { has } = require('../lib/roles');
const { needProject, bookingFor } = require('../lib/access');
const N = require('../lib/cancel-notice');
const mailer = require('../lib/mailer');
const { route, fail, intOr } = require('../lib/http');

const canSend = (u) => u.role === 'admin' || has(u, 'booking.approve') || has(u, 'cancellation.approve');
const ids = (v) => String(v || '').split(',').map((x) => intOr(x)).filter(Boolean).slice(0, 300);
function sendPdf(res, buf, name) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${name.replace(/[^A-Za-z0-9._-]+/g, '_')}"`);
  res.end(buf);
}

module.exports = route({
  GET: async (req, res) => {
    const u = await auth.guard(req, res); if (!u) return;
    if (!has(u, 'ledger.view')) throw fail(403, 'Your role does not allow this.');
    const q = req.query;
    if (q.preview) {
      const bk = await bookingFor(u, intOr(q.preview));
      return sendPdf(res, await N.preview(bk.id), `Notice draft ${bk.unit_no || bk.id}.pdf`);
    }
    if (q.print) {
      if (!canSend(u)) throw fail(403, 'Your role does not allow this.');
      const list = ids(q.print);
      const rows = await db.q('select distinct project_id from cancel_notices where id = any($1::int[])', [list]);
      for (const r of rows) needProject(u, r.project_id);
      return sendPdf(res, await N.printPdf(list), `Notices for registered post ${new Date().toISOString().slice(0, 10)}.pdf`);
    }
    if (q.mailcheck) { // signs in to the legal@ mailbox and logs out; sends nothing
      if (u.role !== 'admin') throw fail(403, 'Your role does not allow this.');
      const acct = q.mailcheck === 'main' ? undefined : 'legal';
      if (!mailer.configured(acct)) return res.json({ ok: false, error: 'Not configured' });
      try { await mailer.check(acct); return res.json({ ok: true, sender: mailer.sender(acct) }); }
      catch (e) { return res.json({ ok: false, error: String(e.message || e).slice(0, 300) }); }
    }
    const pid = intOr(q.project); needProject(u, pid);
    return res.json({ rows: await N.latest(pid), canSend: canSend(u), legal: mailer.sender('legal'), cureDays: N.CURE_DAYS });
  },
  POST: async (req, res, b) => {
    const u = await auth.guard(req, res); if (!u) return;
    if (b.action === 'send') {
      if (!canSend(u)) throw fail(403, 'Notices are sent by Head CRM or Management.');
      const list = (Array.isArray(b.bookingIds) ? b.bookingIds : []).map(intOr).filter(Boolean);
      if (!list.length) throw fail(400, 'Tick at least one flat.');
      if (list.length > 60) throw fail(400, 'Send at most 60 notices at a time.');
      for (const id of list) await bookingFor(u, id);
      const out = await N.send(u, list, { email: b.email !== false });
      return res.json({ ok: true, results: out });
    }
    throw fail(400, 'Unknown action.');
  },
});
