// The "Sync with ERP" add-on in TallyPrime (lib/tally-tdl.js, api/tally.js): Tally's vouchers to the ERP, the ERP's
// entries to Tally, and the acknowledgement. Synthetic data only.
// DATABASE_URL=postgres://... node scripts/test-tally-tdl.js   (a fresh database)
require('./login-code-helper');
const assert = require('assert/strict');
process.env.PORT = process.env.PORT || '3993';
const server = require('./dev-server');
const db = require('../lib/db');
const BASE = `http://localhost:${process.env.PORT}`;
function client() {
  let cookie = '';
  return async (p, body) => {
    const r = await fetch(BASE + p, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json', Origin: BASE } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    let j = {}; try { j = await r.json(); } catch {} return { status: r.status, ...j };
  };
}
// as TallyPrime calls it: no cookie, no Origin, XML both ways
const tally = async (q, xml) => { const r = await fetch(`${BASE}/api/tally?${q}`, { method: xml ? 'POST' : 'GET', headers: xml ? { 'Content-Type': 'text/xml' } : {}, body: xml }); return { status: r.status, text: await r.text() }; };
let n = 0; const step = async (name, fn) => { await fn(); n++; console.log('  ✓', name); };
const HD = 'HDFC Bank A/c No. 99907178678650';
(async () => {
  try {
    const admin = client();
    await admin('/api/session', { action: 'setup', name: 'Admin', username: 'admin', password: 'admin-password-1' });
    const k = await admin('/api/accounts', { action: 'tally-link', newKey: true, start: '2026-12-05', company: 'Prime Realtors' });
    assert.ok(k.key, JSON.stringify(k)); const key = k.key;

    await step('without the key nothing is given or taken', async () => {
      assert.equal((await tally('what=feed')).status, 401);
      assert.equal((await tally('what=feed&key=wrong')).status, 401);
      assert.equal((await tally('what=ack&key=wrong', '<ENVELOPE/>')).status, 401);
    });

    await step("Tally's vouchers before the start date line the ERP up; later ones are ignored", async () => {
      const xml = `<ENVELOPE>
        <VOUCHER><DATE>3-Dec-2026</DATE><VTYPE>Receipt</VTYPE><PARENT>Receipt</PARENT><VNO>71</VNO><NARR>Interest &amp; FD</NARR>
          <LINE><LEDGER>Syed Rafi Ishaq - Current A/c</LEDGER><AMT>100000.00</AMT><DR>No</DR></LINE><LINE><LEDGER>${HD}</LEDGER><AMT>100000.00</AMT><DR>Yes</DR></LINE></VOUCHER>
        <VOUCHER><DATE>4-Dec-2026</DATE><VTYPE>Payment</VTYPE><PARENT>Payment</PARENT><VNO>1801</VNO><NARR></NARR>
          <LINE><LEDGER>SKYWAY RMC PLANTS PVT LTD</LEDGER><AMT>40000.00</AMT><DR>Yes</DR></LINE><LINE><LEDGER>${HD}</LEDGER><AMT>40000.00</AMT><DR>No</DR></LINE></VOUCHER>
        <VOUCHER><DATE>6-Dec-2026</DATE><VTYPE>Payment</VTYPE><PARENT>Payment</PARENT><VNO>1802</VNO><NARR>made in Tally after the start</NARR>
          <LINE><LEDGER>SKYWAY RMC PLANTS PVT LTD</LEDGER><AMT>777.00</AMT><DR>Yes</DR></LINE><LINE><LEDGER>${HD}</LEDGER><AMT>777.00</AMT><DR>No</DR></LINE></VOUCHER>
        <VOUCHER><DATE>4-Dec-2026</DATE><VTYPE>Sales</VTYPE><PARENT>Sales</PARENT><VNO>9</VNO><LINE><LEDGER>X</LEDGER><AMT>1</AMT><DR>Yes</DR></LINE></VOUCHER>
      </ENVELOPE>`;
      const r = await tally(`what=daybook&key=${key}&from=1-Dec-2026&to=8-Dec-2026`, xml);
      assert.equal(r.status, 200, r.text); assert.match(r.text, /<STATUS>ok<\/STATUS>/); assert.match(r.text, /<VOUCHERS>2<\/VOUCHERS>/);
      const p = await db.one("select amount, payee, bank, source from acc_payments where book = 'signature' and amount = 40000");
      assert.equal(p.payee, 'SKYWAY RMC PLANTS PVT LTD'); assert.equal(p.bank, 'Prime HDFC (8650)');
      const rc = await db.one("select amount from acc_receipts where book = 'signature' and amount = 100000"); assert.ok(rc);
      assert.ok(!(await db.one("select 1 as x from acc_payments where amount = 777")), 'from the start date the ERP is the master: Tally vouchers are not brought in');
    });

    await step("the ERP's own entries go to Tally with the buyer's Tally ledger, then are confirmed", async () => {
      // a buyer's earlier receipt from Tally names the flat's party ledger; a new bank-statement receipt for that flat
      await db.q(`insert into acc_receipts (book, ref_id, txn_date, bank, amount, unit_no, payer_name, head, source, imported) values
        ('signature', 'R2627-900', '2026-11-02', 'Prime HDFC (8650)', 5000, 'B-1301', 'B-1301-Anis Mohammed Shaikh', 'Receipts From Customers', 'Tally', true),
        ('signature', 'BS90001', '2026-12-05', 'Prime HDFC (8650)', 250000, 'B-1301', 'NEFT ANIS M SHAIKH', 'Receipts From Customers', 'Bank statement auto', false)`);
      const f = await tally(`what=feed&key=${key}`);
      assert.equal(f.status, 200); assert.match(f.text, /<ID>BS90001<\/ID>/); assert.match(f.text, /<VDATE>5-Dec-2026<\/VDATE>/);
      assert.match(f.text, /<LEDGER>B-1301-Anis Mohammed Shaikh<\/LEDGER>/); assert.match(f.text, /<AMT>250000.00<\/AMT>/);
      assert.ok(!/R2627-900/.test(f.text), 'what came from Tally is not sent back');
      const a = await tally(`what=ack&key=${key}`, '<ENVELOPE><DONE>BS90001:ok;NOPE1:error:ledger missing;</DONE></ENVELOPE>');
      assert.equal(a.status, 200, a.text); assert.match(a.text, /<IMPORTED>1<\/IMPORTED>/);
      assert.ok((await db.one("select tally_at from acc_receipts where ref_id = 'BS90001'")).tally_at);
      assert.ok(!/BS90001/.test((await tally(`what=feed&key=${key}`)).text), 'sent once');
    });
    console.log(`\n${n} Tally add-on checks passed.`);
    process.exit(0);
  } catch (e) { console.error(e); process.exit(1); }
})();
