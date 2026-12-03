// The feasibility's month-by-month cash flow, shown by quarter (Rafi Sir, 3 Dec 2026). The project starts on day one
// (land, permissions, rent to the families moved out); sales and collections start at launch (RERA registration). What
// sells in each quarter (the sales plan) is collected stage by stage on the payment plan, as the building reaches each
// stage. Costs fall when they are really paid: land at the start, premiums at each approval, rent from vacating to
// rehab possession, construction along the building's progress, marketing at launch and with sales. Interest is charged
// each month on the money out of pocket, from day one. The fund requirement is the lowest point of the running total.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const n = (v) => (isFinite(+v) ? +v : 0);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// the stages, in months from the project start
const STAGES = [
  ['preIod', 'Pre-IOD (plans submitted)'], ['iod', 'IOD'], ['cc', 'CC up to plinth: work starts'], ['launch', 'Launch (RERA registration): sales start'],
  ['plinth', 'Plinth done: further CC'], ['top', 'Top slab'], ['oc', 'OC: possession'],
];
const SRA_STAGES = [['vacate', 'Families moved out: rent starts'], ['rehabStart', 'Rehab building starts'], ['rehabEnd', 'Rehab building handed over: rent stops']];
// payment plan steps: when each falls due
const AT = [['booking', 'On booking'], ['agreement', 'On agreement (a month after booking)'], ['cc', 'At CC (work starts)'], ['plinth', 'On plinth'], ['slab1', 'First slab after the plinth'],
  ['s20', '20% of the slabs'], ['s40', '40% of the slabs'], ['s60', '60% of the slabs'], ['s80', '80% of the slabs'], ['top', 'Top slab'], ['fin', 'Finishing (half-way to OC)'], ['oc', 'On possession (OC)']];

function defaults(kind, years, start) {
  const T = clamp(Math.round(n(years) || 4), 3, 8) * 12;
  const sra = kind === 'sra', redev = kind === 'redevelopment';
  const m = { preIod: 3, iod: 8, cc: sra ? 14 : 10, launch: sra ? 14 : 10, plinth: sra ? 20 : 16, top: T - 12, oc: T - 3 };
  if (sra || redev) Object.assign(m, { vacate: 4, rehabStart: sra ? 9 : m.cc, rehabEnd: sra ? Math.min(T - 12, 33) : m.oc });
  return {
    start: start || new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 7),
    m,
    res: [15, 12, 10, 9, 8, 8, 7, 7, 6, 6, 6, 6],
    esc: 0.05,
    pay: [['Booking', 10, 'booking'], ['Agreement', 10, 'agreement'], ['Plinth', 10, 'plinth'], ['20% of slabs', 10, 's20'], ['40% of slabs', 10, 's40'],
      ['60% of slabs', 10, 's60'], ['80% of slabs', 10, 's80'], ['Top slab', 10, 'top'], ['Finishing', 10, 'fin'], ['Possession', 10, 'oc']].map(([nm, p, at]) => ({ n: nm, p, at })),
    prem: [5, 45, 25, 20, 5], // % of premiums at Pre-IOD, IOD, CC, plinth (further CC), OC
    mktLaunch: 0.25, // share of the marketing budget spent around the launch; the rest with each sale
  };
}

function clean(p, kind, years) {
  if (!p || typeof p !== 'object') return null;
  const d = defaults(kind, years);
  const out = { start: /^\d{4}-\d{2}$/.test(String(p.start || '')) ? p.start : d.start, m: {} };
  for (const [k] of [...STAGES, ...SRA_STAGES]) if (p.m && p.m[k] != null && p.m[k] !== '') out.m[k] = clamp(Math.round(n(p.m[k])), 0, 240);
  const arr = (a) => (Array.isArray(a) ? a.slice(0, 40).map((x) => clamp(n(x), 0, 100)) : null);
  out.res = arr(p.res) || d.res;
  if (Array.isArray(p.comm) && p.comm.length) out.comm = arr(p.comm);
  out.esc = clamp(n(p.esc != null ? p.esc : d.esc), -0.2, 0.5);
  out.pay = Array.isArray(p.pay) && p.pay.length ? p.pay.slice(0, 30).map((x) => ({ n: String((x && x.n) || '').slice(0, 60), p: clamp(n(x && x.p), 0, 100), at: AT.some(([k]) => k === (x && x.at)) ? x.at : 'oc' })) : d.pay;
  if (Array.isArray(p.payComm) && p.payComm.length) out.payComm = p.payComm.slice(0, 30).map((x) => ({ n: String((x && x.n) || '').slice(0, 60), p: clamp(n(x && x.p), 0, 100), at: AT.some(([k]) => k === (x && x.at)) ? x.at : 'oc' }));
  out.prem = (arr(p.prem) || d.prem).slice(0, 5); while (out.prem.length < 5) out.prem.push(0);
  // the approval path, step by step with its date (Rafi Sir, 3 Dec 2026): shown on the timeline and in the cash flow
  out.steps = Array.isArray(p.steps) ? p.steps.slice(0, 40).filter((x) => x && /^\d{4}-\d{2}-\d{2}$/.test(String(x.d || ''))).map((x) => ({ n: String(x.n || '').slice(0, 80), d: x.d })) : [];
  out.mktLaunch = clamp(n(p.mktLaunch != null ? p.mktLaunch : d.mktLaunch), 0, 1);
  if (JSON.stringify(out).length > 8000) return null;
  return out;
}

// the stage months, the defaults filled in and kept in order
function stages(plan, kind, years) {
  const d = defaults(kind, years).m, m = { ...d, ...(plan.m || {}) };
  m.iod = Math.max(m.iod, m.preIod); m.cc = Math.max(m.cc, m.iod); m.launch = Math.max(m.launch, 0);
  m.plinth = Math.max(m.plinth, m.cc + 1); m.top = Math.max(m.top, m.plinth + 1); m.oc = Math.max(m.oc, m.top + 1);
  if (m.vacate != null) { m.rehabStart = Math.max(m.rehabStart, 0); m.rehabEnd = Math.max(m.rehabEnd, m.rehabStart + 1); }
  return m;
}
// spread an amount evenly over months [a, b] (inclusive) into arr
function spread(arr, amt, a, b) { a = Math.max(0, Math.round(a)); b = Math.max(a, Math.round(b)); const k = b - a + 1; for (let t = a; t <= b; t++) arr[t] = (arr[t] || 0) + amt / k; }
// a building: 15% foundation (start to plinth), 60% structure (plinth to top slab), 25% finishing (top slab to handover)
function build(arr, amt, s, p, t, e) { spread(arr, amt * 0.15, s, Math.max(s, p - 1)); spread(arr, amt * 0.6, p, Math.max(p, t - 1)); spread(arr, amt * 0.25, t, Math.max(t, e)); }

// R: the figures worked out by lib/feasibility.js (costs and revenue at today's prices); a: the standard figures
function run(R, plan, kind, years, a, opt = {}) {
  const m = stages(plan, kind, years);
  const sraLike = m.vacate != null;
  const resPlan = plan.res, commPlan = plan.comm || plan.res;
  // quarters follow the calendar (Jan–Mar, Apr–Jun…), so they line up with the financial year
  const off = (Number(String(plan.start).split('-')[1]) - 1) % 3;
  const qOf = (mo) => Math.floor((mo + off) / 3), qStart = (q) => Math.max(0, q * 3 - off);
  const L = m.launch, Lq = qOf(L);
  // when each payment-plan step falls due, in months from the start
  const stepMonth = (at, booked) => {
    const s = /^s(\d+)$/.exec(at);
    const t = s ? m.plinth + (+s[1] / 100) * (m.top - m.plinth) : at === 'slab1' ? m.plinth + Math.max(1, Math.round((m.top - m.plinth) * 0.04)) : at === 'cc' ? m.cc : at === 'plinth' ? m.plinth : at === 'top' ? m.top : at === 'fin' ? (m.top + m.oc) / 2 : at === 'oc' ? m.oc : at === 'agreement' ? booked + 1 : booked;
    return Math.max(Math.round(t), at === 'agreement' ? booked + 1 : booked);
  };
  const payTot = plan.pay.reduce((x, s) => x + s.p, 0) || 100;
  // the shops can have their own payment plan (Rafi Sir, 3 Dec 2026: Goregaon shops 50% on booking, the rest by stage)
  const payC = plan.payComm && plan.payComm.length ? plan.payComm : plan.pay, payTotC = payC.reduce((x, s) => x + s.p, 0) || 100;
  // the sales: % of the area sold in each quarter from launch; booked in the middle month of the quarter, at the price of that quarter
  const len = Math.max(resPlan.length, commPlan.length);
  const N = Math.max(m.oc, m.rehabEnd || 0, (Lq + len) * 3) + 6;
  const z = () => new Array(N + 2).fill(0);
  const inflow = z(), booked = z(), bookedRes = z(), bookedComm = z(), out = { land: z(), prem: z(), rent: z(), rcon: z(), scon: z(), prof: z(), mkt: z(), oh: z(), cont: z() };
  const baseRes = R.revRes + R.revPark, baseComm = R.revComm;
  let revSales = 0, sold = { res: 0, comm: 0 };
  for (let k = 0; k < len; k++) {
    const mo = Math.max(L, qStart(Lq + k) + 1), price = Math.pow(1 + plan.esc, k / 4);
    const vr = baseRes * (resPlan[k] || 0) / 100 * price, vc = baseComm * (commPlan[k] || 0) / 100 * price, v = vr + vc;
    sold.res += resPlan[k] || 0; sold.comm += commPlan[k] || 0;
    if (!v) continue;
    revSales += v; booked[mo] += v; bookedRes[mo] += vr; bookedComm[mo] += vc;
    for (const s of plan.pay) inflow[stepMonth(s.at, mo)] += vr * s.p / payTot;
    for (const s of payC) inflow[stepMonth(s.at, mo)] += vc * s.p / payTotC;
  }
  // TDR sold: the slum TDR when the rehab building is handed over, the set-back TDR at the IOD
  if (R.revTdr) inflow[sraLike ? m.rehabEnd : m.oc] += R.revTdr;
  if (R.revSetback) inflow[m.iod] += R.revSetback;
  const revenue = revSales + R.revTdr + R.revSetback;

  // costs
  const land = R.prem.land || 0;
  out.land[0] += land;
  const pm = [m.preIod, m.iod, m.cc, m.plinth, m.oc], pt = plan.prem.reduce((x, v) => x + v, 0) || 100;
  pm.forEach((mo, j) => (out.prem[mo] += (R.premTotal - land) * plan.prem[j] / pt));
  if (sraLike) {
    // rent (with its GST) every month from moving out to handover; shifting half when they move out, half when they move back; corpus at handover
    const rentAll = R.rent + R.rentGst * (R.rent / Math.max(1, R.rent + R.shift));
    spread(out.rent, rentAll, m.vacate, m.rehabEnd - 1);
    const sh = R.rehabRel - rentAll - (R.memberCorpus || 0);
    out.rent[m.vacate] += sh / 2; out.rent[m.rehabEnd] += sh / 2; out.rent[m.rehabEnd] += R.memberCorpus || 0;
    build(out.rcon, R.cRehab, m.rehabStart, m.rehabStart + Math.round((m.rehabEnd - m.rehabStart) * 0.2), m.rehabEnd - Math.round((m.rehabEnd - m.rehabStart) * 0.25), m.rehabEnd);
  } else {
    out.rent[0] += R.rehabRel;
    if (R.cRehab) build(out.rcon, R.cRehab, m.cc, m.plinth, m.top, m.oc);
  }
  build(out.scon, R.cSale + R.cSub + R.cLand + (R.cPark || 0), m.cc, m.plinth, m.top, m.oc);
  // architects and consultants: 30% up to the IOD, the rest to OC
  spread(out.prof, (R.arch + R.archGst) * 0.3, 0, m.iod); spread(out.prof, (R.arch + R.archGst) * 0.7, m.iod + 1, m.oc);
  // marketing and brokerage: a share around the launch (the quarter before and the launch month), the rest with each sale
  spread(out.mkt, R.mkt * plan.mktLaunch, Math.max(0, L - 3), L);
  const bk = booked.reduce((x, v) => x + v, 0) || 1;
  booked.forEach((v, t) => (out.mkt[t] += R.mkt * (1 - plan.mktLaunch) * v / bk));
  // overheads and miscellaneous: evenly from the start to the last month of selling or possession
  const lastSale = booked.reduce((x, v, t) => (v ? t : x), 0);
  spread(out.oh, R.oh, 0, Math.max(m.oc, lastSale));
  // contingency: along with construction
  const conAll = R.cRehab + R.cSale + R.cSub + R.cLand + (R.cPark || 0);
  if (opt.cont) out.rcon.forEach((_, t) => (out.cont[t] += opt.cont * ((out.rcon[t] + out.scon[t]) / (conAll || 1))));
  if (opt.cont && !conAll) spread(out.cont, opt.cont, 0, m.oc);

  // month by month, with interest on the money out of pocket
  const rate = n(opt.rate != null ? opt.rate : a.debtRate) / 12;
  let last = N + 1; while (last > 0 && !inflow[last] && !Object.values(out).some((x) => x[last])) last--;
  const months = []; let bal = 0, interest = 0, irrCf = [];
  for (let t = 0; t <= last; t++) {
    const o = Object.fromEntries(Object.entries(out).map(([k, x]) => [k, x[t]]));
    const spend = Object.values(o).reduce((x, v) => x + v, 0);
    const int = bal < 0 ? -bal * rate : 0;
    interest += int;
    const net = inflow[t] - spend - int;
    bal += net;
    irrCf.push(inflow[t] - spend);
    months.push({ t, inflow: inflow[t], out: o, interest: int, net, cum: bal, booked: booked[t], bRes: bookedRes[t], bComm: bookedComm[t] });
  }
  // by quarter: before launch P1, P2…; the launch quarter is Q1
  const [sy, sm] = plan.start.split('-').map(Number);
  const cal = (t) => { const d = new Date(Date.UTC(sy, sm - 1 + t, 1)); return MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
  const quarters = [];
  for (let q = 0; qStart(q) <= last; q++) {
    const ms = months.slice(qStart(q), qStart(q + 1));
    if (!ms.length) continue;
    const sum = (f) => ms.reduce((x, r) => x + f(r), 0);
    const o = {}; for (const k of Object.keys(out)) o[k] = sum((r) => r.out[k]);
    const marks = [];
    for (const [k, l] of [...STAGES, ...(sraLike ? SRA_STAGES : [])]) if (m[k] != null && qOf(m[k]) === q) marks.push(l.split(':')[0].split(' (')[0]);
    for (const x of plan.steps || []) { const [yy, mm] = x.d.split('-').map(Number), t = (yy - sy) * 12 + (mm - sm); if (t >= 0 && qOf(t) === q) marks.push(x.n); }
    quarters.push({ q, label: q < Lq ? 'P' + (q + 1) : 'Q' + (q - Lq + 1), pre: q < Lq, from: cal(qStart(q)), to: cal(qStart(q + 1) - 1), inflow: sum((r) => r.inflow), booked: sum((r) => r.booked), bRes: sum((r) => r.bRes), bComm: sum((r) => r.bComm), out: o,
      spend: Object.values(o).reduce((x, v) => x + v, 0), interest: sum((r) => r.interest), net: sum((r) => r.net), cum: ms[ms.length - 1].cum, marks });
  }
  // the figures
  const cums = months.map((r) => r.cum);
  const low = Math.min(0, ...cums), lowAt = cums.indexOf(low);
  const allOut = Object.values(out).reduce((x, arr) => x + arr.reduce((y, v) => y + v, 0), 0);
  const allIn = inflow.reduce((x, v) => x + v, 0);
  // payback: the first month after which the running total stays above zero
  let pay = null; for (let t = cums.length - 1; t >= 0; t--) { if (cums[t] < 0) { pay = t + 1 < cums.length ? t + 1 : null; break; } if (t === 0) pay = 0; }
  const irrM = irrMonthly(months.map((r) => r.inflow - Object.values(r.out).reduce((x, v) => x + v, 0)));
  const disc = Math.pow(1 + n(a.disc), 1 / 12) - 1;
  const npv = months.reduce((x, r, t) => x + (r.inflow - Object.values(r.out).reduce((y, v) => y + v, 0)) / Math.pow(1 + disc, t + 1), 0);
  const peakQ = quarters.find((x) => x.q === qOf(lowAt));
  const qSpend = quarters.map((x) => x.spend);
  const maxQ = quarters[qSpend.indexOf(Math.max(...qSpend))];
  const notes = [];
  const sr = sold.res, sc = sold.comm;
  if (Math.abs(sr - 100) > 0.5) notes.push(`The sales plan adds up to ${+sr.toFixed(1)}% of the flats, not 100%: ${sr < 100 ? 'the rest is never sold in this cash flow' : 'more than what there is to sell'}.`);
  if (R.revComm && plan.comm && Math.abs(sc - 100) > 0.5) notes.push(`The commercial sales plan adds up to ${+sc.toFixed(1)}%, not 100%.`);
  if (plan.payComm && Math.abs(payTotC - 100) > 0.5) notes.push(`The shops' payment plan adds up to ${+payTotC.toFixed(1)}%; it is scaled to 100%.`);
  if (Math.abs(payTot - 100) > 0.5) notes.push(`The payment plan adds up to ${+payTot.toFixed(1)}%; it is scaled to 100%.`);
  if (low < 0 && peakQ) notes.push(`The fund requirement peaks at ₹${(-low / 1e7).toFixed(2)} Cr in ${peakQ.label} (${peakQ.from}–${peakQ.to})${peakQ.pre ? ', before launch' : ''}.`);
  const preSpend = quarters.filter((x) => x.pre).reduce((x, r) => x + r.spend, 0);
  if (sraLike && preSpend > 0) { const rentPre = quarters.filter((x) => x.pre).reduce((x, r) => x + r.out.rent, 0); if (rentPre / preSpend > 0.15) notes.push(`Rent and shifting are ${Math.round(rentPre / preSpend * 100)}% of the money spent before launch.`); }
  return {
    stages: m, start: plan.start, launchLabel: cal(L), quarters, months,
    revenue, revSales, interest, inflowTotal: allIn, outflowTotal: allOut,
    peak: -low, peakLabel: peakQ ? `${peakQ.label} (${peakQ.from}–${peakQ.to})` : null, peakPre: !!(peakQ && peakQ.pre),
    maxQuarter: maxQ ? { label: maxQ.label, from: maxQ.from, to: maxQ.to, spend: maxQ.spend } : null,
    payback: pay, months_: months.length, irr: irrM == null ? null : Math.pow(1 + irrM, 12) - 1, npv,
    preSpend, notes, sold, payTot,
  };
}
function irrMonthly(cf) {
  if (!cf.some((v) => v < 0) || !cf.some((v) => v > 0)) return null;
  const f = (r) => cf.reduce((x, v, t) => x + v / Math.pow(1 + r, t), 0);
  let lo = -0.99, hi = 1, flo = f(lo), fhi = f(hi);
  for (let k = 0; k < 60 && fhi > 0; k++) { hi *= 2; fhi = f(hi); }
  if (flo * fhi > 0) return null;
  for (let k = 0; k < 200; k++) { const mid = (lo + hi) / 2, fm = f(mid); if (Math.abs(fm) < 1) return mid; if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; } }
  return (lo + hi) / 2;
}
module.exports = { defaults, clean, run, stages, STAGES, SRA_STAGES, AT };
