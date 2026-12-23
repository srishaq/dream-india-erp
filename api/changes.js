// Changes waiting for approval (lib/changes.js). GET ?status=pending|approved|rejected|all → the list (approvers see all,
// others their own). POST {action:'receipt', id, amount, date, splits, reason} asks; {action:'decide', id, approve, note} decides.
const db = require('../lib/db');
const auth = require('../lib/auth');
const C = require('../lib/changes');
const { has } = require('../lib/roles');
const { needProject } = require('../lib/access');
const { route, fail, str, intOr } = require('../lib/http');

// anyone who enters receipts may ask (CRM Team too, 24 Nov 2026); the change is made only when Rafi Sir or Sameer approves
const canAsk = (u) => ['booking.approve', 'receipt.approve', 'accounts.manage', 'receipt.enter'].some((p) => has(u, p));

module.exports = route({
  GET: async (req, res) => {
    const u = await auth.guard(req, res, null); if (!u) return;
    const st = ['pending', 'approved', 'rejected', 'all'].includes(req.query.status) ? req.query.status : 'pending';
    const rows = await C.list(u, { status: st });
    const n = (await db.one("select count(*)::int as n from change_requests where status = 'pending'")).n;
    return res.json({ rows, approver: C.isApprover(u) || C.kindsFor(u).length > 0, canAsk: canAsk(u), pending: n });
  },
  POST: async (req, res, b) => {
    const u = await auth.guard(req, res, null); if (!u) return;
    if (b.action === 'decide') return res.json(await C.decide(u, intOr(b.id), b.approve === true, str(b.note, 300)));
    if (b.action === 'receipt') {
      if (!canAsk(u)) throw fail(403, 'Your role does not allow this.');
      const r = await db.one('select r.*, u.unit_no from receipts r join bookings bk on bk.id = r.booking_id join units u on u.id = bk.unit_id where r.id = $1', [intOr(b.id)]);
      if (!r) throw fail(404, 'Receipt not found.');
      needProject(u, r.project_id);
      if (['rejected', 'reversed'].includes(r.status)) throw fail(409, `This receipt is ${r.status}.`);
      const ch = await C.receiptChange(u, r, b);
      const out = await C.create({ user: u, kind: 'receipt', entityId: r.id, projectId: r.project_id, bookingId: r.booking_id, title: `the receipt of ${r.unit_no} dated ${String(r.received_on instanceof Date ? r.received_on.toISOString() : r.received_on).slice(0, 10)}`, summary: ch.summary, before: ch.before, after: ch.after, reason: str(b.reason, 300) });
      return res.json({ ok: true, pending: true, id: out.id, notified: out.notified });
    }
    // a payment the buyer showed (UTR, screenshot) that never reached the bank, e.g. a failed or returned NEFT (Rafi Sir with
    // Head CRM, 23 Dec 2026): never deleted; CRM asks, and once Rafi Sir or Sameer approves it no longer counts, with the
    // reason kept, so if the buyer later says they paid, the record shows it was entered and never received
    if (b.action === 'receipt-not-received') {
      if (!canAsk(u)) throw fail(403, 'Your role does not allow this.');
      const r = await db.one('select r.*, u.unit_no from receipts r join bookings bk on bk.id = r.booking_id join units u on u.id = bk.unit_id where r.id = $1', [intOr(b.id)]);
      if (!r) throw fail(404, 'Receipt not found.');
      needProject(u, r.project_id);
      if (!['pending', 'approved'].includes(r.status)) throw fail(409, `This receipt is ${r.status}.`);
      const reason = str(b.reason, 300); if (!reason) throw fail(400, 'Say how you know it was not received (e.g. "NEFT returned to the buyer, Accounts confirmed on 20 Dec").');
      const amt = '₹' + Number(r.amount).toLocaleString('en-IN');
      const made = C.kindsFor(u).includes('receipt-not-received');
      const out = await (made ? C.makeNow : C.create)({ user: u, kind: 'receipt-not-received', entityId: r.id, projectId: r.project_id, bookingId: r.booking_id,
        title: `the receipt of ${r.unit_no} (${amt}, ${String(r.received_on instanceof Date ? r.received_on.toISOString() : r.received_on).slice(0, 10)}): payment not received`,
        summary: `Mark ${amt}${r.instrument_no ? ', UTR / cheque ' + r.instrument_no : ''} as NOT RECEIVED. It stops counting in the buyer's payments; the entry stays on record.`,
        before: { status: r.status }, after: { status: 'reversed' }, reason });
      return res.json({ ok: true, pending: !made, done: made, id: out.id, notified: out.notified || null });
    }
    // send the approval email (and WhatsApp) again: by the person who asked, or an approver
    if (b.action === 'remind') {
      const cr = await db.one('select c.*, ru.name as requested_by_name from change_requests c left join users ru on ru.id = c.requested_by where c.id = $1', [intOr(b.id)]);
      if (!cr) throw fail(404, 'Request not found.');
      if (cr.status !== 'pending') throw fail(409, `Already ${cr.status}.`);
      if (!C.isApprover(u) && cr.requested_by !== u.id) throw fail(403, 'Your role does not allow this.');
      return res.json({ ok: true, notified: await C.notify(cr) });
    }
    throw fail(400, 'Unknown action.');
  },
});
