// The tower explorer: floors on the render, the floor plan by wing, live availability from the ERP (api/availability).
(() => {
  const T = window.TOWER;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LABEL = { available: 'Available', sold: 'Sold', unavailable: 'Not available' };
  const wingsOf = Object.keys(T.plan.wings);
  let floors = [], byFloor = new Map(), cur = null, wing = wingsOf[0], picked = null;

  $('elev').src = T.elevation.src; $('elev').width = T.elevation.w; $('elev').height = T.elevation.h;
  $('bands').setAttribute('viewBox', `0 0 ${T.elevation.w} ${T.elevation.h}`);
  $('name').textContent = T.name; document.title = `${T.name} · Explore the tower`;

  // a flat's number on its floor: A-1604 → wing A, floor 16, flat 4
  const parse = (u) => { const m = /^([A-Z]+)-(\d+?)(\d{2})$/.exec(u.no || ''); return m ? { wing: u.wing || m[1], floor: u.floor ?? +m[2], flat: +m[3] } : null; };

  function load(data) {
    byFloor = new Map();
    for (const u of data.units || []) {
      const p = parse(u); if (!p || !Number.isFinite(p.floor)) continue;
      const shape = T.flats[`${p.wing}-${p.flat}`];
      const f = { no: u.no, wing: p.wing, floor: p.floor, flat: p.flat, status: u.status, type: u.type || (shape && shape[1]) || '', sqft: u.sqft || (shape && shape[2]) || null, shape: shape && shape[0] };
      if (!byFloor.has(p.floor)) byFloor.set(p.floor, []);
      byFloor.get(p.floor).push(f);
    }
    floors = [...byFloor.keys()].sort((a, b) => a - b);
    for (const k of floors) byFloor.get(k).sort((a, b) => a.wing.localeCompare(b.wing) || a.flat - b.flat);
    const all = floors.flatMap((k) => byFloor.get(k));
    const n = (s) => all.filter((x) => x.status === s).length;
    $('sub').textContent = `${T.place} · ${wingsOf.length} wings · ${floors.length ? `floors ${floors[0]} to ${floors[floors.length - 1]}` : ''}`;
    $('sum').innerHTML = `<div><b>${n('available')}</b><span>available</span></div><div><b>${all.length}</b><span>residences</span></div><div><b>${esc([...new Set(all.map((x) => x.type.replace(/\s*compact/i, '')).filter(Boolean))].sort().join(', '))}</b><span>configurations</span></div>`;
    drawBands(); drawList();
    const first = [...floors].reverse().find((k) => byFloor.get(k).some((x) => x.status === 'available')) ?? floors[floors.length - 1];
    if (first != null) show(first);
  }

  // floor bands: the floors spread evenly over the residential face, bottom floor at the podium
  let bands = [];
  function drawBands() {
    const F = T.elevation.face, h = (F.bottom - F.top) / Math.max(floors.length, 1);
    const across = (y) => F.profile.reduce((b, p) => (Math.abs(p[0] - y) < Math.abs(b[0] - y) ? p : b));
    bands = floors.map((k, i) => { const y1 = F.bottom - i * h, y0 = y1 - h, [, x0, x1] = across((y0 + y1) / 2); return [y0, y1, x0, x1]; });
    $('bands').innerHTML = bands.map(([y0, y1, x0, x1], i) => `<rect class="band" data-f="${floors[i]}" x="${x0}" y="${y0.toFixed(1)}" width="${x1 - x0}" height="${(y1 - y0).toFixed(1)}"/>`).join('');
  }
  function drawList() {
    $('floors').innerHTML = [...floors].reverse().map((k) => {
      const l = byFloor.get(k), a = l.filter((x) => x.status === 'available').length;
      const dots = wingsOf.map((w) => l.filter((x) => x.wing === w).map((x) => `<i class="${x.status}" title="${esc(x.no)}"></i>`).join('')).join('<i class="gap"></i>');
      return `<button class="row" data-f="${k}"><span class="n">${k}</span><span class="dots">${dots}</span><span class="c">${a ? `${a} available` : 'Sold out'}</span></button>`;
    }).join('');
  }
  function show(k) {
    cur = k; const l = byFloor.get(k) || [];
    document.querySelectorAll('.band.on,.row.on').forEach((e) => e.classList.remove('on'));
    document.querySelectorAll(`[data-f="${k}"]`).forEach((e) => e.classList.add('on'));
    const a = l.filter((x) => x.status === 'available').length;
    $('fl').textContent = `Floor ${k} · ${a ? `${a} available` : 'sold out'}`;
    if (!l.some((x) => x.wing === wing && x.status === 'available') && l.some((x) => x.status === 'available')) wing = l.find((x) => x.status === 'available').wing;
    const av = l.filter((x) => x.status === 'available');
    $('avail').innerHTML = av.length ? `<h3>Available on this floor</h3><div class="chips">${av.map((x) => `<button data-open="${esc(x.no)}">${esc(x.no)}<small>${esc(x.type)}${x.sqft ? ` · ${x.sqft} sq ft` : ''}</small></button>`).join('')}</div>` : '<p class="none">No residences available on this floor.</p>';
    picked = null; drawPlan();
  }
  function drawPlan() {
    const W = T.plan.wings[wing], l = (byFloor.get(cur) || []).filter((x) => x.wing === wing);
    document.querySelectorAll('#wings button').forEach((b) => b.classList.toggle('on', b.dataset.w === wing));
    $('planImg').src = W.src; $('planSvg').setAttribute('viewBox', `${W.x} 0 ${W.w} ${T.plan.h}`);
    $('planSvg').innerHTML = l.filter((x) => x.shape).map((x) => `<polygon class="ap ${x.status}${picked === x.no ? ' on' : ''}" data-u="${esc(x.no)}" points="${x.shape}"><title>${esc(x.no)} · ${esc(x.type)} · ${LABEL[x.status]}</title></polygon>`).join('');
    $('flats').innerHTML = l.map((x) => `<button data-u="${esc(x.no)}" class="${picked === x.no ? 'on' : ''}"><span>${esc(x.no)}</span><span class="st ${x.status}">${LABEL[x.status]}</span></button>`).join('');
    const p = l.find((x) => x.no === picked);
    $('pick').innerHTML = p ? `<b>${esc(p.no)}</b> · ${esc(p.type)}${p.sqft ? ` · ${p.sqft} sq ft RERA carpet` : ''} · <span class="st ${p.status}">${LABEL[p.status]}</span>` : 'Tap a residence to open its plan.';
  }
  function tip(k) {
    const r = $('stage').getBoundingClientRect(), b = bands[floors.indexOf(k)]; if (!b) return;
    const l = byFloor.get(k), a = l.filter((x) => x.status === 'available').length;
    const t = $('tip'); const av = l.filter((x) => x.status === 'available').map((x) => x.no);
    t.innerHTML = `<b>${k}</b>Floor ${k}<br>${a ? `<span class="st available">Available: ${esc(av.join(', '))}</span>` : '<span class="st sold">Sold out</span>'}`;
    const x = Math.min(b[3] / T.elevation.w * r.width, r.width - 190); t.style.left = `${x}px`; t.style.top = `${(b[0] + b[1]) / 2 / T.elevation.h * r.height}px`; t.hidden = false;
  }

  $('bands').addEventListener('pointerover', (e) => { const k = e.target.dataset && e.target.dataset.f; if (k != null) { show(+k); tip(+k); } });
  $('bands').addEventListener('click', (e) => { const k = e.target.dataset && e.target.dataset.f; if (k != null) { show(+k); tip(+k); if (innerWidth < 861) $('card').scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
  $('stage').addEventListener('pointerleave', () => { $('tip').hidden = true; });
  $('floors').addEventListener('click', (e) => { const b = e.target.closest('.row'); if (b) { show(+b.dataset.f); tip(+b.dataset.f); } });
  $('wings').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { wing = b.dataset.w; picked = null; drawPlan(); } });
  const pick = (e) => { const t = e.target.closest('[data-u]'); if (t) { picked = t.dataset.u; drawPlan(); open(picked); } };
  $('planSvg').addEventListener('click', pick); $('flats').addEventListener('click', pick);
  $('avail').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) { const f = find(b.dataset.open); wing = f.wing; picked = f.no; drawPlan(); open(f.no); } });

  // a residence's own plan, close up
  const find = (no) => floors.flatMap((k) => byFloor.get(k)).find((x) => x.no === no);
  const availAll = () => floors.flatMap((k) => byFloor.get(k)).filter((x) => x.status === 'available');
  let openNo = null, lastFocus = null;
  function open(no) {
    const f = find(no); if (!f) return;
    const c = T.closeups[`${f.wing}-${f.flat}`];
    openNo = no; lastFocus = lastFocus || document.activeElement;
    $('mTitle').textContent = `Residence ${f.no}`;
    $('mMeta').innerHTML = `${esc(f.type)}${f.sqft ? ` · ${f.sqft} sq ft RERA carpet` : ''} · Wing ${esc(f.wing)}, floor ${f.floor} · <span class="st ${f.status}">${LABEL[f.status]}</span>`;
    if (c) { $('mImg').src = c[0]; $('mSvg').setAttribute('viewBox', `${c[1]} ${c[2]} ${c[3]} ${c[4]}`); $('mSvg').innerHTML = f.shape ? `<polygon points="${f.shape}"/>` : ''; document.querySelector('.zoom').style.setProperty('--ar', (c[3] / c[4]).toFixed(3)); }
    const list = availAll(), i = list.findIndex((x) => x.no === no);
    $('mPrev').disabled = i <= 0 && !(i < 0 && list.length); $('mNext').disabled = i >= list.length - 1 && i >= 0;
    const w = (T.walkthroughs || {})[`${f.wing}-${f.flat}`] || (T.walkthroughs || {})[f.type] || (T.walkthroughs || {})[String(f.type).replace(/\s+/g, '')];
    $('mTabs').hidden = !w; $('mTabs').dataset.src = w || ''; view('plan');
    $('modal').hidden = false; $('mClose').focus();
  }
  const step = (d) => { const list = availAll(); if (!list.length) return; let i = list.findIndex((x) => x.no === openNo);
    i = i < 0 ? (d > 0 ? 0 : list.length - 1) : Math.min(Math.max(i + d, 0), list.length - 1);
    const f = list[i]; if (f.floor !== cur) show(f.floor); wing = f.wing; picked = f.no; drawPlan(); open(f.no); };
  // a YouTube or Vimeo link plays in their player; anything else as a video file
  function embed(u) {
    let m = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/.exec(u);
    if (m) return `<iframe src="https://www.youtube-nocookie.com/embed/${m[1]}?rel=0&autoplay=1" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen title="3D walkthrough"></iframe>`;
    m = /vimeo\.com\/(?:video\/)?(\d+)/.exec(u);
    if (m) return `<iframe src="https://player.vimeo.com/video/${m[1]}?autoplay=1" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen title="3D walkthrough"></iframe>`;
    return `<video src="${esc(u)}" controls autoplay playsinline></video>`;
  }
  function view(v) {
    document.querySelectorAll('#mTabs button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    $('mZoom').hidden = v !== 'plan'; $('mWalk').hidden = v !== 'walk';
    $('mWalk').innerHTML = v === 'walk' ? embed($('mTabs').dataset.src) : '';
  }
  $('mTabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) view(b.dataset.v); });
  const close = () => { view('plan'); $('modal').hidden = true; openNo = null; if (lastFocus && lastFocus.focus) lastFocus.focus(); lastFocus = null; };
  $('mClose').addEventListener('click', close);
  $('mPrev').addEventListener('click', () => step(-1)); $('mNext').addEventListener('click', () => step(1));
  $('modal').addEventListener('click', (e) => { if (e.target === $('modal')) close(); });
  document.addEventListener('keydown', (e) => { if ($('modal').hidden) return; if (e.key === 'Escape') close(); if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); });

  const api = (window.TOWER_API || '/api/availability') + '?project=' + encodeURIComponent(T.code);
  if (window.TOWER_SAMPLE) load(window.TOWER_SAMPLE);
  else fetch(api).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then(load)
    .catch(() => { $('fl').textContent = 'Availability could not be loaded just now. Please try again in a moment.'; });
})();
