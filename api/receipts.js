// Buyer receipts. GET ?project=ID[&status=pending]. POST {action}: create, approve, reject, bounce, reverse,
// handed (CRM gave the cheque to Accounts), received (Accounts has it), deposited (one cheque, or ids[] at once with the
// bank account), bankcheck (look for the cheques in the bank now). GET ?todeposit=1 → the count for the top bar.
// Each cheque is then found on the bank statement by itself (lib/cheque-match.js).
// A receipt counts towards a buyer's balance only once Head Accounts (not the person who entered it) approves it.
const db = require('../lib/db');
const auth = require('../lib/auth');
const audit = require('../lib/audit');
const { has } = require('../lib/roles');
const { needProject, bookingFor, notOwn } = require('../lib/access');
const { today } = require('../lib/demands');
const { toPaise, rupees } = require('../lib/money');
const { route, fail, str, intOr } = require('../lib/http');

const HEADS = ['av', 'gst', 'tds', 'stamp_duty', 'registration', 'other'];
const MODES = ['bank', 'cheque', 'loan', 'tds', 'other'];

const { issueNo, receiptFigures, sendReceipt } = require('../lib/receipt-mail');
const { ONE_CHEQUE_FROM } = require('../lib/one-cheque');
const PROOF = require('../lib/receipt-proof');
const fmtCut = () => new Date(ONE_CHEQUE_FROM + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

async function list(projectId, status) {
  return db.q(
    `select r.id, r.joint_key, r.received_on, r.amount, r.mode, r.bank, r.instrument_no, r.status, r.note, r.reverse_reason, r.opening, r.created_by, r.booking_id,
            u.unit_no, c.name as created_by_name, a.name as approved_by_name, r.approved_at, r.approved_note, r.receipt_no, r.receipt_sent_at,
            r.handed_on, r.deposited_on, r.bank_status, r.bank_on, r.bank_ref, r.bank_match, h.name as handed_by_name, dp.name as deposited_by_name, r.acc_received_at, ar.name as acc_received_by_name, r.deposit_bank,
            (select string_agg(y.name, ' & ' order by ap.seq) from booking_applicants ap join buyers y on y.id = ap.buyer_id where ap.booking_id = r.booking_id) as buyers,
            coalesce((select json_object_agg(s.head, s.amount) from receipt_splits s where s.receipt_id = r.id), '{}') as splits,
            (select count(*)::int from receipt_proofs p where p.receipt_id = r.id) as proof_pages, r.proof_read
       from receipts r left join bookings b on b.id = r.booking_id left join units u on u.id = b.unit_id
       left join users c on c.id = r.created_by left join users a on a.id = r.approved_by
       left join users h on h.id = r.handed_by left join users dp on dp.id = r.deposited_by left join users ar on ar.id = r.acc_received_by
      where r.project_id = $1 and ($2::text is null or r.status = $2)
      order by (r.status = 'pending') desc, r.received_on desc, r.id desc limit 1000`, [projectId, status]).then(mergeJoint);
}
// a jodi payment's parts (one per flat) shown as the one payment it is: the first part's row, with the flats and figures
// of all; whatever is done to it is done to every part
async function mergeJoint(rows) {
  const keys = [...new Set(rows.filter((r) => r.joint_key).map((r) => r.joint_key))];
  if (!keys.length) return rows;
  const all = await db.q(`select r.id, r.joint_key, r.amount, u.unit_no, coalesce((select json_object_agg(s.head, s.amount) from receipt_splits s where s.receipt_id = r.id), '{}') as splits
      from receipts r join bookings b on b.id = r.booking_id join units u on u.id = b.unit_id where r.joint_key = any($1::text[]) order by r.id`, [keys]);
  const out = [];
  for (const r of rows) {
    if (!r.joint_key) { out.push(r); continue; }
    const parts = all.filter((x) => x.joint_key === r.joint_key);
    if (parts[0].id !== r.id) continue; // shown once, on its first part
    const splits = {};
    for (const p of parts) for (const [h, v] of Object.entries(p.splits || {})) splits[h] = Math.round(((splits[h] || 0) + Number(v)) * 100) / 100;
    out.push({ ...r, unit_no: parts.map((p) => p.unit_no).join(' + '), amount: parts.reduce((a, p) => a + Number(p.amount), 0), splits, jodi: true, part_ids: parts.map((p) => p.id) });
  }
  return out;
}

// The buyer's WhatsApp for a receipt (payment_received template: name, amount, flat, date), once per receipt unless
// sent again by hand. Says why when it could not go (WhatsApp not connected, no mobile, no template).
async function receiptWhatsapp(id, u, again = false) {
  const L = require('../lib/letters');
  id = (await require('../lib/joint-flats').partsOf(id))[0] || id; // a jodi payment: one message, for the whole payment
  const r = await db.one(`select id, booking_id, amount, received_on, opening, wa_sent_at, status, joint_key,
      (select coalesce(sum(x.amount), 0) from receipts x where x.joint_key = receipts.joint_key) as joint_total,
      (select string_agg(u.unit_no, ' + ' order by x.id) from receipts x join bookings b on b.id = x.booking_id join units u on u.id = b.unit_id where x.joint_key = receipts.joint_key) as joint_units
    from receipts where id = $1`, [id]);
  if (!r || r.opening || !['pending', 'approved'].includes(r.status)) return { skipped: 'not a live receipt' };
  if (r.wa_sent_at && !again) return { skipped: 'already sent' };
  if (!again && (await require('../lib/receipt-mail').contractorFlat(r.id))) return { skipped: "contractor's flat: a bill adjustment, not the buyer's payment" };
  const k = await db.one(`select u.unit_no, (select string_agg(y.name, ' & ' order by a.seq) from booking_applicants a join buyers y on y.id = a.buyer_id where a.booking_id = b.id) as names
      from bookings b join units u on u.id = b.unit_id where b.id = $1`, [r.booking_id]);
  // with the receipt PDF when the template with a document is approved (Letter settings: waReceiptPdfTemplate)
  const set = await L.settings(), wa = require('../lib/whatsapp');
  let document = null;
  if (set.waReceiptPdfTemplate) {
    const f = await require('../lib/receipt-mail').receiptFigures(null, r.id);
    document = { content: require('../lib/demand-letter').buildReceipt(f.doc), url: wa.fileLink('receipt', r.id), open: `/api/receipts?pdf=${r.id}`, filename: `Receipt_${f.doc.receiptNo.replace(/[^A-Za-z0-9-]+/g, '_')}_${f.doc.unit}.pdf` };
  }
  const w = await L.waNotice({ bookingId: r.booking_id, kind: 'received', set, userId: u ? u.id : null, params: [k.names, L.rs(r.joint_key ? r.joint_total : r.amount), r.joint_key ? r.joint_units : k.unit_no, L.dmy(r.received_on)], document, template: set.waReceiptPdfTemplate || null });
  if (w.sent) await db.q('update receipts set wa_sent_at = now() where id = $1', [r.id]);
  return w;
}

const pdcLimit = () => new Date(Date.now() + 5.5 * 3600e3 + 366 * 864e5).toISOString().slice(0, 10);
module.exports = route({
  GET: async (req, res) => {
    const u = await auth.guard(req, res); if (!u) return;
    if (!['receipt.enter', 'receipt.approve', 'ledger.view'].some((p) => has(u, p))) return res.status(403).json({ error: 'Your role does not allow this.' });
    if (req.query.todeposit) {
      const c = await db.one(`select count(*)::int as n, coalesce(sum(r.amount), 0) as amt from receipts r join bookings b on b.id = r.booking_id
        where r.mode = 'cheque' and not r.opening and not b.sample and r.status in ('pending', 'approved') and r.bank_status is null and r.deposited_on is null and r.project_id = any($1)`, [u.projects]);
      return res.json(c);
    }
    // the credits on the bank statement nobody has entered yet (lib/bank-first.js)
    if (req.query.bankLines) return res.json({ rows: await require('../lib/bank-first').lines(), from: require('../lib/bank-first').FROM });
    if (req.query.joint) { const bk = await bookingFor(u, intOr(req.query.joint)); return res.json({ joint: await require('../lib/joint-flats').ofBooking(bk.id) }); }
    // the payment proof's page, as a picture (receipts the user's projects hold)
    if (req.query.proof) {
      const rc = await db.one('select project_id from receipts where id = $1', [intOr(req.query.proof)]);
      if (!rc) throw fail(404, 'Receipt not found.');
      needProject(u, rc.project_id);
      const pg = await PROOF.page(intOr(req.query.proof), intOr(req.query.i) || 0);
      if (!pg) throw fail(404, 'No proof on this receipt.');
      res.setHeader('Content-Type', 'image/jpeg'); res.setHeader('Cache-Control', 'private, max-age=300');
      return res.end(pg.data);
    }
    if (req.query.namedry) { if (!(u.role === 'admin' || has(u, 'receipt.approve') || has(u, 'accounts.manage'))) throw fail(403, 'Your role does not allow this.'); return res.json(await require('../lib/cheque-match').nameDryRun()); }
    if (req.query.cfg) { const c = await PROOF.settings(); return res.json({ proofRequired: !!c.proofRequired, nameMatch: !!c.nameMatch, autoApprove: c.autoApprove !== false }); }
    if (req.query.banks) return res.json({ banks: await db.q("select name from acc_banks where active order by name") });
    // all the flat's receipts in one PDF, and with ?letter=1 the latest demand letter and its architect's certificate
    if (req.query.pdfAll) {
      const bk = await bookingFor(u, intOr(req.query.pdfAll));
      const ids = await db.q("select id from receipts where booking_id = $1 and status in ('pending', 'approved') order by received_on, id", [bk.id]);
      const docs = []; for (const x of ids) docs.push((await receiptFigures(u, x.id)).doc);
      let letter = null;
      if (req.query.letter) {
        const l = await db.one("select figures, run_id from demand_letters where booking_id = $1 and letter_type = 'Demand Letter' order by created_at desc limit 1", [bk.id]);
        if (l) letter = { figures: l.figures, annex: await require('../lib/letters').runPages(l.run_id) };
      }
      if (!docs.length && !letter) throw fail(404, 'No receipts on this flat yet.');
      const unit = (docs[0] || (letter && letter.figures) || {}).unit || 'flat';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${String(unit).replace(/[^A-Za-z0-9-]+/g, '_')}_${letter ? 'receipts_and_demand_letter' : 'all_receipts'}.pdf"`);
      return res.end(require('../lib/demand-letter').buildPack(docs, letter));
    }
    if (req.query.pdf) {
      const f = await receiptFigures(u, intOr(req.query.pdf));
      const buf = require('../lib/demand-letter').buildReceipt(f.doc);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="Receipt_${f.doc.receiptNo.replace(/[^A-Za-z0-9-]+/g, '_')}_${f.doc.unit}.pdf"`);
      return res.end(buf);
    }
    const status = ['pending', 'approved', 'rejected', 'bounced', 'reversed'].includes(req.query.status) ? req.query.status : null;
    return res.json({ rows: await list(needProject(u, intOr(req.query.project)), status) });
  },
  POST: async (req, res, b) => {
    const u = await auth.guard(req, res); if (!u) return;
    const need = (p) => { if (!has(u, p)) throw fail(403, 'Your role does not allow this.'); };

    if (b.action === 'create') {
      need('receipt.enter');
      const bk = await bookingFor(u, intOr(b.bookingId));
      if (!['active', 'pending'].includes(bk.status)) throw fail(409, 'This booking is not active.');
      const amount = toPaise(b.amount);
      if (!(amount > 0)) throw fail(400, 'Enter the amount received.');
      // an online payment is entered from its line on the bank statement (lib/bank-first.js, 25 Dec 2026): date, amount
      // and UTR come from the bank, and the receipt is approved once saved
      const BF = require('../lib/bank-first');
      const bankLine = b.bankLineId ? await BF.line(intOr(b.bankLineId)) : null;
      if (b.bankLineId && !bankLine) throw fail(409, 'That bank payment has just been entered by someone else, or is no longer waiting. Refresh the page.');
      if (bankLine) {
        if (Math.abs(Number(bankLine.amount) - rupees(amount)) > 0.005) throw fail(400, `The bank shows ₹${Number(bankLine.amount).toLocaleString('en-IN')}. Enter that amount.`);
        b.receivedOn = String(bankLine.txn_date instanceof Date ? bankLine.txn_date.toISOString() : bankLine.txn_date).slice(0, 10); b.mode = 'bank';
        if (!str(b.instrumentNo, 60)) b.instrumentNo = bankLine.reference || null;
      }
      const on = /^\d{4}-\d{2}-\d{2}$/.test(b.receivedOn || '') ? b.receivedOn : null;
      // a post-dated cheque is entered the day the buyer hands it over, with the cheque's date (Rafi Sir with CRM, 25 Dec
      // 2026): it waits as a PDC, cannot be marked deposited before its date, and counts only once the bank shows it
      if (!on || on > (b.mode === 'cheque' ? pdcLimit() : today())) throw fail(400, b.mode === 'cheque' ? 'Enter the date received, or the cheque\'s date for a post-dated cheque (up to a year ahead).' : 'Enter the date received (not in the future). A post-dated cheque is entered as a cheque, with its date.');
      if ((b.mode || 'bank') === 'bank' && !bankLine && on >= BF.FROM) throw fail(400, 'An online payment is entered once it is in the bank: after the statement is read it shows under "Money in the bank: whose is it?" on Receipts. Pick it there, attach the proof and save.');
      const splits = {};
      let sum = 0;
      for (const h of HEADS) {
        const v = b.splits && b.splits[h];
        if (v === undefined || v === null || v === '') continue;
        const p = toPaise(v);
        if (!(p >= 0)) throw fail(400, `The ${h.replace('_', ' ')} part looks wrong.`);
        if (p > 0) { splits[h] = p; sum += p; }
      }
      if (sum !== amount) throw fail(400, `The parts add up to ₹${rupees(sum)}, but the receipt is ₹${rupees(amount)}. They must match.`);
      const mode = MODES.includes(b.mode) ? b.mode : 'bank';
      const instrument = str(b.instrumentNo, 60) || null;
      const proof = PROOF.pages(b.proof);
      if (!proof.length && (await PROOF.settings()).proofRequired) throw fail(400, 'Attach the payment proof: the screenshot of the transfer, a photo of the cheque, the cash receipt or the challan.');
      // Rules agreed in the 4 Nov meeting:
      //  - one cheque pays one flat: a cheque dated from ONE_CHEQUE_FROM (go-live) that is already entered on another flat is refused
      //    (separate cheques per flat). Older cheques were sometimes written for two or three flats: those may still be split, with a confirm;
      //  - the same cheque / UTR for the same amount on the same flat is a double entry and is refused (any date, unless the first bounced).
      if (instrument) {
        const norm = "upper(regexp_replace(r.instrument_no, '\\s', '', 'g')) = upper(regexp_replace($2, '\\s', '', 'g'))";
        const twin = await db.one(`select r.id, u.unit_no from receipts r join bookings bb on bb.id = r.booking_id join units u on u.id = bb.unit_id
            where r.booking_id = $1 and ${norm} and r.amount = $3 and r.status not in ('rejected', 'reversed', 'bounced') limit 1`, [bk.id, instrument, rupees(amount)]);
        // 20 Nov 2026: refused whatever the date (B-1502's cheque 505765 was entered on 16 and 20 Nov); a bounced cheque presented again is allowed
        if (twin) throw Object.assign(fail(409, `This receipt is already entered: ${twin.unit_no}, ${mode === 'cheque' ? 'cheque' : 'UTR'} ${instrument} for the same amount. It cannot be entered twice.`), { duplicate: twin.id, blocked: true });
        if (mode === 'cheque' && on >= ONE_CHEQUE_FROM) {
          const other = await db.one(`select r.id, r.booking_id, u.unit_no from receipts r join bookings bb on bb.id = r.booking_id join units u on u.id = bb.unit_id
              where r.project_id = $1 and r.booking_id <> $3 and r.mode = 'cheque' and ${norm} and r.status not in ('rejected', 'reversed', 'bounced') limit 1`, [bk.project_id, instrument, bk.id]);
          if (other && !(await require('../lib/joint-flats').samePair(bk.id, other.booking_id))) throw Object.assign(fail(409, `Cheque ${instrument} is already entered on ${other.unit_no}. One cheque can pay only one flat: ask the buyer for a separate cheque for each flat.`), { duplicate: other.id, blocked: true });
        }
      }
      // the same UTR / cheque number already entered elsewhere (another flat's transfer, or the same flat on another date): ask before saving it again
      if (instrument && !b.allowDuplicate) {
        const dup = await db.one(`select r.id, r.amount, r.received_on, u.unit_no from receipts r join bookings bb on bb.id = r.booking_id join units u on u.id = bb.unit_id
            where r.project_id = $1 and upper(regexp_replace(r.instrument_no, '\\s', '', 'g')) = upper(regexp_replace($2, '\\s', '', 'g')) and r.status not in ('rejected') limit 1`, [bk.project_id, instrument]);
        if (dup) throw Object.assign(fail(409, mode === 'cheque'
          ? `Cheque ${instrument} is already entered on ${dup.unit_no} (₹${Number(dup.amount).toLocaleString('en-IN')}). Cheques dated before ${fmtCut()} may pay more than one flat: if this cheque was split across flats, save it and confirm. The bank statement is then matched on the total of the parts.`
          : `UTR / cheque ${instrument} is already entered: ${dup.unit_no}, ₹${Number(dup.amount).toLocaleString('en-IN')}. If it really is one payment split across flats, save it again and confirm.`), { duplicate: dup.id });
      }
      const id = await db.tx(async (t) => {
        const row = await t.one(
          `insert into receipts (project_id, booking_id, received_on, amount, mode, bank, instrument_no, account_no, note, created_by)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
          [bk.project_id, bk.id, on, rupees(amount), mode, str(b.bank, 80) || null, instrument, str(b.accountNo, 30) || null, str(b.note, 300) || null, u.id]);
        for (const [h, p] of Object.entries(splits)) await t.q('insert into receipt_splits (receipt_id, head, amount) values ($1, $2, $3)', [row.id, h, rupees(p)]);
        if (proof.length) await PROOF.save(t, [row.id], proof, { name: str(b.proofName, 160), userId: u.id });
        if (b.proofRead && typeof b.proofRead === 'object') await t.q('update receipts set proof_read = $2 where id = $1', [row.id, b.proofRead]);
        await audit.record(t.q, { user: u, action: 'create', entity: 'receipt', entityId: row.id, projectId: bk.project_id, after: { unit: bk.unit_no, receivedOn: on, amount: rupees(amount), mode, instrument, splits: Object.fromEntries(Object.entries(splits).map(([h, p]) => [h, rupees(p)])) } });
        return row.id;
      });
      if (bankLine) {
        await db.q("update receipts set bank_acc_id = $2, bank_ref = $3, bank_on = $4, bank_match = 'picked from the statement', bank_status = 'cleared', status = 'approved', approved_by = null, approved_at = now(), approved_note = 'In the bank: picked from the statement' where id = $1",
          [id, bankLine.id, bankLine.ref_id, bankLine.txn_date]);
        await audit.record(db.q, { user: u, action: 'approve', entity: 'receipt', entityId: id, projectId: bk.project_id, after: { status: 'approved', by: 'bank statement', line: bankLine.ref_id } });
        const mail = await require('../lib/receipt-mail').autoSend(id, 'final', u);
        const whatsapp = await receiptWhatsapp(id, u).catch((e) => ({ error: e.message }));
        return res.json({ ok: true, id, mail, whatsapp, approved: true });
      }
      // a cheque: Accounts is told straight away, in Dream Chat (with the chime) and on the top bar count
      if (mode === 'cheque') await require('../lib/team').system('accounts', `Cheque to deposit: ${bk.unit_no}, ₹${Math.round(rupees(amount)).toLocaleString('en-IN')}${instrument ? ', cheque ' + instrument : ''}${b.bank ? ' (' + str(b.bank, 80) + ')' : ''}, received ${on}, entered by ${u.name}. Mark it Received when you have it, and Deposited when it goes to the bank.`, { bookingId: bk.id, receiptId: id, needsAction: true });
      // the buyer gets the provisional receipt ("subject to clearance") straight away
      const mail = await require('../lib/receipt-mail').autoSend(id, 'provisional', u);
      // and on WhatsApp (19 Nov 2026: as soon as the receipt is entered, not only once it is approved)
      const whatsapp = await receiptWhatsapp(id, u).catch((e) => ({ error: e.message }));
      return res.json({ ok: true, id, mail, whatsapp });
    }

    // a jodi flat's payment (lib/joint-flats.js): one transfer or cheque for both flats, entered once and saved as a receipt per
    // flat (same UTR / cheque, AV + GST at each flat's rate); parts: [{ bookingId, amount }] adding up to the amount
    if (b.action === 'create-joint') {
      need('receipt.enter');
      const JF = require('../lib/joint-flats');
      const first = await bookingFor(u, intOr(b.bookingId));
      const g = await JF.ofBooking(first.id); if (!g) throw fail(400, `${first.unit_no} is not set up as a jodi flat.`);
      const amount = toPaise(b.amount); if (!(amount > 0)) throw fail(400, 'Enter the amount received.');
      const on = /^\d{4}-\d{2}-\d{2}$/.test(b.receivedOn || '') ? b.receivedOn : null;
      // a post-dated cheque is entered the day the buyer hands it over, with the cheque's date (Rafi Sir with CRM, 25 Dec
      // 2026): it waits as a PDC, cannot be marked deposited before its date, and counts only once the bank shows it
      if (!on || on > (b.mode === 'cheque' ? pdcLimit() : today())) throw fail(400, b.mode === 'cheque' ? 'Enter the date received, or the cheque\'s date for a post-dated cheque (up to a year ahead).' : 'Enter the date received (not in the future). A post-dated cheque is entered as a cheque, with its date.');
      // the ERP divides it between the flats by itself (by what each owes now), unless the parts are given
      const given = Array.isArray(b.parts) && b.parts.some((p) => toPaise(p.amount) > 0);
      const parts = (given ? b.parts : JF.split(rupees(amount), g.flats).map((f) => ({ bookingId: f.bookingId, amount: f.amount }))).map((p) => ({ f: g.flats.find((f) => f.bookingId === intOr(p.bookingId)), paise: toPaise(p.amount) })).filter((p) => p.paise > 0);
      if (parts.some((p) => !p.f)) throw fail(400, 'Every part must be one of the jodi flats.');
      const sum = parts.reduce((a, p) => a + p.paise, 0);
      if (sum !== amount) throw fail(400, `The flats' parts add up to ₹${rupees(sum)}, but the payment is ₹${rupees(amount)}. They must match.`);
      const mode = MODES.includes(b.mode) ? b.mode : 'bank';
      const instrument = str(b.instrumentNo, 60) || null;
      const proof = PROOF.pages(b.proof);
      if (!proof.length && (await PROOF.settings()).proofRequired) throw fail(400, 'Attach the payment proof: the screenshot of the transfer, a photo of the cheque, the cash receipt or the challan.');
      if (instrument) for (const p of parts) {
        const twin = await db.one(`select r.id from receipts r where r.booking_id = $1 and upper(regexp_replace(r.instrument_no, '\\s', '', 'g')) = upper(regexp_replace($2, '\\s', '', 'g')) and r.status not in ('rejected', 'reversed', 'bounced') limit 1`, [p.f.bookingId, instrument]);
        if (twin) throw Object.assign(fail(409, `${p.f.unit} already has a receipt with ${mode === 'cheque' ? 'cheque' : 'UTR'} ${instrument}. It cannot be entered twice.`), { duplicate: twin.id, blocked: true });
      }
      const units = parts.map((p) => p.f.unit).join(' + ');
      const note = (`Jodi payment ₹${Number(rupees(amount)).toLocaleString('en-IN')} for ${units}` + (str(b.note, 200) ? `. ${str(b.note, 200)}` : '')).slice(0, 300);
      const jointKey = `J${g.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const ids = await db.tx(async (t) => {
        const out = [];
        for (const p of parts) {
          const amt = rupees(p.paise), sp = JF.avGst(amt, p.f.gstRate);
          const row = await t.one(`insert into receipts (project_id, booking_id, received_on, amount, mode, bank, instrument_no, account_no, note, created_by, joint_key)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`, [first.project_id, p.f.bookingId, on, amt, mode, str(b.bank, 80) || null, instrument, str(b.accountNo, 30) || null, note, u.id, jointKey]);
          for (const [h, v] of Object.entries(sp)) if (v > 0) await t.q('insert into receipt_splits (receipt_id, head, amount) values ($1, $2, $3)', [row.id, h, v]);
          await audit.record(t.q, { user: u, action: 'create', entity: 'receipt', entityId: row.id, projectId: first.project_id, after: { unit: p.f.unit, receivedOn: on, amount: amt, mode, instrument, splits: sp, jodi: units, total: rupees(amount) } });
          if (proof.length) await PROOF.save(t, [row.id], proof, { name: str(b.proofName, 160), userId: u.id });
          out.push({ id: row.id, unit: p.f.unit, amount: amt });
        }
        return out;
      });
      if (mode === 'cheque') await require('../lib/team').system('accounts', `Cheque to deposit (jodi flats ${units}): ₹${Math.round(rupees(amount)).toLocaleString('en-IN')}${instrument ? ', cheque ' + instrument : ''}${b.bank ? ' (' + str(b.bank, 80) + ')' : ''}, received ${on}, entered by ${u.name}. One cheque, split ${ids.map((x) => x.unit + ' ₹' + Math.round(x.amount).toLocaleString('en-IN')).join(', ')}.`, { bookingId: first.id, receiptId: ids[0].id, needsAction: true });
      // the buyer gets one receipt for the whole payment (both flats on it)
      const mail = await require('../lib/receipt-mail').autoSend(ids[0].id, 'provisional', u).catch(() => null);
      const whatsapp = await receiptWhatsapp(ids[0].id, u).catch(() => null);
      return res.json({ ok: true, ids, id: ids[0].id, units, mail, whatsapp });
    }

    // Read a payment proof (its first page) to fill the receipt form: nothing is saved
    if (b.action === 'read-proof') {
      if (!has(u, 'receipt.enter') && !has(u, 'receipt.approve')) throw fail(403, 'Your role does not allow this.');
      const [pg] = PROOF.pages([b.data]);
      return res.json({ ok: true, read: await PROOF.read(pg) });
    }
    // Attach (or replace) the proof on a receipt already entered; on a jodi payment, on every part
    if (b.action === 'proof') {
      // after entry, only Accounts, the approvers and the CRM wing managers correct it (Rafi Sir, 14 Dec 2026)
      if (!has(u, 'receipt.approve') && !has(u, 'receipt.fix')) throw fail(403, 'Only Accounts and the CRM wing managers can correct a receipt\'s proof or bank / UTR. Ask them.');
      const rc = await db.one('select id, project_id, status from receipts where id = $1', [intOr(b.id)]);
      if (!rc) throw fail(404, 'Receipt not found.');
      needProject(u, rc.project_id);
      if (!['pending', 'approved', 'bounced'].includes(rc.status)) throw fail(409, 'This receipt was rejected or reversed.');
      const bufs = PROOF.pages(b.pages);
      if (!bufs.length) throw fail(400, 'Choose the screenshot, photo or PDF.');
      const ids = await require('../lib/joint-flats').partsOf(rc.id);
      await db.tx(async (t) => {
        await PROOF.save(t, ids.length ? ids : [rc.id], bufs, { name: str(b.name, 160), userId: u.id });
        await audit.record(t.q, { user: u, action: 'add-proof', entity: 'receipt', entityId: rc.id, projectId: rc.project_id, after: { pages: bufs.length, name: str(b.name, 160) } });
      });
      return res.json({ ok: true, pages: bufs.length });
    }
    // Correct the payer's bank and the UTR / cheque number of a receipt still waiting for approval (the minutes of
    // 9 Dec 2026); the bank statement match is then tried again
    if (b.action === 'edit-ref') {
      // after entry, only Accounts, the approvers and the CRM wing managers correct it (Rafi Sir, 14 Dec 2026)
      if (!has(u, 'receipt.approve') && !has(u, 'receipt.fix')) throw fail(403, 'Only Accounts and the CRM wing managers can correct a receipt\'s proof or bank / UTR. Ask them.');
      const rc = await db.one('select id, project_id, booking_id, status, bank, instrument_no, amount, mode, received_on::text as received_on from receipts where id = $1', [intOr(b.id)]);
      if (!rc) throw fail(404, 'Receipt not found.');
      needProject(u, rc.project_id);
      // the date paid, on a receipt still waiting: entered wrongly (12 Dec for a 28 Nov transfer), it never meets its bank
      // line and stays waiting (CRM wing managers' videos, 18 Dec 2026). Not on an approved receipt: that date is the bank's.
      let date = rc.received_on;
      if (b.receivedOn && String(b.receivedOn) !== rc.received_on) {
        if (rc.status !== 'pending') throw fail(409, 'The date can be corrected only on a receipt still waiting for approval.');
        const d = String(b.receivedOn); const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(Date.parse(d)) || d > today || d < '2015-01-01') throw fail(400, 'Give the date the money was paid (not in the future).');
        date = d;
      }
      // an approved one too: entries from the day before are usually approved by the bank check before anyone spots the
      // wrong UTR or bank name (16 Dec 2026, Accounts). The amount, date and flat never change here.
      if (!['pending', 'approved'].includes(rc.status)) throw fail(409, 'Only a receipt waiting for approval or approved can be corrected here.');
      const bank = str(b.bank, 80) || null, instrument = str(b.instrumentNo, 60) || null;
      if (instrument) {
        const twin = await db.one(`select r.id from receipts r where r.booking_id = $1 and r.id <> $4 and upper(regexp_replace(r.instrument_no, '\\s', '', 'g')) = upper(regexp_replace($2, '\\s', '', 'g')) and r.amount = $3 and r.status not in ('rejected', 'reversed', 'bounced') limit 1`, [rc.booking_id, instrument, rc.amount, rc.id]);
        if (twin) throw fail(409, `This flat already has a receipt with ${rc.mode === 'cheque' ? 'cheque' : 'UTR'} ${instrument} for the same amount.`);
      }
      const ids = await require('../lib/joint-flats').partsOf(rc.id);
      await db.tx(async (t) => {
        await t.q('update receipts set bank = $2, instrument_no = $3, received_on = $5 where id = any($1::int[]) and status = $4', [ids.length ? ids : [rc.id], bank, instrument, rc.status, date]);
        await audit.record(t.q, { user: u, action: 'edit-ref', entity: 'receipt', entityId: rc.id, projectId: rc.project_id, before: { bank: rc.bank, instrument: rc.instrument_no, date: rc.received_on }, after: { bank, instrument, date } });
      });
      const match = await require('../lib/cheque-match').run({ user: u, trigger: 'edit-ref' }).catch(() => null);
      const now = await db.one('select status, bank_match from receipts where id = $1', [rc.id]);
      return res.json({ ok: true, receiptStatus: now.status, bankMatch: now.bank_match, match });
    }
    // Receipts settings: proof required, matching by name (Head Accounts / Admin)
    if (b.action === 'settings') {
      if (!(u.role === 'admin' || has(u, 'accounts.manage') || has(u, 'receipt.approve'))) throw fail(403, 'Only Head Accounts or Admin can change this.');
      const cur = await PROOF.settings(), v = { ...cur };
      for (const k of ['proofRequired', 'nameMatch', 'autoApprove']) if (b[k] != null) v[k] = !!b[k];
      await db.q("insert into settings (key, value) values ('receipts', $1) on conflict (key) do update set value = excluded.value", [v]);
      await audit.record(db.q, { user: u, action: 'update', entity: 'settings', entityId: 'receipts', before: cur, after: v });
      return res.json({ ok: true, ...v });
    }

    // WhatsApp the buyer about this receipt by hand (the receipt window's button)
    if (b.action === 'receipt-whatsapp') {
      const rc = await db.one('select project_id from receipts where id = $1', [intOr(b.id)]);
      if (!rc) throw fail(404, 'Receipt not found.');
      needProject(u, rc.project_id);
      const w = await receiptWhatsapp(intOr(b.id), u, true);
      if (w.skipped) throw fail(409, `Not sent on WhatsApp: ${w.skipped}.`);
      return res.json({ ok: true, ...w });
    }
    // Email the payment receipt (PDF attached) to the buyer; until the ERP is live, to the test address only.
    if (b.action === 'receipt-email') {
      if (!(has(u, 'receipt.enter') || has(u, 'receipt.approve') || has(u, 'demand.raise'))) throw fail(403, 'Your role does not allow this.');
      return res.json({ ok: true, ...(await sendReceipt(intOr(b.id), { user: u })) });
    }
    if (b.action === 'bankcheck') {
      if (!(has(u, 'receipt.approve') || has(u, 'accounts.enter'))) throw fail(403, 'Your role does not allow this.');
      return res.json({ ok: true, ...(await require('../lib/cheque-match').run({ user: u, trigger: 'manual' })) });
    }
    // Several cheques deposited together (one paying-in slip), into one bank account.
    if (b.action === 'deposited' && Array.isArray(b.ids)) {
      if (!(has(u, 'accounts.enter') || has(u, 'receipt.approve'))) throw fail(403, 'Only Accounts marks a cheque deposited.');
      let ids = b.ids.map((x) => intOr(x)).filter(Boolean).slice(0, 300); if (!ids.length) throw fail(400, 'Tick the cheques deposited.');
      ids = (await db.q('select x.id from receipts r join receipts x on x.id = r.id or (r.joint_key is not null and x.joint_key = r.joint_key) where r.id = any($1::int[])', [ids])).map((x) => x.id);
      const on = /^\d{4}-\d{2}-\d{2}$/.test(b.on || '') ? b.on : today(); if (on > today()) throw fail(400, 'The date cannot be in the future.');
      const bank = str(b.bank, 80) || null;
      const rows = await db.q(`update receipts set deposited_on = $2, deposited_by = $3, deposit_bank = coalesce($4, deposit_bank), handed_on = coalesce(handed_on, $2),
          acc_received_at = coalesce(acc_received_at, now()), acc_received_by = coalesce(acc_received_by, $3)
        where id = any($1) and project_id = any($5) and mode = 'cheque' and bank_status is null and deposited_on is null and received_on <= $2 returning id, project_id`, [ids, on, u.id, bank, u.projects]);
      for (const x of rows) await audit.record(db.q, { user: u, action: 'deposited', entity: 'receipt', entityId: x.id, projectId: x.project_id, after: { on, bank } });
      await db.q("update team_messages set done_at = now(), done_by = $2 where receipt_id = any($1) and kind = 'system' and done_at is null and body like 'Cheque to deposit%'", [rows.map((x) => x.id), u.id]);
      return res.json({ ok: true, count: rows.length, skipped: ids.length - rows.length });
    }
    const r = await db.one('select * from receipts where id = $1', [intOr(b.id)]);
    if (!r) throw fail(404, 'Receipt not found.');
    needProject(u, r.project_id);
    // a jodi payment: what is done to it is done to each flat's part
    const all = await require('../lib/joint-flats').partsOf(r.id);
    if (b.action === 'received') {
      if (!(has(u, 'accounts.enter') || has(u, 'receipt.approve'))) throw fail(403, 'Only Accounts confirms a cheque received.');
      if (r.mode !== 'cheque' || r.acc_received_at) throw fail(409, r.acc_received_at ? 'Already marked received.' : 'This receipt is not a cheque.');
      await db.q('update receipts set acc_received_at = now(), acc_received_by = $2, handed_on = coalesce(handed_on, $3) where id = any($1::int[])', [all, u.id, today()]);
      await audit.record(db.q, { user: u, action: 'received', entity: 'receipt', entityId: r.id, projectId: r.project_id });
      return res.json({ ok: true });
    }
    if (b.action === 'handed' || b.action === 'deposited') {
      if (b.action === 'handed') need('receipt.enter'); else if (!(has(u, 'accounts.enter') || has(u, 'receipt.approve'))) throw fail(403, 'Only Accounts marks a cheque deposited.');
      if (r.mode !== 'cheque') throw fail(400, 'This receipt is not a cheque.');
      if (r.bank_status) throw fail(409, 'This cheque is already on the bank statement.');
      const on = /^\d{4}-\d{2}-\d{2}$/.test(b.on || '') ? b.on : today();
      if (on > today() || on < String(r.received_on instanceof Date ? r.received_on.toISOString() : r.received_on).slice(0, 10)) throw fail(400, 'The date must be between the day the cheque was received and today.');
      if (b.action === 'handed') await db.q('update receipts set handed_on = $2, handed_by = $3 where id = any($1::int[])', [all, on, u.id]);
      else {
        await db.q('update receipts set deposited_on = $2, deposited_by = $3, handed_on = coalesce(handed_on, $2), deposit_bank = coalesce($4, deposit_bank), acc_received_at = coalesce(acc_received_at, now()), acc_received_by = coalesce(acc_received_by, $3) where id = any($1::int[])', [all, on, u.id, str(b.bank, 80) || null]);
        await db.q("update team_messages set done_at = now(), done_by = $2 where receipt_id = any($1::int[]) and kind = 'system' and done_at is null and body like 'Cheque to deposit%'", [all, u.id]);
      }
      await audit.record(db.q, { user: u, action: b.action, entity: 'receipt', entityId: r.id, projectId: r.project_id, after: { on } });
      return res.json({ ok: true });
    }
    need('receipt.approve');

    // A receipt entered on the wrong flat moved to the right one (Rafi Sir, 11 Dec 2026): same receipt, number and split,
    // only the flat changes; the old and new flat are in the audit log. Not for a jodi payment (one payment across flats).
    if (b.action === 'move') {
      if (r.joint_key) throw fail(409, 'This is a jodi payment across flats; it cannot be moved on its own.');
      const reason = str(b.reason, 300); if (!reason) throw fail(400, 'Give the reason.');
      const unit = str(b.unit, 20).toUpperCase().replace(/\s+/g, '');
      const to = await db.one(`select b.id, b.status, u.unit_no from bookings b join units u on u.id = b.unit_id
         where u.project_id = $1 and upper(replace(u.unit_no, ' ', '')) = $2 and b.status in ('active', 'pending') and not b.sample order by b.id desc limit 1`, [r.project_id, unit]);
      if (!to) throw fail(404, `No active booking on ${unit || 'that flat'} in this project.`);
      if (to.id === r.booking_id) throw fail(400, 'The receipt is already on that flat.');
      const from = await db.one('select u.unit_no from bookings b join units u on u.id = b.unit_id where b.id = $1', [r.booking_id]);
      await db.tx(async (t) => {
        await t.q('update receipts set booking_id = $2 where id = $1', [r.id, to.id]);
        await t.q('update team_messages set booking_id = $2 where receipt_id = $1', [r.id, to.id]);
        await audit.record(t.q, { user: u, action: 'move', entity: 'receipt', entityId: r.id, projectId: r.project_id, before: { unit: from && from.unit_no, booking: r.booking_id }, after: { unit: to.unit_no, booking: to.id }, note: reason });
      });
      return res.json({ ok: true, from: from && from.unit_no, to: to.unit_no });
    }
    if (b.action === 'approve' || b.action === 'reject') {
      if (r.status !== 'pending') throw fail(409, 'This receipt is not waiting for approval.');
      notOwn(u, r.created_by);
      const status = b.action === 'approve' ? 'approved' : 'rejected';
      // Decided 5 Nov 2026: cheques and transfers are approved by the bank statement (2 pm and 7 pm runs). Head Accounts
      // approves one by hand only once the statement shows it (a match on flat and amount, which needs a person to confirm),
      // and receipts that never pass through the bank (TDS, other).
      // A receipt dated before the statements are checked from (a missing old one entered while correcting the CRM) can never
      // appear on a run, so Head Accounts approves it by hand against Tally.
      const stStart = await require('../lib/bank-auto').setting('statement_start', '2026-10-01');
      const oldOne = String(r.received_on instanceof Date ? r.received_on.toISOString() : r.received_on).slice(0, 10) < String(stStart).replace(/"/g, '').slice(0, 10);
      // an old payment the bank check no longer looks back to (it reads about 13 months): approved by hand once the ERP's
      // own bank statement shows it for this flat (same amount, 3 days before to 45 after; the flat or the UTR / cheque
      // number on the line), and linked to that line (Rafi Sir, 23 Dec 2026)
      if (status === 'approved' && ['cheque', 'bank'].includes(r.mode) && !r.bank_acc_id && !r.opening && !oldOne) {
        const fu = await db.one('select u.unit_no from bookings bk join units u on u.id = bk.unit_id where bk.id = $1', [r.booking_id]);
        const no = String(r.instrument_no || '').replace(/\D/g, '');
        const line = await db.one(`select l.id, l.ref_id, l.txn_date from acc_receipts l where l.book = $1 and abs(l.amount - $2) < 1
            and l.txn_date between $3::date - 3 and $3::date + 45 and coalesce(l.cheque_status, '') not in ('Bounced', 'Not found on statement')
            and (l.unit_no = $4 or ($5 <> '' and length($5) >= 6 and regexp_replace(coalesce(l.description, '') || ' ' || coalesce(l.reference, ''), '\\D', '', 'g') like '%' || $5 || '%'))
            and not exists (select 1 from receipts x where x.bank_acc_id = l.id and x.status in ('pending', 'approved'))
            order by abs(l.txn_date - $3::date) limit 1`, [require('../lib/book').cur(), r.amount, r.received_on, fu && fu.unit_no, no]);
        if (!line || !(u.role === 'admin' || has(u, 'receipt.approve')))
          throw fail(409, 'Cheques and transfers are approved by the bank statement (2 pm and 7 pm). This one is not on the statement yet, so it cannot be approved by hand.');
        await db.q("update receipts set bank_acc_id = $2, bank_ref = $3, bank_on = $4, bank_match = 'checked by hand', bank_status = coalesce(bank_status, 'cleared') where id = $1", [r.id, line.id, line.ref_id, line.txn_date]);
        r.bank_acc_id = line.id; r.quietOld = true;
      }
      if (status === 'approved') { const st = await db.one('select status from bookings where id = $1', [r.booking_id]); if (!st || !['active', 'pending'].includes(st.status)) throw fail(409, `This flat's booking is ${st ? st.status : 'gone'}: the receipt cannot be approved on it. Reject it, or record it against the refund in Accounts.`); }
      await db.tx(async (t) => {
        const done = await t.q("update receipts set status = $2, approved_by = $3, approved_at = now(), reverse_reason = $4 where id = any($1::int[]) and status = 'pending' returning id", [all, status, u.id, b.action === 'reject' ? str(b.reason, 300) || null : null]);
        if (!done.length || (status === 'rejected' && done.length !== all.length)) throw fail(409, 'Someone else has just dealt with this receipt. Refresh the page.');
        await audit.record(t.q, { user: u, action: b.action, entity: 'receipt', entityId: r.id, projectId: r.project_id, before: { status: r.status }, after: { status }, note: str(b.reason, 300) || null });
      });
      // the buyer gets a WhatsApp thank-you once the payment is approved (payment_received template)
      let whatsapp = null;
      // an old payment approved by hand now gets no thank-you: the buyer paid long ago
      if (status === 'approved' && !r.opening && !r.quietOld && !r.wa_sent_at) whatsapp = await receiptWhatsapp(r.id, u).catch((e) => ({ error: e.message }));
      // the final receipt, with its number, by email
      const mail = status === 'approved' && !r.opening && !r.quietOld ? await require('../lib/receipt-mail').autoSend(r.id, 'final', u) : null;
      return res.json({ ok: true, whatsapp, mail });
    }
    if (b.action === 'bounce' || b.action === 'reverse') {
      if (r.status !== 'approved') throw fail(409, 'Only an approved receipt can be marked bounced or reversed.');
      const reason = str(b.reason, 300); if (!reason) throw fail(400, 'Give the reason.');
      const status = b.action === 'bounce' ? 'bounced' : 'reversed';
      await db.tx(async (t) => {
        await t.q("update receipts set status = $2, reverse_reason = $3 where id = any($1::int[]) and status = 'approved'", [all, status, reason]);
        await audit.record(t.q, { user: u, action: b.action, entity: 'receipt', entityId: r.id, projectId: r.project_id, before: { status: r.status }, after: { status }, note: reason });
      });
      return res.json({ ok: true });
    }
    // a cheque marked bounced by mistake (or matched to the wrong return): back to approved, with the reason on record
    if (b.action === 'unbounce') {
      if (r.status !== 'bounced') throw fail(409, 'This receipt is not marked bounced.');
      const reason = str(b.reason, 300); if (!reason) throw fail(400, 'Say why the cheque did not bounce.');
      await db.tx(async (t) => {
        // kept by hand: the bank check no longer links or bounces this receipt on its own
        await t.q("update receipts set status = 'approved', reverse_reason = null, bank_status = 'cleared', bank_acc_id = null, bank_match = 'kept by hand' where id = any($1::int[]) and status = 'bounced'", [all]);
        await audit.record(t.q, { user: u, action: 'unbounce', entity: 'receipt', entityId: r.id, projectId: r.project_id, before: { status: 'bounced', reason: r.reverse_reason }, after: { status: 'approved' }, note: reason });
      });
      return res.json({ ok: true });
    }
    // the split of an approved receipt corrected (e.g. part of it was GST): same receipt and number, old and new split kept
    if (b.action === 'resplit') {
      if (r.joint_key) throw fail(409, 'This is a jodi flats payment: the ERP divides it between the two flats by itself. To change it, reverse it and enter it again.');
      if (r.status !== 'approved') throw fail(409, 'Only an approved receipt can be corrected this way.');
      const reason = str(b.reason, 300); if (!reason) throw fail(400, 'Give the reason for the correction.');
      const C = require('../lib/changes');
      if (!C.isApprover(u)) { // a new split waits for the Chairman's or Sameer's approval
        const ru = await db.one('select u.unit_no from bookings bk join units u on u.id = bk.unit_id where bk.id = $1', [r.booking_id]);
        const ch = await C.receiptChange(u, r, { splits: b.splits });
        const out = await C.create({ user: u, kind: 'receipt', entityId: r.id, projectId: r.project_id, bookingId: r.booking_id, title: `the split of a receipt of ${ru ? ru.unit_no : 'a flat'}`, summary: ch.summary, before: ch.before, after: ch.after, reason });
        return res.json({ ok: true, pendingApproval: true, id: out.id });
      }
      const amount = toPaise(r.amount); const splits = {}; let sum = 0;
      for (const h of HEADS) { const v = b.splits && b.splits[h]; if (v === undefined || v === null || v === '') continue; const p = toPaise(v); if (!(p >= 0)) throw fail(400, `The ${h.replace('_', ' ')} part looks wrong.`); if (p > 0) { splits[h] = p; sum += p; } }
      if (sum !== amount) throw fail(400, `The parts add up to ₹${rupees(sum)}, but the receipt is ₹${rupees(amount)}. They must match.`);
      const before = await db.q('select head, amount from receipt_splits where receipt_id = $1', [r.id]);
      await db.tx(async (t) => {
        await t.q('delete from receipt_splits where receipt_id = $1', [r.id]);
        for (const [h, p] of Object.entries(splits)) await t.q('insert into receipt_splits (receipt_id, head, amount) values ($1, $2, $3)', [r.id, h, rupees(p)]);
        await audit.record(t.q, { user: u, action: 'resplit', entity: 'receipt', entityId: r.id, projectId: r.project_id, before: Object.fromEntries(before.map((x) => [x.head, Number(x.amount)])), after: Object.fromEntries(Object.entries(splits).map(([h, p]) => [h, rupees(p)])), note: reason });
      });
      return res.json({ ok: true });
    }
    throw fail(400, 'Unknown action.');
  },
});
