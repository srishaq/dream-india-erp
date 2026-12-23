// BOQs and project cost, for Dream Signature: every BOQ in one place (structure from Strubuild, MEP from the MEP
// consultant, finishes from the architect once it comes), next to the contractor work orders and what has been
// ordered, billed and paid, so Management sees what the project costs all together (Rafi Sir, 23 Dec 2026).
//   GET /api/me?boq=1              → summary of every package
//   GET /api/me?boq=1&trade=hvac   → the items of one MEP BOQ
// Money, so Purchase, Accounts and Management only (the same people as contractor bills); site logins get 403.
const auth = require('./auth');
const kv = require('./kv');
const { noStore } = require('./http');
const STRUCT = require('./boq-structure.json');
const MEP = require('./boq-mep.json');

// work-order packages; a work order is tagged with one so it lands on the right BOQ row
const PACKAGES = ['Civil and structure', 'Plumbing', 'Electrical', 'ELV', 'Fire fighting', 'HVAC', 'Lifts', 'Finishes', 'Other'];
const TRADE_PKG = { plumbing: 'Plumbing', electrical: 'Electrical', elv: 'ELV', firefighting: 'Fire fighting', hvac: 'HVAC' };
const r0 = (n) => Math.round(+n || 0);
const live = (b) => b && !['rejected', 'cancelled'].includes(b.status);

function caps(u) {
  if (!auth.can(u, 'purchase')) return null;
  const r = auth.ROLES[u.role] || {};
  const full = u.role === 'admin' || u.role === 'management';
  const team = r.team ? auth.teamAccess(u).purchase : null;
  if (!(full || u.role === 'accounts_head' || team === 'purchase' || team === 'accounts')) return null;
  return { full };
}

// a work order's package: as tagged, else guessed from its scope (Mandal's civil work order predates the tag)
function packageOf(w) {
  if (PACKAGES.includes(w.package)) return w.package;
  const s = `${w.scope || ''} ${w.contractor || ''}`.toLowerCase();
  if (/plumb|phe|drainage|sanitary/.test(s)) return 'Plumbing';
  if (/fire\s*fight|sprinkler|hydrant/.test(s)) return 'Fire fighting';
  if (/\belv\b|fire alarm|cctv|public address/.test(s)) return 'ELV';
  if (/hvac|air.?condition|ventilation/.test(s)) return 'HVAC';
  if (/electric/.test(s)) return 'Electrical';
  if (/\blift|elevator/.test(s)) return 'Lifts';
  if (/tile|flooring|paint|finish|door|window|granite|kitchen/.test(s)) return 'Finishes';
  if (/civil|rcc|structure|mivan|masonry|plaster|mandal/.test(s)) return 'Civil and structure';
  return 'Other';
}
// contract value incl. GST: by stage = area × rate per sq ft; by item = Σ quantity × rate
function woValue(w) {
  const base = w.mode === 'schedule' ? (+w.area || 0) * (+w.sqftRate || 0) : (w.items || []).reduce((a, x) => a + (+x.qty || 0) * (+x.rate || 0), 0);
  return base * (1 + (+w.gstPct || 0) / 100);
}

module.exports = async (req, res) => {
  noStore(res);
  const u = await auth.guard(req, res, 'purchase');
  if (!u) return;
  const can = caps(u);
  if (!can) return res.status(403).json({ error: 'BOQs and project cost are for Purchase, Accounts and Management.', home: auth.publicUser(u).home });
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET only' });
  const q = req.query || {};
  try {
    if (q.trade) {
      const t = MEP.trades.find((x) => x.key === q.trade);
      if (!t) return res.status(404).json({ error: 'No such BOQ.' });
      return res.status(200).json({ trade: t });
    }
    const [orders, wos, bills, meta] = await kv.hgetallMany(['po:orders', 'wo:orders', 'wo:bills', 'po:meta']);

    // ---- structure: Strubuild BOQ (with wastage) at today's BOQ rates, and what Purchase has ordered ----
    const saved = (meta && meta.rates && typeof meta.rates === 'object') ? meta.rates : {};
    const R = { rmc: { ...STRUCT.rates.rmc, ...(saved.rmc || {}) }, steel: { ...STRUCT.rates.steel, ...(saved.steel || {}) }, nsRmc: saved.nsRmc || STRUCT.rates.nsRmc };
    const T = STRUCT.totals;
    const gQty = Object.values(T.grades).reduce((a, x) => a + x, 0), dQty = Object.values(T.dias).reduce((a, x) => a + x, 0);
    const gVal = Object.entries(T.grades).reduce((a, [k, x]) => a + x * (R.rmc[k] || 0), 0);
    const dVal = Object.entries(T.dias).reduce((a, [k, x]) => a + x * (R.steel[k] || 0), 0);
    const ns = (STRUCT.lines || []).find((l) => l.noGradeSplit);
    const nsRmcVal = ns ? ns.rmc * R.nsRmc : 0, nsSteelVal = ns ? ns.steel * (dVal / (dQty || 1)) : 0;
    const spent = {}, paidPo = {};
    for (const o of Object.values(orders || {})) {
      if (!o || !o.order || ['rejected', 'cancelled'].includes(o.status)) continue;
      const m = o.material || 'Others';
      spent[m] = (spent[m] || 0) + (+o.order.amount || 0);
      if (o.status === 'paid') paidPo[m] = (paidPo[m] || 0) + (+(o.bill && o.bill.amount) || +o.order.amount || 0);
    }
    const structure = {
      source: STRUCT.source, version: STRUCT.version, wastage: STRUCT.wastage,
      rmc: { qty: r0(T.rmc), value: r0(gVal + nsRmcVal), ordered: r0(spent.RMC), paid: r0(paidPo.RMC) },
      steel: { qty: Math.round(T.steel * 10) / 10, value: r0(dVal + nsSteelVal), ordered: r0(spent.Steel), paid: r0(paidPo.Steel) },
    };
    const otherPurchases = Object.entries(spent).filter(([m]) => !['RMC', 'Steel'].includes(m)).map(([m, v]) => ({ material: m, ordered: r0(v), paid: r0(paidPo[m]) }));

    // ---- contractor work orders: value, billed, paid ----
    const W = Object.values(wos || {}).filter((w) => w && w.status !== 'rejected').map((w) => {
      const bs = Object.values(bills || {}).filter((b) => b && b.woId === w.id && live(b) && b.kind !== 'release');
      const billed = bs.filter((b) => ['approved', 'paid'].includes(b.status)).reduce((a, b) => a + (+(b.totals && b.totals.gross) || 0) + (+(b.totals && b.totals.gst) || 0), 0);
      const paid = Object.values(bills || {}).filter((b) => b && b.woId === w.id && b.status === 'paid').reduce((a, b) => a + (+(b.payment && b.payment.amount) || 0), 0);
      return { id: w.id, no: w.no, contractor: w.contractor, scope: w.scope, company: w.company, status: w.status, package: packageOf(w), mode: w.mode, value: r0(woValue(w)), billed: r0(billed), paid: r0(paid), gstPct: w.gstPct || 0 };
    });

    // ---- MEP BOQs: quantities only until a contractor's work order prices them ----
    const mep = MEP.trades.map((t) => {
      const ws = W.filter((w) => w.package === TRADE_PKG[t.key]);
      return { key: t.key, name: t.name, rev: t.rev, date: t.date, files: t.files, buildings: t.buildings, count: t.count, rateOnly: t.items.filter((i) => i.qty == null).length, note: t.note || '',
        package: TRADE_PKG[t.key], value: ws.length ? ws.reduce((a, w) => a + w.value, 0) : null, wos: ws.map((w) => w.id) };
    });

    return res.status(200).json({
      me: auth.publicUser(u), can, packages: PACKAGES, structure, otherPurchases, wos: W,
      mep: { source: MEP.source, folder: MEP.folder, version: MEP.version, trades: mep },
      finishes: { status: 'awaited', from: 'Architect (Xarworkshop)', note: 'Finishes BOQ (tiles, doors, windows, paint, CP and sanitary fittings, kitchen, lobbies) to come from the architect.' },
    });
  } catch (e) {
    console.error('boq', e);
    return res.status(500).json({ error: 'Could not load the BOQs. Try again in a moment.' });
  }
};
module.exports.PACKAGES = PACKAGES;
module.exports.packageOf = packageOf;
