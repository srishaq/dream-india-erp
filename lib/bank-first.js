// Online payments, bank first (Rafi Sir with Accounts and CRM, 25 Dec 2026).
// A buyer's transfer (NEFT / RTGS / IMPS / UPI) is no longer entered from the buyer's screenshot. The money reaches the
// bank, the statement is read (2 pm / 7 pm, or an upload), and every credit nobody has claimed shows on Receipts as
// "Money in the bank: whose is it?". CRM picks the flat, attaches the proof and saves: the receipt is linked to that
// bank line and approved at once, because the bank already shows it. Accounts maps the credit on their side as before.
// So an entry can never wait for money that never came.
const db = require('./db');
const books_ = require('./book');

// transfers dated from this day are entered only from the statement; older ones keep the earlier way
const FROM = '2026-12-25';
// own transfers, sweeps and FDs are not buyers' money (the same test the bank check uses)
const OWN = "(PRIME REALTORS.{0,3}PRIME REALTORS|XX0?(700|501|800|111|131|171|141)([^0-9]|$)|FUNDS TRF|SWEEP|FD BOOK|FD PREMAT|DREAM INDIA BUILDERS.{0,3}DREAM INDIA BUILDERS)";

// The credits still waiting for their flat, in the current books.
async function lines() {
  return db.q(`select l.id, l.ref_id, l.txn_date, l.bank, l.description, l.reference, l.amount, l.unit_no, l.payer_name, l.head
    from acc_receipts l
    where l.book = $1 and l.txn_date >= $2::date and l.amount > 0
      and coalesce(l.cheque_status, '') not in ('Bounced', 'Not found on statement')
      and coalesce(l.reverses, '') = '' and coalesce(l.contra_ref, '') = '' and coalesce(l.payer_type, '') not like 'SDR refund%'
      and (coalesce(l.head, '') = '' or l.head ~* 'flat|customer|buyer|booking|unit') and coalesce(l.head, '') !~* 'refund|cancel'
      and coalesce(l.description, '') !~* $3
      and not exists (select 1 from receipts x where x.bank_acc_id = l.id and x.status in ('pending', 'approved'))
    order by l.txn_date desc, l.id desc limit 300`, [books_.cur(), FROM, OWN]);
}

// One line, checked again when CRM saves against it.
async function line(id) {
  const all = await lines();
  return all.find((l) => l.id === id) || null;
}

// After a statement run: CRM is told what came in and is not claimed yet.
async function tellCrm() {
  const L = await lines();
  if (!L.length) return { waiting: 0 };
  const n = (v) => Math.round(Number(v) || 0).toLocaleString('en-IN');
  const list = L.slice(0, 12).map((l) => `₹${n(l.amount)} on ${String(l.txn_date instanceof Date ? l.txn_date.toISOString() : l.txn_date).slice(0, 10)}${l.payer_name ? ' from ' + l.payer_name : ''}`).join('; ') + (L.length > 12 ? `; and ${L.length - 12} more` : '');
  await require('./team').system('crm', `Money in the bank, whose is it? ${L.length} payment${L.length === 1 ? '' : 's'} on the bank statement not entered yet: ${list}. On Receipts, open "Money in the bank", pick the flat, attach the proof and save.`, { needsAction: true });
  return { waiting: L.length };
}

module.exports = { FROM, lines, line, tellCrm };
