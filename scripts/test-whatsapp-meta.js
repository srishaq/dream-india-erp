// WhatsApp through Meta's Cloud API directly (lib/whatsapp.js), the setup after moving off Click Connect.
// No database needed: a fake Meta on this machine, and the database calls stubbed.
// node scripts/test-whatsapp-meta.js
const assert = require('assert/strict');
const http = require('http');
const path = require('path');

// stub the database and the buyer record, before lib/whatsapp.js loads them
const recorded = [];
const stub = (file, exp) => { const p = path.join(__dirname, '..', 'lib', file); require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };
const settings = { staff_alerts: { approvalTemplate: 'pr_approval_x1', summaryTemplate: '' }, security: { waOtpTemplate: 'login_code_ccm9' }, canva: { templates: { post: 'DAFabc' } } };
stub('db.js', { configured: () => true, tx: async () => {}, script: async () => {},
  q: async (sql, args) => {
    if (/from settings where key not in/.test(sql)) return Object.entries(settings).filter(([k]) => !['canva', 'whatsapp_meta'].includes(k)).map(([key, value]) => ({ key, value }));
    if (/insert into settings/.test(sql)) { settings.whatsapp_meta = args[0]; return []; }
    return [];
  },
  one: async (sql) => (/key = 'whatsapp_meta'/.test(sql) ? (settings.whatsapp_meta ? { value: settings.whatsapp_meta } : null) : null) });
const realComms = require('../lib/comms');
realComms.record = async (m) => { recorded.push(m); return recorded.length; };

const sent = []; let mediaHits = 0;
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    assert.equal(req.headers.authorization, 'Bearer TOKEN');
    const u = req.url;
    if (u.startsWith('/WABA1/message_templates')) return res.end(JSON.stringify({ data: [
      { name: '_payment_reminder_ez5id4srp9imksxn', status: 'APPROVED', category: 'UTILITY', language: 'en_US', components: [{ type: 'BODY', text: 'Dear {{1}}, Rs {{2}} for {{3}} is due on {{4}}.' }] },
      { name: 'demand_letter_with_pdf_te8kcpza2kv8bpr4', status: 'APPROVED', category: 'UTILITY', language: 'en', components: [{ type: 'HEADER', format: 'DOCUMENT' }, { type: 'BODY', text: 'Dear {{1}}, demand for {{2}}' }] },
      { name: 'old_one', status: 'REJECTED', category: 'MARKETING', language: 'hi', components: [] },
      { name: '_registration_appointment', status: 'APPROVED', category: 'UTILITY', language: 'en', components: [{ type: 'BODY', text: '{{1}} {{2}} {{3}} {{4}}' }] },
      { name: 'pr_approval_x1', status: 'APPROVED', category: 'UTILITY', language: 'en', components: [{ type: 'BODY', text: '{{1}} {{2}}' }] },
      { name: 'staff_login_code', status: 'APPROVED', category: 'AUTHENTICATION', language: 'en_US', components: [{ type: 'BODY', text: '{{1}} is your code' }] },
    ] }));
    if (u.startsWith('/PHONE1?fields')) return res.end(JSON.stringify({ display_phone_number: '+91 90000 00000', verified_name: 'Dream India Realty', quality_rating: 'GREEN', messaging_limit_tier: 'TIER_1K' }));
    if (u === '/PHONE1/messages') { sent.push(JSON.parse(b)); return res.end(JSON.stringify({ messages: [{ id: 'wamid.' + sent.length }] })); }
    if (u === '/12345') return res.end(JSON.stringify({ url: `http://localhost:${fake.address().port}/file/12345`, mime_type: 'image/jpeg' }));
    if (u === '/file/12345') { mediaHits++; res.setHeader('Content-Type', 'image/jpeg'); return res.end(Buffer.from('JPEGDATA')); }
    res.statusCode = 404; res.end(JSON.stringify({ error: { message: 'not found ' + u } }));
  });
});

(async () => {
  await new Promise((r) => fake.listen(0, r));
  Object.assign(process.env, { WHATSAPP_API: `http://localhost:${fake.address().port}`, WHATSAPP_TOKEN: 'TOKEN', WHATSAPP_PHONE_ID: 'PHONE1', WHATSAPP_WABA_ID: 'WABA1',
    WHATSAPP_VERIFY_TOKEN: 'v', WHATSAPP_APP_SECRET: 'sec', CCM_API_KEY: 'ccmkey', CCM_SENDER: '919000000000', ERP_LIVE: '1' });
  delete process.env.WHATSAPP_PROVIDER;
  const wa = require('../lib/whatsapp');

  // Click Connect keys still in Vercel: Click Connect sends, Meta can already be checked
  assert.equal(wa.provider(), 'Click Connect');
  let c = await wa.metaCheck();
  assert.equal(c.active, false); assert.equal(c.number, '+91 90000 00000'); assert.equal(c.templates, 5); assert.equal(c.ready, true);
  assert.ok(c.letterTemplates.find((t) => t.name === '_payment_reminder_ez5id4srp9imksxn').onMeta);
  // a Click Connect id (Meta name + 16-character tag) is found on Meta under its plain name
  const reg = c.used.find((t) => t.name === '_registration_appointment_blpcy1tv8jipqfnb');
  assert.ok(reg.onMeta); assert.equal(reg.metaName, '_registration_appointment');
  assert.ok(!c.used.find((t) => t.name === '_payment_received_j1gk3xffcf4uinut').onMeta);
  // every template the ERP uses is listed, Canva ids are not, and one is missing on Meta
  assert.ok(c.used.find((t) => t.name === 'pr_approval_x1' && t.onMeta && t.where.includes('staff_alerts.approvalTemplate')));
  assert.ok(c.used.find((t) => t.name === 'login_code_ccm9' && !t.onMeta));
  assert.ok(!c.used.find((t) => t.name === 'DAFabc')); assert.equal(c.allReady, false);
  console.log('ok  Meta check while Click Connect is live: every template the ERP uses is listed');

  // the Admin points the Click Connect login-code template at its Meta name
  await wa.saveNameMap({ login_code_ccm9: 'staff_login_code', bad: 'Not A Name' });
  c = await wa.metaCheck();
  assert.ok(c.used.find((t) => t.name === 'login_code_ccm9' && t.onMeta && t.metaName === 'staff_login_code'));
  console.log('ok  template mapped to its Meta name');

  // the switch: one setting
  process.env.WHATSAPP_PROVIDER = 'meta';
  assert.equal(wa.provider(), 'Meta'); assert.equal(wa.ccm(), false);
  c = await wa.metaCheck(); assert.equal(c.active, true);
  const tl = await wa.templates();
  assert.equal(tl.length, 6); assert.equal(tl[0].vars, 4); assert.equal(tl[0].id, '_payment_reminder_ez5id4srp9imksxn');
  console.log('ok  switched to Meta; template list from the WhatsApp account');

  // a template goes in the language it was approved in (en_US here, not the default en)
  await wa.send({ bookingId: 7, phone: '9876543210', template: '_payment_reminder_ez5id4srp9imksxn', params: ['Ali', 'Rs. 5,00,000', 'A-1203', '10-Dec-2026'], userId: 1 });
  assert.equal(sent[0].to, '919876543210'); assert.equal(sent[0].template.language.code, 'en_US');
  assert.deepEqual(sent[0].template.components[0].parameters.map((p) => p.text), ['Ali', 'Rs. 5,00,000', 'A-1203', '10-Dec-2026']);
  assert.equal(recorded[0].providerId, 'wamid.1'); assert.equal(recorded[0].bookingId, 7);
  console.log('ok  demand reminder sent through Meta and filed on the flat');

  await wa.send({ bookingId: 8, phone: '9876543210', template: '_registration_appointment_blpcy1tv8jipqfnb', params: ['a', 'b', 'c', 'd'] });
  assert.equal(sent[1].template.name, '_registration_appointment');
  sent.splice(1, 1);
  console.log('ok  Click Connect template id sent under its Meta name');

  // staff message (approvals, 10 am summary) through Meta
  await wa.sendStaff({ phone: '9000777044', template: 'demand_letter_with_pdf_te8kcpza2kv8bpr4', params: ['x\ny', 'z'] });
  assert.equal(sent[1].template.language.code, 'en'); assert.equal(sent[1].template.components[0].parameters[0].text, 'x y');
  console.log('ok  staff template through Meta');

  // a login code goes out under the mapped Meta name, in its approved language
  await wa.send({ phone: '9000777044', template: 'login_code_ccm9', params: ['123456'], loginCode: true });
  assert.equal(sent[2].template.name, 'staff_login_code'); assert.equal(sent[2].template.language.code, 'en_US');
  console.log('ok  login code through Meta under the mapped name');

  // a photo a buyer sent: fetched from Meta with the token
  const m = await wa.media('12345');
  assert.equal(m.buf.toString(), 'JPEGDATA'); assert.equal(m.mime, 'image/jpeg'); assert.equal(mediaHits, 1);
  console.log('ok  buyer\'s WhatsApp photo opens through the ERP');

  // Meta's webhook signature
  const raw = Buffer.from('{"entry":[]}');
  const sig = 'sha256=' + require('crypto').createHmac('sha256', 'sec').update(raw).digest('hex');
  assert.equal(wa.signed({ headers: { 'x-hub-signature-256': sig } }, raw), true);
  assert.equal(wa.signed({ headers: { 'x-hub-signature-256': 'sha256=bad' } }, raw), false);
  console.log('ok  Meta webhook signature checked');

  // switching back = removing the setting
  delete process.env.WHATSAPP_PROVIDER;
  assert.equal(wa.provider(), 'Click Connect');
  console.log('ok  rollback to Click Connect');

  fake.close();
  console.log('\nAll WhatsApp (Meta) tests passed.');
})().catch((e) => { console.error(e); process.exit(1); });
