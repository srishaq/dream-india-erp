// Shared helpers for API routes. Every write must come from the ERP's own pages:
// JSON body and a same-origin request (blocks forms posted from other sites).
function body(req) {
  // req.body is parsed on first read and throws on a body that is not what its Content-Type says (12 Dec 2026: TallyPrime
  // posts XML; a wrong type made the server fail before the handler ran)
  let b; try { b = req.body; } catch { return {}; }
  if (Buffer.isBuffer(b)) b = b.toString('utf8');
  if (typeof b === 'string') { try { b = JSON.parse(b || '{}'); } catch { b = {}; } }
  return b && typeof b === 'object' && !Array.isArray(b) ? b : {};
}
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return (req.headers['sec-fetch-site'] || 'same-origin') === 'same-origin';
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}
// Wraps a handler: no caching, method and origin checks, readable errors.
function route(handlers) {
  const handle = async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    // partners.dreamindiarealty.com is the channel partners' own site: only the partner portal's API answers there
    if (/^partners\./i.test(String(req.headers.host || '')) && !/^\/api\/cp-portal(\?|$)/.test(String(req.url || ''))) return res.status(404).json({ error: 'Not found.' });
    const h = handlers[req.method];
    if (!h) return res.status(405).json({ error: 'Method not allowed' });
    // TallyPrime's "Sync with ERP" posts from the Tally server with the link key, not from a browser
    const tallyPost = /^\/api\/tally(\?|$)/.test(req.url || '');
    if (req.method !== 'GET' && !tallyPost && !sameOrigin(req)) return res.status(403).json({ error: 'Request not allowed.' });
    try {
      const book = require('./book');
      return await book.run(book.fromReq(req), () => h(req, res, body(req)), book.projectFromReq(req));
    } catch (e) {
      if (e.code === 'NO_DB') return res.status(503).json({ error: 'The database is not connected yet.', setup: 'no-db' });
      if (e.code === '23505') return res.status(409).json({ error: 'That already exists.', detail: e.constraint });
      if (e.code === '23503') return res.status(409).json({ error: 'That is still in use, or refers to something that does not exist.' });
      if (e.code === '23514') return res.status(400).json({ error: 'A value is out of range.', detail: e.constraint });
      if (e.status) return res.status(e.status).json({ ...(e.extra && typeof e.extra === 'object' ? e.extra : {}), error: e.message, ...(e.duplicate ? { duplicate: e.duplicate } : {}), ...(e.blocked ? { blocked: true } : {}) });
      console.error(e);
      await require('./watchdog').serverError(req, e); // emailed to the Admin by the watchdog
      return res.status(500).json({ error: 'Something went wrong on the server.' });
    }
  };
  // Server-Timing on every answer, and a line in the Vercel logs for a slow one (lib/timing.js, from Zuri)
  return (req, res) => require('./timing').track(req, res, () => handle(req, res));
}
const fail = (status, message) => Object.assign(new Error(message), { status });
const str = (v, max = 200) => (v == null ? '' : String(v).trim().slice(0, max));
const intOr = (v, d = null) => (v === '' || v == null || !Number.isFinite(+v) ? d : Math.trunc(+v));

module.exports = { route, fail, str, intOr };
