// The Claude link's sign-in (Rafi Sir, 12 Dec 2026): OAuth 2.1 with PKCE, as Claude's custom connectors expect.
// Claude registers itself (only with its own callback address), sends the owner to /oauth/mcp/authorize, where he signs
// in with his ERP username, password and sign-in code (or is already signed in to the ERP in that browser) and presses
// Allow. Claude then gets a 1-hour access token and a 30-day refresh token (a new one each time it is used).
// Only token hashes are kept. Everything ends when the login's session ends (password change, "Sign out all devices",
// disabling the login), and only the owner's own Admin logins (auth.isOwner) or those named in MCP_USERS may connect.
const crypto = require('crypto');
const db = require('./db');
const auth = require('./auth');

const ACCESS_TTL = 3600, REFRESH_TTL = 30 * 86400, CODE_TTL = 300, ALLOW_TTL = 600;
const SCOPE = 'erp.read';
// where Claude's apps come back after sign-in (claude.ai on the web, the desktop and phone apps). Nothing else is accepted.
const REDIRECTS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
const redirectsAllowed = () => [...REDIRECTS, ...String(process.env.MCP_EXTRA_REDIRECTS || '').split(',').map((x) => x.trim()).filter(Boolean)];

const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const token = (prefix) => prefix + crypto.randomBytes(32).toString('base64url');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const err = (status, error, description) => Object.assign(new Error(description || error), { status, oauth: error });

function base(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  return `${local ? 'http' : 'https'}://${host}`;
}
const resourceOf = (req) => base(req) + '/api/mcp';

// who may connect: Rafi Sir's own Admin logins, plus anyone named in MCP_USERS (comma-separated usernames)
function allowedUser(u) {
  if (!u || u.disabled) return false;
  const extra = String(process.env.MCP_USERS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  return auth.isOwner(u) || extra.includes(String(u.username || '').toLowerCase());
}

// ---------- discovery ----------
const resourceMeta = (req) => ({ resource: resourceOf(req), authorization_servers: [base(req)], scopes_supported: [SCOPE], bearer_methods_supported: ['header'], resource_name: 'Dream India ERP (read only)' });
const serverMeta = (req) => {
  const b = base(req);
  return { issuer: b, authorization_endpoint: b + '/oauth/mcp/authorize', token_endpoint: b + '/oauth/mcp/token', registration_endpoint: b + '/oauth/mcp/register',
    response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'], scopes_supported: [SCOPE, 'offline_access'], authorization_response_iss_parameter_supported: true };
};

// ---------- client registration (RFC 7591) ----------
async function register(req, b) {
  const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.map(String) : [];
  const ok = redirectsAllowed();
  if (!uris.length || uris.some((u) => !ok.includes(u))) throw err(400, 'invalid_redirect_uri', 'Only Claude\'s own sign-in callback address can be registered.');
  const recent = await db.one("select count(*)::int as n from mcp_clients where created_at > now() - interval '1 hour'");
  if (recent.n >= 30) throw err(429, 'temporarily_unavailable', 'Too many registrations. Try again later.');
  const id = 'erpc_' + crypto.randomBytes(16).toString('base64url'), name = String(b.client_name || 'Claude').slice(0, 80);
  await db.q('insert into mcp_clients (client_id, name, redirect_uris) values ($1, $2, $3)', [id, name, uris]);
  return { client_id: id, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: name, redirect_uris: uris, token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: SCOPE };
}

// ---------- the sign-in page ----------
const P = ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'];
const pick = (o) => Object.fromEntries(P.map((k) => [k, o[k] == null ? '' : String(o[k]).slice(0, 2000)]));
const hidden = (p) => P.map((k) => `<input type="hidden" name="${k}" value="${esc(p[k])}">`).join('');
const qs = (o) => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');

function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)} · Dream India ERP</title><style>
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;background:#f4f1ec;color:#222;margin:0;padding:24px}
.card{max-width:420px;margin:40px auto;background:#fff;border-radius:14px;padding:28px;box-shadow:0 2px 14px rgba(0,0,0,.08)}
h1{font-size:20px;margin:0 0 6px}p{line-height:1.5;margin:10px 0}.muted{color:#666;font-size:14px}.bad{color:#a40000;background:#fdecec;padding:10px;border-radius:8px}
label{display:block;font-size:14px;margin:14px 0 4px}input[type=text],input[type=password]{width:100%;box-sizing:border-box;padding:11px;border:1px solid #ccc;border-radius:8px;font-size:16px}
button,.btn{display:inline-block;margin-top:18px;padding:12px 18px;border:0;border-radius:8px;background:#7a1f2b;color:#fff;font-size:16px;text-decoration:none;cursor:pointer}
.btn.plain{background:#eee;color:#333;margin-left:8px}ul{padding-left:20px;line-height:1.6}
</style></head><body><div class="card"><h1>${esc(title)}</h1>${body}</div></body></html>`;
}
const loginForm = (p, error, note) => page('Connect Claude to the ERP', `
<p>Sign in with your ERP login to let Claude read the ERP's figures.</p>${note ? `<p class="muted">${esc(note)}</p>` : ''}${error ? `<p class="bad">${esc(error)}</p>` : ''}
<form method="post" action="/oauth/mcp/authorize">${hidden(p)}<input type="hidden" name="step" value="password">
<label>Username</label><input type="text" name="username" autocomplete="username" autocapitalize="none" required>
<label>Password</label><input type="password" name="password" autocomplete="current-password" required>
<button type="submit">Next</button></form>`);
const codeForm = (p, tok, how, error) => page('Enter your sign-in code', `
<p>${esc(how)}</p>${error ? `<p class="bad">${esc(error)}</p>` : ''}
<form method="post" action="/oauth/mcp/authorize">${hidden(p)}<input type="hidden" name="step" value="code"><input type="hidden" name="token" value="${esc(tok)}">
<label>Code</label><input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required>
<button type="submit">Next</button></form>`);
const errorPage = (msg) => page('Cannot connect', `<p class="bad">${esc(msg)}</p><p class="muted">Close this window and try connecting again from Claude.</p>`);

async function secret() { return (await db.one("select value from settings where key = 'session_secret'")).value; }
async function allowSig(u, p, exp) {
  const v = ['mcp-allow', u.id, u.session_version, exp, ...P.map((k) => p[k])].join('\n');
  return crypto.createHmac('sha256', await secret()).update(v).digest('base64url');
}
async function consent(p, u) {
  const exp = Math.floor(Date.now() / 1000) + ALLOW_TTL;
  const sig = await allowSig(u, p, exp);
  const allow = '/oauth/mcp/authorize?' + qs({ ...p, allow: '1', uid: u.id, exp, sig });
  const deny = '/oauth/mcp/authorize?' + qs({ ...p, deny: '1' });
  return page('Allow Claude to read the ERP?', `
<p>Signed in as <b>${esc(u.name || u.username)}</b>.</p>
<p>Claude will be able to <b>read</b>:</p>
<ul><li>dues, demands and receipts by project, wing and flat</li><li>overdue buyers</li><li>bank balances and the Management dashboard figures</li><li>whether the ERP's daily jobs and backups ran</li></ul>
<p class="muted">Read only: Claude cannot change, approve, send or pay anything. Buyers' phone numbers, emails, PAN and Aadhaar are not shared. You can stop it any time with "Sign out all devices" or a password change.</p>
<a class="btn" href="${esc(allow)}">Allow</a><a class="btn plain" href="${esc(deny)}">Cancel</a>`);
}

function redirectWith(res, p, params, req) {
  const u = new URL(p.redirect_uri);
  for (const [k, v] of Object.entries({ ...params, state: p.state || undefined, iss: base(req) })) if (v != null && v !== '') u.searchParams.set(k, v);
  res.statusCode = 302; res.setHeader('Location', u.toString()); res.end();
}
const html = (res, status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(body); };

async function newGrant(kind, g, ttl) {
  const t = token(kind === 'code' ? 'erpcode_' : kind === 'access' ? 'erpat_' : 'erprt_');
  await db.q(`insert into mcp_grants (kind, token_hash, family, user_id, session_version, client_id, redirect_uri, code_challenge, resource, scope, expires_at)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now() + make_interval(secs => $11))`,
  [kind, sha(t), g.family, g.user_id, g.session_version, g.client_id, g.redirect_uri || null, g.code_challenge || null, g.resource || null, SCOPE, ttl]);
  return t;
}

// GET (first visit, Allow, Cancel) and POST (password, then the code) on /oauth/mcp/authorize
async function authorize(req, res, b) {
  const src = req.method === 'POST' ? b : (req.query || {});
  const p = pick(src);
  const client = p.client_id ? await db.one('select client_id, redirect_uris from mcp_clients where client_id = $1', [p.client_id]) : null;
  const uris = client ? (Array.isArray(client.redirect_uris) ? client.redirect_uris : String(client.redirect_uris).replace(/^\{|\}$/g, '').split(',').map((x) => x.replace(/^"|"$/g, ''))) : [];
  if (!client || !uris.includes(p.redirect_uri) || !redirectsAllowed().includes(p.redirect_uri)) return html(res, 400, errorPage('This sign-in request is not from a known Claude connection.'));
  if (p.response_type !== 'code') return redirectWith(res, p, { error: 'unsupported_response_type' }, req);
  if (!p.code_challenge || p.code_challenge_method !== 'S256') return redirectWith(res, p, { error: 'invalid_request', error_description: 'PKCE with S256 is required.' }, req);
  if (p.resource && p.resource.replace(/\/$/, '') !== resourceOf(req)) return redirectWith(res, p, { error: 'invalid_target' }, req);
  if (src.deny === '1') return redirectWith(res, p, { error: 'access_denied' }, req);

  if (req.method === 'GET' && src.allow === '1') {
    const exp = +src.exp || 0;
    const u = await auth.loadUser(+src.uid || 0);
    if (!u || exp < Date.now() / 1000 || !safeEq(await allowSig(u, p, exp), String(src.sig || ''))) return html(res, 400, errorPage('This approval has expired. Please start again from Claude.'));
    if (!allowedUser(u) || u.must_change) return html(res, 403, errorPage('This login cannot connect Claude to the ERP.'));
    const code = await newGrant('code', { family: crypto.randomBytes(16).toString('hex'), user_id: u.id, session_version: u.session_version, client_id: p.client_id, redirect_uri: p.redirect_uri, code_challenge: p.code_challenge, resource: resourceOf(req) }, CODE_TTL);
    await require('./audit').record(db.q, { user: u, action: 'claude-link-allow', entity: 'user', entityId: u.id, note: 'Allowed Claude to read the ERP (read-only link)' });
    return redirectWith(res, p, { code }, req);
  }

  if (req.method === 'GET') {
    const u = await auth.session(req).catch(() => null);
    if (u && allowedUser(u) && !u.must_change) return html(res, 200, await consent(p, u));
    return html(res, 200, loginForm(p, null, u ? `You are signed in to the ERP as ${u.name || u.username}, which cannot connect Claude. Sign in with your own login.` : null));
  }

  // POST: the sign-in form on this page (no ERP session cookie is set by it)
  const origin = req.headers.origin;
  if (origin && origin !== base(req)) return html(res, 403, errorPage('Request not allowed.'));
  const OTP = require('./staff-otp');
  if (src.step === 'password') {
    const r = await auth.authenticate(src.username, src.password, req);
    if (r.error) return html(res, 200, loginForm(p, r.error));
    if (r.reset || !allowedUser(r.user)) return html(res, 200, loginForm(p, 'This login cannot connect Claude to the ERP.'));
    if (r.user.must_change) return html(res, 200, loginForm(p, 'Set a new password in the ERP first, then connect again.'));
    let o;
    try { o = await OTP.start(r.user, req, 'erp'); } catch (e) { return html(res, 200, loginForm(p, e.message)); }
    if (o.skip || !o.token || o.method === 'add-email') return html(res, 200, loginForm(p, 'Your login has no sign-in code set up. Set up the sign-in app (or an email) in the ERP first.'));
    return html(res, 200, codeForm(p, o.token, o.method === 'app' ? 'Enter the 6-digit code from your sign-in app.' : `We sent a 6-digit code to ${o.sentTo || 'you'}.`));
  }
  if (src.step === 'code') {
    let u;
    try { u = await OTP.afterCode(req, res, { token: String(src.token || ''), code: String(src.code || '').trim() }, 'erp', async () => {}); }
    catch (e) { return html(res, 200, e.extra && e.extra.restart ? loginForm(p, e.message) : codeForm(p, String(src.token || ''), 'Enter the code again.', e.message)); }
    if (!allowedUser(u)) return html(res, 200, loginForm(p, 'This login cannot connect Claude to the ERP.'));
    return html(res, 200, await consent(p, u));
  }
  return html(res, 400, errorPage('Unknown step.'));
}

// ---------- tokens ----------
const pkceOk = (verifier, challenge) => !!verifier && /^[A-Za-z0-9._~-]{43,128}$/.test(verifier) && safeEq(crypto.createHash('sha256').update(verifier).digest('base64url'), challenge);
async function userFor(g) {
  const u = await auth.loadUser(g.user_id);
  return u && String(u.session_version) === String(g.session_version) && allowedUser(u) && !u.must_change ? u : null;
}
async function pair(g, req) {
  const access = await newGrant('access', g, ACCESS_TTL);
  const refresh = await newGrant('refresh', g, REFRESH_TTL);
  db.q("delete from mcp_grants where expires_at < now() - interval '7 days'").catch(() => {});
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL, refresh_token: refresh, scope: SCOPE };
}
const revokeFamily = (family) => db.q('update mcp_grants set revoked_at = now() where family = $1 and revoked_at is null', [family]);

async function tokenEndpoint(req, b) {
  const kind = b.grant_type === 'authorization_code' ? 'code' : b.grant_type === 'refresh_token' ? 'refresh' : null;
  if (!kind) throw err(400, 'unsupported_grant_type');
  const presented = String((kind === 'code' ? b.code : b.refresh_token) || '');
  if (!presented) throw err(400, 'invalid_request', 'Missing ' + (kind === 'code' ? 'code' : 'refresh_token'));
  const g = await db.one('select * from mcp_grants where token_hash = $1 and kind = $2', [sha(presented), kind]);
  if (!g) throw err(400, 'invalid_grant');
  // a code or refresh token used twice: someone may have copied it, so the whole connection is ended
  const spent = await db.one('update mcp_grants set used_at = now() where id = $1 and used_at is null and revoked_at is null and expires_at > now() returning id', [g.id]);
  if (!spent) { if (g.used_at) await revokeFamily(g.family); throw err(400, 'invalid_grant'); }
  if (!b.client_id || b.client_id !== g.client_id) { await revokeFamily(g.family); throw err(400, 'invalid_grant', 'Wrong client.'); }
  if (kind === 'code') {
    if (String(b.redirect_uri || '') !== g.redirect_uri) throw err(400, 'invalid_grant', 'Wrong redirect_uri.');
    if (!pkceOk(String(b.code_verifier || ''), g.code_challenge)) throw err(400, 'invalid_grant', 'PKCE check failed.');
  }
  if (b.resource && String(b.resource).replace(/\/$/, '') !== resourceOf(req)) throw err(400, 'invalid_target');
  if (!(await userFor(g))) { await revokeFamily(g.family); throw err(400, 'invalid_grant', 'The ERP login is no longer signed in.'); }
  return pair(g, req);
}

// the signed-in owner behind a Bearer token, or null
async function bearer(req) {
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(\S+)$/i);
  if (!m) return null;
  const g = await db.one("select * from mcp_grants where token_hash = $1 and kind = 'access' and revoked_at is null and expires_at > now()", [sha(m[1])]);
  if (!g || (g.resource && g.resource !== resourceOf(req))) return null;
  const u = await userFor(g);
  return u ? { user: u, family: g.family } : null;
}

// 30 questions a minute and 1,500 a day per connection
async function overLimit(family) {
  const r = await db.one("select count(*) filter (where at > now() - interval '1 minute')::int as m, count(*)::int as d from mcp_calls where family = $1 and at > now() - interval '1 day'", [family]);
  return r.m >= 30 || r.d >= 1500;
}
const logCall = (u, family, tool, args, ok, ms) => db.q('insert into mcp_calls (user_id, family, tool, args, ok, ms) values ($1, $2, $3, $4, $5, $6)', [u.id, family, tool, JSON.stringify(args || {}).length > 2000 ? JSON.stringify({ cut: JSON.stringify(args).slice(0, 1900) }) : JSON.stringify(args || {}), ok, ms]).catch(() => {});

module.exports = { base, resourceOf, resourceMeta, serverMeta, register, authorize, tokenEndpoint, bearer, overLimit, logCall, allowedUser, REDIRECTS, sha };
