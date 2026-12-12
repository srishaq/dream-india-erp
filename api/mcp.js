// The Claude link (Rafi Sir, 12 Dec 2026): a private, read-only MCP server so Claude can answer questions from the
// ERP's data, added in Claude as a custom connector with the address https://erp.dreamindiarealty.com/api/mcp.
//   POST /api/mcp                                   MCP (Streamable HTTP, plain JSON answers), needs a Bearer token
//   /.well-known/oauth-protected-resource[/api/mcp] → ?meta=resource     (vercel.json rewrites)
//   /.well-known/oauth-authorization-server         → ?meta=as
//   /oauth/mcp/register | authorize | token         → ?oauth=…            sign-in: lib/mcp-auth.js
// The questions it can answer and the read-only rule: lib/mcp-tools.js.
const A = require('../lib/mcp-auth');
const T = require('../lib/mcp-tools');

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const INSTRUCTIONS = 'Dream India ERP, read only. Money is in Indian rupees (whole rupees). Dates are IST. Projects: Dream Signature (A Wing, B Wing) is the default; '
  + 'call erp_projects if unsure. "Pending" or "balance due" means balance_due_total (AV + GST still to come on demands raised). Nothing here can change the ERP.';

function parseBody(req) {
  let b; try { b = req.body; } catch { return {}; }
  if (Buffer.isBuffer(b)) b = b.toString('utf8');
  if (typeof b === 'string') {
    if (/application\/x-www-form-urlencoded/i.test(req.headers['content-type'] || '')) return Object.fromEntries(new URLSearchParams(b));
    try { return JSON.parse(b || '{}'); } catch { return null; }
  }
  return b == null ? {} : b;
}
const json = (res, status, body, headers = {}) => {
  res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(body === undefined ? '' : JSON.stringify(body));
};
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
// a browser page on another site must not reach the link (DNS rebinding); Claude's servers send no Origin
const originOk = (req, base) => { const o = req.headers.origin; return !o || o === base || /^https:\/\/([a-z0-9-]+\.)*claude\.(ai|com)$/i.test(o); };

async function rpc(msg, who) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(msg && msg.id, -32600, 'Invalid request');
  const isNote = msg.id === undefined || msg.id === null;
  const ok = (result) => (isNote ? null : { jsonrpc: '2.0', id: msg.id, result });
  const p = msg.params || {};
  switch (msg.method) {
    case 'initialize': {
      const v = VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : VERSIONS[1];
      return ok({ protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'dream-india-erp', title: 'Dream India ERP', version: '1.0.0' }, instructions: INSTRUCTIONS });
    }
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: T.list() });
    case 'tools/call': {
      const name = String(p.name || '');
      if (await A.overLimit(who.family)) return ok({ content: [{ type: 'text', text: 'Too many questions in a short time. Wait a minute and ask again.' }], isError: true });
      const t0 = Date.now();
      const r = await T.call(who.user, name, p.arguments);
      if (r.unknown) return isNote ? null : rpcError(msg.id, -32602, 'Unknown tool: ' + name);
      await A.logCall(who.user, who.family, name, p.arguments, !r.error, Date.now() - t0);
      if (r.error) return ok({ content: [{ type: 'text', text: r.error }], isError: true });
      return ok({ content: [{ type: 'text', text: JSON.stringify(r.result) }], structuredContent: r.result });
    }
    default:
      if (msg.method.startsWith('notifications/')) return null;
      if (msg.method === 'resources/list') return ok({ resources: [] });
      if (msg.method === 'prompts/list') return ok({ prompts: [] });
      return isNote ? null : rpcError(msg.id, -32601, 'Method not found: ' + msg.method);
  }
}

async function handle(req, res) {
  const q = req.query || {};
  const base = A.base(req);
  if (/^partners\./i.test(String(req.headers.host || ''))) return json(res, 404, { error: 'Not found.' });

  if (q.meta === 'resource') return json(res, 200, A.resourceMeta(req), { 'Access-Control-Allow-Origin': '*' });
  if (q.meta === 'as') return json(res, 200, A.serverMeta(req), { 'Access-Control-Allow-Origin': '*' });

  if (q.oauth) {
    const b = parseBody(req) || {};
    try {
      if (q.oauth === 'authorize') { if (!['GET', 'POST'].includes(req.method)) return json(res, 405, { error: 'Method not allowed' }); return await A.authorize(req, res, b); }
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' }, { Allow: 'POST' });
      if (q.oauth === 'register') return json(res, 201, await A.register(req, b));
      if (q.oauth === 'token') return json(res, 200, await A.tokenEndpoint(req, b), { Pragma: 'no-cache' });
      return json(res, 404, { error: 'Not found.' });
    } catch (e) {
      if (e.oauth) return json(res, e.status || 400, { error: e.oauth, ...(e.message && e.message !== e.oauth ? { error_description: e.message } : {}) });
      throw e;
    }
  }

  // the MCP endpoint itself
  if (!originOk(req, base)) return json(res, 403, { error: 'Request not allowed.' });
  if (req.method === 'GET' || req.method === 'DELETE') return json(res, 405, { error: 'Method not allowed' }, { Allow: 'POST' });
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' }, { Allow: 'POST' });
  const who = await A.bearer(req);
  if (!who) return json(res, 401, { error: 'invalid_token', error_description: 'Sign in through Claude to use the ERP link.' },
    { 'WWW-Authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/api/mcp", scope="erp.read"` });
  const body = parseBody(req);
  if (body == null) return json(res, 400, rpcError(null, -32700, 'Parse error'));
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => rpc(m, who)))).filter(Boolean);
    return out.length ? json(res, 200, out) : json(res, 202);
  }
  const out = await rpc(body, who);
  return out ? json(res, 200, out) : json(res, 202);
}

module.exports = (req, res) => require('../lib/timing').track(req, res, async () => {
  try { return await handle(req, res); }
  catch (e) {
    if (e.code === 'NO_DB') return json(res, 503, { error: 'The database is not connected yet.' });
    console.error('mcp', e);
    await require('../lib/watchdog').serverError(req, e);
    return json(res, 500, { error: 'Something went wrong on the server.' });
  }
});
