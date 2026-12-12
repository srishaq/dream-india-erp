// Demand letters: the figures for one booking, saving a letter, and emailing saved letters.
// Shared by the Demand letters page, demand-run approval (letters go out automatically) and the morning reminders.
// Safety: until the ERP is live (ERP_LIVE=1), emails go ONLY to the test address in the letter settings.
const db = require('./db');
const audit = require('./audit');
const mailer = require('./mailer');
const { buildLetter } = require('./demand-letter');
const { daysToPay, addDays, today } = require('./demands');
const { toPaise, rupees } = require('./money');
const { fail } = require('./http');

const TYPES = ['Demand Letter', 'Reminder I', 'Reminder II', 'Demand Letter with Delay Charges'];
const DEFAULTS = { delayRate: 10.5, signedFor: 'M/s. PRIME REALTORS', cc: '', testEmail: '', minDue: 100 };
// The WhatsApp templates Click Connect approved for Dream India (their template IDs). Letter settings can change them.
// Blanks, in Click Connect's order: demand letters  name, flat, amount, due date
//                                   payment_reminder / payment_received  name, amount, flat, date
//                                   registration_appointment  name, flat, date, time and place
// 19 Nov 2026: the first set (demand_letter_emailed_akaz…, payment_received_4x8b…) was approved with broken blanks
// ("{{1))"), so the corrected "_…" set is used. All of them are text only: no template with a document header is
// approved yet, so waPdfTemplate stays blank until one is (then the letter PDF goes with it).
const WA_TEMPLATES = {
  waEmailTemplate: '_demand_letter_emailed_e0vu760cts5iyhr5',
  waPdfTemplate: 'demand_letter_with_pdf_te8kcpza2kv8bpr4', // approved 19 Nov 2026: the letter PDF attached
  waReminderTemplate: '_payment_reminder_ez5id4srp9imksxn',
  waReceivedTemplate: '_payment_received_j1gk3xffcf4uinut',
  waRegTemplate: '_registration_appointment_blpcy1tv8jipqfnb',
  // with the receipt PDF attached (payment_receipt_with_pdf, sent for approval 19 Nov 2026): blank until approved
  waReceiptPdfTemplate: 'payment_receipt_with_pdf_32f7zqf7uvoqryhu', // approved 19 Nov 2026
};
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dmy = (d) => { const x = String(d instanceof Date ? d.toISOString() : d || '').slice(0, 10); const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(x); return m ? `${m[3]}-${MON[+m[2] - 1]}-${m[1]}` : String(d || ''); };
const rs = (v) => 'Rs. ' + Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const live = () => process.env.ERP_LIVE === '1';
const emails = (s) => String(s || '').split(/[\/,;\s]+/).filter((e) => /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(e));
const words = (stage) => String(stage).replace(/^On (Completion of )?(the )?/i, '').replace(/^Receipt of OC$/i, 'Occupation Certificate');

async function settings() {
  const r = await db.one("select value from settings where key = 'letters'");
  const v = { ...DEFAULTS, ...(r ? r.value : {}) };
  for (const [k, id] of Object.entries(WA_TEMPLATES)) if (!v[k]) v[k] = id;
  return v;
}

// One project's letter settings: the shared ones (rates, templates, test address) with the project's own letterhead,
// company, reference line and bank accounts. A project other than Dream Signature never falls back to Signature's
// (12 Dec 2026): what it has not set stays blank (and heldProjects() keeps its letters from going out at all).
const OWN = ['reference', 'banks', 'signedFor', 'signatory', 'signatoryTitle', 'letterhead', 'company', 'place'];
async function settingsFor(projectId, base = null) {
  const set = base || await settings();
  if (!projectId || Number(projectId) === 1) return { ...set, letterhead: 'signature' };
  const own = (await db.one('select value from settings where key = $1', ['letters:p' + Number(projectId)]))?.value || {};
  const v = { ...set };
  for (const k of OWN) v[k] = own[k] != null ? own[k] : null;
  if (v.reference == null) v.reference = ''; // no reference line rather than Signature's CTS number
  return v;
}

// Letters carry one project's letterhead, bank accounts, reference line and company (12 Dec 2026: Dream Aspire buyers
// got Signature's letterhead and Prime Realtors' bank accounts, because these settings were shared by every project).
// Until a project has its own letter details, no letter, reminder or notice is made or sent for its flats.
// Dream Signature (the project these settings were made for) keeps them.
const LETTER_HOME = 1; // Dream Signature
async function heldProjects() {
  const ps = await db.q('select id, name from projects');
  const own = new Set((await db.q("select key from settings where key like 'letters:p%'")).map((r) => Number(r.key.slice(9))));
  return ps.filter((p) => p.id !== LETTER_HOME && !own.has(p.id));
}
// a letter saved before 12 Dec 2026 for a project other than Signature carries Signature's letterhead and bank
// accounts in its saved figures: never sent again (a new one is made instead)
async function staleLetters(letters) {
  const ids = letters.filter((l) => !(l.figures && l.figures.letterhead)).map((l) => l.booking_id);
  if (!ids.length) return new Set();
  const rows = await db.q('select b.id from bookings b join units u on u.id = b.unit_id where b.id = any($1::int[]) and u.project_id <> 1', [ids]);
  const bad = new Set(rows.map((r) => r.id));
  return new Set(letters.filter((l) => !(l.figures && l.figures.letterhead) && bad.has(l.booking_id)).map((l) => l.id));
}
async function heldBookings(bookingIds) {
  const held = await heldProjects(); if (!held.length || !bookingIds.length) return new Map();
  const rows = await db.q('select b.id, u.project_id from bookings b join units u on u.id = b.unit_id where b.id = any($1::int[]) and u.project_id = any($2::int[])', [bookingIds, held.map((p) => p.id)]);
  const name = new Map(held.map((p) => [p.id, p.name]));
  return new Map(rows.map((r) => [r.id, name.get(r.project_id)]));
}
const HELD = (project) => `Letters for ${project} are on hold: its own letterhead, bank accounts and company details are not set yet, and Dream Signature's must not be used.`;

// One WhatsApp notice to a flat's first buyer with a mobile: 'reminder' | 'received' | 'reg'. Never throws for a
// missing template or number; returns why it was skipped. Until the ERP is live it goes only to the test mobile.
async function waNotice({ bookingId, kind, params, userId = null, set = null, document = null, template: tpl = null }) {
  const wa = require('./whatsapp');
  if (!wa.configured()) return { skipped: 'WhatsApp is not connected yet' };
  set = set || await settings();
  const template = tpl || set[{ reminder: 'waReminderTemplate', received: 'waReceivedTemplate', reg: 'waRegTemplate' }[kind]];
  if (!template) return { skipped: 'no template' };
  if (!live() && !set.testMobile) return { skipped: 'no test mobile in Letter settings' };
  const b = await db.one(`select b.sample, (select y.phone from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = b.id and y.phone is not null order by a.seq limit 1) as phone
      from bookings b where b.id = $1`, [bookingId]);
  if (!b) return { skipped: 'no booking' };
  const phone = live() && !b.sample ? b.phone : set.testMobile;
  if (!phone) return { skipped: 'no mobile number' };
  const r = await wa.send({ bookingId, phone, template, params: params.map((x) => String(x == null ? '' : x)), userId, kind, document });
  return { sent: true, to: r.to };
}

// Everything a letter needs for one booking, worked out from demands and approved receipts.
async function letterData(bookingId, type, letterDate, set, opt = {}) {
  const b = await db.one(
    `select b.id, b.agreement_value, b.gst_rate, b.sample, u.unit_no, p.id as project_id, p.name as project, p.code as project_code, bb.*
       from bookings b join units u on u.id = b.unit_id join projects p on p.id = u.project_id join booking_balances bb on bb.booking_id = b.id where b.id = $1`, [bookingId]);
  const ds = await db.q(`select d.stage_name, d.pct, d.demand_date, s.seq from demands d join bookings b on b.id = d.booking_id
                           left join plan_stages s on s.plan_id = b.plan_id and s.name = d.stage_name where d.booking_id = $1 and d.status = 'raised' order by s.seq nulls last, d.demand_date`, [bookingId]);
  { const h = await heldBookings([bookingId]); if (h.size) throw fail(409, HELD(h.get(bookingId))); }
  set = await settingsFor(b.project_id, set);
  if (!ds.length) throw fail(400, `${b.unit_no}: nothing has been demanded yet.`);
  let ap = await db.q('select y.name, y.phone, y.email, y.address from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = $1 order by a.seq', [bookingId]);
  // jodi flats (one buyer family, two flats): one letter for both, with the two flats' figures added up
  const jg = await require('./joint-flats').ofBooking(bookingId);
  if (jg && jg.flats.length > 1) {
    const ids = jg.flats.map((f) => f.bookingId);
    const bs = await db.q('select * from booking_balances where booking_id = any($1::int[])', [ids]);
    for (const k of ['outstanding', 'gst_outstanding', 'credit_av', 'received_gst']) b[k] = rupees(bs.reduce((a, x) => a + toPaise(x[k]), 0));
    b.agreement_value = jg.flats.reduce((a, f) => a + f.av, 0);
    b.unit_no = jg.flats.map((f) => f.unit).join(' + ');
    const all = await db.q('select distinct on (lower(y.name)) y.name, y.phone, y.email, y.address, a.booking_id = $2 as mine, a.seq from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = any($1::int[]) order by lower(y.name), (a.booking_id = $2) desc', [ids, bookingId]);
    ap = all.sort((x, y) => (y.mine - x.mine) || (x.seq - y.seq));
  }
  const latest = ds[ds.length - 1];
  const cumPct = ds.reduce((a, d) => a + Number(d.pct), 0);
  const invoiceDate = latest.demand_date;
  const date = type === 'Demand Letter' ? invoiceDate : letterDate || today();
  const flatDue = Math.round(toPaise(b.outstanding) / 100), gstDue = Math.round(toPaise(b.gst_outstanding) / 100);
  // Delay charges (provisional, as on the portal): yearly rate on flat + GST due, from the invoice date.
  const lateDays = Math.max(0, Math.round((Date.parse(date) - Date.parse(invoiceDate)) / 864e5));
  // opt.noDelay: no delay charges on this letter; opt.dueNow: payable at once (due on the letter's date)
  const delay = type === 'Demand Letter' || opt.noDelay ? 0 : Math.round(((flatDue + gstDue) * (Number(set.delayRate) / 100) * lateDays) / 365);
  const due = opt.dueNow ? date : addDays(date, require('./demands').daysFor(latest.stage_name, await daysToPay(db)));
  return {
    bookingId, sample: b.sample, toEmails: ap.flatMap((a) => emails(a.email)),
    letter: {
      letterType: type, unit: b.unit_no, projectName: b.project, reference: set.reference === '' ? '' : set.reference || undefined, letterhead: set.letterhead || 'signature',
      name: ap.map((a) => a.name).join(' & '), addressLines: String(ap[0]?.address || '').split(/\n|,\s*(?=\S)/).map((x) => x.trim()).filter(Boolean).slice(0, 4),
      phone: ap[0]?.phone || '', email: ap.flatMap((a) => emails(a.email)).join(' / '),
      words: words(latest.stage_name), pct: cumPct / 100, invoiceDate, letterDate: date, dueDate: due,
      av: Math.round(Number(b.agreement_value)), received: Math.round(toPaise(b.credit_av) / 100), flatDue,
      gstRec: Math.round(toPaise(b.received_gst) / 100), gstDue, delay, total: flatDue + gstDue + delay, signedFor: set.signedFor,
      signatory: set.signatory || null, signatoryTitle: set.signatoryTitle || null, banks: letterBanks(set),
    },
  };
}

// The bank accounts printed on demand letters and receipts (Letter settings); the letter's own defaults until set.
function letterBanks(set) {
  const list = (set.banks || []).filter((x) => x && x.favouring && x.accountNo);
  if (!list.length) return undefined;
  return list.map((x) => ({ particulars: x.particulars || '', favouring: x.favouring, details: [`Bank Name: ${x.bank || ''}`, `A/c No. ${x.accountNo}`, x.ifsc ? `IFSC Code: ${x.ifsc}` : '', x.branch ? `Branch: ${x.branch}` : ''].filter(Boolean).join('\n') }));
}

// Save one letter for a booking. Returns { id, unit, total, hasEmail, dueDate }.
async function prepareOne({ bookingId, type, letterDate, set, user, projectId, auto = null, runId = null, noDelay = false, dueNow = false }) {
  const d = await letterData(bookingId, type, letterDate || today(), set, { noDelay, dueNow });
  const row = await db.tx(async (t) => {
    const r = await t.one(`insert into demand_letters (booking_id, letter_type, stage_words, cum_pct, invoice_date, letter_date, due_date, figures, created_by, auto, run_id)
                           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
    [bookingId, type, d.letter.words, d.letter.pct * 100, d.letter.invoiceDate, d.letter.letterDate, d.letter.dueDate, d.letter, user ? user.id : null, auto, runId]);
    await audit.record(t.q, { user, action: 'prepare', entity: 'letter', entityId: r.id, projectId, after: { unit: d.letter.unit, type, total: d.letter.total } });
    return r;
  });
  return { id: row.id, bookingId, unit: d.letter.unit, total: d.letter.total, hasEmail: d.toEmails.length > 0, dueDate: d.letter.dueDate };
}

// The architect's certificate uploaded on a demand run: its page images (cached for one call), and its name.
async function runPages(runId, cache = new Map()) {
  if (!runId) return [];
  if (!cache.has(runId)) cache.set(runId, (await db.q('select data from demand_run_pages where run_id = $1 order by i', [runId])).map((r) => r.data));
  return cache.get(runId);
}
// The letter as the buyer gets it on WhatsApp or in print: the letter, then the certificate pages.
async function letterPdf(l, cache) { return require('./demand-letter').buildLetter(l.figures, await runPages(l.run_id, cache)); }

// Why emailing can't happen right now, or null when it can.
function cannotEmail(set) {
  if (!mailer.configured()) return 'The sending email account is not connected to the ERP yet.';
  if (!live() && !set.testEmail) return 'This is the test version: set a test email address in Letter settings first. Letters go only there until the ERP is live.';
  return null;
}

// Email saved letters (rows of demand_letters, by id). Returns [{ id, bookingId, unit, to } | { id, unit, error }].
async function emailLetters(ids, { set, user, note, reminder, amountNow, intro } = {}) {
  set = set || await settings();
  const why = cannotEmail(set); if (why) throw fail(400, why);
  const letters = await db.q(
    `select l.*, b.sample, u.project_id, u.unit_no,
            (select string_agg(y.email, ',') from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = l.booking_id) as emails
       from demand_letters l join bookings b on b.id = l.booking_id join units u on u.id = b.unit_id where l.id = any($1::int[]) and b.status = 'active'`, [ids]);
  const out = [], cache = new Map();
  const conn = await mailer.connect();
  try {
    const held = await heldBookings(letters.map((l) => l.booking_id)), stale = await staleLetters(letters);
    for (const l of letters) {
      if (stale.has(l.id)) { out.push({ id: l.id, bookingId: l.booking_id, unit: l.unit_no, error: 'Made with the wrong letterhead before 12 Dec 2026: make the letter again.' }); continue; }
      if (held.has(l.booking_id)) { out.push({ id: l.id, bookingId: l.booking_id, unit: l.unit_no, error: HELD(held.get(l.booking_id)) }); continue; }
      const real = emails(l.emails);
      const to = live() && !l.sample ? real : [set.testEmail];
      if (!to.length) { out.push({ id: l.id, bookingId: l.booking_id, unit: l.unit_no, error: 'no email address' }); continue; }
      const f = l.figures;
      try {
        const subj = intro ? `Payment due: ${f.projectName || 'Dream Signature'} ${f.unit}, ${f.words || l.stage_words} completed` : reminder ? `Reminder: payment for ${f.projectName || 'Dream Signature'} ${f.unit} due on ${f.dueDate}` : `${l.letter_type}: ${f.projectName || 'Dream Signature'} ${f.unit} – payment due ${f.dueDate}`;
        const text = reminder
          ? `Dear ${f.name},\n\nThis is a gentle reminder that Rs. ${amountNow != null ? amountNow : f.total} for unit ${f.unit} is due on ${f.dueDate}. The demand letter is attached again for your reference.\n\nIf you have already paid, please disregard this reminder.\n\nWarm regards,\n${f.signedFor}`
          : intro ? `Dear ${f.name},\n\n${intro}\n\nThe amount due for unit ${f.unit} is Rs. ${Number(f.total).toLocaleString('en-IN')}, payable immediately. The letter${(await runPages(l.run_id, cache)).length ? " and the architect's certificate are" : ' is'} attached.\n\nIf you have already paid, please disregard this notice and share the payment details with us.\n\nWarm regards,\n${f.signedFor}`
          : `Dear ${f.name},\n\nPlease find attached the ${l.letter_type.toLowerCase()} for unit ${f.unit}${l.run_id && (await runPages(l.run_id, cache)).length ? ", together with the architect's certificate for this stage" : ''}. The amount due is Rs. ${f.total}, payable by ${f.dueDate}.\n\nIf you have already paid, please disregard this notice.\n\nWarm regards,\n${f.signedFor}`;
        const ccs = live() && !l.sample ? emails(set.cc) : [];
        const certName = `Architect_Certificate_${String(f.stageWords || l.stage_words || 'stage').replace(/[^A-Za-z0-9]+/g, '_')}.pdf`, hasCert = (await runPages(l.run_id, cache)).length > 0;
        const sent = await conn.send({
          to, cc: ccs,
          subject: subj + (live() ? '' : ' [TEST]'),
          text,
          attachments: [{ filename: `${f.unit}_${l.letter_type}.pdf`, content: buildLetter(f), type: 'application/pdf' },
            ...(hasCert ? [{ filename: certName, content: require('./demand-letter').buildAnnex(await runPages(l.run_id, cache), 'Architect certificate'), type: 'application/pdf' }] : [])],
        });
        // what the buyer got, word for word, with the attachments to open again
        await require('./comms').logSent({ bookingId: l.booking_id, to, cc: ccs, subject: subj, body: text + (note ? `\n\n(${note})` : ''), sent, kind: 'letter', userId: user ? user.id : null, test: !live(),
          attachments: [{ name: `${f.unit}_${l.letter_type}.pdf`, url: `/api/letters?pdf=${l.id}` }, ...(hasCert ? [{ name: certName, url: `/api/demands?runAttach=${l.run_id}` }] : [])] });
        if (!reminder) await db.tx(async (t) => {
          await t.q("update demand_letters set sent_via = 'email', sent_to = $2, sent_at = now(), sent_by = $3, send_error = null where id = $1", [l.id, to.join(', '), user ? user.id : null]);
          await audit.record(t.q, { user, action: 'send-email', entity: 'letter', entityId: l.id, projectId: l.project_id, after: { unit: l.unit_no, to: to.join(', '), test: !live() }, note: note || null });
        });
        out.push({ id: l.id, bookingId: l.booking_id, unit: l.unit_no, to: to.join(', ') });
      } catch (e) {
        await db.q('update demand_letters set send_error = $2 where id = $1', [l.id, String(e.message).slice(0, 300)]);
        out.push({ id: l.id, bookingId: l.booking_id, unit: l.unit_no, error: e.message });
      }
    }
  } finally { await conn.close().catch(() => {}); }
  return out;
}

// After a demand run is approved: a Demand Letter for every flat charged, emailed straight away (the first 30;
// the rest go with the 5-minute mail job), and a first follow-up on the due date so the flat comes up in Call today.
const NOW_LIMIT = 30;
async function afterRun({ run, bookingIds, user }) {
  const set = await settings();
  const why = cannotEmail(set);
  const made = [], failed = [];
  const JF = require('./joint-flats'), pk = await JF.pairKeys(bookingIds), seen = new Set();
  for (const id of bookingIds) {
    if (seen.has(JF.once(pk, id))) continue; // the jodi pair's other flat: its one letter is already made
    seen.add(JF.once(pk, id));
    try { made.push(await prepareOne({ bookingId: id, type: 'Demand Letter', letterDate: run.demand_date, set, user, projectId: run.project_id, auto: 'run', runId: run.id })); }
    catch (e) { failed.push({ bookingId: id, error: e.message }); }
  }
  let results = [];
  if (!why && made.length) results = await emailLetters(made.filter((m) => m.hasEmail).slice(0, NOW_LIMIT).map((m) => m.id), { set, user, note: 'Sent automatically when the demand was approved.' }).catch((e) => made.map((m) => ({ id: m.id, error: e.message })));
  const sentIds = new Set(results.filter((r) => !r.error).map((r) => r.id));
  const tried = new Set(results.map((r) => r.id));
  // WhatsApp: for the ones emailed now, and for buyers with no email (they get the PDF on WhatsApp)
  const waIds = made.slice(0, NOW_LIMIT).map((m) => m.id); // every buyer; the rest go with the 5-minute job
  const whatsapp = waIds.length ? await whatsappLetters(waIds, { set, emailed: sentIds, userId: user ? user.id : null }).catch((e) => ({ sent: 0, skipped: e.message })) : { sent: 0 };
  await db.tx(async (t) => {
    for (const m of made) {
      const how = !m.hasEmail ? 'no email on file: send the letter by WhatsApp or courier, and collect an email address on the call'
        : sentIds.has(m.id) ? 'letter emailed' : why ? 'letter ready (not emailed: ' + why.replace(/\.$/, '') + ')' : tried.has(m.id) ? 'the email failed, see Demand letters' : 'letter ready, being emailed';
      await t.q("insert into follow_ups (booking_id, kind, outcome, note, next_date, created_by) values ($1, 'Note', 'Demand raised', $2, $3, $4)",
        [m.bookingId, `Demand for ${run.stage_name} raised (Rs. ${m.total} due by ${m.dueDate}); ${how}. Call on the due date if not paid.`.slice(0, 1000), run.due_date || m.dueDate, user ? user.id : null]);
    }
  });
  const noEmail = made.filter((m) => !m.hasEmail).length;
  return { letters: made.length, emailed: sentIds.size, noEmail, whatsapp: whatsapp.sent, whatsappNote: whatsapp.skipped || null, waiting: why ? 0 : made.filter((m) => m.hasEmail).length - results.length, notEmailed: why, errors: failed.length + results.filter((r) => r.error && r.error !== 'no email address').length };
}

// Demand-run letters still to go on WhatsApp (made in the last 3 days, never tried): 40 each time the job runs.
async function pendingWhatsapp(set) {
  if (!require('./whatsapp').configured()) return {};
  const rows = await db.q("select l.id from demand_letters l join bookings b on b.id = l.booking_id where b.status = 'active' and l.auto = 'run' and l.wa_sent_at is null and l.wa_error is null and l.created_at > now() - interval '3 days' order by l.id limit 40");
  if (!rows.length) return {};
  const w = await whatsappLetters(rows.map((x) => x.id), { set }).catch((e) => ({ sent: 0, skipped: e.message }));
  return { whatsapp: w.sent };
}

// The 5-minute mail job: automatic letters still waiting to be emailed (made in the last 3 days, never tried).
async function sendPendingAuto(limit = NOW_LIMIT) {
  const set = await settings();
  if (cannotEmail(set)) return { sent: 0, ...(await pendingWhatsapp(set)) };
  const rows = await db.q("select l.id from demand_letters l join bookings b on b.id = l.booking_id where b.status = 'active' and b.cancel_requested_at is null and l.auto is not null and l.sent_via is null and l.send_error is null and l.created_at > now() - interval '3 days' and exists (select 1 from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = l.booking_id and y.email like '%@%') order by l.id limit $1", [limit]);
  if (!rows.length) return { sent: 0, ...(await pendingWhatsapp(set)) };
  const r = await emailLetters(rows.map((x) => x.id), { set, note: 'Sent automatically.' });
  const ok = new Set(r.filter((x) => !x.error).map((x) => x.id));
  return { sent: r.filter((x) => !x.error).length, failed: r.filter((x) => x.error).length, ...(await pendingWhatsapp(set)) };
}

// Morning payment reminders, once per demand of each kind, only while the flat still owes money:
//   'before' — a short email 3 days before the due date (the demand letter they already have is attached again);
//   'after'  — Reminder I (with the delay charges) 7 days after the due date.
// Opening balances brought in from the old sheets are left out, so go-live doesn't email old dues to everyone.
async function reminders({ day } = {}) {
  const set = await settings();
  if (set.autoReminders === false) return { skipped: 'Automatic reminders are switched off in Letter settings.' };
  const why = cannotEmail(set);
  if (why) return { skipped: why };
  const d0 = day || today();
  const owing = `(bb.outstanding + bb.gst_outstanding) > ${Number(set.minDue) || 0}`;
  const due = await db.q(`select d.id, d.booking_id, d.due_date, case when d.due_date > $1::date then 'before' else 'after' end as kind
      from demands d join bookings b on b.id = d.booking_id join booking_balances bb on bb.booking_id = b.id
     where d.status = 'raised' and not d.opening and b.status = 'active' and ${owing}
       and not exists (select 1 from units u where u.id = b.unit_id and u.project_id = any($2::int[]))
       -- a project's own start (12 Dec 2026: Aspire uses the ERP's letters from its next demand on; earlier demands
       -- are followed up by its CRM team as before)
       and not exists (select 1 from units u join settings s on s.key = 'letters:p' || u.project_id where u.id = b.unit_id
                        and s.value->>'remindFrom' is not null and d.demand_date < (s.value->>'remindFrom')::date)
       and ((d.due_date > $1::date and d.due_date <= $1::date + 3) or (d.due_date <= $1::date - 7 and d.due_date > $1::date - 30))
       and not exists (select 1 from demand_reminders r where r.demand_id = d.id and r.kind = case when d.due_date > $1::date then 'before' else 'after' end)
     order by d.due_date limit 60`, [d0, (await heldProjects()).map((p) => p.id)]);
  const out = { before: 0, after: 0, noEmail: 0, failed: 0 };
  const done = new Set();
  const JF = require('./joint-flats'), pk = await JF.pairKeys(due.map((r) => r.booking_id));
  for (const r of due) {
    const once = JF.once(pk, r.booking_id) + ':' + r.kind; // two demands due together, or a jodi pair: one reminder
    let result = 'sent', letterId = null;
    try {
      if (done.has(once)) result = 'covered by another reminder';
      else if (r.kind === 'after') {
        // a Reminder I made on an earlier morning whose email failed is sent again rather than made twice
        const prev = await db.one("select l.id, (select bool_or(y.email like '%@%') from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = l.booking_id) as has_email from demand_letters l where l.booking_id = $1 and l.auto = 'after' and l.sent_at is null and l.created_at > now() - interval '10 days' order by l.id desc limit 1", [r.booking_id]);
        const m = prev ? { id: prev.id, hasEmail: !!prev.has_email } : await prepareOne({ bookingId: r.booking_id, type: 'Reminder I', letterDate: d0, set, auto: 'after' });
        letterId = m.id;
        const [x] = m.hasEmail ? await emailLetters([m.id], { set, note: 'Sent automatically 7 days after the due date.' }) : [null];
        await whatsappLetters([m.id], { set, emailed: new Set(x && !x.error ? [m.id] : []) }).catch(() => null);
        if (!m.hasEmail) result = 'no email on file: WhatsApp / print and courier';
        else if (x && x.error) result = 'error: ' + x.error;
      } else {
        const last = await db.one("select id from demand_letters where booking_id = $1 and letter_type = 'Demand Letter' order by created_at desc limit 1", [r.booking_id]);
        if (!last) result = 'no demand letter to remind about';
        else {
          letterId = last.id;
          // what is owed today (after any part payment), not the amount on the letter
          const now = await letterData(r.booking_id, 'Demand Letter', d0, set).catch(() => null);
          const [x] = await emailLetters([last.id], { set, note: 'Reminder sent automatically 3 days before the due date.', reminder: true, amountNow: now ? now.letter.total : null });
          if (x && x.error === 'no email address') result = 'no email on file: WhatsApp only';
          else if (x && x.error) result = 'error: ' + x.error;
          if (now && !result.startsWith('error')) await waNotice({ bookingId: r.booking_id, kind: 'reminder', set, params: [now.letter.name, rs(now.letter.total), now.letter.unit, dmy(r.due_date)] }).catch(() => null);
        }
      }
    } catch (e) { result = 'error: ' + e.message; }
    done.add(once);
    if (result.startsWith('error')) { out.failed++; continue; } // not marked done: tried again the next morning
    await db.q('insert into demand_reminders (demand_id, kind, letter_id, result) values ($1, $2, $3, $4) on conflict do nothing', [r.id, r.kind, letterId, result.slice(0, 300)]);
    if (result === 'sent') out[r.kind]++; else if (result.startsWith('no email')) out.noEmail++;
  }
  return out;
}

// WhatsApp: the demand letter itself as a PDF to every buyer with a mobile number (19 Nov 2026: not only to those
// without email), with the stage's architect's certificate added after the letter. Business-started WhatsApps must use
// a template Meta has approved (Letter settings):
//   waPdfTemplate    body {{1}} name, {{2}} flat, {{3}} amount, {{4}} due date, with a document header (the PDF,
//                    fetched from a signed ERP link)
//   waEmailTemplate  the same body without the document, used only when there is no PDF template
// Each letter goes on WhatsApp once (wa_sent_at). Until the ERP is live they go only to the test mobile in Letter settings.
async function whatsappLetters(letterIds, { set, emailed = new Set(), userId = null, again = false } = {}) {
  const wa = require('./whatsapp');
  set = set || await settings();
  if (!wa.configured()) return { sent: 0, skipped: 'WhatsApp is not connected yet' };
  if (!live() && !set.testMobile) return { sent: 0, skipped: 'no test mobile in Letter settings' };
  const template = set.waPdfTemplate || set.waEmailTemplate;
  if (!template) return { sent: 0, skipped: 'no WhatsApp template in Letter settings' };
  const rows = await db.q(`select l.id, l.booking_id, l.letter_type, l.figures, l.run_id, l.sent_via, b.sample,
      exists (select 1 from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = l.booking_id and y.email like '%@%') as has_email,
      (select y.phone from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = l.booking_id and coalesce(y.phone, '') <> '' order by a.seq limit 1) as phone
      from demand_letters l join bookings b on b.id = l.booking_id where l.id = any($1::int[]) ${again ? '' : 'and l.wa_sent_at is null'}`, [letterIds]);
  let sent = 0, skipped = 0; const errors = []; const cache = new Map();
  const held = await heldBookings(rows.map((l) => l.booking_id)), stale = await staleLetters(rows);
  for (const l of rows) {
    if (held.has(l.booking_id) || stale.has(l.id)) { skipped++; continue; }
    const f = l.figures;
    const phone = live() && !l.sample ? l.phone : set.testMobile;
    if (!set.waPdfTemplate && !l.has_email) { skipped++; continue; } // the text template says "sent to your email": not for them
    if (!phone) { errors.push({ id: l.id, error: 'no mobile number' }); await db.q('update demand_letters set wa_error = $2 where id = $1', [l.id, 'no mobile number']); continue; }
    try {
      const pdf = set.waPdfTemplate ? { content: await letterPdf(l, cache), url: wa.fileLink('letter', l.id), open: `/api/letters?pdf=${l.id}`, filename: `${f.unit}_${l.letter_type}.pdf`.replace(/\s+/g, '_') } : null;
      await wa.send({ bookingId: l.booking_id, phone, template, params: [f.name, f.unit, rs(f.total), dmy(f.dueDate)], userId, kind: 'letter', document: pdf });
      await db.q('update demand_letters set wa_sent_at = now(), wa_error = null where id = $1', [l.id]);
      // a buyer with no email: WhatsApp is how the letter was sent (one with email still gets the email by the mail job)
      await db.q("update demand_letters l set sent_via = 'whatsapp', sent_to = $2, sent_at = now() where l.id = $1 and l.sent_via is null and not exists (select 1 from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = l.booking_id and y.email like '%@%')", [l.id, phone]);
      sent++;
    } catch (e) { errors.push({ id: l.id, error: e.message }); await db.q('update demand_letters set wa_error = $2 where id = $1', [l.id, String(e.message).slice(0, 300)]); }
  }
  return { sent, skipped, errors: errors.length, firstError: errors[0] ? errors[0].error : null };
}

module.exports = { staleLetters, settingsFor, heldProjects, heldBookings, runPages, letterPdf, waNotice, dmy, rs, WA_TEMPLATES, whatsappLetters, reminders, afterRun, sendPendingAuto, TYPES, DEFAULTS, live, emails, words, settings, letterData, letterBanks, prepareOne, cannotEmail, emailLetters };
