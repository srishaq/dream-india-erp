// Feasibility (staff): a project's options, each with its land, FSI and TDR, rates and costs, and the figures worked
// out live: area statement, revenue, costs, margin, IRR, what-if and the go / no-go call. Data from /api/feasibility
// (lib/feasibility.js). Mounted by app.js: window.Feasibility.render(ctx, projectId).
(function () {
  let C = null, P = null, S = null, D = null, cur = null, inputs = {}, R = null, dirty = false, timer = null, pane = 'inputs';
  let kd = null; // the cash-flow box opened for details
  let tab = 'area'; try { tab = sessionStorage.getItem('erp_feas_tab') || 'area'; } catch {}
  // the four steps (Rafi Sir, 3 Dec 2026): what can be built and sold, what it costs, how it sells and is paid for, the cash flow
  const TABS = [['area', 'Sale Area', 'What the plot can carry and sell'], ['cost', 'Costs & Profitability', 'What it costs and earns'], ['plan', 'Sales & Payment Plan', 'How it sells, quarter by quarter'], ['cash', 'Cash Flow', 'Money in and out, and the funds needed']];
  const TAB_SECS = { area: ['land', 'slum', 'members', 'fsi', 'sales'], cost: ['build', 'rent', 'lump', 'ovr', 'assume', 'notes'] };
  const own = () => (S ? { site: S } : { project: P }), qs = () => (S ? 'site=' + S : 'project=' + P);
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const nf = (v, d = 0) => (Number(v) || 0).toLocaleString('en-IN', { maximumFractionDigits: d });
  const cr = (v) => (v == null || !isFinite(v) ? '—' : '₹' + nf(v / 1e7, 2) + ' Cr');
  const pc = (v) => (v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1) + '%');
  const blob = (b64, type) => new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type });
  const KINDL = { sra: 'SRA (slum rehabilitation)', redevelopment: 'Redevelopment', new: 'New development' };
  const TONE = { GO: 'good', CAUTION: 'warn', 'NO-GO': 'bad', INCOMPLETE: 'grey' };
  const css = `
  .fz .fz-opts{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 14px}
  .fz .fz-opt{display:inline-flex;flex-direction:column;align-items:flex-start;gap:2px;background:#fff;border:1.5px solid var(--line);color:var(--ink);border-radius:12px;padding:8px 12px;font-weight:600;text-align:left}
  .fz .fz-opt small{font-weight:500;color:var(--ink-3);font-size:12px}.fz .fz-opt.on{border-color:var(--brand);background:var(--brand-tint)}.fz .fz-opt:hover{background:var(--brand-tint)}
  .fz .fz-split{display:grid;grid-template-columns:minmax(0,430px) minmax(0,1fr);gap:18px;align-items:start}
  .fz .fz-res{position:sticky;top:80px;display:grid;grid-template-columns:minmax(0,1fr);gap:14px;align-content:start;max-height:calc(100vh - 92px);overflow-y:auto;overscroll-behavior:contain;padding-right:4px}
  .fz .fz-seg{display:none;border:1px solid var(--line);border-radius:10px;overflow:hidden;margin:0 0 12px}.fz .fz-seg button{flex:1;border:0;border-radius:0;background:#fff;color:var(--ink-2)}.fz .fz-seg button.on{background:var(--brand);color:#fff}
  @media (max-width:980px){.fz .fz-split{grid-template-columns:minmax(0,1fr)}.fz .fz-res{position:static;max-height:none;overflow:visible;padding-right:0}.fz .fz-seg{display:flex}.fz .fz-split[data-pane=inputs] .fz-res,.fz .fz-split[data-pane=results] .fz-in{display:none}}
  .fz details.fz-sec{background:#fff;border:1px solid var(--line);border-radius:14px;margin:0 0 10px}
  .fz details.fz-sec>summary{list-style:none;cursor:pointer;padding:12px 16px;margin:0;display:flex;gap:10px;justify-content:space-between;color:var(--ink);font-size:15px;font-weight:700}
  .fz details.fz-sec>summary::-webkit-details-marker{display:none}.fz details.fz-sec>summary small{font-weight:500;color:var(--ink-3);font-size:12.5px;text-align:right}
  .fz .fz-f{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px;padding:0 16px 16px}
  .fz .fz-f .w{grid-column:1/-1}.fz details.fz-sec,.fz details.fz-sec *{text-transform:none;letter-spacing:0}.fz .fz-f label{font-size:12.5px;font-weight:600;color:var(--ink-2);margin:0 0 3px;display:block;line-height:1.25}.fz .fz-f label i{font-style:normal;font-weight:500;color:var(--ink-3)}
  .fz .fz-f input,.fz .fz-f select,.fz .fz-f textarea{width:100%;margin:0}.fz .fz-f .fz-hint{font-size:12px;color:var(--ink-3);margin-top:2px}
  .fz .fz-f .cl{background:#FFF6CC;border-color:#E5C24A}.fz .fz-f .cl:focus{background:#FFFBE6}.fz .fz-f input.need:placeholder-shown{border-color:#D97706;background:#FFEFC2}
  .fz .fz-req{color:#B3261E}.fz .fz-legend{display:flex;gap:10px;align-items:center;background:#fff;border:1px solid var(--line);border-radius:12px;padding:10px 14px;margin:0 0 10px;font-size:13.5px;color:var(--ink-2)}
  .fz .fz-how{background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px 16px;margin:0 0 10px;font-size:13.5px;color:var(--ink-2)}
  .fz .fz-how b.t{display:block;color:var(--ink);font-size:15px;margin:0 0 6px}.fz .fz-how ol{margin:0;padding-left:20px;display:grid;gap:4px}
  .fz .fz-how .sw{display:inline-block;vertical-align:-2px;width:26px;height:14px;border-radius:4px;background:#FFF6CC;border:1px solid #E5C24A;margin-right:4px}
  .fz details.fz-sec>summary .st{display:grid;gap:2px}.fz details.fz-sec>summary .st em{font-style:normal;font-weight:500;font-size:12.5px;color:var(--ink-3)}
  .fz details.fz-sec>summary .n{flex:none;width:24px;height:24px;border-radius:50%;background:var(--brand);color:#fff;font-size:12.5px;display:grid;place-items:center}
  .fz details.fz-sec>summary .l{display:flex;gap:10px;align-items:flex-start}
  .fz .fz-asr{grid-column:1/-1;border:1px dashed #E5C24A;background:#FFFBE6;border-radius:10px;padding:10px 12px;font-size:13px;color:var(--ink-2)}
  .fz .fz-asr summary{cursor:pointer;font-weight:700;color:var(--ink)}.fz .fz-asr ol{margin:6px 0 0;padding-left:20px;display:grid;gap:3px}
  .fz .fz-plain{background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px 16px;font-size:14px;color:var(--ink-2);line-height:1.5}
  .fz .fz-cmp td:nth-child(2),.fz .fz-cmp th:nth-child(2),.fz .fz-cmp td:nth-child(3),.fz .fz-cmp th:nth-child(3){text-align:left}
  .fz .fz-sites{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;margin:0 0 14px}
  .fz .fz-site{display:grid;gap:4px;background:#fff;border:1.5px solid var(--line);border-radius:14px;padding:14px 16px;color:var(--ink);text-decoration:none}
  .fz .fz-site:hover{border-color:var(--brand);background:var(--brand-tint)}.fz .fz-site b{font-size:16px}.fz .fz-site small{color:var(--ink-3);font-size:12.5px}.fz .fz-site>span{font-size:13px;color:var(--ink-2);margin-top:4px}
  .fz .fz-sw{flex:none;width:22px;height:16px;border-radius:4px;background:#FFF6CC;border:1px solid #E5C24A}
  .fz .fz-note{grid-column:1/-1;background:var(--brand-tint);border-radius:10px;padding:9px 12px;font-size:13px;color:var(--ink-2)}
  .fz .fz-call{border-radius:14px;padding:14px 18px;border:1px solid var(--line);background:#fff;display:grid;gap:4px}
  .fz .fz-call b{font-size:22px}.fz .fz-call.good{background:var(--good-tint);border-color:#A9DCCB}.fz .fz-call.good b{color:var(--good)}
  .fz .fz-call.warn{background:#FBEFD9;border-color:#EACB86}.fz .fz-call.warn b{color:#8A5A10}.fz .fz-call.bad{background:var(--bad-tint);border-color:#F1B7AE}.fz .fz-call.bad b{color:var(--bad)}.fz .fz-call.grey b{color:var(--ink-3)}
  .fz .fz-k{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
  .fz .fz-k div{background:#fff;border:1px solid var(--line);border-radius:14px;padding:11px 14px}.fz .fz-k b{display:block;font-size:20px;color:var(--brand)}.fz .fz-k span{font-size:12.5px;color:var(--ink-2);display:block;font-weight:600}.fz .fz-k span.d{font-weight:400;color:var(--ink-3);font-size:11.5px;margin-top:2px}
  .fz .fz-t{width:100%;border-collapse:collapse;font-size:13.5px}.fz .fz-t td,.fz .fz-t th{padding:6px 10px;border-bottom:1px solid var(--line);text-align:right;vertical-align:top}
  .fz .fz-t td:first-child,.fz .fz-t th:first-child{text-align:left;white-space:normal}.fz .fz-t th{font-size:12px;color:var(--ink-3);font-weight:600;background:#FAFBF9}
  .fz .fz-t tr.tot td{font-weight:700;border-top:2px solid var(--brand);background:var(--brand-tint)}
  .fz .fz-t td.g{background:var(--good-tint);color:var(--good);font-weight:700}.fz .fz-t td.a{background:#FBEFD9;color:#8A5A10;font-weight:700}.fz .fz-t td.r{background:var(--bad-tint);color:var(--bad);font-weight:700}
  .fz .fz-t td.base{outline:2px solid var(--brand);outline-offset:-2px}
  .fz .fz-bars{display:grid;gap:7px}.fz .fz-bar{display:grid;grid-template-columns:minmax(110px,200px) 1fr 90px;gap:10px;align-items:center;font-size:13px}
  .fz .fz-bar u{height:11px;background:#EEF0EC;border-radius:99px;overflow:hidden;display:block}.fz .fz-bar u i{display:block;height:100%;background:var(--brand);border-radius:99px}.fz .fz-bar b{text-align:right}
  .fz .fz-warn{background:var(--bad-tint);color:var(--bad);border-radius:10px;padding:9px 12px;font-size:13.5px;font-weight:600}
  .fz .fz-dirty{font-size:12.5px;font-weight:600;color:#8A5A10}
  .fz .empty{padding:28px;text-align:center;color:var(--ink-3)}
  .fz h2.sm{font-size:15px;margin:0 0 8px}
  .fz .fz-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 14px;border-bottom:1px solid var(--line);padding-bottom:0}
  .fz .fz-tabs button{background:transparent;border:0;border-bottom:3px solid transparent;border-radius:0;color:var(--ink-2);padding:10px 14px 9px;display:grid;gap:1px;text-align:left;font-weight:700}
  .fz .fz-tabs button small{font-weight:500;font-size:11.5px;color:var(--ink-3)}.fz .fz-tabs button.on{color:var(--brand);border-bottom-color:var(--brand)}
  .fz .fz-tabs button .n{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;background:var(--line);color:var(--ink-2);font-size:11.5px;margin-right:6px}.fz .fz-tabs button.on .n{background:var(--brand);color:#fff}
  .fz .fz-next{display:flex;justify-content:flex-end;margin:6px 0 0}
  .fz .pl-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(74px,1fr));gap:6px}.fz .pl-grid label{font-size:11.5px;color:var(--ink-3);margin:0;display:grid;gap:2px}.fz .pl-grid input{text-align:right;margin:0;padding:6px 8px}
  .fz .pl-grid small{font-size:10.5px;color:var(--ink-3);text-align:right}
  .fz .pl-tot{font-weight:700}.fz .pl-tot.ok{color:var(--good)}.fz .pl-tot.bad{color:var(--bad)}
  .fz .pl-pay{width:100%;border-collapse:collapse}.fz .pl-pay td{padding:3px 4px}.fz .pl-pay input,.fz .pl-pay select{margin:0;width:100%}.fz .pl-pay td.p{width:80px}.fz .pl-pay td.x{width:30px}
  .fz .pl-st{display:grid;grid-template-columns:minmax(0,1fr) 150px;gap:6px 10px;align-items:center;font-size:13.5px}.fz .pl-st input{margin:0}.fz .pl-st em{font-style:normal;color:var(--ink-3);font-size:12px;display:block}
  .fz .fz-chips{display:flex;gap:6px;flex-wrap:wrap}.fz .fz-chips button{font-size:12.5px;padding:5px 10px}
  .fz .cf-k{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px}.fz .cf-k div{background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px 14px}
  .fz .cf-k button{all:unset;box-sizing:border-box;background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px 14px;cursor:pointer;position:relative;display:block}.fz .cf-k button:hover{border-color:var(--brand);box-shadow:0 2px 10px rgba(42,35,112,.08)}.fz .cf-k button.on{border-color:var(--brand);box-shadow:0 0 0 2px var(--brand) inset}.fz .cf-k button:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
  .fz .cf-k button i{font-style:normal;position:absolute;top:10px;right:12px;font-size:11px;color:var(--ink-3)}.fz .cf-k button.on i{color:var(--brand)}
  .fz .cf-d{background:#fff;border:1px solid var(--brand);border-radius:14px;padding:14px 16px;margin:10px 0 2px}.fz .cf-d h3{margin:0 0 4px;font-size:16px}.fz .cf-d p{margin:4px 0 10px;color:var(--ink-2);font-size:13.5px;line-height:1.5}.fz .cf-d .x{float:right}
  .fz .cf-d table{width:100%;border-collapse:collapse;font-size:13px;margin:6px 0 4px}.fz .cf-d th{text-align:right;font-weight:600;color:var(--ink-3);font-size:12px;padding:5px 8px;border-bottom:1px solid var(--line)}.fz .cf-d th:first-child,.fz .cf-d td:first-child{text-align:left}.fz .cf-d td{text-align:right;padding:5px 8px;border-bottom:1px solid var(--line);font-variant-numeric:tabular-nums}.fz .cf-d tr.hi td{background:#FFF6DD;font-weight:600}.fz .cf-d tr.tot td{font-weight:700;border-top:2px solid var(--ink-2)}.fz .cf-d td.neg{color:var(--bad)}.fz .cf-d .scroll{overflow-x:auto}
  .fz .cf-k b{display:block;font-size:22px;color:var(--brand)}.fz .cf-k b.bad{color:var(--bad)}.fz .cf-k span{font-size:12.5px;color:var(--ink-2);display:block}.fz .cf-k em{font-style:normal;font-size:12px;color:var(--ink-3)}
  .fz .cf-chk{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}.fz .cf-chk div{border-radius:12px;padding:10px 14px;border:1px solid #A9DCCB;background:var(--good-tint);font-size:13px}.fz .cf-chk div.bad{border-color:#F1B7AE;background:var(--bad-tint)}
  .fz .cf-chk b{display:block;font-size:14px}
  .fz .cf-t{width:100%;border-collapse:collapse;font-size:12.5px;font-variant-numeric:tabular-nums}.fz .cf-t th,.fz .cf-t td{padding:6px 8px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}
  .fz .cf-t th{position:sticky;top:0;background:#FAFBF9;font-size:11.5px;color:var(--ink-3);font-weight:600;white-space:normal;vertical-align:bottom}.fz .cf-t td:first-child,.fz .cf-t th:first-child{text-align:left;position:sticky;left:0;background:#fff}
  .fz .cf-t tr.yr td{background:#EEF1F5;font-weight:700;text-align:left}.fz .cf-t tr.pre td:first-child{border-left:3px solid #E5C24A}.fz .cf-t td.neg{color:var(--bad)}.fz .cf-t td.pos{color:var(--good)}
  .fz .cf-t tr.tot td{font-weight:700;border-top:2px solid var(--brand)}.fz .cf-t .mk{display:inline-block;font-size:10.5px;background:var(--brand-tint);color:var(--brand);border-radius:99px;padding:1px 7px;margin-left:4px;font-weight:600}
  .fz .cf-wrap{overflow:auto;max-height:70vh;border:1px solid var(--line);border-radius:12px;background:#fff}
  .fz svg.cf-ch{width:100%;height:auto}.fz svg.cf-ch text{font-size:11px;fill:var(--ink-3)}
  `;
  // ---- the input fields ----
  // k: input key (assume.x / ovr.x for the standard figures and consultant's figures); u: unit; cr: entered in crore;
  // pct: entered as a percent; need: needed for the call; kinds: which project types show it
  const ALL = ['sra', 'redevelopment', 'new'];
  const SECS = [
    { id: 'land', t: 'The plot', d: 'Where it is, its area, and any part given up for the road or the city', open: 1, f: [
      { k: 'cts', l: 'CTS / survey number', txt: 1, ph: 'e.g. 446C', hint: 'From the property card or 7/12' }, { k: 'village', l: 'Village and taluka', txt: 1, ph: 'e.g. Oshiwara, Andheri' },
      { k: 'grossPlot', l: 'Plot area', u: 'sq m', need: 1, hint: 'As on the property card or 7/12', w: 1 },
      { k: 'roadSetback', l: 'Road set-back / DP road', u: 'sq m' }, { k: 'dpRes', l: 'DP reservation', u: 'sq m' },
      { k: 'amenityPlot', l: 'Amenity plot handed over', u: 'sq m' }, { k: 'retained', l: 'Under structures that stay', u: 'sq m' },
      { k: 'road', l: 'Road width in front of the plot', sel: 'road', kinds: ['redevelopment', 'new'], when: () => !is3311(), w: 1, hint: 'Sets the basic FSI, premium FSI and TDR allowed' },
      { k: 'setbackTdr', l: 'TDR you get for road set-back or amenity handed over', u: 'sq m', w: 1, est: 'setback', hint: () => (ruleVal('setbackFactor') ? `Blank: ${+ruleVal('setbackFactor')} × (road set-back + amenity plot). Sells at ${pcs('tdrRealise')} of the ASR land rate. Type the architect's figure when you have it` : 'From the architect. Sells at a share of the ASR land rate (Standard figures)') }] },
    { id: 'slum', t: 'Slum survey (Annexure-II)', d: 'How many homes and shops are eligible for rehab', open: 1, kinds: ['sra'], when: () => !is3311(), f: [
      { k: 'tenRes', l: 'Eligible homes', u: 'nos', need: 1 }, { k: 'tenComm', l: 'Eligible shops', u: 'nos' },
      { k: 'papOverride', l: 'PAP tenements fixed by SRA', u: 'nos', ph: 'auto', hint: 'Blank: worked out from the density rule' },
      { k: 'amenityArea', l: 'Amenities built-up (balwadi, welfare centre, society office)', u: 'sq m' },
      { k: 'assume.raRes', l: 'Rehab component per home', u: 'sq m', opts: [[40, '40 sq m'], [45, '45 sq m'], [48, '48 sq m'], [50, '50 sq m (27.88 carpet × 1.2 × 1.5)']], w: 1, hint: 'Ask your architect which applies' }] },
    { id: 'members', t: 'Society members', d: 'The flats today and what they get in the new building', open: 1, kinds: ['redevelopment'], f: [
      { k: 'members', l: 'Flats', u: 'nos', need: 1 }, { k: 'shops', l: 'Shops', u: 'nos' },
      { k: 'existingCarpet', l: 'Existing carpet area of all members', u: 'sq ft', need: 1 }, { k: 'existingBUA', l: 'Existing built-up area', u: 'sq m', hint: 'For the 33(7)(B) incentive' },
      { k: 'extraPct', l: 'Extra carpet area offered', u: '%', hint: 'e.g. 30 = 30% more than today' }, { k: 'newCarpet', l: 'Or: new carpet area of all members', u: 'sq ft', ph: 'auto' }] },
    { id: 'fsi', t: 'Building rights and government rates', d: 'FSI and TDR (how much you can build) and the ready reckoner (ASR) rates', open: 1, f: [
      { k: 'scheme', l: 'Scheme', sel: 'scheme', kinds: ['sra', 'new'], when: () => mh(), w: 1, hint: () => (is3311() ? 'FSI on the whole plot: the zonal FSI, then half the balance as free sale and half earned by PTC tenements (bought from another scheme or built elsewhere) handed over' : 'Pick Reg. 33(11) when the sale area comes from PTC tenements') },
      { k: 'fsiTotal', l: 'FSI permissible', u: 'FSI', when: () => is3311(), rule: 'fsi3311' }, { k: 'assume.freeShare', l: 'Free sale share of the balance', u: '% (rest is earned by PTC)', pct: 1, std: 1, when: () => is3311(), rule: 'freeShare' },
      { k: 'ptcNos', l: 'PTC tenements handed over', u: 'nos', when: () => is3311(), hint: 'For the bank guarantee' }, { k: 'ptcRate', l: 'PTC cost', u: '₹ per sq m of PTC built-up', when: () => is3311(), need: 1, hint: 'Price to buy them from another scheme, or your cost to build them elsewhere' },
      { k: 'basicFSI', l: 'Basic FSI', u: 'FSI', kinds: ['redevelopment', 'new'], when: () => !is3311(), rule: 'basicFSI' }, { k: 'premiumFSI', l: 'Additional FSI on premium', u: 'FSI', kinds: ['redevelopment', 'new'], when: () => !is3311(), rule: 'premiumFSI' },
      { k: 'tdrFSI', l: 'TDR to buy (0 = none)', u: 'FSI', kinds: ['redevelopment', 'new'], when: () => !is3311(), rule: 'tdrFSI' }, { k: 'tdrBuyRate', l: 'TDR price', u: '₹ per sq ft', kinds: ['redevelopment', 'new'], when: () => !is3311() },
      { k: 'freeFSIArea', l: 'Free FSI used on the plot: road set-back benefit, construction TDR (not bought)', u: 'sq m', kinds: ['new'] },
      { k: 'assume.fungRes', l: 'Fungible premium', u: 'share of ASR', pct: 1, opts: [[0.5, '50% of ASR'], [0.6, '60% of ASR']], hint: 'Ask your architect which applies to this plot' },
      { k: 'asrLand', l: 'ASR (ready reckoner) open land rate', u: '₹ per sq m', need: 1, hint: 'For the plot\'s village and zone' }, { k: 'asrConstr', l: 'ASR construction rate', u: '₹ per sq m', kinds: ['sra'], when: () => !is3311(), need: 1, hint: 'RCC building rate for the same year' },
      { k: 'incManual', l: 'Incentive ratio from the architect', u: '×', kinds: ['sra'], when: () => !is3311(), ph: 'auto', hint: 'Blank: from the LR/RC band' },
      { k: 'tdrSaleRate', l: 'Price the TDR generated sells at', u: '₹ per sq ft', kinds: ['sra'], when: () => !is3311(), hint: 'When the sale area is more than the plot can hold' }] },
    { id: 'sales', t: 'Sale prices', d: 'What the flats, shops and parking sell for', open: 1, f: [
      { k: 'rateRes', l: 'Residential sale rate', u: '₹ per sq ft carpet', need: 1 }, { k: 'rateComm', l: 'Commercial sale rate', u: '₹ per sq ft', hint: 'Used when there is a commercial share' },
      { k: 'parkNos', l: 'Parking spaces sold', u: 'nos' }, { k: 'parkRate', l: 'Price per parking', u: '₹' },
      { k: 'saleableOverride', l: 'RERA carpet from the architect', u: 'sq ft', ph: 'auto', w: 1, hint: 'Replaces the carpet-to-built-up % below' }] },
    { id: 'build', t: 'Construction', d: 'What it costs to build, per sq ft', open: 1, f: [
      { k: 'rateSaleCon', l: 'Construction rate (sale building)', u: '₹ per sq ft built', need: 1, hint: 'With a substructure rate below, this is the superstructure rate' },
      { k: 'rateRehabCon', l: 'Construction rate (rehab building)', u: '₹ per sq ft built', kinds: ['sra'], when: () => !is3311(), need: 1 },
      { k: 'rateCommCon', l: 'Construction rate (shops)', u: '₹ per sq ft built', hint: 'Optional, when the shops cost less (little interior work). Blank: the sale building rate' },
      { k: 'rateParkCon', l: 'Parking levels and basements rate', u: '₹ per sq ft' }, { k: 'parkConArea', l: 'Parking levels and basements area', u: 'sq ft', hint: 'From the parking plans, all levels. Counted over and above the loading' },
      { k: 'rateSubCon', l: 'Substructure rate (basements, podium)', u: '₹ per sq ft', hint: 'Optional, for when parking is not entered above. Blank: one rate for the whole building. Leave blank if you entered the parking levels and basements' },
      { k: 'subArea', l: 'Substructure area', u: 'sq ft', ph: 'auto', hint: 'Used with the substructure rate. Blank: the loading area (sale built-up × the loading below)' },
      { k: 'assume.saleLoad', l: 'Loading on the sale building', u: 'lifts, lobby, staircase', pct: 1, opts: [40, 50, 60, 70, 80, 90, 100].map((v) => [v / 100, v + '%']) },
      { k: 'assume.rehabLoad', l: 'Loading on the rehab building', u: 'lifts, lobby, staircase', pct: 1, kinds: ['sra'], when: () => !is3311(), opts: [20, 25, 30, 35, 40, 50, 60, 70, 80, 90, 100].map((v) => [v / 100, v + '%']) },
      { k: 'assume.years', l: 'Project duration', u: 'from the first payment to the last sale', opts: [[3, '3 years'], [4, '4 years'], [5, '5 years']], w: 1, hint: 'Sets the cash flow, the interest and the IRR' },
      { k: 'landscapeArea', l: 'Landscaping and surroundings', u: 'sq ft', w: 1, hint: 'At ₹600 a sq ft (Standard figures)' }] },
    { id: 'rent', t: 'Rent, shifting and corpus', d: 'What you pay the families while the building goes up', open: 1, kinds: ['sra', 'redevelopment'], when: () => !is3311(), f: [
      { k: 'rentRes', l: 'Rent per family', u: '₹ a month', need: 1 }, { k: 'rentComm', l: 'Rent per shop', u: '₹ a month', kinds: ['sra'] },
      { k: 'rentNos', l: 'Families on rent', u: 'nos', kinds: ['sra'], ph: 'eligible homes', hint: 'Blank: the eligible homes' },
      { k: 'corpusPer', l: 'Corpus per member', u: '₹', kinds: ['redevelopment'] }, { k: 'shiftPer', l: 'Shifting per member', u: '₹', kinds: ['redevelopment'], rule: 'shiftRate' },
      { k: 'societyCost', l: 'Society fund and other payments', u: '₹ Cr', cr: 1, w: 1 }] },
    { id: 'lump', t: 'Land cost and one-time payments', d: 'In ₹ crore. Leave a box blank and the ERP estimates it (shown in grey); type the real figure when you have it', open: 1, f: [
      { k: 'landCost', l: 'Land cost or settlement with the earlier owner', u: '₹ Cr', cr: 1, w: 1, hint: 'Only you know this one. Blank = none' },
      { k: 'osdCost', l: 'Open space deficiency premium', u: '₹ Cr', cr: 1, est: 'osd', hint: () => (D.project.kind === 'new' ? 'Blank = none' : `Blank: ${pcs('osdPct')} of plot area × ASR land rate`) },
      { k: 'stairCost', l: 'Staircase, lift and lobby premium', u: '₹ Cr', cr: 1, est: 'stair', hint: () => `Blank: ${pcs('stairPct')} of ASR land rate on the sale built-up` },
      { k: 'cfoCost', l: 'CFO (fire) scrutiny fees', u: '₹ Cr', cr: 1, est: 'cfo', hint: () => `Blank: ₹${nf(ruleVal('cfoRate'))} per sq m built` },
      { k: 'moefCost', l: 'MoEF (environment) clearance', u: '₹ Cr', cr: 1, est: 'moef', hint: () => `Blank: ${cr(ruleVal('moefFee'))} when more than ${nf(ruleVal('moefMin'))} sq m is built, else none` },
      { k: 'aviationCost', l: 'Civil aviation NOC', u: '₹ Cr', cr: 1, hint: 'Only near the airport (height zone): often about ₹0.50 Cr. Blank = none' },
      { k: 'annexCost', l: 'Annexure-II certification', u: '₹ Cr', cr: 1, kinds: ['sra'], est: 'annex', hint: () => `Blank: ₹${nf(ruleVal('annexRate'))} per eligible home and shop` },
      { k: 'unearnedCost', l: 'Un-earned charges', u: '₹ Cr', cr: 1, when: () => is3311(), hint: 'Usually 40% of the difference in residential ASR rates × the PTC built-up. Blank = none' },
      { k: 'assessCost', l: 'Assessment / land under construction tax', u: '₹ Cr', cr: 1, est: 'luc', hint: () => `Blank: ${pcs('lucPct')} of plot × ASR a year, for ${+ruleVal('lucYears')} years` },
      { k: 'bgCost', l: 'Bank guarantee charges', u: '₹ Cr', cr: 1, est: 'bg', hint: () => (D.project.kind === 'sra' || is3311() ? `Blank: ${pcs('bgPct')} on ₹${nf(ruleVal('bgVal'))} per tenement` : 'Blank = none') },
      { k: 'plumbingCost', l: 'Plumbing and sanitary charges', u: '₹ Cr', cr: 1, hint: 'Your consultant\'s figure. Blank = none' },
      { k: 'prorataCost', l: 'Pro-rata charges for road set-back', u: '₹ Cr', cr: 1, hint: 'Your consultant\'s figure. Blank = none' },
      { k: 'legalCost', l: 'Legal charges', u: '₹ Cr', cr: 1, est: 'legal', hint: () => `Blank: ${cr(ruleVal('legalFee'))}` },
      { k: 'approvalsCost', l: 'Other approvals, stamp duty, liaison', u: '₹ Cr', cr: 1, hint: 'Your own figure. Blank = none' },
      { k: 'debtAmt', l: 'Average borrowing', u: '₹ Cr', cr: 1, est: 'debt', hint: () => `Blank: worked out year by year from the cash flow, at ${pcs('debtRate')} a year` },
      { k: 'contingency', l: 'Contingency', u: '₹ Cr', cr: 1, est: 'cont', hint: () => `Blank: ${pcs('contPct')} of all other costs` }] },
    { id: 'ovr', t: 'Consultant\'s figures', sub: 'Optional', d: 'Only if your consultant gave exact premiums. Blank: the ERP works them out', f: 'ovr' },
    { id: 'assume', t: 'Standard figures', sub: 'Optional', d: 'Rates set by the rules. Change only if your architect or CA advises', f: 'assume' },
    { id: 'notes', t: 'Notes', sub: 'Optional', d: 'Anything to remember about this option', f: [{ k: 'notes', l: 'Notes', area: 1, w: 1 }] },
  ];
  // the standard figures: [key, label, unit, percent?, kinds]
  const STD = [
    ['fungPct', 'Fungible FSI', '%', 1], ['commShare', 'Commercial share of the sale area', '%', 1], ['effPct', 'RERA carpet to built-up', '%', 1],
    ['raComm', 'Rehab component per shop', 'sq m', 0, ['sra']], ['compFactor', 'Factor on the amenities built-up', '×', 0, ['sra']], ['density', 'Minimum density', 'per hectare', 0, ['sra']],
    ['fsiCap', 'Most FSI on the plot (0 = no limit)', 'FSI', 0, ['sra']], ['basicFSI', 'Zonal (basic) FSI', 'FSI', 0, ['sra']], ['bgVal', 'Bank guarantee per tenement', '₹', 0, ['sra', 'new']], ['bgPct', 'Bank guarantee commission', '%', 1, ['sra', 'new']], ['corpusRate', 'Corpus per rehab home', '₹', 0, ['sra']],
    ['redevIncPct', 'Incentive: share of existing built-up', '%', 1, ['redevelopment']], ['redevIncPerTen', 'Incentive: per member', 'sq m', 0, ['redevelopment']],
    ['premPct', 'Premium FSI charge', '% of ASR', 1, ['redevelopment', 'new']], ['fungRes', 'Fungible premium, residential', '% of ASR', 1], ['fungComm', 'Fungible premium, commercial', '% of ASR', 1],
    ['infraPct', 'Infrastructure charges', '% of ASR', 1], ['devLandPct', 'Development charges, land', '% of ASR', 1], ['devResPct', 'Development charges, residential', '% of ASR', 1], ['devCommPct', 'Development charges, commercial', '% of ASR', 1],
    ['cessPct', 'Labour cess', '% of construction', 1], ['waterRate', 'Water and sewerage', '₹ per sq m', 0], ['pcoRate', 'PCO charges', '₹ per sq m', 0], ['lucPct', 'Land under construction tax', '% a year', 1], ['lucYears', 'Years of that tax', 'years', 0],
    ['rentMonths', 'Transit period', 'months', 0, ['sra', 'redevelopment']], ['rentEsc', 'Rent increase each year', '%', 1, ['sra', 'redevelopment']], ['rentBrok', 'Brokerage on rent', 'months', 0, ['sra', 'redevelopment']], ['shiftRate', 'Shifting allowance', '₹ each', 0, ['sra', 'redevelopment']], ['shiftTimes', 'Shiftings (out and back)', 'times', 0, ['sra', 'redevelopment']], ['rentGst', 'GST on rent and shifting', '%', 1, ['sra', 'redevelopment']],
    ['landscapeRate', 'Landscaping rate', '₹ per sq ft', 0], ['setbackFactor', 'TDR for land handed over (road set-back, amenity)', '× the area', 0], ['tdrRealise', 'Set-back TDR sells at', '% of ASR', 1], ['contPct', 'Contingency when not entered', '% of costs', 1],
    ['osdPct', 'Open space deficiency premium (estimate)', '% of plot × ASR', 1, ['sra', 'redevelopment']], ['stairPct', 'Staircase, lift and lobby premium (estimate)', '% of ASR on sale built-up', 1],
    ['cfoRate', 'CFO (fire) scrutiny fee (estimate)', '₹ per sq m built', 0], ['moefFee', 'MoEF clearance (estimate)', '₹', 0], ['moefMin', 'MoEF needed above', 'sq m built', 0],
    ['annexRate', 'Annexure-II certification (estimate)', '₹ per eligible tenement', 0, ['sra']], ['legalFee', 'Legal charges (estimate)', '₹', 0],
    ['archPct', 'Architect and consultants', '% of construction', 1], ['archGst', 'GST on fees', '%', 1], ['mktPct', 'Marketing and brokerage', '% of revenue', 1], ['mktGst', 'GST on marketing', '%', 1],
    ['ohPct', 'Admin and overheads', '% of revenue', 1], ['miscPct', 'Miscellaneous', '% of revenue', 1], ['debtRate', 'Interest rate', '% a year', 1], ['debtYears', 'Borrowing period when you enter the borrowing (0 = the whole project)', 'years', 0],
    ['target', 'Margin on cost for "go ahead"', '%', 1], ['amber', 'Lowest margin worth a careful look', '%', 1], ['hurdle', 'IRR wanted', '%', 1], ['disc', 'Discount rate for NPV', '%', 1],
  ];
  const LUMPK = ['land', 'osd', 'stair', 'cfo', 'moef', 'aviation', 'annex', 'legal', 'approvals', 'unearned', 'plumbing', 'prorata', 'bg', 'luc'];
  const mh = () => /maharashtra/i.test(D.project.state || '') || /DCPR/.test(D.rules.code || '');
  const is3311 = () => inputs.scheme === '3311' && ['sra', 'new'].includes(D.project.kind);
  const num = (v) => (isFinite(+v) ? +v : 0);
  const kindOk = (x) => (!x.kinds || x.kinds.includes(D.project.kind)) && (!x.when || x.when());
  const get = (k) => { const [a, b] = k.split('.'); return b ? (inputs[a] || {})[b] : inputs[a]; };
  const set = (k, v) => { const [a, b] = k.split('.'); if (b) { inputs[a] = { ...(inputs[a] || {}) }; if (v === '' || v == null) delete inputs[a][b]; else inputs[a][b] = v; } else if (v === '' || v == null) delete inputs[a]; else inputs[a] = v; };
  const show = (v, f) => (v == null || v === '' ? '' : f.cr ? +(v / 1e7).toFixed(4) : f.pct ? +(v * 100).toFixed(4) : v);
  const read = (s, f) => { const t = String(s).replace(/[,₹\s]/g, ''); if (t === '') return ''; const n = Number(t); if (!isFinite(n)) return s; return f.cr ? Math.round(n * 1e7) : f.pct ? n / 100 : n; };
  const pcs = (k) => +(ruleVal(k) * 100).toFixed(2) + '%';
  // the estimate shown in a blank one-time payment box (from the last result)
  const estOf = (k) => (!R ? null : k === 'setback' ? (R.setbackTdrAuto ? R.setbackTdr : null) : k === 'debt' ? (R.debtAuto ? R.debt : null) : k === 'cont' ? (R.contAuto ? R.cont : null) : R.lumpEst ? R.lumpEst[k] : null);
  const roadFig = () => { const r = D.rules.roads.find((x) => x.key === (inputs.road || D.rules.road)); return r ? { basicFSI: r.basic, premiumFSI: r.premium, tdrFSI: r.tdr } : {}; };
  const ruleVal = (k) => (k in roadFig() ? roadFig()[k] : D.rules.assume[k]);

  function field(f) {
    const id = 'fz_' + f.k.replace('.', '_'), v = get(f.k);
    const lab = `<label for="${id}">${esc(f.l)}${f.need ? '<b class="fz-req" title="Needed for the result"> *</b>' : ''}${f.u ? ` <i>${esc(f.u)}</i>` : ''}</label>`;
    let el;
    if (f.sel === 'road') el = `<select id="${id}" data-k="road" class="cl">${D.rules.roads.length ? D.rules.roads.map((r) => `<option value="${r.key}" ${(v || D.rules.road) === r.key ? 'selected' : ''}>${esc(r.label)} · FSI ${r.basic} + ${r.premium} premium + ${r.tdr} TDR</option>`).join('') : '<option value="">Not used in this state</option>'}</select>`;
    else if (f.sel === 'scheme') el = `<select id="${id}" data-k="scheme" class="cl" ${D.canEdit ? '' : 'disabled'}><option value="">${D.project.kind === 'sra' ? 'SRA 33(10): rehab on the plot' : 'Standard: FSI by road width'}</option><option value="3311" ${v === '3311' ? 'selected' : ''}>Reg. 33(11): sale in lieu of PTC tenements</option></select>`;
    else if (f.opts) { const cur = v == null || v === '' ? ruleVal(f.k.split('.').pop()) : v; el = `<select id="${id}" data-k="${f.k}" class="cl" ${D.canEdit ? '' : 'disabled'}>${(f.opts.some(([ov]) => Math.abs(ov - cur) < 1e-9) || cur == null ? f.opts : [...f.opts, [+cur, f.pct ? +(cur * 100).toFixed(2) + '%' : String(cur)]].sort((x, y) => x[0] - y[0])).map(([ov, ol]) => `<option value="${ov}" ${Math.abs(+cur - ov) < 1e-9 ? 'selected' : ''}>${esc(ol)}</option>`).join('')}</select>`; }
    else if (f.txt) el = `<input id="${id}" data-k="${f.k}" value="${esc(v || '')}" placeholder="${esc(f.ph || '')}" maxlength="120" class="cl" ${D.canEdit ? '' : 'disabled'}>`;
    else if (f.area) el = `<textarea id="${id}" data-k="${f.k}" rows="3" maxlength="2000">${esc(v || '')}</textarea>`;
    else el = `<input id="${id}" data-k="${f.k}" inputmode="decimal" value="${esc(show(v, f))}" placeholder="${esc(f.est ? estPh(f) : f.ph || (f.rule != null ? show(ruleVal(f.rule), f) : ''))}" class="${f.std || f.rule || f.ph === 'auto' ? '' : 'cl'}${f.need ? ' need' : ''}" ${D.canEdit ? '' : 'disabled'}>`;
    const h = typeof f.hint === 'function' ? f.hint() : f.hint;
    return `<div class="${f.w ? 'w' : ''}">${lab}${el}${h ? `<div class="fz-hint">${esc(h)}</div>` : ''}</div>`;
  }
  const FMAP = {}; // data-k → field (for reading)
  function fieldsOf(s) {
    if (s.f === 'ovr') return D.prem.filter(([k]) => !LUMPK.includes(k) && (is3311() || k !== 'ptc')).map(([k, l]) => ({ k: 'ovr.' + k, l, u: '₹ Cr', cr: 1, std: 1, ph: R && R.premAuto ? nf(R.premAuto[k] / 1e7, 2) : '' }));
    if (s.f === 'assume') return STD.filter((x) => !x[4] || x[4].includes(D.project.kind)).map(([k, l, u, pct]) => ({ k: 'assume.' + k, l, u, pct, std: 1, ph: show(ruleVal(k), { pct }) }));
    return s.f.filter(kindOk);
  }
  function inputsHtml() {
    let step = 0;
    const how = `<div class="fz-how"><b class="t">How to fill this in</b><ol>
      <li>Fill the <span class="sw"></span><b>yellow boxes</b> step by step, top to bottom. Boxes marked <b class="fz-req">*</b> are needed for a result.</li>
      <li>Pick from the drop-downs what your architect advises (rehab area per home, loading). Tap any <b>?</b> to see what a word means.</li>
      <li>The result on the right updates as you type. Press <b>Save</b>, then <b>Download report (PDF)</b> to share it.</li></ol></div>`;
    if (tab === 'plan') return planHtml();
    return (tab === 'area' ? how : '') + SECS.filter(kindOk).filter((s) => (TAB_SECS[tab] || []).includes(s.id)).map((s) => {
      const fs = fieldsOf(s); fs.forEach((f) => (FMAP[f.k] = f));
      const mh = D.project.kind === 'sra' || /maharashtra/i.test(D.project.state || '');
      const asr = mh ? `<details class="fz-asr" ${inputs.asrLand ? "" : "open"}><summary>Where to find the ready reckoner (ASR) rates</summary><ol>
        <li>Open the Maharashtra IGR site: <a href="https://igrmaharashtra.gov.in" target="_blank" rel="noopener">igrmaharashtra.gov.in</a>, and choose <b>eASR</b> (annual statement of rates).</li>
        <li>Pick the <b>year</b> (the current one), then the <b>district</b>, <b>taluka</b> and <b>village</b> of the plot. The village is on the property card or 7/12.</li>
        <li>Pick the <b>zone</b> the plot falls in. Your architect or the CTS number tells you which.</li>
        <li>Copy the <b>open land</b> rate into the first yellow box below, and the <b>construction</b> rate (the RCC one) into the second. Both are in ₹ per sq m.</li></ol>
        <div style="margin-top:6px">The ERP does not fill these in for you because the rates change every year and differ zone by zone. Once entered here, every new option for this project starts with them.</div></details>`
        : `<div class="fz-asr"><b>Government rates:</b> enter your state's guidance value (circle rate) for the plot's area in ₹ per sq m. Your sub-registrar office or the state registration website lists it.</div>`;
      const extra = s.id === 'fsi' ? `<div class="fz-note">${esc(D.rules.code)}. ${esc(D.rules.note)}</div>${asr}` : s.id === 'assume' && D.canRules ? `<div class="w"><button type="button" class="ghost small" id="fzRules">Make these the company's starting figures for ${esc(D.project.state || 'this state')}</button><div class="fz-hint">Every new option in a ${esc(D.project.state || '')} project then starts from them.${D.rules.own.length ? ` ${D.rules.own.length} figure${D.rules.own.length === 1 ? ' is' : 's are'} already the company's own.` : ''}</div></div>` : '';
      return `<details class="fz-sec" data-sec="${s.id}" ${s.open ? 'open' : ''}><summary><span class="l">${s.open ? `<span class="n">${++step}</span>` : ''}<span class="st">${esc(s.t)}${s.d ? `<em>${esc(s.d)}</em>` : ''}</span></span>${s.sub ? `<small>${esc(s.sub)}</small>` : ''}</summary><div class="fz-f">${extra}${fs.map(field).join('')}</div></details>`;
    }).join('');
  }

  // ---- the results ----
  function tableHtml(sec, opts = {}) {
    if (!sec || !sec.rows) return '<p class="small muted" style="margin:0">Not worked out yet.</p>';
    const n = sec.cols.length;
    return `<table class="fz-t">${sec.cols.some(Boolean) ? `<tr>${sec.cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>` : ''}${sec.rows.map((r, k) => `<tr class="${/in all$/.test(r[0]) ? 'tot' : ''}">${r.map((c, j) => {
      let cls = '';
      if (opts.sens && j > 0) { const v = R.sens.grid[k][j - 1]; cls = (v >= R.target ? 'g' : v >= R.amber ? 'a' : 'r') + (R.sens.con[k] === 0 && R.sens.sale[j - 1] === 0 ? ' base' : ''); }
      return `<td class="${cls}">${esc(String(c).replace(/Rs\. /g, '₹'))}</td>`; }).join('')}${n > r.length ? '<td></td>'.repeat(n - r.length) : ''}</tr>`).join('')}</table>`;
  }
  const kpis = (list) => `<div class="fz-k">${list.map(([v, l, t]) => `<div title="${esc(t)}"><b>${v}</b><span>${esc(l)}</span><span class="d">${esc(t)}</span></div>`).join('')}</div>`;
  const T = (t, inner, sub) => `<div class="panel" style="margin:0;min-width:0"><h2 class="sm">${esc(t)}</h2>${sub ? `<p class="small muted" style="margin:0 0 8px">${sub}</p>` : ''}<div style="overflow-x:auto">${inner}</div></div>`;
  function secs() { const S = {}; (R.sections || []).forEach((x) => { S[x.title] = x; S[x.title.split(' (')[0]] = x; }); return S; }
  function callHtml() {
    return `<div class="fz-call ${TONE[R.status]}"><b>${esc(R.verdict)}</b><span>${esc(R.why)}</span></div>${R.warn.map((w) => `<div class="fz-warn">${esc(w)}</div>`).join('')}`;
  }
  function resultsHtml() {
    if (!R) return '<div class="panel muted">Working it out…</div>';
    const S = secs();
    if (tab === 'area') return `${callHtml()}
      ${kpis([[nf(R.saleable), 'Saleable carpet (sq ft)', 'The area you can sell'], [R.fsiAchieved.toFixed(2), 'FSI used (without fungible)', 'Built-up area counted ÷ plot area'],
        ...(R.tdrGen ? [[nf(R.tdrGen * 10.7639), 'TDR generated (sq ft)', 'Building rights left over that you can sell']] : []), ...(R.tdrBuyArea ? [[nf(R.tdrBuyArea * 10.7639), 'TDR to buy (sq ft)', 'Building rights you must buy']] : []),
        ...(R.freeFSIArea ? [[nf(R.freeFSIArea * 10.7639), 'Free FSI used (sq ft)', 'Road set-back benefit, construction TDR: not bought']] : []), [cr(R.revenue), 'Revenue', 'All sales: flats, shops, parking and TDR']])}
      ${T('Area statement: FSI and TDR', tableHtml(S['Area statement: FSI and TDR']))}
      ${T('Revenue', tableHtml(S.Revenue))}
      <div class="fz-next"><button type="button" data-goto="cost">Next: Costs & Profitability →</button></div>`;
    if (tab === 'cost') {
      const max = Math.max(1, ...R.cats.map((c) => c[1]));
      return `${callHtml()}
      ${R.status === 'INCOMPLETE' ? '' : `<div class="fz-plain"><b>In plain words:</b> the project earns ${cr(R.revenue)} and costs ${cr(R.total)}, leaving ${cr(R.profit)} of profit, that is ₹${Math.round((R.margin || 0) * 100)} for every ₹100 spent.
        ${R.breakeven ? ` Flats must sell at <b>₹${nf(R.breakeven)}</b> a sq ft (carpet) just to cover the cost, and at <b>₹${nf(R.minRate)}</b> to reach your ${pc(R.target)} target. You have entered ₹${nf(inputs.rateRes)}.` : ''}</div>`}
      ${kpis([[cr(R.revenue), 'Revenue', 'All sales'], [cr(R.total), 'Total cost', 'Everything you spend, including premiums, rent and interest'], [cr(R.profit), 'Profit', 'Revenue minus total cost'], [pc(R.margin), 'Margin on cost', 'Profit ÷ total cost'],
        [pc(R.marginRev), 'Margin on sales', 'Profit ÷ revenue'], [R.irr == null ? '—' : pc(R.irr), 'IRR (yearly return)', 'The yearly return on the money put in'], [cr(R.peak), 'Fund requirement', 'Most money out of pocket at one time'], ['₹' + nf(R.costPsf), 'Cost per sq ft sold', 'Total cost ÷ saleable carpet']])}
      ${T('Where the money goes', `<div class="fz-bars">${R.cats.map(([l, v]) => `<div class="fz-bar"><span>${esc(l)}</span><u><i style="width:${Math.max(1, v / max * 100).toFixed(1)}%"></i></u><b>${cr(v)}</b></div>`).join('')}</div>`)}
      ${T('Costs', tableHtml(S.Costs))}
      ${T('Rates to watch', tableHtml(S['Rates to watch']))}
      ${T('What if: margin on cost', tableHtml(S['What if: margin on cost'], { sens: 1 }), `Sale rate across, construction cost down. Green meets the ${pc(R.target)} target; amber is above ${pc(R.amber)}.`)}
      <div class="fz-next"><button type="button" data-goto="plan">Next: Sales & Payment Plan →</button></div>`;
    }
    if (tab === 'plan') return planResults();
    return '';
  }
  // ---- sales and payment plan ----
  const PL = () => inputs.plan;
  const stageList = () => [...D.planMeta.stages, ...D.planMeta.sra];
  const ymAdd = (ym, k) => { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + k, 1)); return d.toISOString().slice(0, 7); };
  const ymDiff = (a, b) => { const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); };
  const stageM = (k) => { const m = (PL().m || {})[k]; return m != null ? m : (R && R.cfq ? R.cfq.stages[k] : D.planDefaults.m[k]); };
  const tot = (a) => a.reduce((x, v) => x + (+v || 0), 0);
  const totCls = (v) => (Math.abs(v - 100) < 0.05 ? 'ok' : 'bad');
  function planHtml() {
    if (!PL()) return `<div class="panel"><h2 class="sm">Plan how the project sells and gets paid</h2>
      <p class="muted" style="margin:0 0 10px">Tell the ERP when you launch, how much you expect to sell each quarter, and your payment plan. It works out when the money really comes in, and with every cost on its own date it gives the cash flow by quarter and the funds you will need, from day one.</p>
      ${D.canEdit ? '<button type="button" id="plStart">Start with our standard plan</button>' : '<p class="muted">No plan entered for this option.</p>'}</div>`;
    const p = PL(), comm = R && R.saleableComm > 0;
    const qGrid = (key, arr) => `<div class="pl-grid">${arr.map((v, k) => `<label>Q${k + 1}<input data-plq="${key}" data-i="${k}" inputmode="decimal" value="${+(+v).toFixed(2)}"><small>${R ? nf((key === 'comm' ? R.saleableComm : R.saleableRes) * v / 100) + ' sq ft' : ''}</small></label>`).join('')}</div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:6px"><span class="pl-tot ${totCls(tot(arr))}">Total ${+tot(arr).toFixed(1)}%${Math.abs(tot(arr) - 100) < 0.05 ? ' ✓' : ' (should be 100%)'}</span>
      <span class="fz-chips"><button type="button" class="ghost" data-plfill="${key}:even8">Even over 8 quarters</button><button type="button" class="ghost" data-plfill="${key}:even12">Even over 12</button><button type="button" class="ghost" data-plfill="${key}:launch">Strong launch, then steady</button><button type="button" class="ghost" data-plq-add="${key}">+ quarter</button>${arr.length > 1 ? `<button type="button" class="ghost" data-plq-del="${key}">− quarter</button>` : ''}</span></div>`;
    const st = stageList().map(([k, l]) => `<span>${esc(l)}<em>month ${stageM(k)} from the start</em></span><input type="month" data-plst="${k}" value="${ymAdd(p.start, stageM(k))}">`).join('');
    const payTbl = (key) => { const list = p[key]; return `<table class="pl-pay"><tr><th style="text-align:left">Step</th><th>%</th><th style="text-align:left">Falls due</th><th></th></tr>${list.map((x, k) => `<tr><td><input data-pk="${key}" data-plp="${k}" data-f="n" value="${esc(x.n)}" maxlength="60"></td><td class="p"><input data-pk="${key}" data-plp="${k}" data-f="p" inputmode="decimal" value="${+(+x.p).toFixed(2)}"></td>
      <td><select data-pk="${key}" data-plp="${k}" data-f="at">${D.planMeta.at.map(([a, l]) => `<option value="${a}" ${x.at === a ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></td><td class="x"><button type="button" class="ghost small" data-pk="${key}" data-plp-del="${k}" title="Remove">×</button></td></tr>`).join('')}</table>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:6px"><span class="pl-tot ${totCls(tot(list.map((x) => x.p)))}">Total ${+tot(list.map((x) => x.p)).toFixed(1)}%</span>
      <span class="fz-chips"><button type="button" class="ghost" data-pk="${key}" data-plp-add="1">+ step</button><button type="button" class="ghost" data-pk="${key}" data-plpay="clp">Construction-linked (standard)</button><button type="button" class="ghost" data-pk="${key}" data-plpay="2080">20 : 80</button><button type="button" class="ghost" data-pk="${key}" data-plpay="1090">10 : 90</button></span></div>`; };
    const pay = `${comm ? '<label>Flats</label>' : ''}${payTbl('pay')}${comm ? `<div style="margin-top:12px"><label><input type="checkbox" id="plPayCommSame" style="width:auto;margin-right:6px" ${p.payComm ? '' : 'checked'}>Shops pay on the same plan as the flats</label>${p.payComm ? `<label>Shops</label>${payTbl('payComm')}` : ''}</div>` : ''}`;
    const premL = ['Pre-IOD', 'IOD', 'CC', 'Plinth (further CC)', 'OC'];
    return `<details class="fz-sec" open><summary><span class="l"><span class="n">1</span><span class="st">Timeline<em>When the project starts, gets its approvals, launches and is handed over</em></span></span></summary><div class="fz-f">
        <div class="w"><label for="plStart0">Project start <i>land bought, or society / slum consent signed</i></label><input type="month" id="plStart0" value="${esc(p.start)}"></div>
        <div class="w pl-st">${st}</div>
        <div class="w"><label>Approval path <i>each step and its date; shown on the cash flow</i></label><table class="pl-pay">${(p.steps || []).map((x, k) => `<tr><td><input data-pls="${k}" data-f="n" value="${esc(x.n)}" maxlength="80"></td><td style="width:160px"><input type="date" data-pls="${k}" data-f="d" value="${esc(x.d)}"></td><td class="x"><button type="button" class="ghost small" data-pls-del="${k}" title="Remove">×</button></td></tr>`).join('')}</table>
          <button type="button" class="ghost small" data-pls-add="1" style="margin-top:6px">+ step</button></div>
        <div class="fz-note">Costs start at the project start (land, permissions, rent). Sales start at launch: quarters before it show as P1, P2…, the launch quarter is Q1.</div></div></details>
      <details class="fz-sec" open><summary><span class="l"><span class="n">2</span><span class="st">Sales plan<em>How much of the saleable area you expect to sell in each quarter from launch</em></span></span></summary><div class="fz-f">
        <div class="w"><label>Flats${R ? ` <i>${nf(R.saleableRes)} sq ft carpet at ₹${nf(inputs.rateRes)} today</i>` : ''}</label>${qGrid('res', p.res)}</div>
        ${comm ? `<div class="w"><label><input type="checkbox" id="plCommSame" style="width:auto;margin-right:6px" ${p.comm ? '' : 'checked'}>Shops sell on the same plan as the flats</label>${p.comm ? `<label>Shops <i>${nf(R.saleableComm)} sq ft</i></label>${qGrid('comm', p.comm)}` : ''}</div>` : ''}
        <div><label for="plEsc">Price rise <i>% a year</i></label><input id="plEsc" inputmode="decimal" value="${+(p.esc * 100).toFixed(2)}"><div class="fz-hint">Each quarter sells at the rate of that quarter</div></div>
        <div><label for="plMkt">Marketing spent around launch <i>% of the marketing budget</i></label><input id="plMkt" inputmode="decimal" value="${+(p.mktLaunch * 100).toFixed(1)}"><div class="fz-hint">The rest is spent with each sale (brokerage)</div></div></div></details>
      <details class="fz-sec" open><summary><span class="l"><span class="n">3</span><span class="st">Payment plan<em>What the buyer pays at each stage</em></span></span></summary><div class="fz-f"><div class="w">${pay}<div class="fz-hint">A flat sold after a stage is reached pays that stage's share at once.</div></div></div></details>
      <details class="fz-sec"><summary><span class="l"><span class="st">When the premiums are paid<em>% of the premiums and charges at each approval</em></span></span><small>Optional</small></summary><div class="fz-f">
        ${premL.map((l, k) => `<div><label>${l} <i>%</i></label><input data-plprem="${k}" inputmode="decimal" value="${+(+p.prem[k]).toFixed(2)}"></div>`).join('')}
        <div class="w pl-tot ${totCls(tot(p.prem))}">Total ${+tot(p.prem).toFixed(1)}%</div></div></details>`;
  }
  function chart(rows, series, h = 190) {
    // grouped bars per quarter, with an optional line (running total); values in ₹
    const W = Math.max(900, rows.length * 52), L = 52, B = 26, top = 10, vals = rows.flatMap((r) => series.map((x) => x.f(r)));
    const mx = Math.max(1, ...vals.map(Math.abs)), mn = Math.min(0, ...vals);
    const y = (v) => top + (mx - v) / (mx - mn || 1) * (h - top - B), bw = (W - L - 8) / rows.length;
    let g = '';
    for (const t of [mx, (mx + mn) / 2, mn]) g += `<line x1="${L}" x2="${W}" y1="${y(t)}" y2="${y(t)}" stroke="#E4E7EB"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${(t / 1e7).toFixed(0)} Cr</text>`;
    rows.forEach((r, k) => {
      const x0 = L + k * bw;
      series.filter((x) => !x.line).forEach((x, j, arr) => { const v = x.f(r), w = (bw - 6) / arr.length; g += `<rect x="${x0 + 3 + j * w}" y="${Math.min(y(v), y(0))}" width="${Math.max(1, w - 1)}" height="${Math.abs(y(v) - y(0))}" fill="${x.c}" rx="2"><title>${esc(r.label)} · ${esc(x.n)}: ${cr(v)}</title></rect>`; });
      if (k % Math.ceil(rows.length / 16) === 0) g += `<text x="${x0 + bw / 2}" y="${h - 8}" text-anchor="middle">${esc(r.label)}</text>`;
    });
    series.filter((x) => x.line).forEach((x) => { g += `<polyline fill="none" stroke="${x.c}" stroke-width="2" points="${rows.map((r, k) => `${L + k * bw + bw / 2},${y(x.f(r))}`).join(' ')}"/>`; });
    g += `<line x1="${L}" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="#9AA3AE"/>`;
    return `<div style="overflow-x:auto"><svg class="cf-ch" viewBox="0 0 ${W} ${h}" style="min-width:${Math.min(W, 700)}px;max-height:${h + 40}px">${g}</svg></div><div class="small muted">${series.map((x) => `<span style="display:inline-flex;align-items:center;gap:5px;margin-right:12px"><i style="width:12px;height:${x.line ? 3 : 10}px;background:${x.c};display:inline-block;border-radius:2px"></i>${esc(x.n)}</span>`).join('')}</div>`;
  }
  function planResults() {
    if (!PL()) return `<div class="fz-plain">Once you start a plan, this side shows what sells each quarter, the price, and when the money comes in.</div>`;
    if (!R || !R.cfq) return '<div class="panel muted">Working it out…</div>';
    const q = R.cfq, sales = q.quarters.filter((x) => !x.pre || x.booked);
    const rows = q.quarters.filter((x) => x.booked || x.inflow);
    return `${q.notes.map((w) => `<div class="fz-plain">${esc(w)}</div>`).join('')}
      ${kpis([[cr(q.revSales), 'Sales value', `Flats, shops and parking, with the price rise of ${pc(R.plan.esc)} a year`], [cr(R.priceRise), 'From the price rise', 'Sales value above today\'s prices'], [q.launchLabel, 'Launch', 'Sales start'], [cr(q.peak), 'Fund requirement', q.peakLabel || '']])}
      ${T('Sold and collected by quarter', chart(rows, [{ n: 'Sold (booked)', c: '#7A5CA8', f: (r) => r.booked }, { n: 'Collected', c: '#2F8F9A', f: (r) => r.inflow }]), 'What is booked each quarter, and the cash that comes in as the building reaches each stage of the payment plan.')}
      ${T('By quarter', `<table class="fz-t"><tr><th>Quarter</th><th>Sold</th><th>Booked</th><th>Collected</th></tr>${rows.map((r) => { const k = r.label.startsWith('Q') ? +r.label.slice(1) - 1 : -1; const pctv = k >= 0 ? (R.plan.res[k] || 0) : 0; return `<tr><td>${esc(r.label)} <span class="muted">${esc(r.from)}–${esc(r.to)}</span></td><td>${pctv ? +pctv.toFixed(1) + '%' : '—'}</td><td>${r.booked ? cr(r.booked) : '—'}</td><td>${cr(r.inflow)}</td></tr>`; }).join('')}
        <tr class="tot"><td>Sales in all</td><td>${+tot(R.plan.res).toFixed(1)}%</td><td>${cr(q.revSales)}</td><td>${cr(q.inflowTotal)}</td></tr></table>`)}
      <div class="fz-next"><button type="button" data-goto="cash">Next: Cash Flow →</button></div>`;
  }
  // ---- the cash flow ----

  // ---- the cash-flow boxes, each opening the working behind its figure ----
  const asm = (k) => (R && R.assume && R.assume[k] != null ? R.assume[k] : ruleVal(k));
  const HEADS = [['land', 'Land'], ['prem', 'Premiums & approvals'], ['rent', 'Rent, shifting & corpus'], ['rcon', 'Rehab building'], ['scon', 'Sale building'], ['prof', 'Architects & consultants'], ['mkt', 'Marketing & brokerage'], ['oh', 'Overheads'], ['cont', 'Contingency']];
  const qn = (r) => `${r.label} <span class="muted">${esc(r.from.slice(0, 3))}–${esc(r.to)}</span>`;
  const crs = (v) => (v < 0 ? '−' : '') + cr(Math.abs(v));
  const cv = (v) => `<td class="${v < -1e5 ? 'neg' : ''}">${Math.abs(v) < 5e4 ? '—' : crs(v)}</td>`;
  const dTable = (cols, rows) => `<div class="scroll"><table><thead><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  function cashBoxes(q, be) {
    return [['peak', cr(q.peak), 'Fund requirement', `The lowest point of the running total, with interest: ${q.peakLabel || '—'}`, 1],
      ['pre', cr(q.preSpend), 'Spent before launch', `Land, approvals${R.rehabRel ? ', rent' : ''} and work before sales start`],
      ['int', cr(q.interest), 'Interest', `At ${pc(asm('debtRate'))} a year on the money out of pocket, month by month`],
      ['be', esc(be), 'Cash breaks even', 'From here the running total stays above zero'],
      ['irr', R.irr == null ? '—' : pc(R.irr), 'IRR', 'Yearly return on the money put in, from the monthly cash flow'],
      ['profit', cr(R.profit), 'Profit after interest', `${pc(R.margin)} on cost · ${pc(R.marginRev)} on sales`],
      ['maxq', q.maxQuarter ? cr(q.maxQuarter.spend) : '—', "Biggest quarter's spend", q.maxQuarter ? `${q.maxQuarter.label} (${q.maxQuarter.from}–${q.maxQuarter.to})` : ''],
      ['len', `${Math.ceil(q.months.length / 3)} quarters`, 'Project length', `${q.quarters[0].from} to ${q.quarters[q.quarters.length - 1].to}`]];
  }
  function cashDetail(k, q, be) {
    const Q = q.quarters, peakI = Q.reduce((b, r, j) => (r.cum < Q[b].cum ? j : b), 0), rate = asm('debtRate');
    const heads = (rows) => HEADS.map(([h, l]) => [l, rows.reduce((x, r) => x + r.out[h], 0)]).filter(([, v]) => Math.abs(v) >= 5e4);
    const monthOf = (m) => { const [y, mo] = q.start.split('-').map(Number), d = new Date(Date.UTC(y, mo - 1 + m, 1)); return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
    let h = '', p = '', body = '';
    if (k === 'peak') {
      // worked month by month, to the month the running total is lowest, so the parts add up to the figure on the box
      const M = q.months, pm = M.reduce((b, r, j) => (r.cum < M[b].cum ? j : b), 0), upto = M.slice(0, pm + 1);
      const spent = heads(upto), inn = upto.reduce((x, r) => x + r.inflow, 0), intr = upto.reduce((x, r) => x + r.interest, 0), out = spent.reduce((x, [, v]) => x + v, 0);
      const pq = Q.find((r) => r.q === Math.floor((pm + ((Number(q.start.split('-')[1]) - 1) % 3)) / 3)) || Q[peakI], pqi = Q.indexOf(pq);
      h = 'Fund requirement'; p = `The most money out of pocket at one time: ${cr(q.peak)}, reached in ${monthOf(pm)} (${esc(pq.label)}). This is what equity, a loan or both must cover. After this, buyers' payments bring in more each month than goes out, so the gap closes.`;
      body = `<h4 style="margin:10px 0 2px">How the gap builds up, ${esc(Q[0].from)} to ${monthOf(pm)}</h4>` + dTable(['', 'Amount'], [...spent.map(([l, v]) => `<tr><td>${esc(l)}</td>${cv(-v)}</tr>`), `<tr><td>Interest</td>${cv(-intr)}</tr>`, `<tr><td>Collected from buyers</td>${cv(inn)}</tr>`, `<tr class="tot"><td>Out of pocket at the peak</td>${cv(inn - out - intr)}</tr>`])
        + `<h4 style="margin:12px 0 2px">Quarter by quarter</h4><p style="margin:0 0 4px;font-size:12.5px">The running total is at the end of each quarter; the peak month falls inside ${esc(pq.label)}.</p>` + dTable(['Quarter', 'Spent', 'Interest', 'Collected', 'Net', 'Running total'], Q.slice(0, Math.min(Q.length, pqi + 3)).map((r, j) => `<tr class="${j === pqi ? 'hi' : ''}"><td>${qn(r)}</td>${cv(-r.spend)}${cv(-r.interest)}${cv(r.inflow)}${cv(r.net)}${cv(r.cum)}</tr>`));
    } else if (k === 'pre') {
      const pre = Q.filter((r) => r.pre), spent = heads(pre);
      h = 'Spent before launch'; p = `Everything paid out before sales open in ${esc(q.launchLabel)}: ${cr(q.preSpend)}, all from your own funds or a loan, because nothing is collected yet.${q.preSpend && q.peak ? ` It is ${Math.round(q.preSpend / q.peak * 100)}% of the fund requirement.` : ''}`;
      body = dTable(['', 'Amount', 'Share'], [...spent.map(([l, v]) => `<tr><td>${esc(l)}</td>${cv(-v)}<td>${pc(v / q.preSpend)}</td></tr>`), `<tr class="tot"><td>Before launch in all</td>${cv(-q.preSpend)}<td>100%</td></tr>`])
        + `<h4 style="margin:12px 0 2px">By quarter</h4>` + dTable(['Quarter', ...spent.map(([l]) => esc(l)), 'In all'], pre.map((r) => `<tr><td>${qn(r)}${r.marks.length ? ' · ' + esc(r.marks.join(', ')) : ''}</td>${HEADS.filter(([, l]) => spent.some(([x]) => x === l)).map(([hh]) => cv(-r.out[hh])).join('')}${cv(-r.spend)}</tr>`));
    } else if (k === 'int') {
      const rows = Q.filter((r) => r.interest > 5e4);
      h = 'Interest'; p = `${pc(rate)} a year (set under Assumptions), charged every month on the money out of pocket that month (the running total when it is below zero). It stops once collections cover the gap. ${cr(q.interest)} in all, ${pc(q.interest / R.total)} of the total cost. Bringing sales or the shops' booking money forward, or paying premiums later, cuts it.`;
      body = dTable(['Quarter', 'Out of pocket at the end', 'Interest'], [...rows.map((r) => `<tr><td>${qn(r)}</td>${cv(Math.min(0, r.cum))}${cv(-r.interest)}</tr>`), `<tr class="tot"><td>In all</td><td></td>${cv(-q.interest)}</tr>`]);
    } else if (k === 'be') {
      const bi = (() => { let j = -1; Q.forEach((r, i) => { if (r.cum < 0) j = i; }); return j + 1; })();
      h = 'Cash breaks even'; p = bi < Q.length ? `The running total turns positive in ${esc(Q[bi].label)} (${esc(Q[bi].from)}–${esc(Q[bi].to)}) and stays positive: by then every rupee put in, with interest, has come back. Money collected after this is profit.` : 'In this plan the running total never stays above zero.';
      body = dTable(['Quarter', 'Collected', 'Spent with interest', 'Net', 'Running total'], Q.map((r, j) => `<tr class="${j === bi ? 'hi' : ''}"><td>${qn(r)}</td>${cv(r.inflow)}${cv(-(r.spend + r.interest))}${cv(r.net)}${cv(r.cum)}</tr>`));
    } else if (k === 'irr') {
      const yrs = q.months.length / 12, inn = q.inflowTotal, out = q.outflowTotal;
      h = 'IRR (yearly return)'; p = `The yearly rate at which the money put in grows, worked out from the cash going in and out each month over ${nf(yrs, 1)} years. Interest is left out here, because the IRR is the return the project earns before it is financed. Compare it with the cost of money (${pc(rate)}) and your hurdle of ${pc(R.hurdle)}.`;
      body = dTable(['', 'Amount'], [`<tr><td>Collected from buyers</td>${cv(inn)}</tr>`, `<tr><td>Spent, without interest</td>${cv(-out)}</tr>`, `<tr class="tot"><td>Surplus before interest</td>${cv(inn - out)}</tr>`, `<tr><td>Most put in at one time</td>${cv(-q.peak)}</tr>`, `<tr><td>Value today at ${pc(asm('disc'))} a year (NPV)</td>${cv(R.npv)}</tr>`, `<tr class="tot"><td>IRR</td><td>${R.irr == null ? '—' : pc(R.irr)}</td></tr>`])
        + `<p style="margin-top:10px">The sooner the money comes back, the higher the IRR: the same profit over a longer project gives a lower IRR.</p>`;
    } else if (k === 'profit') {
      h = 'Profit after interest'; p = `What is left after every cost, interest included: ${pc(R.margin)} of the cost and ${pc(R.marginRev)} of the sales.`;
      body = dTable(['', 'Amount', 'Share of cost'], [`<tr><td><b>Revenue</b></td>${cv(R.revenue)}<td></td></tr>`, ...R.cats.map(([l, v]) => `<tr><td>${esc(l)}</td>${cv(-v)}<td>${pc(v / R.total)}</td></tr>`), `<tr><td><b>Total cost</b></td>${cv(-R.total)}<td>100%</td></tr>`, `<tr class="tot"><td>Profit</td>${cv(R.profit)}<td></td></tr>`])
        + `<p style="margin-top:10px">Flats must sell at ₹${nf(R.breakeven)} a sq ft to break even, and ₹${nf(R.minRate)} for a ${pc(R.target)} margin.</p>`;
    } else if (k === 'maxq') {
      const r = Q.find((x) => q.maxQuarter && x.label === q.maxQuarter.label) || Q[0], spent = heads([r]);
      h = "Biggest quarter's spend"; p = `${esc(r.label)} (${esc(r.from)}–${esc(r.to)}) pays out the most: ${cr(r.spend)}${r.marks.length ? `, with ${esc(r.marks.join(', '))}` : ''}. Line the funding up before it.`;
      body = dTable(['', 'Amount', 'Share'], [...spent.map(([l, v]) => `<tr><td>${esc(l)}</td>${cv(-v)}<td>${pc(v / r.spend)}</td></tr>`), `<tr class="tot"><td>Spent in the quarter</td>${cv(-r.spend)}<td>100%</td></tr>`, `<tr><td>Collected the same quarter</td>${cv(r.inflow)}<td></td></tr>`, `<tr><td>Interest</td>${cv(-r.interest)}<td></td></tr>`])
        + `<h4 style="margin:12px 0 2px">The five biggest quarters</h4>` + dTable(['Quarter', 'Spent', 'Collected'], [...Q].sort((a, b) => b.spend - a.spend).slice(0, 5).map((x) => `<tr class="${x === r ? 'hi' : ''}"><td>${qn(x)}</td>${cv(-x.spend)}${cv(x.inflow)}</td></tr>`));
    } else if (k === 'len') {
      const st = q.stages, L = [['Project start', 0], ['Pre-IOD', st.preIod], ['IOD', st.iod], ['CC: construction starts', st.cc], ['Launch: sales start', st.launch], ['Plinth', st.plinth], ['Top slab', st.top], ['OC: possession', st.oc]];
      if (st.vacate != null) L.push(['Families move out', st.vacate], ['Rehab building starts', st.rehabStart], ['Rehab building handed over', st.rehabEnd]);
      h = 'Project length'; p = `${Math.ceil(q.months.length / 3)} quarters (${q.months.length} months), from ${esc(Q[0].from)} to the last collection in ${esc(Q[Q.length - 1].to)}. Change the dates on the Sales & Payment Plan tab.`;
      body = dTable(['Stage', 'Month', 'From start'], L.filter(([, m]) => m != null).sort((a, b) => a[1] - b[1]).map(([l, m]) => `<tr><td>${esc(l)}</td><td>${monthOf(m)}</td><td>month ${m}</td></tr>`))
        + `<p style="margin-top:10px"><button type="button" class="ghost" data-goto="plan">Change the dates</button></p>`;
    }
    return `<div class="cf-d" id="cfDetail"><button type="button" class="ghost x" data-kd="${k}">Close</button><h3>${h}</h3><p>${p}</p>${body}</div>`;
  }
  function cashHtml() {
    if (!PL()) return `<div class="panel"><h2 class="sm">The cash flow needs the sales and payment plan</h2><p class="muted" style="margin:0 0 10px">Until then the ERP spreads the money over the project years only (below). With a plan, every cost falls on its own date from day one, and sales come in on your payment plan.</p><button type="button" data-goto="plan">Go to Sales & Payment Plan</button></div>
      ${R ? T('Cash flow by year', tableHtml(secs()['Cash flow by year'])) : ''}`;
    if (!R || !R.cfq) return '<div class="panel muted">Working it out…</div>';
    const q = R.cfq, sum = (f) => q.quarters.reduce((x, r) => x + f(r), 0);
    const costIn = q.outflowTotal + q.interest, chkCost = Math.abs(costIn - R.total) < 1e5, chkRev = Math.abs(q.inflowTotal - R.revenue) < 1e5, chkSold = Math.abs(q.sold.res - 100) < 0.5;
    const be = (() => { let k = -1; q.quarters.forEach((r, j) => { if (r.cum < 0) k = j; }); const r = q.quarters[k + 1]; return r ? `${r.label} (${r.from}–${r.to})` : 'Never in this plan'; })();
    const cols = [['inflow', 'Collected'], ['land', 'Land'], ['prem', 'Premiums & approvals'], ...(R.rehabRel ? [['rent', R.kind === 'new' ? 'Society & other' : 'Rent, shifting, corpus']] : []), ...(R.cRehab ? [['rcon', 'Rehab building']] : []), ['scon', 'Sale building'], ['prof', 'Architects & consultants'], ['mkt', 'Marketing & brokerage'], ['oh', 'Overheads & contingency'], ['interest', 'Interest']];
    const val = (r, k) => (k === 'inflow' ? r.inflow : k === 'interest' ? -r.interest : k === 'oh' ? -(r.out.oh + r.out.cont) : -r.out[k]);
    const cell = (v) => `<td class="${v < -1 ? 'neg' : v > 1 ? 'pos' : ''}">${Math.abs(v) < 1 ? '—' : nf(v / 1e5, 1)}</td>`;
    let body = '', fy = '';
    for (const r of q.quarters) {
      const [mon, yr] = r.from.split(' '), mi = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(mon), fyS = mi >= 3 ? +yr : +yr - 1, f = `FY ${fyS}-${String(fyS + 1).slice(2)}`;
      if (f !== fy) { fy = f; body += `<tr class="yr"><td colspan="${cols.length + 3}">${f}</td></tr>`; }
      body += `<tr class="${r.pre ? 'pre' : ''}"><td><b>${esc(r.label)}</b> <span class="muted">${esc(r.from.slice(0, 3))}–${esc(r.to)}</span>${r.marks.map((x) => `<span class="mk">${esc(x)}</span>`).join('')}</td>${cols.map(([k]) => cell(val(r, k))).join('')}${cell(r.net)}${cell(r.cum)}</tr>`;
    }
    body += `<tr class="tot"><td>In all</td>${cols.map(([k]) => cell(sum((r) => val(r, k)))).join('')}${cell(sum((r) => r.net))}<td></td></tr>`;
    return `${q.notes.map((w) => `<div class="fz-plain">${esc(w)}</div>`).join('')}
      <div class="cf-k">${cashBoxes(q, be).map(([k, v, l, t, bad]) => `<button type="button" data-kd="${k}" class="${kd === k ? 'on' : ''}" aria-expanded="${kd === k}"><i>${kd === k ? 'Close ▴' : 'Details ▾'}</i><b class="${bad ? 'bad' : ''}">${v}</b><span>${esc(l)}</span><em>${esc(t)}</em></button>`).join('')}</div>
      ${kd ? cashDetail(kd, q, be) : ''}
      <div class="cf-chk"><div class="${chkCost ? '' : 'bad'}"><b>${chkCost ? '✓' : '✗'} Costs in the cash flow</b>Every cost head: ${cr(R.total)}. In the cash flow: ${cr(costIn)}.</div>
        <div class="${chkRev ? '' : 'bad'}"><b>${chkRev ? '✓' : '✗'} Sales collected</b>Revenue ${cr(R.revenue)}. Collected in the cash flow: ${cr(q.inflowTotal)}.</div>
        <div class="${chkSold ? '' : 'bad'}"><b>${chkSold ? '✓' : '✗'} Everything sold</b>The sales plan sells ${+q.sold.res.toFixed(1)}% of the flats.</div></div>
      ${T('Money in, money out and the running total', chart(q.quarters, [{ n: 'Collected', c: '#2F8F9A', f: (r) => r.inflow }, { n: 'Spent (with interest)', c: '#C8372D', f: (r) => -(r.spend + r.interest) }, { n: 'Running total', c: '#2A2370', line: 1, f: (r) => r.cum }], 220))}
      <div class="panel" style="margin:0"><h2 class="sm">Cash flow by quarter <span class="muted" style="font-weight:500">₹ lakh · P = before launch · Q = from launch</span></h2>
        <div class="cf-wrap"><table class="cf-t"><thead><tr><th>Quarter</th>${cols.map(([, l]) => `<th>${esc(l)}</th>`).join('')}<th>Net</th><th>Running total</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
  }
  function estPh(f) { const v = estOf(f.est); return v ? 'about ' + (f.cr ? (v / 1e7).toFixed(2) : nf(v, 1)) : v === 0 ? '0' : 'worked out'; }
  function safeResults() {
    try { return tab === 'cash' ? cashHtml() : resultsHtml(); } catch (e) { return '<div class="err">The result could not be shown. Press Cmd+Shift+R (Ctrl+F5 on Windows) to load the latest version of the ERP.</div>'; }
  }
  function paintResults() {
    const el = $('#fzRes');
    if (el) el.innerHTML = safeResults();
    Object.values(FMAP).filter((f) => f.est).forEach((f) => { const x = $('#fz_' + f.k); if (x) x.placeholder = estPh(f); });
  }
  async function calc() {
    try { R = (await C.api('/api/feasibility', { ...own(), action: 'calc', inputs })).result; paintResults(); }
    catch (e) { const el = $('#fzRes'); if (el) el.innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  }
  const later = () => { dirty = true; const m = $('#fzDirty'); if (m) m.hidden = false; clearTimeout(timer); timer = setTimeout(calc, 350); };

  // ---- the page ----
  function head() {
    const p = D.project;
    if (p.site) return `<div class="page-head"><div><a class="muted small" href="#/opportunities">← New opportunities</a><h1>Feasibility: ${esc(p.name)}</h1>
      <p class="muted">A new opportunity: ${esc(KINDL[p.kind] || 'project')}${p.city ? ' in ' + esc(p.city) : ''}${p.state ? ', ' + esc(p.state) : ''}. ${esc(D.rules.code)}.
      ${p.project_id ? '<b>Already converted to a project.</b>' : 'No project is made until you press Convert to project.'}</p></div>
      ${D.canEdit && !p.project_id ? `<div class="actions"><button type="button" class="ghost danger" id="fzSiteDel">Take off the list</button><button type="button" class="ghost" id="fzSiteEdit">Edit details</button>${D.canConvert ? '<button type="button" id="fzConvert">Convert to project</button>' : ''}</div>` : ''}</div>`;
    return `<div class="page-head"><div><a class="muted small" href="#/project/${p.id}">← ${esc(p.name)}</a><h1>Feasibility</h1>
      <p class="muted">What the land can carry (FSI and TDR), what it costs and earns, and whether to go ahead. ${esc(D.rules.code)}.</p></div></div>`;
  }
  function optsBar() {
    return `<div class="fz-opts">${D.list.map((x) => `<button type="button" class="fz-opt ${cur && cur.id === x.id ? 'on' : ''}" data-opt="${x.id}">${esc(x.name)}${x.cts || x.plot ? `<small>${x.cts ? 'CTS ' + esc(x.cts) : ''}${x.cts && x.plot ? ' · ' : ''}${x.plot ? nf(x.plot) + ' sq m' : ''}</small>` : ''}<small><span class="pill ${TONE[x.status]}">${esc(x.verdict)}</span> ${x.status === 'INCOMPLETE' ? '' : `margin ${pc(x.margin)} · ${cr(x.profit)}`}</small></button>`).join('')}
      ${D.canEdit ? '<button type="button" class="ghost" id="fzNew">+ New option</button>' : ''}</div>`;
  }
  function paint() {
    const p = D.project;
    if (!cur) {
      $('#page').innerHTML = `<div class="fz"><style>${css}</style>${head()}${optsBar()}<div class="panel empty">${D.list.length ? 'Pick an option above.' : `<b>No feasibility yet.</b><br>Start an option with the plot area, ${p.kind === 'sra' ? 'the slum survey' : p.kind === 'redevelopment' ? 'the society members' : 'the land'}, the ready reckoner rate, the sale rate and the construction rate. Zuri fills the ${esc(D.rules.code)} rules and works out the rest.${D.canEdit ? '<br><br><button type="button" id="fzNew2">Start the first option</button>' : ''}`}</div></div>`;
      wireTop(); return;
    }
    $('#page').innerHTML = `<div class="fz"><style>${css}</style>${head()}${optsBar()}
      <div class="panel" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">
        <div style="flex:1 1 240px"><label>Option name</label><input id="fzName" value="${esc(cur.name)}" maxlength="80" ${D.canEdit ? '' : 'disabled'} style="margin:0"></div>
        ${D.canEdit ? `<button type="button" id="fzSave">Save</button>${S ? '' : '<button type="button" class="ghost" id="fzFill">Fill from this project</button>'}` : ''}
        <button type="button" class="ghost" id="fzRep" title="The full project report for management, banks and investors">Project report (PDF)</button><button type="button" class="ghost" id="fzPdf">Summary (PDF)</button><button type="button" class="ghost" id="fzXl">Excel</button>
        ${D.canEdit && cur.id ? '<button type="button" class="ghost" id="fzCopy">Copy</button><button type="button" class="ghost danger" id="fzDel">Remove</button>' : ''}
        <span class="fz-dirty" id="fzDirty" ${dirty ? '' : 'hidden'}>Not saved yet</span>
      </div>
      <div class="fz-tabs" role="tablist">${TABS.map(([k, l, d], j) => `<button type="button" role="tab" data-tab="${k}" class="${tab === k ? 'on' : ''}" aria-selected="${tab === k}"><span><span class="n">${j + 1}</span>${esc(l)}</span><small>${esc(d)}</small></button>`).join('')}</div>
      ${tab === 'cash' ? `<div id="fzRes" class="fz-cash" style="display:grid;gap:14px;grid-template-columns:minmax(0,1fr)">${safeResults()}</div><div id="fzIn" hidden></div>` : `<div class="fz-seg"><button type="button" data-pane="inputs" class="${pane === 'inputs' ? 'on' : ''}">Figures</button><button type="button" data-pane="results" class="${pane === 'results' ? 'on' : ''}">Results</button></div>
      <div class="fz-split" data-pane="${pane}"><div class="fz-in" id="fzIn">${inputsHtml()}</div><div class="fz-res" id="fzRes">${safeResults()}</div></div>`}</div>`;
    wireTop(); wire();
  }
  function wireTop() {
    $$('[data-opt]').forEach((b) => (b.onclick = async () => { if (dirty && !(await zConfirm('This option has changes that are not saved. Leave them?'))) return; await open(+b.dataset.opt); }));
    const nw = async () => {
      if (dirty && !(await zConfirm('This option has changes that are not saved. Leave them?'))) return;
      // a new option starts as a copy of the one on screen, else the first one (the consultant's, usually), so it has every
      // figure (set-back, free FSI, premiums, approvals) and only what is different needs changing (Rafi Sir, 3 Dec 2026)
      const base = cur && cur.id ? { id: cur.id, name: cur.name } : D.list[0] ? { id: D.list[0].id, name: D.list[0].name } : null;
      cur = { id: null, name: `Option ${String.fromCharCode(65 + Math.min(25, D.list.length))}` }; inputs = { plan: JSON.parse(JSON.stringify(D.planDefaults)) }; dirty = true; R = null;
      if (base) {
        try { const r = await C.api(`/api/feasibility?${qs()}&id=${base.id}`); const x = JSON.parse(JSON.stringify(r.option.inputs || {})); delete x.notes; inputs = { ...x, plan: x.plan || inputs.plan }; C.toast(`Started from "${base.name}": every figure is carried over. Change what is different, then Save.`); } catch {}
      } else {
        try { const f = await C.api(`/api/feasibility?${qs()}&from=project`); inputs = { ...f.inputs, plan: inputs.plan }; if (f.said.length) C.toast((S ? 'Carried over: ' : 'Filled from this project: ') + f.said.join('; ') + '.'); } catch {}
      }
      paint(); calc();
    };
    if ($('#fzNew')) $('#fzNew').onclick = nw;
    if ($('#fzSiteEdit')) $('#fzSiteEdit').onclick = () => siteForm(D.project, async () => { D = await C.api('/api/feasibility?' + qs()); paint(); if (cur) calc(); });
    if ($('#fzConvert')) $('#fzConvert').onclick = () => convert(D.project);
    if ($('#fzSiteDel')) $('#fzSiteDel').onclick = async () => {
      if (!(await zConfirm(`Take the opportunity "${D.project.name}" and all its options off the list?`))) return;
      try { await C.api('/api/feasibility', { action: 'site-delete', id: S }); dirty = false; location.hash = '#/opportunities'; } catch (e) { C.toast(e.message); }
    };
    if ($('#fzNew2')) $('#fzNew2').onclick = nw;
  }
  function wirePlan() {
    const box = $('#fzIn'); if (!box) return;
    const rp = () => { const y = window.scrollY; box.innerHTML = inputsHtml(); window.scrollTo(0, y); };
    const even = (k) => { const v = Math.floor(10000 / k) / 100, a = new Array(k).fill(v); a[k - 1] = +(100 - v * (k - 1)).toFixed(2); return a; };
    const fills = { even8: () => even(8), even12: () => even(12), launch: () => [20, 12, 10, 8, 8, 7, 7, 6, 6, 6, 5, 5] };
    const pays = { clp: () => JSON.parse(JSON.stringify(D.planDefaults.pay)), 2080: () => [{ n: 'Booking', p: 10, at: 'booking' }, { n: 'Agreement', p: 10, at: 'agreement' }, { n: 'Possession', p: 80, at: 'oc' }], 1090: () => [{ n: 'Booking', p: 10, at: 'booking' }, { n: 'Possession', p: 90, at: 'oc' }] };
    const nv = (v) => { const x = parseFloat(String(v).replace(/[,%\s]/g, '')); return isFinite(x) ? x : 0; };
    box.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || !D.canEdit) return;
      const p = PL();
      if (b.id === 'plStart') { inputs.plan = JSON.parse(JSON.stringify(D.planDefaults)); rp(); later(); return; }
      if (!p) return;
      if (b.dataset.plfill) { const [k, f] = b.dataset.plfill.split(':'); p[k] = fills[f](); }
      else if (b.dataset.plqAdd) p[b.dataset.plqAdd].push(0);
      else if (b.dataset.plqDel) p[b.dataset.plqDel].pop();
      else if (b.dataset.plpDel != null) p[b.dataset.pk || 'pay'].splice(+b.dataset.plpDel, 1);
      else if (b.dataset.plpAdd) p[b.dataset.pk || 'pay'].push({ n: 'Step', p: 0, at: 'oc' });
      else if (b.dataset.plpay) p[b.dataset.pk || 'pay'] = pays[b.dataset.plpay]();
      else if (b.dataset.plsAdd) p.steps = [...(p.steps || []), { n: 'Step', d: ymAdd(p.start, 1) + '-01' }];
      else if (b.dataset.plsDel != null) p.steps.splice(+b.dataset.plsDel, 1);
      else return;
      rp(); later();
    });
    box.addEventListener('input', (e) => {
      const el = e.target, p = PL(); if (!p || !D.canEdit) return;
      if (el.dataset.plq) p[el.dataset.plq][+el.dataset.i] = nv(el.value);
      else if (el.dataset.plp != null) { const x = p[el.dataset.pk || 'pay'][+el.dataset.plp]; if (el.dataset.f === 'p') x.p = nv(el.value); else if (el.dataset.f === 'n') x.n = el.value; else x.at = el.value; }
      else if (el.dataset.plprem != null) p.prem[+el.dataset.plprem] = nv(el.value);
      else if (el.dataset.pls != null) { const x = p.steps[+el.dataset.pls]; if (el.dataset.f === 'n') x.n = el.value; else if (/^\d{4}-\d{2}-\d{2}$/.test(el.value)) x.d = el.value; }
      else if (el.id === 'plEsc') p.esc = nv(el.value) / 100;
      else if (el.id === 'plMkt') p.mktLaunch = Math.min(1, nv(el.value) / 100);
      else return;
      later();
    });
    box.addEventListener('change', (e) => {
      const el = e.target, p = PL(); if (!p || !D.canEdit) return;
      if (el.id === 'plStart0' && /^\d{4}-\d{2}$/.test(el.value)) p.start = el.value;
      else if (el.dataset.plst && /^\d{4}-\d{2}$/.test(el.value)) { p.m = { ...(p.m || {}) }; p.m[el.dataset.plst] = Math.max(0, ymDiff(p.start, el.value)); }
      else if (el.id === 'plCommSame') { if (el.checked) delete p.comm; else p.comm = [...p.res]; }
      else if (el.id === 'plPayCommSame') { if (el.checked) delete p.payComm; else p.payComm = JSON.parse(JSON.stringify(p.pay)); }
      else if (!(el.dataset.plq || el.dataset.plp != null || el.dataset.plprem != null)) return;
      rp(); later();
    });
  }
  function wire() {
    const box = $('#fzIn');
    box.addEventListener('input', (e) => {
      const el = e.target, k = el.dataset.k; if (!k) return;
      if (k === 'notes' || (FMAP[k] && FMAP[k].txt)) set(k, el.value.trim() ? el.value : '');
      else if (k === 'road' || k === 'scheme') { set(k, el.value); }
      else if (el.tagName === 'SELECT') set(k, +el.value);
      else set(k, read(el.value, FMAP[k] || {}));
      later();
    });
    box.addEventListener('change', (e) => { if (['road', 'scheme'].includes(e.target.dataset.k)) { const keep = $$('details.fz-sec', box).map((d) => d.open); $('#fzIn').innerHTML = inputsHtml(); $$('details.fz-sec', box).forEach((d, k) => (d.open = keep[k])); } });
    const goTab = (k) => { tab = k; try { sessionStorage.setItem('erp_feas_tab', k); } catch {} pane = 'inputs'; paint(); window.scrollTo(0, Math.max(0, ($('.fz-tabs') || document.body).getBoundingClientRect().top + window.scrollY - 80)); };
    $$('[data-tab]').forEach((b) => (b.onclick = () => goTab(b.dataset.tab)));
    $('.fz').addEventListener('click', (e) => { const g = e.target.closest('[data-goto]'); if (g) return goTab(g.dataset.goto); const b = e.target.closest('[data-kd]'); if (b) { kd = kd === b.dataset.kd ? null : b.dataset.kd; paintResults(); const d = $('#cfDetail'); if (d && d.getBoundingClientRect().bottom > window.innerHeight) d.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } });
    wirePlan();
    $$('.fz-seg button').forEach((b) => (b.onclick = () => { pane = b.dataset.pane; $$('.fz-seg button').forEach((x) => x.classList.toggle('on', x === b)); $('.fz-split').dataset.pane = pane; }));
    const nm = $('#fzName'); if (nm) nm.oninput = () => { cur.name = nm.value; dirty = true; $('#fzDirty').hidden = false; };
    if ($('#fzSave')) $('#fzSave').onclick = save;
    if ($('#fzFill')) $('#fzFill').onclick = async () => {
      try { const f = await C.api(`/api/feasibility?${qs()}&from=project`); if (!f.said.length) { C.toast('This project has no register, members or land recorded yet.'); return; } Object.assign(inputs, f.inputs); dirty = true; paint(); calc(); C.toast('Filled: ' + f.said.join('; ') + '.'); } catch (e) { C.toast(e.message); }
    };
    if ($('#fzCopy')) $('#fzCopy').onclick = async () => { try { D = await C.api('/api/feasibility', { ...own(), action: 'copy', id: cur.id }); dirty = false; await open(D.saved); C.toast('Copied. Change the figures to compare.'); } catch (e) { C.toast(e.message); } };
    if ($('#fzDel')) $('#fzDel').onclick = async () => { if (!(await zConfirm(`Remove "${cur.name}"?`))) return; try { D = await C.api('/api/feasibility', { ...own(), action: 'delete', id: cur.id }); cur = null; dirty = false; paint(); } catch (e) { C.toast(e.message); } };
    const dl = async (what) => {
      if (dirty || !cur.id) { if (!D.canEdit) return; await save(); if (dirty) return; }
      try { const r = await C.api(`/api/feasibility?${qs()}&id=${cur.id}&${what}=1`); const a = document.createElement('a'); a.href = URL.createObjectURL(blob(r.data, what !== 'excel' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')); a.download = r.name; document.body.appendChild(a); a.click(); a.remove(); } catch (e) { C.toast(e.message); }
    };
    $('#fzPdf').onclick = () => dl('pdf'); $('#fzRep').onclick = () => dl('report'); $('#fzXl').onclick = () => dl('excel');
    const rb = $('#fzRules');
    if (rb) rb.onclick = async () => {
      if (!(await zConfirm(`Make the standard figures of this option the company's starting figures for ${D.project.state || 'this state'}? Options already saved keep their own figures where they were changed.`))) return;
      try { D = await C.api('/api/feasibility', { ...own(), action: 'rules', assume: inputs.assume || {} }); C.toast('Saved as the company\'s starting figures.'); paint(); calc(); } catch (e) { C.toast(e.message); }
    };
  }
  async function save() {
    try {
      D = await C.api('/api/feasibility', { ...own(), action: 'save', id: cur.id || undefined, name: cur.name, inputs });
      cur.id = D.saved; dirty = false; C.toast('Saved.'); paint(); calc();
    } catch (e) { C.toast(e.message); }
  }
  async function open(id) {
    const r = await C.api(`/api/feasibility?${qs()}&id=${id}`);
    cur = { id: r.option.id, name: r.option.name }; inputs = JSON.parse(JSON.stringify(r.option.inputs || {})); R = r.result; dirty = false;
    try { sessionStorage.setItem('erp_feas_' + (S ? 's' + S : P), id); } catch {}
    paint();
  }

  // ---- new opportunities: feasibility before a project exists ----
  let SD = null; // { sites, states, home, canEdit }
  function siteForm(x, after) {
    const st = (x && x.state) || (SD && SD.home) || '', states = (SD && SD.states) || [st].filter(Boolean);
    const dl = C.dialog(`<h2>${x && x.id ? 'Edit the opportunity' : 'A new opportunity'}</h2>
      <p class="muted" style="margin-top:0">Check a site before you take it on. Nothing is added to your projects until you press Convert to project.</p>
      <label>Name</label><input name="name" required maxlength="120" value="${esc(x && x.name)}" placeholder="e.g. Oshiwara CTS 446C">
      <div class="row"><div><label>What would it be?</label><select name="kind">${Object.entries(KINDL).map(([k, l]) => `<option value="${k}" ${(x && x.kind) === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
        <div><label>State (its rules apply)</label><select name="state">${states.map((v) => `<option ${v === st ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div></div>
      <label>Area or city</label><input name="city" maxlength="120" value="${esc(x && x.city)}" placeholder="e.g. Andheri West, Mumbai">
      <label>Notes</label><textarea name="notes" rows="2" maxlength="2000" placeholder="Who brought it, the owner's or society's ask, anything to remember">${esc(x && x.notes)}</textarea>
      <p class="small muted">Next you fill the CTS number, plot area, rates and costs on the feasibility screen.</p>`,
    async (v) => { const r = await C.api('/api/feasibility', { action: 'site-save', id: x && x.id, ...v }); if (SD) SD.sites = r.sites; after(r); });
    // SRA exists only in Maharashtra: picking it sets the state for the user
    const kSel = dl.querySelector('select[name=kind]'), sSel = dl.querySelector('select[name=state]');
    if (kSel && sSel) kSel.addEventListener('change', () => { if (kSel.value === 'sra' && [...sSel.options].some((o) => o.value === 'Maharashtra')) sSel.value = 'Maharashtra'; });
    return dl;
  }
  function convert(site) {
    if (!window.ErpNewProject) { C.toast('Add the project in the ERP first (Admin), then come back and convert it.'); return; }
    window.ErpNewProject({ name: site.name, kind: site.kind, state: site.state, location: site.city, active: true }, async (np) => {
      if (!np) { C.toast('The project was not added.'); return; }
      try {
        await C.api('/api/feasibility', { action: 'site-link', id: site.id, project: np.id });
        C.toast(`${np.name} is now a project. Its feasibility options moved with it.`);
        location.hash = '#/feasibility/' + np.id;
      } catch (e) { C.toast(e.message); }
    });
  }
  function sitesHtml() {
    const live = SD.sites.filter((x) => !x.project_id), done = SD.sites.filter((x) => x.project_id);
    const rows = [];
    live.forEach((x) => x.options.forEach((o) => rows.push({ x, o })));
    const mg = (o) => (o.status === 'INCOMPLETE' ? -9 : o.margin || 0);
    rows.sort((a, b) => mg(b.o) - mg(a.o));
    const card = (x) => {
      const best = x.options.filter((o) => o.status !== 'INCOMPLETE').sort((a, b) => b.margin - a.margin)[0];
      return `<a class="fz-site" href="#/opportunities/${x.id}"><b>${esc(x.name)}</b>
        <small>${esc(KINDL[x.kind] || '')}${x.city ? ' · ' + esc(x.city) : ''}${x.state ? ', ' + esc(x.state) : ''}</small>
        <small>${x.cts ? 'CTS ' + esc(x.cts) + ' · ' : ''}${x.plot ? nf(x.plot) + ' sq m' : 'plot area not entered yet'}</small>
        <span>${best ? `<span class="pill ${TONE[best.status]}">${esc(best.verdict)}</span> best margin ${pc(best.margin)} · ${cr(best.profit)} profit` : '<span class="pill grey">Not worked out yet</span>'} · ${x.options.length} option${x.options.length === 1 ? '' : 's'}</span></a>`;
    };
    return `<div class="fz"><style>${css}</style>
      <div class="page-head"><div><h1>New opportunities</h1><p class="muted">Check whether a new site is worth taking on, before it becomes a project. Enter the site and its figures, try a few options, compare them, download the report, and convert the good one into a project.</p></div>
        ${SD.canEdit ? '<div class="actions"><button type="button" id="fzSiteNew">+ New opportunity</button></div>' : ''}</div>
      ${live.length ? `<div class="fz-sites">${live.map(card).join('')}</div>` : `<div class="panel empty"><b>No opportunities yet.</b><br>Press <b>+ New opportunity</b>, give the site a name and its type, then fill the yellow boxes.</div>`}
      ${rows.length > 1 ? `<div class="panel"><h2 class="sm">Compare</h2><p class="small muted" style="margin:0 0 8px">Every option of every opportunity, the best margin first.</p><div style="overflow-x:auto"><table class="fz-t fz-cmp">
        <tr><th>Opportunity</th><th>Option</th><th>CTS · plot</th><th>Revenue</th><th>Total cost</th><th>Profit</th><th>Margin on cost</th><th>IRR</th><th>Call</th></tr>
        ${rows.map(({ x, o }) => `<tr><td><a href="#/opportunities/${x.id}">${esc(x.name)}</a></td><td>${esc(o.name)}</td><td>${x.cts ? 'CTS ' + esc(x.cts) : '—'}${x.plot ? ' · ' + nf(x.plot) + ' sq m' : ''}</td>
          <td>${cr(o.revenue)}</td><td>${cr(o.total)}</td><td>${cr(o.profit)}</td><td>${o.status === 'INCOMPLETE' ? '—' : pc(o.margin)}</td><td>${o.irr == null ? '—' : pc(o.irr)}</td><td><span class="pill ${TONE[o.status]}">${esc(o.verdict)}</span></td></tr>`).join('')}</table></div></div>` : ''}
      ${done.length ? `<div class="panel"><h2 class="sm">Already projects</h2>${done.map((x) => `<p style="margin:4px 0"><a href="#/feasibility/${x.project_id}">${esc(x.name)}</a> <span class="muted small">became ${esc(x.project_name || 'a project')}</span></p>`).join('')}</div>` : ''}
    </div>`;
  }
  async function sites(ctx) {
    C = ctx; S = null; P = null;
    $('#page').innerHTML = '<p class="muted">Loading…</p>';
    try { SD = await withTime(C.api('/api/feasibility?sites=1')); } catch (e) { return stuck(e, () => sites(ctx)); }
    $('#page').innerHTML = sitesHtml();
    if ($('#fzSiteNew')) $('#fzSiteNew').onclick = () => siteForm(null, (r) => { location.hash = '#/opportunities/' + r.id; });
  }

  async function render(ctx, projectId, siteId) {
    C = ctx; P = projectId || null; S = siteId || null; cur = null; R = null; dirty = false; inputs = {};
    $('#page').innerHTML = '<p class="muted">Loading…</p>';
    try { D = await withTime(C.api('/api/feasibility?' + qs())); } catch (e) { return stuck(e, () => render(ctx, projectId, siteId)); }
    let last = null; try { last = +sessionStorage.getItem('erp_feas_' + (S ? 's' + S : P)); } catch {}
    const pick = D.list.find((x) => x.id === last) || D.list[0];
    try { if (pick) await withTime(open(pick.id)); else paint(); } catch (e) {
      // an option that will not open never blocks the screen: show the list without it
      try { sessionStorage.removeItem('erp_feas_' + (S ? 's' + S : P)); } catch {}
      cur = null; R = null; try { paint(); C.toast('That option could not be opened: ' + e.message); } catch (e2) { stuck(e2, () => render(ctx, projectId, siteId)); }
    }
  }
  // never leave "Loading…" on screen: after 25 seconds, or on an error, say so with a Try again button
  function withTime(pr) { return Promise.race([pr, new Promise((_, no) => setTimeout(() => no(new Error('The server took too long to answer.')), 25000))]); }
  function stuck(e, again) {
    $('#page').innerHTML = `<div class="panel"><h2 class="sm">The feasibility screen could not load</h2><p class="muted">${esc((e && e.message) || 'Something went wrong.')}</p><div class="actions"><button type="button" id="fzAgain">Try again</button></div></div>`;
    $('#fzAgain').onclick = again;
  }
  window.Feasibility = { render, sites };
})();
