// Cheques and transfers the CRM enters, followed to the bank by themselves.
//
//   CRM enters the receipt (cheque no., bank, amount, split)  →  "With CRM"
//   CRM gives the cheque to Accounts (optional click)          →  "With Accounts"
//   Accounts deposits it (optional click)                      →  "Deposited"
//   The bank statement shows it (Bank Auto Check, 2 pm and 7 pm)     →  "In the bank": the CRM receipt is linked to the
//       bank line. When the cheque number and amount both match, the receipt is approved by the bank statement
//       itself (it then counts in the buyer's ledger); a match on flat and amount alone waits for Head Accounts.
//   The cheque comes back (a return on the statement)          →  "Returned": the receipt is marked bounced, it drops
//       out of the buyer's ledger, and the CRM of that flat gets it on their Daily To-Do.
//   Cleared cheques are told to the flat's CRM the same way (Daily To-Do and a message tagged to the flat).
//
// Runs after every bank statement check, every Tally reload and at 9 am; it can also be run from the Receipts page.
// The bank side is the Accounts Receipts register (acc_receipts), which the statement check fills line by line.
const db = require('./db');
const audit = require('./audit');

const books_ = require('./book'); // the request's books (Prime Realtors or Dream India Builders)
const n = (v) => Number(v) || 0;
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10));
const dayDiff = (a, b) => Math.round((Date.parse(iso(a)) - Date.parse(iso(b))) / 864e5);
const digits = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, '');
const istDate = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const fmtD = (d) => { const [y, m, dd] = iso(d).split('-'); return `${dd}-${m}-${y}`; };

// From go-live, one cheque pays one flat (4 Nov meeting). Cheques dated before it were sometimes written for two or three
// flats: those stay allowed, entered as one receipt per flat, and are matched to the bank on the total of the parts.
const { ONE_CHEQUE_FROM } = require('./one-cheque');
const SPLIT = 'cheque no. and total (split cheque)';
const STRONG = ['cheque no. and amount', SPLIT];

async function settings() { return { autoApprove: true, nameMatch: false, ...((await db.one("select value from settings where key = 'receipts'"))?.value || {}) }; }

// A transfer found without its reference (9 Dec 2026): the customer's screenshot often shows the app's own transaction ID,
// not the UTR / RRN the bank statement carries. Matched instead on the exact amount, a bank date from the day before to 3
// days after the payment, and the buyer's name in the bank's narration, when exactly one bank line fits this receipt and
// that line fits no other receipt waiting. Approves by itself once Head Accounts switches it on (Receipts settings);
// until then it only links the line and waits, like a match on flat and amount.
const NAME = 'name, amount and date';
const COMMON = new Set(['MOHAMMED', 'MOHAMMAD', 'MOHAMED', 'MOHD', 'MD', 'MOHAMAD', 'SHAIKH', 'SHEIKH', 'SK', 'KHAN', 'SYED', 'SAYYED', 'SAYED', 'ANSARI', 'QURESHI', 'MR', 'MRS', 'MS', 'SMT', 'AND', 'THE', 'BIN', 'BINT', 'ALI', 'AHMED', 'AHMAD', 'BEGUM', 'BANO', 'KUMAR', 'SINGH']);
const toks = (s) => String(s || '').toUpperCase().replace(/[^A-Z]+/g, ' ').trim().split(' ').filter((w) => w.length >= 3);
function nameIn(names, text) {
  const words = toks(text);
  if (!words.length) return false;
  const has = (t) => words.some((w) => w === t || (w.length >= 3 && t.startsWith(w) && w === words[words.length - 1])); // a narration cut off mid-name
  for (const nm of names || []) {
    const t = toks(nm); if (!t.length) continue;
    const hit = t.filter(has), rare = hit.filter((x) => !COMMON.has(x));
    if (hit.length >= 2 && rare.length >= 1) return true; // two parts of the name, one of them not a common one
    if (t.filter((x) => !COMMON.has(x)).length === 1 && rare.length === 1 && rare[0].length >= 6) return true; // a one-word distinctive name
  }
  return false;
}
// a transfer reaches the bank the same day or within 3 days; a cheque within 10 (deposit and clearing)
const nearName = (r, l) => Math.abs(n(l.amount) - (Math.round((n(r.amount) - n(r.tds)) * 100) / 100)) < 1 && dayDiff(l.txn_date, r.received_on) >= -1 && dayDiff(l.txn_date, r.received_on) <= (r.mode === 'cheque' ? 10 : 3) && nameIn(r.names, l.description);

// Does this bank line carry the cheque / UTR number? (the reference column, or the narration for banks that put it there)
function refMatch(no, line) {
  if (no.length < 4) return false;
  const ref = digits(line.reference);
  if (ref && (ref === no || (no.length >= 6 && (ref.endsWith(no) || (no.endsWith(ref) && ref.length >= 6))))) return true;
  return new RegExp(`(^|\\D)0*${no}(\\D|$)`).test(String(line.description || ''));
}

async function run({ user = null, trigger = 'auto' } = {}) {
  const out = { trigger, linked: 0, approved: 0, waiting: 0, bounced: 0, relinked: 0 };
  const done = { approved: [], waiting: [] };
  const cfg = await settings();
  const recs = await db.q(`select r.id, r.booking_id, r.project_id, r.received_on, r.amount, r.mode, r.instrument_no, r.status, r.bank_status, r.bank_acc_id, r.bank_match, r.created_by, b.status as booking_status,
      u.unit_no, coalesce((select s.amount from receipt_splits s where s.receipt_id = r.id and s.head = 'tds'), 0) as tds,
      (select count(*)::int from receipt_splits s where s.receipt_id = r.id) as n_splits,
      (select json_agg(y.name) from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = r.booking_id) as names
    from receipts r join bookings b on b.id = r.booking_id join units u on u.id = b.unit_id
    where r.mode in ('cheque', 'bank') and not r.opening and r.created_by is not null and not b.sample and (r.status in ('pending', 'approved') or (r.status = 'bounced' and r.bank_status = 'returned'))
      and r.received_on >= current_date - 400 and u.project_id = (select id from projects where code = $1) order by r.received_on, r.id`, [books_.info().project]); // the books' own project only
  if (!recs.length) return out;
  const from = recs.reduce((a, r) => (iso(r.received_on) < a ? iso(r.received_on) : a), '9999');
  const lines = await db.q(`select id, ref_id, txn_date, bank, description, reference, amount, unit_no, cheque_status from acc_receipts
    where book = $1 and txn_date >= $2::date - 5 and coalesce(cheque_status, '') <> 'Not found on statement' order by txn_date, id`, [books_.cur(), from]);
  const byId = new Map(lines.map((l) => [l.id, l]));
  const used = new Set();
  // Links that still stand (a Tally reload renumbers the register: those are found again below).
  for (const r of recs) if (r.bank_acc_id && byId.has(r.bank_acc_id)) used.add(r.bank_acc_id); else if (r.bank_acc_id) { r.bank_acc_id = null; r.relink = true; }
  // bank lines that fit a waiting transfer by name, amount and date, and how many waiting transfers each line fits
  const nameCands = new Map(), lineFits = new Map();
  for (const r of recs) if (r.mode === 'bank' && !r.bank_acc_id && r.bank_match !== 'kept by hand' && r.status === 'pending') {
    const c = lines.filter((l) => !used.has(l.id) && l.cheque_status !== 'Bounced' && nearName(r, l));
    nameCands.set(r.id, c); for (const l of c) lineFits.set(l.id, (lineFits.get(l.id) || 0) + 1);
  }
  // A cheque from before ONE_CHEQUE_FROM split across flats: one bank line carries the total of its parts.
  const groups = new Map();
  for (const r of recs) if (r.mode === 'cheque' && !r.bank_acc_id && r.bank_match !== 'kept by hand' && iso(r.received_on) < ONE_CHEQUE_FROM && digits(r.instrument_no).length >= 4) {
    const k = digits(r.instrument_no); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r);
  }
  for (const [no, g] of groups) {
    if (new Set(g.map((r) => r.booking_id)).size < 2) continue;
    const want = Math.round(g.reduce((a, r) => a + n(r.amount) - n(r.tds), 0) * 100) / 100;
    const first = g.reduce((a, r) => (iso(r.received_on) < a ? iso(r.received_on) : a), '9999');
    const line = lines.find((l) => !used.has(l.id) && Math.abs(n(l.amount) - want) < 1 && dayDiff(l.txn_date, first) >= -3 && dayDiff(l.txn_date, first) <= 45 && refMatch(no, l));
    if (!line) continue;
    used.add(line.id);
    for (const r of g) r.splitLine = line;
  }

  for (const r of recs) {
    if (r.bank_match === 'kept by hand') continue; // Head Accounts said this cheque did not bounce
    let line = r.bank_acc_id ? byId.get(r.bank_acc_id) : null, how = null;
    if (!line && r.splitLine) { line = r.splitLine; how = SPLIT; }
    else if (!line) {
      const want = Math.round((n(r.amount) - n(r.tds)) * 100) / 100;
      if (want <= 0) continue; // TDS only: never comes through the bank
      const no = digits(r.instrument_no);
      const near = lines.filter((l) => !used.has(l.id) && Math.abs(n(l.amount) - want) < 1 && dayDiff(l.txn_date, r.received_on) >= -3 && dayDiff(l.txn_date, r.received_on) <= 45);
      line = near.find((l) => refMatch(no, l)); how = line ? 'cheque no. and amount' : null;
      if (!line) { const c = (nameCands.get(r.id) || []).filter((l) => !used.has(l.id)); if (c.length === 1 && lineFits.get(c[0].id) === 1) { line = c[0]; how = NAME; } }
      if (!line) {
        const flat = near.filter((l) => l.unit_no && l.unit_no === r.unit_no);
        if (flat.length === 1) { line = flat[0]; how = 'flat and amount'; }
        // two cheques of the same amount on the same flat (23 Dec 2026, B-2202: two of Rs 15 lakh, cleared 16 and 17 Nov):
        // each waiting receipt takes the nearest line by date; the one after it takes the next
        else if (flat.length > 1) {
          const d = (l) => Math.abs(dayDiff(l.txn_date, r.received_on));
          const best = flat.slice().sort((a, b) => d(a) - d(b) || String(a.txn_date).localeCompare(String(b.txn_date)))[0];
          line = best; how = 'flat and amount';
        }
      }
      if (!line) continue;
      used.add(line.id);
    }
    if (how) {
      await db.q('update receipts set bank_acc_id = $2, bank_ref = $3, bank_on = $4, bank_match = $5, bank_status = coalesce(bank_status, $6) where id = $1',
        [r.id, line.id, line.ref_id, line.txn_date, how, line.cheque_status === 'Bounced' ? 'returned' : 'cleared']);
      if (r.relink) { out.relinked++; } else {
        out.linked++;
        await audit.record(db.q, { user, action: 'bank-linked', entity: 'receipt', entityId: r.id, projectId: r.project_id, after: { unit: r.unit_no, bank: line.bank, line: line.ref_id, date: iso(line.txn_date), matchedBy: how } });
      }
      r.bank_status = r.bank_status || (line.cheque_status === 'Bounced' ? 'returned' : 'cleared'); r.bank_match = how;
      // cleared: the flat's CRM is told, the same way as for a returned cheque
      if (!r.relink && line.cheque_status !== 'Bounced') {
        const what = `Cheque cleared on ${r.unit_no}: ₹${Math.round(n(r.amount)).toLocaleString('en-IN')}${r.instrument_no ? ', cheque ' + r.instrument_no : ''}, in ${line.bank || 'the bank'} on ${fmtD(line.txn_date)}`;
        const note = (STRONG.includes(how) || (cfg.nameMatch && how === NAME)) && r.status === 'pending' && cfg.autoApprove && r.n_splits > 0 ? 'Approved by the bank statement: it now counts in the buyer\'s ledger.' : r.status === 'approved' ? 'It was already approved.' : 'Head Accounts approves it on the Receipts page (matched on flat and amount).';
        await tell(r, `clear-${r.id}`, what, `${note} You can let the buyer know and send the receipt.`, 'normal');
        await require('./team').system('crm', `${what}. ${note}`, { bookingId: r.booking_id, receiptId: r.id });
      }
    } else how = null;

    // returned
    if (line.cheque_status === 'Bounced' && r.status !== 'bounced' && !STRONG.includes(how || r.bank_match)) {
      // matched only on flat and amount: it may be someone else's cheque. Head Accounts decides.
      await tell(r, `maybe-bounce-${r.id}`, `Possible returned cheque on ${r.unit_no}: ₹${Math.round(n(r.amount)).toLocaleString('en-IN')}`, `A returned cheque on the bank statement (${fmtD(line.txn_date)}) matches this flat and amount, but not the cheque number. Head Accounts checks it and marks the receipt bounced if it is this one.`, 'high');
      continue;
    }
    if (line.cheque_status === 'Bounced' && r.status !== 'bounced') {
      const reason = `Cheque returned: bank statement ${fmtD(line.txn_date)} (${line.ref_id || 'bank line'})`;
      await db.q("update receipts set status = 'bounced', bank_status = 'returned', reverse_reason = $2 where id = $1", [r.id, reason]);
      await audit.record(db.q, { user, action: 'bounce', entity: 'receipt', entityId: r.id, projectId: r.project_id, before: { status: r.status }, after: { status: 'bounced', by: 'bank statement' }, note: reason });
      await tell(r, `bounce-${r.id}`, `Cheque returned on ${r.unit_no}: ₹${Math.round(n(r.amount)).toLocaleString('en-IN')}${r.instrument_no ? ', cheque ' + r.instrument_no : ''}`,
        `${reason}. It has been taken out of the buyer's ledger. Call the buyer for a fresh payment and the bank charges.`, 'high');
      await require('./team').system('crm', `Cheque returned on ${r.unit_no}: ₹${Math.round(n(r.amount)).toLocaleString('en-IN')}${r.instrument_no ? ', cheque ' + r.instrument_no : ''}. ${reason}. It is out of the buyer's ledger; please call the buyer for a fresh payment.`, { bookingId: r.booking_id, receiptId: r.id, needsAction: true });
      await require('./chat').system('dept:accounts', '', { title: `Cheque returned: ${r.unit_no}`, tone: 'bad', lines: [`₹${Math.round(n(r.amount)).toLocaleString('en-IN')}${r.instrument_no ? ', cheque ' + r.instrument_no : ''}`, reason, 'Taken out of the buyer\'s ledger. CRM has been told to call the buyer.'] });
      out.bounced++; continue;
    }
    if (line.cheque_status !== 'Bounced' && r.bank_status !== 'cleared' && r.status !== 'bounced') await db.q("update receipts set bank_status = 'cleared' where id = $1", [r.id]);
    // in the bank: approve when the cheque number matched (not the person who entered it approving their own)
    if (r.status === 'pending' && ['active', 'pending'].includes(r.booking_status)) {
      const hw = how || (await db.one('select bank_match from receipts where id = $1', [r.id])).bank_match;
      // a match on flat and amount whose bank line also names the buyer, at the right amount and date, is as good as one by name
      const byName = hw === NAME || (hw === 'flat and amount' && line && nearName(r, line));
      if (byName && hw !== NAME && cfg.nameMatch) await db.q('update receipts set bank_match = $2 where id = $1', [r.id, NAME]);
      const strong = STRONG.includes(hw) || (cfg.nameMatch && byName);
      if (cfg.autoApprove && strong && r.n_splits > 0) {
        await db.q("update receipts set status = 'approved', approved_by = null, approved_at = now(), approved_note = 'Approved by the bank statement' where id = $1 and status = 'pending'", [r.id]);
        await audit.record(db.q, { user, action: 'approve', entity: 'receipt', entityId: r.id, projectId: r.project_id, before: { status: 'pending' }, after: { status: 'approved', by: 'bank statement', line: line.ref_id } });
        await require('./receipt-mail').autoSend(r.id, 'final'); // the final receipt, with its number, to the buyer
        await (async () => { // and the WhatsApp thank-you (payment_received template), as for a receipt approved by hand
          const L = require('./letters');
          const k = await db.one(`select u.unit_no, (select string_agg(y.name, ' & ' order by a.seq) from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = b.id) as names
              from bookings b join units u on u.id = b.unit_id where b.id = $1`, [r.booking_id]);
          if (k) await L.waNotice({ bookingId: r.booking_id, kind: 'received', userId: null, params: [k.names, L.rs(r.amount), k.unit_no, L.dmy(r.received_on)] });
        })().catch((e) => console.error('cheque-match whatsapp', e.message));
        out.approved++; done.approved.push(r);
      } else { out.waiting++; if (how && !r.relink) done.waiting.push(r); }
    }
  }
  const lst = (a) => a.slice(0, 15).map((r) => `${r.unit_no} ₹${Math.round(n(r.amount)).toLocaleString('en-IN')}${r.instrument_no ? ' (' + r.instrument_no + ')' : ''}`).join(', ') + (a.length > 15 ? ` and ${a.length - 15} more` : '');
  if (done.waiting.length) await require('./team').system('accounts', `In the bank, waiting for Head Accounts to approve on the Receipts page (matched on flat and amount, or the split is missing): ${lst(done.waiting)}.`, { needsAction: true });
  return out;
}

// The CRM of that flat (or the wing team, or Head CRM) gets it on their own Daily To-Do.
async function tell(r, key, title, detail, priority) {
  try {
    const w = await require('./comms-notify').whoFor(r.booking_id);
    for (const p of w.people) {
      await db.q(`insert into daily_tasks (dept, task_date, source, key, title, detail, link, priority, since, assigned_to, project_id)
          values ('crm', $1, 'own', $2, $3, $4, $5, $6, $1, $7, (select u.project_id from bookings b join units u on u.id = b.unit_id where b.id = $8)) on conflict do nothing`,
        [istDate(), `${key}-${p.id}`, title.slice(0, 200), detail, `#/booking/${r.booking_id}`, priority, p.id, r.booking_id]);
    }
  } catch (e) { console.error('cheque-match tell', e.message); }
}

// Where each cheque is (for the Receipts page).
function stage(r) {
  if (r.bank_status === 'returned') return 'returned';
  if (r.bank_status === 'cleared') return 'bank';
  if (r.deposited_on) return 'deposited';
  if (r.handed_on) return 'accounts';
  return 'crm';
}

// For the 9 am Accounts list.
async function findings(today) {
  const out = [];
  const old = await db.q(`select r.id, r.received_on, r.amount, r.instrument_no, r.handed_on, r.deposited_on, u.unit_no from receipts r join bookings b on b.id = r.booking_id join units u on u.id = b.unit_id
    where r.mode = 'cheque' and not r.opening and r.created_by is not null and not b.sample and r.status in ('pending', 'approved') and r.bank_status is null and r.received_on >= current_date - 120 order by r.received_on`);
  const notDep = old.filter((r) => !r.deposited_on && dayDiff(today, r.received_on) >= 2);
  const toDep = old.filter((r) => !r.deposited_on && dayDiff(today, r.received_on) === 1);
  const notSeen = old.filter((r) => r.deposited_on && dayDiff(today, r.deposited_on) >= 3);
  const list = (a) => a.slice(0, 6).map((r) => `${r.unit_no} ₹${Math.round(n(r.amount)).toLocaleString('en-IN')}${r.instrument_no ? ' chq ' + r.instrument_no : ''} (${fmtD(r.received_on)})`).join('; ') + (a.length > 6 ? `; and ${a.length - 6} more` : '');
  const sum = (a) => '₹' + Math.round(a.reduce((s, r) => s + n(r.amount), 0)).toLocaleString('en-IN');
  if (notDep.length) out.push({ key: 'cheques-not-banked', title: `Cheques received 2+ days ago and not yet in the bank: ${notDep.length} (${sum(notDep)})`, detail: `Deposit them and mark them Deposited on the Receipts page. ${list(notDep)}`, count: notDep.length, link: '#/receipts', priority: 'high' });
  if (toDep.length) out.push({ key: 'cheques-to-deposit', title: `Cheques received yesterday, to deposit today: ${toDep.length} (${sum(toDep)})`, detail: `On Receipts → Cheques not in the bank yet, tick them and click Deposited today. ${list(toDep)}`, count: toDep.length, link: '#/receipts?t=cheques', priority: 'normal' });
  if (notSeen.length) out.push({ key: 'cheques-not-on-statement', title: `Cheques deposited 3+ days ago but not on the bank statement: ${notSeen.length} (${sum(notSeen)})`, detail: `Check with the bank, and that the latest statement has been uploaded. ${list(notSeen)}`, count: notSeen.length, link: '#/receipts', priority: 'high' });
  return out;
}

// Before switching it on: what the name rule would link among the transfers waiting now, and, on the transfers of the
// last months already matched by their reference, whether it would have picked the same bank line (wrong = a different one).
async function nameDryRun() {
  const recs = await db.q(`select r.id, r.received_on, r.amount, r.mode, r.status, r.bank_acc_id, r.bank_match, r.instrument_no, u.unit_no,
      coalesce((select s.amount from receipt_splits s where s.receipt_id = r.id and s.head = 'tds'), 0) as tds,
      (select json_agg(y.name) from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = r.booking_id) as names
    from receipts r join bookings b on b.id = r.booking_id join units u on u.id = b.unit_id
    where r.mode in ('bank', 'cheque') and not r.opening and r.created_by is not null and not b.sample and r.status in ('pending', 'approved')
      and r.received_on >= current_date - 120 and u.project_id = (select id from projects where code = $1) order by r.received_on, r.id`, [books_.info().project]);
  if (!recs.length) return { waiting: 0, wouldLink: [], flatWaiting: 0, wouldApprove: [], checked: 0, same: 0, different: [], none: 0 };
  const from = recs.reduce((a, r) => (iso(r.received_on) < a ? iso(r.received_on) : a), '9999');
  const lines = await db.q(`select id, ref_id, txn_date, bank, description, amount, cheque_status from acc_receipts where book = $1 and txn_date >= $2::date - 5 and coalesce(cheque_status, '') not in ('Not found on statement', 'Bounced')`, [books_.cur(), from]);
  const linked = new Set(recs.filter((r) => r.bank_acc_id).map((r) => r.bank_acc_id));
  const fits = (r, pool) => pool.filter((l) => nearName(r, l));
  // waiting now: the free lines only
  const free = lines.filter((l) => !linked.has(l.id)), waiting = recs.filter((r) => r.mode === 'bank' && r.status === 'pending' && !r.bank_acc_id);
  const cand = new Map(waiting.map((r) => [r.id, fits(r, free)])), cnt = new Map();
  for (const c of cand.values()) for (const l of c) cnt.set(l.id, (cnt.get(l.id) || 0) + 1);
  const wouldLink = waiting.filter((r) => cand.get(r.id).length === 1 && cnt.get(cand.get(r.id)[0].id) === 1).map((r) => { const l = cand.get(r.id)[0]; return { id: r.id, unit: r.unit_no, amount: n(r.amount), date: iso(r.received_on), utr: r.instrument_no, line: l.ref_id, lineDate: iso(l.txn_date), narration: String(l.description || '').slice(0, 90) }; });
  // already matched by reference: would the name rule have found the same line among all lines?
  const known = recs.filter((r) => r.bank_acc_id && STRONG.includes(r.bank_match));
  let same = 0, none = 0; const different = [];
  for (const r of known) {
    const c = fits(r, lines);
    if (c.length === 1 && c[0].id === r.bank_acc_id) same++;
    else if (c.length === 1) different.push({ id: r.id, unit: r.unit_no, amount: n(r.amount), picked: c[0].ref_id, actual: r.bank_acc_id });
    else none++;
  }
  // already found on flat and amount and waiting for Head Accounts: those whose bank line also names the buyer
  const byId = new Map(lines.map((l) => [l.id, l]));
  const flatWaiting = recs.filter((r) => r.status === 'pending' && r.bank_match === 'flat and amount' && byId.has(r.bank_acc_id));
  const wouldApprove = flatWaiting.filter((r) => nearName(r, byId.get(r.bank_acc_id))).map((r) => ({ id: r.id, unit: r.unit_no, amount: n(r.amount) }));
  return { waiting: waiting.length, wouldLink, flatWaiting: flatWaiting.length, wouldApprove, checked: known.length, same, different, none };
}

module.exports = { run, stage, findings, settings, refMatch, digits, ONE_CHEQUE_FROM, nameIn, nameDryRun };
