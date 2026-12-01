// Notices of default and intention to cancel (Rafi Sir, 1 Dec 2026), sent from the ageing report.
//  - Agreement registered: notice as per the Agreement for Sale (no clause number, Rafi Sir 1 Dec 2026): 15 days to pay,
//    failing which the allotment is cancelled and the agreement terminated.
//  - Allotment only (no registered agreement): 15 days to pay and to fix the registration, failing which the allotment
//    stands cancelled; refund as per the allotment letter.
// The PDF is on the project letterhead (Dream Signature's images; other projects get a printed heading with the company
// name). The email goes from the legal@ mailbox (mailer account 'legal'). Every notice is kept in cancel_notices and on
// the flat's history. The actual cancellation still goes through Management's approval.
const db = require('./db');
const audit = require('./audit');
const mailer = require('./mailer');
const D = require('./demand-letter');
const { toPaise } = require('./money');
const { today } = require('./demands');

const CURE_DAYS = 15;
const fail = (status, message) => Object.assign(new Error(message), { status });
const inr = (n) => Math.round(Number(n) || 0).toLocaleString('en-IN');
const iso = (d) => (d instanceof Date ? d.toISOString() : String(d || '')).slice(0, 10);
const addDays = (s, n) => new Date(Date.parse(s) + n * 864e5).toISOString().slice(0, 10);
const dmy = (s) => { const [y, m, d] = iso(s).split('-'); return `${d}-${m}-${y}`; };
const emails = (s) => String(s || '').split(/[\s,;\/]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
const fy = (s) => { const [y, m] = iso(s).split('-').map(Number); const a = m >= 4 ? y : y - 1; return `${a}-${String(a + 1).slice(2)}`; };

// What the notice says, worked out now from the ledger
async function figures(bookingId, date = today()) {
  const b = await db.one(`select b.id, b.status, b.agreement_value, b.booking_date, b.registration_date, u.project_id, u.unit_no, u.floor, bl.name as building,
      p.name as project, p.code as project_code, c.name as company, bb.outstanding, bb.credit_av, bb.gst_outstanding
      from bookings b join units u on u.id = b.unit_id join projects p on p.id = u.project_id left join buildings bl on bl.id = u.building_id
      left join companies c on c.id = p.company_id join booking_balances bb on bb.booking_id = b.id where b.id = $1`, [bookingId]);
  if (!b) throw fail(404, 'Booking not found.');
  if (!['active', 'pending'].includes(b.status)) throw fail(409, `${b.unit_no}: the booking is ${b.status}.`);
  const ap = await db.q('select y.name, y.email, y.address, y.phone from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = $1 order by a.seq', [bookingId]);
  // in the plan's order: on booking first, then on registration, then the construction stages
  const ds = await db.q(`select d.stage_name, d.pct, d.amount, d.demand_date, d.due_date from demands d join bookings bk on bk.id = d.booking_id
      left join plan_stages s on s.plan_id = bk.plan_id and s.name = d.stage_name
      where d.booking_id = $1 and d.status = 'raised' and d.due_date <= $2 order by s.seq nulls last, d.due_date, d.id`, [bookingId, date]);
  // the oldest instalment not covered by what was received (AV + TDS)
  let credit = toPaise(b.credit_av), oldest = null;
  for (const d of ds) { const a = toPaise(d.amount); if (credit >= a) { credit -= a; continue; } oldest = d; break; }
  const demanded = ds.reduce((a, d) => a + Number(d.amount), 0);
  const received = Number(b.credit_av) || 0;
  const outstanding = Math.max(0, Math.round((demanded - received) * 100) / 100);
  return {
    bookingId, projectId: b.project_id, projectCode: b.project_code, project: b.project, company: b.company || 'Dream India',
    kind: b.registration_date ? 'agreement' : 'allotment', registrationDate: iso(b.registration_date) || null,
    unit: b.unit_no, where: [b.building, b.floor != null ? `floor ${b.floor}` : null].filter(Boolean).join(', '), bookingDate: iso(b.booking_date), av: Number(b.agreement_value),
    names: ap.map((a) => a.name).filter(Boolean), address: String(ap[0]?.address || '').split(/\n|,\s*(?=\S)/).map((x) => x.trim()).filter(Boolean).slice(0, 5),
    emails: [...new Set(ap.flatMap((a) => emails(a.email)))], phone: ap[0]?.phone || '',
    demands: ds.map((d) => ({ stage: d.stage_name, pct: Number(d.pct), date: iso(d.demand_date), due: iso(d.due_date), amount: Number(d.amount) })),
    demanded, received, outstanding, gstOutstanding: Number(b.gst_outstanding) || 0,
    oldestStage: oldest ? oldest.stage_name : null, days: oldest ? Math.round((Date.parse(date) - Date.parse(iso(oldest.due_date))) / 864e5) : 0,
  };
}

// A page heading for projects without letterhead images
class Plain extends D.Layout {
  newPage() {
    this.page = this.doc.addPage(D.W, D.H);
    const h = this.doc.plainHead || {};
    this.page.text(D.LEFT, 72, String(h.company || '').toUpperCase(), { font: 'B', size: 16 });
    this.page.text(D.LEFT, 90, String(h.project || ''), { size: 11 });
    this.page.line(D.LEFT, 100, D.RIGHT, 100);
    this.page.text(D.LEFT, 790, `${h.company || ''} · ${h.project || ''}`, { size: 8 });
    this.y = D.TOP - 10;
  }
}
const letterhead = (projectCode) => /SIGNATURE/i.test(projectCode || '');

function layout(doc, n) {
  const f = n.figures, L = letterhead(f.projectCode) ? new D.Layout(doc) : new Plain(doc);
  const B = (t, align) => ({ t, b: true, align });
  L.para([{ t: 'BY EMAIL AND REGISTERED POST A.D.', b: true }], { align: 'right', after: 6 });
  L.para(`Ref.: ${n.ref}`, { after: 0 });
  L.para(`Date: ${dmy(n.date)}`, { after: 12 });
  L.para('To,', { after: 0 });
  [f.names.join(' & ') || 'The Allottee', ...f.address, f.emails.length ? `Email: ${f.emails.join(' / ')}` : null].filter(Boolean).forEach((x) => L.para(x, { after: 0 }));
  L.space(12);
  const flat = `Flat No. ${f.unit}${f.where ? ', ' + f.where : ''}, ${f.project}`;
  const agreement = f.kind === 'agreement';
  L.para([{ t: agreement ? `Sub: Notice of default and of intention to cancel the allotment / terminate the Agreement for Sale – ${flat}` : `Sub: Notice of default and of intention to cancel the allotment – ${flat}`, b: true }]);
  L.para([{ t: 'Ref.: ', b: true }, { t: agreement ? `Your booking dated ${dmy(f.bookingDate)}; Agreement for Sale registered on ${dmy(f.registrationDate)}; our demand letters and reminders.` : `Your application / booking dated ${dmy(f.bookingDate)} and our allotment letter for the above flat; our demand letters and reminders.` }]);
  L.para('Dear Sir / Madam,');
  L.para(agreement ? 'Despite our demand letters and reminders, the following instalments payable by you under the payment schedule of your Agreement remain unpaid as on the date of this notice:'
    : `The above flat was allotted to you at an agreement value of Rs. ${inr(f.av)}, as per our allotment letter. As per the allotment letter, you were to pay the instalments below and to execute and register the Agreement for Sale. Despite our letters and reminders, the following remain unpaid as on the date of this notice:`);
  const rows = [[B('Sr.', 'center'), B('Instalment (stage)', 'center'), B('Demand date', 'center'), B('Due date', 'center'), B('Amount (Rs.)', 'center')]];
  f.demands.forEach((d, i) => rows.push([{ t: String(i + 1), align: 'center' }, d.stage + (d.pct ? ` (${d.pct}%)` : ''), { t: dmy(d.date), align: 'center' }, { t: dmy(d.due), align: 'center' }, { t: inr(d.amount), align: 'right' }]));
  rows.push(['', B('Total demanded'), '', '', B(inr(f.demanded), 'right')]);
  rows.push(['', B('Less: received from you (including TDS)'), '', '', B(inr(f.received), 'right')]);
  rows.push(['', B('Outstanding (flat cost)'), '', '', B(inr(f.outstanding), 'right')]);
  L.table(rows, [30, 225, 80, 80, 110.5]);
  L.space(8);
  L.para([{ t: 'The oldest unpaid instalment has been outstanding for ' }, { t: `${f.days} days`, b: true }, { t: `.${agreement ? '' : ' The Agreement for Sale for the flat has also not been executed and registered so far.'} The total above is the flat cost only; GST${f.gstOutstanding > 0 ? ` (Rs. ${inr(f.gstOutstanding)})` : ''} and interest for delayed payment are payable in addition${agreement ? ', as per your Agreement' : ', as per the terms of the allotment'}.` }]);
  if (agreement) {
    L.para([{ t: 'This is a breach of the payment terms of your Agreement. ' }, { t: `You are hereby called upon to pay the entire outstanding amount within ${CURE_DAYS} (fifteen) days of receipt of this notice`, b: true }, { t: ', to the bank accounts given in our demand letters, and to inform us of the payment.' }]);
    L.para([{ t: 'Please take notice that if the breach is not rectified within the said period, we shall, without any further notice, be entitled to ' }, { t: 'cancel the allotment and terminate the Agreement for Sale', b: true }, { t: ' in respect of the above flat, as per your Agreement for Sale, and to deal with the flat as we deem fit. On such termination, the amounts paid by you shall be refunded after deducting the amounts we are entitled to deduct under the Agreement, in the manner provided in it.' }]);
  } else {
    L.para([{ t: `You are hereby called upon, within ${CURE_DAYS} (fifteen) days of receipt of this notice, to:`, b: true }], { after: 4 });
    L.para('pay the entire outstanding amount above to the bank accounts given in our demand letters; and', { indent: 28, bullet: true, after: 4 });
    L.para('contact our CRM team to fix a date to execute and register the Agreement for Sale, with the stamp duty and registration charges payable by you.', { indent: 28, bullet: true, after: 8 });
    L.para([{ t: 'Please take notice that if you fail to do so within the said period, ' }, { t: 'the allotment of the above flat shall stand cancelled', b: true }, { t: ' without any further notice, and we shall be free to allot and sell the flat to any other person. In that event, the amount paid by you shall be refunded, without interest, after deducting the cancellation charges and other amounts as per your allotment letter, within the time and in the manner set out in it.' }]);
  }
  L.para('If you have already made the payment, please ignore this notice and share the payment details with us so that our records are updated. For any clarification, please contact our CRM team.');
  L.para(`This notice is issued without prejudice to all our other rights and remedies under the ${agreement ? 'Agreement' : 'terms of the allotment'} and the law.`, { after: 14 });
  L.para('Yours faithfully,');
  L.para([{ t: `For M/s. ${String(f.company).toUpperCase()}`, b: true }], { after: 26 });
  L.para([{ t: 'Authorised Signatory', b: true }], { after: 2 });
  L.para(`Legal Department${mailer.sender('legal') ? ' · ' + mailer.sender('legal') : ''}`, { after: 0 });
}

// the covers for registered post: one line per notice
function addressSheet(doc, list) {
  const L = new D.Layout(doc);
  L.para([{ t: `Registered post A.D. – addresses (${list.length} notices, ${dmy(today())})`, b: true }], { after: 8 });
  const rows = [[{ t: 'Sr.', b: true }, { t: 'Ref.', b: true }, { t: 'Flat', b: true }, { t: 'Addressee and address', b: true }, { t: 'RPAD no.', b: true }]];
  list.forEach((n, i) => rows.push([String(i + 1), n.ref, n.figures.unit, [n.figures.names.join(' & '), ...n.figures.address].join(', ') || 'Address not on file', '']));
  L.table(rows, [28, 112, 55, 250, 80.5]);
}

function pdf(list, { sheet = false } = {}) {
  const f0 = list[0].figures;
  const doc = D.newDoc(list.length === 1 ? `Notice – ${f0.project} ${f0.unit}` : `Notices of default – ${list.length}`);
  for (const n of list) { doc.plainHead = { company: n.figures.company, project: n.figures.project }; layout(doc, n); }
  if (sheet) addressSheet(doc, list);
  return doc.toBuffer();
}

// a preview (nothing saved) for one flat
async function preview(bookingId) {
  const f = await figures(bookingId);
  return pdf([{ ref: 'DRAFT', date: today(), figures: f }]);
}

// Send notices: each is saved (with its reference and figures as sent), emailed from legal@ and put on the flat's history.
async function send(user, bookingIds, { email = true } = {}) {
  if (email && !mailer.configured('legal')) throw fail(409, 'The legal@ mailbox is not connected yet (LEGAL_SMTP_USER and LEGAL_SMTP_PASS in Vercel). You can still save and print the notices without email.');
  const out = [], date = today(), cure = addDays(date, CURE_DAYS);
  let conn = null;
  try {
    for (const id of bookingIds) {
      let f;
      try { f = await figures(id, date); } catch (e) { out.push({ bookingId: id, error: e.message }); continue; }
      if (!(f.outstanding > 0)) { out.push({ bookingId: id, unit: f.unit, error: 'Nothing is outstanding now.' }); continue; }
      const row = await db.one(`insert into cancel_notices (project_id, booking_id, ref_no, kind, notice_date, cure_until, outstanding, days_overdue, figures, created_by)
          values ($1, $2, 'pending', $3, $4, $5, $6, $7, $8, $9) returning id`, [f.projectId, id, f.kind, date, cure, f.outstanding, f.days, JSON.stringify(f), user.id]);
      const ref = `DIR/LEGAL/${f.projectCode || 'P' + f.projectId}/${fy(date)}/${String(row.id).padStart(4, '0')}`;
      await db.q('update cancel_notices set ref_no = $2 where id = $1', [row.id, ref]);
      const n = { id: row.id, ref, date, figures: f };
      let mailed = null, err = null;
      if (email) {
        if (!f.emails.length) err = 'No email address for this buyer: print it for registered post.';
        else {
          try {
            if (!conn || !conn.alive) conn = await mailer.connect('legal');
            const flat = `Flat ${f.unit}, ${f.project}`;
            const text = `Dear ${f.names.join(' & ') || 'Sir / Madam'},\n\nPlease find attached our notice (Ref. ${ref}) regarding the unpaid instalments on ${flat}. Rs. ${inr(f.outstanding)} is outstanding, the oldest instalment for ${f.days} days.\n\n${f.kind === 'agreement' ? `Please pay the outstanding amount within ${CURE_DAYS} days of this notice. If it is not paid, we will be entitled to cancel the allotment and terminate the Agreement for Sale, as set out in the notice.` : `Please pay the outstanding amount and fix the registration of your Agreement for Sale within ${CURE_DAYS} days of this notice. If not, the allotment will stand cancelled, as set out in the notice.`}\n\nIf you have already paid, please reply to this email with the payment details.\n\nLegal Department\n${f.company}`;
            await conn.send({ to: f.emails, subject: `Notice of default and intention to cancel – ${flat}`, text, attachments: [{ filename: `Notice ${f.unit} ${dmy(date)}.pdf`, content: pdf([n]), type: 'application/pdf' }] });
            mailed = f.emails.join(', ');
          } catch (e) { err = 'Email failed: ' + e.message; conn = null; }
        }
      }
      await db.q('update cancel_notices set emailed_to = $2, emailed_at = case when $2::text is null then null else now() end, email_error = $3 where id = $1', [row.id, mailed, err]);
      await audit.record(db.q, { user, action: 'cancel-notice', entity: 'booking', entityId: id, projectId: f.projectId,
        after: { ref, kind: f.kind, outstanding: f.outstanding, days: f.days, cureUntil: cure, emailedTo: mailed }, note: `Notice of default and intention to cancel (${f.kind === 'agreement' ? 'as per the agreement' : 'as per the allotment letter'})${err ? ' · ' + err : ''}` });
      out.push({ bookingId: id, noticeId: row.id, unit: f.unit, ref, emailedTo: mailed, error: err });
    }
  } finally { if (conn) await conn.close().catch(() => {}); }
  return out;
}

// the saved notices, as sent, in one PDF with the address sheet (for printing and registered post)
async function printPdf(noticeIds) {
  const rows = await db.q('select id, ref_no, notice_date, figures from cancel_notices where id = any($1::int[]) order by id', [noticeIds]);
  if (!rows.length) throw fail(404, 'No notices to print.');
  await db.q('update cancel_notices set printed_at = coalesce(printed_at, now()) where id = any($1::int[])', [noticeIds]);
  return pdf(rows.map((r) => ({ id: r.id, ref: r.ref_no, date: iso(r.notice_date), figures: r.figures })), { sheet: true });
}

// the latest notice of each flat in a project, for the report
async function latest(projectId) {
  return db.q(`select distinct on (n.booking_id) n.id, n.booking_id, n.ref_no, n.kind, n.notice_date, n.cure_until, n.outstanding, n.emailed_to, n.email_error, n.printed_at, n.status
      from cancel_notices n where n.project_id = $1 and n.status = 'sent' order by n.booking_id, n.created_at desc`, [projectId]);
}

module.exports = { figures, preview, send, printPdf, latest, pdf, CURE_DAYS };
