// Inter-company transfers (Rafi Sir, 8 Dec 2026): money between the group's companies, from the bank registers of each
// company's books (Receipts and Payments Out, which the bank statements fill every day), so the figures are always as
// fresh as the last statement.
//   Prime Realtors (Dream Signature's books)  <->  Dream India Builders (Dream Aspire's and Dream Legacy's books)
//   Prime Realtors  <->  Dream India Apex        (Apex keeps no books in the ERP: Prime's side only)
//   Dream India Builders  <->  Dream India Apex  (Dream India Builders' side only)
// and the other group companies seen in the registers (Dream Santorini Resorts, Dream India Realty Venture, ...).
// A row belongs to a company when its head, payee / payer or the bank's narration names it (the book's own company
// is never its own counterparty). Bounced cheques and their returns are left out.
// For each pair: what A sent B, what B sent back, and the balance (B owes A). Prime <-> Dream India Builders appears in
// both companies' books, so each side is shown and the entries are matched (same amount, within 5 days).
const db = require('./db');

const SELF = { signature: 'PRIME', aspire: 'DIB', legacy: 'DIB' };
const CO = {
  PRIME: { name: 'Prime Realtors', short: 'Prime', re: /prime\s*realtors?/i, books: ['signature'] },
  DIB: { name: 'Dream India Builders', short: 'Dream India Builders', re: /dream\s*india\s*builders(?!\s*(and|&)\s*dev)/i, books: ['aspire', 'legacy'] },
  APEX: { name: 'Dream India Apex', short: 'Apex', re: /dream\s*india\s*apex/i, books: [] }, // not "Apex Business Solutions", a vendor
  DIRV: { name: 'Dream India Realty Venture LLP', short: 'Realty Venture LLP', re: /dream\s*india\s*realty\s*venture/i, books: [] },
  SANT: { name: 'Dream Santorini Resorts LLP', short: 'Santorini', re: /santorini/i, books: [] },
  LEGDEV: { name: 'Dream India Legacy Developers Pvt Ltd', short: 'Legacy Developers', re: /dream\s*india\s*legacy\s*dev|dream\s*india\s*legacy(?!\s*goregaon)/i, books: [] },
  DIBD: { name: 'Dream India Builders and Developers Pvt Ltd', short: 'Builders & Developers', re: /dream\s*india\s*builders\s*(and|&)\s*dev/i, books: [] },
};
const ORDER = ['DIBD', 'PRIME', 'DIB', 'APEX', 'DIRV', 'SANT', 'LEGDEV']; // DIBD before DIB, so the longer name wins
// the three pairs asked for first, then the rest as they turn up
const MAIN = [['PRIME', 'DIB'], ['PRIME', 'APEX'], ['DIB', 'APEX']];

const r2 = (x) => Math.round(x * 100) / 100;
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10));

function counterparty(row, book) {
  for (const f of ['head', 'payee', 'payer_name', 'description']) {
    const v = String(row[f] || '');
    if (!v) continue;
    for (const k of ORDER) if (k !== SELF[book] && CO[k].re.test(v)) return { co: k, via: f };
  }
  return null;
}
// a bill or expense paid for the other company (card, salary, marketing, challans...), else a transfer of funds
const kindOf = (row) => (/\bexp\b|expense|salary|\bpos\b|marketing|google|\bbill|challan|advance|charges|housekeeping|billdk|epay/i.test(String(row.description || '')) ? 'Paid on its behalf' : 'Bank transfer');

// every inter-company row in every book
async function rows() {
  const rc = await db.q(`select id, book, ref_id, txn_date, bank, description, reference, amount, head, payer_name, remark, source from acc_receipts
      where coalesce(cheque_status, '') not ilike 'bounc%' and amount > 0`);
  const py = await db.q(`select id, book, ref_id, txn_date, bank, description, reference, amount, head, payee, remark, source from acc_payments
      where bounce_of is null and amount > 0`);
  const out = [];
  for (const [list, dir] of [[rc, 'in'], [py, 'out']]) {
    for (const r of list) {
      const self = SELF[r.book]; if (!self) continue;
      const c = counterparty(r, r.book); if (!c) continue;
      // in a company's books: out = it sent the money to c; in = c sent it the money
      const from = dir === 'out' ? self : c.co, to = dir === 'out' ? c.co : self;
      out.push({ id: `${dir === 'in' ? 'r' : 'p'}${r.id}`, book: r.book, ref: r.ref_id, date: iso(r.txn_date), bank: r.bank, description: r.description || '', head: r.head || '',
        party: (dir === 'in' ? r.payer_name : r.payee) || '', amount: r2(Number(r.amount)), dir, from, to, via: c.via, kind: dir === 'out' ? kindOf(r) : 'Bank transfer', remark: r.remark || '' });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
}

const pairKey = (a, b) => [a, b].join('|');
const fy = (d) => { const y = +d.slice(0, 4), m = +d.slice(5, 7); const s = m >= 4 ? y : y - 1; return `FY ${s}-${String((s + 1) % 100).padStart(2, '0')}`; };

// Match one company's record of a transfer with the other's: same direction, same amount, dates within 5 days.
function match(sideA, sideB) {
  const used = new Set(), pairs = new Map();
  for (const a of sideA) {
    let best = null;
    for (const b of sideB) {
      if (used.has(b.id) || b.from !== a.from || Math.abs(b.amount - a.amount) > 1) continue;
      const gap = Math.abs(Date.parse(b.date) - Date.parse(a.date)) / 864e5;
      if (gap <= 5 && (!best || gap < best.gap)) best = { b, gap };
    }
    if (best) { used.add(best.b.id); pairs.set(a.id, best.b.id); pairs.set(best.b.id, a.id); }
  }
  return pairs;
}

// One pair seen from one company's books: totals, by financial year and month, and the ledger with a running balance
// (positive = the second company owes the first).
function side(list, a, b) {
  let bal = 0;
  const ledger = list.map((x) => { const sent = x.from === a ? x.amount : 0, back = x.from === b ? x.amount : 0; bal = r2(bal + sent - back); return { ...x, sent, back, balance: bal }; });
  const tot = (k) => r2(ledger.reduce((s, x) => s + x[k], 0));
  const group = (fn) => { const m = new Map(); for (const x of ledger) { const k = fn(x.date); const g = m.get(k) || { key: k, sent: 0, back: 0, n: 0 }; g.sent = r2(g.sent + x.sent); g.back = r2(g.back + x.back); g.n++; m.set(k, g); } let run = 0; return [...m.values()].map((g) => { run = r2(run + g.sent - g.back); return { ...g, net: r2(g.sent - g.back), balance: run }; }); };
  const byKind = {}; for (const x of ledger) if (x.sent) byKind[x.kind] = r2((byKind[x.kind] || 0) + x.sent);
  return { sent: tot('sent'), back: tot('back'), balance: r2(tot('sent') - tot('back')), n: ledger.length, first: ledger[0] ? ledger[0].date : null, last: ledger.length ? ledger[ledger.length - 1].date : null,
    byFy: group(fy), byMonth: group((d) => d.slice(0, 7)), byKind, ledger };
}

async function model() {
  const all = await rows();
  // the date each book's bank registers run to (what "as of" means)
  const upto = Object.fromEntries((await db.q(`select book, max(txn_date) as d from (select book, txn_date from acc_receipts union all select book, txn_date from acc_payments) x where txn_date <= current_date group by book`)).map((r) => [r.book, iso(r.d)]));
  const seen = new Map();
  for (const x of all) { const k = MAIN.find(([p, q]) => (x.from === p && x.to === q) || (x.from === q && x.to === p)); const key = k ? pairKey(...k) : pairKey(...[x.from, x.to].sort((p, q) => (CO[q].books.length - CO[p].books.length) || (ORDER.indexOf(p) - ORDER.indexOf(q)))); /* the company with books in the ERP first */ if (!seen.has(key)) seen.set(key, []); seen.get(key).push(x); }
  const keys = [...MAIN.map((p) => pairKey(...p)), ...[...seen.keys()].filter((k) => !MAIN.some((p) => pairKey(...p) === k))];
  const pairs = keys.map((key) => {
    const [a, b] = key.split('|'), list = seen.get(key) || [];
    const booksOf = (co) => CO[co].books;
    const inA = list.filter((x) => booksOf(a).includes(x.book)), inB = list.filter((x) => booksOf(b).includes(x.book));
    const p = { key, a, b, aName: CO[a].name, bName: CO[b].name, main: MAIN.some((m) => pairKey(...m) === key),
      sides: [] };
    if (inA.length || booksOf(a).length) p.sides.push({ books: CO[a].name, ...side(inA, a, b) });
    if (inB.length || booksOf(b).length) p.sides.push({ books: CO[b].name, ...side(inB, a, b) });
    // both companies keep books in the ERP: match the two records of each transfer
    if (booksOf(a).length && booksOf(b).length) {
      const m = match(inA, inB);
      for (const s of p.sides) for (const x of s.ledger) { x.matched = m.has(x.id); }
      const only = (lst) => lst.filter((x) => !m.has(x.id));
      const sum = (lst) => r2(lst.reduce((s, x) => s + x.amount, 0));
      p.recon = { matched: m.size / 2, onlyA: only(inA).length, onlyAAmt: sum(only(inA)), onlyB: only(inB).length, onlyBAmt: sum(only(inB)),
        diff: p.sides.length === 2 ? r2(p.sides[0].balance - p.sides[1].balance) : 0 };
    }
    return p;
  }).filter((p) => p.main || p.sides.some((s) => s.n));
  return { at: new Date().toISOString(), upto, companies: Object.fromEntries(Object.entries(CO).map(([k, v]) => [k, { name: v.name, short: v.short, inErp: v.books.length > 0 }])), pairs };
}

module.exports = { model, rows, counterparty, kindOf, match, side, CO };
