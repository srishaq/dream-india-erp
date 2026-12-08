// Inter-company transfers (lib/intercompany.js). Accounts (accounts.view) with both companies' projects; worked out
// afresh from the bank registers, so it moves with every day's statements.
// GET ?           every pair: sent, sent back, balance, by year and month, and the ledgers
// GET ?xlsx=1     the same as an Excel workbook (a summary sheet and one ledger sheet per pair and side)
const auth = require('../lib/auth');
const db = require('../lib/db');
const IC = require('../lib/intercompany');
const { has } = require('../lib/roles');
const { route, fail } = require('../lib/http');

let cache = { at: 0, m: null };
const TTL_MS = 60 * 1000;

module.exports = route({
  GET: async (req, res) => {
    const u = await auth.guard(req, res, null); if (!u) return;
    if (!has(u, 'accounts.view')) throw fail(403, 'Your role does not allow this.');
    // it shows Prime Realtors' and Dream India Builders' money side by side: a login needs both companies' projects
    const ids = (await db.q("select id from projects where code in ('SIGNATURE', 'ASPIRE')")).map((r) => r.id);
    if (u.role !== 'admin' && !ids.every((id) => u.projects.includes(id))) throw fail(403, 'This needs access to both Dream Signature and Dream Aspire.');
    const q = req.query || {};
    if (q.refresh === '1' || !cache.m || Date.now() - cache.at > TTL_MS) cache = { at: Date.now(), m: await IC.model() };
    const M = cache.m;
    if (q.xlsx) {
      const sheets = [{ name: 'Summary', rows: [['Pair', 'As per the books of', 'Sent by first', 'Sent back by second', 'Balance (second owes first)', 'Entries', 'First', 'Last']], widths: [52, 26, 18, 18, 22, 9, 12, 12] }];
      for (const p of M.pairs) for (const s of p.sides) sheets[0].rows.push([`${p.aName} → ${p.bName}`, s.books, s.sent, s.back, s.balance, s.n, s.first || '', s.last || '']);
      sheets[0].rows.push([], [`Bank registers up to: ${Object.entries(M.upto).map(([b, d]) => `${b} ${d}`).join(', ')}`]);
      const used = new Set();
      for (const p of M.pairs) for (const s of p.sides) {
        if (!s.n) continue;
        let name = `${M.companies[p.a].short}-${M.companies[p.b].short} (${s.books === p.aName ? M.companies[p.a].short : M.companies[p.b].short})`.replace(/[\\/?*[\]:]/g, '').slice(0, 31);
        while (used.has(name)) name = name.slice(0, 29) + '~' + used.size; used.add(name);
        sheets.push({ name, widths: [11, 14, 24, 50, 26, 26, 16, 16, 16, 10],
          rows: [['Date', 'Ref', 'Bank', 'Narration', 'Head', 'Payee / payer', `${M.companies[p.a].short} → ${M.companies[p.b].short}`, `${M.companies[p.b].short} → ${M.companies[p.a].short}`, 'Balance', 'Kind', ...(p.recon ? ['In both books'] : [])],
            ...s.ledger.map((x) => [x.date, x.ref, x.bank, x.description, x.head, x.party, x.sent || '', x.back || '', x.balance, x.kind, ...(p.recon ? [x.matched ? 'Yes' : 'No'] : [])])] });
      }
      const name = `Inter-company transfers ${new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10)}.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
      return res.end(require('../lib/xlsx-write').write(sheets));
    }
    return res.json(M);
  },
});
