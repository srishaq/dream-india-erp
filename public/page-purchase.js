const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = (n) => n == null || n === '' ? '' : '₹' + Math.round(+n).toLocaleString('en-IN');
// Big amounts in crore / lakh for the summary tiles; the full rupee amount shows on hover
const crs = (n) => { n = +n || 0; const a = Math.abs(n); return a >= 1e7 ? '₹' + (n / 1e7).toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 }) + ' Cr' : a >= 1e5 ? '₹' + (n / 1e5).toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 }) + ' L' : inr(n); };
const bigTile = (n, label) => `<div class="tile" title="${inr(n)}"><b>${crs(n)}</b><span>${label}</span></div>`;
const q = (n, d = 1) => n == null || n === '' || isNaN(n) ? '–' : (+n).toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: 0 });
const day = (iso) => iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const when = (iso) => iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const LABEL = { pending_approval: 'Waiting for Management approval', requested: 'To order', ordered: 'Ordered, awaiting delivery', received: 'Received, Purchase to check the bill', with_accounts: 'Bill with Accounts', bill_approval: 'Bill waiting for Management', accounts_ok: 'Bill approved, to pay', paid: 'Paid', rejected: 'Rejected', cancelled: 'Cancelled' };
const OPEN = ['pending_approval', 'requested', 'ordered', 'received', 'with_accounts', 'bill_approval', 'accounts_ok'];
let D = null, tab = 'list', tileFilter = null;

async function api(method, payload) {
  const r = await fetch('/api/me?purchase=1', { method, headers: payload ? { 'Content-Type': 'application/json' } : {}, body: payload ? JSON.stringify(payload) : undefined, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong. Try again.');
  return j;
}
const who = (u) => esc(D.people[u] || u || '');
// Which open requests are waiting for this login, by status.
function waitingFor(o) {
  const c = D.can;
  // the bill: Purchase checks it against the order, Accounts enter it, Management approves it, Accounts pay it (24 Nov 2026)
  return (o.status === 'pending_approval' && c.approve) || (o.status === 'requested' && c.order) || (o.status === 'ordered' && c.receive)
    || (o.status === 'received' && c.order) || ((o.status === 'with_accounts' || o.status === 'accounts_ok') && c.accounts) || (o.status === 'bill_approval' && c.approve);
}
function flags(o) {
  const f = o.flags || {}, out = [];
  if (o.budgetAtRequest && o.budgetAtRequest.over) out.push('Over budget');
  if (f.rateOver) out.push('Rate above budget');
  if (f.amountMismatch) out.push('Bill ≠ qty × rate');
  if (f.short) out.push('Short delivery');
  if (f.excess) out.push('Excess delivery');
  if (o.hold && ['received', 'with_accounts'].includes(o.status)) out.push('On hold');
  if (o.bill && o.bill.over && o.status === 'bill_approval') out.push('Bill above delivery');
  return out.map((x) => `<span class="flag">${x}</span>`).join('');
}
const shownQty = (o) => o.receipt ? o.receipt.qty : o.order ? o.order.qty : o.qty;
// Requests can carry several sizes or grades; older ones have one spec and qty.
const itemsOf = (o) => (o.items && o.items.length ? o.items : [{ spec: o.spec, qty: o.qty }]);
const multi = (o) => itemsOf(o).length > 1;
const num = (v) => +String(v ?? '').replace(/,/g, '') || 0;
// Size-by-size table: requested, ordered (with rate) and received for each line.
function itemTable(o) {
  if (!multi(o)) return '';
  const ord = (o.order && o.order.items) || [], rec = (o.receipt && o.receipt.items) || [], f = (a, sp) => a.find((x) => x.spec === sp);
  const head = `<th>${o.material === 'Steel' ? 'Bar size' : 'Grade / type'}</th><th class="n">Requested</th>${o.order ? '<th class="n">Ordered</th><th class="n">Rate ₹</th>' : ''}${o.receipt ? '<th class="n">Received</th>' : ''}`;
  const rows = itemsOf(o).map((it) => { const a = f(ord, it.spec) || {}, r = f(rec, it.spec) || {}; return `<tr><td><b>${esc(it.spec)}</b></td><td class="n">${q(it.qty, 3)}</td>${o.order ? `<td class="n">${q(a.qty, 3)}</td><td class="n">${a.rate ? inr(a.rate) : '–'}</td>` : ''}${o.receipt ? `<td class="n">${q(r.qty, 3)}</td>` : ''}</tr>`; }).join('');
  const tot = `<tr><td><b>Total ${esc(o.unit)}</b></td><td class="n"><b>${q(o.qty, 3)}</b></td>${o.order ? `<td class="n"><b>${q(o.order.qty, 3)}</b></td><td></td>` : ''}${o.receipt ? `<td class="n"><b>${q(o.receipt.qty, 3)}</b></td>` : ''}</tr>`;
  return `<div class="tbl"><table class="itbl"><thead><tr>${head}</tr></thead><tbody>${rows}${tot}</tbody></table></div>`;
}
// Value of what was received at each line's ordered rate.
function receivedValue(o) {
  if (!o.receipt) return 0;
  if (!(o.order.items && o.receipt.items)) return o.receipt.qty * o.order.rate;
  return o.receipt.items.reduce((s, r) => s + r.qty * ((o.order.items.find((x) => x.spec === r.spec) || {}).rate || 0), 0);
}

function renderTiles() {
  const c = D.can, os = Object.values(D.orders), n = (st) => os.filter((o) => o.status === st).length;
  const T = [];
  if (c.approve) { T.push(['pending_approval', 'To approve']); T.push(['bill_approval', 'Bills to approve']); }
  if (c.order) { T.push(['requested', 'To order']); T.push(['received', 'Bills to check']); }
  if (c.receive) T.push(['ordered', 'Awaiting delivery']);
  if (c.accounts) { T.push(['with_accounts', 'Bills to enter']); if (!c.approve) T.push(['bill_approval', 'With Management']); T.push(['accounts_ok', 'Approved, to pay']); }
  if (!T.length) T.push(['pending_approval', 'With Management'], ['requested', 'To order'], ['ordered', 'Awaiting delivery'], ['with_accounts', 'With Accounts']);
  // one tile per status
  for (let i = T.length - 1; i >= 0; i--) if (T.findIndex((x) => x[0] === T[i][0]) !== i) T.splice(i, 1);
  $('#tiles').innerHTML = T.map(([st, l]) => `<button class="tile ${n(st) ? 'hot' : ''}" data-st="${st}" aria-pressed="${tileFilter === st}"><b>${n(st)}</b><span>${l}</span></button>`).join('');
}
function renderList() {
  const st = $('#fStatus').value, m = $('#fMat').value, b = $('#fBld').value, qq = $('#fQ').value.trim().toLowerCase();
  let os = Object.values(D.orders).sort((a, b2) => (b2.requestedAt || '').localeCompare(a.requestedAt || ''));
  os = os.filter((o) => {
    if (tileFilter) { if (o.status !== tileFilter) return false; }
    else if (st === 'open' && !OPEN.includes(o.status)) return false;
    else if (st === 'mine' && !waitingFor(o)) return false;
    else if (st === 'paid' && o.status !== 'paid') return false;
    else if (st === 'closed' && !['rejected', 'cancelled'].includes(o.status)) return false;
    if (m && o.material !== m) return false;
    if (b && o.building !== b) return false;
    if (qq && ![o.no, o.floor, o.element, o.order?.vendor, o.order?.billNo, o.receipt?.challan, o.spec].join(' ').toLowerCase().includes(qq)) return false;
    return true;
  });
  $('#rows').innerHTML = os.length ? os.map((o) => `<tr class="click" data-id="${o.id}" tabindex="0">
    <td><b>${esc(o.no)}</b><br><span class="note">${day(o.requestedAt)} · ${who(o.requestedBy)}</span></td>
    <td>${esc(o.material)} ${esc(o.spec)}</td>
    <td class="n">${q(shownQty(o), 2)} ${esc(o.unit)}</td>
    <td>${esc(o.building)}${o.wing && o.wing !== '—' && o.wing !== 'Rehab' ? ' · ' + esc(o.wing) : ''}<br><span class="note">${esc(o.floor)}${o.element ? ' · ' + esc(o.element) : ''}</span></td>
    <td><span class="st ${o.status}">${LABEL[o.status] || o.status}</span><br>${flags(o)}</td>
    <td class="n">${o.order ? inr(o.order.amount) : ''}</td></tr>`).join('')
    : `<tr><td colspan="6" class="empty">${Object.keys(D.orders).length ? 'No requests match these filters.' : D.can.request ? 'No purchase requests yet. Use New request to raise the first one.' : 'No purchase requests yet. The site team raises them here.'}</td></tr>`;
}
function usedOf(line, mat) {
  let u = (line.opening && +line.opening[mat === 'RMC' ? 'rmc' : 'steel']) || 0;
  for (const o of Object.values(D.orders)) if (o.line === line.key && o.material === mat && !['rejected', 'cancelled'].includes(o.status)) u += +shownQty(o) || 0;
  return u;
}
// Grade / bar size used across the BOQ (or on one floor): each request's quantity (received, else ordered, else
// requested) shared over its grades or sizes as asked. Quantities from before the portal have no grade.
const specKey = (m, spec) => (m === 'Steel' ? String(spec || '').replace(/\D/g, '') : String(spec || '').trim());
function specUsed(m, key, lineKey) {
  let u = 0;
  for (const o of Object.values(D.orders)) {
    if (o.material !== m || ['rejected', 'cancelled'].includes(o.status) || (lineKey && o.line !== lineKey)) continue;
    const its = o.items && o.items.length ? o.items : [{ spec: o.spec, qty: o.qty }], tot = its.reduce((a, x) => a + (+x.qty || 0), 0) || 1, done = +shownQty(o) || 0;
    for (const x of its) if (specKey(m, x.spec) === key) u += done * ((+x.qty || 0) / tot);
  }
  return u;
}
function spentOn(m) {
  let s = 0;
  for (const o of Object.values(D.orders)) if (o.material === m && o.order && !['rejected', 'cancelled'].includes(o.status)) s += +o.order.amount || 0;
  return s;
}
// The BOQ by grade and bar size, its value at today's rates, and what has been ordered and spent
function renderBoqCost() {
  const B = D.budget, box = $('#boqCost');
  if (!box || !B.totals) { if (box) box.innerHTML = ''; return; }
  const money = !!B.rates;
  const row = (label, boq, used, unit, rate) => `<tr><td>${esc(label)}</td><td class="n">${q(boq)}</td><td class="n">${q(used)}</td><td class="n ${boq - used < 0 ? 'neg' : ''}">${q(boq - used)}</td>${money ? `<td class="n">${rate ? inr(rate) : '–'}</td><td class="n">${rate ? inr(boq * rate) : '–'}</td>` : ''}</tr>`;
  const g = B.grades.filter((k) => B.totals.grades[k]), d = B.dias.filter((k) => B.totals.dias[k]);
  const gVal = g.reduce((a, k) => a + B.totals.grades[k] * ((money && B.rates.rmc[k]) || 0), 0), dVal = d.reduce((a, k) => a + B.totals.dias[k] * ((money && B.rates.steel[k]) || 0), 0);
  const ns = B.lines.find((l) => l.noGradeSplit), nsVal = ns && money ? ns.rmc * B.rates.nsRmc + ns.steel * (dVal / (d.reduce((a, k) => a + B.totals.dias[k], 0) || 1)) : 0;
  const head = (u) => `<tr><th></th><th class="n">BOQ ${u}</th><th class="n">Used ${u}</th><th class="n">Balance ${u}</th>${money ? `<th class="n">Rate ₹ per ${u}</th><th class="n">BOQ value</th>` : ''}</tr>`;
  const hist = money && B.rates.history && B.rates.history.length ? `<details style="margin-top:8px"><summary class="note">Rate changes (${B.rates.history.length})</summary>${B.rates.history.slice(0, 20).map((h) => `<p class="note" style="margin:4px 0">${when(h.at)} · ${who(h.by)}: ${h.changes.map((c) => `${esc(c.item)} ${inr(c.from)} → ${inr(c.to)}`).join(', ')}</p>`).join('')}</details>` : '';
  box.innerHTML = `<h3 style="margin:22px 0 4px">BOQ and cost</h3>
    <p class="note" style="margin:0 0 10px">The structure as a whole, with wastage (concrete ${q(B.wastage ? B.wastage.rmc * 100 : 1.5)}%, steel ${q(B.wastage ? B.wastage.steel * 100 : 5)}%). Used = requests on the portal by grade or bar size; deliveries from before the portal are counted on each floor's total only.${money ? ' Values at today\'s rates.' : ''}</p>
    <div class="tbl"><table><thead>${head('m³')}</thead><tbody>${g.map((k) => row('Concrete ' + k, B.totals.grades[k], specUsed('RMC', k), 'm³', money && B.rates.rmc[k])).join('')}
      ${ns ? row('Concrete, non-structural walls (no grade given)', ns.rmc, 0, 'm³', money && B.rates.nsRmc) : ''}</tbody></table></div>
    <div class="tbl" style="margin-top:10px"><table><thead>${head('MT')}</thead><tbody>${d.map((k) => row(`Steel ${k} mm`, B.totals.dias[k], specUsed('Steel', k), 'MT', money && B.rates.steel[k])).join('')}
      ${ns ? row('Steel, non-structural walls (no size given)', ns.steel, 0, 'MT', null) : ''}</tbody></table></div>
    ${money ? `<div class="tiles" style="margin-top:12px">${bigTile(gVal + dVal + nsVal, 'BOQ value, concrete and steel')}${bigTile(spentOn('RMC'), 'RMC ordered so far')}${bigTile(spentOn('Steel'), 'Steel ordered so far')}</div>
      ${D.can.approve ? '<p><button class="btn" id="boqRates">Change rates</button> <span class="note">For new requests from now on; requests already raised keep their rates.</span></p>' : ''}${hist}` : ''}
    <p class="note">${esc(B.source)}. Replaces ${esc(B.replaces || '')}.</p>`;
  const btn = $('#boqRates'); if (btn) btn.onclick = changeRates;
}
function changeRates() {
  const R = D.budget.rates;
  const inp = (grp, k, label) => `<label class="field">${esc(label)}<input data-g="${grp}" data-k="${esc(k)}" inputmode="decimal" value="${R[grp][k]}"></label>`;
  open(`<div class="top"><h3>BOQ rates</h3><button class="x" data-close aria-label="Close">×</button></div>
    <p class="note">Including GST. Used for the BOQ value and as the budget rate on new requests; Purchase sees "Rate above budget" when a bill is dearer.</p>
    <h4 style="margin:8px 0 4px">RMC, ₹ per m³</h4><div class="form">${D.budget.grades.map((k) => inp('rmc', k, k)).join('')}<label class="field">Non-structural walls<input data-g="nsRmc" inputmode="decimal" value="${R.nsRmc}"></label></div>
    <h4 style="margin:12px 0 4px">Steel, ₹ per MT</h4><div class="form">${D.budget.dias.map((k) => inp('steel', k, k + ' mm')).join('')}</div>
    <p class="err"></p><div class="acts"><button class="btn" data-close>Cancel</button><button class="btn go" id="saveRates">Save rates</button></div>`);
  $('#saveRates').onclick = async () => {
    const data = { rmc: {}, steel: {} };
    $$('#sheet input[data-g]').forEach((x) => { if (x.dataset.g === 'nsRmc') data.nsRmc = x.value; else data[x.dataset.g][x.dataset.k] = x.value; });
    try { const r = await api('POST', { op: 'boq_rates', data }); close(); D = await api('GET'); render(); $('#pageErr').textContent = ''; $('#bSrc').textContent = (r.changed.length ? `Rates saved: ${r.changed.map((c) => c.item).join(', ')}. ` : 'No rate changed. ') + $('#bSrc').textContent; }
    catch (e) { $('#sheet .err').textContent = e.message; }
  };
}
function cell(budget, used) {
  if (budget == null) return '<td class="n">–</td><td class="n">–</td><td class="n">–</td><td></td>';
  const bal = budget - used, pct = budget ? Math.min(100, (used / budget) * 100) : 0;
  const cls = bal < 0 ? 'neg' : budget && bal / budget < 0.1 && used > 0 ? 'low' : '';
  return `<td class="n">${q(budget)}</td><td class="n">${q(used)}</td><td class="n ${cls}">${q(bal)}</td><td><div class="bar2"><i class="${bal < 0 ? 'o' : ''}" style="width:${pct}%"></i></div></td>`;
}
function renderBudget() {
  const b = $('#bBld').value;
  const ls = D.budget.lines.filter((l) => l.building === b);
  $('#brows').innerHTML = ls.map((l) => {
    if (l.cement != null) {
      let used = 0; for (const o of Object.values(D.orders)) if (o.line === l.key && !['rejected', 'cancelled'].includes(o.status)) used += +shownQty(o) || 0;
      return `<tr><td><b>${esc(l.floor)}</b><br><span class="note">Cement, bags</span></td>${cell(l.cement, used)}<td colspan="4"></td></tr>`;
    }
    if (l.rmc == null && l.steel == null) return `<tr><td><b>${esc(l.floor)}</b></td><td colspan="8" class="note">No budget. Requests here are tracked but not checked.</td></tr>`;
    return `<tr><td><b>${esc(l.floor)}</b>${l.opening ? `<br><span class="note">${esc(l.opening.note)}</span>` : ''}</td>${cell(l.rmc, usedOf(l, 'RMC'))}${cell(l.steel, usedOf(l, 'Steel'))}</tr>`;
  }).join('');
  $('#bSrc').textContent = `BOQ: ${D.budget.source}. Used = delivered before the portal (where shown) plus every open or completed request on the portal.`;
  $('#bFoot').textContent = `Delivered before the portal, from the site trackers (${D.budget.trackers.asOf}): steel ${q(D.budget.trackers.steel, 2)} MT, RMC ${q(D.budget.trackers.rmc, 0)} m³. The three wings are one structure, so the BOQ is per floor for the whole structure, not per wing.`;
  renderBoqCost();
}
function render() {
  renderTiles();
  $('#listView').hidden = tab !== 'list'; $('#budgetView').hidden = tab !== 'budget';
  $$('.tabs button').forEach((x) => x.setAttribute('aria-selected', x.dataset.tab === tab));
  if (tab === 'list') renderList(); else renderBudget();
}

// ---------- dialogs ----------
function open(html) { $('#sheet').innerHTML = html; $('#scrim').hidden = false; const f = $('#sheet input, #sheet select, #sheet textarea'); if (f) f.focus(); }
function close() { $('#scrim').hidden = true; $('#sheet').innerHTML = ''; }
$('#scrim').addEventListener('click', (e) => { if (e.target.id === 'scrim' || e.target.closest('[data-close]')) close(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#scrim').hidden) close(); });
const val = (name) => { const el = $(`#sheet [name="${name}"]`); return el ? el.value : ''; };
async function act(payload, okMsg) {
  const err = $('#sheet .box .err') || $$('#sheet .err').pop(), btns = $$('#sheet button');
  btns.forEach((b) => (b.disabled = true)); if (err) err.textContent = '';
  try {
    const r = await api('POST', payload);
    D.orders[r.doc.id] = r.doc;
    if (r.split) { r.split.forEach((x) => (D.orders[x.id] = x)); okMsg = `Ordered from ${r.split.length} vendors, one order each: ${r.split.map((x) => `${x.no} (${x.order.vendor})`).join(', ')}. The site confirms each delivery and Accounts pays each bill separately.`; }
    if (r.balance && payload.op === 'bill_check') {
      r.balance.forEach((x) => (D.orders[x.id] = x));
      const bills = [r.doc, ...r.balance.filter((x) => x.status === 'with_accounts')], rest = r.balance.filter((x) => x.status === 'ordered'), later = r.balance.filter((x) => x.status === 'received');
      okMsg = `Verified. ${bills.length > 1 ? `${bills.length} bills, each now its own entry with Accounts: ${bills.map((x) => `${x.no} (${x.order.vendor})`).join(', ')}.` : 'Hand the physical bill to Accounts.'}${rest.length ? ` Still to come: ${rest.map((x) => `${x.no}, ${x.qty} ${x.unit || ''}`).join('; ')} (awaiting delivery).` : ''}${later.length ? ` Bill still to come: ${later.map((x) => `${x.no}, ${x.qty} ${x.unit || ''}`).join('; ')}.` : ''} Hand the physical bills to Accounts.`;
    } else if (r.balance) { r.balance.forEach((x) => (D.orders[x.id] = x)); okMsg = `${okMsg || 'Order and bill saved.'} The rest, ${r.balance.map((x) => `${x.no}: ${(x.items || []).map((i) => `${i.spec} ${i.qty} ${x.unit || ''}`).join(', ')}`).join('; ')}, stays approved and waiting for an order.`; }
    render(); showOrder(r.doc.id, okMsg);
  } catch (e) { if (err) err.textContent = e.message; btns.forEach((b) => (b.disabled = false)); }
}

function lineOptions(building) {
  return D.budget.lines.filter((l) => l.building === building).map((l) => `<option value="${esc(l.key)}">${esc(l.floor)}</option>`).join('');
}
function newRequest() {
  const mats = Object.keys(D.materials);
  open(`<div class="top"><h3>New purchase request</h3><button class="x" data-close aria-label="Close">×</button></div>
  <div class="form">
    <label class="field">Material<select name="material">${mats.map((m) => `<option>${m}</option>`).join('')}</select></label>
    <label class="field" id="unitF" hidden>Unit<select name="unit"></select></label>
    <label class="field wide" id="specTF" hidden>Item<input name="specText" placeholder="e.g. shuttering plywood 12 mm" autocomplete="off"></label>
    <div class="wide items" id="items"></div>
    <label class="field">Needed by<input name="neededBy" type="date" value="${today()}"></label>
    <label class="field">Building<select name="building"><option value="Structure">Whole structure (A, B and Rehab)</option><option>Project</option></select></label>
    <label class="field">Floor<select name="line"></select></label>
    <label class="field">Wing<select name="wing"></select></label>
    <label class="field">Element / location<input name="element" placeholder="e.g. columns and shear walls" autocomplete="off"></label>
    <label class="field wide">Note for Purchase<textarea name="note" placeholder="Pour time, pump needed, preferred vendor…"></textarea></label>
  </div>
  <div class="chk" id="chk">Choose the floor and quantity to see the budget balance.</div>
  <p class="err"></p>
  <div class="acts"><button class="btn" data-close>Cancel</button><button class="btn go" id="send">Send for approval</button></div>`);
  // One row per size or grade; "Add another" lets steel 8, 12 and 16 mm go in one request.
  const specLabel = (m) => m === 'RMC' ? 'Grade' : m === 'Steel' ? 'Bar size' : m === 'Excavation' ? 'Type of work' : m === 'Others' ? 'Item' : 'Type';
  const addWord = (m) => m === 'RMC' ? 'grade' : m === 'Steel' ? 'bar size' : m === 'Excavation' ? 'type of work' : 'type';
  const unitNow = () => { const M = D.materials[val('material')]; return M.units ? val('unit') : M.unit; };
  const itemRow = (M, m, pick) => `<div class="irow">${M.specs ? `<label class="field">${specLabel(m)}<select data-k="spec">${M.specs.map((x) => `<option${x === pick ? ' selected' : ''}>${x}</option>`).join('')}</select></label>` : '<span></span>'}<label class="field"><span data-ql>Quantity (${esc(unitNow())})</span><input data-k="qty" inputmode="decimal" autocomplete="off"></label><button type="button" class="x" data-rm aria-label="Remove this line" title="Remove this line">×</button></div>`;
  const rowsBox = () => $('#items');
  const drawRows = (m) => {
    const M = D.materials[m];
    rowsBox().innerHTML = itemRow(M, m) + (M.specs ? `<button type="button" class="addrow" id="addRow">+ Add another ${addWord(m)}</button>` : '');
    tidyRows();
  };
  const tidyRows = () => { const rs = $$('#items .irow'); rs.forEach((r) => { r.querySelector('[data-rm]').style.visibility = rs.length > 1 ? 'visible' : 'hidden'; }); };
  const readItems = () => $$('#items .irow').map((r) => ({ spec: r.querySelector('[data-k=spec]')?.value, qty: r.querySelector('[data-k=qty]').value }));
  // Listeners go on this dialog's own form, so they end when the dialog closes and never stack.
  const form = $('#sheet .form');
  form.addEventListener('click', (e) => {
    if (e.target.id === 'addRow') {
      const m = val('material'), M = D.materials[m], used = readItems().map((x) => x.spec), next = M.specs.find((x) => !used.includes(x)) || M.specs[0];
      e.target.insertAdjacentHTML('beforebegin', itemRow(M, m, next)); tidyRows(); $$('#items .irow').pop().querySelector('[data-k=qty]').focus(); sync();
    } else if (e.target.closest('[data-rm]')) { e.target.closest('.irow').remove(); tidyRows(); sync(); }
  });
  const sync = () => {
    const m = val('material'), M = D.materials[m];
    const us = $('#sheet [name=unit]');
    if (rowsBox().dataset.m !== m) {
      rowsBox().dataset.m = m;
      $('#specTF').hidden = !!M.specs;
      $('#unitF').hidden = !M.units; us.innerHTML = (M.units || []).map((x) => `<option>${x}</option>`).join('');
      drawRows(m);
    }
    $$('#items [data-ql]').forEach((x) => (x.textContent = `Quantity (${unitNow()})`));
    const b = val('building'), ls = $('#sheet [name=line]');
    if (ls.dataset.b !== b) {
      let opts = lineOptions(b);
      if (b === 'Project') opts = D.budget.lines.filter((l) => l.building === b).map((l) => `<option value="${esc(l.key)}">${esc(l.floor)}</option>`).join('');
      ls.innerHTML = opts; ls.dataset.b = b;
      $('#sheet [name=wing]').innerHTML = (D.wings[b] || []).map((w) => `<option>${w}</option>`).join('');
    }
    if (m === 'Cement' && b === 'Project' && ls.dataset.auto !== m) { ls.value = 'Project|Cement'; ls.dataset.auto = m; }
    const line = D.budget.lines.find((l) => l.key === ls.value), qty = readItems().reduce((s, x) => s + num(x.qty), 0);
    const f = m === 'RMC' ? 'rmc' : m === 'Steel' ? 'steel' : m === 'Cement' ? 'cement' : null, chk = $('#chk');
    if (!line || !f || line[f] == null) { chk.className = 'chk'; chk.textContent = line ? `${line.floor} has no ${m === 'Others' ? '' : m + ' '}budget yet. The request is tracked but not checked against a budget.` : ''; return; }
    const used = f === 'cement' ? Object.values(D.orders).filter((o) => o.line === line.key && !['rejected', 'cancelled'].includes(o.status)).reduce((s, o) => s + (+shownQty(o) || 0), 0) : usedOf(line, m);
    const bal = line[f] - used, after = bal - qty, over = used + qty > line[f] * (1 + D.tolerance);
    chk.className = 'chk' + (over ? ' over' : '');
    const src = m === 'RMC' ? line.grades : m === 'Steel' ? line.dias : null;
    const specTxt = src && Object.keys(src).length ? readItems().filter((x) => x.spec).map((x) => { const k = specKey(m, x.spec), b = src[k] || 0, u = specUsed(m, k, line.key), a = b - u - num(x.qty);
      return b ? `${x.spec}: BOQ ${q(b)}, used ${q(u)}, after this ${q(a)}${a < -b * D.tolerance ? ' (over)' : ''}` : `${x.spec}: not in this floor's BOQ`; }).join(' · ') : '';
    const specOver = /\(over\)|not in this floor/.test(specTxt);
    chk.className = 'chk' + (over || specOver ? ' over' : '');
    chk.textContent = `${line.floor}: budget ${q(line[f])} ${M.unit}, used ${q(used)}, balance ${q(bal)}.` + (qty ? ` After this request: ${q(after)}.` : '') + (specTxt ? ` ${specTxt}.` : '') + (over || specOver ? ' This goes over the BOQ. Management will see that when approving.' : '');
  };
  form.addEventListener('input', sync); form.addEventListener('change', sync); sync();
  $('#send').addEventListener('click', async () => {
    const err = $('#sheet .err'); err.textContent = ''; $('#send').disabled = true;
    try {
      const M = D.materials[val('material')], its = readItems();
      const r = await api('POST', { op: 'request', data: { material: val('material'), items: M.specs ? its : undefined, spec: M.specs ? its[0].spec : val('specText'), qty: its[0].qty, unit: val('unit'), line: val('line'), wing: val('wing'), element: val('element'), neededBy: val('neededBy'), note: val('note') } });
      D.orders[r.doc.id] = r.doc; render(); showOrder(r.doc.id, r.doc.budgetAtRequest && r.doc.budgetAtRequest.over ? 'Sent to Management for approval (over budget).' : 'Sent to Management for approval.');
    } catch (e) { err.textContent = e.message; $('#send').disabled = false; }
  });
}

// what of an order's approval is still to be ordered (an order placed before the rest was kept as its own request)
function restOf(o) {
  if (!o.order || o.restNo || !(o.approval && o.approval.ok) || ['requested', 'pending_approval', 'rejected', 'cancelled'].includes(o.status)) return [];
  const got = (o.order.items && o.order.items.length ? o.order.items : [{ spec: o.spec, qty: o.order.qty }]);
  return itemsOf(o).map((it) => ({ spec: it.spec, qty: Math.round(((+it.qty || 0) - got.filter((x) => x.spec === it.spec).reduce((a, x) => a + (+x.qty || 0), 0)) * 1000) / 1000 }))
    .filter((x) => x.qty > 0.001 && x.qty > (+(itemsOf(o).find((i) => i.spec === x.spec) || {}).qty || 0) * (D.tolerance || 0.02));
}
// a phone photo of the bill, made small enough for site mobile data but readable (about 300–600 KB)
function shrinkBill(file, max = 2000, quality = 0.8) {
  return new Promise((ok, bad) => { const fr = new FileReader();
    fr.onerror = () => bad(new Error('That photo could not be opened. Take it again.'));
    fr.onload = () => { const img = new Image();
      img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', quality)); };
      img.onerror = () => bad(new Error('That photo could not be opened. Take it again.')); img.src = fr.result; };
    fr.readAsDataURL(file); });
}
function actionBox(o) {
  const c = D.can, u = o.unit;
  if (o.status === 'pending_approval' && c.approve) {
    const bk = o.budgetAtRequest || {}, over = bk.over;
    const budgetLine = bk.noBudget || bk.budget == null ? `${esc(o.floor)} has no ${esc(o.material)} budget line, so this request is not checked against a budget.`
      : `${esc(o.floor)} ${esc(o.material)} budget: ${q(bk.budget)} ${u}, used ${q(bk.used)}, balance ${q(bk.balance)}. After this request: ${q(bk.after)} ${u}.`;
    return `<div class="box"><h4>Approve this purchase</h4>
    ${itemTable(o)}
    <p class="note" style="margin:0">${esc(o.material)} ${esc(o.spec)}, ${multi(o) ? 'total ' : ''}${q(o.qty, 2)} ${u} for ${esc(o.building)} · ${esc(o.floor)}${o.element ? ' (' + esc(o.element) + ')' : ''}${o.neededBy ? ', needed by ' + day(o.neededBy) : ''}.${o.budgetRate ? ` At the budget rate this is about ${inr(o.qty * o.budgetRate)}.` : ''}</p>
    <div class="chk${over ? ' over' : ''}">${budgetLine}${over ? ' This is over budget.' : ''}</div>
    <label class="field">Note<textarea name="note" placeholder="Reason, needed for a rejection"></textarea></label><p class="err"></p>
    <div class="acts"><button class="btn warn" data-op="reject">Reject</button><button class="btn go" data-op="approve">Approve</button></div></div>`;
  }
  if (o.status === 'requested' && c.order) return `<div class="box"><h4>Place the order and enter the bill</h4>
    <p class="note" style="margin:0">Enter the quantity and rate for each size; put 0 for a size you are not buying now. Each size can have its own vendor, bill and PO no., and one size can be split between vendors with "+ Another vendor" (for example 18 m³ as 6 + 6 + 6 from three plants). Leave the vendor blank when it is the same as the row above. Each vendor's sizes become a separate order (${esc(o.no)}, ${esc(o.no)}-B…), so the site confirms and Accounts pays each vendor's bill on its own.</p>
    <div class="items">${itemsOf(o).map((it, i) => `<div class="nvpick" data-for="${esc(it.spec)}" data-qty="${it.qty}" style="display:flex;gap:6px;align-items:center;margin:10px 0 4px"><span class="note">How many vendors for ${esc(it.spec)}?</span>${[1, 2, 3, 4].map((n) => `<button type="button" class="btn small${n === 1 ? ' go' : ''}" data-nv="${n}">${n}</button>`).join('')}</div><div class="pline" data-spec="${esc(it.spec)}"><div class="irow r3"><b>${esc(it.spec)}<br><span class="note">approved ${q(it.qty, 3)} ${u}</span></b><label class="field">Qty ordered (${u})<input data-k="qty" inputmode="decimal" value="${it.qty}"></label><label class="field">Rate per ${u}, incl. GST (₹)<input data-k="rate" inputmode="decimal" placeholder="${((o.budgetRates || {})[it.spec] || o.budgetRate) ? 'Budget ₹' + Math.round((o.budgetRates || {})[it.spec] || o.budgetRate).toLocaleString('en-IN') : ''}"></label></div>
      <div class="irow r4"><label class="field">Vendor<input data-k="vendor" autocomplete="off" placeholder="${i ? 'Same as above' : ''}"></label><label class="field">Bill amount, incl. GST (₹)<input data-k="amount" inputmode="decimal" placeholder="Qty × rate"></label><label class="field">Bill no.<input data-k="billNo" autocomplete="off" placeholder="${i ? 'Same vendor: same bill' : ''}"></label><label class="field">PO no.<input data-k="poNo" autocomplete="off"></label></div><div class="acts" style="justify-content:flex-start;margin:2px 0 6px"><button type="button" class="btn small" data-addv>+ Another vendor for ${esc(it.spec)}</button></div></div>`).join('')}</div>
    <div class="form"><label class="field">Bill date<input name="billDate" type="date" value="${today()}"></label>
    <label class="field wide">Note<textarea name="note"></textarea></label></div><p class="err"></p>
    <div class="acts"><button class="btn go" data-op="order">Save order and bill</button></div></div>`;
  if (o.status === 'requested' && c.order) return `<div class="box"><h4>Place the order and enter the bill</h4>
    <div class="form"><label class="field">Vendor<input name="vendor" autocomplete="off"></label>
    <label class="field">Quantity ordered (${u})<input name="qty" inputmode="decimal" value="${o.qty}"></label>
    <label class="field">Rate per ${u}, incl. GST (₹)<input name="rate" inputmode="decimal" placeholder="${o.budgetRate ? 'Budget ₹' + o.budgetRate.toLocaleString('en-IN') : ''}"></label>
    <label class="field">Bill amount, incl. GST (₹) <span class="note">if the bill came with the order</span><input name="amount" inputmode="decimal"></label>
    <label class="field">Bill no.<input name="billNo" autocomplete="off"></label>
    <label class="field">Bill date<input name="billDate" type="date" value="${today()}"></label>
    <label class="field">PO no. (optional)<input name="poNo" autocomplete="off"></label>
    <label class="field wide">Note<textarea name="note"></textarea></label></div><p class="err"></p>
    <div class="acts"><button class="btn go" data-op="order">Save order and bill</button></div></div>`;
  if (o.status === 'ordered' && c.receive && multi(o)) return `<div class="box"><h4>Confirm what arrived at site</h4>
    <div class="items">${(o.order.items || itemsOf(o)).map((it) => `<div class="irow r2" data-spec="${esc(it.spec)}"><b>${esc(it.spec)}<br><span class="note">ordered ${q(it.qty, 3)} ${u}</span></b><label class="field">Received (${u})<input data-k="qty" inputmode="decimal" value="${it.qty}"></label></div>`).join('')}</div>
    <div class="form"><label class="field">Date received<input name="date" type="date" value="${today()}"></label>
    <label class="field wide">Delivery challan no(s).<input name="challan" placeholder="Separate several challans with commas" autocomplete="off"></label>
    <label class="field wide">Note<textarea name="note" placeholder="Quality issues, rejected trucks…"></textarea></label></div><p class="err"></p>
    <div class="acts"><button class="btn go" data-op="receive">Confirm received</button></div></div>`;
  const rest = c.order ? restOf(o) : [];
  const restBox = rest.length ? `<div class="box"><h4>Order the rest</h4><p class="note" style="margin:0">Management approved more than was ordered: ${rest.map((x) => `${esc(x.spec)} ${q(x.qty, 3)} ${u}`).join(', ')} still to order. This makes it a request of its own, approved, for Purchase to order (from one vendor or several).</p><div class="acts"><button class="btn go" data-op="rest">Order the rest: ${rest.map((x) => `${q(x.qty, 3)} ${u}`).join(' + ')}</button></div></div>` : '';
  if (restBox && !(o.status === 'ordered' && c.receive)) return restBox;
  if (o.status === 'ordered' && c.receive) return `<div class="box"><h4>Confirm what arrived at site</h4>
    <div class="form"><label class="field">Quantity received (${u})<input name="qty" inputmode="decimal" value="${o.order.qty}"></label>
    <label class="field">Date received<input name="date" type="date" value="${today()}"></label>
    <label class="field wide">Delivery challan no(s).<input name="challan" placeholder="Separate several challans with commas" autocomplete="off"></label>
    <label class="field wide">Note<textarea name="note" placeholder="Quality issues, rejected trucks…"></textarea></label></div><p class="err"></p>
    <div class="acts"><button class="btn go" data-op="receive">Confirm received</button></div></div>`;
  // the bill came to site with the material and the site signed it: Purchase checks it against the order
  if (o.status === 'received' && c.order) return `<div class="box"><h4>Verify the bill against the purchase order</h4>
    ${itemTable(o)}
    <p class="note" style="margin:0">Ordered ${q(o.order.qty, 2)} ${u} from ${esc(o.order.vendor)}${o.order.rate ? ` at ${multi(o) ? 'an average of ' : ''}${inr(o.order.rate)}` : ''}${o.order.poNo ? `, PO ${esc(o.order.poNo)}` : ''}. Site received ${q(o.receipt.qty, 2)} ${u} (challan ${esc(o.receipt.challan)}). Check the bill the site manager signed against the PO and the amount, then hand the physical copy to Accounts.</p>
    ${multi(o) ? `<div class="form"><label class="field">Bill no.<input name="billNo" autocomplete="off" value="${esc(o.order.billNo || '')}"></label>
    <label class="field">Bill date<input name="billDate" type="date"></label>
    <label class="field">Bill amount, incl. GST (₹)<input name="billAmount" inputmode="decimal" placeholder="${o.order.rate ? 'PO: ' + inr(receivedValue(o)) : ''}"></label>
    <label class="field">GST in the bill (₹)<input name="gst" inputmode="decimal"></label>
    <label class="field wide">Note<textarea name="note" placeholder="Needed if the bill does not match the PO"></textarea></label></div>` : `
    <p class="note" style="margin:8px 0 4px"><b>One line per bill.</b> Material came from more than one vendor, or in more than one bill? Add a line for each: each bill goes to Management for approval as its own entry.</p>
    <div class="items" id="bills">${billRow(o, { vendor: o.order.vendor, qty: o.receipt.qty, billNo: o.order.billNo || '', challan: o.receipt.challan })}</div>
    <div class="acts" style="justify-content:flex-start;margin:4px 0"><button type="button" class="btn" id="addBill">+ Add a bill from another vendor</button></div>
    <label style="display:flex;gap:6px;align-items:center;margin:2px 0 6px"><input type="checkbox" id="billLater"> The rest of the bill comes later (delivered, bill not received yet)</label>
    <div class="form"><label class="field">Still to come (not delivered yet), ${u}<input id="pend" inputmode="decimal" value="${Math.max(0, Math.round(((+o.order.qty || 0) - (+o.receipt.qty || 0)) * 1000) / 1000) || ''}" placeholder="0"></label>
    <label class="field wide">Note<textarea name="note" placeholder="Needed if the bills do not match what was received or the PO"></textarea></label></div>
    <p class="note" id="billSum" style="margin:0"></p>`}<p class="err"></p>
    <label class="field wide" style="margin-top:6px">Photo of the bill (photo or PDF)<input type="file" id="billScan" accept="image/*,application/pdf" capture="environment"><span class="note" id="billScanNote"></span></label>
    <div class="acts"><button class="btn go" data-op="bill_check">Verified, send to Management for approval</button></div></div>`;
  // Accounts enter the bill; it then goes to Management (WhatsApp and email) for approval
  if (o.status === 'with_accounts' && c.accounts) return `<div class="box"><h4>Enter the bill</h4>
    ${o.billApproval && !o.billApproval.ok ? `<p class="note bad">Sent back by ${who(o.billApproval.by)}: ${esc(o.billApproval.note || '')}</p>` : ''}
    <p class="note" style="margin:0">Received ${q(o.receipt ? o.receipt.qty : o.order.qty, 2)} ${u}${o.order.rate ? ` at the order rate of ${inr(o.order.rate)}: ${inr(receivedValue(o))}` : ''}. Saving sends the bill to Management for approval; once approved, pay it from Payments Out.</p>
    <div class="form"><label class="field">Vendor<input name="vendor" autocomplete="off" value="${esc((o.bill && o.bill.vendor) || o.order.vendor || '')}"></label>
    <label class="field">PO no.<input name="poNo" autocomplete="off" value="${esc((o.bill && o.bill.poNo) || o.order.poNo || '')}"></label>
    <label class="field">Bill no.<input name="billNo" autocomplete="off" value="${esc((o.bill && o.bill.billNo) || (o.billCheck && o.billCheck.billNo) || o.order.billNo || '')}"></label>
    <label class="field">Bill date<input name="billDate" type="date" value="${esc((o.bill && o.bill.billDate) || o.order.billDate || '')}"></label>
    <label class="field">Bill amount, incl. GST (₹)<input name="amount" inputmode="decimal" value="${o.bill ? o.bill.amount : (o.billCheck && o.billCheck.amount) || ''}"></label>
    <label class="field">GST in the bill (₹)<input name="gst" inputmode="decimal" value="${o.bill && o.bill.gst != null ? o.bill.gst : ''}"></label>
    <label class="field wide">Scan of the signed bill (photo or PDF)${o.bill && o.bill.scan ? ` · <a href="/api/me?purchase=1&photo=${encodeURIComponent(o.id + 'bill')}" target="_blank" rel="noopener">see the one attached</a>` : ''}<input type="file" id="billScan" accept="image/*,application/pdf" capture="environment"><span class="note" id="billScanNote"></span></label>
    <label class="field wide">Note<textarea name="note" placeholder="Reason, needed to put on hold"></textarea></label></div><p class="err"></p>
    <div class="acts"><button class="btn warn" data-op="hold">Put on hold</button><button class="btn go" data-op="bill_enter">Save and send for approval</button></div></div>`;
  if (o.status === 'bill_approval' && c.approve) return `<div class="box"><h4>Approve the bill for payment</h4>
    <p style="margin:0 0 8px;font-size:1.25em"><b>Invoice total ${inr(o.bill.amount)}</b>${o.bill.gst != null ? ` <span class="note">(incl. GST ${inr(o.bill.gst)})</span>` : ' <span class="note">(incl. GST)</span>'}</p>
    <p style="margin:0 0 8px">${o.bill.scan ? `<a class="btn" href="/api/me?purchase=1&photo=${encodeURIComponent(o.id + 'bill')}" target="_blank" rel="noopener">See the bill</a>` : '<span class="note">No photo of the bill was attached.</span>'}</p>
    <p class="note" style="margin:0">${esc(o.bill.vendor)}, bill ${esc(o.bill.billNo)} of ${esc(o.bill.billDate)}: <b>${inr(o.bill.amount)}</b>${o.bill.gst != null ? ` (GST ${inr(o.bill.gst)})` : ''}${o.bill.poNo ? `, PO ${esc(o.bill.poNo)}` : ''}. Received ${q(o.receipt ? o.receipt.qty : o.order.qty, 2)} ${u}${o.bill.expect ? `, ${inr(o.bill.expect)} at the order rate` : ''}.${o.bill.over ? ' <b class="bad">The bill is above what was delivered.</b>' : ''}</p>
    <div class="form"><label class="field">Pay on (optional)<input name="payOn" type="date"></label><label class="field wide">Note<textarea name="note" placeholder="Reason, needed to send it back"></textarea></label></div><p class="err"></p>
    <div class="acts"><button class="btn warn" data-op="bill_back">Send back to ${o.bill.team === 'purchase' ? 'Purchase' : 'Accounts'}</button><button class="btn go" data-op="bill_ok">Approve for payment</button></div></div>`;
  if (o.status === 'bill_approval' && (c.accounts || c.order)) return `<div class="box"><h4>Waiting for Management</h4><p class="note" style="margin:0">The bill (${inr(o.bill.amount)}) is with Management for approval. They were sent it on WhatsApp and email.</p></div>`;
  if (o.status === 'accounts_ok' && c.accounts) return `<div class="box"><h4>Pay this bill</h4>
    <p class="note" style="margin:0">Approved for ${inr(o.accounts.payable || o.order.amount)}${o.accounts.payOn ? `, <b>to be paid on ${day(o.accounts.payOn)}</b>` : ''}. Pay it from <b>Accounts → Payments Out</b> in the ERP: add a row and choose this bill under "Paying an approved purchase bill?". Saving that payment marks the bill Paid here, so every payment is in the books.</p>
    <div class="acts"><a class="btn go" href="/#/reg-payments">Open Payments Out</a></div></div>`;
  return '';
}
// one bill line on "Verify the bill": vendor, quantity on the bill, bill no., amount, challan(s)
function billRow(o, b) {
  return `<div class="irow" data-bill style="display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr)) auto;gap:6px;align-items:end;margin-bottom:6px">
    <label class="field">Vendor<input data-b="vendor" value="${esc(b.vendor || '')}" autocomplete="off"></label>
    <label class="field">Qty, ${esc(o.unit)}<input data-b="qty" inputmode="decimal" value="${b.qty != null ? esc(String(b.qty)) : ''}"></label>
    <label class="field">Bill no.<input data-b="billNo" value="${esc(b.billNo || '')}" autocomplete="off"></label>
    <label class="field">Bill date<input data-b="billDate" type="date" value="${esc(b.billDate || '')}"></label>
    <label class="field">Amount incl. GST (₹)<input data-b="amount" inputmode="decimal" placeholder="${o.order.rate && b.qty ? 'PO: ' + inr(b.qty * o.order.rate) : ''}"></label>
    <label class="field">GST (₹)<input data-b="gst" inputmode="decimal"></label>
    <label class="field">Challan(s)<input data-b="challan" value="${esc(b.challan || '')}" autocomplete="off"></label>
    <button type="button" class="btn" data-rmbill title="Remove this bill" style="padding:6px 10px">×</button></div>`;
}
function showOrder(id, okMsg) {
  const o = D.orders[id]; if (!o) return;
  const c = D.can, canCancel = ['pending_approval', 'requested'].includes(o.status) && (c.cancelAny || (o.requestedBy === D.me.username && c.request));
  // an order already placed (nothing received against it) can be cancelled by Purchase or Management, with the reason
  const canCancelOrder = (o.status === 'ordered' || (o.status === 'received' && !(+(o.receipt || {}).qty > 0)) || (['pending_approval', 'requested'].includes(o.status) && c.order)) && (c.order || c.cancelAny);
  const kv = (l, v) => v === '' || v == null ? '' : `<div><small>${l}</small>${v}</div>`;
  open(`<div class="top"><div><h3>${esc(o.no)} · ${esc(o.material)} ${esc(o.spec)}</h3><div style="margin-top:6px"><span class="st ${o.status}">${LABEL[o.status]}</span> ${flags(o)}</div></div><button class="x" data-close aria-label="Close">×</button></div>
  ${okMsg ? `<p class="ok" style="margin:0">${esc(okMsg)}</p>` : ''}
  <div class="kv">${kv('Requested', `${multi(o) ? 'Total ' : ''}${q(o.qty, 2)} ${esc(o.unit)}`)}${kv('For', `${esc(o.building)} · ${esc(o.floor)}`)}${kv('Wing', o.wing && o.wing !== '—' ? esc(o.wing) : '')}${kv('Element', esc(o.element))}${kv('Needed by', o.neededBy ? day(o.neededBy) : '')}${kv('Raised by', `${who(o.requestedBy)}, ${when(o.requestedAt)}`)}
  ${o.budgetAtRequest && !o.budgetAtRequest.noBudget ? kv('Floor balance at request', `${q(o.budgetAtRequest.balance)} ${esc(o.unit)} of ${q(o.budgetAtRequest.budget)}`) : ''}${kv('Budget rate', o.budgetRate ? inr(o.budgetRate) + ' per ' + esc(o.unit) : '')}
  ${o.approval ? kv(o.approval.ok ? 'Approved by' : 'Rejected by', `${who(o.approval.by)}, ${when(o.approval.at)}${o.approval.note ? '<br><span class="note">' + esc(o.approval.note) + '</span>' : ''}`) : ''}
  ${o.order ? kv('Vendor', esc(o.order.vendor)) + kv('Ordered', `${q(o.order.qty, 2)} ${esc(o.unit)} at ${multi(o) ? 'avg. ' : ''}${inr(o.order.rate)}`) + kv('Bill', `${[o.order.billNo ? esc(o.order.billNo) : '', o.order.billDate ? day(o.order.billDate) : ''].filter(Boolean).join(', ')}${o.order.billNo || o.order.billDate ? ': ' : ''}${inr(o.order.amount)}`) + kv('PO no.', esc(o.order.poNo)) : ''}
  ${o.bill ? kv('Bill (Accounts)', `${esc(o.bill.billNo)} of ${day(o.bill.billDate)}: ${inr(o.bill.amount)}${o.bill.scan ? ` · <a href="/api/me?purchase=1&photo=${encodeURIComponent(o.id + 'bill')}" target="_blank" rel="noopener">scan</a>` : ''}`) : ''}  ${o.receipt ? kv('Received', `${q(o.receipt.qty, 2)} ${esc(o.unit)} on ${day(o.receipt.date)}`) + kv('Challan', esc(o.receipt.challan) + (o.receipt.photo ? ` · <a href="/api/me?purchase=1&photo=${encodeURIComponent(o.id)}" target="_blank" rel="noopener">See the photo</a>` : '') + (o.receipt.vehicle ? ` · vehicle ${esc(o.receipt.vehicle)}` : '')) : ''}${o.approval && o.approval.via ? kv('Decided', esc(o.approval.via)) : ''}
  ${o.accounts ? kv('Approved for payment', `${inr(o.accounts.payable)} by ${who(o.accounts.by)}`) : ''}${o.payment ? kv('Paid', `${inr(o.payment.amount)} on ${day(o.payment.date)}, ${esc(o.payment.ref)}`) : ''}
  ${kv('Note', esc(o.note))}${o.hold && o.status === 'received' ? kv('On hold', esc(o.hold.note)) : ''}</div>
  ${o.status === 'received' && D.can.accounts || o.status === 'pending_approval' && D.can.approve ? '' : itemTable(o)}
  ${actionBox(o)}
  <div><h4 style="margin:0 0 8px;font-size:15px">History</h4><ol class="tl">${(o.history || []).map((h) => `<li><time>${when(h.at)}</time><span><b>${esc(h.did)}</b> · ${who(h.by)}${h.note ? `<br><span class="note">${esc(h.note)}</span>` : ''}</span></li>`).join('')}</ol></div>
  ${o.status === 'received' && D.can.receive && o.receipt ? `<details class="box" style="margin-top:8px"><summary style="cursor:pointer"><b>Correct what was received</b> <span class="note">(wrong challan number, quantity or date)</span></summary>
    <div class="form" id="rcE"><label class="field wide">Delivery challan no(s).<input data-r="challan" value="${esc(o.receipt.challan || '')}" autocomplete="off"></label>
    ${multi(o) ? '' : `<label class="field">Quantity received, ${esc(o.unit)}<input data-r="qty" inputmode="decimal" value="${esc(String(o.receipt.qty))}"></label>`}
    <label class="field">Date received<input data-r="date" type="date" value="${esc(o.receipt.date || '')}"></label>
    <label class="field wide">What was wrong<input data-r="note" placeholder="e.g. typed the challan numbers of another order" autocomplete="off"></label></div>
    <div class="acts"><button type="button" class="btn go" id="rcGo">Save the correction</button></div></details>` : ''}
  ${canCancelOrder ? `<details class="box" style="margin-top:8px"><summary style="cursor:pointer"><b>${['pending_approval', 'requested'].includes(o.status) ? 'Cancel this request' : 'Cancel this order'}</b></summary>
    <div class="form"><label class="field">Reason<select id="cxR"><option value="">Choose…</option>${['Not required', 'Vendor delay', 'Found a cheaper price', 'No supply', 'Other'].map((x) => `<option>${x}</option>`).join('')}</select></label>
    <label class="field wide">Note<input id="cxN" placeholder="Optional (needed for Other)" autocomplete="off"></label></div>
    <div class="acts"><button type="button" class="btn warn" id="cxGo">${['pending_approval', 'requested'].includes(o.status) ? 'Cancel the request' : 'Cancel the order'}</button></div></details>` : ''}
  ${(canCancel && !canCancelOrder) || D.me.role === 'admin' ? `<div class="acts">${canCancel && !canCancelOrder ? '<button class="btn warn small" data-op="cancel">Cancel this request</button>' : ''}${D.me.role === 'admin' ? '<button class="btn warn small" data-del>Delete (test entries)</button>' : ''}</div>` : ''}<p class="err"></p>`);
  const del = $('#sheet [data-del]');
  if (del) del.addEventListener('click', async () => {
    if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'Click again to delete permanently'; return; }
    try { await api('POST', { op: 'delete', id: o.id }); delete D.orders[o.id]; close(); render(); } catch (e) { const er = $$('#sheet .err').pop(); if (er) er.textContent = e.message; }
  });
  // the scanned bill: a photo is made small (as the site's challan photos), a PDF is sent as it is (up to 4 MB)
  let billScan = '';
  const bs = $('#billScan');
  if (bs) bs.addEventListener('change', async () => {
    const f = bs.files && bs.files[0], note = $('#billScanNote'); billScan = ''; if (!f) return;
    try {
      if (/pdf/i.test(f.type)) {
        if (f.size > 4e6) throw new Error('The PDF is over 4 MB. Scan it at a lower quality.');
        billScan = await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => bad(new Error('That file could not be opened.')); r.readAsDataURL(f); });
      } else billScan = await shrinkBill(f);
      note.textContent = `Attached: ${f.name}`;
    } catch (e) { note.textContent = e.message; }
  });
  // the same size from another vendor: a copy of the row, blank, with its own vendor, quantity, rate and bill
  const addv = (bt) => {
    const row = bt.closest('.pline'), cp = row.cloneNode(true);
    cp.querySelectorAll('[data-k]').forEach((el) => { el.value = ''; });
    const q = cp.querySelector('[data-k="qty"]'); if (q) q.placeholder = 'Qty from this vendor';
    const v = cp.querySelector('[data-k="vendor"]'); if (v) v.placeholder = 'Vendor';
    const bn = cp.querySelector('[data-k="billNo"]'); if (bn) bn.placeholder = '';
    const note = cp.querySelector('.irow b .note'); if (note) note.textContent = 'another vendor';
    const acts = cp.querySelector('[data-addv]').parentNode;
    acts.innerHTML = '<button type="button" class="btn small" data-addv>+ Another vendor for ' + esc(row.dataset.spec) + '</button> <button type="button" class="btn warn small" data-rmv>Remove this vendor</button>';
    let end = row; while (end.nextElementSibling && end.nextElementSibling.dataset.spec === row.dataset.spec) end = end.nextElementSibling;
    end.after(cp);
    wire(cp);
    if (q) q.focus();
  };
  const wire = (root) => {
    root.querySelectorAll('[data-addv]').forEach((bt) => bt.addEventListener('click', () => addv(bt)));
    root.querySelectorAll('[data-rmv]').forEach((bt) => bt.addEventListener('click', () => bt.closest('.pline').remove()));
  };
  // "How many vendors?" 1–4: that many rows for the size, the approved quantity shared evenly (each can be changed)
  $$('#sheet .nvpick [data-nv]').forEach((bt) => bt.addEventListener('click', () => {
    const pick = bt.closest('.nvpick'), spec = pick.dataset.for, n = +bt.dataset.nv, total = +pick.dataset.qty || 0;
    pick.querySelectorAll('[data-nv]').forEach((x) => x.classList.toggle('go', x === bt));
    const rowsOf = () => $$('#sheet .pline').filter((r) => r.dataset.spec === spec);
    while (rowsOf().length < n) { const r = rowsOf(); addv(r[r.length - 1].querySelector('[data-addv]')); }
    while (rowsOf().length > n) rowsOf().pop().remove();
    const each = Math.floor((total / n) * 1000) / 1000;
    rowsOf().forEach((r, i) => { const q = r.querySelector('[data-k="qty"]'); if (q) q.value = String(i === n - 1 ? Math.round((total - each * (n - 1)) * 1000) / 1000 : each); });
    const v = rowsOf()[0] && rowsOf()[0].querySelector('[data-k="vendor"]'); if (v) v.focus();
  }));
  const items0 = $('#sheet .items:not(#bills)'); if (items0) wire(items0);
  const bl = $('#bills');
  if (bl) {
    const sumUp = () => {
      const rows = $$('#sheet [data-bill]'), qt = rows.reduce((a, r) => a + num(r.querySelector('[data-b=qty]').value), 0), am = rows.reduce((a, r) => a + num(r.querySelector('[data-b=amount]').value), 0);
      const pend = num(($('#pend') || {}).value || 0), rcv = +o.receipt.qty || 0;
      $('#billSum').innerHTML = `Bills: <b>${q(qt, 2)} ${esc(o.unit)}</b>${am ? `, ${inr(am)}` : ''} · received ${q(rcv, 2)} ${esc(o.unit)}${Math.abs(qt - rcv) > 0.05 ? ' <span class="bad">· does not match what was received</span>' : ''}${pend > 0 ? ` · ${q(pend, 2)} ${esc(o.unit)} stays open, awaiting delivery` : ''}`;
    };
    $('#addBill').addEventListener('click', () => {
      const rows = $$('#sheet [data-bill]'), qt = rows.reduce((a, r) => a + num(r.querySelector('[data-b=qty]').value), 0), left = Math.max(0, Math.round(((+o.receipt.qty || 0) - qt) * 1000) / 1000);
      bl.insertAdjacentHTML('beforeend', billRow(o, { qty: left || '' }));
      bl.lastElementChild.querySelector('[data-b=vendor]').focus(); sumUp();
    });
    bl.addEventListener('click', (e) => { const b = e.target.closest('[data-rmbill]'); if (b && $$('#sheet [data-bill]').length > 1) { b.closest('[data-bill]').remove(); sumUp(); } });
    bl.addEventListener('input', sumUp); if ($('#pend')) $('#pend').addEventListener('input', sumUp); sumUp();
  }
  if ($('#rcGo')) $('#rcGo').addEventListener('click', () => {
    const data = {}; $$('#rcE [data-r]').forEach((el) => (data[el.dataset.r] = el.value.trim()));
    act({ op: 'receipt_edit', id: o.id, data }, 'Receipt corrected.');
  });
  if ($('#cxGo')) $('#cxGo').addEventListener('click', () => {
    const reason = $('#cxR').value; if (!reason) { $('#cxR').focus(); return; }
    if (!confirm(`Cancel ${o.no}${o.order ? ` (${o.order.vendor}, ${o.order.qty} ${o.unit})` : ''}? Reason: ${reason}`)) return;
    act({ op: 'cancel', id: o.id, data: { reason, note: $('#cxN').value } }, ['pending_approval', 'requested'].includes(o.status) ? 'Request cancelled.' : 'Order cancelled.');
  });
  $$('#sheet [data-op]').forEach((b) => b.addEventListener('click', () => {
    const op = b.dataset.op, data = {};
    $$('#sheet .box [name]').forEach((el) => (data[el.name] = el.value));
    const rows = $$('#sheet .box [data-spec]');
    if (rows.length) data.items = rows.map((r) => { const x = { spec: r.dataset.spec }; r.querySelectorAll('[data-k]').forEach((el) => (x[el.dataset.k] = el.value)); return x; });
    // one size from several vendors: every row goes as a part; one row per size on a one-size order: the plain fields
    if ((op === 'bill_enter' || op === 'bill_check') && billScan) data.scan = billScan;
    if (op === 'bill_check' && $$('#sheet [data-bill]').length) {
      data.bills = $$('#sheet [data-bill]').map((r) => { const x = {}; r.querySelectorAll('[data-b]').forEach((el) => (x[el.dataset.b] = el.value.replace(/,/g, '').trim())); return x; });
      data.pending = ($('#pend') && $('#pend').value.replace(/,/g, '').trim()) || '';
      if ($('#billLater') && $('#billLater').checked) data.billLater = true;
      // one bill from the ordered vendor for all of it: the plain check, as before
      if (data.bills.length === 1 && !(+data.pending > 0) && !data.billLater && data.bills[0].vendor.toLowerCase() === String(o.order.vendor || '').toLowerCase()) { data.billNo = data.bills[0].billNo; data.billAmount = data.bills[0].amount; data.billDate = data.bills[0].billDate; data.gst = data.bills[0].gst; delete data.bills; }
    }
    if (op === 'order' && data.items) {
      if (data.items.length > new Set(data.items.map((x) => x.spec)).size) { data.parts = data.items; delete data.items; }
      else if (!multi(o) && data.items.length === 1) { const x = data.items[0]; for (const k of ['qty', 'rate', 'vendor', 'amount', 'billNo', 'poNo']) if (x[k] != null && x[k] !== '') data[k] = x[k]; delete data.items; }
    }
    if (op === 'order' && data.items && !data.amount && !data.items.some((x) => x.vendor)) { const v = data.items.reduce((s, x) => s + num(x.qty) * num(x.rate), 0); if (v) data.amount = String(Math.round(v)); }
    if (op === 'order' && !data.amount && data.qty && data.rate) data.amount = String(Math.round(+data.qty.replace(/,/g, '') * +data.rate.replace(/,/g, '')));
    const msg = { approve: 'Approved. It is now with Purchase.', reject: 'Rejected.', receive: 'Receipt confirmed. Purchase checks the bill next.', order: 'Order saved. The site will confirm delivery.', accounts_ok: 'Approved for payment.', bill_check: 'Verified. Hand the physical bill to Accounts.', bill_enter: 'Bill saved and sent to Management for approval.', bill_ok: 'Bill approved. Accounts can pay it.', bill_back: 'Bill sent back to Accounts.', hold: 'Put on hold.', paid: 'Payment recorded.', cancel: 'Cancelled.' }[op];
    act({ op, id: o.id, data }, msg);
  }));
  const amt = $('#sheet [name=amount]'), qy = $('#sheet .box [name=qty]'), rt = $('#sheet [name=rate]');
  if (o.status === 'requested' && amt && multi(o)) {
    const rs = $$('#sheet .box .irow[data-spec]'), f = () => { const v = rs.reduce((s, r) => s + num(r.querySelector('[data-k=qty]').value) * num(r.querySelector('[data-k=rate]').value), 0); if (v && !amt.dataset.touched) amt.value = Math.round(v); };
    rs.forEach((r) => r.addEventListener('input', f)); amt.addEventListener('input', () => (amt.dataset.touched = '1'));
  } else if (o.status === 'requested' && amt && rt) { const f = () => { const v = (+qy.value.replace(/,/g, '') || 0) * (+rt.value.replace(/,/g, '') || 0); if (v && !amt.dataset.touched) amt.value = Math.round(v); }; qy.addEventListener('input', f); rt.addEventListener('input', f); amt.addEventListener('input', () => (amt.dataset.touched = '1')); }
}

// ---------- wiring ----------
$('#rows').addEventListener('click', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) showOrder(tr.dataset.id); });
$('#rows').addEventListener('keydown', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); showOrder(tr.dataset.id); } });
$('#tiles').addEventListener('click', (e) => { const t = e.target.closest('[data-st]'); if (!t) return; tileFilter = tileFilter === t.dataset.st ? null : t.dataset.st; tab = 'list'; render(); });
['#fStatus', '#fMat', '#fBld', '#fQ'].forEach((s) => $(s).addEventListener('input', () => { tileFilter = null; render(); }));
$('#bBld').addEventListener('change', render);
$$('.tabs button').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; render(); }));
$('#newBtn').addEventListener('click', newRequest);

Shell.init({ module: 'purchase', modsEl: document.getElementById('mods'), userEl: document.getElementById('user') }).then(async (me) => {
  if (!me) return;
  $('#main').hidden = false;
  try {
    D = await api('GET');
    $('#fMat').innerHTML += Object.keys(D.materials).map((m) => `<option>${m}</option>`).join('');
    $('#newBtn').hidden = !D.can.request;
    $('#woLink').hidden = !(D.can.order || D.can.accounts || D.can.approve);
    if (Object.values(D.orders).some(waitingFor)) $('#fStatus').value = 'mine';
    render();
    // opened from the approval message (Rafi Sir, 23 Dec 2026): /purchase?open=<id> shows that request with its bill
    const want = new URLSearchParams(location.search).get('open');
    if (want && D.orders[want]) showOrder(want);
  } catch (e) { $('#pageErr').textContent = e.message; }
});
