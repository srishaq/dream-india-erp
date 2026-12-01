// PDC register in the accounts team's format: types and purposes, one cheque for many invoices (cleared together, one
// reminder), invoices whose cheque is not given yet, and the Excel upload. Synthetic data only.
// DATABASE_URL=postgres://... node scripts/test-pdc.js   (an empty database)
require('./login-code-helper');
const assert = require('assert/strict');
process.env.PORT = process.env.PORT || '3994';
const server = require('./dev-server');
const BASE = `http://localhost:${process.env.PORT}`;
function client() {
  let cookie = '';
  return async (path, body) => {
    const r = await fetch(BASE + path, { method: body ? 'POST' : 'GET', headers: { 'X-Book': 'signature', ...(body ? { 'Content-Type': 'application/json', Origin: BASE } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    let j = {}; try { j = await r.json(); } catch {}
    return { status: r.status, ...j };
  };
}
let n = 0; const step = async (name, fn) => { await fn(); n++; console.log('  ✓', name); };
const day = (k) => new Date(Date.now() + 5.5 * 3600e3 + k * 864e5).toISOString().slice(0, 10);

(async () => {
  await new Promise((r) => setTimeout(r, 300));
  const api = client();
  await api('/api/session', { action: 'setup', name: 'Demo Admin', username: 'admin', password: 'admin-password-1' });
  await api('/api/session', { action: 'login', username: 'admin', password: 'admin-password-1' });
  const db = require('../lib/db');
  await db.q("insert into acc_banks (book, name) values ('signature', 'Test Bank 8650'), ('signature', 'Other Bank 1111') on conflict do nothing");

  await step('a PDC row needs its type and purpose; the purpose is a dropdown', async () => {
    const base = { issued_to: 'Test Steel Co', amount: 1000, due_date: day(10) };
    assert.match((await api('/api/accounts', { action: 'save', reg: 'pdc', data: base })).error, /Type is required/);
    assert.match((await api('/api/accounts', { action: 'save', reg: 'pdc', data: { ...base, pdc_type: 'Purchase', purpose: 'Snacks' } })).error, /not on the list/);
    const r = await api('/api/accounts', { action: 'save', reg: 'pdc', data: { ...base, pdc_type: 'Purchase', purpose: 'Steel / TMT bars', invoice_no: 'T-1', tds_section: '194Q 0.1% (goods: RMC, steel)' } });
    assert.equal(r.status, 200, r.error);
  });

  await step('GST, TDS and the cheque fill themselves from the bill amount; a cheque that does not add up is flagged', async () => {
    const r = await api('/api/accounts', { action: 'save', reg: 'pdc', data: { pdc_type: 'Purchase', purpose: 'RMC (ready-mix concrete)', issued_to: 'Test Mix LLP', invoice_no: 'M-60', invoice_amount: '50862.50',
      gst_rate: '18%', gst_type: 'CGST + SGST (Maharashtra)', tds_section: '194Q 0.1% (goods: RMC, steel)', due_date: day(40) } });
    assert.equal(r.status, 200, r.error);
    const x = await db.one("select * from acc_pdc where invoice_no = 'M-60'");
    assert.equal(Number(x.cgst), 4577.63); assert.equal(Number(x.sgst), 4577.63); assert.equal(Number(x.tds_amount), 50.86); assert.ok(Math.abs(Number(x.amount) - 59966.89) <= 0.02);
    const pump = await api('/api/accounts', { action: 'save', reg: 'pdc', data: { pdc_type: 'Purchase', purpose: 'Pumping charges', issued_to: 'Test Mix LLP', invoice_no: 'P-1', invoice_amount: '96700', gst_rate: '18%',
      tds_section: '194C 2% (contract: company / firm)', amount: '112000', due_date: day(40) } });
    assert.equal(pump.status, 200, pump.error);
    const l = await api('/api/accounts?reg=pdc&filter=&q=Test Mix');
    const m60 = l.rows.find((y) => y.invoice_no === 'M-60'), p1 = l.rows.find((y) => y.invoice_no === 'P-1');
    assert.equal(m60.amount_check, 'OK'); assert.ok(Math.abs(Number(m60.invoice_total) - 60017.76) <= 0.02);
    assert.match(p1.amount_check, /cheque should be ₹1,12,172\.00/i);
    const M = require('../public/pdc-math.js');
    assert.match(M.check({ invoice_amount: 1000, gst_rate: '18%', cgst: 90, sgst: 90, tds_section: '194C 1% (contract: individual / HUF)', tds_amount: 20, amount: 1160 }), /TDS should be ₹10\.00/);
    assert.equal(M.calc({ invoice_amount: 1000, gst_rate: '18%', gst_type: 'IGST (other state)', tds_section: 'No TDS' }).cheque, 1180);
  });

  await step('one cheque for three invoices: cleared together by its total, one reminder email', async () => {
    for (const [inv, amt] of [['A-1', 100000], ['A-2', 50000], ['A-3', 25000]])
      await api('/api/accounts', { action: 'save', reg: 'pdc', data: { pdc_type: 'Purchase', purpose: 'RMC (ready-mix concrete)', issued_to: 'Test RMC LLP', invoice_no: inv, amount: amt, bank: 'Test Bank 8650', cheque_no: '012345', due_date: day(2) } });
    const due = await require('../lib/book').run('signature', () => require('../lib/pdc-mail').due(day(0)));
    const mine = due.filter((x) => x.row.issued_to === 'Test RMC LLP');
    assert.equal(mine.length, 1); assert.equal(mine[0].ids.length, 3); assert.equal(Number(mine[0].row.amount), 175000);
    assert.match(require('../lib/pdc-mail').message('48h', mine[0].row).subject, /1,75,000/);
    let r = await api('/api/accounts?reg=pdc&filter=');
    const rows = r.rows.filter((x) => x.issued_to === 'Test RMC LLP'); assert.equal(rows.length, 3); assert.ok(rows.every((x) => Number(x.cheque_total) === 175000));
    assert.ok(!rows.some((x) => x.state === 'Duplicate?'));
    // the bank debit of the whole cheque clears all three invoices
    await db.q("insert into acc_payments (book, ref_id, txn_date, bank, amount, reference, description) values ('signature', 'PAY-T1', $1, 'Test Bank 8650', 175000, 'CHQ 012345', 'Test RMC LLP')", [day(2)]);
    r = await api('/api/accounts?reg=pdc&filter=pdcCleared');
    assert.equal(r.rows.filter((x) => x.issued_to === 'Test RMC LLP').length, 3);
  });

  await step('the accounts team\'s PDC Excel is read: purchase, SRA and not-yet-issued, banks by their last digits, nothing added twice', async () => {
    const W = require('../lib/xlsx-write');
    const buf = W.write([
      { name: 'PRIME PDC Details', rows: [['PURCHASE PDC'], [null, null, null, null, 1000], ['SR. No.', 'Particulars', 'Invoice Dt.', 'Invoice No.', 'AMOUNT INCLUDING TDS', 'CGST', 'SGST', 'TDS AMOUNT', 'TDS SECTION', 'PAID AMOUNT AFTER DEDUCTING TDS', 'Cheque Dt.', 'Cheque No.', 'DESCRIPTION'],
        [1, 'TEST CONCRETE PVT LTD', day(-5), 'TC/1', 1000, 90, 90, 1, '194Q(0.10%)', 1179, day(5), '055241', 'RMC - M-45'], [2, 'TEST CONCRETE PVT LTD', day(-5), 'TC/2', 500, 45, 45, 10, '194C(2%)', 580, day(5), 817906, 'Pumping Charges']] },
      { name: 'SRA  PDC', rows: [['SR.NO.', 'PARTICULARS', 'PDC DATE', 'CHEQUE NUMBER', 'AMOUNT', 'BANK NAME'], [1, 'SRA Charges', day(20), '000917', 70000, 'TEST 8650'], [2, 'SRA Charges', day(30), ' 065863', 4000, 'OTHER-1111'], [null]] },
      { name: 'Upcoming PDC', rows: [[], ['SR. No.', 'Particulars', 'Invoice Dt.', 'PDC', 'Invoice No.', 'Invoice Amt', 'Description'], [1, 'TEST STEEL ENTERPRISES LLP', day(-30), day(3), 'TS/9', 250000, 'TMT BARS'], [null, null, null, null, null, 250000], ['SR. No.', 'Particulars', 'Invoice Dt.', 'PDC', 'Invoice No.', 'Invoice Amt'], [1, 'TEST STEEL ENTERPRISES LLP', day(-20), null, 'TS/10', 1000]] },
    ]).toString('base64');
    const p = await api('/api/accounts', { action: 'pdc-import-preview', file: buf }); assert.equal(p.status, 200, p.error);
    assert.equal(p.summary.purchase, 2); assert.equal(p.summary.sra, 2); assert.equal(p.summary.notIssued, 1); assert.equal(p.problems.length, 1);
    const r = await api('/api/accounts', { action: 'pdc-import', file: buf }); assert.equal(r.added, 5);
    const rows = await db.q("select * from acc_pdc where imported order by id");
    const sra = rows.filter((x) => x.pdc_type === 'SRA'); assert.deepEqual(sra.map((x) => x.bank), ['Test Bank 8650', 'Other Bank 1111']);
    assert.equal(sra[1].cheque_no, '065863');
    const pump = rows.find((x) => x.invoice_no === 'TC/2'); assert.equal(pump.purpose, 'Pumping charges'); assert.equal(pump.tds_section, '194C 2% (contract: company / firm)'); assert.equal(pump.gst_rate, '18%'); assert.equal(pump.gst_type, 'CGST + SGST (Maharashtra)'); assert.equal(pump.cheque_no, '817906');
    assert.equal(rows.find((x) => x.invoice_no === 'TC/1').purpose, 'RMC (ready-mix concrete)');
    const up = rows.find((x) => x.invoice_no === 'TS/9'); assert.equal(up.cheque_status, 'Not issued yet'); assert.equal(up.purpose, 'Steel / TMT bars');
    const again = await api('/api/accounts', { action: 'pdc-import-preview', file: buf }); assert.equal(again.summary.rows, 0); assert.equal(again.already, 5);
    // not issued yet: no reminder, not in Pending, shown as such
    const due = await require('../lib/book').run('signature', () => require('../lib/pdc-mail').due(day(1)));
    assert.ok(!due.some((x) => x.row.issued_to === 'TEST STEEL ENTERPRISES LLP'));
    const ni = await api('/api/accounts?reg=pdc&filter=pdcNotIssued'); assert.equal(ni.rows.length, 1); assert.equal(ni.rows[0].state, 'Cheque not given yet');
    const pend = await api('/api/accounts?reg=pdc&filter=pdcPending'); assert.ok(!pend.rows.some((x) => x.cheque_status === 'Not issued yet'));
    const sraF = await api('/api/accounts?reg=pdc&filter=pdcSra'); assert.equal(sraF.rows.length, 2);
    const t = await api('/api/accounts', { action: 'pdc-template' }); assert.ok(t.data);
  });


  await step('a cheque split over several heads in Payments Out clears as one; cleared cheques leave the type tabs; a repeated invoice is flagged', async () => {
    await api('/api/accounts', { action: 'save', reg: 'pdc', data: { pdc_type: 'Purchase', purpose: 'RMC (ready-mix concrete)', issued_to: 'Test Split RMC', amount: 30000, bank: 'Other Bank 1111', due_date: day(4) } });
    let r = await api('/api/accounts?reg=pdc&filter=pdcPurchase&q=Test Split');
    assert.equal(r.rows.length, 1, 'still to clear: on the Purchase tab');
    await db.q("insert into acc_payments (book, ref_id, txn_date, bank, amount, description) values ('signature', 'P-T9/1', $1, 'Other Bank 1111', 20000, 'Test Split RMC'), ('signature', 'P-T9/2', $1, 'Other Bank 1111', 10000, 'Test Split RMC')", [day(4)]);
    r = await api('/api/accounts?reg=pdc&filter=pdcPurchase&q=Test Split');
    assert.equal(r.rows.length, 0, 'cleared by the two parts together, so off the Purchase tab');
    r = await api('/api/accounts?reg=pdc&filter=pdcCleared&q=Test Split');
    assert.equal(r.rows.length, 1); assert.match(r.rows[0].cleared, /P-T9/);
    for (let i = 0; i < 2; i++) await api('/api/accounts', { action: 'save', reg: 'pdc', data: { pdc_type: 'Purchase', purpose: 'RMC (ready-mix concrete)', issued_to: 'Test Twice LLP', invoice_no: 'TW-1', amount: 5000, bank: 'Test Bank 8650', cheque_no: '778899', due_date: day(9) } });
    r = await api('/api/accounts?reg=pdc&filter=&q=Test Twice');
    assert.equal(r.rows.filter((x) => x.state === 'Duplicate?').length, 1);
  });

  await step('a debit note is linked to the Payment Out (and invoice) it was adjusted in', async () => {
    await db.q("insert into acc_journals (book, ref_id, txn_date, vch_type, vch_no, ledger, debit, amount, narration) values ('signature', 'J-DN1', $1, 'Debit Note', '1', 'TEST SUPPLIER LTD', 1180, 1180, 'Agst Inv 55'), ('signature', 'J-DN1', $1, 'Debit Note', '1', 'Purchase', null, -1000, '')", [day(-3)]);
    const L = await api('/api/accounts?view=lists');
    const opt = (L.lists.debitNote || []).find((x) => x.startsWith('J-DN1 · TEST SUPPLIER LTD'));
    assert.ok(opt, 'the debit note is on the dropdown');
    const s = await api('/api/accounts', { action: 'save', reg: 'payments', data: { txn_date: day(-1), bank: 'Test Bank 8650', amount: 10620, payee: 'TEST SUPPLIER LTD', bill_no: 'INV-55', debit_note: opt } });
    assert.equal(s.status, 200, s.error);
    const nt = await api('/api/accounts?reg=notes&filter=&q=TEST SUPPLIER');
    assert.match(nt.rows.find((x) => x.ledger === 'TEST SUPPLIER LTD').adjusted_in, /invoice INV-55/);
  });

  await step('any vendor\'s debit note can be linked, with the invoice picked on its own', async () => {
    await db.q("insert into acc_journals (book, ref_id, txn_date, vch_type, vch_no, ledger, debit, amount, narration) values ('signature', 'J-DN2', $1, 'Debit Note', '2', 'OTHER VENDOR LLP', 500, 500, '')", [day(-2)]);
    const L = await api('/api/accounts?view=lists');
    const opt = (L.lists.debitNote || []).find((x) => x.startsWith('J-DN2 · OTHER VENDOR LLP'));
    assert.ok(opt); assert.ok((L.lists.invoiceNo || []).includes('INV-55'), 'invoice numbers are offered');
    const s = await api('/api/accounts', { action: 'save', reg: 'payments', data: { txn_date: day(-1), bank: 'Test Bank 8650', amount: 2000, payee: 'OTHER VENDOR LLP', debit_note: opt, debit_note_invoice: 'OV-9' } });
    assert.equal(s.status, 200, s.error);
    const nt = await api('/api/accounts?reg=notes&filter=&q=OTHER VENDOR');
    assert.match(nt.rows.find((x) => x.ledger === 'OTHER VENDOR LLP').adjusted_in, /invoice OV-9/);
  });
  console.log(`PDC: ${n} checks passed.`);
  server.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
