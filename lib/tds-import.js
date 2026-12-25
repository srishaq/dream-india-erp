// TDS Tracker from Excel (Rafi Sir with Accounts, 25 Dec 2026: the tracker could only be exported). The accounts
// team's TDS sheet, or the ERP's own export filled in: the heading row is found by its names (Unit / Flat and TDS),
// in any order. A row already in the tracker (same flat and TDS amount, with the same challan no. or the same date)
// is not added twice. Each row goes through the same checks as one typed in (flat in Wing-Number format, amounts).
const db = require('./db');
const books_ = require('./book');
const acc = require('./accounts');
const { REGISTERS } = require('./acc-schema');

const T = (v) => (v == null ? '' : String(v).trim());
const H = (s) => T(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const N = (v) => { if (v == null || v === '') return null; const x = Number(String(v).replace(/[₹,\s]/g, '')); return Number.isFinite(x) ? Math.round(x * 100) / 100 : null; };
function D(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + v * 864e5).toISOString().slice(0, 10);
  const s = T(v); if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const M = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  let m = /^(\d{1,2})[./ -]([a-z]{3})[a-z]*[./ -](\d{2,4})$/i.exec(s);
  if (m && M[m[2].toLowerCase()]) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${String(M[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/.exec(s);
  return m ? `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}
// ERP column → the headings that mean it (first match wins; more exact names first)
const COLS = {
  paid_on: ['tds paid on', 'paid on', 'date of payment', 'payment date', 'date of deposit', 'deposit date', 'challan date', 'date'],
  unit_no: ['unit no', 'unit', 'flat no', 'flat'],
  customer: ['customer name', 'customer', 'client name', 'client', 'buyer name', 'buyer', 'name of deductor', 'deductor name', 'name'],
  pan: ['pan of deductor', 'deductor pan', 'buyer pan', 'pan'],
  demand: ['demand instalment', 'demand', 'instalment', 'installment', 'stage'],
  demand_amount: ['demand amount', 'demand amt', 'total transaction amount', 'transaction amount'],
  tds_amount: ['tds amount', 'tds amt', 'tds paid', 'tds'],
  challan_no: ['challan acknowledgement no', 'acknowledgement no', 'acknowledgement', 'ack no', 'challan no', 'challan'],
  paid_from: ['paid from bank', 'paid from'],
  form16b: ['form 16b received', 'form16b received', 'form 16b', 'form16b'],
  cert_no: ['form 16b certificate no', 'tds certificate number', 'certificate number', 'certificate no', 'cert no'],
  cert_date: ['certificate date', 'cert date'],
  cert_link: ['form 16b certificate link', 'certificate link', 'link'],
  remark: ['remark', 'remarks', 'note'],
};

function parse(sheets) {
  const rows = [], problems = [];
  for (const sh of sheets) {
    // the heading row: a flat column, or (the portal's statement) the buyer's PAN / name, and a TDS column
    const hi = sh.rows.findIndex((r) => { const h = (r || []).map(H); return h.some((x) => /^(unit|flat|pan|name of deductor)/.test(x)) && h.some((x) => /^(tds|total tds)/.test(x)); });
    if (hi < 0) continue;
    const head = sh.rows[hi].map(H), used = new Set(), col = {};
    for (const [k, names] of Object.entries(COLS)) {
      for (const n of names) { const i = head.findIndex((h, j) => !used.has(j) && (h === n || (n.length > 3 && h.startsWith(n)))); if (i >= 0) { col[k] = i; used.add(i); break; } }
    }
    if (col.tds_amount == null) { const t = head.findIndex((h) => /^total tds/.test(h)); if (t >= 0) col.tds_amount = t; }
    if ((col.unit_no == null && col.pan == null && col.customer == null) || col.tds_amount == null) { problems.push(`${sh.name}: no Unit / Flat (or buyer PAN) or TDS Amount heading`); continue; }
    for (let i = hi + 1; i < sh.rows.length; i++) {
      const r = sh.rows[i] || [], g = (k) => (col[k] != null ? r[col[k]] : null);
      if (!T(g('unit_no')) && !T(g('pan')) && N(g('tds_amount')) == null) continue; // blank line
      const x = { paid_on: D(g('paid_on')), unit_no: T(g('unit_no')), customer: T(g('customer')) || null, demand: T(g('demand')) || null, demand_amount: N(g('demand_amount')),
        tds_amount: N(g('tds_amount')), challan_no: T(g('challan_no')) || null, paid_from: T(g('paid_from')) || null, cert_no: T(g('cert_no')) || null, cert_date: D(g('cert_date')),
        cert_link: T(g('cert_link')) || null, remark: T(g('remark')) || null, pan: T(g('pan')).toUpperCase() || null };
      const f = H(g('form16b')); x.form16b = /^(y|yes|received|done)/.test(f) ? 'Yes' : /^(n|no|pending)/.test(f) ? 'No' : null;
      if (/total/i.test(x.unit_no)) continue;
      { const m = /^(?:DI-?)?\s*([A-Za-z])\s*[-/ ]?\s*(\d{3,4})\b/.exec(x.unit_no); if (m) x.unit_no = `${m[1].toUpperCase()}-${m[2]}`; } // B 2002, b2002, A-1001 Name
      const line = `${sh.name} row ${i + 1}`;
      if (!x.unit_no && !x.pan && !x.customer) { problems.push(`${line}: no flat`); continue; }
      if (!(x.tds_amount > 0)) { problems.push(`${line} (${x.unit_no}): no TDS amount`); continue; }
      if (!x.paid_on) { problems.push(`${line} (${x.unit_no}): no date paid`); continue; }
      rows.push({ line, x });
    }
  }
  return { rows, problems };
}

// No flat column (the portal's Annual Tax Statement lists the buyer, not the flat): the flat is found from the buyer's
// PAN on the booking, else from the buyer's name; a buyer with more than one flat, or none, is listed for Accounts.
async function flatFor(rows, problems) {
  const need = rows.filter((r) => !r.x.unit_no); if (!need.length) return rows;
  const code = require('./book').code();
  const B = await db.q(`select u.unit_no, y.name, upper(coalesce(y.pan, '')) as pan from bookings b join units u on u.id = b.unit_id join projects p on p.id = u.project_id
      join booking_applicants ap on ap.booking_id = b.id join buyers y on y.id = ap.buyer_id where p.code = $1 and b.status in ('active', 'pending')`, [code]);
  const nm = (s) => String(s || '').toUpperCase().replace(/\b(MR|MRS|MS|MOHD|MOHAMMAD|MOHAMMED|MD)\b\.?/g, '').replace(/[^A-Z]/g, '');
  const out = [];
  for (const r of rows) {
    if (r.x.unit_no) { out.push(r); continue; }
    let hit = r.x.pan ? [...new Set(B.filter((b) => b.pan && b.pan === r.x.pan).map((b) => b.unit_no))] : [];
    if (!hit.length && r.x.customer) hit = [...new Set(B.filter((b) => nm(b.name) && nm(b.name) === nm(r.x.customer)).map((b) => b.unit_no))];
    if (hit.length === 1) { r.x.unit_no = hit[0]; r.x.remark = [r.x.remark, `flat found by the buyer's ${r.x.pan && B.some((b) => b.pan === r.x.pan) ? 'PAN' : 'name'}`].filter(Boolean).join('; '); out.push(r); }
    else problems.push(`${r.line} (${r.x.customer || ''} ${r.x.pan || ''}): ${hit.length ? 'the buyer has ' + hit.length + ' flats (' + hit.join(', ') + '): enter this one by hand' : 'no booking found with this PAN or name'}`);
  }
  return out;
}

async function plan(sheets) {
  const parsed = parse(sheets), problems = parsed.problems;
  const rows = await flatFor(parsed.rows, problems);
  const have = await db.q('select unit_no, tds_amount, challan_no, paid_on from acc_tds_entries where book = $1', [books_.cur()]);
  const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10));
  const ch = (s) => String(s || '').replace(/\s/g, '').toUpperCase();
  const ok = [], seen = new Set(); let already = 0;
  for (const r of rows) {
    let data;
    try { const { pan, ...x } = r.x; data = await acc.cleanRow('tds', x); } catch (e) { problems.push(`${r.line} (${r.x.unit_no}): ${e.message}`); continue; }
    const k = `${data.unit_no}|${data.tds_amount}|${ch(data.challan_no) || data.paid_on}`;
    const dup = seen.has(k) || have.some((h) => h.unit_no === data.unit_no && Math.abs(Number(h.tds_amount) - data.tds_amount) <= 1
      && ((data.challan_no && ch(h.challan_no) === ch(data.challan_no)) || iso(h.paid_on) === data.paid_on));
    if (dup) { already++; continue; }
    seen.add(k); ok.push(data);
  }
  return { rows: ok, already, problems, summary: { rows: ok.length, amount: Math.round(ok.reduce((a, d) => a + d.tds_amount, 0) * 100) / 100, flats: new Set(ok.map((d) => d.unit_no)).size } };
}

async function run(t, userId, p) {
  const reg = REGISTERS.tds;
  for (const d of p.rows) {
    const ref = await acc.nextRef(t, reg);
    const cols = { ...d, source: d.source || 'TDS tracker (Excel)', book: books_.cur(), ref_id: ref, created_by: userId };
    const keys = Object.keys(cols).filter((k) => cols[k] !== undefined);
    await t.q(`insert into acc_tds_entries (${keys.join(', ')}) values (${keys.map((_, i) => '$' + (i + 1)).join(', ')})`, keys.map((k) => cols[k]));
  }
  return p.rows.length;
}

module.exports = { plan, run, parse };
