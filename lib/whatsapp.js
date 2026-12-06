// WhatsApp Business, through Click Connect (Click Connect Media, our WhatsApp provider) or Meta's Cloud API directly.
// Click Connect (used when CCM_API_KEY is set in Vercel):
//   CCM_API_KEY   the API key from the Click Connect panel (typed into Vercel by the Admin, never into the ERP)
//   CCM_SENDER    the business WhatsApp number, e.g. 9198XXXXXXXX
//   Templates are sent by their Click Connect template ID (Letter settings), with the {{1}}, {{2}}… values.
//   Webhook (Click Connect → ERP): set from Set-up → Inbox ("Connect the WhatsApp webhook"); the address carries
//   a secret key worked out from the API key, because Click Connect does not sign its calls.
// Meta directly (when CCM_API_KEY is not set, or WHATSAPP_PROVIDER=meta): WHATSAPP_TOKEN (a system user's permanent
//   token from the Dream India Group portfolio), WHATSAPP_PHONE_ID, WHATSAPP_WABA_ID (for the template list),
//   WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET (the Dream India ERP Meta app's secret, to check Meta's signature).
//   WHATSAPP_PROVIDER=meta switches the ERP to Meta even while the Click Connect keys are still in Vercel, so the
//   move off Click Connect is one setting, and switching back is removing it. See WHATSAPP-META.md.
// A free-text message can be sent only within 24 hours of the buyer's last message; outside that window WhatsApp
// allows only an approved template.
const crypto = require('crypto');
const db = require('./db');
const comms = require('./comms');

const API = () => process.env.WHATSAPP_API || 'https://graph.facebook.com/v21.0';
// Click Connect's API host: the one in their Dream India API sheet first, then the one in their general documentation.
const CCM_HOSTS = () => (process.env.CCM_API ? [process.env.CCM_API] : ['https://api.clickconnectmedia.in', 'https://app.clickconnectmedia.in']).map((h) => h.replace(/\/+$/, ''));
let ccmHost = null; // the host that last answered
const forceMeta = () => String(process.env.WHATSAPP_PROVIDER || '').toLowerCase() === 'meta';
const meta = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID);
const ccm = () => !!(process.env.CCM_API_KEY && process.env.CCM_SENDER) && !(forceMeta() && meta());
const configured = () => ccm() || meta();
const provider = () => (ccm() ? 'Click Connect' : meta() ? 'Meta' : null);
const err = (status, message) => Object.assign(new Error(message), { status });
const to91 = (p) => { const d = comms.mobile(p); return d ? '91' + d : null; };
const host = () => (process.env.ERP_URL || 'https://erp.dreamindiarealty.com').replace(/\/+$/, '');

// Secrets worked out from the Click Connect API key: the webhook key, and links to a letter PDF that WhatsApp fetches.
// The file-link secret stays the same across the switch to Meta while the Click Connect key is still in Vercel, so links
// already sent to buyers keep opening; once that key is removed, links are signed with the Meta app secret.
const hmac = (what) => crypto.createHmac('sha256', String(process.env.CCM_API_KEY || process.env.WHATSAPP_APP_SECRET || '')).update(what).digest('hex');
const hookKey = () => hmac('erp-whatsapp-webhook').slice(0, 32);
const hookUrl = () => `${host()}/api/whatsapp?k=${hookKey()}`;
function fileLink(kind, id, days = 7) {
  const exp = Math.floor(Date.now() / 1000) + days * 86400;
  return `${host()}/api/letters?wa=${kind}.${id}.${exp}.${hmac(`erp-file:${kind}:${id}:${exp}`).slice(0, 32)}`;
}
function checkLink(tok) {
  const [kind, id, exp, sig] = String(tok || '').split('.');
  if (!kind || !id || !exp || !sig || +exp < Date.now() / 1000) return null;
  const want = hmac(`erp-file:${kind}:${id}:${exp}`).slice(0, 32);
  return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want)) ? { kind, id: +id } : null;
}

async function ccmCall(path, body, method = 'POST') {
  const hosts = CCM_HOSTS(); if (ccmHost && hosts.includes(ccmHost)) hosts.unshift(...hosts.splice(hosts.indexOf(ccmHost), 1));
  let last = null;
  for (const host of hosts) {
    const url = `${host}/${path.replace(/^\//, '')}${path.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(process.env.CCM_API_KEY)}`;
    let r, j;
    try { r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined }); }
    catch (e) { last = err(502, `WhatsApp (Click Connect): could not reach ${host.replace(/^https:\/\//, '')}`); continue; } // nothing was sent: try the other host
    j = await r.json().catch(() => null);
    if (!j && (r.status === 404 || r.status === 405 || r.status >= 500 || r.ok)) { last = err(502, `WhatsApp (Click Connect): error ${r.status}`); continue; } // not the API: try the other host
    j = j || {};
    if (!r.ok || j.success === false) {
      const e = (j.errors && j.errors[0]) || {};
      throw err(502, `WhatsApp (Click Connect): ${e.message || e.codeMsg || j.message || 'error ' + r.status}`);
    }
    ccmHost = host;
    return j;
  }
  throw last;
}
// Click Connect: point its webhook at the ERP (Admin presses the button once the key is in Vercel).
async function connectWebhook() {
  if (!ccm()) throw err(409, 'Add CCM_API_KEY and CCM_SENDER in Vercel first.');
  await ccmCall('api/v1/webhook', { webhook_url: hookUrl() });
  const g = await ccmCall('api/v1/webhook', null, 'GET').catch(() => ({}));
  return { ok: true, webhook: g.webhook || hookUrl() };
}
async function templates() {
  if (ccm()) {
    const j = await ccmCall('api/v1/template?page=1&limit=100', null, 'GET');
    return (j.templates || []).map((t) => ({ id: t.id, name: t.name, status: t.status, category: t.category, type: t.temptype, vars: (t.placeholder && t.placeholder.bodyvar) || 0 }));
  }
  if (!meta()) return [];
  return (await metaTemplates(true)).map((t) => ({ id: t.name, name: t.name, status: t.status, category: t.category, type: t.header || 'TEXT', vars: t.vars, language: t.language }));
}

// Meta: GET with the token; throws a readable error.
async function graph(path) {
  const r = await fetch(`${API()}/${path.replace(/^\//, '')}`, { headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw err(502, `WhatsApp (Meta): ${j.error?.error_user_msg || j.error?.message || r.status}`);
  return j;
}
// The approved templates on the WhatsApp account (WHATSAPP_WABA_ID), kept 10 minutes: name, language, blanks.
// A template moved from Click Connect keeps its name, so the template names in Letter settings work unchanged.
let tplCache = { at: 0, rows: [] };
async function metaTemplates(fresh = false) {
  if (!process.env.WHATSAPP_WABA_ID) return [];
  if (!fresh && Date.now() - tplCache.at < 10 * 60e3) return tplCache.rows;
  const rows = []; let next = `${process.env.WHATSAPP_WABA_ID}/message_templates?fields=name,status,category,language,components&limit=200`;
  for (let i = 0; next && i < 10; i++) {
    const j = await graph(next);
    for (const t of j.data || []) {
      const comps = t.components || [];
      const bodyText = (comps.find((c) => c.type === 'BODY') || {}).text || '';
      const head = comps.find((c) => c.type === 'HEADER');
      rows.push({ name: t.name, status: t.status, category: t.category, language: t.language, vars: new Set(bodyText.match(/\{\{\s*\d+\s*\}\}/g) || []).size, header: head ? head.format : null, body: bodyText });
    }
    next = j.paging && j.paging.next ? j.paging.next.replace(/^https:\/\/graph\.facebook\.com\/v[\d.]+\//, '') : null;
  }
  tplCache = { at: Date.now(), rows };
  return rows;
}
// The language a template was approved in (Meta refuses a send in any other): the approved one, else en.
async function langOf(name, fallback = 'en') {
  try { const rows = (await metaTemplates()).filter((t) => t.name === name); const ok = rows.find((t) => t.status === 'APPROVED') || rows[0]; return ok ? ok.language : fallback; }
  catch { return fallback; }
}

// A photo, PDF or voice note a buyer sent on WhatsApp (Meta): the bytes, for the ERP to pass on to the CRM reading it.
// Meta keeps media for 30 days; the link it gives is good for 5 minutes, so it is fetched each time.
async function media(id) {
  if (!meta()) throw err(409, 'WhatsApp media opens only once the ERP is connected to Meta directly.');
  const m = await graph(String(id).replace(/[^0-9]/g, ''));
  if (!m.url) throw err(404, 'WhatsApp no longer has that file (Meta keeps media for 30 days).');
  const r = await fetch(m.url, { headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` } });
  if (!r.ok) throw err(502, `WhatsApp media: ${r.status}`);
  return { buf: Buffer.from(await r.arrayBuffer()), mime: m.mime_type || r.headers.get('content-type') || 'application/octet-stream' };
}

// Every WhatsApp template the ERP is set to use, wherever it is set (Letter settings, login codes, approvals, the 10 am
// summary, new-lead welcome, offers, partner codes…): any settings value under a key with "template" in its name that
// looks like a WhatsApp template name (Canva template ids, which are mixed case, are left out).
const TPL_NAME = /^[a-z0-9_]{3,512}$/;
async function usedTemplates() {
  const out = new Map();
  const add = (name, where) => { if (typeof name === 'string' && TPL_NAME.test(name)) { if (!out.has(name)) out.set(name, []); out.get(name).push(where); } };
  for (const [k, v] of Object.entries(require('./letters').WA_TEMPLATES)) add(v, 'letters.' + k);
  const rows = await db.q("select key, value from settings where key not in ('canva', 'session_secret', 'vapid', 'whatsapp_meta')").catch(() => []);
  const walk = (v, path, tplKey) => {
    if (typeof v === 'string') { if (tplKey) add(v, path); return; }
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${path}[${i}]`, tplKey));
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`, tplKey || /template/i.test(k));
  };
  for (const r of rows) walk(r.value, r.key, false);
  return [...out.entries()].map(([name, where]) => ({ name, where }));
}
// Meta names for templates whose Click Connect id is not the same name on Meta (Admin sets them in Set-up → Inbox).
async function nameMap() { return ((await db.one("select value from settings where key = 'whatsapp_meta'").catch(() => null)) || {}).value?.names || {}; }
async function saveNameMap(names) {
  const clean = {}; for (const [a, b] of Object.entries(names || {})) if (TPL_NAME.test(a) && (b === '' || TPL_NAME.test(b))) { if (b) clean[a] = b; }
  await db.q("insert into settings (key, value) values ('whatsapp_meta', $1) on conflict (key) do update set value = excluded.value", [{ names: clean }]);
  return clean;
}
// The name to send on Meta for a template id set in the ERP. Click Connect gives each template an id of its Meta name
// plus a 16-character tag ("_payment_reminder_ez5id4srp9imksxn" is "_payment_reminder" on Meta), so: the Admin's
// mapping first, then the id itself if Meta has it, then the id without the tag.
const CCM_TAG = /_[a-z0-9]{16}$/;
async function metaName(template) {
  const m = await nameMap(); if (m[template]) return m[template];
  if (!CCM_TAG.test(template)) return template;
  const have = new Set((await metaTemplates().catch(() => [])).filter((t) => t.status === 'APPROVED').map((t) => t.name));
  if (have.has(template)) return template;
  const base = template.replace(CCM_TAG, '');
  return have.has(base) ? base : template;
}

// Is the Meta connection right? Works while Click Connect is still the one sending, so it can be checked before the switch.
async function metaCheck() {
  if (!meta()) return { ready: false, missing: ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID', 'WHATSAPP_WABA_ID', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET'].filter((k) => !process.env[k]) };
  const out = { ready: false, active: !ccm(), missing: ['WHATSAPP_WABA_ID', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET'].filter((k) => !process.env[k]) };
  try {
    const p = await graph(`${process.env.WHATSAPP_PHONE_ID}?fields=display_phone_number,verified_name,quality_rating,code_verification_status,name_status,messaging_limit_tier`);
    Object.assign(out, { number: p.display_phone_number, name: p.verified_name, quality: p.quality_rating, nameStatus: p.name_status, tier: p.messaging_limit_tier });
    const t = await metaTemplates(true), ok = new Set(t.filter((x) => x.status === 'APPROVED').map((x) => x.name)), map = await nameMap();
    out.templates = ok.size;
    out.approved = [...ok].sort();
    // every template the ERP uses, and whether it (or the Meta name set for it) is approved on the Meta account
    out.used = [];
    for (const u of await usedTemplates()) { const n = await metaName(u.name); out.used.push({ ...u, metaName: n !== u.name ? n : null, onMeta: ok.has(n) }); }
    out.letterTemplates = out.used.filter((u) => u.where.some((w) => w.startsWith('letters.'))).map((u) => ({ key: u.where[0].split('.')[1], name: u.name, onMeta: u.onMeta }));
    out.allReady = out.used.every((u) => u.onMeta);
    out.ready = !out.missing.length;
  } catch (e) { out.error = e.message; }
  return out;
}

async function windowOpen(bookingId) {
  const r = await db.one("select max(sent_at) as at from communications where booking_id = $1 and channel = 'whatsapp' and direction = 'in'", [bookingId]);
  return !!(r && r.at && Date.now() - new Date(r.at).getTime() < 24 * 3600e3);
}

// A PDF uploaded to WhatsApp once, to go in a template's document header. Returns the media id.
async function upload(buf, filename) {
  const fd = new FormData();
  fd.append('messaging_product', 'whatsapp');
  fd.append('type', 'application/pdf');
  fd.append('file', new Blob([buf], { type: 'application/pdf' }), filename);
  const r = await fetch(`${API()}/${process.env.WHATSAPP_PHONE_ID}/media`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) throw err(502, `WhatsApp upload: ${j.error?.message || r.status}`);
  return j.id;
}

// A staff sign-in code (lib/staff-otp.js): the code is the template's one variable {{1}}. An authentication template's
// "copy code" button needs the code again as the button's value: sent at first without it (a utility template has no
// button), and again with it when the provider says a button value is missing. Never routed to the test mobile (it must
// reach the person signing in) and never recorded in communications (the code is not kept anywhere).
const BUTTON_ERR = /button|url|copy|otp|param|component|variable/i;
async function sendLoginCode(phone, template, code) {
  const to = to91(phone); if (!to) throw err(400, 'No valid mobile number.');
  code = String(code);
  if (ccm()) {
    const one = (sample) => ccmCall('api/v1/whatsapp/single?sval=1', { message_type: 'template', sender: process.env.CCM_SENDER, to, template_id: template, sample });
    try { return await one({ bodyvar: [code] }); }
    catch (e) { if (!BUTTON_ERR.test(e.message)) throw e; return one({ bodyvar: [code], buttonvar: [code] }); }
  }
  const post = async (components) => {
    const r = await fetch(`${API()}/${process.env.WHATSAPP_PHONE_ID}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: await metaName(template), language: { code: await langOf(await metaName(template)) }, components } }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw err(502, `WhatsApp: ${j.error?.error_user_msg || j.error?.message || r.status}`);
    return j;
  };
  const body = { type: 'body', parameters: [{ type: 'text', text: code }] };
  try { return await post([body]); }
  catch (e) { if (!BUTTON_ERR.test(e.message)) throw e; return post([body, { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] }]); }
}

// What the buyer sees: the approved template's wording with the values filled in (lib/wa-text.js), else the values.
function waBody(template, params, document) {
  const t = require('./wa-text').render(template, params);
  return (t || `[Template ${template}] ${params.join(' · ')}`) + (document ? `\n\nAttached: ${document.filename}` : '');
}
async function send({ bookingId, phone, text, template, params = [], lang = 'en', userId, document = null, kind = null, status = null, loginCode = false }) {
  if (!configured()) throw err(409, 'WhatsApp is not connected yet. It switches on once the WhatsApp Business number is set up.');
  // loginCode: a staff sign-in code, straight to that person's own mobile (skips the test-mobile rule below)
  if (loginCode) { if (!template) throw err(409, 'No WhatsApp login template is set.'); return sendLoginCode(phone, template, params[0]); }
  // Test version: every WhatsApp goes to the test mobile in Letter settings, never to a buyer.
  if (process.env.ERP_LIVE !== '1') {
    const tm = ((await db.one("select value from settings where key = 'letters'")) || {}).value?.testMobile;
    if (!tm) throw err(409, 'This is the test version: set a test mobile in Letter settings (Demand letters page). WhatsApps go only there until the ERP is live.');
    phone = tm;
  }
  const to = to91(phone); if (!to) throw err(400, 'This buyer has no valid mobile number.');
  if (ccm()) {
    let j, body;
    if (template) {
      const sample = { bodyvar: params.map(String) };
      if (document) { if (!document.url) throw err(500, 'A document needs a link for Click Connect.'); sample.media = document.url; sample.caption = document.filename; }
      j = await ccmCall('api/v1/whatsapp/single?sval=1', { message_type: 'template', sender: process.env.CCM_SENDER, to, template_id: template, sample });
      body = waBody(template, params, document);
    } else {
      if (!(await windowOpen(bookingId))) throw err(409, 'The buyer has not messaged in the last 24 hours, so WhatsApp allows only an approved template. Choose a template.');
      j = await ccmCall('api/v1/whatsapp/agent-reply', { reply: { message: String(text).slice(0, 4000) }, sender: process.env.CCM_SENDER, to: '+' + to, message_type: 'text' });
      body = String(text);
    }
    const id = (j.results && j.results[0] && (j.results[0].transaction_id || j.results[0].id)) || null;
    await comms.record({ bookingId, channel: 'whatsapp', direction: 'out', to: '+' + to, body, providerId: id, delivery: 'sent', kind: kind || (template ? 'template' : 'text'), userId, matchedBy: 'sent from the ERP', status: status || undefined,
      subject: template ? `Template: ${require('./wa-text').nameOf(template)}` : null, attachments: document ? [{ name: document.filename, url: document.open || null }] : [] });
    return { id, to: '+' + to };
  }
  let payload, body;
  if (template) {
    const components = [];
    if (document) components.push({ type: 'header', parameters: [{ type: 'document', document: { id: await upload(document.content, document.filename), filename: document.filename } }] });
    if (params.length) components.push({ type: 'body', parameters: params.map((p) => ({ type: 'text', text: String(p) })) });
    const name = await metaName(template);
    payload = { messaging_product: 'whatsapp', to, type: 'template', template: { name, language: { code: await langOf(name, lang) }, ...(components.length ? { components } : {}) } };
    body = waBody(template, params, document);
  } else {
    if (!(await windowOpen(bookingId))) throw err(409, 'The buyer has not messaged in the last 24 hours, so WhatsApp allows only an approved template. Choose a template.');
    payload = { messaging_product: 'whatsapp', to, type: 'text', text: { body: String(text).slice(0, 4000) } };
    body = String(text);
  }
  const r = await fetch(`${API()}/${process.env.WHATSAPP_PHONE_ID}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw err(502, `WhatsApp: ${j.error?.error_user_msg || j.error?.message || r.status}`);
  const id = j.messages && j.messages[0] && j.messages[0].id;
  await comms.record({ bookingId, channel: 'whatsapp', direction: 'out', to: '+' + to, body, providerId: id, delivery: 'sent', kind: kind || (template ? 'template' : 'text'), userId, matchedBy: 'sent from the ERP',
    subject: template ? `Template: ${require('./wa-text').nameOf(template)}` : null, attachments: document ? [{ name: document.filename, url: document.open || null }] : [] });
  return { id };
}

// A message to one of our own staff (approvals, the 10 am summary): never recorded against a buyer. Outside 24 hours
// of their last message WhatsApp allows only an approved template; a reply to their message can be free text.
async function sendStaff({ phone, template, params = [], text }) {
  if (!configured()) throw err(409, 'WhatsApp is not connected yet.');
  const to = to91(phone); if (!to) throw err(400, 'No valid mobile number.');
  if (ccm()) {
    if (template) return ccmCall('api/v1/whatsapp/single?sval=1', { message_type: 'template', sender: process.env.CCM_SENDER, to, template_id: template, sample: { bodyvar: params.map((p) => String(p).replace(/\s*\n\s*/g, ' ')) } });
    return ccmCall('api/v1/whatsapp/agent-reply', { reply: { message: String(text).slice(0, 4000) }, sender: process.env.CCM_SENDER, to: '+' + to, message_type: 'text' });
  }
  const mName = template ? await metaName(template) : null;
  const payload = template ? { messaging_product: 'whatsapp', to, type: 'template', template: { name: mName, language: { code: await langOf(mName) }, components: params.length ? [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: String(p).replace(/\s*\n\s*/g, ' ') })) }] : [] } }
    : { messaging_product: 'whatsapp', to, type: 'text', text: { body: String(text).slice(0, 4000) } };
  const r = await fetch(`${API()}/${process.env.WHATSAPP_PHONE_ID}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw err(502, `WhatsApp: ${j.error?.error_user_msg || j.error?.message || r.status}`);
  return j;
}

// Meta signs each webhook call with the app secret.
function signed(req, raw) {
  const secret = process.env.WHATSAPP_APP_SECRET; if (!secret) return false;
  const sig = String(req.headers['x-hub-signature-256'] || '');
  const want = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
  return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}

async function webhook(body) {
  let saved = 0;
  // Meta sends entry[].changes[].value; Click Connect sends { value, webhook_type, transaction_id, fileurl } (sometimes Meta's shape)
  const changes = body.entry ? body.entry.flatMap((e) => (e.changes || []).map((c) => ({ ...c, _tx: c.transaction_id || body.transaction_id, _file: c.fileurl || body.fileurl })))
    : body.value ? [{ value: body.value, _tx: body.transaction_id, _file: body.fileurl, _type: body.webhook_type }] : [];
  for (const ch of changes) {
    const v = ch.value || {};
    const names = Object.fromEntries((v.contacts || []).map((c) => [c.wa_id, c.profile && c.profile.name]));
    for (const m of v.messages || []) {
      const text = m.type === 'text' ? m.text.body : m.type === 'button' ? m.button.text : m.type === 'interactive' ? JSON.stringify(m.interactive[m.interactive.type] || {}).slice(0, 500)
        : `[${m.type}${m[m.type] && m[m.type].caption ? ': ' + m[m.type].caption : ''}${m[m.type] && m[m.type].filename ? ' · ' + m[m.type].filename : ''}]`;
      // Management approving a purchase request by reply ("APPROVE PR-0012") is handled here, not filed as a buyer message.
      const btn = m.type === 'button' ? (m.button.payload || m.button.text) : m.type === 'interactive' ? ((m.interactive.button_reply || m.interactive.list_reply || {}).id || '') : text;
      const staff = await require('./staff-alerts').handleReply(m.from, btn).catch((e) => { console.error('approval reply', e.message); return null; });
      if (staff && staff.handled) { saved++; continue; }
      const f = await comms.findBooking({ phone: comms.mobile(m.from), text });
      const id = await comms.record({ bookingId: f && !f.weak ? f.bookingId : null, channel: 'whatsapp', direction: 'in', from: `+${m.from}${names[m.from] ? ' (' + names[m.from] + ')' : ''}`,
        body: text, providerId: m.id, at: m.timestamp ? new Date(+m.timestamp * 1000).toISOString() : null, matchedBy: f ? (f.weak ? null : 'mobile number') : null,
        status: f && !f.weak ? 'matched' : 'unmatched', kind: m.type, attachments: m.type !== 'text' && m[m.type] && m[m.type].id ? [{ name: m[m.type].filename || m.type, mime: m[m.type].mime_type, whatsappMedia: m[m.type].id, ...(ch._file ? { url: ch._file } : {}) }] : [] });
      if (id) { saved++; if (f && !f.weak) await require('./comms-notify').notify(id).catch((e) => console.error('notify', e.message)); }
      // a number that is not a buyer (nor staff, nor a partner): a new enquiry, into Marketing → Leads
      if (!f || f.weak) await require('./mkt-leads').whatsappIn({ phone: m.from, name: names[m.from], text, at: m.timestamp ? new Date(+m.timestamp * 1000) : null }).catch((e) => console.error('whatsapp lead', e.message));
    }
    // delivery ticks: matched on the message id, or on Click Connect's transaction id given when it was sent
    for (const s of v.statuses || []) await db.q("update communications set delivery = $3 where channel = 'whatsapp' and (provider_id = $1 or provider_id = $2) and (delivery is null or delivery <> 'read')", [s.id, ch._tx || s.id, s.status === 'failed' ? 'failed: ' + ((s.errors && s.errors[0] && s.errors[0].title) || 'not delivered') : s.status]);
  }
  return { saved };
}

module.exports = { configured, provider, ccm, meta, metaCheck, metaTemplates, langOf, media, usedTemplates, nameMap, saveNameMap, metaName, send, sendStaff, webhook, signed, windowOpen, hookKey, hookUrl, connectWebhook, templates, fileLink, checkLink };
