// The "Sync with ERP" button in TallyPrime (lib/tally-tdl.js), with the Tally link key in the URL (?key=…):
// GET  ?what=feed                          the ERP's entries Tally does not have yet, as plain XML
// POST ?what=daybook&from=…&to=…  (XML)    Tally's vouchers of the period: the ERP lined up with them
// POST ?what=ack  (XML)                    which entries Tally made into vouchers
// The add-on file is public/tally/DreamIndia-ERP.tdl; the Tally link page puts the key in, in the browser.
const TF = require('../lib/tally-feed');
const T = require('../lib/tally-tdl');
const { today } = require('../lib/demands');
const { route, fail } = require('../lib/http');

// the body as Tally posts it (text/xml, or whatever it calls it): the raw text
async function raw(req) {
  let b; try { b = req.body; } catch { b = undefined; } // a body its Content-Type does not fit: read it as it came
  if (b === undefined && req.readableEnded) return '';
  if (typeof b === 'string') return b;
  if (Buffer.isBuffer(b)) return b.toString('utf8');
  if (b && typeof b === 'object' && Object.keys(b).length) return Object.entries(b).map(([k, v]) => k + (v ? '=' + v : '')).join('&'); // read as a form
  return new Promise((ok) => { let s = ''; req.on('data', (c) => { s += c; if (s.length > 20e6) req.destroy(); }); req.on('end', () => ok(s)); req.on('error', () => ok(s)); });
}
const xmlOut = (res, s) => { res.setHeader('Content-Type', 'text/xml; charset=utf-8'); return res.end(s); };
// Tally's own reply format: <STATUS>1</STATUS> in the header is success (TallyPrime's HTTP Post action reads it)
const answer = (o) => `<ENVELOPE><HEADER><VERSION>1</VERSION><STATUS>${o.status === 'ok' ? 1 : 0}</STATUS></HEADER><BODY><DATA><RESPONSE>${Object.entries(o).map(([k, v]) => `<${k.toUpperCase()}>${String(typeof v === 'object' ? JSON.stringify(v) : v).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</${k.toUpperCase()}>`).join('')}</RESPONSE></DATA></BODY></ENVELOPE>`;

module.exports = route({
  GET: async (req, res) => {
    const q = req.query || {};
    if (q.what === 'addon') { // the one-time download made on the Tally link page (no key in the address)
      const m = await require('../lib/db').one('select info from job_marks where key = $1', ['tally-addon:' + String(q.t || '')]);
      await require('../lib/db').q('delete from job_marks where key = $1', ['tally-addon:' + String(q.t || '')]);
      if (!m || !m.info || !(m.info.until > Date.now())) throw fail(410, 'This download link has expired or was used. Make a new one on the Tally link page.');
      q.key = m.info.k;
    }
    if (!(await TF.check(q.key))) throw fail(401, 'Wrong or missing key.');
    if (q.what === 'feed') {
      // the add-on only creates vouchers: an entry it has fetched once is not sent again (even if Tally's confirmation
      // never came back), so Tally never gets it twice; ones changed after that are left for the accounts team (Tally link page)
      const raw0 = (await TF.rows({})).filter((v) => !v.tally_at && !v.tally_pulled_at);
      const list = await T.ledgerFor(TF.mapped(raw0, (await TF.settings()).ledgerMap));
      // bills entered in the ERP (and PDC invoices once released), as Purchase vouchers, when Tally has every ledger
      const BT = require('../lib/bill-tally');
      await BT.fromPdc().catch(() => null);
      const bills = Number(q.v) >= 2 ? (await BT.pending().catch(() => [])).filter((b) => !b.hold) : []; // only the add-on of 10 Dec 2026 on makes bills
      await TF.notePull(list.length + bills.length, raw0);
      await BT.markPulled(bills);
      return xmlOut(res, T.feedXml(list).replace(/<\/ENVELOPE>$/, BT.feedXml(bills) + '</ENVELOPE>'));
    }
    if (q.what === 'tdl' || q.what === 'addon') {
      // the add-on file with this key in it, as a download (the Tally link page's button does the same in the browser)
      const base = `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
      const t = await (await fetch(base + '/tally/DreamIndia-ERP.tdl', { cache: 'no-store' })).text();
      if (!/DIERP Sync/.test(t)) throw fail(500, 'The add-on file could not be read.');
      const d = new Date(Date.now() + 5.5 * 3600e3), fy = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
      const f = t.replace(/__KEY__/g, String(q.key)).replace(/__BASE__/g, base).replace(/__COMPANY__/g, (await TF.settings()).company || '')
        .replace(/__MADE__/g, d.toISOString().slice(0, 10)).replace(/__FROM__/g, `1-Apr-${fy}`);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', 'attachment; filename="DreamIndia-ERP.tdl"');
      res.setHeader('Cache-Control', 'no-store');
      return res.end(f);
    }
    throw fail(400, 'Unknown request.');
  },
  POST: async (req, res) => {
    const q = req.query || {};
    // every post from Tally is logged on arrival (what, how it is labelled), so a sync that never lands shows why
    if (await TF.check(q.key)) await TF.noteCall({ what: q.what, arrived: true, type: String(req.headers['content-type'] || '(none)').slice(0, 60), length: req.headers['content-length'] || null }).catch(() => null);
    if (!(await TF.check(q.key))) { await TF.noteCall({ what: q.what, error: 'wrong or missing key' }).catch(() => null); throw fail(401, 'Wrong or missing key.'); }
    const body = await raw(req);
    const note = (extra) => TF.noteCall({ what: q.what, bytes: body.length, type: String(req.headers['content-type'] || '').slice(0, 60), head: body.slice(0, 120), ...extra }).catch(() => null);
    try { return await post(q, body, res, note); } catch (e) { await note({ error: String(e.message || e).slice(0, 300) }); throw e; }
  },
});
async function post(q, body, res, note) {
  {
    if (q.what === 'daybook') {
      const cap = await T.captureLedgers(body).catch((e) => ({ error: e.message })); // Tally's own ledger names, every time
      await note({ ledgers: cap });
      const from = T.dateOf(q.from), to = T.dateOf(q.to);
      if (!from || !to || from > to) throw fail(400, 'The period is missing.');
      // the ERP is the master from the start date: only Tally's vouchers dated before it line the ERP up
      const start = (await TF.settings()).start;
      let upto = to > today() ? today() : to;
      if (start) { const d = new Date(start + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); const before = d.toISOString().slice(0, 10); if (before < upto) upto = before; }
      if (from > upto) { await note({ ok: true, note: 'nothing before the start date' }); return xmlOut(res, answer({ status: 'ok', vouchers: 0, note: 'Nothing before the start date in this period.' })); }
      const r = await T.syncDaybook(body, { from, to: upto }, upto);
      // the ERP's bank receipts found in Tally may now match buyers' receipts
      await require('../lib/cheque-match').run({ trigger: 'tally' }).catch(() => null);
      await note({ ok: true, vouchers: r.vouchers, skipped: r.skipped });
      return xmlOut(res, answer({ status: 'ok', vouchers: r.vouchers, receipts: r.receipts || {}, payments: r.payments || {} }));
    }
    if (q.what === 'ack') {
      const r = await TF.ack(T.parseAck(body));
      await note({ ok: true, imported: r.imported, failed: r.failed });
      return xmlOut(res, answer({ status: 'ok', imported: r.imported, failed: r.failed }));
    }
    throw fail(400, 'Unknown request.');
  }
}
