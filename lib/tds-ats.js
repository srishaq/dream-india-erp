// The income-tax portal's Annual Tax Statement (Form 26AS) as a PDF, read straight into the TDS Tracker (Rafi Sir,
// 25 Dec 2026: TRACES gives it only as a PDF). Part IV lists each buyer's TDS under 194-IA: acknowledgement no., the
// buyer (deductor) and PAN, transaction date and amount, TDS; the line under it the certificate no. and date of deposit.
// Turned into the same rows an Excel import gives, so lib/tds-import.js finds the flat from the buyer's PAN or name.
const P = require('./pdf-text');

function sheets(buf) {
  const pages = P.read(buf);
  const L = [];
  for (const pg of pages) for (const l of P.lines(pg)) {
    const t = l.items.map((i) => i.text).join(' ').replace(/\s+/g, ' ').replace(/(\d\d)- (\w{3}-\d{4})/g, '$1-$2').trim();
    if (t && !/^Assessee PAN:/.test(t)) L.push(t);
  }
  if (!L.some((t) => /Annual Tax Statement/i.test(t))) throw Object.assign(new Error('This PDF is not the Annual Tax Statement (Form 26AS) from the income-tax portal.'), { status: 400 });
  const head = ['Acknowledgement Number', 'Name of Deductor', 'PAN of Deductor', 'Transaction Date', 'Total Transaction Amount', 'Total TDS Deposited', 'TDS Certificate Number', 'Date of Deposit', 'Remark'];
  const rows = [head]; let cur = null;
  for (let i = 0; i < L.length; i++) {
    const t = L[i];
    const a = /^\d+ (AM\w+) (.+?) ([A-Z]{5}\d{4}[A-Z]) (\d\d-\w{3}-\d{4}) ([\d.]+) ([\d.]+)$/.exec(t);
    if (a) {
      cur = [a[1], a[2], a[3], a[4], +a[5], +a[6], '', '', ''];
      const nx = L[i + 1] || ''; if (/^[A-Z][A-Z .']*$/.test(nx) && !/^(Sr|PART)/.test(nx)) cur[1] += ' ' + nx; // the name runs onto the next line
      rows.push(cur); continue;
    }
    const c = /^\d+ ([A-Z0-9]{5,9}) (194IA|194IB|194M|194S) (\d\d-\w{3}-\d{4}) ([A-Z]) (\d\d-\w{3}-\d{4}|-)? ?\w* ?([\d.]+)$/.exec(t);
    if (c && cur && !cur[6]) { cur[6] = c[1]; cur[7] = c[3]; cur[8] = `${c[2]}, booking status ${c[4]} (Form 26AS)`; }
  }
  return [{ name: 'Form 26AS', rows }];
}

module.exports = { sheets };
