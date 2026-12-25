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
      assert.equal(r.status, 200, r.text); assert.match(r.text, /<STATUS>1<\/STATUS>/); assert.match(r.text, /<VOUCHERS>2<\/VOUCHERS>/);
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
    await step('a bounced cheque goes as Tally books it: the receipt, and its return as a payment to the buyer (12 Dec 2026)', async () => {
      await db.q(`insert into acc_receipts (book, ref_id, txn_date, bank, amount, unit_no, payer_name, head, source, imported, cheque_status, bounced_by) values
        ('signature', 'BS90002', '2026-12-06', 'Prime HDFC (8650)', 40000, 'B-1301', 'CHQ ANIS', 'Receipts From Customers', 'Bank statement auto', false, 'Bounced', 'BP90002'),
        ('signature', 'BS90003', '2026-12-06', 'Prime HDFC (8650)', 7000, 'B-1301', 'CHQ ANIS', 'Receipts From Customers', 'Bank statement auto', false, 'Not found on statement', null)`);
      await db.q(`insert into acc_payments (book, ref_id, txn_date, bank, amount, unit_no, payee, head, source, imported, bounce_of) values
        ('signature', 'BP90002', '2026-12-08', 'Prime HDFC (8650)', 40000, 'B-1301', 'CHQ RETN ANIS', 'Cheque returned (bounce)', 'Bank statement auto', false, 'BS90002')`);
      const f = (await tally(`what=feed&key=${key}`)).text;
      const v = (id) => (f.match(new RegExp(`<VOUCHER><ID>${id}</ID>[\\s\\S]*?</VOUCHER>`)) || [''])[0];
      assert.match(v('BS90002'), /<VTYPE>Receipt<\/VTYPE>/); assert.match(v('BS90002'), /<CANCEL>No<\/CANCEL>/); assert.match(v('BS90002'), /<LEDGER>B-1301-Anis Mohammed Shaikh<\/LEDGER>/);
      assert.match(v('BP90002'), /<VTYPE>Payment<\/VTYPE>/); assert.match(v('BP90002'), /<LEDGER>B-1301-Anis Mohammed Shaikh<\/LEDGER>/); assert.match(v('BP90002'), /CHEQUE RETURN of BS90002/);
      assert.ok(!/BS90003/.test(f), 'a cheque never seen on the statement and not in Tally is not sent');
    });
    await step('money between own accounts goes as one Contra; the RERA split sweep too; a lone transfer waits (16 Dec 2026)', async () => {
      await db.q(`insert into acc_payments (book, ref_id, txn_date, bank, amount, payee, head, description, source, imported) values
        ('signature', 'PO90070', '2026-12-09', 'Yes RERA 30% (0501)', 500000, null, null, 'TRF TO PRIME REALTORS 99907178678650', 'Bank statement auto', false),
        ('signature', 'PO90071', '2026-12-09', 'Yes RERA Collection 100% (0700)', 300000, 'Yes RERA 30% (0501)', 'Internal transfer', 'SWEEP TO XX0501', 'Bank statement auto', false),
        ('signature', 'PO90072', '2026-12-09', 'Yes RERA Collection 100% (0700)', 123456, null, 'Internal transfer', 'FT TO 0*92872500000999', 'Bank statement auto', false)`);
      await db.q(`insert into acc_receipts (book, ref_id, txn_date, bank, amount, head, description, source, imported) values
        ('signature', 'BS90077', '2026-12-10', 'Prime HDFC (8650)', 500000, null, 'NEFT FROM PRIME REALTORS 092872400000501', 'Bank statement auto', false)`);
      const f = (await tally(`what=feed&key=${key}`)).text;
      const v = (id) => (f.match(new RegExp(`<VOUCHER><ID>${id}</ID>[\\s\\S]*?</VOUCHER>`)) || [''])[0];
      assert.match(v('PO90070'), /<VTYPE>Contra<\/VTYPE>/); assert.match(v('PO90070'), /<BANK>Yes RERA 30% \(0501\)<\/BANK>/); assert.match(v('PO90070'), /<LEDGER>Prime HDFC \(8650\)<\/LEDGER>/);
      assert.ok(!/BS90077/.test(f), 'the receiving side is not sent on its own');
      assert.match(v('PO90071'), /<VTYPE>Contra<\/VTYPE>/); assert.match(v('PO90071'), /<LEDGER>Yes RERA 30% \(0501\)<\/LEDGER>/);
      assert.ok(!/PO90072/.test(f), 'a transfer whose other side is not in the ERP waits');
      const a = await tally(`what=ack&key=${key}`, '<ENVELOPE><DONE>PO90070:ok;PO90071:ok;</DONE></ENVELOPE>');
      assert.equal(a.status, 200, a.text);
      const r = await db.one("select tally_at, contra_ref from acc_receipts where ref_id = 'BS90077'");
      assert.ok(r.tally_at); assert.equal(r.contra_ref, 'PO90070');
      assert.ok(!/BS90077|PO90070/.test((await tally(`what=feed&key=${key}`)).text), 'sent once');
    });
    await step('entries for Tally as an import file by date: fetched-but-unconfirmed ones included, also before the start date; confirmed after import (21 Dec 2026)', async () => {
      await db.q(`insert into acc_payments (book, ref_id, txn_date, bank, amount, payee, head, description, source, imported, tally_pulled_at) values
        ('signature', 'PO90090', '2026-12-02', 'Yes RERA 30% (0501)', 3333, 'Vendor Z', 'Marketing', 'before start', 'Bank statement auto', false, null),
        ('signature', 'PO90091', '2026-12-06', 'Yes RERA 30% (0501)', 4444, 'Vendor Z', 'Marketing', 'fetched never confirmed', 'Bank statement auto', false, now())`);
      const keep = await db.one("select value from settings where key = 'tally-ledgers'"); await db.q("delete from settings where key = 'tally-ledgers'");
      const e = await admin('/api/accounts', { action: 'tally-entries', from: '2026-12-01', to: '2026-12-06' });
      assert.equal(e.status, 200, e.error);
      assert.ok(e.rows.some((x) => x.id === 'PO90090') && e.rows.some((x) => x.id === 'PO90091'), JSON.stringify(e.rows.map((x) => x.id)));
      const f = await admin('/api/accounts', { action: 'tally-entries-file', from: '2026-12-01', to: '2026-12-06' });
      assert.equal(f.status, 200, f.error); assert.match(f.xml, /REMOTEID="DIERP-PO90091"/); assert.match(f.xml, /<TALLYREQUEST>Import Data<\/TALLYREQUEST>/);
      // a ledger Tally does not have goes to ERP Suspense instead of stopping the import; an unknown bank is held back
      await db.q("insert into settings (key, value) values ('tally-ledgers', $1) on conflict (key) do update set value = excluded.value", [{ names: ['Yes RERA 30% (0501)'] }]);
      const s1 = await admin('/api/accounts', { action: 'tally-entries', from: '2026-12-01', to: '2026-12-06' });
      const z = s1.rows.find((x) => x.id === 'PO90091'); assert.equal(z.ledger, 'ERP Suspense'); assert.ok(z.erpLedger); assert.ok(s1.suspense >= 1);
      const f2 = await admin('/api/accounts', { action: 'tally-entries-file', from: '2026-12-01', to: '2026-12-06' });
      assert.match(f2.xml, /<LEDGER NAME="ERP Suspense">/); assert.ok(!/LEDGERNAME>Marketing</.test(f2.xml));
      if (keep) await db.q("update settings set value = $1 where key = 'tally-ledgers'", [keep.value]); else await db.q("delete from settings where key = 'tally-ledgers'");
      const d = await admin('/api/accounts', { action: 'tally-entries-done' }); assert.equal(d.status, 200, d.error);
      // the page tells how many went in (25 Dec 2026: it said "true entries are now marked")
      assert.ok(Number.isInteger(d.imported) && d.imported >= 1, 'tally-entries-done gives the count imported');
      assert.match(require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'app.js'), 'utf8'), /\$\{r\.imported\} entr\$\{r\.imported === 1/);
      assert.ok((await db.one("select tally_at from acc_payments where ref_id = 'PO90091'")).tally_at);
      assert.ok(!(await admin('/api/accounts', { action: 'tally-entries', from: '2026-12-01', to: '2026-12-06' })).rows.some((x) => /PO9009[01]/.test(x.id)));
      assert.equal((await admin('/api/accounts', { action: 'tally-entries-done' })).status, 400);
    });
    await step("a new buyer's money is not put on the earlier buyer's ledger (14 Dec 2026)", async () => {
      const P = await db.one("select id from projects where code = 'SIGNATURE'");
      const bld = (await db.one("insert into buildings (project_id, code, name, kind) values ($1, 'BX', 'Wing BX', 'sale') returning id", [P.id])).id;
      const plan = (await db.one("insert into payment_plans (project_id, name) values ($1, 'Plan X') returning id", [P.id])).id;
      const u = (await db.one("insert into units (project_id, building_id, unit_no, floor, status) values ($1, $2, 'B-1302', 13, 'booked') returning id", [P.id, bld])).id;
      const bk = (await db.one("insert into bookings (unit_id, plan_id, booking_date, agreement_value, gst_rate, status, created_by) values ($1, $2, '2026-12-01', 1000000, 5, 'active', 1) returning id", [u, plan])).id;
      const y = (await db.one("insert into buyers (name) values ('Sameer Ahmed Shaikh') returning id")).id;
      await db.q('insert into booking_applicants (booking_id, buyer_id, seq) values ($1, $2, 1)', [bk, y]);
      await db.q(`insert into acc_receipts (book, ref_id, txn_date, bank, amount, unit_no, payer_name, head, source, imported) values
        ('signature', 'R2627-901', '2025-02-02', 'Prime HDFC (8650)', 5000, 'B-1302', 'B-1302 -Sayma Parvin', 'Receipts From Customers', 'Tally', true),
        ('signature', 'BS90010', '2026-12-10', 'Prime HDFC (8650)', 90000, 'B-1302', 'B-1302 Sameer Ahmed Shaikh', 'Receipts From Customers', 'Bank statement auto', false)`);
      const f = (await tally(`what=feed&key=${key}`)).text;
      const v = (f.match(/<VOUCHER><ID>BS90010<\/ID>[\s\S]*?<\/VOUCHER>/) || [''])[0];
      assert.ok(v, f.slice(0, 300)); assert.ok(!/Sayma/.test(v), v);
    });
    await step("the ERP sends Tally's own ledger name, letter for letter, learnt from Tally's vouchers; ERP Suspense vouchers are listed (12 Dec 2026)", async () => {
      const dbk = `<ENVELOPE><VOUCHER><DATE>1-Dec-2026</DATE><VTYPE>Receipt</VTYPE><PARENT>Receipt</PARENT><VNO>77</VNO><NARR>x</NARR><LINE><LEDGER>B-1301 - Anis Mohammed  Shaikh </LEDGER><AMT>100.00</AMT><DR>No</DR></LINE><LINE><LEDGER>HDFC</LEDGER><AMT>100.00</AMT><DR>Yes</DR></LINE></VOUCHER>`
        + `<VOUCHER><DATE>10-Dec-2026</DATE><VTYPE>Receipt</VTYPE><PARENT>Receipt</PARENT><VNO>BS90001</VNO><NARR>x</NARR><LINE><LEDGER>ERP Suspense</LEDGER><AMT>250000.00</AMT><DR>No</DR></LINE><LINE><LEDGER>HDFC</LEDGER><AMT>250000.00</AMT><DR>Yes</DR></LINE></VOUCHER></ENVELOPE>`;
      const p = await tally(`what=daybook&from=1-Apr-2026&to=12-Dec-2026&key=${key}`, dbk);
      assert.equal(p.status, 200, p.text);
      await db.q(`insert into acc_receipts (book, ref_id, txn_date, bank, amount, unit_no, payer_name, head, source, imported) values
        ('signature', 'BS90009', '2026-12-11', 'Prime HDFC (8650)', 1000, 'B-1301', 'NEFT ANIS', 'Receipts From Customers', 'Bank statement auto', false)`);
      const f = (await tally(`what=feed&key=${key}`)).text;
      assert.match(f, /<ID>BS90009<\/ID>[\s\S]*?<LEDGER>B-1301 - Anis Mohammed  Shaikh <\/LEDGER>/);
      const tn = (await db.one("select value from settings where key = 'tally-ledgers'")).value;
      assert.deepEqual(tn.suspense.map((x) => x.vno), ['BS90001']);
    });
    await step("Tally's ledger list uploaded replaces the names known: a ledger Tally no longer has is not sent (22 Dec 2026)", async () => {
      const keep = await db.one("select value from settings where key = 'tally-ledgers'");
      await db.q("insert into settings (key, value) values ('tally-ledgers', $1) on conflict (key) do update set value = excluded.value", [{ names: ['Old Flat Ledger Renamed', 'Bank One', 'Bank Two'], suspense: [] }]);
      const r = await admin('/api/accounts', { action: 'tally-ledger-list', names: ['Bank One', 'Bank Two', 'Ledger Three', 'Ledger Four', 'Ledger Five'] });
      assert.equal(r.status, 200, r.error); assert.equal(r.dropped, 1); assert.equal(r.total, 5);
      const now = (await db.one("select value from settings where key = 'tally-ledgers'")).value.names;
      assert.ok(!now.includes('Old Flat Ledger Renamed') && now.includes('Ledger Five'));
      // names seen at a Sync are still added, not replacing
      assert.equal((await require('../lib/tally-tdl').addNames(['Seen At Sync'])).total, 6);
      if (keep) await db.q("update settings set value = $1 where key = 'tally-ledgers'", [keep.value]); else await db.q("delete from settings where key = 'tally-ledgers'");
    });
    await step('bills entered in the ERP go as Purchase vouchers once Tally has every ledger; PDC invoices become bills, held', async () => {
      // Tally's ledgers, as its own bills and journals show them (synthetic names)
      await db.q(`insert into acc_vendor_bills (book, tally_key, party, bill_date, vch_type, vch_no, inv_no, expense, taxable, gst, total, tds, net) values
        ('signature', 'T-1', 'Alpha Concrete Pvt Ltd', '2026-10-01', 'Purchase', '11', 'AC-1', 'RMC - M-45', 1000, 180, 1180, 1, 1179)`);
      await db.q(`insert into acc_journals (book, ref_id, txn_date, ledger, debit, credit) values ('signature', 'J1', '2026-10-01', 'CGST - Purchase', 1, 0), ('signature', 'J1', '2026-10-01', 'SGST - Purchase', 1, 0),
        ('signature', 'J1', '2026-10-01', 'TDS 194Q @0.10%', 0, 1), ('signature', 'J1', '2026-10-01', 'TDS on Contractor 194C', 0, 1), ('signature', 'J1', '2026-10-01', 'Round Off', 0, 1)`);
      await db.q(`insert into acc_vendor_bills (book, tally_key, party, bill_date, inv_no, inv_date, expense, taxable, cgst, sgst, igst, gst, total, tds_section, tds, net, manual) values
        ('signature', 'E-1', 'ALPHA CONCRETE PVT. LTD.', '2026-12-03', 'AC-9', '2026-12-03', 'rmc m-45', 10000, 900, 900, 0, 1800, 11800, '194Q', 10, 11790, true),
        ('signature', 'E-2', 'Beta Traders', '2026-12-04', 'B-1', '2026-12-04', 'RMC - M-45', 100, 9, 9, 0, 18, 118, null, 0, 118, true),
        ('signature', 'E-3', 'Alpha Concrete Pvt Ltd', '2026-12-04', 'AC-1', '2026-12-04', 'RMC - M-45', 1000, 90, 90, 0, 180, 1180, '194Q', 1, 1179, true)`);
      await db.q(`insert into acc_pdc (book, issued_to, amount, due_date, cheque_no, pdc_type, purpose, description, invoice_date, invoice_no, invoice_amount, cgst, sgst, tds_section, tds_amount) values
        ('signature', 'Alpha Concrete Pvt Ltd', 47042.10, '2026-12-10', '420082', 'Purchase', 'RMC', 'RMC - M-45', '2026-11-01', 'AC-50', 39900, 3591, 3591, '194Q 0.1% (goods: RMC, steel)', 39.90),
        ('signature', 'Alpha Concrete Pvt Ltd', 1179, '2026-12-10', '420082', 'Purchase', 'RMC', 'RMC - M-45', '2026-10-01', 'AC-1', 1000, 90, 90, '194Q', 1)`);
      assert.ok(!/<ID>PB/.test((await tally(`what=feed&key=${key}`)).text), 'the old add-on gets no bills');
      const f = await tally(`what=feed&v=2&key=${key}`);
      const v = f.text.match(/<VOUCHER><ID>PB\d+<\/ID>[\s\S]*?<\/VOUCHER>/g) || [];
      assert.equal(v.length, 1, f.text);
      assert.match(v[0], /<L1>RMC - M-45<\/L1><A1>10000.00<\/A1><L2>CGST - Purchase<\/L2><A2>900.00<\/A2><L3>SGST - Purchase<\/L3><A3>900.00<\/A3><L4>TDS 194Q @0.10%<\/L4><A4>-10.00<\/A4><L5>Alpha Concrete Pvt Ltd<\/L5><A5>-11790.00<\/A5>/);
      assert.match(v[0], /<VDATE>3-Dec-2026<\/VDATE>/); assert.match(v[0], /<REF>AC-9<\/REF>/);
      const b = await db.q("select party, tally_note, tally_send, pdc_id, tally_pulled_at from acc_vendor_bills where manual order by id");
      assert.match(b.find((x) => x.party === 'Beta Traders').tally_note, /^Waiting: vendor "Beta Traders" is not a ledger/);
      assert.match(b.find((x) => x.party === 'Alpha Concrete Pvt Ltd' && !x.pdc_id).tally_note, /^Already in Tally/);
      const pdc = b.filter((x) => x.pdc_id); assert.equal(pdc.length, 1, 'the PDC invoice Tally already has is not added again');
      assert.equal(pdc[0].tally_send, false); assert.match(pdc[0].tally_note, /held until released/);
      const a = await tally(`what=ack&key=${key}`, `<ENVELOPE><DONE>${v[0].match(/<ID>(PB\d+)/)[1]}:ok;</DONE></ENVELOPE>`);
      assert.match(a.text, /<IMPORTED>1<\/IMPORTED>/);
      assert.ok(!/<ID>PB/.test((await tally(`what=feed&v=2&key=${key}`)).text), 'a bill is sent once');
    });
    await step("bills as one file for Tally's own Import: ready ones in it, given once, the last file again (14 Dec 2026)", async () => {
      await db.q(`insert into acc_vendor_bills (book, tally_key, party, bill_date, inv_no, inv_date, expense, taxable, cgst, sgst, igst, gst, total, tds_section, tds, net, manual) values
        ('signature', 'E-4', 'Alpha Concrete Pvt Ltd', '2026-12-12', 'AC-77', '2026-12-12', 'RMC - M-45', 20000, 1800, 1800, 0, 3600, 23600, '194Q', 20, 23580, true)`);
      const s1 = await admin('/api/accounts', { action: 'tally-bills' });
      // a vendor Tally does not have yet is made in the file (25 Dec 2026), no longer waits
      assert.deepEqual(s1.ready.map((x) => x.billNo), ['B-1', 'AC-77'], JSON.stringify(s1)); assert.deepEqual(s1.newVendors, ['Beta Traders']);
      const f = await admin('/api/accounts', { action: 'tally-bills-file' });
      assert.equal(f.n, 2); assert.match(f.xml, /<LEDGER NAME="Beta Traders" ACTION="Create">.*<PARENT>Sundry Creditors<\/PARENT>/); assert.match(f.xml, /REMOTEID="DIERP-PB6"/); assert.match(f.xml, /<TALLYREQUEST>Import Data<\/TALLYREQUEST>/); assert.match(f.xml, /<VOUCHER REMOTEID="DIERP-PB\d+" VCHTYPE="Purchase" ACTION="Create"/);
      assert.match(f.xml, /<DATE>20261212<\/DATE>/); assert.match(f.xml, /<REFERENCE>AC-77<\/REFERENCE>/);
      assert.match(f.xml, /<LEDGERNAME>RMC - M-45<\/LEDGERNAME><ISDEEMEDPOSITIVE>Yes<\/ISDEEMEDPOSITIVE><ISPARTYLEDGER>No<\/ISPARTYLEDGER><AMOUNT>-20000.00<\/AMOUNT>/);
      assert.match(f.xml, /<LEDGERNAME>Alpha Concrete Pvt Ltd<\/LEDGERNAME><ISDEEMEDPOSITIVE>No<\/ISDEEMEDPOSITIVE><ISPARTYLEDGER>Yes<\/ISPARTYLEDGER><AMOUNT>23580.00<\/AMOUNT><BILLALLOCATIONS.LIST><NAME>AC-77<\/NAME><BILLTYPE>New Ref<\/BILLTYPE>/);
      const amts = [...f.xml.matchAll(/<AMOUNT>(-?[\d.]+)<\/AMOUNT><(?!\/BILL)/g)].map((m) => +m[1]); // ledger lines only
      assert.equal(Math.round(amts.reduce((a, x) => a + x, 0) * 100), 0, 'the voucher balances');
      assert.equal((await admin('/api/accounts', { action: 'tally-bills' })).ready.length, 0, 'given once');
      const g = await admin('/api/accounts', { action: 'tally-bills-file', again: true }); assert.equal(g.n, 2); assert.match(g.xml, /AC-77/);
      // an expense typed as the item goes to ERP Suspense, to be moved by journal (25 Dec 2026)
      await db.q(`insert into acc_vendor_bills (book, tally_key, party, bill_date, inv_no, inv_date, expense, taxable, cgst, sgst, igst, gst, total, tds_section, tds, net, manual) values
        ('signature', 'E-5', 'Alpha Concrete Pvt Ltd', '2026-12-15', 'AC-88', '2026-12-15', 'M-45 FOR RAFT PUMP', 10000, 900, 900, 0, 1800, 11800, '194Q', 10, 11790, true)`);
      const s2 = await admin('/api/accounts', { action: 'tally-bills' }); assert.equal(s2.ready.length, 1);
      const h = await admin('/api/accounts', { action: 'tally-bills-file' }); assert.ok(!/<LEDGERNAME>M-45 FOR RAFT PUMP</.test(h.xml), 'the vendor\'s usual Tally ledger, or ERP Suspense');
      if (s2.suspense) assert.match(h.xml, /<LEDGER NAME="ERP Suspense"/); else assert.match(h.xml, /<LEDGERNAME>RMC - M-45<\/LEDGERNAME>/);
    });
    console.log(`\n${n} Tally add-on checks passed.`);
    process.exit(0);
  } catch (e) { console.error(e); process.exit(1); }
})();
