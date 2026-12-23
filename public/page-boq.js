// BOQs and project cost (Rafi Sir, 23 Dec 2026): every BOQ next to the contractor work orders, ordered, billed and
// paid, so the whole project cost is in one place. Data from /api/me?boq=1.
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = (n) => n == null || n === '' ? '' : '₹' + Math.round(+n).toLocaleString('en-IN');
const crs = (n) => { n = +n || 0; const a = Math.abs(n); return a >= 1e7 ? '₹' + (n / 1e7).toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 }) + ' Cr' : a >= 1e5 ? '₹' + (n / 1e5).toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 }) + ' L' : inr(n); };
const q = (n, d = 2) => n == null || n === '' || isNaN(n) ? '–' : (+n).toLocaleString('en-IN', { maximumFractionDigits: d });
const day = (iso) => iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
let D = null;

async function api(qs = '') {
  const r = await fetch('/api/me?boq=1' + qs, { credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong. Try again.');
  return j;
}
function open(html) { $('#sheet').innerHTML = html; $('#scrim').hidden = false; }
function close() { $('#scrim').hidden = true; $('#sheet').innerHTML = ''; }
$('#scrim').addEventListener('click', (e) => { if (e.target.id === 'scrim' || e.target.closest('[data-close]')) close(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#scrim').hidden) close(); });

const money = (n) => n == null ? '' : `<span title="${inr(n)}">${crs(n)}</span>`;
const tile = (n, label, raw) => `<div class="tile" ${raw ? '' : `title="${inr(n)}"`}><b>${raw || crs(n)}</b><span>${label}</span></div>`;

// one row per package: value (BOQ or contract), ordered / billed, paid, balance; null value = not priced yet
function rows() {
  const S = D.structure, R = [];
  const wosOf = (p) => D.wos.filter((w) => w.package === p);
  const woRow = (w) => ({ name: `${w.no} · ${w.contractor}`, sub: w.scope, boq: `Work order${w.mode === 'schedule' ? ' (by stage)' : ' (item rates)'}${w.status === 'pending_approval' ? ' · <span class="tag wait">awaiting approval</span>' : ''}`, value: w.value, spent: w.billed, paid: w.paid });
  R.push({ grp: 'Structure' });
  R.push({ name: 'RMC (concrete)', sub: `${q(S.rmc.qty, 0)} m³ incl. ${q(S.wastage.rmc * 100, 1)}% wastage, at the BOQ rates`, boq: '<span class="tag ok">Strubuild, 16 Nov</span>', value: S.rmc.value, spent: S.rmc.ordered, paid: S.rmc.paid });
  R.push({ name: 'Reinforcement steel', sub: `${q(S.steel.qty, 1)} MT incl. ${q(S.wastage.steel * 100, 1)}% wastage, at the BOQ rates`, boq: '<span class="tag ok">Strubuild, 16 Nov</span>', value: S.steel.value, spent: S.steel.ordered, paid: S.steel.paid });
  wosOf('Civil and structure').forEach((w) => R.push(woRow(w)));
  R.push({ grp: 'MEP' });
  for (const t of D.mep.trades) {
    const ws = D.wos.filter((w) => t.wos.includes(w.id));
    if (ws.length) ws.forEach((w) => R.push({ ...woRow(w), name: `${t.name}: ${w.no} · ${w.contractor}`, boq: `<span class="tag ok">MEP BOQ ${esc(t.rev)}</span> + work order` }));
    else R.push({ name: t.name, sub: `${t.count} items${t.rateOnly ? `, ${t.rateOnly} rate-only` : ''}`, boq: `<span class="tag ok">MEP BOQ${t.rev ? ' ' + esc(t.rev) : ''}, ${esc(day(t.date))}</span>`, value: null, why: 'Quantities only. Value comes in when the contractor\'s work order is entered.' });
  }
  R.push({ grp: 'Lifts, finishes and others' });
  const lifts = wosOf('Lifts');
  if (lifts.length) lifts.forEach((w) => R.push(woRow(w))); else R.push({ name: 'Lifts', boq: '<span class="tag">No BOQ</span>', value: null, why: 'Enter the lift work order when it is placed.' });
  const fin = wosOf('Finishes');
  R.push({ name: 'Finishes (tiles, doors, windows, paint, fittings, kitchen, lobbies)', boq: '<span class="tag wait">Awaited from architect</span>', value: fin.length ? fin.reduce((a, w) => a + w.value, 0) : null, spent: fin.reduce((a, w) => a + w.billed, 0) || null, paid: fin.reduce((a, w) => a + w.paid, 0) || null, why: fin.length ? '' : 'BOQ to come from Xarworkshop.' });
  wosOf('Other').forEach((w) => R.push(woRow(w)));
  for (const p of D.otherPurchases) R.push({ name: `Site purchases: ${p.material}`, sub: 'Ordered through Purchase; no BOQ', boq: '<span class="tag">No BOQ</span>', value: null, spent: p.ordered, paid: p.paid, why: '' });
  return R;
}

function render() {
  const R = rows().filter((r) => !r.grp);
  const priced = R.filter((r) => r.value != null), unpriced = R.filter((r) => r.value == null && !/^Site purchases/.test(r.name));
  const tv = priced.reduce((a, r) => a + r.value, 0), ts = R.reduce((a, r) => a + (+r.spent || 0), 0), tp = R.reduce((a, r) => a + (+r.paid || 0), 0);
  $('#tiles').innerHTML = tile(tv, 'Cost known so far (BOQ and work orders)') + tile(ts, 'Ordered and billed to date') + tile(tp, 'Paid to date') + tile(0, 'Packages not priced yet', String(unpriced.length));
  $('#pkNote').textContent = `All amounts include GST. "Cost known so far" adds only the packages that have a value: ${unpriced.length} package${unpriced.length === 1 ? '' : 's'} (${unpriced.map((r) => r.name.split(' (')[0]).join(', ')}) will add to it once priced. Paid is what was paid to contractors (after retention and TDS) and on paid purchase bills.`;
  $('#pkRows').innerHTML = rows().map((r) => r.grp ? `<tr class="grp"><td colspan="6">${esc(r.grp)}</td></tr>`
    : `<tr><td><b>${esc(r.name)}</b>${r.sub ? `<span class="sub2">${esc(r.sub)}</span>` : ''}</td><td>${r.boq || ''}</td>
      <td class="n">${r.value == null ? `<span class="tag np" title="${esc(r.why || '')}">Not priced</span>` : money(r.value)}</td>
      <td class="n">${r.spent ? money(r.spent) : '–'}</td><td class="n">${r.paid ? money(r.paid) : '–'}</td>
      <td class="n">${r.value == null ? '–' : money(Math.max(0, r.value - (+r.spent || 0)))}</td></tr>`).join('')
    + `<tr class="tot"><td>Total (priced packages)</td><td></td><td class="n">${money(tv)}</td><td class="n">${money(ts)}</td><td class="n">${money(tp)}</td><td class="n">${money(priced.reduce((a, r) => a + Math.max(0, r.value - (+r.spent || 0)), 0))}</td></tr>`;

  const S = D.structure;
  const cards = [`<div class="card"><h3>Structure: RMC and steel</h3><div class="meta">Strubuild · grade and bar-size breakup · ${esc(day(S.version))}</div>
      <div>${q(S.rmc.qty, 0)} m³ concrete · ${q(S.steel.qty, 1)} MT steel</div><div class="meta">Checked against every steel and RMC request, floor by floor.</div>
      <a class="btn" href="/purchase" style="justify-self:start">Open Budget by floor</a></div>`];
  for (const t of D.mep.trades) cards.push(`<div class="card"><h3>${esc(t.name)}</h3><div class="meta">MEP consultant (Trivarga)${t.rev ? ' · ' + esc(t.rev) : ''} · ${esc(day(t.date))} · ${esc(t.buildings.join(', '))}</div>
      <div>${t.count} items${t.rateOnly ? ` · ${t.rateOnly} rate-only (no quantity)` : ''}</div>${t.note ? `<div class="meta">${esc(t.note)}</div>` : ''}
      <div class="meta">${t.files.map(esc).join(' · ')}</div>
      <button class="btn" data-trade="${esc(t.key)}" style="justify-self:start">View items</button></div>`);
  cards.push(`<div class="card"><h3>Finishes</h3><div class="meta">${esc(D.finishes.from)}</div><div><span class="tag wait">Awaited</span></div><div class="meta">${esc(D.finishes.note)}</div></div>`);
  $('#cards').innerHTML = cards.join('');
}

async function showTrade(key) {
  open(`<div class="top"><h3>Loading…</h3><button class="x" data-close aria-label="Close">×</button></div>`);
  try {
    const { trade: t } = await api('&trade=' + encodeURIComponent(key));
    const ORD = ['Common', 'Sale commercial', 'A wing', 'Sale A wing', 'B wing', 'Sale B wing', 'C wing (Rehab)', 'Rehab (C wing)'];
    const splits = [...new Set(t.items.flatMap((i) => Object.keys(i.split || {})))].sort((a, b) => ORD.indexOf(a) - ORD.indexOf(b));
    const draw = () => {
      const f = ($('#tq').value || '').toLowerCase(), b = $('#tb').value;
      const list = t.items.filter((i) => (!b || i.building === b) && (!f || `${i.sr} ${i.section} ${i.parent || ''} ${i.desc}`.toLowerCase().includes(f)));
      let sec = null, par = null;
      $('#trows').innerHTML = list.map((i) => {
        const h = i.section !== sec ? `<tr class="grp"><td colspan="${5 + splits.length}">${esc(i.building)} · ${esc(i.section || 'General')}</td></tr>` : ''; if (i.section !== sec) par = null; sec = i.section;
        const showPar = i.parent && i.parent !== par; par = i.parent || null;
        return `${h}<tr><td>${esc(i.sr)}</td><td>${showPar ? `<span class="note">${esc(i.parent)}</span><br>` : ''}${esc(i.desc)}</td><td>${esc(i.unit)}</td><td class="n">${i.qty == null ? `<span class="tag">${esc(i.qtyNote || 'Rate only')}</span>` : q(i.qty)}</td>${splits.map((s) => `<td class="n">${i.split && i.split[s] ? q(i.split[s]) : ''}</td>`).join('')}<td>${esc(t.buildings.length > 1 ? i.building : '')}</td></tr>`;
      }).join('') || `<tr><td colspan="${5 + splits.length}" class="empty">No items match.</td></tr>`;
      $('#tcount').textContent = `${list.length} of ${t.items.length} items`;
    };
    $('#sheet').innerHTML = `<div class="top"><div><h3>${esc(t.name)} BOQ</h3><p class="note" style="margin:4px 0 0">${esc(t.files.join(' · '))}${t.rev ? ' · ' + esc(t.rev) : ''} · ${esc(day(t.date))}. Quantities from the MEP consultant; rates come from the contractor's work order.</p></div><button class="x" data-close aria-label="Close">×</button></div>
      <div class="tools"><label class="field">Search<input type="search" id="tq" placeholder="Item, size, section"></label>${t.buildings.length > 1 ? `<label class="field">Building<select id="tb"><option value="">All</option>${t.buildings.map((x) => `<option>${esc(x)}</option>`).join('')}</select></label>` : '<input type="hidden" id="tb" value="">'}<span class="note" id="tcount"></span></div>
      <div class="tbl"><table class="itbl"><thead><tr><th>No.</th><th>Item</th><th>Unit</th><th class="n">Qty</th>${splits.map((s) => `<th class="n">${esc(s)}</th>`).join('')}<th>${t.buildings.length > 1 ? 'Building' : ''}</th></tr></thead><tbody id="trows"></tbody></table></div>`;
    $('#tq').addEventListener('input', draw); $('#tb').addEventListener('input', draw); draw();
  } catch (e) { $('#sheet').innerHTML = `<div class="top"><h3>Could not load</h3><button class="x" data-close>×</button></div><p class="err">${esc(e.message)}</p>`; }
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-trade]'); if (b) showTrade(b.dataset.trade); });

Shell.init({ module: 'purchase', modsEl: document.getElementById('mods'), userEl: document.getElementById('user') }).then(async (me) => {
  if (!me) return;
  $('#main').hidden = false;
  try { D = await api(); render(); } catch (e) { $('#pageErr').textContent = e.message; }
});
