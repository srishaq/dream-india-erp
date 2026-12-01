// Daily To-Do of the CRM and Accounts teams.
// Every morning at 9 am (cron job=morning) the audit looks over the books and the CRM and writes what it finds as
// today's to-do items, one per finding (source 'audit'). People add their own tasks too (source 'own'); an own task
// stays on the list, day after day, until it is ticked. An audit item found again the next morning keeps the date it
// was first found ("open since"), so a line nobody clears shows how long it has waited.
// The Accounts audit is also emailed to the accounts mailbox (test address only until ERP_LIVE=1).
const db = require('./db');
const acc = require('./accounts');
const mailer = require('./mailer');
const { has } = require('./roles');
const { today: istToday } = require('./demands');

const books_ = require('./book'); // the request's books (Prime Realtors or Dream India Builders)
const DEPTS = {
  crm: { label: 'Sales & CRM', view: ['demand.raise', 'booking.create', 'booking.approve', 'ledger.view'], edit: ['demand.raise', 'booking.create', 'booking.approve'], run: ['booking.approve', 'users.manage'] },
  accounts: { label: 'Accounts', view: ['accounts.view'], edit: ['accounts.enter', 'accounts.manage'], run: ['accounts.manage', 'users.manage', 'accounts.audit.run'] },
};
const can = (u, dept, what) => !!DEPTS[dept] && DEPTS[dept][what].some((p) => has(u, p));
const n = (v) => Number(v) || 0;
const inr = (v) => '₹' + Math.round(n(v)).toLocaleString('en-IN');
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10));
const fmtD = (d) => { const [y, m, dd] = iso(d).split('-'); return y ? `${dd}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m - 1]}-${y}` : ''; };
const addDays = (d, k) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
const slug = (s) => String(s).toLowerCase().replace(/\(since [^)]*\)/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const safe = async (f, fallback) => { try { return await f(); } catch (e) { console.error('daily-tasks:', e.message); return fallback; } };

const GO = (g) => (g === 'balances' ? '#/balances' : g === 'checks' ? '#/checks' : g === 'bankauto' ? '#/bankauto' : '#/reg-' + g);
const HIGH = new Set(['balances', 'checks', 'bankauto']);

// Every list is one project's: Dream Signature's team never sees Dream Aspire's flats and the other way round
// (23 Nov 2026). The project comes from the request (the project picker), or the caller passes it; the books follow
// the project (Prime Realtors for Signature, Dream India Builders for Aspire).
async function signatureId() { return (await db.one("select id from projects where code = 'SIGNATURE'"))?.id || (await db.one('select id from projects order by id limit 1'))?.id || null; }
async function projectOf(projectId) { return +(projectId || books_.project() || (books_.cur() !== 'signature' && (await books_.projectId())) || (await signatureId())) || null; }
// people who may see this project (a per-person line goes only to them)
async function onProject(ids, pid) {
  if (!ids.length) return [];
  return db.q(`select u.id, u.name from users u where u.id = any($1) and not u.disabled
      and (u.all_projects or u.role = 'admin' or exists (select 1 from user_projects p where p.user_id = u.id and p.project_id = $2))`, [ids, pid]);
}

// Cancelled flats (refund list) that the CRM still shows as booked to the same buyer, and those not found in the books.
async function cancelledFlags() {
  const canc = require('./cancellations');
  const rows = await canc.calc(await db.q('select * from acc_cancellations where book = $1 order by cancel_date nulls last, id', [books_.cur()]));
  return { still: rows.filter((r) => /CRM not cancelled/.test(r.crm_now)), notInBooks: rows.filter((r) => /^Not found/.test(r.books_check) && !canc.refunded(r.refund_status)), pending: rows.filter((r) => !canc.refunded(r.refund_status)) };
}
async function tallyGaps(projectId) {
  const s = await require('./books-vs-crm').summary(projectId);
  const off = s.rows.filter((r) => !['Agrees', 'Nothing received'].includes(r.state));
  return { n: off.length, more: off.filter((r) => r.state === 'More in the books').length, less: off.filter((r) => r.state === 'More in the CRM').length };
}
async function bounced(t) {
  return db.q("select id, ref_id, txn_date, amount, payer_name, unit_no, bank from acc_receipts where book = $1 and cheque_status = 'Bounced' and txn_date >= $2 order by txn_date desc", [books_.cur(), addDays(t, -7)]);
}

// ---------- the Accounts audit ----------
async function accountsFindings(t, projectId) {
  const out = [];
  const pid = await projectOf(projectId);
  // TDS deducted on our payments last month is deposited by the 7th (PDCs: only once the cheque has cleared).
  // Every earlier month still not deposited is listed, not only last month. Due: the 7th of the next month, but
  // 30 April for March's TDS.
  {
    const d0 = new Date(t + 'T00:00:00Z');
    const prevEnd = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), 0)).toISOString().slice(0, 10);
    const months = await safe(() => db.q(`select to_char(txn_date, 'YYYY-MM') as ym, count(*)::int as n, coalesce(sum(tds_deducted), 0) as amt from acc_payments
      where book = $1 and txn_date <= $2 and tds_deducted > 0 and tds_deposited_on is null group by 1 order by 1`, [books_.cur(), prevEnd]), []);
    for (const r of months) {
      const [y, m] = r.ym.split('-').map(Number);
      const from = `${r.ym}-01`, to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      const dueOn = m === 3 ? `${y}-04-30` : new Date(Date.UTC(y, m, 7)).toISOString().slice(0, 10);
      const by = m === 3 ? '30 April' : 'the 7th';
      const late = t > dueOn, left = Math.round((Date.parse(dueOn) - Date.parse(t)) / 864e5);
      const mon = new Date(from + 'T00:00:00Z').toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      out.push({ key: 'tds-deposit-' + r.ym, title: !late ? `Deposit ${mon}'s TDS by ${by}: ${inr(r.amt)} on ${r.n} payment${r.n > 1 ? 's' : ''}` : `${mon}'s TDS is late: ${inr(r.amt)} on ${r.n} payment${r.n > 1 ? 's' : ''} not deposited (due ${fmtD(dueOn)})`,
        detail: `TDS deducted on Payments Out dated ${fmtD(from)} to ${fmtD(to)} with no deposit date. Pay the challan, then fill TDS Challan No. and TDS Deposited On on each payment.${late ? ` Interest runs from ${fmtD(dueOn)}.` : ''}`, count: r.n, link: '#/reg-payments', priority: late || left <= 2 ? 'high' : 'normal' });
    }
  }
  // Yesterday's closing balances (filled from the 7 pm statements) confirmed by Accounts
  {
    const last = await safe(() => db.one('select max(on_date) as d from acc_bank_stated where on_date < $1', [t]), null);
    const ld = last && last.d ? iso(last.d) : null;
    if (ld && !(await safe(() => db.one('select 1 as x from job_marks where key = $1', ['daily-confirm:' + ld]), null))) out.push({ key: 'daily-confirm', title: `Confirm the closing bank balances for ${fmtD(ld)}`, detail: 'The day\'s receipts, payments and bank balances came in from the statements. Check Closing against Balance per Bank and press Confirm on the Daily Bank Balance page.', link: '#/balances', priority: 'normal' });
  }
  // Purchase bills Accounts approved, still to pay
  {
    const bills = await safe(() => acc.approvedBills(), []);
    const cpb = await safe(() => require('./cp-bills').finding(), null);
    if (cpb) out.push(cpb); // brokerage bills partners sent on the partner portal, still to check
    if (bills.length) out.push({ key: 'po-to-pay', title: `Approved purchase bills to pay: ${bills.length} (${inr(bills.reduce((a, b) => a + n(b.amount), 0))})`, detail: `${bills.slice(0, 6).map((b) => `${b.vendor || 'vendor'} ${inr(b.amount)}`).join(', ')}${bills.length > 6 ? ' …' : ''}. Pay each one from Payments Out (Add a row, then choose the bill), so the order is marked Paid.`, count: bills.length, link: '#/reg-payments', priority: 'normal' });
  }
  const td = await acc.todo();
  for (const x of td.items) {
    if (x.ok || x.n == null) continue;
    if (x.go === 'compliance' || x.go === 'pdc') continue; // listed one by one below
    out.push({ key: 'todo-' + slug(x.task), title: `${x.task}: ${x.n.toLocaleString('en-IN')}`, detail: x.refs && x.refs.length ? `${x.what} IDs: ${x.refs.slice(0, 25).join(', ')}${x.n > 25 ? ` and ${x.n - 25} more` : ''}.` : x.what, count: x.n, link: GO(x.go) + (x.filter ? '?filter=' + x.filter : ''), priority: HIGH.has(x.go) || /overdue/i.test(x.task) ? 'high' : 'normal' });
  }
  for (const p of await db.q("select * from acc_pdc where book = $1 and coalesce(cheque_status, 'Issued') = 'Issued' and due_date between $2 and $3 order by due_date, id", [books_.cur(), t, addDays(t, 2)])) {
    out.push({ key: 'pdc-' + p.id, title: `PDC ${inr(p.amount)} to ${p.issued_to || '—'} is due ${iso(p.due_date) === t ? 'today' : 'on ' + fmtD(p.due_date)}`, detail: `Keep enough balance in ${p.bank || 'the bank'} so ${p.cheque_no ? 'cheque ' + p.cheque_no : 'the cheque'} clears. Deposit the TDS on this payment only after it has cleared.`, link: '#/reg-pdc', priority: 'high' });
  }
  // compliance: one line each for what is due in the next 3 days or late by up to 15 days; older ones as one line
  // (usually filed already and the register not updated)
  const comp = await db.q("select id, compliance, period, due_date from acc_compliance where book = $1 and coalesce(status, 'Pending') = 'Pending' and due_date <= $2 order by due_date", [books_.cur(), addDays(t, 3)]);
  const lateBy = (c) => Math.round((Date.parse(t) - Date.parse(iso(c.due_date))) / 864e5);
  const old = comp.filter((c) => lateBy(c) > 15);
  if (old.length) out.push({ key: 'comp-old', title: `Compliance items more than 15 days overdue: ${old.length}`, detail: `Oldest: ${old[0].compliance}${old[0].period ? ' (' + old[0].period + ')' : ''}, due ${fmtD(old[0].due_date)}. If filed or paid, set Status to Complied with the date and acknowledgement; if not, file them now.`, count: old.length, link: '#/reg-compliance', priority: 'high' });
  for (const c of comp.filter((c) => lateBy(c) <= 15)) {
    const late = lateBy(c);
    out.push({ key: 'comp-' + c.id, title: `${c.compliance}${c.period ? ' (' + c.period + ')' : ''} ${late > 0 ? `was due ${fmtD(c.due_date)}, ${late} day${late > 1 ? 's' : ''} late` : late === 0 ? 'is due today' : 'is due ' + fmtD(c.due_date)}`, detail: 'File or pay it, then set Status to Complied with the date and acknowledgement.', link: '#/reg-compliance', priority: late >= 0 ? 'high' : 'normal' });
  }
  for (const r of await safe(() => acc.pdcTdsIssues(), [])) {
    out.push({ key: 'pdc-tds-' + r.id, title: `PDC ${inr(r.amount)} to ${r.issued_to || '—'}: ${r.tds_check}`, detail: `TDS of ${inr(r.tds_amount)} was deposited on ${fmtD(r.tds_paid_on)}${r.tds_challan ? ' (challan ' + r.tds_challan + ')' : ''}. Cheque: ${r.cleared}. TDS on a PDC is deposited only after the cheque clears.`, link: '#/reg-pdc', priority: 'high' });
  }
  for (const r of await safe(() => bounced(t), [])) {
    out.push({ key: 'bounced-' + r.id, title: `Cheque returned: ${r.ref_id ? r.ref_id + ', ' : ''}${inr(r.amount)}${r.unit_no ? ' on ' + r.unit_no : ''}${r.payer_name ? ' (' + r.payer_name + ')' : ''}, ${fmtD(r.txn_date)}`, detail: 'Tell the CRM team so they follow up with the buyer, and check the bank charges were entered.', link: '#/reg-receipts' + (r.ref_id ? '?q=' + encodeURIComponent(r.ref_id) : ''), priority: 'high' });
  }
  const g = pid && books_.cur() === 'signature' ? await safe(() => tallyGaps(pid), null) : null;
  if (g && g.n) out.push({ key: 'tally-crm', title: `Flats where Tally and the CRM receipts differ: ${g.n}`, detail: `${g.more} with more in Tally, ${g.less} with more in the CRM. Work down the Tally vs CRM page with the CRM team.`, count: g.n, link: '#/bookscrm', priority: 'normal' });
  const cf = await safe(cancelledFlags, null);
  if (cf) {
    if (cf.still.length) out.push({ key: 'canc-still-crm', title: `Cancelled flats still booked in the CRM: ${cf.still.length}`, detail: `${cf.still.slice(0, 8).map((r) => r.unit_no).join(', ')}${cf.still.length > 8 ? '…' : ''}. Ask the CRM team to cancel these bookings.`, count: cf.still.length, link: '#/reg-cancellations', priority: 'normal' });
    if (cf.notInBooks.length) out.push({ key: 'canc-not-books', title: `Pending refunds not found in Tally: ${cf.notInBooks.length}`, detail: 'Check the buyer name on the refund list against the Tally ledger for that flat.', count: cf.notInBooks.length, link: '#/reg-cancellations', priority: 'normal' });
    if (cf.pending.length) out.push({ key: 'canc-pending', title: `Cancelled flats with refund still to pay: ${cf.pending.length} (${inr(cf.pending.reduce((a, r) => a + n(r.to_refund), 0))})`, detail: 'Update the Refund Status as each refund is paid.', count: cf.pending.length, link: '#/reg-cancellations', priority: 'normal' });
  }
  const pend = await safe(() => db.one("select count(*)::int as n, count(*) filter (where bank_status = 'cleared')::int as inbank from receipts where status = 'pending' and project_id = $1", [pid]), { n: 0, inbank: 0 });
  if (pend.n) out.push({ key: 'receipts-approve', title: `CRM receipts waiting for Head Accounts approval: ${pend.n}${pend.inbank ? ` (${pend.inbank} already found in the bank)` : ''}`, detail: 'Cheques whose number and amount match the bank statement are approved by themselves. These need a look: approve each one once it is in the bank.', count: pend.n, link: '#/receipts', priority: 'normal' });
  for (const f of await safe(() => require('./cheque-match').findings(t), [])) out.push(f);
  const sdrDup = await safe(() => db.q("select unit_no, count(*)::int as n from sdr_challans where status <> 'cancelled' and kind in ('stamp_duty', 'both') and project_id = $1 group by unit_no having count(*) > 1", [pid]), []);
  if (sdrDup.length) out.push({ key: 'sdr-duplicates', title: `Flats with two stamp duty challans: ${sdrDup.length}`, detail: `${sdrDup.slice(0, 8).map((x) => x.unit_no).join(', ')}. Check each one and claim a refund for a challan that was not used.`, count: sdrDup.length, link: '#/sdr', priority: 'high' });
  return out;
}

// ---------- the CRM list ----------
async function crmFindings(t, projectId) {
  const out = [];
  const pid = await projectOf(projectId);
  const one = async (sql, a = []) => (await safe(() => db.one(sql, a), { n: 0 })).n || 0;
  if (pid) {
    const fu = await safe(() => db.one(`select count(*) filter (where f.next_date is null or f.next_date <= $2)::int as due,
          count(*) filter (where f.id is null)::int as never,
          count(*) filter (where f.promise_date < $2 and (bb.last_receipt is null or bb.last_receipt < f.created_at::date))::int as broken
        from bookings b join units u on u.id = b.unit_id join booking_balances bb on bb.booking_id = b.id
        left join lateral (select * from follow_ups z where z.booking_id = b.id order by z.created_at desc limit 1) f on true
       where u.project_id = $1 and b.status = 'active' and bb.overdue + bb.gst_outstanding > 0`, [pid, t]), { due: 0, never: 0, broken: 0 });
    if (fu.due) out.push({ key: 'fu-due', title: `Buyers to call today: ${fu.due}`, detail: 'Buyers with dues whose next follow-up date is today or earlier. Log every call, WhatsApp or promise.', count: fu.due, link: '#/flats?f=call', priority: 'high' });
    // Each CRM person's own call list: flats given to them, else the flats of their wing (CRM teams on the Inbox page).
    const teams = await safe(() => require('./comms-notify').teams(), {});
    if (fu.due && Object.keys(teams).length) {
      const due = await safe(() => db.q(`select u.unit_no, bl.code as wing, b.crm_user_id
          from bookings b join units u on u.id = b.unit_id join buildings bl on bl.id = u.building_id join booking_balances bb on bb.booking_id = b.id
          left join lateral (select * from follow_ups z where z.booking_id = b.id order by z.created_at desc limit 1) f on true
         where u.project_id = $1 and b.status = 'active' and bb.overdue + bb.gst_outstanding > 0 and (f.next_date is null or f.next_date <= $2) order by u.unit_no`, [pid, t]), []);
      const per = new Map();
      for (const r of due) {
        const who = r.crm_user_id ? [r.crm_user_id] : (teams[r.wing] || []).map(Number).filter(Boolean);
        for (const id of who) { if (!per.has(id)) per.set(id, []); per.get(id).push(r); }
      }
      const people = await onProject([...per.keys()], pid);
      for (const p of people) {
        const list = per.get(p.id), wings = [...new Set(list.map((x) => x.wing))].sort();
        out.push({ key: 'fu-due-' + p.id, assignedTo: p.id, title: `${p.name}: your buyers to call today: ${list.length}`, detail: `${wings.length ? 'Wing ' + wings.join(', ') + ': ' : ''}${list.slice(0, 12).map((x) => x.unit_no).join(', ')}${list.length > 12 ? ' …' : ''}. Log every call, WhatsApp or promise.`, count: list.length, link: `#/flats?f=call&who=${p.id}`, priority: 'high' });
      }
    }
    // Each CRM person's own promises to pay (Niha, 1 Dec 2026): due today, and broken, for the flats given to them or their wing.
    if (Object.keys(teams).length) {
      const pr = await safe(() => db.q(`select u.unit_no, bl.code as wing, b.crm_user_id, f.promise_date, f.promise_amount,
            (f.promise_date < $2 and (bb.last_receipt is null or bb.last_receipt < f.created_at::date)) as broken
          from bookings b join units u on u.id = b.unit_id join buildings bl on bl.id = u.building_id join booking_balances bb on bb.booking_id = b.id
          join lateral (select * from follow_ups z where z.booking_id = b.id order by z.created_at desc limit 1) f on true
         where u.project_id = $1 and b.status = 'active' and bb.overdue + bb.gst_outstanding > 0 and f.promise_date is not null and f.promise_date <= $2
         order by f.promise_date, u.unit_no`, [pid, t]), []);
      const per = new Map();
      for (const r of pr) {
        const who = r.crm_user_id ? [r.crm_user_id] : (teams[r.wing] || []).map(Number).filter(Boolean);
        for (const id of who) { if (!per.has(id)) per.set(id, { today: [], broken: [] }); per.get(id)[r.broken ? 'broken' : 'today'].push(r); }
      }
      const units = (l) => `${l.slice(0, 12).map((x) => x.unit_no + (x.promise_amount ? ' ' + inr(x.promise_amount) : '')).join(', ')}${l.length > 12 ? ' …' : ''}`;
      for (const p of await onProject([...per.keys()], pid)) {
        const x = per.get(p.id);
        if (x.today.length) out.push({ key: 'pr-today-' + p.id, assignedTo: p.id, title: `${p.name}: your promises to pay due today: ${x.today.length}`, detail: `${units(x.today)}. Check the money came in; call if it has not.`, count: x.today.length, link: `#/flats?f=call&who=${p.id}`, priority: 'high' });
        if (x.broken.length) out.push({ key: 'pr-broken-' + p.id, assignedTo: p.id, title: `${p.name}: your broken promises to pay: ${x.broken.length}`, detail: `${units(x.broken)}. The promised date passed with nothing received. Call these first.`, count: x.broken.length, link: `#/flats?f=broken&who=${p.id}`, priority: 'high' });
      }
    }
    if (fu.broken) out.push({ key: 'fu-broken', title: `Promises to pay that were broken: ${fu.broken}`, detail: 'The promised date passed with nothing received. Call these first.', count: fu.broken, link: '#/flats?f=broken', priority: 'high' });
    if (fu.never) out.push({ key: 'fu-never', title: `Buyers with dues never followed up: ${fu.never}`, detail: 'Make the first call and log it.', count: fu.never, link: '#/flats?f=never', priority: 'normal' });
  }
  // registrations coming up (the registration line-up that was on the old dashboard's Important dates)
  const regs = await safe(() => db.q(`select u.unit_no, b.registration_appointment as d from bookings b join units u on u.id = b.unit_id
      where u.project_id = $2 and b.status = 'active' and b.registration_date is null and b.registration_appointment between $1::date and ($1::date + 7) order by b.registration_appointment, u.unit_no`, [t, pid]), []);
  if (regs.length) out.push({ key: 'reg-week', title: `Registrations in the next 7 days: ${regs.length}`, detail: regs.slice(0, 10).map((x) => `${x.unit_no} on ${fmtD(x.d)}`).join(', ') + (regs.length > 10 ? ' …' : '') + '. Check the papers, stamp duty and the buyer’s appointment.', count: regs.length, link: '#/flats?f=regpending', priority: regs.some((x) => String(x.d instanceof Date ? x.d.toISOString() : x.d).slice(0, 10) <= t) ? 'high' : 'normal' });
  const rep = await one("select count(*)::int as n from communications c where c.direction = 'in' and c.status <> 'dismissed' and c.read_at is null and exists (select 1 from bookings b join units u on u.id = b.unit_id where b.id = c.booking_id and u.project_id = $1)", [pid]);
  if (rep) out.push({ key: 'comms-new', title: `Messages from buyers not read yet: ${rep}`, detail: 'Email replies and WhatsApps are in each buyer\'s Communication record. Read and answer them, and link any that the ERP could not match.', count: rep, link: '#/comms', priority: 'high' });
  const bk = await one("select count(*)::int as n from bookings b join units u on u.id = b.unit_id where b.status = 'pending' and u.project_id = $1", [pid]);
  if (bk) out.push({ key: 'bookings-approve', title: `Bookings waiting for Head CRM approval: ${bk}`, detail: 'Check the cost sheet and KYC, then approve.', count: bk, link: '#/flats?f=approval', priority: 'normal' });
  const dr = await one("select count(*)::int as n from demand_runs where status = 'draft' and project_id = $1", [pid]);
  if (dr) out.push({ key: 'demands-approve', title: `Demand runs waiting for approval: ${dr}`, detail: 'Head CRM approves; then the letters can go.', count: dr, link: '#/demands', priority: 'normal' });
  const cr = await safe(() => db.q(`select u.unit_no from demand_letters l join bookings b on b.id = l.booking_id join units u on u.id = b.unit_id
      where u.project_id = $1 and b.status = 'active' and l.sent_at is null and l.created_at > now() - interval '60 days' and l.id = (select max(x.id) from demand_letters x where x.booking_id = l.booking_id)
        and not exists (select 1 from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = l.booking_id and y.email like '%@%') order by u.unit_no`, [pid]), []);
  if (cr.length) out.push({ key: 'letters-courier', title: `Demand letters to print and courier: ${cr.length}`, detail: `${cr.slice(0, 10).map((x) => x.unit_no).join(', ')}${cr.length > 10 ? ' …' : ''}. These buyers have no email on file. Print all from the Demand letters page, courier them, mark them couriered, and get an email address on the next call.`, count: cr.length, link: '#/letters', priority: 'high' });
  const dl = await one('select count(*)::int as n from demand_letters l join bookings b on b.id = l.booking_id join units u on u.id = b.unit_id where l.sent_at is null and u.project_id = $1', [pid]);
  if (dl) out.push({ key: 'letters-unsent', title: `Demand letters not sent yet: ${dl}`, detail: 'Send by email or courier and record how it went.', count: dl, link: '#/letters', priority: 'normal' });
  const vi = await one("select count(*)::int as n from import_issues where status = 'open' and project_id = $1", [pid]);
  if (vi) out.push({ key: 'verify-open', title: `Items from the CRM sheet still to verify: ${vi}`, detail: 'Check each one against the file and close it.', count: vi, link: '#/verify', priority: 'normal' });
  const cf = await safe(cancelledFlags, null);
  // a task about one flat opens that flat's file
  const flatLink = await safe(async () => { const m = new Map((await db.q("select u.unit_no, b.id from bookings b join units u on u.id = b.unit_id where b.status = 'active' and u.project_id = $1", [pid])).map((x) => [String(x.unit_no).toUpperCase(), x.id]));
    return (unit, fallback) => (unit && m.get(String(unit).toUpperCase()) ? `#/booking/${m.get(String(unit).toUpperCase())}` : fallback); }, (u, f) => f);
  const who = (s) => String(s || '').replace(/^[AB]\s*[-/]?\s*\d{3,4}\s*[-–]?\s*/i, '').trim();
  for (const r of (cf ? cf.still : []).slice(0, 15)) out.push({ key: 'canc-' + r.id, title: `${r.unit_no}: ${who(r.client) || 'the buyer'} is on the cancelled flats list${r.cancel_date ? ' (cancelled ' + fmtD(r.cancel_date) + ')' : ''} but the CRM still shows the booking`, detail: 'Accounts has it on the cancelled flats list. Cancel the booking in the CRM, or tell Accounts if the cancellation was reversed.', link: flatLink(r.unit_no, '#/flats'), priority: 'high' });
  for (const r of await safe(() => bounced(t), [])) out.push({ key: 'bounced-' + r.id, title: `Cheque returned: ${inr(r.amount)}${r.unit_no ? ' on ' + r.unit_no : ''}${r.payer_name ? ' (' + r.payer_name + ')' : ''}`, detail: 'Call the buyer today for a fresh payment and log the follow-up.', link: flatLink(r.unit_no, '#/flats?f=call'), priority: 'high' });
  const g = pid && books_.cur() === 'signature' ? await safe(() => tallyGaps(pid), null) : null;
  if (g && g.n) out.push({ key: 'tally-crm', title: `Flats where the CRM and Tally receipts differ: ${g.n}`, detail: 'Go through the Tally vs CRM page with Accounts and correct the CRM sheet where it is wrong.', count: g.n, link: '#/bookscrm', priority: 'normal' });
  const wt = await safe(() => require('./comms').waiting(24, pid), []);
  if (wt.length) out.push({ key: 'replies-waiting', title: `Buyers waiting more than a day for our reply: ${wt.length}`, detail: `${wt.slice(0, 8).map((x) => `${x.unit_no} (${x.channel === 'whatsapp' ? 'WhatsApp' : 'email'}, ${Math.round(x.hours / 24)} day${Math.round(x.hours / 24) === 1 ? '' : 's'})`).join(', ')}${wt.length > 8 ? ' and more' : ''}. Reply from the flat's Communication panel, or mark "No reply needed".`, count: wt.length, link: '#/comms?f=waiting', priority: wt.some((x) => x.hours > 72) ? 'high' : 'normal' });
  return out;
}

// Runs the audit for a team and writes today's items. Running it again the same day updates the counts, adds new
// findings and ticks off (as cleared) the ones no longer found; what people ticked stays ticked.
async function run(dept, { trigger = 'manual', user = null, today = istToday(), mail = dept === 'accounts', projectId = null } = {}) {
  if (!DEPTS[dept]) throw Object.assign(new Error('Unknown team.'), { status: 400 });
  const pid = await projectOf(projectId);
  const code = (await db.one('select code from projects where id = $1', [pid]))?.code;
  let found = [], error = null;
  // the findings are read in the project's own books
  try { found = await books_.run(books_.bookOfCode(code), () => (dept === 'accounts' ? accountsFindings(today, pid) : crmFindings(today, pid)), pid); } catch (e) { error = e.message; console.error(e); }
  const prev = await db.q("select key, since from daily_tasks where dept = $1 and project_id = $3 and source = 'audit' and task_date = (select max(task_date) from daily_tasks where dept = $1 and project_id = $3 and source = 'audit' and task_date < $2) and done_at is null", [dept, today, pid]);
  const since = Object.fromEntries(prev.map((r) => [r.key, iso(r.since)]));
  await db.tx(async (t) => {
    for (const f of found) {
      await t.q(`insert into daily_tasks (dept, task_date, source, key, title, detail, link, count, priority, since, assigned_to, project_id)
                 values ($1, $2, 'audit', $3, $4, $5, $6, $7, $8, $9, $10, $11)
                 on conflict (dept, project_id, task_date, key) where key is not null do update set title = excluded.title, detail = excluded.detail, link = excluded.link, count = excluded.count, priority = excluded.priority,
                   cleared = false, done_at = case when daily_tasks.cleared then null else daily_tasks.done_at end, done_note = case when daily_tasks.cleared then null else daily_tasks.done_note end`,
      [dept, today, f.key, f.title, f.detail || null, f.link || null, f.count ?? null, f.priority || 'normal', since[f.key] || today, f.assignedTo || null, pid]);
    }
    if (!error) await t.q("update daily_tasks set cleared = true, done_at = now(), done_note = 'Cleared: the audit no longer finds it' where dept = $1 and project_id = $4 and task_date = $2 and source = 'audit' and done_at is null and not (key = any($3))", [dept, today, found.map((f) => f.key), pid]);
  });
  let mailRes = null;
  if (mail && !error) mailRes = await safe(() => email(dept, today, found, code), { reason: 'The email could not be sent.' });
  const r = await db.one('insert into daily_audit_runs (dept, run_date, trigger, run_by, found, mail, error, project_id) values ($1, $2, $3, $4, $5, $6, $7, $8) returning *', [dept, today, trigger, user ? user.id : null, found.length, mailRes ? JSON.stringify(mailRes) : null, error, pid]);
  return { run: r, found };
}
const ranToday = async (dept, today = istToday(), projectId = null) => { const pid = await projectOf(projectId); return !!(await db.one('select 1 as x from daily_audit_runs where dept = $1 and run_date = $2 and project_id = $3 and error is null limit 1', [dept, today, pid])); };
// the projects whose lists the 9 am audit writes
const projects = () => db.q('select id, code, name from projects where active order by id');

// The 9 am email of the Accounts audit.
async function email(dept, today, found, code) {
  const pname = code === 'SIGNATURE' || !code ? '' : ` (${(await db.one('select name from projects where code = $1', [code]))?.name || code})`;
  const live = process.env.ERP_LIVE === '1';
  const pdc = require('./pdc-mail');
  const rc = await pdc.recipients();
  const to = live ? rc.to : pdc.emails(rc.test).slice(0, 1), cc = live ? rc.cc : [];
  if (!mailer.configured()) return { sent: false, reason: 'Email is not set up yet (SMTP app password).' };
  if (!to.length) return { sent: false, reason: 'Test version: set a test email address in Letter settings.' };
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const list = [...found].sort((a, b) => (a.priority === 'high' ? 0 : 1) - (b.priority === 'high' ? 0 : 1));
  const subject = `${live ? '' : '[TEST] '}${DEPTS[dept].label}${pname} audit ${fmtD(today)}: ${found.length ? found.length + ' to do' : 'nothing to do'}`;
  const text = `${DEPTS[dept].label} audit, ${fmtD(today)}, 9 am.\n\n${list.map((f, i) => `${i + 1}. ${f.priority === 'high' ? '[Urgent] ' : ''}${f.title}\n   ${f.detail || ''}`).join('\n') || 'Nothing found.'}\n\nTick each one off on the Daily To-Do page of the ERP.`;
  const html = `<p>${esc(DEPTS[dept].label)} audit, <b>${esc(fmtD(today))}</b>, 9 am.</p><ol style="font-family:Arial,sans-serif;font-size:14px">${list.map((f) => `<li style="margin-bottom:8px">${f.priority === 'high' ? '<b style="color:#B42318">Urgent</b> ' : ''}<b>${esc(f.title)}</b><br><span style="color:#555">${esc(f.detail || '')}</span></li>`).join('') || '<li>Nothing found.</li>'}</ol><p style="color:#777;font-size:12px">Tick each one off on the Daily To-Do page of the Dream India ERP.</p>`;
  const conn = await mailer.connect();
  try { await conn.send({ to, cc, subject, text, html, fromName: 'Dream India ERP' }); } finally { await conn.close(); }
  return { sent: true, to, cc, test: !live };
}

// Today's list (or another day's): the audit items of that day plus own tasks of that day; for today, own tasks
// from earlier days that are still open are brought forward.
async function list(dept, date, projectId = null) {
  const t = istToday(), d = date || t;
  const pid = await projectOf(projectId);
  const rows = await db.q(`select k.*, a.name as assigned_name, c.name as created_name, x.name as done_name from daily_tasks k
      left join users a on a.id = k.assigned_to left join users c on c.id = k.created_by left join users x on x.id = k.done_by
     where k.dept = $1 and k.project_id = $4 and (k.task_date = $2 or ($2 = $3 and k.source = 'own' and k.task_date < $2 and (k.done_at is null or k.done_at::date >= $2)))
     order by k.done_at is not null, case k.priority when 'high' then 0 else 1 end, k.source, k.since nulls last, k.id`, [dept, d, t, pid]);
  const runs = await db.q('select r.*, u.name as run_by_name from daily_audit_runs r left join users u on u.id = r.run_by where r.dept = $1 and r.run_date = $2 and r.project_id = $3 order by r.run_at desc', [dept, d, pid]);
  return { date: d, today: t, rows: rows.map((r) => ({ ...r, task_date: iso(r.task_date), since: r.since ? iso(r.since) : null })), runs };
}

async function team(dept, projectId = null) {
  const pid = await projectOf(projectId);
  const us = await db.q(`select u.id, u.name, u.role from users u where not u.disabled
      and (u.all_projects or u.role = 'admin' or exists (select 1 from user_projects p where p.user_id = u.id and p.project_id = $1)) order by u.name`, [pid]);
  const { ROLES } = require('./roles');
  // Only the department's own people (Rafi Sir, 1 Dec 2026: "whole team" was showing the entire company).
  const own = { crm: ['head_crm', 'crm'], accounts: ['head_accounts', 'accounts'] }[dept];
  return us.filter((x) => (own ? own.includes(x.role) : (ROLES[x.role]?.perms || []).some((p) => DEPTS[dept].edit.includes(p)))).map((x) => ({ id: x.id, name: x.name }));
}

module.exports = { DEPTS, can, run, ranToday, list, team, projects, projectOf, accountsFindings, crmFindings };
