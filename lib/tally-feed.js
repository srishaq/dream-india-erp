// The Tally link: Dream India's Tally (TallyPrime on its cloud server) takes the ERP's receipts and payments as vouchers.
// Tally cannot be reached from the internet, so Tally's side fetches them:
//   GET  /api/accounts?tally=feed            (header X-ERP-Key: <key>)  → Tally "Import Data" XML of what is new or changed
//        &format=json                         the same as JSON;  &from=YYYY-MM-DD&to=YYYY-MM-DD&all=1  everything in a period
//   POST /api/accounts  {action:'tally-ack', key, done:[{id:'BL00012', result:'ok'|'error', note}]}  → what Tally imported
// The key is made in the ERP (Accounts → Banks, heads & import → Tally link) by Head Accounts or Admin; only its hash is kept.
// Each voucher carries REMOTEID "DIERP-<Receipt or Payment ID>", so sending it again alters the same voucher in Tally.
const crypto = require('crypto');
const db = require('./db');

// the books on the picker (Signature or Aspire), not always Signature's (24 Nov 2026)
const bk = () => require('./book').cur();
const n = (v) => Number(v) || 0;
const hash = (k) => crypto.createHash('sha256').update('erp-tally:' + k).digest('hex');

async function settings() {
  const r = await db.one("select value from settings where key = 'tally_feed'");
  return { company: 'Prime Realtors', ...(r ? r.value : {}) };
}
async function save(v) { await db.q("insert into settings (key, value) values ('tally_feed', $1) on conflict (key) do update set value = excluded.value", [v]); }

// A new key (shown once). Any earlier key stops working.
async function newKey(user) {
  const key = 'tly_' + crypto.randomBytes(24).toString('base64url');
  const s = await settings();
  await save({ ...s, hash: hash(key), madeBy: user.name, madeAt: new Date().toISOString() });
  return key;
}
async function check(key) {
  const s = await settings();
  if (!s.hash || !key) return false;
  const a = Buffer.from(hash(String(key))), b = Buffer.from(s.hash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Rows to send: never sent, or changed after Tally took them. With from/to and all=1: every row in that period.
// Only entries made in the ERP (not rows brought in from Tally or the old sheet, which Tally already has), dated on or
// after the start date Head Accounts sets. Nothing goes until that date is set.
// manual=true (the Tally export on the Accounts page): every ERP entry in the period, whatever the start date or what
// Tally has taken already.
async function rows({ from, to, all, manual } = {}) {
  const { RECEIVED_SQL } = require('./accounts');
  const start = manual ? '1900-01-01' : (await settings()).start;
  if (!start) return [];
  const period = from && to ? ' and txn_date between $3 and $4' : '';
  const which = ((all || manual) && period ? '' : ' and (tally_at is null or coalesce(updated_at, created_at) > tally_at)') + ' and not imported and txn_date >= $2';
  const args = [bk(), start, ...(period ? [from, to] : [])];
  // A bounced cheque is booked as Tally books it (12 Dec 2026, Head Accounts): the receipt as an ordinary voucher, and
  // its "cheque return" payment (paired by lib/tally-bounce.js) as an ordinary payment to the buyer's ledger.
  // A cheque that never showed on the statement, or bounced with no return payment, is sent only if Tally already has
  // it, as a cancelled voucher (which the add-on leaves alone); one never in Tally is not sent.
  const back = "coalesce(bounced_by, '') <> ''";
  const r = await db.q(`select 'Receipt' as vtype, id, ref_id, txn_date, bank, coalesce(nullif(head, ''), 'Suspense') as ledger, amount, description, reference, unit_no, payment_head, payer_name as party, tally_at, tally_pulled_at,
      (tally_at is not null) as again, not (${RECEIVED_SQL} or ${back}) as cancelled, cheque_status, bounced_by from acc_receipts
      where book = $1 and amount > 0 and (${RECEIVED_SQL} or ${back} or tally_at is not null)${period}${which} order by txn_date, id limit 2000`, args);
  const p = await db.q(`select 'Payment' as vtype, id, ref_id, txn_date, bank, coalesce(nullif(head, ''), 'Suspense') as ledger, amount, description, reference, unit_no, null as payment_head, payee as party, tally_at, tally_pulled_at,
      (tally_at is not null) as again, false as cancelled, bounce_of from acc_payments where book = $1 and amount > 0${period}${which} order by txn_date, id limit 2000`, args);
  return contras([...r, ...p]).then((l) => l.sort((a, b) => (String(a.txn_date) + a.ref_id).localeCompare(String(b.txn_date) + b.ref_id)));
}

// Money moved between the company's own accounts is one Contra voucher in Tally, not a Payment and a Receipt (16 Dec 2026,
// Accounts: "Amount transfer from RERA 30% to HDFC 8650 came as a Payment"; the RERA split did not reach Tally).
// A payment out of one account is paired with the receipt of the same amount into another, within 2 days, when either
// side is an Internal transfer or names one of the company's accounts. The pair goes as one Contra (the payment's ID):
// Dr the receiving bank, Cr the paying bank; the receipt is not sent on its own. A sweep recorded with the receiving
// account as payee (the RERA split) needs no pair. A transfer whose other side is not in the ERP yet waits for it.
const OWN = /XX0?(700|501|800|111|131|171|141)\b|0*9287[0-9]{8}|0*14666370000[0-9]{4}|99907178678650|99909949089046|PRIME REALTORS.{0,3}PRIME REALTORS|50200091626462|50200091626459|99909000777044|50200092382044/i;
const isTransfer = (v) => v.head === 'Internal transfer' || v.ledger === 'Internal transfer';
async function contras(list) {
  const pays = list.filter((v) => v.vtype === 'Payment' && !v.bounce_of && (isTransfer(v) || OWN.test(v.description || '')));
  if (!pays.length && !list.some((v) => v.vtype === 'Receipt' && isTransfer(v))) return list;
  const banks = new Set((await db.q('select name from acc_banks where book = $1', [bk()])).map((b) => b.name));
  for (const b of require('./bank-statements').BANKS || []) banks.add(b.ledger);
  const used = new Set(), drop = new Set(), hold = new Set();
  for (const v of pays) {
    if (isTransfer(v) && v.party && banks.has(v.party) && v.party !== v.bank) { Object.assign(v, { vtype: 'Contra', ledger: v.party }); continue; }
    const m = (await db.q(`select id, ref_id, bank from acc_receipts where book = $1 and amount = $2 and bank <> $3 and txn_date between ($4::date - 2) and ($4::date + 2)
        and (head = 'Internal transfer' or coalesce(head, '') = '' or description ~* $5) and coalesce(contra_ref, $6) = $6 and tally_at is null
        order by abs(txn_date - $4::date), id`, [bk(), v.amount, v.bank, iso(v.txn_date), OWN.source.replace(/\\b/g, '\\y'), v.ref_id])).find((x) => !used.has(x.id));
    if (m) { used.add(m.id); drop.add(m.id); Object.assign(v, { vtype: 'Contra', ledger: m.bank, contraReceipt: m.id }); continue; }
    if (isTransfer(v)) hold.add('P' + v.id);
  }
  // a transfer received whose payment side is not in the ERP: waits (sent with its payment as one Contra)
  for (const v of list) if (v.vtype === 'Receipt' && isTransfer(v) && !drop.has(v.id)) hold.add('R' + v.id);
  return list.filter((v) => !(v.vtype === 'Receipt' && drop.has(v.id)) && !hold.has((v.vtype === 'Receipt' ? 'R' : 'P') + v.id));
}

const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10));
const narr = (v) => [v.vtype === 'Contra' ? `TRANSFER ${v.bank} to ${v.ledger}` : '', v.cancelled ? (v.cheque_status === 'Bounced' ? 'CHEQUE RETURNED' : 'NOT ON THE BANK STATEMENT') : v.bounce_of ? `CHEQUE RETURN of ${v.bounce_of}` : v.bounced_by ? `CHEQUE BOUNCED, returned by ${v.bounced_by}` : '', v.ref_id, v.unit_no, v.payment_head, v.party, v.reference, v.description].filter(Boolean).join(' | ').slice(0, 400);
function json(list) {
  return list.map((v) => ({ id: v.ref_id, remoteId: 'DIERP-' + v.ref_id, type: v.vtype, date: iso(v.txn_date), bankLedger: v.bank, ledger: v.ledger, amount: n(v.amount),
    unit: v.unit_no || null, party: v.party || null, reference: v.reference || null, narration: narr(v), action: v.cancelled ? 'Cancel' : v.again ? 'Alter' : 'Create', cancelled: !!v.cancelled }));
}
// ERP bank / head name → the ledger's name in Tally (set on the Tally link page); unmapped names go as they are.
function mapped(list, map) {
  const m = map || {};
  return list.map((v) => ({ ...v, bank: m[v.bank] || v.bank, ledger: m[v.ledger] || v.ledger }));
}
async function ledgers() {
  const s = await settings(), m = s.ledgerMap || {};
  const banks = await db.q('select name from acc_banks where book = $1 order by name', [bk()]);
  const heads = await db.q("select distinct name, side from acc_heads where book = $1 and active is not false order by side, name", [bk()]);
  return [...banks.map((b) => ({ kind: 'Bank', name: b.name })), ...heads.map((h) => ({ kind: h.side === 'receipt' ? 'Receipt head' : 'Payment head', name: h.name })), { kind: 'For entries with no head', name: 'Suspense' }]
    .map((x) => ({ ...x, tally: m[x.name] || '' }));
}
function xml(list, company, opt = {}) {
  const x = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
  const one = (e) => {
    const d = iso(e.txn_date).replace(/-/g, ''), amt = n(e.amount).toFixed(2), rec = e.vtype === 'Receipt';
    // In a Receipt the bank is debited (ISDEEMEDPOSITIVE Yes, negative amount) and the head ledger credited; the reverse in a Payment.
    const line = (ledger, debit) => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${x(ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${debit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE><AMOUNT>${debit ? '-' : ''}${amt}</AMOUNT></ALLLEDGERENTRIES.LIST>`;
    return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER REMOTEID="DIERP-${x(e.ref_id)}" VCHTYPE="${e.vtype}" ACTION="${e.again ? 'Alter' : 'Create'}"><DATE>${d}</DATE><EFFECTIVEDATE>${d}</EFFECTIVEDATE>`
      + `<VOUCHERTYPENAME>${e.vtype}</VOUCHERTYPENAME><VOUCHERNUMBER>${x(e.ref_id)}</VOUCHERNUMBER>${e.cancelled ? '<ISCANCELLED>Yes</ISCANCELLED>' : ''}<REFERENCE>${x(e.reference || '')}</REFERENCE><NARRATION>${x(narr(e))}</NARRATION>`
      + (rec ? line(e.bank, true) + line(e.ledger, false) : line(e.ledger, true) + line(e.bank, false)) + '</VOUCHER></TALLYMESSAGE>';
  };
  return `<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME>`
    + `<STATICVARIABLES><SVCURRENTCOMPANY>${x(company)}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC><REQUESTDATA>\n${opt.suspense ? '<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="ERP Suspense"><NAME>ERP Suspense</NAME><PARENT>Suspense A/c</PARENT></LEDGER></TALLYMESSAGE>\n' : ''}${list.map(one).join('\n')}\n</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
}

// Tally's side reports back what it imported. Unknown IDs are ignored.
async function ack(done) {
  let ok = 0, failed = 0;
  for (const d of (Array.isArray(done) ? done : []).slice(0, 5000)) {
    const id = String(d && d.id || '').slice(0, 40); if (!id) continue;
    const good = String(d.result || 'ok').toLowerCase() === 'ok';
    const note = String(d.note || '').slice(0, 300) || null;
    if (/^PB\d+$/.test(id)) { if (await require('./bill-tally').ack(id, good, note)) good ? ok++ : failed++; continue; } // a bill
    for (const t of ['acc_receipts', 'acc_payments']) {
      const r = await db.q(`update ${t} set tally_at = ${good ? 'coalesce(tally_pulled_at, now())' : 'tally_at'}, tally_note = $3 where book = $1 and ref_id = $2 returning id`, [bk(), id, good ? note : 'Tally could not import: ' + (note || 'no reason given')]);
      if (r.length) {
        if (t === 'acc_payments') await db.q(`update acc_receipts set tally_at = ${good ? 'coalesce(tally_pulled_at, now())' : 'tally_at'}, tally_note = $3 where book = $1 and contra_ref = $2`, [bk(), id, good ? 'Contra with ' + id : 'Tally could not import the Contra ' + id + ': ' + (note || 'no reason given')]);
        good ? ok++ : failed++; break;
      }
    }
  }
  await db.q("insert into job_marks (key, info) values ('tally-last-ack', $1) on conflict (key) do update set info = excluded.info, done_at = now()", [{ ok, failed }]);
  return { ok: true, imported: ok, failed };
}

async function status() {
  const s = await settings();
  const c = async (t) => db.one(`select count(*) filter (where tally_at is null and tally_pulled_at is null and not imported and txn_date >= coalesce($2::date, 'infinity'::date))::int as waiting, count(*) filter (where tally_at is null and tally_pulled_at is not null and not imported)::int as sent, count(*) filter (where tally_at is not null and coalesce(updated_at, created_at) > tally_at)::int as changed,
      count(*) filter (where tally_at is not null)::int as done, count(*) filter (where tally_note like 'Tally could not%')::int as errors from ${t} where book = $1`, [bk(), s.start || null]);
  const pulled = await db.one("select done_at, info from job_marks where key = 'tally-last-pull'");
  const acked = await db.one("select done_at, info from job_marks where key = 'tally-last-ack'");
  const errs = await db.q(`select ref_id, tally_note from (select ref_id, tally_note from acc_receipts where book = $1 and tally_note like 'Tally could not%' union all
      select ref_id, tally_note from acc_payments where book = $1 and tally_note like 'Tally could not%') x order by ref_id limit 30`, [bk()]);
  const calls = await db.one("select info from job_marks where key = 'tally-calls'");
  const daybook = await db.one("select done_at, info from job_marks where key = 'tally-last-daybook'");
  return { calls: (calls && calls.info && calls.info.list) || [], lastDaybook: daybook ? { at: daybook.done_at, ...daybook.info } : null, start: s.start || null, company: s.company, hasKey: !!s.hash, keyMadeBy: s.madeBy || null, keyMadeAt: s.madeAt || null, receipts: await c('acc_receipts'), payments: await c('acc_payments'), bills: await require('./bill-tally').status().catch(() => null),
    lastPull: pulled ? { at: pulled.done_at, ...pulled.info } : null, lastAck: acked ? { at: acked.done_at, ...acked.info } : null, errors: errs };
}
async function notePull(count, list = []) {
  const ids = (...k) => list.filter((v) => k.includes(v.vtype)).map((v) => v.id);
  if (list.length) {
    await db.q('update acc_receipts set tally_pulled_at = now() where id = any($1::int[])', [ids('Receipt')]);
    await db.q('update acc_payments set tally_pulled_at = now() where id = any($1::int[])', [ids('Payment', 'Contra')]);
    for (const v of list.filter((x) => x.contraReceipt)) await db.q('update acc_receipts set tally_pulled_at = now(), contra_ref = $2 where id = $1', [v.contraReceipt, v.ref_id]); // the other side of the Contra
  } await db.q("insert into job_marks (key, info) values ('tally-last-pull', $1) on conflict (key) do update set info = excluded.info, done_at = now()", [{ vouchers: count }]); }

// the last 20 calls TallyPrime made (what, how big, how it went), for the Tally link page
async function noteCall(c) {
  const r = await db.one("select info from job_marks where key = 'tally-calls'");
  const list = [{ at: new Date().toISOString(), ...c }, ...((r && r.info && r.info.list) || [])].slice(0, 20);
  await db.q("insert into job_marks (key, info) values ('tally-calls', $1) on conflict (key) do update set info = excluded.info, done_at = now()", [{ list }]);
}
module.exports = { noteCall, narration: narr, mapped, ledgers, settings, save, newKey, check, rows, json, xml, ack, status, notePull };
