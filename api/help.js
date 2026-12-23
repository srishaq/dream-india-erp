// The Help page (Rafi Sir, 19 Dec 2026: "these queries are taking so much of my time"). Staff ask how to do something and
// get an answer from the ERP's own rules (lib/help-guide.js, with Claude when ANTHROPIC_API_KEY is set); a real problem
// is reported here with a screenshot instead of on WhatsApp, and the morning check works through the open ones.
//   POST {action:'ask', question, image?}       → { answer }
//   POST {action:'report', text, page?, image?} → { ok, id }
//   GET                                          → my reports (everyone) / all open reports (?all=1, admin or Head Accounts)
//   POST {action:'close', id, note}             → admin / Head Accounts: mark fixed or answered
const db = require('../lib/db');
const auth = require('../lib/auth');
const audit = require('../lib/audit');
const { has } = require('../lib/roles');
const GUIDE = require('../lib/help-guide');
const { route, fail, str, intOr } = require('../lib/http');

const IMG = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/;
const imageOf = (v) => { if (!v) return null; const m = IMG.exec(String(v)); if (!m) throw fail(400, 'The screenshot must be a picture (PNG or JPG).'); if (m[2].length > 4.2e6) throw fail(400, 'The screenshot is too large.'); return { type: m[1] === 'jpg' ? 'jpeg' : m[1], data: m[2] }; };
const canAll = (u) => u.role === 'admin' || has(u, 'accounts.manage');

async function answer(u, question, image) {
  if (!process.env.ANTHROPIC_API_KEY) return 'The assistant is not switched on yet. Please use "Report a problem" below.';
  const system = `You answer staff questions about Dream India's ERP, for a Mumbai real estate developer. Use only the guide below; it is the company's rule book.
Answer in short, plain English: what to do, step by step if needed, in at most 8 short lines. No jargon, no markdown headings, no asterisks.
If the guide does not cover the question, or it looks like something is broken (an error that should not happen, a wrong number, an entry missing in Tally), say so in one line and tell them to press "Report a problem" with a screenshot. Never tell them to message Rafi Sir. Never tell them to type anything into Tally by hand.
The person asking: ${u.name || u.username}, role ${u.role}.

GUIDE:
${GUIDE}`;
  const content = [];
  if (image) content.push({ type: 'image', source: { type: 'base64', media_type: `image/${image.type}`, data: image.data } });
  content.push({ type: 'text', text: question });
  // the Help model, then the ERP's everyday model if that one is refused (23 Dec 2026: every question failed)
  let last = '';
  for (const model of [...new Set([process.env.HELP_MODEL || 'claude-sonnet-5-5', process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5'])]) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: 700, system, messages: [{ role: 'user', content }] }),
      signal: AbortSignal.timeout(50000),
    }).catch((e) => ({ ok: false, status: 0, json: async () => ({ error: { message: e.message } }) }));
    const j = await r.json().catch(() => ({}));
    if (r.ok) return (j.content || []).map((c) => c.text || '').join('').trim();
    last = `${model}: ${r.status} ${(j.error && (j.error.type || '') + ' ' + (j.error.message || '')) || ''}`.slice(0, 300);
    console.error('help ask failed', last);
  }
  throw Object.assign(fail(502, 'The assistant could not answer just now. Your question has been saved for Rafi Sir. Please also use "Report a problem" if it is urgent.'), { detail: last });
}
async function unused() {
  const j = {};
  return (j.content || []).map((c) => c.text || '').join('').trim();
}

module.exports = route({
  GET: async (req, res) => {
    const u = await auth.guard(req, res, null); if (!u) return;
    // what everyone asked the Help assistant, with its answers (23 Dec 2026: Rafi Sir could not see the staff's queries)
    if (req.query.asks === '1') {
      if (!canAll(u)) throw fail(403, 'Your role does not allow this.');
      return res.json({ rows: await db.q(`select a.id, a.at as created_at, a.question, a.answer, us.name as by_name, us.username from help_asks a left join users us on us.id = a.user_id
          order by a.id desc limit 150`) });
    }
    if (req.query.count === '1') {
      if (!canAll(u)) return res.json({ open: 0, asksToday: 0 });
      const c = await db.one(`select (select count(*)::int from help_reports where status = 'open') as open,
          (select count(*)::int from help_asks where at >= now() - interval '24 hours') as "asksToday"`);
      return res.json(c);
    }
    const closed = req.query.closed === '1' && canAll(u);
    if (closed) return res.json({ rows: await db.q(`select h.id, h.created_at, h.text, h.page, h.status, h.note, h.closed_at, (h.image is not null) as has_image, us.name as by_name, us.username
        from help_reports h left join users us on us.id = h.user_id where h.status <> 'open' order by h.id desc limit 50`), canAll: true });
    const all = req.query.all === '1' && canAll(u);
    const rows = await db.q(`select h.id, h.created_at, h.text, h.page, h.status, h.note, h.closed_at, (h.image is not null) as has_image, us.name as by_name, us.username
        from help_reports h left join users us on us.id = h.user_id
        where ${all ? "h.status = 'open'" : 'h.user_id = $1'} order by h.id desc limit 200`, all ? [] : [u.id]);
    if (req.query.image) {
      const r = await db.one('select user_id, image from help_reports where id = $1', [intOr(req.query.image)]);
      if (!r || (r.user_id !== u.id && !canAll(u))) throw fail(404, 'Not found.');
      return res.json({ image: r.image });
    }
    return res.json({ rows, canAll: canAll(u) });
  },
  POST: async (req, res, b) => {
    const u = await auth.guard(req, res, null); if (!u) return;
    if (b.action === 'ask') {
      const q = str(b.question, 2000); if (!q) throw fail(400, 'Type your question.');
      let a;
      try { a = await answer(u, q, imageOf(b.image)); }
      catch (e) { await db.q('insert into help_asks (user_id, question, answer) values ($1, $2, $3)', [u.id, q, `(not answered: the assistant failed${e.detail ? ' - ' + e.detail : ''})`]).catch(() => null); throw e; }
      await db.q('insert into help_asks (user_id, question, answer) values ($1, $2, $3)', [u.id, q, a]).catch(() => null);
      return res.json({ answer: a });
    }
    if (b.action === 'report') {
      const text = str(b.text, 3000); if (!text) throw fail(400, 'Say what the problem is.');
      const img = imageOf(b.image);
      const r = await db.one('insert into help_reports (user_id, text, page, image) values ($1, $2, $3, $4) returning id', [u.id, text, str(b.page, 300) || null, img ? `data:image/${img.type};base64,${img.data}` : null]);
      await audit.record(db.q, { user: u, action: 'report', entity: 'help', entityId: r.id, after: { text } });
      return res.json({ ok: true, id: r.id });
    }
    if (b.action === 'close') {
      if (!canAll(u)) throw fail(403, 'Only Admin or Head Accounts closes a report.');
      const id = intOr(b.id), note = str(b.note, 1000) || null;
      await db.q("update help_reports set status = 'closed', note = $2, closed_at = now(), closed_by = $3 where id = $1", [id, note, u.id]);
      await audit.record(db.q, { user: u, action: 'close', entity: 'help', entityId: id, after: { note } });
      return res.json({ ok: true });
    }
    throw fail(400, 'Unknown action.');
  },
});
