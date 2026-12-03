// The full project report (Rafi Sir, 3 Dec 2026): one PDF to hand to management, banks and investors. Cover, summary in
// plain words, the project at a glance, timeline and approval path, area statement, revenue, costs, when the premiums
// are paid, profitability and what-if, the sales and payment plan, the cash flow by quarter (landscape) and by year,
// funding, and the assumptions. Works for any option; the quarterly parts need the sales and payment plan.
const { MiniPdf, textWidth } = require('./pdf-mini');
const REP = require('./feasibility-report');
const { wrap, C, KIND, cr, pc, inr, rs, dmy } = REP;
const SQFT = 10.7639;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const clean = (s) => String(s == null ? '' : s).replace(/₹\s?/g, 'Rs. ').replace(/[≥]/g, '>=').replace(/[≤]/g, '<=');
const num = (v) => (v == null || v === '' ? 0 : +v || 0);
const crn = (v) => (Math.abs(v) < 5e4 ? '-' : (v < 0 ? '-' : '') + inr(Math.abs(v) / 1e7, 2));
const AT = { booking: 'On booking', agreement: 'On agreement', cc: 'At CC', plinth: 'On plinth', slab1: 'First slab', s20: '20% of slabs', s40: '40% of slabs', s60: '60% of slabs', s80: '80% of slabs', top: 'Top slab', fin: 'Finishing', oc: 'Possession (OC)' };

function projectPdf(p, opt, R, rules, who = {}) {
  const doc = new MiniPdf({ title: `Project report - ${p.name}`, author: who.name || 'Project report' });
  const i = opt.inputs || {}, a = R.assume || {}, q = R.cfq;
  const secs = REP.sections(p, opt, R, rules), sec = (t) => secs.find((x) => x.title.startsWith(t));
  let pg, W, H, L, Rt, BOTTOM, y, land = false, pageNo = 0;
  const fill = (x, yy, w, h, rgb) => pg.ops.push(`${rgb} rg ${x} ${H - yy - h} ${w} ${h} re f 0 0 0 rg`);
  const text = (x, yy, s, o = {}) => { if (o.rgb) pg.ops.push(`${o.rgb} rg`); pg.text(x, yy, clean(s), o); if (o.rgb) pg.ops.push('0 0 0 rg'); };
  const right = (x, yy, s, o = {}) => text(x - textWidth(clean(s), o.font || 'R', o.size || 11), yy, s, o);
  const foot = () => { text(L, H - 22, `${p.name} · Project report · ${opt.name}`, { size: 7.5, rgb: C.GREY }); right(Rt, H - 22, `Page ${pageNo}`, { size: 7.5, rgb: C.GREY }); };
  const page = (landscape = false) => {
    if (pg) foot();
    land = landscape; pg = landscape ? doc.addPage(841.89, 595.28) : doc.addPage(); pageNo++;
    W = pg.w; H = pg.h; L = 42; Rt = W - 42; BOTTOM = H - 44; y = 40;
    fill(0, 0, W, 4, C.TEAL);
  };
  const room = (h) => { if (y + h > BOTTOM) { page(land); return true; } return false; };
  const head = (n, t) => { room(70); y += 8; text(L, y + 15, `${n}. ${t}`, { font: 'B', size: 14, rgb: C.DARK }); fill(L, y + 21, 32, 2, C.BRASS); y += 32; };
  const sub = (t) => { room(40); text(L, y + 11, t, { font: 'B', size: 10.5, rgb: C.DARK }); y += 18; };
  const para = (t, o = {}) => { const size = o.size || 9.5, lh = size * 1.42; wrap(clean(t), o.font || 'R', size, Rt - L).forEach((ln) => { room(lh); text(L, y + size, ln, { size, font: o.font || 'R', rgb: o.rgb }); y += lh; }); y += 4; };
  // a table: widths as fractions; numbers right-aligned after the first column; the header repeats on a new page
  const table = (cols, rows, o = {}) => {
    const n = cols.length, size = o.size || 8.8, lh = size * 1.32, pad = 4.5;
    const fr = o.w || [n === 2 ? 0.66 : n === 3 ? 0.56 : 0.3].concat(Array(n - 1).fill((1 - (n === 2 ? 0.66 : n === 3 ? 0.56 : 0.3)) / (n - 1)));
    const ws = fr.map((f) => f * (Rt - L));
    const draw = (cells, kind, idx) => {
      const font = kind === 'body' ? 'R' : 'B';
      const wr = cells.map((c, k) => wrap(clean(c), font, size, ws[k] - pad * 2));
      const h = Math.max(1, ...wr.map((w) => w.length)) * lh + pad * 1.3;
      if (room(h) && kind !== 'head' && cols.some(Boolean)) draw(cols, 'head', -1);
      if (kind === 'head') fill(L, y, Rt - L, h, C.TEAL); else if (kind === 'total') fill(L, y, Rt - L, h, C.DARK); else if (kind === 'pre') fill(L, y, Rt - L, h, '1 0.973 0.882'); else if (idx % 2 === 0) fill(L, y, Rt - L, h, C.TINT);
      let x = L;
      wr.forEach((ls, k) => { ls.forEach((ln, j) => { const ty = y + pad + size * 0.95 + j * lh, rgb = kind === 'head' || kind === 'total' ? '1 1 1' : undefined; if (k > 0 && !(o.left || []).includes(k)) right(x + ws[k] - pad, ty, ln, { font, size, rgb }); else text(x + pad, ty, ln, { font, size, rgb }); }); x += ws[k]; });
      y += h;
    };
    if (cols.some(Boolean)) draw(cols, 'head', -1);
    rows.forEach((r, k) => draw(r.cells || r, r.kind || (/in all$|^Total/.test(String((r.cells || r)[0])) ? 'total' : 'body'), k));
    y += 10;
  };
  const kpis = (list, per = 4) => {
    const kw = (Rt - L) / per, rowsN = Math.ceil(list.length / per); room(rowsN * 46 + 6);
    list.forEach(([v, l], k) => { const x = L + (k % per) * kw, yy = y + Math.floor(k / per) * 46; fill(x + 2, yy, kw - 6, 40, C.TINT); text(x + 10, yy + 18, v, { font: 'B', size: 13, rgb: C.DARK }); text(x + 10, yy + 32, l, { size: 8, rgb: C.GREY }); });
    y += rowsN * 46 + 6;
  };
  const monthOf = (k) => { if (!q) return ''; const [sy, sm] = q.start.split('-').map(Number); const d = new Date(Date.UTC(sy, sm - 1 + k, 1)); return MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
  const be = q ? (() => { let j = -1; q.quarters.forEach((r, k) => { if (r.cum < 0) j = k; }); const r = q.quarters[j + 1]; return r ? `${r.label} (${r.from}-${r.to})` : '-'; })() : null;

  // ---- cover ----
  page();
  let hasLogo = false;
  if (who.logo && who.logo.data) { try { hasLogo = doc.addImage('logo', Buffer.from(who.logo.data, 'base64')); } catch { hasLogo = false; } }
  if (hasLogo) { const im = doc.jpegs.logo, h = 48, w = Math.min(170, im.w * h / im.h); pg.image('logo', L, 36, w, h); }
  y = 200;
  text(L, y, 'PROJECT REPORT', { font: 'B', size: 11, rgb: C.BRASS }); y += 34;
  wrap(p.name, 'B', 30, Rt - L).forEach((ln) => { text(L, y, ln, { font: 'B', size: 30, rgb: C.DARK }); y += 36; });
  const site = [i.cts ? 'CTS ' + i.cts : '', i.village || '', p.city || ''].filter(Boolean).join(', ');
  if (site) { text(L, y, site, { size: 12, rgb: C.GREY }); y += 18; }
  text(L, y, `${KIND[p.kind] || 'Project'} · ${rules.code}`, { size: 12, rgb: C.GREY }); y += 18;
  text(L, y, `Feasibility: ${opt.name}`, { size: 11, rgb: C.GREY }); y += 40;
  const tone = C.TONE[R.status] || C.GREY;
  fill(L, y, Rt - L, 60, C.TINT); fill(L, y, 5, 60, tone);
  text(L + 16, y + 24, R.verdict, { font: 'B', size: 16, rgb: tone });
  wrap(R.why, 'R', 9.5, Rt - L - 30).slice(0, 2).forEach((ln, k) => text(L + 16, y + 40 + k * 12, ln, { size: 9.5 }));
  y += 76;
  kpis([[cr(R.revenue), 'Revenue'], [cr(R.total), 'Total cost'], [cr(R.profit), 'Profit'], [pc(R.margin), 'Margin on cost'],
    [R.irr == null ? '-' : pc(R.irr), 'IRR'], [cr(R.peak), 'Funds needed at the peak'], [inr(R.saleable) + ' sq ft', 'Saleable RERA carpet'], [q ? q.launchLabel : (R.years + ' years'), q ? 'Launch' : 'Project duration']]);
  y = H - 110;
  text(L, y, `Prepared ${dmy(new Date())}${who.name ? ' · ' + who.name : ''}`, { size: 10, rgb: C.GREY });
  text(L, y + 16, 'An estimate for a decision. FSI, premiums and charges to be confirmed by the project\'s architect and liaison consultant.', { size: 8.5, rgb: C.GREY });

  // ---- 1. summary ----
  page();
  head(1, 'Summary');
  const res = R.saleableRes, comm = R.saleableComm;
  para(`${p.name} is a ${(KIND[p.kind] || 'project').toLowerCase()} on a ${inr(R.grossPlot, 2)} sq m plot${R.netPlot !== R.grossPlot ? ` (${inr(R.netPlot, 2)} sq m after road set-back and reservations)` : ''}. It uses an FSI of ${R.fsiAchieved.toFixed(2)} (without fungible) and gives ${inr(R.saleable)} sq ft of RERA carpet to sell${comm ? `: ${inr(res)} sq ft of homes and ${inr(comm)} sq ft of shops` : ''}.`);
  para(`At the rates assumed, the project earns ${cr(R.revenue)} and costs ${cr(R.total)}${R.finance ? `, interest included (${cr(R.finance)})` : ''}, leaving ${cr(R.profit)} of profit: ${pc(R.margin)} on cost and ${pc(R.marginRev)} on sales. The IRR is ${R.irr == null ? 'not defined' : pc(R.irr)}.`);
  if (q) para(`The project starts in ${monthOf(0)} and launches in ${q.launchLabel}. ${cr(q.preSpend)} is spent before launch. The money needed peaks at ${cr(q.peak)} in ${q.peakLabel}; from ${be} the running total stays above zero. Possession (OC) is planned for ${monthOf(q.stages.oc)}.`);
  para(`Homes must sell at ${rs(R.breakeven)} a sq ft of carpet to cover the cost, and at ${rs(R.minRate)} for a ${pc(a.target)} margin; the plan assumes ${rs(num(i.rateRes))} today.`);
  kpis([[cr(R.revenue), 'Revenue'], [cr(R.total), 'Total cost'], [cr(R.profit), 'Profit after interest'], [pc(R.margin) + ' / ' + pc(R.marginRev), 'Margin on cost / on sales'],
    [R.irr == null ? '-' : pc(R.irr), 'IRR'], [cr(R.npv), 'NPV at ' + pc(a.disc)], [cr(R.peak), 'Funds needed at the peak'], [rs(R.breakeven), 'Break-even rate (per sq ft)']]);

  // ---- 2. at a glance ----
  head(2, 'The project at a glance');
  const glance = [['Project', p.name], ['Location', site || '-'], ['Type', KIND[p.kind] || '-'], ['Rules', rules.code], ['Plot area (gross / for FSI)', `${inr(R.grossPlot, 2)} / ${inr(R.netPlot, 2)} sq m`],
    ['FSI used (without / with fungible)', `${R.fsiAchieved.toFixed(2)}${R.fsiWithFung ? ' / ' + R.fsiWithFung.toFixed(2) : ''}`], ['Sale built-up area', `${inr(R.saleBUAsqft)} sq ft`],
    ['Saleable RERA carpet', `${inr(R.saleable)} sq ft${comm ? ` (homes ${inr(res)}, shops ${inr(comm)})` : ''}`], ['Construction area', `${inr(R.saleConSqft + (R.rehabConSqft || 0))} sq ft${R.parkSqft ? ` + parking ${inr(R.parkSqft)} sq ft` : ''}`],
    ['Sale rates today', `${rs(num(i.rateRes))} per sq ft${comm ? `; shops ${rs(num(i.rateComm))}` : ''}`]];
  if (q) glance.push(['Launch / possession', `${q.launchLabel} / ${monthOf(q.stages.oc)}`], ['Project length', `${Math.ceil(q.months.length / 3)} quarters (${q.quarters[0].from} to ${q.quarters[q.quarters.length - 1].to})`]);
  table(['', ''], glance, { w: [0.36, 0.64], left: [1] });

  // ---- 3. timeline ----
  let n = 3;
  if (q) {
    head(n++, 'Timeline and approvals');
    const st = q.stages, rows = [['Project start', 0], ['Pre-IOD (plans submitted)', st.preIod], ['IOD', st.iod], ['CC up to plinth: construction starts', st.cc], ['Launch (RERA registration): sales start', st.launch], ['Plinth done: further CC', st.plinth], ['Top slab', st.top], ['OC: possession', st.oc]];
    if (st.vacate != null) rows.push(['Families move out: rent starts', st.vacate], ['Rehab building starts', st.rehabStart], ['Rehab building handed over', st.rehabEnd]);
    table(['Stage', 'Month', 'From start'], rows.sort((x, z) => x[1] - z[1]).map(([l, m]) => [l, monthOf(m), 'month ' + m]), { w: [0.6, 0.22, 0.18] });
    if ((R.plan.steps || []).length) { sub('Approval path'); table(['Step', 'Date'], R.plan.steps.map((x) => [x.n, dmy(x.d + 'T00:00:00')]), { w: [0.75, 0.25] }); }
  }

  // ---- area, revenue, costs ----
  head(n++, 'Area statement: FSI and TDR');
  table(['', 'Sq m', 'Sq ft'], sec('Area statement').rows, { w: [0.6, 0.2, 0.2] });
  head(n++, 'Revenue');
  table(['', 'Amount'], sec('Revenue').rows);
  if (R.plan && R.plan.esc > 0 && R.priceRise) para(`At today's rates the sales are worth ${cr(R.revenue - R.priceRise - R.revTdr - R.revSetback)}; the price rise of ${pc(R.plan.esc)} a year along the sales plan adds ${cr(R.priceRise)}.`, { size: 9 });
  head(n++, 'Costs');
  table(['', 'Amount'], sec('Costs').rows);
  sub('Where the money goes');
  table(['', 'Amount', 'Share'], R.cats.map(([l, v]) => [l, cr(v), pc(v / R.total)]).concat([['Total cost in all', cr(R.total), '100%']]), { w: [0.6, 0.25, 0.15] });
  if (q) {
    sub('When the land, premiums and approvals are paid');
    const st = q.stages, lands = R.prem.land || 0, rest = R.premTotal - lands, sh = R.plan.prem, tot = sh.reduce((x, v) => x + v, 0) || 100;
    table(['Stage', 'Share', 'Month', 'Amount'], [['Land', '-', monthOf(0), cr(lands)], ...['Pre-IOD', 'IOD', 'CC', 'Plinth (further CC)', 'OC'].map((l, k) => [l, inr(sh[k] / tot * 100, 1) + '% of premiums', monthOf([st.preIod, st.iod, st.cc, st.plinth, st.oc][k]), cr(rest * sh[k] / tot)]), ['Land, premiums and approvals in all', '', '', cr(R.premTotal)]], { w: [0.4, 0.24, 0.16, 0.2] });
  }

  // ---- profitability ----
  head(n++, 'Profitability');
  table(['', ''], sec('Rates to watch').rows, { w: [0.66, 0.34] });
  const sens = sec('What if');
  sub('Margin on cost if sale rates and construction cost move');
  table(sens.cols, sens.rows, { w: [0.24].concat(Array(sens.cols.length - 1).fill(0.76 / (sens.cols.length - 1))) });

  // ---- sales and payment plan ----
  if (q) {
    head(n++, 'Sales and payment plan');
    para(`Sales start at launch (${q.launchLabel}; Q1 is the launch quarter). Each quarter sells at that quarter's rate and is collected on the payment plan as the building reaches each stage; a home sold after a stage is reached pays that stage at once.`, { size: 9 });
    const pp = (list) => list.map((x) => [x.n, inr(x.p, 1) + '%', AT[x.at] || x.at]);
    sub(R.plan.payComm ? 'Payment plan: homes' : 'Payment plan'); table(['Step', 'Share', 'Falls due'], pp(R.plan.pay), { w: [0.5, 0.15, 0.35], left: [2] });
    if (R.plan.payComm) { sub('Payment plan: shops'); table(['Step', 'Share', 'Falls due'], pp(R.plan.payComm), { w: [0.5, 0.15, 0.35], left: [2] }); }
    sub('Sales by quarter');
    const rows = []; let k = 0;
    for (const r of q.quarters.filter((x) => !x.pre)) {
      const pr = R.plan.res[k] || 0, pcm = (R.plan.comm || R.plan.res)[k] || 0, f = Math.pow(1 + R.plan.esc, k / 4);
      if (pr || pcm || r.inflow) rows.push([`${r.label} ${r.from.slice(0, 3)}-${r.to}`, pr ? inr(pr, 1) + '%' : '-', pr ? inr(res * pr / 100) : '-', comm ? (pcm ? inr(comm * pcm / 100) : '-') : null, pr ? rs(num(i.rateRes) * f) : '-', r.booked ? cr(r.booked) : '-', cr(r.inflow)].filter((x) => x !== null));
      k++;
    }
    rows.push(['Total', inr(q.sold.res, 1) + '%', inr(res), comm ? inr(comm) : null, '', cr(q.revSales), cr(q.inflowTotal)].filter((x) => x !== null));
    table(['Quarter', 'Homes sold', 'Homes sq ft', ...(comm ? ['Shops sq ft'] : []), 'Home rate', 'Booked', 'Collected'], rows, { w: comm ? [0.2, 0.1, 0.12, 0.11, 0.13, 0.17, 0.17] : [0.22, 0.12, 0.14, 0.16, 0.18, 0.18] });

    // ---- cash flow (landscape) ----
    page(true);
    head(n++, 'Cash flow by quarter (Rs. crore)');
    para(`P = before launch, Q = from launch. Interest at ${pc(a.debtRate)} a year, charged each month on the money out of pocket. Shaded rows are before launch.`, { size: 8.5 });
    const cols = ['Quarter', 'Collected', 'Land', 'Premiums & approvals', ...(R.rehabRel ? ['Rent & corpus'] : []), ...(R.cRehab ? ['Rehab building'] : []), 'Construction', 'Architects', 'Marketing', 'Overheads', 'Interest', 'Net', 'Running total'];
    const line = (r) => [`${r.label} ${r.from.slice(0, 3)}-${r.to}${r.marks.length ? ' · ' + r.marks.slice(0, 2).join(', ') : ''}`, crn(r.inflow), crn(-r.out.land), crn(-r.out.prem), ...(R.rehabRel ? [crn(-r.out.rent)] : []), ...(R.cRehab ? [crn(-r.out.rcon)] : []), crn(-r.out.scon), crn(-r.out.prof), crn(-r.out.mkt), crn(-(r.out.oh + r.out.cont)), crn(-r.interest), crn(r.net), crn(r.cum)];
    const sum = (f) => q.quarters.reduce((x, r) => x + f(r), 0);
    const tot = ['Total', crn(sum((r) => r.inflow)), crn(-sum((r) => r.out.land)), crn(-sum((r) => r.out.prem)), ...(R.rehabRel ? [crn(-sum((r) => r.out.rent))] : []), ...(R.cRehab ? [crn(-sum((r) => r.out.rcon))] : []), crn(-sum((r) => r.out.scon)), crn(-sum((r) => r.out.prof)), crn(-sum((r) => r.out.mkt)), crn(-sum((r) => r.out.oh + r.out.cont)), crn(-q.interest), crn(sum((r) => r.net)), ''];
    const nc = cols.length, first = 0.22, w = [first].concat(Array(nc - 1).fill((1 - first) / (nc - 1)));
    table(cols, [...q.quarters.map((r) => ({ cells: line(r), kind: r.pre ? 'pre' : 'body' })), { cells: tot, kind: 'total' }], { w, size: 7.4 });
    kpis([[cr(q.peak), 'Funds needed at the peak · ' + (q.peakLabel || '')], [cr(q.preSpend), 'Spent before launch'], [cr(q.interest), 'Interest'], [be, 'Cash breaks even']]);
    para(`Checks: everything spent plus interest ${cr(q.outflowTotal + q.interest)} = total cost ${cr(R.total)}; collected ${cr(q.inflowTotal)} = revenue ${cr(R.revenue)}; net ${cr(sum((r) => r.net))} = profit ${cr(R.profit)}.`, { size: 8.5, rgb: C.GREY });
    page(false);
  }
  head(n++, 'Cash flow by year');
  table(['Year', 'Money in', 'Money out', 'Net', 'Running total'], sec('Cash flow by year').rows, { w: [0.2, 0.2, 0.2, 0.2, 0.2] });

  // ---- funding ----
  head(n++, 'Funding');
  para(`The money out of pocket peaks at ${cr(R.peak)}${q ? ` in ${q.peakLabel}` : ''}. This is the funding to arrange, from equity, a construction loan or both. ${q ? `At ${pc(a.debtRate)} a year on the whole deficit, the interest comes to ${cr(q.interest)} over the project; it is included in the costs above.` : ''} Under RERA, 70% of the money collected from buyers goes into the project's designated account and is used for its construction and land; the rest is free for other costs.`);

  // ---- assumptions ----
  head(n++, 'Inputs and assumptions');
  // the option's own notes are working notes for the team, so they stay out of a report for banks; nil rates (figures taken as lump sums) too
  table(['', ''], sec('Inputs used').rows.filter((r) => r[0] !== 'Notes' && !/^Rs\. 0 per/.test(String(r[1]))), { w: [0.55, 0.45] });
  if ((R.warn || []).length) { sub('Points to check'); R.warn.forEach((x) => para('• ' + x, { size: 9 })); }
  if (q && q.notes.length) q.notes.forEach((x) => para('• ' + x, { size: 9 }));
  para('Figures are estimates for a decision, worked out by the Dream India ERP from the inputs above. FSI, premiums and charges are to be confirmed by the project\'s architect and liaison consultant before they are relied on.', { size: 8.5, rgb: C.GREY });
  foot();
  return doc.toBuffer();
}
const fileName = (p, x) => { let n = `Project report - ${p.name} - ${x.name}`.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' '); if (n.length > 110) n = n.slice(0, 110).replace(/[\s(,-]+\S*$/, ''); return n + '.pdf'; };
module.exports = { projectPdf, fileName };
