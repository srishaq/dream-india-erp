// Bank statements: read the statement files the accounts team keeps (HDFC and Yes Bank layouts), match every line to
// Receipts / Payments Out, add what is missing, write the Daily Bank Balance entries and list the differences.
// This is the sheet's "Bank Auto Check" (runs at 2 pm and 7 pm; uploads by 1:45 pm and by 6:30 pm), done by the ERP.
// a tax challan paid from the bank (TDS deposited): the statement's narration names the income-tax payment
const TDS_PAID = /\b(itns\s*-?\s*281|challan\s*(no\.?\s*)?281|tds\s*(payment|challan|deposit|paid))\b/i;
const xlsx = require('./xlsx');

// Which bank a statement file belongs to, and what is recorded from it. Tested in this order (file name + tab name).
//  receipts / payments: whether missing credit / debit lines are added to Receipts / Payments Out.
//  hold: lines are not added at all, and the total held back is listed (waiting for a decision).
// Dream Aspire's accounts (19 Nov 2026): read for the balance only. Their statements go to the Aspire Drive folder,
// named with the last 4 digits of the account. Aspire's receipts and payments are not in the ERP yet, so nothing is
// matched or added; the statement gives the Daily Bank Balance entries and the balance per day. Listed first, so a
// name like "HDFC Bank Statement 100% 6462" is not taken for Signature's 100% account.
const ASPIRE = [
  ['6462', 'HDFC 100%'], ['6459', 'HDFC 70%'], ['7044', 'HDFC 30%'], ['2044', 'HDFC GST'], ['2736', 'Axis'],
].map(([no, name]) => ({ key: 'asp' + no, test: new RegExp(no), ledger: `Aspire ${name} (${no})`, daily: `ASPIRE ${name.toUpperCase()} (${no})`, account: no,
  grp: 'ASPIRE', balanceOnly: true, receipts: false, payments: false, note: 'Dream Aspire: balance only (Aspire receipts and payments are not in the ERP yet).' }));
// In Dream Aspire's own books (book 'aspire', 22 Nov 2026) the same statements are kept in full: every credit and debit
// is a receipt or a payment, as there is no Tally. Money moved between Aspire's own accounts (the 100% account's daily
// split to 70% and 30%, FD sweeps) is recorded on both sides with the head "Internal transfer".
const ASPIRE_OWN = /50200091626462|50200091626459|99909000777044|50200092382044|FUND\s*TRF\s*(TO|FROM)\s*DREAM\s*INDIA\s*BUILDERS|SWEEP|\bFD\b.*(PREMAT|CLOS|BOOK|RENEW)|AUTO ?SWEEP/i;
const ASPIRE_FULL = { asp6462: { payHead: 'AV' }, asp6459: {}, asp7044: {}, asp2044: { payHead: 'GST' }, asp2736: {} };
const aspireFull = (b) => ({ ...b, balanceOnly: false, receipts: true, payments: true, note: '', transfers: ASPIRE_OWN, ...(ASPIRE_FULL[b.key] || {}) });
const BANKS = [
  ...ASPIRE,
  { key: 'hdfcmisc', test: /misc|9046/i, ledger: 'Prime HDFC Misc', daily: 'PRIME HDFC MISC', receipts: false, payments: false,
    hold: 'Money sent into this account is already booked as SDR / Office Expense. Not added, so nothing is counted twice. Mr Syed to decide how Misc is recorded.' },
  { key: 'hdfc8650', test: /8650/, ledger: 'Prime HDFC (8650)', daily: 'PRIME HDFC', receipts: true, payments: true },
  { key: 'rera501', test: /\b0?501\b|30\s*%/i, ledger: 'Yes RERA 30% (0501)', daily: 'PRIME RERA 30%', receipts: false, payments: true,
    note: 'Payments only. Money swept in from 0700 is not recorded (by design).' },
  { key: 'rera800', test: /\b0?800\b|70\s*%/i, ledger: 'Yes RERA Collection 70% (0800)', daily: 'PRIME RERA 70%', receipts: false, payments: false,
    note: 'Not kept in the master. Sweeps only, shown for information.' },
  { key: 'rera700', test: /\b0?700\b|100\s*%|rera statement|collection/i, ledger: 'Yes RERA Collection 100% (0700)', daily: 'PRIME RERA COLLECTION 100%', receipts: true, payments: true, payHead: 'AV',
    sweeps: /XX0501|XX0800|0+92872400000501|0+92872500000800/ },
  { key: 'gst131', test: /\b0?131\b|gst/i, ledger: 'Yes GST (0131)', daily: 'PRIME GST', receipts: true, payments: true, payHead: 'GST' },
  { key: 'sdr111', test: /\b0?111\b|sdr/i, ledger: 'Yes 111 / SDR (0111)', daily: 'PRIME 111 SDR', receipts: true, payments: true, payHead: 'SDR' },
];
// A Dream Aspire statement (its name or sheet says Aspire) is only ever read as an Aspire account, never as one of
// Prime's: on 16 Nov "Dream Aspire HDFC 100% - 6462" was taken for Yes 0700 ("100%") and its lines went into Signature.
const bankFor = (fileName, sheetName) => {
  const s = `${fileName || ''} ${sheetName || ''}`;
  if (/aspire|dream\s*india\s*builders/i.test(s)) return ASPIRE.find((b) => b.test.test(s)) || null;
  return BANKS.find((b) => b.test.test(s)) || null;
};

// ---------- values ----------
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, '0');
const yr = (y) => (y < 100 ? 2000 + y : y);
// Statement dates come as real dates, Excel serials, '22-01-2026 15:49:39', '27/01/2026 8:00', '02/05/26', '22-OCT-26'.
// Returns { date: 'YYYY-MM-DD', time: 'HH:MM:SS' } or null. Day comes first (Indian banks).
function parseDate(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') {
    if (v < 20000 || v > 80000) return null;
    const t = xlsx.serialToText(v); return parseDate(t);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return ok(+m[1], +m[2], +m[3], m[4], m[5], m[6]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return ok(yr(+m[3]), +m[2], +m[1], m[4], m[5], m[6]);
  m = s.match(/^(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ](\d{2,4})/);
  if (m && MON[m[2].toLowerCase()]) return ok(yr(+m[3]), MON[m[2].toLowerCase()], +m[1]);
  return null;
}
function ok(y, mo, d, h, mi, se) {
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y >= 2015 && y <= 2100)) return null;
  return { date: `${y}-${pad(mo)}-${pad(d)}`, time: h != null ? `${pad(+h)}:${mi}:${se || '00'}` : '' };
}
const money = (v) => {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return Math.round(v * 100) / 100;
  const s = String(v).replace(/[₹,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
  const n = Number(s); return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
// Cheque / reference numbers: drop leading zeros; numbers Excel has already mangled (1.00026e+28) are no use.
const refNorm = (v) => {
  if (v == null) return '';
  if (typeof v === 'number') { if (!v || v > 1e15 || !Number.isInteger(v)) return ''; return String(v); }
  const s = String(v).trim().replace(/\.0+$/, '');
  if (/e\+/i.test(s)) return '';
  return s.replace(/^0+(?=.)/, '') === '0' ? '' : s.replace(/^0+(?=.)/, '');
};
const unitNorm = (v) => {
  const m = String(v || '').toUpperCase().replace(/\s+/g, '').match(/^([AB])[-/]?(\d{3,4})$/);
  return m ? `${m[1]}-${m[2]}` : null;
};
// A cheque return on the statement. REJ: Yes Bank's "BY CLG(REJ)FUNDS INSUFFICIENT" (24 Dec 2026). The bank's charge for a
// return ("INWARD CHQ RETURN CHRGS") is not a return: it is an ordinary debit (a bank charge).
const isReturn = (desc) => /\b(RETURN|RTN|RETN|RET|REJ|BOUNCE|BOUNCED|REJECT|REJECTED|REVERSAL|REVERSED|INWARD RETURN|CHQ RET)\b/i.test(desc || '')
  && !/\b(CHRGS?|CHGS?|CHARGES?)\b/i.test(desc || '');
// the test before 24 Dec 2026, used until the new one is switched on (settings 'own-cheque-returns', after a dry run)
const isReturnOld = (desc) => /\b(RETURN|RTN|RETN|RET|BOUNCE|BOUNCED|REJECT|REVERSAL|REVERSED|INWARD RETURN|CHQ RET)\b/i.test(desc || '');

// ---------- layouts ----------
const H = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9%]/g, '');
const HEAD = {
  date: ['txndate', 'date', 's', 'transactiondate', 'trandate'],
  valueDate: ['valuedate', 'valuedt'],
  desc: ['description', 'narration', 'particulars'],
  ref: ['chqrefno', 'chequerefno', 'chequeno', 'chqno', 'refno', 'referenceno'],
  dr: ['withdrawalamt', 'withdrawalamountinr', 'withdrawalamount', 'outward', 'debit', 'withdrawal', 'withdraw', 'dr'],
  cr: ['depositamt', 'depositamountinr', 'depositamount', 'inward', 'credit', 'deposit', 'cr'],
  amount: ['amount', 'amountinward', 'transactionamount'], drcr: ['drcr', 'crdr', 'type'],
  // the 111 file: "Amount Inward" holds every amount at first (with D or C), later debits are typed under "Amount Outward"
  amount2: ['amountoutward'],
  balance: ['closingbalance', 'closingbalanceinr', 'runningtotal', 'balance'],
  flat: ['flatno', 'flat', 'unit', 'unitno'], name: ['tallyname', 'clientname', 'customername', 'name'], team: ['collectionteam', 'team'],
};
// Finds the heading row (within the first 15 rows) and the column of each field.
function layout(rows) {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const hs = (rows[r] || []).map(H);
    const col = {};
    for (const [k, names] of Object.entries(HEAD)) {
      for (const n of names) { const i = hs.indexOf(n); if (i >= 0 && !Object.values(col).includes(i)) { col[k] = i; break; } }
    }
    // The 70% statement's heading for the transaction date is just "s".
    if (col.desc != null && (col.date != null || col.valueDate != null) && ((col.dr != null && col.cr != null) || (col.amount != null && col.drcr != null))) {
      if (col.date == null) col.date = col.valueDate;
      return { header: r, col };
    }
  }
  return null;
}

/**
 * Reads one statement file. Returns { bank, sheet, lines:[{row, date, time, desc, ref, dr, cr, balance, flat, name, team}], from, to, closing:{date:balance} }
 * or { error } when the file cannot be read or the bank is not recognised.
 */
function parseFile(buf, fileName) {
  let sheets;
  // the bank's own PDF (28 Nov 2026), read as the same columns; .xls and .xlsx as before
  const isPdf = Buffer.isBuffer(buf) && buf.subarray(0, 5).toString() === '%PDF-';
  try { sheets = isPdf ? require('./bank-pdf').asSheets(buf) : require('./xls').isXls(buf) ? require('./xls').read(buf) : xlsx.read(buf); } catch (e) { return { file: fileName, error: e.message }; }
  for (const sh of sheets) {
    const L = layout(sh.rows); if (!L) continue;
    const bank = bankFor(fileName, sh.name);
    if (!bank) return { file: fileName, sheet: sh.name, error: 'Could not tell which bank account this statement is for. Put the account number (for example 8650, 0700, 0131, 0111, 0501, 0800 or Misc) in the file name.' };
    const c = L.col; const lines = [];
    for (let r = L.header + 1; r < sh.rows.length; r++) {
      const row = sh.rows[r] || [];
      const rawD = row[c.date] != null && row[c.date] !== '' ? row[c.date] : (c.valueDate != null ? row[c.valueDate] : null);
      let d = parseDate(rawD);
      // "########" (column too narrow when the file was saved): the date is lost; take it from the description
      // (CHQ DEP UBI 12-OCT-26) or, failing that, from the line above.
      if (!d && rawD != null && /^#+$/.test(String(rawD).trim())) {
        const m = String(row[c.desc] || '').match(/\b(\d{1,2}-[A-Za-z]{3}-\d{2,4})\b/);
        d = (m && parseDate(m[1])) || { date: null, time: '' };
        d.guessed = true;
      }
      if (!d) continue;
      // A date Excel stored as a real date with day 1-12 may have day and month swapped (typed 05/10/26, read as May 10).
      const realCell = typeof rawD === 'number' || /^\d{4}-\d{2}-\d{2}/.test(String(rawD));
      const dd = d.date ? +d.date.slice(8, 10) : 0, mm = d.date ? +d.date.slice(5, 7) : 0;
      d.alt = realCell && d.date && dd <= 12 && dd !== mm ? `${d.date.slice(0, 4)}-${pad(dd)}-${pad(mm)}` : null;
      let dr = 0, cr = 0;
      if (c.dr != null && c.cr != null) { dr = money(row[c.dr]); cr = money(row[c.cr]); }
      if (!dr && !cr && c.amount != null && c.drcr != null) {
        const a = money(row[c.amount]) || (c.amount2 != null ? money(row[c.amount2]) : 0); const t = String(row[c.drcr] || '').trim().toUpperCase();
        if (t.startsWith('D')) dr = a; else if (t.startsWith('C')) cr = a;
      }
      if (!(dr > 0) && !(cr > 0)) continue;
      const desc = String(row[c.desc] ?? '').replace(/\s+/g, ' ').trim();
      lines.push({
        row: r + 1, date: d.date, alt: d.alt, guessed: !!d.guessed, time: d.time, desc, ref: refNorm(row[c.ref]),
        dr: dr > 0 ? dr : 0, cr: dr > 0 ? 0 : cr, balance: c.balance != null && row[c.balance] != null && row[c.balance] !== '' ? money(row[c.balance]) : null,
        flat: c.flat != null ? unitNorm(row[c.flat]) : null, flatRaw: c.flat != null && row[c.flat] != null ? String(row[c.flat]).trim().replace(/\.0+$/, '') : '', name: c.name != null && row[c.name] != null ? String(row[c.name]).trim() : '',
        team: c.team != null && row[c.team] != null ? String(row[c.team]).trim() : '',
      });
    }
    if (!lines.length) return { file: fileName, sheet: sh.name, bank, error: 'No statement lines found under the headings.' };
    // An amount typed in the wrong column (a credit under Outward): the running balance says which way it went.
    // Only when the balance moved by exactly the amount, the other way.
    for (let i = 1; i < lines.length; i++) {
      const l = lines[i], p = lines[i - 1];
      if (l.balance == null || p.balance == null) continue;
      const delta = Math.round((l.balance - p.balance) * 100), a = Math.round((l.cr || l.dr) * 100);
      if (a && Math.abs(delta) === a && (delta > 0) !== (l.cr > 0)) { const v = l.cr || l.dr; l.cr = delta > 0 ? v : 0; l.dr = delta > 0 ? 0 : v; l.flipped = true; }
    }
    fixSwapped(lines);
    // a year typed wrong (2032 for 2023): a date after today takes the date in its RTGS reference (…R5 2023 10 10…)
    // or, failing that, the line above's; it is counted as undated
    const todayIso = new Date(Date.now() + 5.5 * 3600e3 + 864e5).toISOString().slice(0, 10);
    lines.forEach((l, i) => {
      if (!l.date || l.date <= todayIso) return;
      const m = String(l.desc || '').match(/[A-Z]{4}[RHN]\d(20\d{2})(\d{2})(\d{2})/);
      const fromRef = m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? `${m[1]}-${m[2]}-${m[3]}` : null;
      l.date = fromRef && fromRef <= todayIso ? fromRef : (lines[i - 1] && lines[i - 1].date) || null; l.guessed = true;
    });
    let lastDate = null;
    for (const l of lines) { if (!l.date) l.date = lastDate; lastDate = l.date || lastDate; }
    const undated = lines.filter((l) => l.guessed).length;
    for (let i = lines.length - 1; i >= 0; i--) if (!lines[i].date) lines.splice(i, 1);
    // Closing balance per day: the last line of the day (latest time; same time, later in the file).
    const closing = {};
    const order = lines.map((l, i) => ({ l, i })).sort((a, b) => (a.l.date + a.l.time).localeCompare(b.l.date + b.l.time) || a.i - b.i);
    for (const { l } of order) if (l.balance != null) closing[l.date] = l.balance;
    const dates = lines.map((l) => l.date).sort();
    return { file: fileName, sheet: sh.name, bank, lines, from: dates[0], to: dates[dates.length - 1], closing, undated };
  }
  return { file: fileName, error: 'This file has no bank statement headings (Date, Narration / Description, Withdrawal / Deposit or Amount with Dr/Cr).' };
}

// Statements run in date order, so an ambiguous date is read the way that fits between its sure neighbours.
function fixSwapped(lines) {
  const sure = lines.map((l) => (l.alt || l.guessed ? null : l.date));
  const near = (i, step) => { for (let j = i + step; j >= 0 && j < lines.length; j += step) if (sure[j]) return sure[j]; return null; };
  const gap = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
  lines.forEach((l, i) => {
    if (!l.alt) return;
    const prev = near(i, -1), next = near(i, 1);
    const fits = (x) => (!prev || x >= addDays(prev, -7)) && (!next || x <= addDays(next, 7));
    const a = fits(l.date), b = fits(l.alt);
    if (b && !a) l.date = l.alt;
    else if (a === b && prev && gap(l.alt, prev) < gap(l.date, prev)) l.date = l.alt;
    delete l.alt;
  });
}
const addDays = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);

// ---------- matching ----------
const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
const r2 = (x) => Math.round(Number(x) * 100) / 100;
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10));

/**
 * Matches statement lines (one side) to ERP rows. rows: [{id, date, amount, ref}]. Each row is used once.
 * Passes: same amount + same reference within 5 days; same amount within 3 days (nearest first);
 * split entries: several rows with the same date and reference that add up to the line.
 * Returns { pairs: Map(lineIndex -> [rowIds]), unmatchedLines, unmatchedRows }.
 */
function match(lines, rows, { looseDays = 0 } = {}) {
  const used = new Set(), pairs = new Map();
  const free = () => rows.filter((r) => !used.has(r.id));
  const amt = (l) => l.dr || l.cr;
  // Same reference first (same day, then within 5 days: a cheque presented again keeps its number), then amount alone.
  for (const tol of [0, 5]) lines.forEach((l, i) => {
    if (!l.ref || pairs.has(i)) return;
    const hit = free().filter((r) => r2(r.amount) === amt(l) && r.ref && r.ref === l.ref && Math.abs(dayDiff(r.date, l.date)) <= tol)
      .sort((a, b) => Math.abs(dayDiff(a.date, l.date)) - Math.abs(dayDiff(b.date, l.date)))[0];
    if (hit) { used.add(hit.id); pairs.set(i, [hit.id]); }
  });
  // One book voucher paid out as several bank lines (salaries, two BMC demand drafts): Tally lists its parts in the
  // narration ("Arbaz Khan ₹26,800; Rampal Saroj ₹39,800; …"). When every part is found on the statement (same amount,
  // the voucher's date up to 3 days later, each line used once) and the parts add up to the voucher, they are one entry.
  for (const r of free().sort((a, b) => b.amount - a.amount)) {
    const parts = [...String((r.raw && r.raw.description) || '').matchAll(/₹\s?([\d,]+(?:\.\d+)?)/g)].map((m) => Math.round(Number(m[1].replace(/,/g, '')) * 100)).filter((x) => x > 0);
    if (parts.length < 2 || Math.abs(parts.reduce((a, x) => a + x, 0) - Math.round(Number(r.amount) * 100)) > 100) continue;
    const taken = new Set(), got = [];
    for (const want of parts.sort((a, b) => b - a)) {
      const k = lines.map((l, i) => ({ l, i })).filter(({ l, i }) => !pairs.has(i) && !taken.has(i) && Math.round(amt(l) * 100) === want && dayDiff(l.date, r.date) >= 0 && dayDiff(l.date, r.date) <= 3)
        .sort((x, y) => dayDiff(x.l.date, r.date) - dayDiff(y.l.date, r.date))[0];
      if (!k) break;
      taken.add(k.i); got.push(k.i);
    }
    if (got.length === parts.length) { used.add(r.id); for (const i of got) pairs.set(i, [r.id]); }
  }
  // One book entry split into parts (a Tally voucher holding several flats: ref_id R2526-397/1, /2…): the parts together make the line.
  lines.forEach((l, i) => {
    if (pairs.has(i)) return;
    const groups = {};
    for (const r of free()) { const g = String((r.raw && r.raw.ref_id) || '').match(/^(.+)\/\d+$/); if (g && Math.abs(dayDiff(r.date, l.date)) <= 3) (groups[g[1]] ||= []).push(r); }
    for (const g of Object.values(groups)) {
      if (g.length > 1 && Math.abs(g.reduce((a, r) => a + Number(r.amount), 0) - amt(l)) < 0.5) { g.forEach((r) => used.add(r.id)); pairs.set(i, g.map((r) => r.id)); break; }
    }
  });
  for (const tol of [0, 1, 3]) {
    lines.forEach((l, i) => {
      if (pairs.has(i)) return;
      const hit = free().filter((r) => r2(r.amount) === amt(l) && Math.abs(dayDiff(r.date, l.date)) <= tol)
        .sort((a, b) => Math.abs(dayDiff(a.date, l.date)) - Math.abs(dayDiff(b.date, l.date)) || (b.ref === l.ref) - (a.ref === l.ref))[0];
      if (hit) { used.add(hit.id); pairs.set(i, [hit.id]); }
    });
  }
  // Paise dropped when the entry was typed (7,556.08 entered as 7,556).
  lines.forEach((l, i) => {
    if (pairs.has(i)) return;
    const hit = free().filter((r) => Math.abs(r2(r.amount) - amt(l)) < 1 && Math.abs(dayDiff(r.date, l.date)) <= 1)
      .sort((a, b) => Math.abs(dayDiff(a.date, l.date)) - Math.abs(dayDiff(b.date, l.date)))[0];
    if (hit) { used.add(hit.id); pairs.set(i, [hit.id]); }
  });
  lines.forEach((l, i) => {
    if (pairs.has(i)) return;
    const groups = {};
    for (const r of free()) if (Math.abs(dayDiff(r.date, l.date)) <= 3 && (r.ref ? r.ref === l.ref : false)) (groups[r.date + '|' + r.ref] ||= []).push(r);
    for (const g of Object.values(groups)) {
      if (g.length > 1 && r2(g.reduce((a, r) => a + Number(r.amount), 0)) === amt(l)) { g.forEach((r) => used.add(r.id)); pairs.set(i, g.map((r) => r.id)); break; }
    }
  });
  // One book entry for several statement lines (deposits entered in the books as one voucher): lines of the same day
  // (or the next) that together make the entry. Up to 12 lines, each used once. Only when comparing books, never when adding entries.
  if (looseDays) for (const r of free().sort((a, b) => b.amount - a.amount)) {
    const target = Math.round(Number(r.amount) * 100);
    const cand = lines.map((l, i) => ({ l, i, a: Math.round(amt(l) * 100) })).filter((x) => !pairs.has(x.i) && x.a > 0 && x.a < target && dayDiff(x.l.date, r.date) >= 0 && dayDiff(x.l.date, r.date) <= 1).slice(0, 40);
    if (cand.length < 2 || cand.reduce((a, x) => a + x.a, 0) < target) continue;
    let found = null, steps = 0;
    const dfs = (k, sum, pick) => {
      if (found || ++steps > 20000) return;
      if (sum === target) { if (pick.length > 1) found = pick.slice(); return; }
      if (k >= cand.length || pick.length >= 12 || sum > target) return;
      pick.push(cand[k]); dfs(k + 1, sum + cand[k].a, pick); pick.pop();
      dfs(k + 1, sum, pick);
    };
    dfs(0, 0, []);
    if (found) { used.add(r.id); for (const x of found) pairs.set(x.i, [r.id]); }
  }
  // Comparing books: same amount up to looseDays apart (nearest first) is taken as the same entry, with its dates differing.
  const loose = new Map();
  if (looseDays) lines.forEach((l, i) => {
    if (pairs.has(i)) return;
    const hit = free().filter((r) => r2(r.amount) === amt(l) && Math.abs(dayDiff(r.date, l.date)) <= looseDays)
      .sort((a, b) => Math.abs(dayDiff(a.date, l.date)) - Math.abs(dayDiff(b.date, l.date)))[0];
    if (hit) { used.add(hit.id); pairs.set(i, [hit.id]); loose.set(i, hit); }
  });
  return { pairs, loose, unmatchedLines: lines.map((l, i) => i).filter((i) => !pairs.has(i)), unmatchedRows: rows.filter((r) => !used.has(r.id)) };
}

const fmtD = (d) => { const [y, m, dd] = iso(d).split('-'); return `${dd}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m - 1]}-${y}`; };

/**
 * The whole run, inside a transaction t. files: [{ name, buffer }].
 * opts: { start: 'YYYY-MM-DD' (lines before this are not checked), runDate, user, apply: false for a dry run, book }
 */
async function run(t, files, opts = {}) {
  const book = opts.book || 'signature';
  let start = opts.start || '2026-10-01';
  // a closed month is not written into: lines dated on or before the close are left out (Accounts → Checks → Close the month)
  const closed = opts.compare || opts.apply === false ? null : (await t.one('select value from settings where key = $1', [book === 'signature' ? 'acc_closed_to' : 'acc_closed_to:' + book]).catch(() => null))?.value?.date;
  if (closed && closed >= start) start = new Date(Date.parse(closed + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
  const runDate = opts.runDate || new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const apply = opts.apply !== false && !opts.compare;
  const userId = opts.user?.id || null;
  const source = `Bank statement auto ${fmtD(runDate)}`;

  // Newest file per bank wins when two files are for the same account.
  let parsed = files.map((f) => ({ ...parseFile(f.buffer, f.name), modified: f.modified || null }));
  const aspireBook = book === 'aspire';
  if (aspireBook) {
    // Dream Aspire's books: only Aspire's accounts, kept in full; a flat typed as 1404 is A-1404 (one wing)
    parsed = parsed.map((p) => (p.error ? p : !p.bank.balanceOnly ? { file: p.file, error: 'Not one of Dream Aspire\'s accounts.' } : { ...p, bank: aspireFull(p.bank),
      lines: p.lines.map((l) => ({ ...l, flat: l.flat || (/^\d{3,4}$/.test(l.flatRaw || '') ? 'A-' + l.flatRaw : null) })) }));
  }
  const byBank = {};
  if (aspireBook) {
    // every statement for an account is used: the lines are put together, the same line in two files counted once
    // (the bank's own download wins; the team's sheet adds the flat)
    const key = (l) => `${l.date}|${l.cr}|${l.dr}|${String(l.desc).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 30)}`;
    const groups = {};
    for (const p of parsed) if (!p.error) (groups[p.bank.key] = groups[p.bank.key] || []).push(p);
    for (const [k, ps] of Object.entries(groups)) {
      ps.sort((a, b) => (b.lines.length - a.lines.length)); // the longest (the bank's download) first
      const seen = new Map(), byBal = new Map(); const lines = []; const closing = {};
      // the same line written differently in two files (the bank's PDF "RTGS CR-…" and a converted sheet "RTGSCR-…",
      // 28 Nov 2026): with the running balance on both, date + amount + balance is the same line
      const bal = (l) => (l.balance != null ? `${l.date}|${l.cr}|${l.dr}|${Math.round(l.balance * 100)}` : null);
      for (const [fi, p] of ps.entries()) {
        for (const l of p.lines) {
          // every line of one statement file is its own transaction (28 Nov 2026: 45 demand drafts of 40,000 on one day,
          // five transfers of 50 lakh, three of 20 lakh from one buyer were each counted once). Between files, the same
          // date + amount + running balance, or else the same date + amount + narration, is the same line.
          const kk = key(l), kb = bal(l), s0 = seen.get(kk);
          const was = (kb && byBal.get(kb) && byBal.get(kb)._f !== fi ? byBal.get(kb) : null) || (s0 && s0._f !== fi ? s0 : null);
          if (was) { if (!was.flat && l.flat) { was.flat = l.flat; was.name = was.name || l.name; } continue; }
          const x = { ...l, _f: fi }; if (!s0) seen.set(kk, x); if (kb && !byBal.has(kb)) byBal.set(kb, x); lines.push(x);
        }
        for (const [d, v] of Object.entries(p.closing)) if (closing[d] == null) closing[d] = v;
      }
      const dates = lines.map((l) => l.date).sort();
      byBank[k] = { ...ps[0], file: ps.map((p) => p.file).join(' + '), lines, closing, from: dates[0], to: dates[dates.length - 1], full: true };
    }
  }
  for (const p of aspireBook ? [] : parsed) {
    if (p.error) continue;
    // A file with only deposits (a receipts list kept by the team) is not a full statement: a full one is preferred.
    p.full = p.lines.some((l) => l.dr > 0) && p.lines.some((l) => l.cr > 0);
    const cur = byBank[p.bank.key];
    if (!cur || (p.full && !cur.full) || (p.full === cur.full && ((p.to > cur.to) || (p.to === cur.to && String(p.modified || '') > String(cur.modified || ''))))) byBank[p.bank.key] = p;
  }
  const skippedFiles = aspireBook ? [] : parsed.filter((p) => !p.error && byBank[p.bank.key] !== p).map((p) => ({ file: p.file, reason: byBank[p.bank.key].full && !p.full ? `Has only deposits, so the full statement for ${p.bank.ledger} (${byBank[p.bank.key].file}) was used.` : `A newer statement for ${p.bank.ledger} (${byBank[p.bank.key].file}) was used.` }));

  // Aspire's accounts get their own Daily Bank Balance rows the first time their statement comes in (read from the
  // statement, under ASPIRE). The old hand-kept Aspire rows from the sheet (ASPIRE HDFC, ASPIRE CA 30%…) then stop
  // counting: they are set inactive, kept with their entries.
  const newOnes = Object.values(byBank).map((p) => p.bank).filter((b) => b.balanceOnly);
  if (apply && newOnes.length) {
    for (const b of newOnes) await t.q(`insert into acc_daily_banks (book, name, account_no, grp, seq, bf_balance, auto_from_statement, active) values ($1, $2, $3, 'ASPIRE', 900, 0, true, true)
        on conflict (book, name) do update set auto_from_statement = true, active = true, grp = 'ASPIRE'`, [book, b.daily, b.account]);
    await t.q(`update acc_daily_banks set active = false where book = $1 and active and upper(name) like 'ASPIRE%' and not (name = any($2::text[]))`, [book, ASPIRE.map((b) => b.daily).concat(['ASPIRE HDFC FIXED DEPOSIT'])]);
  }
  const dailyBanks = await t.q('select * from acc_daily_banks where book = $1', [book]);
  const bookProject = (await t.one('select id from projects where code = $1', [require('./book').BOOKS[book]?.project || 'SIGNATURE']).catch(() => null))?.id || null;
  const bookings = new Set((await t.q("select u.unit_no from bookings b join units u on u.id = b.unit_id where b.status <> 'cancelled' and ($1::int is null or u.project_id = $1)", [bookProject]).catch(() => [])).map((r) => r.unit_no));
  const out = { start, closedTo: closed || null, runDate, source, banks: [], differences: [], tagging: [], added: { receipts: 0, payments: 0 }, addedRows: [], updated: 0, daily: 0, files: parsed.map((p) => ({ file: p.file, sheet: p.sheet || null, bank: p.bank?.ledger || null, from: p.from || null, to: p.to || null, lines: p.lines?.length || 0, undated: p.undated || 0, error: p.error || null })), skippedFiles };
  const diff = (d) => out.differences.push(d);
  const pendingWrong = []; // ERP rows not on their own statement, checked against the other statements at the end

  let nextBS = null, nextPO = null;
  const usedOwnReturn = new Set(); // payments already paired with a returned-cheque credit in this run
  // Returned cheques we issued (and return charges as bank charges): on in a dry run, and for real once settings
  // 'own-cheque-returns' is set (24 Dec 2026), so the change is seen on live statements before it adds anything.
  const ownOn = !apply || !!(await t.one("select value from settings where key = 'own-cheque-returns'").catch(() => null))?.value;
  const isRet = ownOn ? isReturn : isReturnOld;
  const ref = async (table, prefix) => {
    const r = await t.one(`select coalesce(max(nullif(regexp_replace(regexp_replace(ref_id, '/.*$', ''), '\\D', '', 'g'), '')::int), 0) as m from ${table} where book = $1 and ref_id like $2`, [book, prefix + '%']);
    return r.m;
  };

  for (const st of Object.values(byBank)) {
    // compare: every account is checked both ways (books such as Tally keep all of them); nothing is added or changed.
    const B = opts.compare ? { ...st.bank, receipts: true, payments: true, hold: null, note: '', sweeps: null } : st.bank;
    // a date after today is a misread date in the file (e.g. 2032): left out
    const lines = st.lines.filter((l) => l.date >= start && l.date <= runDate);
    const info = { bank: B.ledger, daily: B.daily, file: st.file, from: st.from, to: st.to, note: B.note || B.hold || '', lines: lines.length, receiptsAdded: 0, paymentsAdded: 0, rowsUpdated: 0, closing: st.closing[st.to] ?? null };
    out.banks.push(info);
    const balanceOnly = B.balanceOnly && !opts.compare;
    const credit = balanceOnly ? [] : lines.filter((l) => l.cr > 0), debit = balanceOnly ? [] : lines.filter((l) => l.dr > 0);
    const lo = start, hi = st.to;

    // ---- receipts (credits)
    const recRows = (await t.q(`select id, txn_date, amount, reference, description, cheque_status, ref_id from acc_receipts where book = $1 and bank = $2 and txn_date between ($3::date - 5) and ($4::date + 5)`, [book, B.ledger, lo, hi]))
      .map((r) => ({ id: r.id, date: iso(r.txn_date), amount: Number(r.amount), ref: refNorm(r.reference), raw: r }));
    const payRows = (await t.q(`select id, txn_date, amount, reference, description, ref_id, head, payee, returned_by from acc_payments where book = $1 and bank = $2 and txn_date between ($3::date - 5) and ($4::date + 5)`, [book, B.ledger, lo, hi]))
      .map((r) => ({ id: r.id, date: iso(r.txn_date), amount: Number(r.amount), ref: refNorm(r.reference), raw: r }));

    // A returned (bounced) cheque shows as a debit. It is matched to the deposit it reverses, not added as a payment.
    const returns = [], realDebits = [];
    for (const l of debit) (isRet(l.desc) ? returns : realDebits).push(l);
    const sweeps = B.sweeps ? realDebits.filter((l) => B.sweeps.test(l.desc)) : [];
    const debits = realDebits.filter((l) => !sweeps.includes(l));

    const looseDays = opts.compare ? 31 : 0;
    const mr = match(credit, B.receipts || recRows.length ? recRows : [], { looseDays });
    // Every debit is matched to Payments Out first: books that record a returned cheque, or a sweep, as a payment
    // have it matched here. Returns and sweeps left over are handled below and never added as payments.
    const allDebits = [...debits, ...returns, ...sweeps];
    const mpa = match(allDebits, payRows, { looseDays });
    for (const [M, L, side] of [[mr, credit, 'receipt'], [mpa, allDebits, 'payment']]) for (const [i, r] of M.loose) {
      const l = L[i];
      diff({ what: 'Same amount, different date in the books', bank: B.ledger, date: l.date, amount: l.cr || l.dr, description: l.desc,
        where: `${side === 'receipt' ? 'Receipts' : 'Payments Out'} ${r.raw.ref_id || '#' + r.id} is dated ${fmtD(r.date)} (${Math.abs(dayDiff(r.date, l.date))} days apart)`, todo: 'Check the date in the books.' });
    }
    const mp = { unmatchedLines: mpa.unmatchedLines.filter((i) => i < debits.length), unmatchedRows: mpa.unmatchedRows };
    const returnsLeft = returns.filter((l, k) => mpa.unmatchedLines.includes(debits.length + k));

    // Each return is paired with the deposit it reverses: same amount, deposited up to 15 days before (same flat when
    // both lines carry one), nearest first. The pair nets to zero, so neither is added; the receipt, if entered, is marked Bounced.
    const returnedDeposit = new Set();
    for (const l of returnsLeft.slice().sort((x, y) => x.date.localeCompare(y.date))) {
      const dep = credit.map((c, i) => ({ c, i })).filter(({ c, i }) => !returnedDeposit.has(i) && c.cr === l.dr && dayDiff(l.date, c.date) >= 0 && dayDiff(l.date, c.date) <= 15
        && (!l.flat || !c.flat || l.flat === c.flat)).sort((x, y) => dayDiff(l.date, x.c.date) - dayDiff(l.date, y.c.date))[0];
      if (dep) {
        returnedDeposit.add(dep.i);
        // the deposit is not in the ERP at all (Mrunali, 14 Dec 2026: B-4101's cheque 011847 bounced and never showed): both
        // lines are recorded, the deposit marked Bounced and the return as its payment, as Tally books it; the cheque
        // matching then finds the CRM's receipt by its cheque no. and marks it bounced too
        if (!(mr.pairs.get(dep.i) || []).length && B.receipts && B.payments !== false) {
          const c = dep.c;
          if (nextBS == null) nextBS = await ref('acc_receipts', 'BS');
          if (nextPO == null) nextPO = await ref('acc_payments', 'PO');
          nextBS++; nextPO++;
          const rId = 'BS' + String(nextBS).padStart(5, '0'), pId = 'PO' + String(nextPO).padStart(5, '0'), unit = c.flat || l.flat || null;
          if (apply) {
            await insert(t, 'acc_receipts', { book, ref_id: rId, txn_date: c.date, bank: B.ledger, description: c.desc, reference: c.ref || null, amount: c.cr, unit_no: unit,
              head: unit ? 'Receipts From Customers' : null, payment_head: unit ? (B.payHead || null) : null, payer_name: unit && c.name ? `${unit} ${c.name}` : (c.name || null),
              on_statement: 'Yes', cheque_status: 'Bounced', bounced_by: pId, source, remark: `Bounced: returned on ${fmtD(l.date)} (bank statement, ${pId}).`, created_by: userId });
            await insert(t, 'acc_payments', { book, ref_id: pId, txn_date: l.date, bank: B.ledger, description: l.desc, reference: l.ref || null, amount: l.dr, unit_no: unit,
              head: 'Cheque returned (bounce)', bounce_of: rId, on_statement: 'Yes', source, remark: `Return of the cheque deposited on ${fmtD(c.date)} (${rId}).`, created_by: userId });
          }
          info.receiptsAdded++; out.added.receipts++; info.paymentsAdded++; out.added.payments++;
          out.addedRows.push({ side: 'receipt', ref: rId, bank: B.ledger, date: c.date, amount: c.cr, description: c.desc, unit }, { side: 'payment', ref: pId, bank: B.ledger, date: l.date, amount: l.dr, description: l.desc, unit });
          continue;
        }
        for (const id of mr.pairs.get(dep.i) || []) {
          const row = recRows.find((r) => r.id === id);
          if (row && row.raw.cheque_status !== 'Bounced') {
            if (apply) await t.q("update acc_receipts set cheque_status = 'Bounced', remark = concat_ws(' ', nullif(remark, ''), $2::text), updated_by = $3, updated_at = now() where id = $1", [id, `Bounced: returned on ${fmtD(l.date)} (bank statement).`, userId]);
            info.rowsUpdated++; out.updated++;
          }
        }
        continue;
      }
      // The deposit is before the lines checked: find its receipt in the ERP.
      const old = recRows.filter((r) => r2(r.amount) === l.dr && dayDiff(l.date, r.date) >= 0 && dayDiff(l.date, r.date) <= 15 && r.raw.cheque_status === 'Bounced');
      if (old.length) continue;
      diff({ what: 'Cheque return not matched to a deposit', bank: B.ledger, date: l.date, amount: l.dr, description: l.desc, where: `${st.file} row ${l.row}${l.flat ? ' (' + l.flat + ')' : ''}`, todo: 'Find the receipt this return belongs to and set its Cheque Status to Bounced.' });
    }

    // A cheque WE issued that comes back unpaid (Help report, 21 Dec 2026: a supplier's returned cheque still showed as
    // cleared): the bank debits it and then credits it back, "BY CLG(REJ)FUNDS INSUFFICIENT". The credit is paired with
    // the payment it reverses (same account and amount, up to 15 days before, cheque no. first, nearest first). It is
    // recorded as a receipt under the payment's head and payee, the two are linked (returned_by / reverses), and the
    // PDC cheque is marked Bounced. Also on 0501, whose other credits (sweeps) are not recorded.
    const ownReturned = new Set();
    if (ownOn && B.payments && !opts.compare) {
      const digits = (x) => String(x || '').replace(/\D/g, '').replace(/^0+/, '');
      for (const i of mr.unmatchedLines) {
        const l = credit[i];
        if (!isReturn(l.desc) || returnedDeposit.has(i)) continue;
        const fits = payRows.filter((p) => !p.raw.returned_by && !usedOwnReturn.has(p.id) && r2(p.amount) === r2(l.cr) && dayDiff(l.date, p.date) >= 0 && dayDiff(l.date, p.date) <= 15);
        if (!fits.length) continue;
        const lref = digits(l.ref);
        const p = fits.find((x) => lref && digits(x.raw.reference) === lref) || fits.sort((x, y) => dayDiff(l.date, x.date) - dayDiff(l.date, y.date))[0];
        usedOwnReturn.add(p.id); ownReturned.add(i);
        if (nextBS == null) nextBS = await ref('acc_receipts', 'BS');
        nextBS++;
        const rId = 'BS' + String(nextBS).padStart(5, '0'), pRef = p.raw.ref_id || 'payment ' + p.id;
        if (apply) {
          await insert(t, 'acc_receipts', { book, ref_id: rId, txn_date: l.date, bank: B.ledger, description: l.desc, reference: l.ref || p.raw.reference || null, amount: l.cr,
            head: p.raw.head || null, payer_name: p.raw.payee || null, on_statement: 'Yes', cheque_status: 'Cleared', reverses: pRef, source,
            remark: `Our cheque returned unpaid: reverses Payments Out ${pRef} of ${fmtD(p.date)}${p.raw.payee ? ' (' + p.raw.payee + ')' : ''}.`, created_by: userId });
          await t.q("update acc_payments set returned_by = $2, remark = concat_ws(' · ', nullif(remark, ''), $3::text), updated_by = $4, updated_at = now() where id = $1",
            [p.id, rId, `Cheque returned unpaid on ${fmtD(l.date)} (bank statement, ${rId}).`, userId]);
          const no = digits(p.raw.reference);
          if (no.length >= 4) await t.q(`update acc_pdc set cheque_status = 'Bounced', cleared_on = null, description = concat_ws(' · ', nullif(description, ''), $5::text), updated_by = $6, updated_at = now()
              where book = $1 and bank = $2 and abs(amount - $3) <= 1 and ltrim(regexp_replace(coalesce(cheque_no, ''), '\\D', '', 'g'), '0') = $4
                and coalesce(cheque_status, 'Issued') in ('Issued', 'Cleared')`, [book, B.ledger, l.cr, no, `Returned unpaid on ${fmtD(l.date)} (${pRef}, ${rId}).`, userId]);
        }
        info.receiptsAdded++; out.added.receipts++; out.ownReturns = (out.ownReturns || 0) + 1;
        out.addedRows.push({ side: 'receipt', ref: rId, bank: B.ledger, date: l.date, amount: l.cr, description: l.desc, unit: null, reverses: pRef });
      }
    }
    const toAddR = mr.unmatchedLines.filter((i) => !returnedDeposit.has(i) && !ownReturned.has(i));
    if (B.receipts) {
      for (const i of toAddR) {
        const l = credit[i];
        if (nextBS == null) nextBS = await ref('acc_receipts', 'BS');
        nextBS++;
        const refId = 'BS' + String(nextBS).padStart(5, '0');
        const unit = l.flat; const known = unit && bookings.has(unit);
        const row = {
          ref_id: refId, txn_date: l.date, bank: B.ledger, description: l.desc, reference: l.ref || null, amount: l.cr,
          head: B.transfers && B.transfers.test(l.desc) ? 'Internal transfer' : unit ? 'Receipts From Customers' : null, payment_head: unit ? (B.payHead || null) : null, unit_no: unit,
          payer_name: unit && l.name ? `${unit} ${l.name}` : (l.name || null), payer_type: unit ? (known ? 'Current buyer' : 'Other / earlier buyer') : null,
          on_statement: 'Yes', cheque_status: 'Cleared', source,
          remark: unit ? `Flat ${unit} ${B.payHead || ''} from the bank statement's flat column (filled ${fmtD(runDate)}).`.replace('  ', ' ') : 'Added from bank statement. Fill head and payee.',
        };
        if (apply) await insert(t, 'acc_receipts', { book, ...row, created_by: userId });
        info.receiptsAdded++; out.added.receipts++;
        out.addedRows.push({ side: 'receipt', ref: refId, bank: B.ledger, date: l.date, amount: l.cr, description: l.desc, unit });
        if (unit && !known) diff({ what: 'Flat not booked in the ERP', bank: B.ledger, date: l.date, amount: l.cr, description: l.desc, where: `Receipts ${refId}`, todo: `The statement says ${unit}, but there is no booking for it. Check the flat.` });
      }
    } else if (B.hold) {
      // counted with the payments below
    } else {
      // Not recorded from this account (0501 sweeps in from 0700; 0800 is not kept). Credits that are not sweeps are listed for information.
      for (const i of toAddR) {
        const l = credit[i];
        if (/XX0700|0+92872500000700|FT FROM 0*92872500000700/i.test(l.desc)) continue;
        diff({ what: 'Not kept in the master (no tab for this account)', bank: B.ledger, date: l.date, amount: l.cr, description: l.desc, where: `${st.file} row ${l.row}`, todo: 'For information. Tell Mr Syed if this should be recorded.' });
      }
    }

    // ---- add missing payments
    if (B.payments) {
      for (const i of mp.unmatchedLines) {
        const l = debits[i];
        // A withdrawal equal to the line's own closing balance is the balance typed into the withdrawal column (Yes GST 0131
        // sheet, 24 Nov 2026: three buyers' GST credits came in as payments of Rs. 21-22 lakh). Not added; listed to check.
        if (l.balance != null && r2(l.dr) === r2(l.balance)) {
          diff({ what: 'Withdrawal equal to the closing balance: not added', bank: B.ledger, date: l.date, amount: l.dr, description: l.desc, where: `${st.file} row ${l.row}`, todo: /\b(CR|DEP)\b|CREDIT|FUNDS TRF FROM/i.test(l.desc || '') ? 'This looks like a credit with the balance typed under Withdrawal. Correct the statement sheet; the receipt comes in on the next run.' : 'Check the statement sheet: the amount under Withdrawal is the same as the balance.' });
          continue;
        }
        if (nextPO == null) nextPO = await ref('acc_payments', 'PO');
        nextPO++;
        const refId = 'PO' + String(nextPO).padStart(5, '0');
        const transfer = B.transfers && B.transfers.test(l.desc);
        const row = { ref_id: refId, txn_date: l.date, bank: B.ledger, description: l.desc, reference: l.ref || null, amount: l.dr, unit_no: l.flat, on_statement: 'Yes', source, ...(transfer ? { head: 'Internal transfer' } : TDS_PAID.test(l.desc || '') ? { head: 'TDS' } : {}), remark: transfer ? 'Between Dream Aspire\'s own accounts (from the bank statement).' : 'Added from bank statement. Fill head and payee.' };
        if (apply) await insert(t, 'acc_payments', { book, ...row, created_by: userId });
        info.paymentsAdded++; out.added.payments++;
        out.addedRows.push({ side: 'payment', ref: refId, bank: B.ledger, date: l.date, amount: l.dr, description: l.desc, unit: l.flat });
      }
    }
    // ---- the RERA split (Rafi Sir / Accounts, 16 Dec 2026): the 100% account's sweeps to 30% (0501) and 70% (0800) are
    // recorded as Internal transfer payments to that account, so Tally gets them as Contra vouchers. Only from the date
    // set in settings 'rera-sweeps' ({ from }) on: off until that is set, after a dry run.
    if (B.sweeps && B.payments && !opts.compare) {
      // a dry run shows them from the statement start date even before the switch is on, so they can be checked first
      const sw = (await t.one("select value from settings where key = 'rera-sweeps'").catch(() => null))?.value || (!apply ? { from: opts.start || '2026-12-01' } : null);
      if (sw && sw.from) for (const [k, l] of sweeps.entries()) {
        if (!mpa.unmatchedLines.includes(debits.length + returns.length + k) || l.date < sw.from) continue;
        const to = /0501\b|0*92872400000501/.test(l.desc) ? 'Yes RERA 30% (0501)' : 'Yes RERA Collection 70% (0800)';
        if (nextPO == null) nextPO = await ref('acc_payments', 'PO');
        nextPO++;
        const refId = 'PO' + String(nextPO).padStart(5, '0');
        const row = { ref_id: refId, txn_date: l.date, bank: B.ledger, description: l.desc, reference: l.ref || null, amount: l.dr, on_statement: 'Yes', source, head: 'Internal transfer', payee: to, remark: `RERA split: sweep to ${to} (Contra in Tally).` };
        if (apply) await insert(t, 'acc_payments', { book, ...row, created_by: userId });
        info.paymentsAdded++; out.added.payments++;
        out.addedRows.push({ side: 'payment', ref: refId, bank: B.ledger, date: l.date, amount: l.dr, description: l.desc, unit: null });
      }
    }
    if (B.hold) {
      const heldLines = [...toAddR.map((i) => credit[i]), ...mp.unmatchedLines.map((i) => debits[i])];
      if (heldLines.length) diff({ what: 'Held back, waiting for Mr Syed', bank: B.ledger, date: `${fmtD(start)} to ${fmtD(st.to)}`, amount: r2(heldLines.reduce((a, l) => a + l.cr + l.dr, 0)), description: `${heldLines.length} lines not added`, where: st.file, todo: B.hold });
    }

    // ---- ERP rows with no statement line (only rows dated inside what the statement covers)
    if (B.receipts) for (const r of mr.unmatchedRows) if (r.date >= lo && r.date <= hi && r.raw.cheque_status !== 'Bounced' && r.raw.cheque_status !== 'Not found on statement') pendingWrong.push({ side: 'receipt', bank: B, r, file: st.file });
    if (B.payments) for (const r of mp.unmatchedRows) if (r.date >= lo && r.date <= hi) pendingWrong.push({ side: 'payment', bank: B, r, file: st.file });

    // ---- Daily Bank Balance: one auto entry per day, the statement's own totals (sweeps included)
    const db = dailyBanks.find((d) => d.name === B.daily);
    // Dream Aspire's books start from the statement's first line: its opening balance is the brought-forward balance
    if (aspireBook && db && !db.bf_date && apply) {
      const first = [...st.lines].filter((l) => l.balance != null && l.date).sort((a, b) => a.date.localeCompare(b.date) || a.row - b.row)[0];
      if (first && first.date >= start) {
        const bf = r2(first.balance - first.cr + first.dr), bfDate = addDays(first.date, -1);
        await t.q('update acc_daily_banks set bf_balance = $2, bf_date = $3 where id = $1', [db.id, bf, bfDate]);
        db.bf_balance = bf; db.bf_date = bfDate;
      }
    }
    if (db) {
      const days = {};
      for (const l of lines) { const d = (days[l.date] ||= { cr: 0, dr: 0 }); d.cr = r2(d.cr + l.cr); d.dr = r2(d.dr + l.dr); }
      for (const [day, v] of Object.entries(days)) {
        const have = await t.q('select id, receipts, payments, entered_by, remarks from acc_daily_entries where book = $1 and bank = $2 and entry_date = $3 order by id', [book, B.daily, day]);
        const manual = have.filter((h) => h.entered_by !== 'Auto from bank statement');
        const sc = r2(have.reduce((a, h) => a + Number(h.receipts || 0), 0)), sd = r2(have.reduce((a, h) => a + Number(h.payments || 0), 0));
        if (manual.length && (sc !== v.cr || sd !== v.dr)) {
          // The statement is the bank's own record: a typed or Tally day total that differs is set to the statement's,
          // keeping what was typed in the remark. Any other rows of that day are emptied (kept, with a note), so the day adds up once.
          const keep = have.find((h) => h.entered_by === 'Auto from bank statement') || have[0];
          const was = manual.map((h) => `${h.entered_by || 'typed'}: receipts ${Number(h.receipts || 0)}, payments ${Number(h.payments || 0)}`).join('; ');
          if (apply) {
            await t.q("update acc_daily_entries set receipts = $2, payments = $3, entered_by = 'Auto from bank statement', remarks = $4, updated_by = $5, updated_at = now() where id = $1",
              [keep.id, v.cr || null, v.dr || null, `${st.file}. Set from the statement on ${fmtD(runDate)}; was ${was}.`.slice(0, 500), userId]);
            for (const h of have) if (h.id !== keep.id) await t.q('update acc_daily_entries set receipts = null, payments = null, remarks = $2, updated_by = $3, updated_at = now() where id = $1',
              [h.id, `Emptied on ${fmtD(runDate)}: the day's total is now the statement's (row ${keep.id}). Was receipts ${Number(h.receipts || 0)}, payments ${Number(h.payments || 0)}.`.slice(0, 500), userId]);
          }
          out.daily++; out.dailyCorrected = (out.dailyCorrected || 0) + 1;
          continue;
        }
        if (manual.length) continue;
        const auto = have[0];
        if (auto && r2(auto.receipts || 0) === v.cr && r2(auto.payments || 0) === v.dr) continue;
        if (apply) {
          if (auto) await t.q('update acc_daily_entries set receipts = $2, payments = $3, remarks = $4, updated_by = $5, updated_at = now() where id = $1', [auto.id, v.cr || null, v.dr || null, st.file, userId]);
          else await insert(t, 'acc_daily_entries', { book, entry_date: day, bank: B.daily, receipts: v.cr || null, payments: v.dr || null, remarks: st.file, entered_by: 'Auto from bank statement', imported: false, created_by: userId });
        }
        out.daily++;
      }
      // Balance per bank, as the statement shows it at the end of each day
      for (const [day, bal] of Object.entries(st.closing)) {
        if (day < start || day > runDate) continue;
        if (apply) await t.q('insert into acc_bank_stated (daily_bank_id, on_date, balance, created_by) values ($1, $2, $3, $4) on conflict (daily_bank_id, on_date) do update set balance = excluded.balance', [db.id, day, bal, userId]);
      }
    }
  }

  // ERP rows not on their own bank's statement: on another bank's statement means booked under the wrong bank.
  for (const p of pendingWrong) {
    const other = Object.values(byBank).find((s) => s.bank.key !== p.bank.key && s.lines.some((l) => (p.side === 'receipt' ? l.cr : l.dr) === r2(p.r.amount) && Math.abs(dayDiff(l.date, p.r.date)) <= 3));
    const where = `${p.side === 'receipt' ? 'Receipts' : 'Payments Out'} ${p.r.raw.ref_id || '#' + p.r.id}`;
    if (other) diff({ what: 'Booked under the wrong bank', bank: other.bank.ledger, date: p.r.date, amount: p.r.amount, description: p.r.raw.description || '', where: `${where} says ${p.bank.ledger}`, todo: `Change Bank Account to ${other.bank.ledger}.` });
    else diff({ what: 'In the ERP, not on the bank statement', bank: p.bank.ledger, date: p.r.date, amount: p.r.amount, description: p.r.raw.description || '', where, todo: p.side === 'receipt' ? 'Check the entry. If the money never came, set Cheque Status to "Not found on statement".' : 'Check the entry against the bank.' });
  }
  // Receipts the check added that still have no head (whichever run added them): the team tags these.
  const untagged = await t.q(`select ref_id, txn_date, bank, amount, description from acc_receipts where book = $1 and source like 'Bank statement auto%' and coalesce(head, '') = '' and coalesce(cheque_status, '') <> 'Bounced' and txn_date >= $2 order by txn_date, ref_id`, [book, start]);
  out.tagging = untagged.map((r) => ({ what: 'Flat not found', bank: r.bank, date: iso(r.txn_date), amount: Number(r.amount), description: r.description, where: `Receipts ${r.ref_id}`, todo: 'Find the flat and fill head, flat, payer.' }));
  // Comparing books with the statements: what the statement has and the books do not is a difference, not a row to add.
  if (opts.compare) {
    const own = /PRIME REALTORS.{0,3}PRIME REALTORS|XX0?(700|501|800|111|131|171|141)\b|0*9287[0-9]{8}|0*14666370000[0-9]{4}|99907178678650|99909949089046|FUNDS TRF|SWEEP/i;
    for (const r of out.addedRows) diff({ what: r.side === 'receipt' ? 'On the bank statement, not in the books (money in)' : 'On the bank statement, not in the books (money out)', bank: r.bank, date: r.date, amount: r.amount,
      description: r.description, where: own.test(r.description || '') ? 'Transfer between own accounts' : (r.unit ? 'Flat ' + r.unit : ''), todo: own.test(r.description || '') ? 'Enter the transfer (Contra voucher in Tally).' : 'Enter it in the books, or explain it.' });
    out.differences = out.differences.filter((d) => d.what !== 'Daily Bank Balance differs from the statement' && d.what !== 'Flat not booked in the ERP')
      .map((d) => (d.what === 'In the ERP, not on the bank statement' ? { ...d, what: 'In the books, not on the bank statement', todo: 'Check the entry against the bank: wrong amount, wrong bank, or not banked.' } : d));
  }
  for (const p of parsed.filter((x) => x.error)) diff({ what: 'Statement file not read', bank: p.bank?.ledger || '', date: '', amount: null, description: p.error, where: p.file, todo: 'Fix the file and upload it again.' });
  return out;
}

async function insert(t, table, row) {
  const cols = Object.keys(row).filter((k) => row[k] !== undefined);
  await t.q(`insert into ${table} (${cols.join(', ')}) values (${cols.map((c, i) => '$' + (i + 1)).join(', ')})`, cols.map((c) => row[c]));
}

module.exports = { BANKS, ASPIRE, bankFor, parseFile, parseDate, refNorm, match, run, isReturn };
