// Payment proof on every receipt (Rafi Sir, 9 Dec 2026): the screenshot of an NEFT / RTGS / IMPS / UPI transfer, a photo
// of the cheque or DD, the signed cash receipt, the TDS challan. It is kept on the receipt itself (not in a WhatsApp
// group), as page images the browser makes (JPEG, like the architect's certificates), and Head Accounts sees it when
// approving. The ERP also reads it (Claude): amount, date, the UTR / RRN / UPI reference or cheque number, the sender's
// name and bank, to fill the receipt form, so CRM only checks what was read.
const db = require('./db');
const { fail } = require('./http');

const MAX_PAGES = 4, MAX_BYTES = 2.5e6;
const MODEL = () => process.env.ANTHROPIC_PROOF_MODEL || process.env.ANTHROPIC_PLAN_MODEL || 'claude-sonnet-5-5';

async function settings() {
  const r = await db.one("select value from settings where key = 'receipts'");
  return { autoApprove: true, proofRequired: false, nameMatch: false, ...(r ? r.value : {}) };
}

// base64 JPEG pages from the browser → buffers, checked
function pages(list) {
  const a = Array.isArray(list) ? list : [];
  if (a.length > MAX_PAGES) throw fail(400, `Up to ${MAX_PAGES} pages of proof.`);
  return a.map((s) => {
    const buf = Buffer.from(String(s || ''), 'base64');
    if (buf.length < 1000 || buf[0] !== 0xff || buf[1] !== 0xd8) throw fail(400, 'The proof did not come through as a picture. Please try again.');
    if (buf.length > MAX_BYTES) throw fail(400, 'A page of the proof is too large.');
    return buf;
  });
}

// keep the pages on a receipt (and on every part of a jodi payment), replacing what was there
async function save(t, receiptIds, bufs, { name, userId } = {}) {
  for (const id of receiptIds) {
    await t.q('delete from receipt_proofs where receipt_id = $1', [id]);
    for (let i = 0; i < bufs.length; i++) await t.q('insert into receipt_proofs (receipt_id, i, data, name, created_by) values ($1, $2, $3, $4, $5)', [id, i, bufs[i], name || null, userId || null]);
  }
}
async function page(receiptId, i) { return db.one('select data from receipt_proofs where receipt_id = $1 and i = $2', [receiptId, i]); }

// What the proof says, read by Claude. Returns { amount, date, reference, chequeNo, payerName, payerBank, mode, note }
// (any of them null when it cannot tell). Never invents: the form is only filled where something was read.
const PROMPT = `This is proof of a payment a home buyer made to a builder in India: a bank app or net-banking screenshot (NEFT, RTGS, IMPS or UPI), a photo of a cheque or demand draft, a cash receipt, or a TDS challan.
Read it and reply with one JSON object only, no other text:
{"mode": "neft" | "rtgs" | "imps" | "upi" | "cheque" | "dd" | "cash" | "tds" | "other" | null,
 "amount": number in rupees or null,
 "date": "YYYY-MM-DD" (the payment or cheque date) or null,
 "reference": the bank's transfer reference: the UTR for NEFT / RTGS (often 16 or 22 characters, e.g. starting with the bank code), the 12-digit RRN for IMPS, the 12-digit UPI reference / UTR for UPI; NOT an app's own order or transaction ID if a UTR / RRN is also shown; null if none,
 "chequeNo": the 6-digit cheque or DD number or null,
 "payerName": the name of the person or account that paid, or null,
 "payerBank": the payer's bank or null,
 "payee": who it was paid to, or null,
 "note": anything that makes this doubtful (unclear, cut off, failed or pending payment), or null}`;
async function read(buf) {
  let o;
  if (process.env.PROOF_READ_FAKE) o = JSON.parse(process.env.PROOF_READ_FAKE); // tests
  else o = await ask(buf);
  return clean(o);
}
async function ask(buf) {
  if (!process.env.ANTHROPIC_API_KEY) throw fail(409, 'Reading the proof is offline (the Claude key is not set in Vercel). Fill the form by hand.');
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: AbortSignal.timeout(45000),
    headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL(), max_tokens: 600, messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: buf.toString('base64') } }, { type: 'text', text: PROMPT }] }] }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw fail(502, 'Could not read the proof: ' + ((j.error && j.error.message) || r.status));
  const s = (j.content || []).filter((x) => x.type === 'text').map((x) => x.text).join(''), a = s.indexOf('{'), b = s.lastIndexOf('}');
  try { return JSON.parse(s.slice(a, b + 1)); } catch { throw fail(502, 'Could not read the proof. Fill the form by hand.'); }
}
function clean(o) {
  const str = (v, n) => (v == null || v === '' ? null : String(v).trim().slice(0, n));
  const amt = Number(String(o.amount == null ? '' : o.amount).replace(/[,₹\s]/g, ''));
  return { mode: str(o.mode, 10), amount: Number.isFinite(amt) && amt > 0 ? Math.round(amt * 100) / 100 : null, date: /^\d{4}-\d{2}-\d{2}$/.test(o.date || '') ? o.date : null,
    reference: str(o.reference, 40), chequeNo: str(o.chequeNo, 12), payerName: str(o.payerName, 120), payerBank: str(o.payerBank, 80), payee: str(o.payee, 120), note: str(o.note, 200) };
}

module.exports = { settings, pages, save, page, read, MAX_PAGES };
