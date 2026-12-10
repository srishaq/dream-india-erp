// Logins: scrypt-hashed passwords, an HMAC-signed httpOnly session cookie, and a fresh read of
// the user on every request so disabling a login or resetting a password takes effect at once.
const crypto = require('crypto');
const db = require('./db');
const { ROLES, has } = require('./roles');

const COOKIE = 'erp_session';
// Staff stay signed in for 30 days on their own device, then give the password again (24 Nov 2026: Rafi Sir, "mobile
// logins are logged out in a day or so; ask the password after 30 days"). Was 12 hours. "Sign out all devices" still ends them.
const TTL = 30 * 86400;
// The Chairman's own logins stay signed in for 30 days on his devices (6 Nov 2026). Signing out, or a password change, still ends it.
const OWNER_USERS = ['rafi', 'ishaq'], OWNER_TTL = 30 * 86400;
// Admin can also let any login stay signed in for 30 days (Users → the login → "Stay signed in", 13 Nov 2026).
// Rafi Sir's own logins (admin + owner username): the only ones who can change a unit he has locked (10 Dec 2026)
const isOwner = (u) => !!(u && u.role === 'admin' && OWNER_USERS.includes(String(u.username || '').toLowerCase()));
const ttlFor = (u) => (u && ((u.role === 'admin' && OWNER_USERS.includes(String(u.username || '').toLowerCase())) || u.stay_signed_in) ? OWNER_TTL : TTL);

let secretCache = null, secretAt = 0; // re-read every minute, so a changed secret reaches every server copy
async function secret() {
  if (secretCache && Date.now() - secretAt < 60000) return secretCache;
  const row = await db.one("select value from settings where key = 'session_secret'");
  if (!row) throw new Error('session secret missing: run setup');
  secretCache = row.value; secretAt = Date.now();
  return secretCache;
}
// A new login-signing secret (once per tag): everyone signs in again; sign-in apps sealed with the old secret are
// re-sealed with the new one in the same transaction. 12 Nov 2026: backups up to then held the old secret.
async function rotateSecretOnce(tag) {
  const key = 'secret-rotated:' + tag;
  if (await db.one('select 1 as x from job_marks where key = $1', [key])) return { skipped: true };
  const fresh = crypto.randomBytes(48).toString('base64url');
  const n = await db.tx(async (t) => {
    if (await t.one('select 1 as x from job_marks where key = $1 for update', [key])) return null;
    const old = (await t.one("select value from settings where key = 'session_secret' for update")).value;
    const resealed = await require('./staff-otp').resealAll(t, old, fresh);
    await t.q("update settings set value = to_jsonb($1::text) where key = 'session_secret'", [fresh]);
    await t.q('insert into job_marks (key, info) values ($1, $2)', [key, { resealed }]);
    return resealed;
  });
  secretCache = null;
  if (n == null) return { skipped: true };
  await require('./audit').record(db.q, { user: null, action: 'session-secret-rotated', entity: 'settings', entityId: 'session_secret', note: `New login secret (${tag}); ${n} sign-in app(s) re-sealed; everyone signs in again.` }).catch(() => {});
  return { rotated: true, resealed: n };
}
const sign = async (v) => crypto.createHmac('sha256', await secret()).update(v).digest('base64url');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const norm = (u) => String(u || '').trim().toLowerCase();

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('base64url');
  return `scrypt$${salt}$${crypto.scryptSync(String(pw), salt, 32).toString('base64url')}`;
}
function verifyPassword(pw, stored) {
  const [alg, salt, hash] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !salt || !hash) { crypto.scryptSync('x', 'y', 32); return false; }
  return safeEq(crypto.scryptSync(String(pw || ''), salt, 32).toString('base64url'), hash);
}
const passwordProblem = (pw) => (String(pw || '').length < 10 ? 'Use at least 10 characters.' : null);
const USERNAME = /^[a-z0-9._@-]{3,60}$/;

function cookies(req) {
  const out = {};
  for (const p of String(req.headers.cookie || '').split(';')) { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); }
  return out;
}
const secure = (req) => (req.headers['x-forwarded-proto'] || '').includes('https') || process.env.VERCEL === '1';

async function issue(req, res, u) {
  if (u && u.stay_signed_in === undefined) u = { ...u, stay_signed_in: !!((await db.one('select stay_signed_in from users where id = $1', [u.id]).catch(() => null)) || {}).stay_signed_in };
  const ttl = ttlFor(u), exp = Math.floor(Date.now() / 1000) + ttl;
  const v = `${u.id}.${u.session_version}.${exp}`;
  res.setHeader('Set-Cookie', `${COOKIE}=${v}.${await sign(v)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ttl}${secure(req) ? '; Secure' : ''}`);
}
function clear(req, res) { // signing out of the ERP signs out of DreamComm on this browser too
  const sec = secure(req) ? '; Secure' : '';
  res.setHeader('Set-Cookie', [`${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${sec}`, `erp_chat=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${sec}`]);
}

async function loadUser(id) {
  const u = await db.one('select id, username, name, role, must_change, disabled, session_version, all_projects, totp_enabled_at, email is not null as has_email, extra_perms from users where id = $1', [id]).catch(async (e) => { if (!/extra_perms/.test(e.message)) throw e; return db.one('select id, username, name, role, must_change, disabled, session_version, all_projects, totp_enabled_at, email is not null as has_email from users where id = $1', [id]); });
  if (!u || u.disabled || !ROLES[u.role]) return null;
  u.projects = u.all_projects || u.role === 'admin'
    ? (await db.q('select id from projects where active order by id')).map((r) => r.id)
    : (await db.q('select project_id as id from user_projects where user_id = $1 order by project_id', [u.id])).map((r) => r.id);
  return u;
}

// The signed-in user, or null.
async function session(req) {
  const raw = cookies(req)[COOKIE];
  if (!raw) return null;
  const parts = raw.split('.');
  if (parts.length !== 4) return null;
  const [id, sv, exp, sig] = parts;
  if (!safeEq(await sign(`${id}.${sv}.${exp}`), sig) || +exp < Date.now() / 1000) return null;
  const u = await loadUser(+id);
  if (!u || String(u.session_version) !== sv) return null;
  return u;
}

// The break-glass path never asks for a sign-in code (lib/staff-otp.js), so the owner can never be locked out.
// Ten wrong passwords in 15 minutes locks that username for 15 minutes.
// Admin reset, switched on in Vercel only: ERP_ADMIN_RESET_USER and ERP_ADMIN_RESET_PASSWORD (at least 10 characters).
// Signing in once with exactly those sets that password on that login (or makes it an Admin login if it does not exist),
// asks for a new password straight away, and is then spent: the same value never works a second time.
async function adminReset(name, password) {
  const ru = norm(process.env.ERP_ADMIN_RESET_USER), rp = process.env.ERP_ADMIN_RESET_PASSWORD;
  if (!ru || !rp || rp.length < 10 || name !== ru || password !== rp) return null;
  const seal = crypto.createHash('sha256').update(ru + ':' + rp).digest('hex');
  const used = await db.one("select value from settings where key = 'admin_reset_used'");
  if (used && (used.value || []).includes(seal)) return null;
  const hash = hashPassword(rp);
  let u = await db.one('select id from users where username = $1', [ru]);
  if (u) await db.q("update users set password_hash = $2, must_change = true, disabled = false, role = case when role = 'admin' then role else 'admin' end, session_version = session_version + 1 where id = $1", [u.id, hash]);
  else u = await db.one("insert into users (username, name, role, password_hash, must_change, all_projects) values ($1, 'Syed Rafi Ishaq', 'admin', $2, true, true) returning id", [ru, hash]);
  await db.q("insert into settings (key, value) values ('admin_reset_used', $1) on conflict (key) do update set value = settings.value || excluded.value", [JSON.stringify([seal])]);
  await db.q('delete from login_failures where username = $1', [ru]);
  await db.q("insert into audit_log (user_id, action, entity, entity_id, note) values ($1, 'admin-reset', 'user', $2, 'Admin password reset from the Vercel settings (break-glass: signed in without a sign-in code)')", [u.id, String(u.id)]);
  await db.q('update staff_devices set revoked_at = now() where user_id = $1 and revoked_at is null', [u.id]).catch(() => {});
  return { user: await loadUser(u.id), reset: true };
}

// Wrong passwords are counted per username and per address: one address guessing many usernames is stopped too,
// and from the address the person usually signs in from, a username's lock does not lock its owner out.
const ipOf = (req) => String((req && req.headers && (req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0])) || (req && req.socket && req.socket.remoteAddress) || '').trim().slice(0, 64);
async function authenticate(username, password, req) {
  const name = norm(username), ip = ipOf(req), ipKey = ip ? 'ip:' + ip : null;
  const reset = await adminReset(name, String(password || '')).catch((e) => { console.error(e); return null; });
  if (reset) return reset;
  const f = await db.one(`select count(*) filter (where username = $1)::int as n, count(*) filter (where username = $2)::int as byip,
      count(*) filter (where username = $3)::int as here from login_failures where username in ($1, $2, $3) and at > now() - interval '15 minutes'`, [name, ipKey, ipKey ? name + '@' + ip : null]);
  if (f.byip >= 30) return { error: 'Too many wrong attempts from this connection. Try again in 15 minutes.' };
  if (f.here >= 10 || f.n >= 50) return { error: 'Too many wrong attempts. Try again in 15 minutes.' };
  const u = await db.one('select id, password_hash, disabled from users where username = $1', [name]);
  if (!u || u.disabled || !verifyPassword(password, u.password_hash)) {
    await db.q('insert into login_failures (username) select x from unnest($1::text[]) x where x is not null', [[name, ipKey, ipKey && name + '@' + ip]]);
    return { error: 'Wrong username or password.' };
  }
  await db.q("delete from login_failures where username = $1 or username like $2 or at < now() - interval '1 day'", [name, name.replace(/[%_\\]/g, '') + '@%']);
  return { user: await loadUser(u.id) };
}

function publicUser(u) {
  return { id: u.id, username: u.username, name: u.name, role: u.role, roleLabel: ROLES[u.role].label, perms: [...new Set([...ROLES[u.role].perms, ...require('./roles').extras(u)])], projects: u.projects, mustChange: u.must_change, hasApp: !!u.totp_enabled_at, hasEmail: !!u.has_email };
}

// For API routes: returns the user, or sends 401/403 and returns null.
async function guard(req, res, perm) {
  const u = await session(req);
  if (!u) { res.status(401).json({ error: 'Please sign in.' }); return null; }
  if (u.must_change && perm !== 'self') { res.status(403).json({ error: 'Set a new password first.', mustChange: true }); return null; }
  if (perm !== 'self' && await require('./nda').pending(u)) { res.status(403).json({ error: 'Please read and accept the confidentiality agreement first.', ndaRequired: true }); return null; }
  if (perm && perm !== 'self' && !has(u, perm)) { res.status(403).json({ error: 'Your role does not allow this.' }); return null; }
  const bk = require('./book');
  // the project on the picker: the login must have it, and the accounts books follow it
  const pj = bk.project();
  if (pj) {
    if (!u.projects.includes(pj)) { res.status(403).json({ error: 'You do not have access to that project.' }); return null; }
    const code = (await require('./db').one('select code from projects where id = $1', [pj]))?.code;
    bk.setProject(pj, bk.bookOfCode(code));
  }
  // the projects this request shows: the one on the picker, else every project of the login (u.projects stays the
  // full list, for the picker itself)
  u.here = pj ? [pj] : u.projects;
  // the books of a project only for those who work on it (28 Nov 2026): a request with no project on it fell back to
  // Signature's books, so an Aspire-only login could read them. A login without Dream Signature that sends no project
  // now gets the books of its own project instead.
  if (!pj && bk.cur() === 'signature' && u.projects.length) {
    const sig = await bk.projectId('signature');
    if (!u.projects.includes(sig)) {
      const mine = await require('./db').q('select code from projects where id = any($1::int[]) order by id', [u.projects]);
      const own = mine.map((r) => bk.bookOfCode(r.code)).find((b) => b !== 'signature');
      if (own) bk.setProject(null, own);
    }
  }
  if (bk.cur() !== 'signature') { // Dream Aspire's (and Legacy's) books: only for those who work on that project
    const pid = await bk.projectId();
    if (!pid || !u.projects.includes(pid)) { res.status(403).json({ error: `You do not have access to ${bk.info().label}.` }); return null; }
  }
  return u;
}
const inProject = (u, projectId) => u.projects.includes(+projectId);

// Dream Chat on a phone stays signed in for 30 days, like WhatsApp, but that sign-in opens Dream Chat only: it is a
// separate cookie that the rest of the ERP never accepts. Switching the login off or resetting its password ends it.
const CHAT_COOKIE = 'erp_chat', CHAT_TTL = 30 * 86400;
async function issueChat(req, res, u) {
  const exp = Math.floor(Date.now() / 1000) + CHAT_TTL;
  const v = `${u.id}.${u.session_version}.${exp}`;
  const sig = await sign('chat:' + v);
  res.setHeader('Set-Cookie', `${CHAT_COOKIE}=${v}.${sig}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${CHAT_TTL}${secure(req) ? '; Secure' : ''}`);
}
function clearChat(req, res) {
  res.setHeader('Set-Cookie', [`${CHAT_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure(req) ? '; Secure' : ''}`]);
}
async function chatSession(req) {
  const own = await session(req);
  if (own) return own;
  const raw = cookies(req)[CHAT_COOKIE];
  if (!raw) return null;
  const parts = raw.split('.');
  if (parts.length !== 4) return null;
  const [id, sv, exp, sig] = parts;
  if (!safeEq(await sign(`chat:${id}.${sv}.${exp}`), sig) || +exp < Date.now() / 1000) return null;
  const u = await loadUser(+id);
  if (!u || String(u.session_version) !== sv) return null;
  return u;
}
async function chatGuard(req, res) {
  const u = await chatSession(req);
  if (!u) { res.status(401).json({ error: 'Please sign in.' }); return null; }
  if (u.must_change) { res.status(403).json({ error: 'Set a new password first: open the ERP once on this phone and sign in there.', mustChange: true }); return null; }
  return u;
}

module.exports = { isOwner, rotateSecretOnce, loadUser, USERNAME, norm, hashPassword, verifyPassword, passwordProblem, issue, clear, session, authenticate, publicUser, guard, inProject, has, issueChat, clearChat, chatSession, chatGuard };
