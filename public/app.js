// Dream India ERP: one-page app. Plain JavaScript, no outside libraries.
(() => {
  const app = document.getElementById('app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root = document) => root.querySelector(sel);
  // a file a buyer sent on WhatsApp (Meta keeps it 30 days): opened through the ERP, which holds the WhatsApp token
  const waMediaUrl = (commId, i) => `/api/comms?wamedia=${encodeURIComponent(commId)}&i=${i}`;
  const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  let me = null;

  // the accounts books follow the project on the picker: Dream Aspire is Dream India Builders' own books
  const BOOK_OF = { ASPIRE: 'aspire', LEGACY: 'legacy' }; // each project's own accounts books (lib/book.js)
  const bookOf = () => { try { const p = (projectList || []).find((x) => x.id === proj); return (p && BOOK_OF[p.code]) || 'signature'; } catch { return 'signature'; } };
  // the picked project also goes in two cookies, so every request carries it (pages with their own scripts, downloads)
  const keepProject = () => { try { if (/^\d+$/.test(String(proj ?? ''))) { document.cookie = `erp_proj=${proj}; Path=/; SameSite=Lax; Max-Age=31536000${location.protocol === 'https:' ? '; Secure' : ''}`; document.cookie = `erp_book=${bookOf()}; Path=/; SameSite=Lax; Max-Age=31536000${location.protocol === 'https:' ? '; Secure' : ''}`; } } catch { /* not ready */ } };
  async function api(path, body) {
    keepProject();
    const ctx = { 'X-Book': bookOf() };
    try { if (/^\d+$/.test(String(proj ?? ''))) ctx['X-Project'] = String(proj); } catch { /* the picker is not set up yet */ }
    const opt = body ? { method: 'POST', headers: { 'Content-Type': 'application/json', ...ctx }, body: JSON.stringify(body) } : { headers: ctx };
    // the browser could not reach the server (a dropped connection, the moment a new release goes live): a read is
    // tried again; a read that hangs is given up after a while and tried once more, so a screen never sits on
    // "Loading…" for ever; then a plain message with Try again instead of the browser's "Failed to fetch" (from Zuri)
    const wait = /crmfolder=|[?&]view=(todo|checks)|\/api\/(mgmt|books-crm|ca|acc-dashboard|intercompany)\b/.test(path) ? 45000 : 20000;
    let r;
    for (let i = 0; ; i++) {
      const ac = !body && typeof AbortController === 'function' ? new AbortController() : null;
      const tm = ac ? setTimeout(() => ac.abort(), wait) : null;
      try { r = await fetch(path, { credentials: 'same-origin', ...opt, ...(ac ? { signal: ac.signal } : {}) }); clearTimeout(tm); break; }
      catch (e) {
        clearTimeout(tm);
        if (!body && i < (ac && ac.signal.aborted ? 1 : 2)) { await new Promise((ok) => setTimeout(ok, 800 * (i + 1))); continue; }
        throw Object.assign(new Error(navigator.onLine === false ? 'You are offline. Check the internet connection and try again.' : 'The ERP could not reach the server just now. Please try again in a moment.'), { network: true });
      }
    }
    let j = {};
    try { j = await r.json(); } catch {}
    if (r.status === 401) { me = null; start(); throw new Error(j.error || 'Please sign in.'); }
    if (r.status === 403 && j.ndaRequired) { start(); throw new Error(j.error); }
    // an entry in a closed month: Head Accounts gives the reason, and it is kept in the audit log
    if (r.status === 400 && body && !body.reason && /books are closed up to/.test(j.error || '')) {
      const why = prompt(j.error + '\n\nReason:');
      if (why && why.trim()) return api(path, { ...body, reason: why.trim() });
    }
    if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong.'), { data: j });
    return j;
  }
  // a screen that could not load: the reason, and Try again when the server could not be reached
  function pageErr(e) {
    $('#page').innerHTML = `<div class="err">${esc(e.message)}${e.network ? ' <button type="button" class="small" id="pageRetry">Try again</button>' : ''}</div>`;
    if ($('#pageRetry')) $('#pageRetry').onclick = () => shell();
  }
  const can = (p) => !!me && me.perms.includes(p);
  // small contact icons (call, WhatsApp chat, email), drawn inline
  const IC = {
    call: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>',
    wa: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 20.5l1.3-4A8.5 8.5 0 1 1 8 19.6z"/><path d="M9.2 8.6c.2-.4.5-.5.8-.5h.5c.2 0 .4.1.5.4l.6 1.5c.1.2 0 .5-.1.7l-.5.6c.6 1.1 1.5 2 2.6 2.6l.6-.5c.2-.2.5-.2.7-.1l1.5.6c.3.1.4.3.4.5v.5c0 .3-.1.6-.5.8-.6.4-1.4.5-2.1.3a8 8 0 0 1-5.3-5.3c-.2-.7-.1-1.5.3-2.1z" fill="currentColor" stroke="none"/></svg>',
    mail: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  };
  function showErr(form, e) { let box = $('.err', form); if (!box) { box = document.createElement('div'); box.className = 'err'; form.appendChild(box); } box.textContent = e.message; }
  const logo = '<img src="/icon.svg" alt="">';
  // sign-in, first setup and password cards: the Dream India Realty logo
  const brand = (sub) => `<div class="brandlogo"><img src="/logo-dark.svg" alt="Dream India Realty" width="230" height="60"><span>ERP${sub ? ' · ' + esc(sub) : ''}</span></div>`;
  const wordmark = '<img class="wordmark" src="/logo.svg" alt="Dream India Realty" width="123" height="32">';

  // ---------- entry ----------
  async function start() {
    let s;
    try { s = await api('/api/session'); } catch (e) { app.innerHTML = `<div class="center"><div class="card"><p class="err">${esc(e.message)}</p></div></div>`; return; }
    if (s.state === 'no-db') return noDb();
    if (s.state === 'needs-setup') return setup(s.codeRequired);
    if (!s.user) return login();
    me = s.user;
    if (me.mustChange) return changePassword(true);
    if (me.nda) return ndaSign(me.nda);
    if (me.role === 'consultant') { location.replace('/drawings'); return; } // consultants see the drawings only
    shell();
  }

  function noDb() {
    app.innerHTML = `<div class="center"><div class="card wide">
      <div class="brandline">${logo}<div><b>Dream India ERP</b></div></div>
      <h1>The database is not connected yet</h1>
      <p class="muted">The ERP is installed, but it has no database to store data in.</p>
      <p>In Vercel, open the <b>dream-india-erp</b> project → <b>Storage</b> → <b>Create Database</b> → <b>Neon</b>, and connect it to all environments. Then reload this page.</p>
    </div></div>`;
  }

  function setup(codeRequired) {
    app.innerHTML = `<div class="center"><form class="card" id="f">
      ${brand('First-time setup')}
      <h1>Create the Admin login</h1>
      <p class="muted">This sets up the database and the first login. It can only be done once.</p>
      <label>Your name</label><input name="name" autocomplete="name" required>
      <label>Username</label><input name="username" autocomplete="username" required placeholder="e.g. rafi">
      <label>Password (at least 10 characters)</label><input name="password" type="password" autocomplete="new-password" required>
      <label>Password again</label><input name="password2" type="password" autocomplete="new-password" required>
      ${codeRequired ? '<label>Setup code</label><input name="code" required>' : ''}
      <div class="actions"><button>Set up the ERP</button></div>
    </form></div>`;
    $('#f').onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target, d = Object.fromEntries(new FormData(f));
      if (d.password !== d.password2) return showErr(f, new Error('The two passwords do not match.'));
      f.querySelector('button').disabled = true;
      try { await api('/api/session', { action: 'setup', ...d }); start(); } catch (e) { f.querySelector('button').disabled = false; showErr(f, e); }
    };
  }

  // sign-in posts go straight to the server: a wrong password (401) must show its message, not reload the card
  async function post(body) {
    const r = await fetch('/api/session', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    let j = {}; try { j = await r.json(); } catch {}
    if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong.'), { data: j });
    return j;
  }
  function login(username) {
    app.innerHTML = `<div class="center"><form class="card" id="f">
      ${brand()}
      <h1>Sign in</h1>
      <label>Username</label><input name="username" autocomplete="username" required autofocus value="${esc(username || '')}">
      <label>Password</label><input name="password" type="password" autocomplete="current-password" required>
      <div class="actions"><button>Sign in</button></div>
      <p class="small"><a href="#" id="forgot">Forgot password?</a></p>
    </form></div>`;
    $('#forgot').onclick = (e) => { e.preventDefault(); forgot($('#f').username.value.trim()); };
    $('#f').onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target, d = Object.fromEntries(new FormData(f)), btn = f.querySelector('button');
      btn.disabled = true;
      try { const r = await post({ action: 'login', ...d }); if (r.otp) return codeStep(r, d.username); start(); } catch (e) { btn.disabled = false; showErr(f, e); }
    };
  }
  // "Forgot password?": username → a code to the email on the login → a new password (and signed in)
  function forgot(username) {
    app.innerHTML = `<div class="center"><form class="card" id="f">
      ${brand()}
      <h1>Forgot password</h1>
      <p class="muted">Type your username. We will email a 6-digit code to the email on your login.</p>
      <label>Username</label><input name="username" autocomplete="username" required autofocus value="${esc(username || '')}">
      <div class="actions"><button>Email me a code</button><button type="button" class="ghost" id="back">Back</button></div>
    </form></div>`;
    $('#back').onclick = () => login(username);
    $('#f').onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target, u = f.username.value.trim(), btn = f.querySelector('button');
      btn.disabled = true;
      try { forgotSet(await post({ action: 'forgot', username: u }), u); } catch (e) { btn.disabled = false; showErr(f, e); }
    };
  }
  function forgotSet(o, username) {
    app.innerHTML = `<div class="center"><form class="card" id="f" autocomplete="off">
      ${brand()}
      <h1>Set a new password</h1>
      <p class="muted">If <b>${esc(username)}</b> has an email on its login, a 6-digit code was sent to ${esc(o.sentTo)}. It expires in ${Math.round((o.expiresIn || 600) / 60)} minutes. Check spam too. No email on your login? Ask the Admin.</p>
      <label for="code">6-digit code</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required autofocus class="otp">
      <label>New password (at least 10 characters)</label><input name="password" type="password" autocomplete="new-password" required>
      <label>New password again</label><input name="password2" type="password" autocomplete="new-password" required>
      <div class="actions"><button>Save and sign in</button><button type="button" class="ghost" id="back">Back</button></div>
    </form></div>`;
    $('#back').onclick = () => forgot(username);
    $('#f').onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target, d = Object.fromEntries(new FormData(f)), btn = f.querySelector('button');
      if (d.password !== d.password2) return showErr(f, new Error('The two passwords do not match.'));
      btn.disabled = true;
      try { await post({ action: 'forgot-finish', token: o.token, code: d.code, password: d.password }); start(); }
      catch (e) { btn.disabled = false; showErr(f, e); if (e.data && e.data.restart) setTimeout(() => forgot(username), 2500); }
    };
  }
  // the second step: the code from the sign-in app, a code sent by WhatsApp or email, or "Add your email" first
  function codeStep(o, username) {
    if (o.method === 'add-email') return addEmailStep(o, username);
    let token = o.token, timer = null;
    app.innerHTML = `<div class="center"><form class="card" id="f" autocomplete="off">
      ${brand()}
      <h1>Enter your code</h1>
      <p class="muted" id="sentTo"></p>
      <label for="code">6-digit code</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required autofocus class="otp">
      <label class="check"><input type="checkbox" name="remember" checked> Remember this device for 30 days</label>
      <div class="actions"><button>Verify</button><button type="button" class="ghost" id="again" disabled>Send again</button><button type="button" class="ghost" id="back">Back</button></div>
      <p class="small" id="byMail" hidden><a href="#" id="mailIt">Email me a code instead</a></p>
    </form></div>`;
    const f = $('#f'), again = $('#again');
    const show = (x) => {
      $('#sentTo').textContent = x.method === 'app' ? 'Enter the 6-digit code from your authenticator app.'
        : `Enter the 6-digit code sent to ${x.sentTo}. It expires in ${Math.round((x.expiresIn || 600) / 60)} minutes.${x.adding ? ' Your email is saved on your login once the code is right.' : ''}`;
      $('#byMail').hidden = !x.canEmail;
      clearInterval(timer); again.hidden = x.method === 'app';
      if (x.method === 'app') return;
      let left = x.resendAfter || 30; again.disabled = true; again.textContent = `Send again (${left})`;
      timer = setInterval(() => { if (!again.isConnected) return clearInterval(timer); left--; if (left <= 0) { clearInterval(timer); again.disabled = false; again.textContent = 'Send again'; } else again.textContent = `Send again (${left})`; }, 1000);
    };
    show(o);
    const fail = (e) => { showErr(f, e); if (e.data && e.data.restart) { $('#code').disabled = true; f.querySelector('button').disabled = true; again.disabled = true; clearInterval(timer); } };
    const resend = async (email) => {
      again.disabled = true;
      try { const r = await post({ action: 'login-resend', token, email: !!email }); token = r.token; show(r); const box = $('.err', f); if (box) box.remove(); $('#code').value = ''; $('#code').focus(); }
      catch (e) { fail(e); if (!(e.data && e.data.restart)) again.disabled = false; }
    };
    again.onclick = () => resend(false);
    $('#mailIt').onclick = (e) => { e.preventDefault(); resend(true); };
    $('#back').onclick = () => { clearInterval(timer); login(username); };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const btn = f.querySelector('button'); btn.disabled = true;
      try {
        const r = await post({ action: 'login-otp', token, code: $('#code').value.trim(), remember: f.remember.checked }); clearInterval(timer);
        if (r.user && !r.user.hasApp && !r.user.mustChange) return appOffer(r.user);
        start();
      } catch (e) { btn.disabled = false; fail(e); }
    };
  }
  // no email and no sign-in app on the login yet: the person adds their own email, which takes the code
  function addEmailStep(o, username) {
    app.innerHTML = `<div class="center"><form class="card" id="f">
      ${brand()}
      <h1>Add your email</h1>
      <p class="muted">Your login has no email yet. Type your own email: we send a 6-digit code there, and once you type it the email is saved on your login for your next sign-ins.</p>
      <label for="em">Your email</label><input id="em" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" maxlength="120" required autofocus placeholder="name@dreamindiagroup.com">
      <div class="actions"><button>Send the code</button><button type="button" class="ghost" id="back">Back</button></div>
    </form></div>`;
    const f = $('#f');
    $('#back').onclick = () => login(username);
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const btn = f.querySelector('button'); btn.disabled = true;
      try { codeStep(await post({ action: 'login-email-add', token: o.token, email: $('#em').value.trim() }), username); }
      catch (e) { btn.disabled = false; showErr(f, e); if (e.data && e.data.restart) setTimeout(() => login(username), 2500); }
    };
  }
  // right after a sign-in with a code: offer the sign-in app ("Later" goes on to the ERP)
  function appOffer(user) {
    app.innerHTML = `<div class="center"><div class="card" id="offer">
      ${brand(user.name)}
      <h1>Set up a sign-in app?</h1>
      <p class="muted">With an authenticator app on your phone (Google Authenticator, Microsoft Authenticator or similar), you type the code it shows instead of waiting for an email. It takes a minute.</p>
      <div class="actions"><button id="now">Set up now</button><button class="ghost" id="later">Later</button></div>
      <div id="setup"></div>
    </div></div>`;
    $('#later').onclick = () => start();
    $('#now').onclick = () => { $('#now').hidden = true; $('#later').textContent = 'Not now'; appSetup($('#setup'), () => { toast('Sign-in app set up. Next time, type the code it shows.'); start(); }); };
  }
  // the set-up: QR code and the secret written out, then a code from the app to confirm
  async function appSetup(box, done) {
    let s; try { s = await api('/api/session', { action: 'app-begin' }); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    box.innerHTML = `<form class="appsetup">
      <ol class="small"><li>Open your authenticator app and add an account (the <b>+</b>).</li><li>Scan this code, or type the key below by hand (account: ${esc(s.account)}, time-based).</li><li>Type the 6-digit code the app shows.</li></ol>
      <img class="qr" src="${esc(s.qr)}" alt="QR code for the sign-in app" width="220" height="220">
      <p class="small muted">Key: <code class="secret">${esc(s.secret)}</code></p>
      <label>Code from the app</label><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required class="otp">
      <div class="actions"><button>Confirm</button></div>
    </form>`;
    const f = $('form', box);
    f.onsubmit = async (ev) => {
      ev.preventDefault(); const btn = $('button', f); btn.disabled = true;
      try { await api('/api/session', { action: 'app-confirm', code: f.code.value.trim() }); done(); } catch (e) { btn.disabled = false; showErr(f, e); }
    };
  }
  // Change password page: the person's own sign-in app (set up, or remove with a code from it or an email code)
  async function myApp() {
    const wrap = $('.center'); if (!wrap) return;
    const box = document.createElement('div'); box.className = 'card'; box.style.marginTop = '14px';
    wrap.appendChild(box);
    const paint = async () => {
      let st; try { st = await api('/api/session', { action: 'app' }); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
      if (!st.hasApp) {
        box.innerHTML = `<h2>Sign-in app</h2><p class="muted small">Not set up. With an authenticator app you type the code it shows at sign-in instead of waiting for an email.</p><div class="actions"><button type="button" id="appGo">Set up a sign-in app</button></div><div id="appBox"></div>`;
        $('#appGo', box).onclick = () => { $('#appGo', box).hidden = true; appSetup($('#appBox', box), () => { toast('Sign-in app set up.'); paint(); }); };
        return;
      }
      let token = null;
      box.innerHTML = `<h2>Sign-in app</h2><p class="muted small">Set up on ${esc(fmtDate(st.since))}. To remove it (for a new phone), type a code from the app${st.canEmail ? ' or ask for an email code' : ''}.</p>
        <form id="appRm"><label>Code</label><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required class="otp">
        <div class="actions"><button class="danger">Remove the sign-in app</button>${st.canEmail ? '<button type="button" class="ghost" id="appMail">Email me a code</button>' : ''}</div><p class="small muted" id="appHint"></p></form>`;
      const f = $('#appRm', box);
      if ($('#appMail', box)) $('#appMail', box).onclick = async (e) => { e.target.disabled = true; try { const r = await api('/api/session', { action: 'app-email' }); token = r.token; $('#appHint', box).textContent = `Type the code sent to ${r.sentTo}.`; } catch (x) { showErr(f, x); } e.target.disabled = false; };
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        if (!confirm('Remove your sign-in app? You will sign in with an email code until you set one up again.')) return;
        try { await api('/api/session', { action: 'app-remove', code: f.code.value.trim(), token }); toast('Sign-in app removed.'); paint(); } catch (e) { showErr(f, e); }
      };
    };
    paint();
  }

  // The confidentiality agreement at sign-in: read to the end (the tick box opens only then), tick, initial, Agree.
  function ndaSign(nda) {
    app.innerHTML = `<div class="center"><form class="card" id="nda" style="max-width:760px">
      ${brand(me.name)}
      <h1 style="margin-bottom:4px">${esc(nda.title)}</h1>
      <p class="muted small" style="margin-top:0">Please read the whole agreement. The tick box opens when you reach the end.</p>
      <div id="ndaText" tabindex="0" style="white-space:pre-wrap;max-height:52vh;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:14px 16px;background:#fff;font-size:14px;line-height:1.55">${esc(nda.body)}<p style="margin:18px 0 0;font-weight:600">End of agreement.</p></div>
      <p class="small muted" id="ndaHint" style="margin:8px 0">Scroll down to the end of the agreement ↓</p>
      <label class="check"><input type="checkbox" name="agree" id="ndaAgree" disabled> I have read the whole agreement and I agree to it.</label>
      <label>Your initials</label><input name="initials" id="ndaInit" maxlength="12" autocomplete="off" placeholder="e.g. R K" style="max-width:180px;text-transform:uppercase" disabled required>
      <p class="small muted" style="margin:6px 0 0">Signed electronically as ${esc(me.name)} (${esc(me.username)}), with today's date and time.</p>
      <div class="actions"><button id="ndaGo" disabled>Agree and continue</button><button type="button" class="ghost" id="out">Sign out</button></div>
    </form></div>`;
    const box = $('#ndaText'), agree = $('#ndaAgree'), init = $('#ndaInit'), go = $('#ndaGo');
    let read = false;
    const check = () => {
      if (!read && box.scrollTop + box.clientHeight >= box.scrollHeight - 8) { read = true; agree.disabled = false; init.disabled = false; $('#ndaHint').textContent = 'You have reached the end. Tick the box and type your initials.'; }
      go.disabled = !(read && agree.checked && init.value.replace(/[^A-Za-z]/g, '').length >= 2);
    };
    box.addEventListener('scroll', check); agree.onchange = check; init.oninput = check; setTimeout(check, 50);
    $('#out').onclick = signOut;
    $('#nda').onsubmit = async (ev) => {
      ev.preventDefault(); if (go.disabled) return;
      go.disabled = true;
      try { await api('/api/session', { action: 'nda-sign', version: nda.version, agree: agree.checked, readToEnd: read, initials: init.value }); toast('Thank you. The signed agreement is saved on your record.'); start(); }
      catch (e) { showErr($('#nda'), e); go.disabled = false; }
    };
  }
  function changePassword(forced) {
    const html = `<form class="card" id="pw">
      ${brand(me.name)}
      <h1>${forced ? 'Choose your own password' : 'Change password'}</h1>
      ${forced ? '<p class="muted">You signed in with a temporary password. Choose your own before continuing.</p>' : ''}
      <label>Current password</label><input name="current" type="password" autocomplete="current-password" required>
      <label>New password (at least 10 characters)</label><input name="next" type="password" autocomplete="new-password" required>
      <label>New password again</label><input name="next2" type="password" autocomplete="new-password" required>
      <div class="actions"><button>Save password</button>${forced ? '<button type="button" class="ghost" id="out">Sign out</button>' : '<button type="button" class="ghost" id="cancel">Cancel</button>'}</div>
    </form>`;
    app.innerHTML = `<div class="center">${html}</div>`;
    const f = $('#pw');
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      if (d.next !== d.next2) return showErr(f, new Error('The two new passwords do not match.'));
      try { await api('/api/session', { action: 'password', current: d.current, next: d.next }); start(); } catch (e) { showErr(f, e); }
    };
    if ($('#out')) $('#out').onclick = signOut;
    if ($('#cancel')) $('#cancel').onclick = () => start();
    if (!forced) { myApp(); myDevices(); }
  }
  // devices that skip the sign-in code ("Remember this device for 30 days"): the person can remove any of them
  async function myDevices() {
    const wrap = $('.center'); if (!wrap) return;
    const box = document.createElement('div'); box.className = 'card'; box.style.marginTop = '14px';
    wrap.appendChild(box);
    const paint = (list) => {
      box.innerHTML = `<h2>Remembered devices</h2><p class="muted small">These browsers sign in without a code until the date shown. Changing your password signs them all out.</p>
        ${list.length ? `<div class="table-wrap"><table><tr><th>Device</th><th>Last used</th><th>Until</th><th></th></tr>${list.map((d) => `<tr><td>${esc(d.label || 'Device')}${d.current ? ' <span class="pill good">this one</span>' : ''}</td><td>${esc(fmtDate(d.last_used_at || d.created_at))}</td><td>${esc(fmtDate(d.expires_at))}</td><td><button type="button" class="ghost small" data-dev="${+d.id}">Remove</button></td></tr>`).join('')}</table></div>` : '<p class="muted small">None.</p>'}`;
      box.querySelectorAll('[data-dev]').forEach((b) => (b.onclick = async () => { b.disabled = true; try { paint((await api('/api/session', { action: 'device-remove', id: +b.dataset.dev })).devices); } catch (e) { alert(e.message); b.disabled = false; } }));
    };
    try { paint((await api('/api/session', { action: 'devices' })).devices); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }
  async function signOut() { await api('/api/session', { action: 'logout' }).catch(() => {}); chat.unmount(); me = null; location.hash = ''; start(); }

  // ---------- shell ----------
  const anyOf = (...ps) => ps.some(can);
  const sec = (m) => !!me && (me.sections || []).includes(m);
  const PAGES = [
    { key: 'home', label: 'Home', show: () => true },
    { key: 'mgmt', label: 'Management dashboard', show: () => can('mgmt.view') },
    { key: 'waiting', label: 'Waiting for approval', show: () => me.role === 'admin' || me.username === 'sameer' },
    { key: 'mkthub', label: 'Marketing', show: () => anyOf('marketing.view', 'tm.view', 'tm.manage', 'tm.entry', 'tm.sheets', 'tm.callers') },
    { key: 'marketing', label: 'Campaigns & leads', show: () => can('marketing.view'), sub: true },
    { key: 'telemarketing', label: 'Telemarketing', show: () => anyOf('tm.view', 'tm.manage', 'tm.entry', 'tm.sheets', 'tm.callers'), sub: true },
    { key: 'opportunities', label: 'New opportunities (feasibility)', show: () => anyOf('masters.edit', 'mgmt.view') },
    { key: 'feasibility', label: 'Feasibility', show: () => anyOf('masters.edit', 'mgmt.view') && !!proj, sub: true },
    { key: 'pdocs', label: 'Project documents', show: () => anyOf('mgmt.view', 'accounts.view', 'masters.edit') && !!proj, sub: true },
    { key: 'land', label: 'Land & title', show: () => anyOf('mgmt.view', 'accounts.view', 'masters.edit') && !!proj, sub: true },
    { key: 'approvals', label: 'Approvals', show: () => anyOf('mgmt.view', 'accounts.view', 'masters.edit', 'approvals.work') && !!proj, sub: true },
    { key: 'pdrawings', label: 'Drawings', show: () => !!proj && (anyOf('mgmt.view', 'masters.edit', 'accounts.view', 'approvals.work')), sub: true },
    { key: 'slums', label: 'Slum register', show: () => anyOf('mgmt.view', 'accounts.view', 'masters.edit') && !!proj, sub: true },
    { key: 'targets', label: 'Sales targets', show: () => anyOf('reports.view', 'leads.all', 'inventory.view') && !!proj },
    { key: 'training', label: 'Training videos', show: () => true },
    { key: 'help', label: 'Help', show: () => true },
    { group: 'CRM' },
    // one tile per job (from Zuri, 27 Nov 2026): each opens its first page, with the others as tabs on top (HUBS below)
    { key: 'sc-today', label: 'Today', sub: true, show: () => hubOn('sc-today'), href: () => hubHref('sc-today') },
    { key: 'sc-flats', label: 'Flats & buyers', sub: true, show: () => hubOn('sc-flats'), href: () => hubHref('sc-flats') },
    { key: 'sc-inv', label: 'Inventory & pricing', sub: true, show: () => hubOn('sc-inv'), href: () => hubHref('sc-inv') },
    { key: 'sc-coll', label: 'Collections', sub: true, show: () => hubOn('sc-coll'), href: () => hubHref('sc-coll') },
    { key: 'crmtodo', label: 'Today', show: () => anyOf('demand.raise', 'booking.create', 'booking.approve', 'ledger.view') },
    { key: 'flats', label: 'Flats & buyers', show: () => anyOf('inventory.view', 'ledger.view') },
    { key: 'units', label: 'Book a flat (inventory)', show: () => can('inventory.view') },
    { key: 'receipts', label: 'Receipts', show: () => anyOf('receipt.enter', 'receipt.approve', 'ledger.view') },
    { key: 'sc-dev', label: 'Developer’s bookings', show: () => anyOf('inventory.view', 'ledger.view') && ctrProject(), href: () => '#/flats?t=developer' },
    { key: 'sc-con', label: 'Contractor’s bookings', show: () => anyOf('inventory.view', 'ledger.view') && ctrProject(), href: () => '#/flats?t=contractor' },
    { key: 'sc-appr', label: 'Bookings & approvals', show: () => anyOf('inventory.view', 'ledger.view'), href: () => '#/flats?f=approval' },
    { key: 'comms', label: 'Inbox', show: () => can('ledger.view') },
    { key: 'team', label: 'Dream Chat', show: () => anyOf('ledger.view', 'receipt.enter') && !(can('accounts.enter') && !can('demand.raise') && !can('booking.create')) },
    { group: 'CRM tools' },
    { key: 'collections', label: 'Collections', show: () => can('ledger.view') },
    { key: 'dues', label: 'Dues & actions', show: () => anyOf('ledger.view', 'accounts.view') },
    { key: 'notices', label: 'Ageing & cancellation notices', sub: true, show: () => can('ledger.view') },
    { key: 'reports', label: 'Reports', show: () => can('reports.view') },
    { key: 'changes', label: 'Change approvals', show: () => anyOf('booking.approve', 'receipt.approve', 'accounts.manage') || me.username === 'teju' },
    { key: 'demands', label: 'Stages & demands', show: () => anyOf('demand.raise', 'demand.approve', 'ledger.view') },
    { key: 'stages', label: 'Construction stages', show: () => can('stage.record'), sub: true },
    { key: 'letters', label: 'Demand letters (many flats)', show: () => anyOf('demand.raise', 'ledger.view') },
    { key: 'prices', label: 'Price list & cost sheet', show: () => can('inventory.view') },
    { key: 'parking', label: 'Parking', show: () => can('inventory.view') },
    { key: 'partners', label: 'Channel partner ledger', show: () => can('ledger.view') },
    { key: 'verify', label: 'Data to verify', show: () => anyOf('inventory.view', 'ledger.view') },
    { key: 'custdocs', label: 'Customer documents', show: () => anyOf('buyer.kyc', 'accounts.view') || can('users.manage') },
    // the old lists, now all in Flats & buyers and the flat file; still open from old links
    { key: 'bookings', label: 'Bookings', show: () => false },
    { key: 'ledgers', label: 'Customer ledgers', sub: true, show: () => can('ledger.view') }, // opened from the Accounts tile
    { key: 'followups', label: 'Follow-ups', show: () => false },
    { group: 'Accounts' },
    { key: 'acctodo', label: 'Today', show: () => can('accounts.view') },
    { key: 'acc-today', label: 'Today', sub: true, show: () => hubOn('acc-today'), href: () => hubHref('acc-today') },
    { key: 'acc-refunds', label: 'Refunds & tenants', sub: true, show: () => hubOn('acc-refunds'), href: () => hubHref('acc-refunds') },
    { key: 'acc-books', label: 'Reports, checks & set-up', sub: true, show: () => hubOn('acc-books'), href: () => hubHref('acc-books') },
    { key: 'acc-bank', label: 'Bank', show: () => can('accounts.view'), href: () => '#/balances' },
    { key: 'acc-money', label: 'Receipts & payments', show: () => can('accounts.view'), href: () => '#/reg-receipts' },
    { key: 'accteam', label: 'Dream Chat', show: () => can('accounts.view') },
    { key: 'acc-tax', label: 'Tax & compliance', show: () => can('accounts.view'), href: () => '#/reg-tds' },
    { key: 'acc-sra', label: 'SRA tenants', show: () => can('accounts.view'), href: () => '#/reg-tenants' },
    { key: 'accdash', label: 'Accounts dashboard', show: () => can('accounts.view') },
    { key: 'intercompany', label: 'Inter-company transfers', show: () => can('accounts.view'), sub: true },
    // the pages inside those tiles (reached through the tabs at the top of each)
    { key: 'balances', label: 'Daily Bank Balance', show: () => can('accounts.view'), sub: true },
    { key: 'bankauto', label: 'Bank Auto Check', show: () => can('accounts.view'), sub: true },
    { key: 'reg-recon', label: 'Reconciling Items', show: () => anyOf('accounts.view', 'audit.tabs'), sub: true },
    { key: 'reg-receipts', label: 'Receipts (bank)', show: () => can('accounts.view'), sub: true },
    { key: 'reg-payments', label: 'Payments Out', show: () => can('accounts.view'), sub: true },
    { key: 'reg-journals', label: 'Journals (Tally)', show: () => can('accounts.view'), sub: true },
    // Debit / credit notes are kept in Bills & vendor ledger, under each vendor (Rafi Sir, 25 Dec 2026): no tab of their own
    { key: 'bills', label: 'Bills & vendor ledger', show: () => can('accounts.view'), sub: true },
    { key: 'reg-pdc', label: 'PDC', show: () => can('accounts.view'), sub: true },
    { key: 'reg-tds', label: 'TDS Tracker', show: () => can('accounts.view'), sub: true },
    { key: 'sdr', label: 'SDR challans', show: () => can('accounts.view'), sub: true },
    { key: 'reg-compliance', label: 'Compliance Calendar', show: () => can('accounts.view'), sub: true },
    { key: 'reg-tenants', label: 'SRA Tenants', show: () => can('accounts.view'), sub: true },
    { key: 'reg-rentLinks', label: 'Tenant Rent Links', show: () => can('accounts.view'), sub: true },
    { key: 'reg-cancellations', label: 'Cancelled flats & refunds', show: () => anyOf('accounts.view', 'audit.tabs') },
    { key: 'accledgers', label: 'Customer ledgers', show: () => can('accounts.view') && can('ledger.view'), href: () => '#/ledgers' },
    { key: 'cpacc', label: 'Channel partner ledger', show: () => can('accounts.view') && can('ledger.view'), href: () => '#/partners' },
    { key: 'cpportal', label: 'Partner portal: firms & merges', show: () => anyOf('accounts.manage', 'accounts.enter', 'tm.manage'), sub: true },
    { key: 'accreports', label: 'Reports & Tally', show: () => can('accounts.view') },
    { key: 'checks', label: 'Checks', show: () => anyOf('accounts.view', 'audit.tabs') },
    { key: 'queries', label: 'Open queries', show: () => anyOf('accounts.view', 'ledger.view') },
    { key: 'bookscrm', label: 'Tally vs CRM', show: () => anyOf('accounts.view', 'ledger.view') },
    { key: 'ca', label: 'CA / Tax', show: () => can('ca.view') },
    { key: 'accsetup', label: 'Banks, heads & import', show: () => can('accounts.manage') },
    { group: 'Site & purchase' },
    { key: 'site', label: 'Construction (Site Office)', show: () => sec('site'), href: () => '/site' },
    { key: 'purchase', label: 'Purchase', show: () => sec('purchase'), href: () => '/purchase' },
    { key: 'contracts', label: 'Contractor work orders & bills', show: () => sec('purchase') && !['site_head', 'site_engineer', 'site_team'].includes(me.role), href: () => '/contracts' },
    { key: 'boq', label: 'BOQs & project cost', show: () => sec('purchase') && !['site_head', 'site_engineer', 'site_team'].includes(me.role), href: () => '/boq' },
    { key: 'drawings', label: 'Drawings', show: () => sec('drawings'), href: () => '/drawings' },
    { key: 'hr', label: 'HR & Admin', show: () => sec('hr'), href: () => '/hr' },
    { group: 'Set-up' },
    { key: 'projects', label: 'Companies & projects', show: () => true },
    { key: 'plans', label: 'Payment plans', show: () => true },
    { key: 'import', label: 'Import from CRM sheet', show: () => can('users.manage') },
    { key: 'users', label: 'Logins', show: () => can('users.manage') },
    { key: 'audit', label: 'Audit log', show: () => can('audit.view') },
  ];
  // Rafi Sir, 2 Dec 2026 (ERP set-up for staff): the sales team (GRE / pre-sales, closing manager, sales head, sourcing)
  // does not see Sales & CRM, CRM tools, Data to verify, the CRM/Accounts Audit, Sales targets, Set-up or Site & purchase.
  // HR & Admin (their own details) stays. The server refuses the same pages (lib/roles.js salesDesk).
  const salesDesk = () => !!me && ['presales', 'sales', 'sourcing'].includes(me.role);
  {
    const HIDE_GROUPS = ['CRM', 'CRM tools', 'Accounts', 'Site & purchase', 'Set-up'], HIDE_KEYS = ['targets'], KEEP = ['hr', 'home', 'training'];
    let g = null;
    for (const p of PAGES) {
      if (p.group) { g = p.group; continue; }
      const show = p.show, grp = g;
      p.show = () => (salesDesk() && !KEEP.includes(p.key) && (HIDE_GROUPS.includes(grp) || HIDE_KEYS.includes(p.key)) ? false : show());
    }
  }
  const DETAIL = { pdrawings: 'pdrawings', slums: 'slums', pdocs: 'pdocs', land: 'land', approvals: 'approvals', opportunities: 'opportunities', feasibility: 'opportunities', report: 'reports', booking: 'flats', statement: 'flats', run: 'demands', pre: 'demands', bankauto: 'bankauto', project: 'home', team: 'team', accteam: 'accteam', cp: 'partners' };
  let projectList = null, proj = null;
  // projects with contractor's flats (Dream Aspire) get the Developer's / Contractor's bookings tiles; others stay as they were
  const ctrProject = (id = proj) => !!((projectList || []).find((p) => p.id === id)?.contractor_flats > 0);
  const accKey = (reg) => 'erp_acc_' + (bookOf() === 'signature' ? '' : bookOf() + '_') + reg; // filters remembered per project's books
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

  // Sidebar: one heading per department (CRM, Accounts, Set-up). Tapping a heading opens its pages and folds the others;
  // the department of the page in use is open.
  const groupOf = (key) => { let g = null; for (const p of PAGES) { if (p.group) g = p.group; else if (p.key === key) return g; } return null; };
  function navHtml(nav, cur) {
    const curG = groupOf(cur.key), want = store.get('erp_nav_open');
    const dg = { crm: 'CRM', accounts: 'Accounts', audit: 'Accounts', construction: 'CRM' }[location.hash.split('/')[3]];
    const open = dg || (cur.key === 'home' ? (want != null ? want : (can('accounts.enter') && !can('demand.raise') ? 'Accounts' : 'CRM')) : curG);
    let out = '', g = null;
    for (const p of nav) {
      if (p.group) { if (g) out += '</div>'; g = p.group; const on = g === open; out += `<button type="button" class="group-btn ${on ? 'open' : ''}" data-g="${esc(g)}" aria-expanded="${on}">${esc(g)}<span class="chev">${on ? '▾' : '▸'}</span></button><div class="grp" data-g="${esc(g)}" ${on ? '' : 'hidden'}>`; continue; }
      if (p.sub) continue;
      out += `<a href="${p.href ? p.href() : '#/' + p.key}" class="${p === cur || p.key === hubOf(cur.key) ? 'on' : ''}">${esc(p.label)}</a>`;
    }
    return out + (g ? '</div>' : '');
  }
  function wireNav() {
    document.querySelectorAll('.side .group-btn').forEach((b) => (b.onclick = () => {
      const opening = b.getAttribute('aria-expanded') !== 'true';
      document.querySelectorAll('.side .group-btn').forEach((x) => { const on = opening && x === b; x.classList.toggle('open', on); x.setAttribute('aria-expanded', on); x.querySelector('.chev').textContent = on ? '▾' : '▸'; });
      document.querySelectorAll('.side .grp').forEach((d) => (d.hidden = !(opening && d.dataset.g === b.dataset.g)));
      store.set('erp_nav_open', opening ? b.dataset.g : '');
    }));
  }

  // Short addresses to share with staff (erp…/crm, /finance …): opened once, then the page carries on as usual.
  const SHORT = { '/crm': '#/project/{p}/crm', '/finance': '#/project/{p}/accounts', '/audit': '#/project/{p}/audit', '/construction': '#/project/{p}/construction', '/training': '#/training', '/home': '#/home', '/management': '#/mgmt' };
  async function shell() {
    if (!projectList) projectList = (await api('/api/masters')).projects.filter((p) => p.active);
    const short = SHORT[location.pathname.replace(/\/$/, '')];
    if (short) { const sig = projectList.find((p) => p.code === 'SIGNATURE') || projectList[0] || { id: 1 }; history.replaceState(null, '', '/' + short.replace('{p}', sig.id)); }
    if (!proj || !projectList.some((p) => p.id === proj)) proj = +(store.get('erp_project') || 0) || null;
    if (!projectList.some((p) => p.id === proj)) proj = (projectList.find((p) => p.code === 'SIGNATURE') || projectList[0] || {}).id || null;
    const [page, arg] = location.hash.replace('#/', '').split('?')[0].split('/');
    const visible = PAGES.filter((p) => p.group || p.show());
    const nav = visible.filter((p, i) => !p.group || (visible[i + 1] && !visible[i + 1].group));
    const curKey = DETAIL[page] || page || 'home';
    const cur = PAGES.find((p) => p.key === curKey && p.show()) || PAGES[0];
    const initials = String(me.name || '?').split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
    app.innerHTML = `<header class="mbar no-print"><a class="mlogo" href="#/home" aria-label="Home">${wordmark}</a><a class="mhome" href="#/home"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>Home</a>
      <button type="button" class="mmenu" id="mMenu" aria-label="Menu" aria-expanded="false"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
      <a class="mdcomm" href="/chat" aria-label="DreamComm" title="DreamComm"><img src="/dreamcomm-192.png?v=1" alt="" width="28" height="28"><span class="chatn" id="dcommM" hidden></span></a>
      <button type="button" class="mav" id="mAv" aria-label="Your account">${esc(initials)}</button></header>
      <div class="macct no-print" id="mAcct" hidden><b>${esc(me.name)}</b><span class="small muted">${esc(me.roleLabel)}${projectList.length === 1 ? ' · ' + esc(projectList[0]?.name || '') : ''}</span>
        <button class="ghost" data-m="cpw">Change password</button><button class="ghost" data-m="out">Sign out</button></div>
      <div class="mback no-print" id="mBack" hidden></div>
      <div class="shell">
      <nav class="side no-print">
        <a class="logo" href="#/home">${wordmark}<div><b>ERP</b></div></a>
        ${navHtml(nav, cur)}
      </nav>
      <div class="main">
        <div class="top no-print"><div class="who">${projectList.length > 1 ? `<select id="proj" class="proj">${projectList.map((p) => `<option value="${p.id}" ${p.id === proj ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}${can('masters.edit') ? '<option value="new">+ Add a new project…</option>' : ''}</select>` : `<b>${esc(projectList[0]?.name || '')}</b>${can('masters.edit') ? ' <button type="button" class="ghost small" id="projAdd">+ Add a project</button>' : ''}`}${bookOf() === 'aspire' ? ' <span class="small muted" title="Accounts pages show Dream India Builders\' own books while Dream Aspire is chosen">Books: Dream India Builders</span>' : ''}</div>
          <div class="who"><span><b>${esc(me.name)}</b> · ${esc(me.roleLabel)}</span>
            <a class="btn small dcomm" href="/chat" target="dreamcomm" id="dcomm" title="DreamComm: the company chat">💬 DreamComm<span class="chatn" id="dcommN" hidden></span></a>
            ${installButton()}<button class="ghost small" id="cpw">Change password</button><button class="ghost small" id="out">Sign out</button></div></div>
        ${(() => {
          // Every page (except Home) shows where to go back to: the screen you came from, else the page's section; and Home.
          if (!page || page === 'home') return '';
          const prev = trail[trail.length - 1], pp = prev ? prev.replace('#/', '').split('?')[0].split('/') : null;
          let back = null;
          if (prev && pp[0] && pp[0] !== 'home' && prev !== location.hash) {
            const lab = pp[0] === 'project' ? ((DEPTS.find((x) => x.key === pp[2]) || {}).title || 'Back') : ((PAGES.find((x) => x.key === (DETAIL[pp[0]] || pp[0])) || {}).label || 'Back');
            back = [prev, pp[0] === 'report' ? 'Report' : pp[1] && pp[0] !== 'project' && DETAIL[pp[0]] ? lab + ' ' + decodeURIComponent(pp[1]) : lab];
          } else {
            const g = groupOf(DETAIL[page] && arg ? DETAIL[page] : cur.key), dest = { CRM: [`#/project/${proj}/crm`, 'Sales & CRM'], 'CRM tools': [`#/project/${proj}/crm`, 'Sales & CRM'], Accounts: [`#/project/${proj}/accounts`, 'Accounts'], 'Site & purchase': [`#/project/${proj}/construction`, 'Construction'], 'Set-up': ['#/home', 'Home'] }[g];
            if (dest && proj && page !== 'project' && dest[0] !== '#/home') back = dest;
          }
          return `<div class="crumb no-print">${back ? `<a href="${esc(back[0])}">← ${esc(back[1])}</a>` : ''}<a href="#/home">${back ? 'Home' : '← Home'}</a></div>`; })()}
        ${hubTabs(cur.key)}<div class="page" id="page"><p class="muted">Loading…</p></div>
      </div></div>`;
    wireNav();
    // phone: the menu slides in from the left, the account sheet drops from the initials
    { const side = $('.side'), back = $('#mBack'), acct = $('#mAcct');
      const close = () => { side.classList.remove('open'); acct.hidden = true; back.hidden = true; $('#mMenu').setAttribute('aria-expanded', 'false'); };
      $('#mMenu').onclick = () => { const on = !side.classList.contains('open'); close(); if (on) { side.classList.add('open'); back.hidden = false; $('#mMenu').setAttribute('aria-expanded', 'true'); } };
      $('#mAv').onclick = () => { const on = acct.hidden; close(); if (on) { acct.hidden = false; back.hidden = false; } };
      back.onclick = close;
      side.addEventListener('click', (e) => { if (e.target.closest('a[href]')) close(); });
      acct.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => { close(); const t = document.getElementById(b.dataset.m); if (t) t.click(); }));
      window.addEventListener('hashchange', close, { once: true }); }
    document.querySelectorAll('[data-hub]').forEach((b) => (b.onclick = () => go('#/' + b.dataset.hub)));
    chat.mount();
    dcommBadge();
    if (anyOf('accounts.enter', 'receipt.approve')) api('/api/receipts?todeposit=1').then((r) => { if (r.n && $('.top .who:last-child')) $('.top .who:last-child').insertAdjacentHTML('afterbegin', `<a class="mbadge dep" href="#/receipts?t=cheques" title="Cheques the CRM has entered that are not deposited yet">🏦 ${r.n} cheque${r.n === 1 ? '' : 's'} to deposit</a>`); }).catch(() => {});
    if (can('ledger.view')) mailWatch.paint();
    $('#out').onclick = signOut;
    wireInstall();
    $('#cpw').onclick = () => changePassword(false);
    if ($('#proj')) $('#proj').onchange = (e) => { if (e.target.value === 'new') { e.target.value = String(proj); newProject(); return; } proj = +e.target.value; store.set('erp_project', proj); shell(); };
    if ($('#projAdd')) $('#projAdd').onclick = newProject;
    if (page === 'reg-cancellations' && arg !== 'full' && anyOf('accounts.view', 'audit.tabs')) { try { await cancelledView(); } catch (e) { pageErr(e); } return; }
    if (page === 'reg-notes') { location.hash = '#/bills'; return; } // notes now live under each vendor in Bills & vendor ledger
    if (/^reg-/.test(page || '') && (can('accounts.view') || (can('audit.tabs') && ['reg-recon', 'reg-cancellations'].includes(page)))) { try { await accRegister(page.slice(4)); } catch (e) { pageErr(e); } return; }
    const fn = { mkthub, help: helpPage, waiting: waitingPage, pdrawings: (id) => projDrawings(+(id || proj)), slums: (id) => window.Slums.render({ api, dialog, toast, me }, +(id || proj), location.hash.split('?')[0].split('/')[3]), pdocs: (id) => projDocs(id || proj), land: (id) => window.Land.render({ api, dialog, toast, me }, id || proj, location.hash.split('?')[0].split('/')[3]), approvals: (id) => window.Approvals.render({ api, dialog, toast, me }, id || proj), targets, opportunities: (id) => (id ? window.Feasibility.render({ api, dialog, toast, me }, null, id) : window.Feasibility.sites({ api, dialog, toast, me })), feasibility: (id) => window.Feasibility.render({ api, dialog, toast, me }, id || proj), stages: () => demands(true), home, mgmt, marketing: () => window.Marketing.render({ api, dialog, toast, me }, (/^\d+$/.test(location.hash.split('/')[2] || '') ? location.hash.split('/')[2] : null) || store.get('erp_mkt_scope') || null), telemarketing: () => window.Telemarketing.render({ api, dialog, toast, me }), ca: caPage, accdash, intercompany: icPage, collections, flats, custdocs, comms, team: teamPage, accteam: teamPage, sdr: sdrPage, cp: cpPage, cpportal: cpPortalPage, project: projectHome, crmtodo: () => dailyTodo('crm'), acctodo: () => dailyTodo('accounts'), training, projects, plans, users, audit, units, bookings, demands, receipts, ledgers, letters, followups, verify, prices, partners, balances: accBalances, bankauto: bankAuto, bookscrm: booksCrm, bills: billsPage, accreports: accReports, checks: accChecks, queries: openQueries, dues: duesPage, notices: noticesPage, changes: changesPage, reports: reportsHub, report: () => reportView(location.hash.split('/')[2]), accsetup: accSetup, import: importPage, booking: bookingPage, statement: statementPage, run: runPage, pre: prePage, parking: parkingPage };
    const key = DETAIL[page] && arg ? page : cur.key;
    try { await fn[key](arg ? +arg : undefined); } catch (e) { pageErr(e); }
  }
  // DreamComm, the company chat: the button shows how many messages are not read yet (checked every minute)
  let dcommT = null;
  function dcommBadge() {
    clearTimeout(dcommT);
    const paint = (n) => ['#dcommN', '#dcommM'].forEach((s) => { const el = $(s); if (el) { el.hidden = !n; el.textContent = n > 99 ? '99+' : n; } });
    api('/api/chat?poll=1').then((r) => paint(r.unread || 0)).catch(() => {});
    dcommT = setTimeout(dcommBadge, document.hidden ? 300000 : 60000);
  }
  const trail = (() => { try { const t = JSON.parse(sessionStorage.getItem('erp_trail') || '[]'); return Array.isArray(t) ? t.slice(-40) : []; } catch { return []; } })();
  const saveTrail = () => { try { sessionStorage.setItem('erp_trail', JSON.stringify(trail)); } catch {} };
  const go = (h) => { if (location.hash === h) shell(); else location.hash = h; };
  // Where the user came from, so "←" goes back to that screen (the tab they were working in), not to the department.
  window.addEventListener('hashchange', (e) => {
    const from = '#' + (String(e.oldURL || '').split('#')[1] || '/home'), to = location.hash || '#/home';
    if (trail.length && trail[trail.length - 1] === to) trail.pop();
    else if (from !== to) { trail.push(from); if (trail.length > 40) trail.shift(); }
    saveTrail();
    if (me) shell();
  });

  // ---------- pages ----------
  const HP = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  const HICON = {
    tower: `<svg ${HP}><path d="M4 21h16M6 21V5l6-3v19M12 21V8l6 3v10"/></svg>`,
    building: `<svg ${HP}><rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1M10 21v-3h4v3"/></svg>`,
    chart: `<svg ${HP}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>`,
    grid: `<svg ${HP}><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>`,
    rupee: `<svg ${HP}><path d="M6 4h12M6 9h12M14 20 7 13h2a4 4 0 0 0 0-9"/></svg>`,
    mail: `<svg ${HP}><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>`,
    phone: `<svg ${HP}><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>`,
    check: `<svg ${HP}><path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/></svg>`,
    book: `<svg ${HP}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5V21h16"/></svg>`,
    hammer: `<svg ${HP}><path d="M15 12 6 21l-3-3 9-9M14 4l6 6-3 3-6-6z"/></svg>`,
    cart: `<svg ${HP}><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.4 12.2a1.5 1.5 0 0 0 1.5 1.2h9.2a1.5 1.5 0 0 0 1.5-1.2L21 7H6"/></svg>`,
    megaphone: `<svg ${HP}><path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1Z"/><path d="M15 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12"/></svg>`,
    handshake: `<svg ${HP}><path d="m11 17 2 2a1 1 0 1 0 3-3"/><path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.9-3.9a2 2 0 0 0-2.8 0l-.9.9a1 1 0 1 1-3-3l2.8-2.8a3 3 0 0 1 3.7-.4l.5.3a2 2 0 0 0 1.4.3L21 4M3 4l1.6.3a2 2 0 0 1 1.4.9L9 9"/><path d="M3 4v8l6 6a1 1 0 1 0 3-3"/><path d="M21 4v8l-1.5 1.5"/></svg>`,
    users: `<svg ${HP}><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18.5 20a6.5 6.5 0 0 0-2.5-5"/></svg>`,
  };
  const TONES = ['#140C59', '#0E8C9B', '#2B5C8A', '#7A5C99', '#117A65', '#B7791F'];
  const tile = (t) => {
    const inner = `<span class="ic">${HICON[t.icon] || HICON.building}</span><span><h3>${esc(t.title)}</h3><p>${esc(t.sub || '')}</p></span>
      ${t.soon ? '<span class="status">Coming soon</span>' : `<span class="open">${t.ext ? 'Open ↗' : 'Open →'}</span>`}`;
    return t.soon ? `<div class="tile soon" style="--tone:${t.tone}">${inner}</div>`
      : `<a class="tile" style="--tone:${t.tone}" href="${esc(t.href)}" ${t.ext ? 'target="_blank" rel="noopener"' : ''}>${inner}</a>`;
  };
  // Home → a project → its departments (Sales & CRM, Accounts, …) → the working pages of that department.
  const SUB = {
    dashboard: 'Daily collections, dues, tower status, channel partners', collections: 'Today’s and this month’s collections, what is due and coming in, wing by wing', units: 'Every unit, floor by floor, both wings side by side',
    bookings: 'Bookings, applicants, cancellations and transfers', demands: 'Construction stages and the demands raised on them', stages: 'Record each construction stage as it is completed, with who certified it',
    receipts: 'Enter receipts; the bank statement approves them', ledgers: 'Each buyer’s statement of demands and payments', accledgers: 'Each buyer’s demands, payments, TDS and balance, with overdue and advance',
    letters: 'Stage demands and reminders, by email or courier', followups: 'Calls, WhatsApps and promises to pay',
    parking: 'Total, allotted and free parking spaces', comms: 'Buyers\' email replies and WhatsApps, and messages to link to a flat', team: 'Dream Chat: CRM and Accounts, about a flat or a cheque', accteam: 'Dream Chat: CRM and Accounts, about a flat or a cheque', custdocs: 'Signed and scanned papers for every flat and SRA tenant, kept in Google Drive', verify: 'Items from the import still to check and close', prices: 'Rates, floor rise and the cost sheet', partners: 'Each partner firm: brokerage, bills, pass back, payments and balance',
    site: 'Slab cycle, daily progress reports, hindrances, materials and floor-wise works', purchase: 'Purchase requests from request to payment', drawings: 'The drawing register from Google Drive', hr: 'Staff records, leave, letters and HR policies',
    crmtodo: 'Today’s calls, approvals, letters and what the 9 am check found', flats: 'Every flat and buyer. Open one to see payments, calls, messages and documents in one place',
    'sc-calls': 'Who to call today, broken promises to pay, and buyers never called', 'sc-dues': 'Every buyer with an overdue amount; open one for the full ledger and statement',
    'sc-appr': 'New bookings, cancellations and transfers waiting for approval',
    'sc-dev': 'Flats we sold: buyers, agreement value, collections and dues', 'sc-con': 'Flats given to the contractor against construction bills: rate, value, adjusted and who holds each flat',
    cpacc: 'Each partner firm: brokerage, bills, pass back, payments and balance',
    'sc-today': 'Today’s calls, approvals and letters, the inbox, changes waiting for approval and Dream Chat',
    'sc-flats': 'Every flat and buyer. Open one for payments, calls, letters, documents and messages',
    'sc-inv': 'Book a flat floor by floor, the price list and cost sheet, parking and sales targets',
    'sc-coll': 'What came in and what is due, receipts, stages and demands, and demand letters',
    'acc-today': 'What the 9 am Accounts audit found, your tasks, the Accounts dashboard and Dream Chat',
    'acc-refunds': 'Cancelled flats and refunds, SRA tenants and their rent links',
    'acc-books': 'Reports and Tally, checks, open queries, Tally vs CRM, and banks, heads and imports',
    'acc-bank': 'Daily bank balance, the 2 pm and 7 pm statement checks and reconciling items', 'acc-money': 'Receipts into the bank, payments out and post-dated cheques',
    'acc-tax': 'TDS challans, SDR challans and the compliance calendar', 'acc-sra': 'SRA tenants, their rent and the rent payment links', acctodo: 'What the 9 am Accounts audit found, plus your own tasks',
    training: 'Short videos on how to use each part of the ERP',
    accdash: 'Bank balances, collections, refunds, TDS, PDC, SRA tenants and reconciliation',
    intercompany: 'Money between Prime, Dream India Builders, Apex and the group companies: sent, returned and balance',
    balances: 'Closing balance of every bank account, day by day', bankauto: 'The 2 pm and 7 pm check of bank statements against the books',
    'reg-receipts': 'Every receipt as it came into the bank', 'reg-payments': 'Every payment out, by head', 'reg-pdc': 'Post-dated cheques and their reminders', 'reg-journals': 'Tally journal vouchers, line by line', 'reg-notes': 'Debit notes and credit notes from Tally', bills: 'Every vendor bill with its payments, notes and what is outstanding',
    'reg-tds': 'TDS deducted and challans paid', sdr: 'Stamp duty and registration challans, one per flat (a second one is blocked)', 'reg-recon': 'Items the bank and the books do not yet agree on', 'reg-compliance': 'GST, TDS and RERA due dates',
    'reg-tenants': 'SRA tenants and their rent', 'reg-rentLinks': 'Rent payment links for each tenant', 'reg-cancellations': 'Cancelled flats and refunds still to pay',
    accreports: 'Reports and the Tally import', checks: 'Daily checks on the registers', dues: 'Balance due by follow-up status, flat by flat, with search and Excel', queries: 'Every correction still to make in the CRM and Accounts, with who fixes it', bookscrm: 'Tally receipts flat by flat against the CRM',
    ca: 'GST, TDS payable, RERA quarterly and cash flow, for the CA', accsetup: 'Bank accounts, heads, statement folders and imports', audit: 'Who changed what, and when',
  };
  const PICON = { 'sc-today': 'check', 'sc-flats': 'users', 'sc-inv': 'grid', 'sc-coll': 'rupee', 'acc-today': 'check', 'acc-refunds': 'users', 'acc-books': 'chart', 'sc-dev': 'users', 'sc-con': 'tower', parking: 'grid', 'acc-bank': 'rupee', 'acc-money': 'book', 'acc-tax': 'check', 'acc-sra': 'users', collections: 'chart', flats: 'users', 'sc-calls': 'phone', 'sc-dues': 'book', 'sc-appr': 'check', comms: 'mail', team: 'users', accteam: 'users', sdr: 'rupee', custdocs: 'book', site: 'tower', crmtodo: 'check', acctodo: 'check', training: 'book', dashboard: 'chart', units: 'grid', bookings: 'book', demands: 'tower', receipts: 'rupee', ledgers: 'book', accledgers: 'book', letters: 'mail', followups: 'phone', verify: 'check', prices: 'rupee', partners: 'users',
    accdash: 'chart', intercompany: 'rupee', balances: 'rupee', bankauto: 'check', 'reg-cancellations': 'users', bookscrm: 'check', checks: 'check', queries: 'check', dues: 'rupee', audit: 'book', ca: 'chart', accsetup: 'grid' };
  const DEPTS = [
    { key: 'crm', title: 'Sales & CRM', sub: 'Today’s work, every flat and buyer in one place, receipts, collections and the inbox', icon: 'chart', tone: '#2B5C8A', group: 'CRM', more: 'CRM tools',
      sections: [['Every day', ['sc-today', 'sc-flats', 'sc-appr']], ['Sell and collect', ['sc-inv', 'sc-coll', 'partners']]] },
    { key: 'accounts', title: 'Accounts', sub: 'Bank, receipts, payments, PDC, TDS, SRA rent, GST, SDR and Tally', icon: 'book', tone: '#117A65', group: 'Accounts', skip: ['ca', 'bookscrm', 'checks'],
      sections: [['Every day', ['acc-today', 'acc-bank', 'acc-money', 'intercompany']], ['Tax, refunds and the books', ['acc-tax', 'acc-refunds', 'acc-books', 'accledgers', 'cpacc']]] },
    { key: 'audit', title: 'CRM/Accounts Audit', sub: 'Tally against the CRM, checks, reconciling items and cancelled flats', icon: 'check', tone: '#0E8C9B', pages: ['queries', 'bookscrm', 'checks', 'reg-recon', 'reg-cancellations', 'verify', 'audit'] },
    { key: 'landd', title: 'Land & title', sub: 'Each land parcel: the deal, cost, payments to the owners and the title papers', icon: 'grid', tone: '#8A5F14', direct: 'land' },
    { key: 'approvalsd', title: 'Approvals', sraTitle: 'SRA approvals', sub: 'Every permission the project needs (IOD, CC, RERA, OC, NOCs) with its status, dates and letters', sraSub: 'Annexure II, LOI, IOA, CC, RERA and the NOCs: status, dates, numbers and the letters', icon: 'check', tone: '#8A5F14', direct: 'approvals' },
    { key: 'slumsd', title: 'Slum register', sub: 'Every Annexure II tenement: holder, papers, agreement, rent and the rehab unit allotted', icon: 'users', tone: '#8A5F14', direct: 'slums', kinds: ['sra'] },
    { key: 'pdocsd', title: 'Project documents', sub: 'Title, LOI, approvals, NOCs, plans and agreements, from the project\'s Drive folder', icon: 'book', tone: '#8A5F14', direct: 'pdocs' },
    { key: 'feasd', title: 'Feasibility', sub: 'FSI, TDR, costs, margin and the go / no-go call for this project', icon: 'chart', tone: '#8A5F14', direct: 'feasibility' },
    { key: 'reportsd', title: 'Reports', sub: 'Every report from the CRM and Accounts in one place, with search and Excel', icon: 'chart', tone: '#2B5C8A', direct: 'reports' },
    { key: 'cpdept', title: 'Channel Partners', sub: 'Every partner firm: brokerage earned, bills, pass back, payments and what is still owed', icon: 'users', tone: '#0E8C9B', direct: 'partners' },
    { key: 'ca', title: 'CA / Tax', sub: 'GST, TDS payable, RERA filings (Forms 1, 2, 3 and 5), cash flow and compliance', icon: 'chart', tone: '#7A5C99', direct: 'ca' },
    { key: 'construction', title: 'Construction', sub: 'Site Office: slab cycle, daily progress reports, hindrances, materials and stages', icon: 'hammer', tone: '#B7791F', pages: ['site', 'stages'], later: ['Contractor billing'] },
    { key: 'purchase', title: 'Purchase', sub: 'Requests, approvals, orders, receipts at site and payment for RMC, steel, cement and more', icon: 'cart', tone: '#117A65', direct: 'purchase' },
    { key: 'drawings', title: 'Drawings', sub: 'Architect, structural and MEP drawings from the Site Plans folder', icon: 'grid', tone: '#2B5C8A', direct: 'drawings' },
    { key: 'training', title: 'Training videos', sub: 'Short videos on how to use each part of the ERP', icon: 'book', tone: '#B7791F', direct: 'training' },
  ];
  // One tile per job, its pages as tabs on top. Every old address (#/receipts, #/dues, #/custdocs …) still opens its page,
  // now with its tabs.
  const HUBS = {
    'sc-today': ['Today', [['crmtodo', 'Today'], ['comms', 'Inbox'], ['changes', 'Change approvals'], ['team', 'Dream Chat']]],
    'sc-flats': ['Flats & buyers', [['flats', 'Flats & buyers'], ['custdocs', 'Customer documents'], ['verify', 'Data to verify']]],
    'sc-inv': ['Inventory & pricing', [['units', 'Book a flat'], ['prices', 'Price list & cost sheet'], ['parking', 'Parking'], ['targets', 'Sales targets']]],
    'sc-coll': ['Collections', [['collections', 'Collections'], ['dues', 'Dues & actions'], ['receipts', 'Receipts'], ['demands', 'Stages & demands'], ['letters', 'Demand letters']]],
    'acc-today': ['Today', [['acctodo', 'Today'], ['accdash', 'Dashboard'], ['intercompany', 'Inter-company'], ['accteam', 'Dream Chat']]],
    'acc-refunds': ['Refunds & tenants', [['reg-cancellations', 'Cancelled flats & refunds'], ['reg-tenants', 'SRA tenants'], ['reg-rentLinks', 'Rent links']]],
    'acc-books': ['Reports, checks & set-up', [['accreports', 'Reports & Tally'], ['checks', 'Checks'], ['queries', 'Open queries'], ['bookscrm', 'Tally vs CRM'], ['accsetup', 'Banks, heads & import']]],
    'acc-bank': ['Bank', [['balances', 'Daily Bank Balance'], ['bankauto', 'Bank Auto Check'], ['reg-recon', 'Reconciling Items']]],
    'acc-money': ['Receipts & payments', [['reg-receipts', 'Receipts (bank)'], ['reg-payments', 'Payments Out'], ['reg-journals', 'Journals (Tally)'], ['bills', 'Bills & vendor ledger (with debit / credit notes)'], ['reg-pdc', 'PDC']]],
    'acc-tax': ['Tax & compliance', [['reg-tds', 'TDS Tracker'], ['sdr', 'SDR challans'], ['reg-compliance', 'Compliance Calendar']]],
  };
  // a tab the login may open; a tile shows when any of its tabs does, and opens the first of them
  const tabOk = (k) => { const p = PAGES.find((x) => x.key === k && !x.group && !HUBS[x.key]); return !!(p && p.show()); };
  const hubOn = (h) => HUBS[h][1].some(([k]) => tabOk(k));
  const hubHref = (h) => { const t = HUBS[h][1].find(([k]) => tabOk(k)); const p = t && PAGES.find((x) => x.key === t[0] && !x.group); return p ? hrefOf(p) : '#/home'; };
  const hubOf = (key) => Object.keys(HUBS).find((h) => HUBS[h][1].some(([k]) => k === key));
  const hubTabs = (key) => { const h = hubOf(key); if (!h) return '';
    return `<nav class="ff-tabs hubtabs no-print" role="tablist" aria-label="${esc(HUBS[h][0])}">${HUBS[h][1].filter(([k]) => k === key || tabOk(k)).map(([k, l]) => `<button type="button" role="tab" aria-selected="${k === key}" data-hub="${k}">${esc(l)}</button>`).join('')}</nav>`; };
  const pagesOf = (d) => {
    let keys = d.pages;
    if (d.group) { keys = []; let g = null; for (const p of PAGES) { if (p.group) g = p.group; else if (g === d.group && !p.sub && !(d.skip || []).includes(p.key)) keys.push(p.key); } }
    return (keys || []).map((k) => PAGES.find((p) => p.key === k)).filter((p) => p && p.show());
  };
  const hrefOf = (p) => (p.href ? p.href() : '#/' + p.key);
  const heroHtml = (eyebrow, title, sub, back) => `<div class="hero"><div class="hero-in">${back ? `<a class="back" href="${esc(back[0])}">← ${esc(back[1])}</a>` : ''}<span class="eyebrow">${esc(eyebrow)}</span>
      <h1>${esc(title)}</h1><p>${esc(sub)}</p></div></div>`;
  const projSub = (p) => {
    const total = (u) => Object.values(u || {}).reduce((a, b) => a + b, 0);
    const floors = Math.max(0, ...p.buildings.map((b) => +b.floors || +b.top_floor || 0));
    const u = p.units || {}, n = total(u) - (u.refuge || 0) - (u.society || 0) - (u.rehab || 0), sold = (u.booked || 0) + (u.registered || 0);
    return [p.location, p.buildings.length ? `${p.buildings.length} tower${p.buildings.length > 1 ? 's' : ''}${floors ? ' of ' + floors + ' floors' : ''}` : '', n ? `${sold} of ${n} saleable flats sold` : 'no units yet'].filter(Boolean).join(' · ');
  };

  // Home → Marketing: the three marketing desks together (Rafi Sir, 27 Nov 2026)
  const marketingTiles = () => [
    can('marketing.view') && { title: 'Campaigns & leads', sub: 'Plan and budget, ads, portals, content calendar, social posts, website and leads to bookings', icon: 'megaphone', tone: '#C2185B', href: '#/marketing' },
    anyOf('tm.view', 'tm.manage', 'tm.entry', 'tm.sheets', 'tm.callers') && { title: 'Telemarketing', sub: 'Partner sign-ups and their client lists, telecallers, call sheets and results, costs', icon: 'handshake', tone: '#0E8C9B', href: '#/telemarketing' },
    can('marketing.view') && { title: 'AI Agent Team', sub: 'Signals, orchestrator, eight departments, post approvals and comment-to-DM leads', icon: 'megaphone', tone: '#D97706', href: '/agents' },
  ].filter(Boolean);
  async function mkthub() {
    const t = marketingTiles();
    $('#page').innerHTML = heroHtml('Department', 'Marketing', 'Everything that brings in leads, project by project. Leads then go to Pre-sales & Sales.') +
      `<div class="hm"><section class="hgroup"><h2>Pages</h2><div class="tiles five">${t.map(tile).join('') || '<p class="muted">Your login has no marketing pages.</p>'}</div></section></div>`;
  }
  // Sameer (the approver) sees, on opening the ERP, everything waiting for his approval, and approves it right here
  // (Rafi Sir, 11 Dec 2026): material requests from the site, and bills with the date to pay them on
  // On Home only a one-line strip with the count; the list itself is on its own page, Waiting for approval (#/waiting)
  // (Rafi Sir, 17 Dec 2026: "move all these to a tab waiting for approval, they all show on my home page")
  // Help (19 Dec 2026): ask how to do something, answered from the ERP's rules; report a real problem with a screenshot.
  // Nothing here goes to Rafi Sir: the morning check works through the open reports.
  const shrink = (file) => new Promise((ok, no) => {
    if (!file) return ok(null);
    // read as a data: address (the page's security rules allow data: pictures, not blob: ones; 20 Dec 2026)
    const fr = new FileReader();
    fr.onerror = () => no(new Error('That file could not be read.'));
    fr.onload = () => {
      const img = new Image();
      img.onload = () => { const k = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', 0.85)); };
      img.onerror = () => no(new Error('That file is not a picture (use a PNG or JPG screenshot).'));
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
  async function helpPage() {
    $('#page').innerHTML = heroHtml('Help', 'Ask, or report a problem', 'Ask how to do something in the ERP and get the answer straight away. If something is broken, report it here with a screenshot: it is looked at every morning.', ['#/home', 'Home']) +
      `<div class="hm"><section class="panel"><h2>Ask a question</h2>
        <textarea id="hq" rows="3" placeholder="For example: a new vendor sent an invoice. Do I create an expense ledger in Tally?"></textarea>
        <label class="small muted">Screenshot (optional)</label><input type="file" id="hqi" accept="image/*">
        <div class="actions"><button id="hqGo">Ask</button></div><div id="hqA"></div></section>
      <section class="panel"><h2>Report a problem</h2><p class="small muted">An error that blocks your work, a wrong number, or an entry that did not reach Tally. Do not fix it in Tally and do not message Rafi Sir: report it here.</p>
        <textarea id="hr" rows="3" placeholder="What happened, and the entry number or flat"></textarea>
        <label class="small muted">Screenshot</label><input type="file" id="hri" accept="image/*">
        <div class="actions"><button id="hrGo">Send</button></div></section>
      <section class="panel"><h2>My reports</h2><div id="hMine"><p class="muted">Loading…</p></div></section><div id="hAll"></div></div>`;
    $('#hqGo').onclick = async () => {
      const q = $('#hq').value.trim(); if (!q) return;
      $('#hqGo').disabled = true; $('#hqA').innerHTML = '<p class="muted">Thinking…</p>';
      try { const r = await api('/api/help', { action: 'ask', question: q, image: await shrink($('#hqi').files[0]) });
        $('#hqA').innerHTML = `<div class="note" style="white-space:pre-wrap;margin-top:10px">${esc(r.answer)}</div><p class="small muted">Still stuck? Report it below.</p>`; }
      catch (e) { $('#hqA').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
      $('#hqGo').disabled = false;
    };
    $('#hrGo').onclick = async () => {
      const t = $('#hr').value.trim(); if (!t) return;
      $('#hrGo').disabled = true;
      try { await api('/api/help', { action: 'report', text: t, page: location.hash, image: await shrink($('#hri').files[0]) }); $('#hr').value = ''; $('#hri').value = ''; toast('Sent. It is looked at every morning.'); listHelp(); }
      catch (e) { alert(e.message); }
      $('#hrGo').disabled = false;
    };
    listHelp();
  }
  async function listHelp() {
    const row = (r, close) => `<tr><td>${fmtD(r.created_at)}</td>${close ? `<td>${esc(r.by_name || r.username || '')}</td>` : ''}<td style="white-space:pre-wrap">${esc(r.text)}${r.has_image ? ` <a href="#" data-himg="${r.id}">screenshot</a>` : ''}</td>
      <td>${r.status === 'open' ? 'open' : 'closed'}${r.note ? `<br><span class="small muted">${esc(r.note)}</span>` : ''}</td>${close ? `<td><button class="ghost small" data-hclose="${r.id}">Close…</button></td>` : ''}</tr>`;
    const m = await api('/api/help');
    $('#hMine').innerHTML = m.rows.length ? `<div class="table-wrap"><table class="tbl small"><tr><th>Date</th><th>Problem</th><th>Status</th></tr>${m.rows.map((r) => row(r)).join('')}</table></div>` : '<p class="muted">None.</p>';
    if (m.canAll) {
      const a = await api('/api/help?all=1');
      const [q, c] = await Promise.all([api('/api/help?asks=1').catch(() => ({ rows: [] })), api('/api/help?closed=1').catch(() => ({ rows: [] }))]);
      const when = (d) => { const t = new Date(d); return `${fmtD(d)} ${t.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`; };
      $('#hAll').innerHTML = `<section class="panel"><h2>Open reports from everyone (${a.rows.length})</h2>${a.rows.length ? `<div class="table-wrap"><table class="tbl small"><tr><th>Date</th><th>By</th><th>Problem</th><th>Status</th><th></th></tr>${a.rows.map((r) => row(r, true)).join('')}</table></div>` : '<p class="muted">None.</p>'}</section>
        <section class="panel"><h2>Questions asked (${q.rows.length})</h2><p class="small muted">Every question the staff asked here, newest first, with the answer they were given. Click a question to see the answer.</p>
          ${q.rows.length ? q.rows.map((x) => `<details style="border-top:1px solid #eee;padding:6px 0"><summary><span class="small muted">${esc(when(x.created_at))} · ${esc(x.by_name || x.username || '')}</span><br>${esc(x.question)}</summary><div class="small" style="white-space:pre-wrap;margin:6px 0 0 12px">${esc(x.answer || '')}</div></details>`).join('') : '<p class="muted">None yet.</p>'}</section>
        <section class="panel"><h2>Closed reports (${c.rows.length})</h2>${c.rows.length ? `<div class="table-wrap"><table class="tbl small"><tr><th>Date</th><th>By</th><th>Problem</th><th>Status</th></tr>${c.rows.map((r) => row(r, true).replace(/<td><button class="ghost small" data-hclose[^]*?<\/td>/, '')).join('')}</table></div>` : '<p class="muted">None.</p>'}</section>`;
    }
    document.querySelectorAll('[data-himg]').forEach((x) => (x.onclick = async (e) => { e.preventDefault(); const r = await api('/api/help?image=' + x.dataset.himg); const w = window.open(); if (w) w.document.write(`<img src="${r.image}" style="max-width:100%">`); }));
    document.querySelectorAll('[data-hclose]').forEach((x) => (x.onclick = () => dialog('<h2>Close this report</h2><label>What was done (the person sees this)</label><textarea name="note" rows="3"></textarea>',
      async (y) => { await api('/api/help', { action: 'close', id: +x.dataset.hclose, note: y.note }); toast('Closed.'); listHelp(); })));
  }
  async function waitingList() {
    const P = await fetch('/api/me?purchase=1', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!P || !P.can || !P.can.approve || !(P.can.isApprover || me.role === 'admin')) return null;
    const all = Object.values(P.orders || {});
    return { P, reqs: all.filter((o) => o.status === 'pending_approval'), bills: all.filter((o) => o.status === 'bill_approval' && o.bill) };
  }
  // Help on Home for the Admin: open reports and the day's questions (23 Dec 2026)
  async function helpStrip() {
    const box = $('#helpStrip'); if (!box) return;
    const c = await api('/api/help?count=1').catch(() => null);
    if (!c || !(c.open + c.asksToday)) { box.innerHTML = ''; return; }
    box.innerHTML = `<a class="panel" href="#/help" style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin:0 0 16px;padding:14px 16px;text-decoration:none;color:inherit">
      <span><b>Help: ${c.open} open report${c.open === 1 ? '' : 's'}</b><br><span class="small muted">${c.asksToday} question${c.asksToday === 1 ? '' : 's'} asked in the last 24 hours</span></span><span class="btn">Open</span></a>`;
  }
  async function waitingStrip() {
    const box = $('#waitAppr'); if (!box) return;
    const W = await waitingList(); if (!W || !(W.reqs.length + W.bills.length)) { box.innerHTML = ''; return; }
    const parts = [W.reqs.length && `${W.reqs.length} material request${W.reqs.length > 1 ? 's' : ''}`, W.bills.length && `${W.bills.length} bill${W.bills.length > 1 ? 's' : ''} for payment`].filter(Boolean);
    box.innerHTML = `<a class="panel" href="#/waiting" style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin:0 0 16px;padding:14px 16px;text-decoration:none;color:inherit">
      <span><b>Waiting for your approval (${W.reqs.length + W.bills.length})</b><br><span class="small muted">${parts.join(' · ')}</span></span><span class="btn">Open</span></a>`;
  }
  async function waitingPage() {
    $('#page').innerHTML = heroHtml('Approvals', 'Waiting for your approval', 'Material requests from the site, and bills with the date to pay them on.', ['#/home', 'Home']) + '<div class="hm"><div id="waitAppr"><p class="muted">Loading…</p></div></div>';
    return waitingApprovals();
  }
  async function waitingApprovals() {
    const box = $('#waitAppr'); if (!box) return;
    const W = await waitingList();
    if (!W) { box.innerHTML = '<p class="muted">Approvals are for the approvers.</p>'; return; }
    const { P, reqs, bills } = W;
    if (!reqs.length && !bills.length) { box.innerHTML = '<p class="muted">Nothing is waiting for your approval.</p>'; return; }
    const its = (o) => (o.items && o.items.length ? o.items.map((i) => `${i.spec} ${i.qty}`).join(', ') : `${o.spec || ''} ${o.qty || ''}`) + ' ' + (o.unit || '');
    const row = (o, bill) => `<div class="panel" style="margin:0 0 8px;padding:12px 14px" data-wa="${esc(o.id)}">
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:flex-start">
        <div><b>${esc(o.no)}</b> · ${esc(o.material || '')} ${esc(its(o))}${bill ? `<div><b>${inr(o.bill.amount)}</b> · ${esc(o.bill.vendor || '')}, bill ${esc(o.bill.billNo || '')}${o.bill.over ? ' <span class="pill bad">above the order rate</span>' : ''}${o.bill.scan ? ` · <a href="/api/me?purchase=1&photo=${encodeURIComponent(o.id + 'bill')}" target="_blank" rel="noopener"><b>See the bill</b></a>` : ' <span class="small muted">(no photo of the bill)</span>'}</div>` : `<div class="small muted">${esc(o.building || '')} · ${esc(o.floor || '')}${o.element ? ' · ' + esc(o.element) : ''}${o.neededBy ? ' · needed by ' + fmtD(o.neededBy) : ''}${o.budgetAtRequest && o.budgetAtRequest.over ? ' · <span class="bad-t">over budget</span>' : ''}</div>`}</div>
        <div class="actions" style="margin:0;align-items:center">${bill ? `<label class="small" style="margin:0">Pay on <input type="date" data-pay style="width:auto"></label>` : ''}
          <button data-ok>${bill ? 'Approve for payment' : 'Approve'}</button><button class="ghost" data-no>${bill ? 'Send back' : 'Reject'}</button><a class="btn ghost" href="/purchase">Open</a></div></div>
      <p class="small" data-msg style="margin:6px 0 0"></p></div>`;
    box.innerHTML = `<section class="hgroup"><h2>${reqs.length + bills.length} waiting</h2>
      ${reqs.length ? `<p class="small muted" style="margin:0 0 6px">Material requests from the site</p>${reqs.map((o) => row(o, false)).join('')}` : ''}
      ${bills.length ? `<p class="small muted" style="margin:8px 0 6px">Bills to approve for payment</p>${bills.map((o) => row(o, true)).join('')}` : ''}</section>`;
    box.onclick = async (e) => {
      const b = e.target.closest('[data-ok],[data-no]'); if (!b) return;
      const card = b.closest('[data-wa]'), id = card.dataset.wa, o = P.orders[id], bill = o.status === 'bill_approval', ok = b.hasAttribute('data-ok');
      let note = '';
      if (!ok) { note = prompt(bill ? 'Why does the bill go back?' : 'Why is it rejected?') || ''; if (!note.trim()) return; }
      card.querySelectorAll('button').forEach((x) => (x.disabled = true));
      const data = { note }; const pay = card.querySelector('[data-pay]'); if (pay && pay.value) data.payOn = pay.value;
      try {
        const r = await fetch('/api/me?purchase=1', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: bill ? (ok ? 'bill_ok' : 'bill_back') : (ok ? 'approve' : 'reject'), id, data }) });
        const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Could not save.');
        card.querySelector('[data-msg]').innerHTML = `<span class="${ok ? 'good-t' : 'bad-t'}">${ok ? '✓ ' + (bill ? 'Approved for payment' + (data.payOn ? ', pay on ' + fmtD(data.payOn) : '') : 'Approved') : '✕ ' + (bill ? 'Sent back' : 'Rejected')}</span>`;
        card.querySelector('.actions').remove();
      } catch (x) { card.querySelector('[data-msg]').textContent = x.message; card.querySelectorAll('button').forEach((y) => (y.disabled = false)); }
    };
  }
  async function home() {
    const d = await api('/api/masters');
    const total = (u) => Object.values(u || {}).reduce((a, b) => a + b, 0);
    const now = new Date(), h = +now.toLocaleString('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' });
    const first = (me.name || '').split(' ')[0];
    const cur = d.projects.find((p) => p.id === proj);
    const act = d.projects.filter((p) => p.active);
    const projTiles = act.map((p, i) => ({ title: p.name, sub: projSub(p), icon: i % 2 ? 'building' : 'tower', tone: TONES[i % TONES.length], proj: p.id, href: `#/project/${p.id}` }));
    if (!act.some((p) => /aspire/i.test(p.name))) projTiles.push({ title: 'Dream Aspire', sub: 'Lokhandwala, Andheri West · commercial · not in the ERP yet', icon: 'building', tone: '#0E8C9B', soon: true });
    const mk = marketingTiles();
    const mgmtTiles = [
      can('mgmt.view') && { title: 'Management', sub: 'Cash, collections, dues, site, purchase, approvals, compliance and taxes on one screen', icon: 'chart', tone: '#140C59', href: '#/mgmt' },
      anyOf('masters.edit', 'mgmt.view') && { title: 'New opportunities', sub: 'Feasibility of a new site before taking it on: FSI, TDR, costs, margin and the go / no-go call', icon: 'chart', tone: '#8A5F1A', href: '#/opportunities' },
      mk.length && { title: 'Marketing', sub: 'Campaigns, ads, social posts and website leads, Telemarketing and the AI Agent Team, project by project', icon: 'megaphone', tone: '#C2185B', href: mk.length === 1 ? mk[0].href : '#/mkthub' },
      anyOf('leads.work', 'leads.all', 'sourcing.work', 'sourcing.all') && { title: 'Pre-sales & Sales', sub: 'Pre-sales: call and qualify every lead. Sales: walk-ins, cost sheets, site visits and booking. Sourcing: channel partner visits', icon: 'phone', tone: '#0E7C66', href: '/leads' },
      sec('hr') ? { title: 'HR & Admin', sub: 'Staff records, leave, letters and HR policies', icon: 'users', tone: '#7A5C99', href: '/hr' } : { title: 'HR & Admin', sub: 'Staff records, leave, letters and HR policies', icon: 'users', tone: '#7A5C99', soon: true },
    ].filter(Boolean);
    // the sample-data loader was for the first tests; now that the projects are live it shows only to take old sample data out
    const sample = can('users.manage') && cur && cur.sample && total(cur.units) ? `<div class="panel"><h2>Sample data for testing</h2>
      <p class="muted">Loads Dream Signature A and B Wing (floors 10 to 45, 8 units a floor) with made-up "Sample Buyer" bookings, demands up to the stages the real project has reached, and receipts. It never touches real data and can be removed in one click.</p>
      <div class="actions">${total(cur.units) ? '<button class="danger" id="clearSample">Remove sample data</button>' : '<button id="loadSample">Load sample data</button>'}</div></div>` : '';
    $('#page').innerHTML = heroHtml(now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }),
        `${h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}${first ? ', ' + first : ''}`, 'Your projects and tools in one place. Tap a tile to open it.') + `
      <div class="hm">
        <div id="waitAppr"></div><div id="helpStrip"></div>
        <section class="hgroup"><h2>Departments</h2><div class="tiles five">${mgmtTiles.map(tile).join('')}</div></section>
        <section class="hgroup"><h2>Projects</h2><div class="tiles five">${projTiles.map(tile).join('') || '<p class="muted">No projects yet.</p>'}</div></section>
        ${sample}
      </div>`;
    waitingStrip().catch(() => null); if (me.role === 'admin') helpStrip().catch(() => null);
    if ($('#loadSample')) $('#loadSample').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Loading… (about 20 seconds)'; try { const r = await api('/api/sample', { action: 'load', projectId: proj }); toast(`Loaded ${r.units} units, ${r.bookings} bookings, ${r.demands} demands and ${r.receipts} receipts.`); home(); } catch (x) { e.target.disabled = false; e.target.textContent = 'Load sample data'; alert(x.message); } };
    if ($('#clearSample')) $('#clearSample').onclick = async (e) => { if (!confirm('Remove all sample units, bookings, demands and receipts for this project?')) return; e.target.disabled = true; try { await api('/api/sample', { action: 'clear', projectId: proj }); home(); } catch (x) { e.target.disabled = false; alert(x.message); } };
  }

  // #/project/<id> shows the departments; #/project/<id>/<dept> shows that department's pages.
  // ---------- a project before its launch (stage 'pre'): land, registration, feasibility, approvals and its papers ----------
  async function preProject(p) {
    const safe = (u) => api(u).catch(() => null);
    const [F, A, L, D, P] = await Promise.all([safe(`/api/feasibility?project=${p.id}`), safe(`/api/approvals?project=${p.id}`), safe(`/api/land?project=${p.id}`), safe(`/api/custdocs?projdocs=${p.id}`),
      can('accounts.view') ? safe('/api/accounts?reg=payments&limit=5') : null]);
    const lsum = L && L.summary, asum = A && A.summary;
    const registered = lsum && lsum.parcels && lsum.registered === lsum.parcels;
    const got = (k) => A && A.list.some((x) => x.key === k && x.status === 'received');
    const steps = [['Land bought', true], ['Registration', registered], ['Approvals (IOD, CC)', got('iod') && (got('cc_plinth') || got('cc_full'))], ['RERA and launch', got('rera')], ['Sales', false]];
    const now = steps.findIndex(([, done]) => !done);
    const pend = A ? A.list.filter((x) => !['received', 'not_needed'].includes(x.status)) : [];
    const sec = D ? D.sections.filter((k) => D.counts[k]).map((k) => `${esc(k)} ${D.counts[k]}`).join(' · ') : '';
    const card = (title, body, href, link) => `<div class="panel" style="margin:0"><h2 style="margin-top:0">${title}</h2>${body}${href ? `<p style="margin:10px 0 0"><a href="${href}">${link} →</a></p>` : ''}</div>`;
    $('#page').innerHTML = heroHtml('Project · before the launch', p.name, [p.location, p.company].filter(Boolean).join(' · '), ['#/home', 'Home']) + `<div class="hm">
      <section class="hgroup"><h2>Where the project stands</h2><div class="panel" style="margin:0"><div style="display:flex;flex-wrap:wrap;gap:8px">${steps.map(([l, done], i) => `<span class="pill ${done ? 'good' : i === now ? 'warn' : ''}" style="padding:8px 12px">${done ? '✓ ' : i === now ? 'Next: ' : ''}${esc(l)}</span>`).join('<span class="muted" style="align-self:center">→</span>')}</div>
        <p class="small muted" style="margin:10px 0 0">No sales or CRM until the launch. When the project is ready to sell, the Admin turns on sales for it in Companies & projects.</p></div></section>
      <section class="hgroup"><h2>At a glance</h2><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px">
        ${card('Land and registration', lsum ? `<p style="margin:0"><b>${esc(String(lsum.sqm.toLocaleString('en-IN')))} sq m</b> (${lsum.acres} acres) · land cost <b>${cr(lsum.cost)}</b></p>
          <p class="small" style="margin:6px 0 0">${registered ? '<span class="good-t">Deed registered</span>' : '<span class="bad-t">Registration still to be done</span>'} · paid to owners ${cr(lsum.paid)}${lsum.balance ? ` · <span class="bad-t">${cr(lsum.balance)} still to record</span>` : ''}</p>
          ${L.parcels && L.parcels[0] && L.parcels[0].title_note ? `<p class="small muted" style="margin:6px 0 0">${esc(L.parcels[0].title_note)}</p>` : ''}` : '<p class="muted">Not entered yet.</p>', `#/land/${p.id}`, 'Land & title')}
        ${!F ? '' : card('Feasibility', F && F.list.length ? F.list.map((o) => `<p style="margin:0 0 8px"><b>${esc(o.name)}</b><br><span class="small"><span class="${o.status === 'GO' ? 'good-t' : o.status === 'NO-GO' ? 'bad-t' : ''}">${esc(o.verdict || o.status)}</span> · revenue ${cr(o.revenue)} · cost ${cr(o.total)} · profit <b>${cr(o.profit)}</b> · margin ${o.margin == null ? '—' : (o.margin * 100).toFixed(1) + '%'}</span></p>`).join('') : '<p class="muted">No options yet.</p>', `#/feasibility/${p.id}`, 'Feasibility')}
        ${card('Approval process', asum ? `<p style="margin:0"><b>${asum.received} of ${asum.total}</b> received${asum.applied ? ` · ${asum.applied} applied` : ''}${asum.query ? ` · <span class="bad-t">${asum.query} with a query</span>` : ''}</p>
          ${pend.length ? `<p class="small" style="margin:6px 0 0">Next: ${pend.slice(0, 4).map((x) => esc(x.title)).join(' · ')}${pend.length > 4 ? ' …' : ''}</p>` : ''}` : '<p class="muted">Not set up yet.</p>', `#/approvals/${p.id}`, 'Approvals')}
        ${P ? card('Accounts', `<p style="margin:0"><b>${P.total}</b> payment${P.total === 1 ? '' : 's'} recorded · <b>${cr(P.amount || 0)}</b> paid out</p>
          ${P.rows.length ? `<p class="small muted" style="margin:6px 0 0">Latest: ${P.rows.slice(0, 3).map((r) => `${esc(fmtD(r.txn_date))} ${esc(r.payee || r.head || '')} ${cr(r.amount)}`).join(' · ')}</p>` : '<p class="small muted" style="margin:6px 0 0">The project\u2019s own books: every payment (land, stamp duty, legal, approvals, consultants) goes in Payments Out.</p>'}`, '#/reg-payments', 'Payments Out') : ''}
        ${card('Documents', D ? `<p style="margin:0"><b>${D.rows.length}</b> document${D.rows.length === 1 ? '' : 's'}</p>${sec ? `<p class="small muted" style="margin:6px 0 0">${sec}</p>` : ''}` : '<p class="muted">—</p>', `#/pdocs/${p.id}`, 'Documents')}
      </div></section>
      <section class="hgroup"><h2>Pages</h2><div class="tiles five">${[
        ...(anyOf('masters.edit', 'mgmt.view') ? [{ title: 'Feasibility', sub: 'The consultant’s and our own options: FSI, costs, margin and the go / no-go call', icon: 'chart', href: `#/feasibility/${p.id}` }] : []),
        { title: 'Documents', sub: 'Every paper of the project, by section: land, DP remarks, feasibility, approvals, legal, drawings', icon: 'book', href: `#/pdocs/${p.id}` },
        { title: 'Approval process', sub: 'Step by step from land and title to OC: approvals, documents to give, owners and dates', icon: 'check', href: `#/approvals/${p.id}` },
        { title: 'Drawings', sub: 'The architect\u2019s and consultants\u2019 drawings, every version (V1, V2 ... final) from their Drive folder', icon: 'grid', href: `#/pdrawings/${p.id}` },
        { title: 'Land & title', sub: 'The parcel, the deal, payments to the owners and the title papers', icon: 'grid', href: `#/land/${p.id}` },
        ...(can('accounts.view') ? [{ title: 'Accounts', sub: 'This project\u2019s own books: payments out, receipts, bank, TDS and GST', icon: 'book', href: `#/project/${p.id}/accounts` }] : []),
      ].map((t) => tile({ ...t, tone: '#8A5F14' })).join('')}</div></section></div>`;
  }
  // ---------- a project's own papers (lib/project-docs.js) ----------
  async function projDocs(pid) {
    const [m, d, pl] = await Promise.all([docsMeta(), api(`/api/custdocs?projdocs=${pid}`), api('/api/masters')]);
    const p = pl.projects.find((x) => x.id === pid) || { name: 'Project' };
    const again = () => projDocs(pid);
    $('#page').innerHTML = `<div class="page-head"><div><a class="muted small" href="#/project/${pid}">← ${esc(p.name)}</a><h1>Documents</h1>
      <p class="muted">Every paper of the project, kept in Google Drive and listed here by section. ${d.canAdd ? 'Add a document, or put files in the project’s shared Drive folder and bring them in.' : ''}</p></div>
      ${d.canAdd ? '<div class="actions" style="margin:0"><button id="pdUp">Add a document</button></div>' : ''}</div>
      ${m.connected ? '' : '<p class="small bad-t">Google Drive is not connected yet, so documents cannot be added.</p>'}
      <div class="panel" id="pdFolder" style="margin:0 0 14px"></div>
      ${d.sections.map((k) => { const rows = d.rows.filter((r) => r.kind === k); return `<div class="panel" style="margin:0 0 12px"><h2 style="margin-top:0">${esc(k)} <span class="muted small" style="font-weight:400">${rows.length || ''}</span></h2>
        ${rows.length ? `<div class="table-wrap"><table><tr><th>File</th><th>Note</th><th>Added</th><th></th></tr>${rows.map((r) => `<tr><td><b>${esc(r.file_name)}</b><br><span class="small muted">${esc(m.types[r.mime] || '')} · ${kb(+r.size)}</span></td><td class="small">${/^From the project folder/.test(r.title || '') ? '<span class="muted">From the Drive folder</span>' : esc(r.title || '')}</td>
          <td class="small">${fmtDate(r.ready_at || r.created_at)}<br><span class="muted">${esc(r.by_name || '')}</span></td>
          <td style="white-space:nowrap"><button class="ghost small" data-open="${r.id}" data-n="${esc(r.file_name)}">Open</button>${d.canRemove ? ` <button class="link small" data-rm="${r.id}">Remove</button>` : ''}</td></tr>`).join('')}</table></div>` : '<p class="small muted" style="margin:0">Nothing yet.</p>'}</div>`; }).join('')}`;
    document.querySelectorAll('[data-open]').forEach((x) => (x.onclick = () => openDoc(+x.dataset.open, x.dataset.n)));
    document.querySelectorAll('[data-rm]').forEach((x) => (x.onclick = () => dialog('<h2>Remove this document?</h2><p class="muted small">It is hidden from the list but stays in Google Drive, and the audit log keeps who removed it and why.</p><label>Why?</label><input name="reason" required maxlength="300">',
      async (v) => { await api('/api/custdocs', { action: 'remove', docId: +x.dataset.rm, reason: v.reason }); toast('Removed.'); again(); })));
    if ($('#pdUp')) $('#pdUp').onclick = () => uploadDoc('project', pid, p.name, again);
    // the shared Drive folder: what is new, and bring it in
    const box = $('#pdFolder');
    const paint = async () => {
      if (!d.folder) { box.innerHTML = `<h2 style="margin-top:0">Shared Drive folder</h2><p class="small muted">${d.canLink ? 'Link a Google Drive folder (shared with the ERP as Viewer) and its files can be brought in by section.' : 'No folder linked.'}</p>${d.canLink ? '<div class="row"><div><input id="pdF" placeholder="Drive folder link"></div><div><button class="ghost" id="pdL">Link the folder</button></div></div>' : ''}`;
        if ($('#pdL')) $('#pdL').onclick = async () => { try { await api('/api/custdocs', { action: 'projfolder.link', projectId: pid, folder: $('#pdF').value }); toast('Folder linked.'); again(); } catch (e) { alert(e.message); } };
        return; }
      box.innerHTML = '<p class="small muted">Checking the shared Drive folder…</p>';
      let c; try { c = await api(`/api/custdocs?projfolder=${pid}`); } catch (e) { box.innerHTML = `<h2 style="margin-top:0">Shared Drive folder</h2><p class="small bad-t">${esc(e.message)}</p>`; return; }
      box.innerHTML = `<h2 style="margin-top:0">Shared Drive folder</h2><p class="small">${c.total} file${c.total === 1 ? '' : 's'} in <a href="${esc(c.folder)}" target="_blank" rel="noopener">the folder</a> · ${c.already} already here${c.ready ? ` · <b>${c.ready} new</b> (${Object.entries(c.sections).map(([k, n]) => `${esc(k)} ${n}`).join(', ')})` : ''}${c.skipped.length ? ` · ${c.skipped.length} skipped` : ''}</p>
        ${c.ready && d.canAdd ? '<button id="pdGo">Bring in the new files</button>' : ''}`;
      if ($('#pdGo')) $('#pdGo').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Bringing them in…';
        try { let r; do { r = await api('/api/custdocs', { action: 'projfolder', projectId: pid }); } while (r.left > 0 && r.imported.length); toast(`${r.already} file${r.already === 1 ? '' : 's'} in the documents.${r.failed.length ? ` ${r.failed.length} could not be copied.` : ''}`); again(); }
        catch (x) { alert(x.message); e.target.disabled = false; } };
    };
    paint();
  }
  // A project's drawings, every version (Rafi Sir, 28 Nov 2026: the architect uploads V1, V2 ... and the final into his
  // folder under "06 Drawings & consultants" in the project's Drive folder; the ERP copies each file in once, so every
  // version stays even if a file is later replaced or deleted in Drive)
  async function projDrawings(pid) {
    const [d, pl] = await Promise.all([api(`/api/custdocs?projdocs=${pid}`), api('/api/masters')]);
    const p = pl.projects.find((x) => x.id === pid) || { name: 'Project' };
    const rows = d.rows.filter((r) => r.kind === 'Drawings & consultants');
    // "From the project folder: 06 Drawings & consultants / Architect – Abuzar Plasterwala (drawings) / V1 / plan.pdf"
    const parts = (r) => { const t = String(r.title || '').replace(/^From the (project|Drive) folder:\s*/i, '').split(' / ').map((x) => x.trim()); if (/^06\b/.test(t[0] || '')) t.shift(); t.pop(); return t; };
    const groups = new Map();
    for (const r of rows) { const t = parts(r), who = t.length > 1 ? t[0] : t[0] && !/^(v\d+|final|draft|rev)/i.test(t[0]) ? t[0] : 'Drawings', ver = t.length > 1 ? t.slice(1).join(' / ') : t[0] && /^(v\d+|final|draft|rev)/i.test(t[0]) ? t[0] : 'Loose files';
      if (!groups.has(who)) groups.set(who, new Map()); const g = groups.get(who); if (!g.has(ver)) g.set(ver, []); g.get(ver).push(r); }
    const order = (a) => (/final/i.test(a) ? 999 : (+(/(\d+)/.exec(a) || [])[1] || 0));
    $('#page').innerHTML = `<div class="page-head"><div><a class="muted small" href="#/project/${pid}">← ${esc(p.name)}</a><h1>Drawings</h1>
      <p class="muted">Every version the architect and the consultants upload to their folders under “06 Drawings &amp; consultants” in the project’s Drive folder. The ERP keeps a copy of each file, so V1, V2 and the final all stay here.</p></div>
      <div class="actions" style="margin:0">${d.canAdd ? '<button id="drGo">Check for new drawings</button>' : ''}</div></div>
      ${[...groups.entries()].map(([who, vers]) => `<div class="panel" style="margin:0 0 12px"><h2 style="margin-top:0">${esc(who)}</h2>${[...vers.entries()].sort((a, b) => order(b[0]) - order(a[0])).map(([ver, list]) => `
        <h3 style="margin:12px 0 6px">${esc(ver)} <span class="muted small" style="font-weight:400">${list.length} file${list.length === 1 ? '' : 's'} · latest ${fmtDate(list.map((r) => r.ready_at || r.created_at).sort().pop())}</span></h3>
        <div class="table-wrap"><table><tr><th>File</th><th>Added</th><th></th></tr>${list.map((r) => `<tr><td><b>${esc(r.file_name)}</b></td><td class="small">${fmtDate(r.ready_at || r.created_at)}</td><td><button class="ghost small" data-open="${r.id}" data-n="${esc(r.file_name)}">Open</button></td></tr>`).join('')}</table></div>`).join('')}</div>`).join('')
      || '<div class="panel"><p class="muted" style="margin:0">No drawings yet. When the architect uploads into his folder (V1, V2, Final), they come in here the next morning, or straight away with Check for new drawings.</p></div>'}`;
    document.querySelectorAll('[data-open]').forEach((x) => (x.onclick = () => openDoc(+x.dataset.open, x.dataset.n)));
    if ($('#drGo')) $('#drGo').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Checking…';
      try { let r; do { r = await api('/api/custdocs', { action: 'projfolder', projectId: pid }); } while (r.left > 0 && r.imported.length); toast(r.imported && r.imported.length ? 'New drawings brought in.' : 'Nothing new.'); projDrawings(pid); }
      catch (x) { alert(x.message); e.target.disabled = false; e.target.textContent = 'Check for new drawings'; } };
  }
  async function projectHome(id) {
    const d = await api('/api/masters');
    const p = d.projects.find((x) => x.id === id && x.active);
    if (!p) { $('#page').innerHTML = '<div class="err">This project is not in the ERP.</div>'; return; }
    if (proj !== p.id) { proj = p.id; store.set('erp_project', proj); return shell(); } // the menu is redrawn for this project
    const dept = DEPTS.find((x) => x.key === location.hash.split('/')[3]);
    // before the launch (land, feasibility, approvals): its own dashboard, no sales or CRM yet
    if (p.stage === 'pre' && !dept) return preProject(p);
    if (dept && !dept.soon && !dept.direct) {
      const tiles = pagesOf(dept).map((pg) => ({ title: pg.label, sub: SUB[pg.key] || '', icon: PICON[pg.key] || dept.icon, tone: dept.tone, href: hrefOf(pg) }))
        .concat((dept.later || []).map((t) => ({ title: t, sub: '', icon: dept.icon, tone: dept.tone, soon: true })));
      if (dept.sections) {
        const pg = (k) => PAGES.find((x) => x.key === k && !x.group && x.show());
        // a project with contractor's flats (Dream Aspire): Developer's and Contractor's bookings in the top row instead of Flats & buyers and Dream Chat
        const sections = dept.key === 'crm' && p.contractor_flats > 0 ? dept.sections.map(([h, keys]) => [h, h === 'Every day' ? ['sc-today', 'sc-dev', 'sc-con', 'sc-appr'] : keys]) : dept.sections;
        const secs = sections.map(([h, keys]) => [h, keys.map(pg).filter(Boolean).map((x) => ({ title: x.label, sub: SUB[x.key] || '', icon: PICON[x.key] || dept.icon, tone: dept.tone, href: hrefOf(x) }))]).filter(([, t]) => t.length);
        $('#page').innerHTML = heroHtml(p.name, dept.title, dept.sub, [`#/project/${p.id}`, p.name]) + `<div class="hm">${secs.map(([h, t]) => `<section class="hgroup"><h2>${esc(h)}</h2><div class="tiles five">${t.map(tile).join('')}</div></section>`).join('') || '<p class="muted">Your login has no pages in this section.</p>'}</div>`;
        return;
      }
      const extra = dept.more ? pagesOf({ group: dept.more }).map((pg) => ({ title: pg.label, sub: SUB[pg.key] || '', icon: PICON[pg.key] || dept.icon, tone: '#6B7280', href: hrefOf(pg) })) : [];
      $('#page').innerHTML = heroHtml(p.name, dept.title, dept.sub, [`#/project/${p.id}`, p.name]) + `<div class="hm"><section class="hgroup"><h2>${dept.more ? 'Daily work' : 'Pages'}</h2><div class="tiles five">${tiles.map(tile).join('') || '<p class="muted">Your login has no pages in this section.</p>'}</div></section>
        ${extra.length ? `<section class="hgroup more"><h2>${esc(dept.more)} <span class="muted small" style="font-weight:400">· set-up and work on many flats at once</span></h2><div class="tiles small">${extra.map(tile).join('')}</div></section>` : ''}</div>`;
      return;
    }
    const tiles = DEPTS.map((x) => {
      if (x.soon) return { ...x };
      if (x.kinds && !x.kinds.includes(p.kind)) return null;
      const sra = p.kind === 'sra' && x.sraTitle ? { title: x.sraTitle, sub: x.sraSub || x.sub } : {};
      if (x.direct) { const pg = PAGES.find((q) => q.key === x.direct); return pg && pg.show() ? { ...x, ...sra, href: x.direct === 'marketing' || ['land', 'approvals', 'feasibility', 'slums', 'pdocs'].includes(x.direct) ? `#/${x.direct}/${p.id}` : hrefOf(pg) } : null; }
      const pgs = pagesOf(x).concat(x.more ? pagesOf({ group: x.more }) : []);
      if (!pgs.length) return x.later ? { ...x, soon: true } : null;
      return { ...x, href: `#/project/${p.id}/${x.key}` };
    }).filter(Boolean);
    $('#page').innerHTML = heroHtml('Project', p.name, projSub(p), ['#/home', 'Home']) + `<div class="hm"><section class="hgroup"><h2>Departments</h2><div class="tiles five">${tiles.map(tile).join('')}</div></section></div>`;
  }

  async function projects(data) {
    const d = data || await api('/api/masters');
    const edit = can('masters.edit');
    $('#page').innerHTML = `<div class="page-head"><div><h1>Companies & projects</h1><p class="muted">Every record in the ERP belongs to a company and a project.</p></div>
      ${edit ? '<div class="actions" style="margin:0"><button class="ghost" id="addCo">Add company</button><button id="addPr">Add project</button></div>' : ''}</div>
      <div class="panel"><h2>Companies</h2><div class="table-wrap"><table><tr><th>Code</th><th>Name</th><th>PAN</th><th>GSTIN</th><th></th></tr>
        ${d.companies.map((c) => `<tr><td>${esc(c.code)}</td><td>${esc(c.name)} ${c.active ? '' : '<span class="pill grey">inactive</span>'}</td><td>${esc(c.pan || '—')}</td><td>${esc(c.gstin || '—')}</td>
          <td class="num">${edit ? `<button class="ghost small" data-co="${c.id}">Edit</button>` : ''}</td></tr>`).join('')}</table></div></div>
      ${d.projects.map((p) => `<div class="panel"><div class="page-head" style="margin-bottom:10px"><div><h2 style="margin:0">${esc(p.name)} <span class="pill grey">${esc(p.code)}</span></h2>
        <p class="muted" style="margin:4px 0 0">${esc(p.company)} · ${esc(p.location || 'location not set')} · RERA ${esc(p.rera_no || 'not set')}</p></div>
        ${edit ? `<div class="actions" style="margin:0"><button class="ghost small" data-pr="${p.id}">Edit project</button><button class="ghost small" data-addb="${p.id}">Add building</button></div>` : ''}</div>
        <div class="table-wrap"><table><tr><th>Code</th><th>Building / wing</th><th>Type</th><th class="num">Floors</th><th></th></tr>
        ${p.buildings.map((b) => `<tr><td>${esc(b.code)}</td><td>${esc(b.name)}</td><td>${esc(b.kind)}</td><td class="num">${b.floors ?? '—'}</td>
          <td class="num">${edit ? `<button class="ghost small" data-b="${b.id}" data-bp="${p.id}">Edit</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No buildings yet.</td></tr>'}</table></div></div>`).join('')}`;
    if (!edit) return;
    const after = (r) => projects(r);
    $('#addCo').onclick = () => companyForm(null, after);
    $('#addPr').onclick = () => projectForm(null, d, after);
    document.querySelectorAll('[data-co]').forEach((b) => (b.onclick = () => companyForm(d.companies.find((c) => c.id === +b.dataset.co), after)));
    document.querySelectorAll('[data-pr]').forEach((b) => (b.onclick = () => projectForm(d.projects.find((p) => p.id === +b.dataset.pr), d, after)));
    document.querySelectorAll('[data-addb]').forEach((b) => (b.onclick = () => buildingForm(null, +b.dataset.addb, after)));
    document.querySelectorAll('[data-b]').forEach((b) => (b.onclick = () => buildingForm(d.projects.find((p) => p.id === +b.dataset.bp).buildings.find((x) => x.id === +b.dataset.b), +b.dataset.bp, after)));
  }

  function dialog(inner, onSubmit) {
    const dl = document.createElement('dialog');
    dl.innerHTML = `<form method="dialog">${inner}<div class="actions"><button value="save">Save</button><button type="button" class="ghost" value="cancel">Cancel</button></div></form>`;
    document.body.appendChild(dl);
    const f = $('form', dl);
    $('[value=cancel]', dl).onclick = () => { dl.close(); dl.remove(); };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      try { await onSubmit(Object.fromEntries(new FormData(f)), f); dl.close(); dl.remove(); } catch (e) { showErr(f, e); }
    };
    dl.showModal();
    return dl;
  }
  function companyForm(c, after) {
    dialog(`<h2>${c ? 'Edit company' : 'Add company'}</h2>
      <div class="row"><div><label>Code</label><input name="code" value="${esc(c?.code)}" required placeholder="PRIME"></div><div><label>Name</label><input name="name" value="${esc(c?.name)}" required></div></div>
      <div class="row"><div><label>PAN</label><input name="pan" value="${esc(c?.pan)}"></div><div><label>GSTIN</label><input name="gstin" value="${esc(c?.gstin)}"></div></div>
      <label class="check"><input type="checkbox" name="active" ${!c || c.active ? 'checked' : ''}> Active</label>`,
    async (d) => after(await api('/api/masters', { action: 'company.save', id: c?.id, ...d, active: d.active === 'on' })));
  }
  // a new project from the project picker (Rafi Sir, 1 Dec 2026): first what kind it is, then its name and company.
  // Dream India Realty does SRA, society redevelopment and new buildings on open land; no plotted development.
  async function newProject() {
    const d = await api('/api/masters');
    const KINDS_ = [['sra', 'SRA (slum rehabilitation)', 'Slum dwellers rehoused on site; sale building from the free-sale FSI'],
      ['redevelopment', 'Society redevelopment', 'An existing society or building (33(7)(B), 33(9)…); members rehoused, the rest for sale'],
      ['new', 'New development on open land', 'Land bought or in joint venture; the whole building for sale']];
    const auto = (n) => String(n || '').toUpperCase().replace(/^DREAM\s+/, '').replace(/[^A-Z0-9]+/g, '').slice(0, 12);
    const dl = dialog(`<h2>Add a new project</h2>
      <p class="muted">Which kind of project is it?</p>
      <div class="kindpick">${KINDS_.map(([k, t, sub], i) => `<label class="kcard"><input type="radio" name="kind" value="${k}" ${i ? '' : 'checked'} required><b>${t}</b><span class="small muted">${sub}</span></label>`).join('')}</div>
      <div class="row"><div><label>Project name</label><input name="name" required placeholder="Dream One"></div><div><label>Short code</label><input name="code" required placeholder="DREAMONE" maxlength="20"></div></div>
      <label>Company that owns it</label><select name="companyId" required>${d.companies.filter((c) => c.active).map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
      <label>Location</label><input name="location" placeholder="Area, city">
      <p class="small muted">It starts as a project before launch: land, feasibility, approvals and its papers. Sales and accounts open when you launch it.</p>`,
    async (v) => {
      const r = await api('/api/masters', { action: 'project.save', ...v, code: v.code || auto(v.name), stage: 'pre', active: true });
      toast(`${v.name} added`);
      if (r.id) { proj = r.id; store.set('erp_project', proj); }
      setTimeout(() => location.reload(), 300);
    });
    const nm = $('[name=name]', dl), cd = $('[name=code]', dl); let touched = false;
    cd.oninput = () => { touched = true; cd.value = cd.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''); };
    nm.oninput = () => { if (!touched) cd.value = auto(nm.value); };
  }
  function projectForm(p, d, after) {
    dialog(`<h2>${p ? 'Edit project' : 'Add project'}</h2>
      <div class="row"><div><label>Code</label><input name="code" value="${esc(p?.code)}" required placeholder="SIGNATURE"></div><div><label>Name</label><input name="name" value="${esc(p?.name)}" required></div></div>
      <label>Company</label><select name="companyId" required>${d.companies.filter((c) => c.active).map((c) => `<option value="${c.id}" ${p?.company_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <div class="row"><div><label>Location</label><input name="location" value="${esc(p?.location)}"></div><div><label>MahaRERA number</label><input name="reraNo" value="${esc(p?.rera_no)}"></div></div>
      <label class="check"><input type="checkbox" name="active" ${!p || p.active ? 'checked' : ''}> Active</label>`,
    async (x) => after(await api('/api/masters', { action: 'project.save', id: p?.id, ...x, active: x.active === 'on' })));
  }
  function buildingForm(b, projectId, after) {
    const kinds = { sale: 'Sale', rehab: 'Rehab', commercial: 'Commercial', other: 'Other' };
    dialog(`<h2>${b ? 'Edit building' : 'Add building'}</h2>
      <div class="row"><div><label>Code</label><input name="code" value="${esc(b?.code)}" required placeholder="A"></div><div><label>Name</label><input name="name" value="${esc(b?.name)}" required placeholder="A Wing"></div></div>
      <div class="row"><div><label>Type</label><select name="kind">${Object.entries(kinds).map(([k, v]) => `<option value="${k}" ${b?.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div><label>Floors</label><input name="floors" type="number" min="0" max="150" value="${esc(b?.floors)}"></div></div>`,
    async (x) => after(await api('/api/masters', { action: 'building.save', id: b?.id, projectId, ...x })));
  }

  async function plans() {
    const d = await api('/api/masters');
    $('#page').innerHTML = `<div class="page-head"><div><h1>Payment plans</h1><p class="muted">The stages each buyer pays against. Demands are raised stage by stage from these.</p></div></div>
      ${d.projects.flatMap((p) => p.plans.map((pl) => {
        const sum = pl.stages.reduce((a, s) => a + Number(s.pct), 0);
        return `<div class="panel"><h2>${esc(p.name)} · ${esc(pl.name)} <span class="pill ${Math.abs(sum - 100) < 0.001 ? 'good' : 'bad'}">${sum}% total</span></h2>
          <div class="table-wrap"><table><tr><th class="num">#</th><th>Stage</th><th class="num">% of agreement value</th><th>Linked to construction</th></tr>
          ${pl.stages.map((s) => `<tr><td class="num">${s.seq}</td><td>${esc(s.name)}</td><td class="num">${Number(s.pct)}%</td><td>${s.construction_linked ? 'Yes' : 'No'}</td></tr>`).join('')}</table></div></div>`;
      })).join('') || '<p class="muted">No payment plans yet.</p>'}`;
  }

  // Backups: every night to the owner's Google Drive (7 daily, 5 weekly, 12 monthly); the last ones, and "Back up now"
  async function backupPanel(box) {
    if (!box) return;
    let S; try { S = await api('/api/backup'); } catch (e) { box.innerHTML = `<h2>Backups</h2><p class="bad-t small">${esc(e.message)}</p>`; return; }
    const mb = (n) => (n / 1048576).toFixed(n < 1048576 ? 2 : 1) + ' MB';
    box.innerHTML = `<h2>Backups</h2><p class="small muted" style="margin:0 0 8px">Every night at about 2 am the whole ERP database is saved to your Google Drive${S.folder ? ` (<a href="${esc(S.folder)}" target="_blank" rel="noopener">${esc(S.folderName)}</a>)` : ` (the folder “${esc(S.folderName)}” is made on the first backup)`}. Kept: the last ${S.keep.daily} daily, ${S.keep.weekly} weekly (Sundays) and ${S.keep.monthly} monthly (the 1st). Older ones go to the Drive bin.</p>
      ${S.error ? `<p class="bad-t small"><b>The last backup failed</b> (${esc(S.error.day || '')}): ${esc(S.error.error)}</p>` : ''}
      ${S.last.length ? `<div class="table-wrap"><table><tr><th>Day</th><th>File</th><th class="num">Size</th><th class="num">Rows</th><th>Taken</th></tr>${S.last.map((b) => `<tr><td>${fmtD(b.day)}</td><td class="small">${esc(b.file)}</td><td class="num">${mb(b.bytes || 0)}</td><td class="num">${(b.rows || 0).toLocaleString('en-IN')}</td><td class="small">${esc(b.trigger === 'manual' ? 'by hand' : 'nightly')}</td></tr>`).join('')}</table></div>` : '<p class="muted small">No backup yet.</p>'}
      <div class="actions"><button id="bkNow">Back up now</button></div>`;
    $('#bkNow').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Backing up…';
      try { const r = await api('/api/backup', { action: 'run' }); toast(`Saved ${r.file} (${mb(r.bytes)}).`); } catch (x) { toast(x.message, 8000); } backupPanel(box); };
  }

  // The 8 pm day reports: see today's so far (the same email the head gets at 8 pm)
  async function dayReport(which) {
    const r = await api('/api/tasks?report=' + encodeURIComponent(which || 'x'));
    const NAMES = { management: 'Management', crm: 'CRM', accounts: 'Accounts' };
    const dl = document.createElement('dialog'); dl.style.maxWidth = '820px'; dl.style.width = '96vw'; dl.style.padding = '16px 18px';
    dl.innerHTML = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px"><b style="margin-right:auto">8 pm report · today so far</b>${r.mine.length > 1 ? r.mine.map((k) => `<button class="${k === r.which ? '' : 'ghost'} small" data-w="${k}">${NAMES[k]}</button>`).join('') : ''}<button class="ghost small" data-x>Close</button></div>
      <p class="small muted" style="margin:0 0 8px">Email subject: ${esc(r.subject)}</p><div style="border:1px solid #eaecf0;border-radius:10px;padding:14px;max-height:70vh;overflow:auto;background:#fff">${r.html}</div>`;
    document.body.appendChild(dl); dl.showModal();
    const shut = () => { dl.close(); dl.remove(); };
    $('[data-x]', dl).onclick = shut;
    dl.querySelectorAll('[data-w]').forEach((b) => (b.onclick = () => { shut(); dayReport(b.dataset.w); }));
  }
  async function dayReportPanel(box) {
    const S = await api('/api/tasks?report=status').catch(() => null); if (!S || !box) return;
    const s = S.settings, R = S.recipients, list = (a) => (a.length ? esc(a.join(', ')) : '<span class="bad-t">nobody yet: add an email address to that login</span>');
    box.innerHTML = `<h2>8 pm day reports</h2><p class="small muted" style="margin:0 0 8px">Every evening at 8 pm: Head CRM gets the CRM team's day, Head Accounts the Accounts team's day, and Management both, person by person: receipts entered and approved, calls and promises to pay, bookings, letters, payments out, bank work and the Today lists. ${S.live ? '' : '<b>Test version: all three go only to the test email address in Letter settings.</b>'}</p>
      <table class="kv"><tr><th>CRM report to</th><td>${list(R.crm)} <span class="small muted">(Head CRM logins)</span></td></tr><tr><th>Accounts report to</th><td>${list(R.accounts)} <span class="small muted">(Head Accounts logins)</span></td></tr><tr><th>Management report to</th><td>${list(R.management)} <span class="small muted">(Management logins and the addresses below)</span></td></tr></table>
      ${S.canSet ? `<div class="row" style="grid-template-columns:1fr auto;align-items:end"><div><label>Also send the Management report to</label><input id="drTo" value="${esc(s.mgmtTo || '')}" placeholder="name@dreamindiagroup.com"></div><label class="check" style="margin:0 0 10px"><input type="checkbox" id="drOn" ${s.on !== false ? 'checked' : ''}> Send at 8 pm</label></div>
      <div class="actions"><button class="ghost" id="drSave">Save</button><button class="ghost" id="drSee">See today's so far</button><button class="ghost" data-dr="management">Send a test: Management</button><button class="ghost" data-dr="crm">CRM</button><button class="ghost" data-dr="accounts">Accounts</button></div>` : '<div class="actions"><button class="ghost" id="drSee">See today\'s so far</button></div>'}
      <p class="small muted" style="margin:6px 0 0">${S.last.length ? 'Last sent: ' + S.last.map((x) => fmtD(x.date)).join(', ') + '.' : 'Not sent yet.'}</p>`;
    $('#drSee').onclick = () => dayReport(S.mine[0]).catch((e) => alert(e.message));
    if ($('#drSave')) $('#drSave').onclick = async () => { try { await api('/api/tasks', { action: 'report-settings', on: $('#drOn').checked, mgmtTo: $('#drTo').value }); toast('Saved.'); dayReportPanel(box); } catch (e) { alert(e.message); } };
    box.querySelectorAll('[data-dr]').forEach((b) => (b.onclick = async () => { b.disabled = true; try { const r = await api('/api/tasks', { action: 'report-send', which: b.dataset.dr }); const x = r[b.dataset.dr]; toast(r.skipped ? r.skipped : x && x.to ? 'Sent to ' + x.to.join(', ') + (x.test ? ' (test address)' : '') + '.' : 'Not sent: ' + (x || 'no address')); } catch (e) { alert(e.message); } b.disabled = false; }));
  }
  async function users(data) {
    const d = data || await api('/api/users');
    const pname = (id) => d.projects.find((p) => p.id === id)?.name || '';
    const rlabel = (k) => d.roles.find((r) => r.key === k)?.label || k;
    $('#page').innerHTML = `<div class="page-head"><div><h1>Logins</h1><p class="muted">Each person gets their own login. New logins and resets use a temporary password that must be changed at first sign-in.</p></div>
      <div class="actions" style="margin:0">${me.role === 'admin' ? '<button class="ghost" id="bulkReset">New passwords for many…</button>' : ''}<button id="add">Add login</button></div></div>
      <div class="panel table-wrap"><input class="search" id="uq" placeholder="Search name, username, email, role or project"><table id="ut"><tr><th>Name</th><th>Username</th><th>Role</th><th>Projects</th><th>Status</th><th></th></tr>
      ${d.users.map((u) => `<tr data-s="${esc([u.name, u.username, u.email, u.mobile, rlabel(u.role), u.role === 'admin' || u.all_projects ? 'All projects' : u.projects.map(pname).join(' '), u.disabled ? 'disabled' : u.must_change ? 'awaiting first sign-in' : 'active'].filter(Boolean).join(' ').toLowerCase())}"><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td>${esc(rlabel(u.role))}</td>
        <td>${u.role === 'admin' || u.all_projects ? 'All projects' : esc(u.projects.map(pname).join(', ') || 'None')}</td>
        <td>${u.disabled ? '<span class="pill bad">disabled</span>' : u.must_change ? '<span class="pill grey">awaiting first sign-in</span>' : '<span class="pill good">active</span>'}</td>
        <td class="num" style="white-space:nowrap"><button class="ghost small" data-edit="${u.id}">Edit</button> <button class="ghost small" data-reset="${u.id}">Reset password</button>
          ${u.id === me.id ? '' : `<button class="${u.disabled ? 'ghost' : 'danger'} small" data-toggle="${u.id}">${u.disabled ? 'Enable' : 'Disable'}</button>`}
          ${me.role === 'admin' && !u.disabled ? ` <button class="ghost small" data-signout="${u.id}">Sign out all devices</button>` : ''}</td></tr>`).join('')}</table></div>${me.role === 'admin' ? '<div class="panel" id="loginSec"><h2>Login security</h2><p class="muted small">Loading…</p></div><div class="panel" id="ndaBox"><h2>Staff confidentiality agreement (NDA)</h2><p class="muted small">Loading…</p></div>' : ''}<div class="panel" id="dayRep"><h2>8 pm day reports</h2><p class="muted small">Loading…</p></div><div class="panel" id="bkPanel"><h2>Backups</h2><p class="muted small">Loading…</p></div>`;
    dayReportPanel($('#dayRep')); backupPanel($('#bkPanel'));
    if ($('#loginSec')) loginSecurityPanel($('#loginSec'));
    if ($('#ndaBox')) ndaPanel($('#ndaBox'));
    document.querySelectorAll('[data-signout]').forEach((b) => (b.onclick = async () => {
      const u = d.users.find((x) => x.id === +b.dataset.signout);
      if (!confirm(`Sign ${u.name} out everywhere? Every session ends and every remembered device will need a code again.`)) return;
      try { const r = await api('/api/users', { action: 'devices-revoke', id: u.id }); toast(`${u.name} is signed out everywhere (${r.revoked} remembered device${r.revoked === 1 ? '' : 's'}).`); if (u.id === me.id) start(); else loginSecurityPanel($('#loginSec')); } catch (e) { alert(e.message); }
    }));
    const form = (u) => `<h2>${u ? 'Edit login' : 'Add login'}</h2>
      <div class="row"><div><label>Name</label><input name="name" value="${esc(u?.name)}" required></div>
      <div><label>Username</label><input name="username" value="${esc(u?.username)}" ${u ? 'disabled' : 'required'} placeholder="e.g. firstname.lastname"></div></div>
      <div class="row"><div><label>Role</label><select name="role">${d.roles.map((r) => `<option value="${r.key}" ${u?.role === r.key ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select></div>
      <div><label>Mobile (sign-in codes on WhatsApp, approvals and alerts)</label><input name="phone" inputmode="tel" value="${esc(u?.phone)}" ${u && u.id === me.id && u.phone ? 'disabled title="Another Admin changes your own mobile"' : ''}></div></div>
      <label>Own email (sign-in codes when WhatsApp cannot be used, approval links, daily summaries, buyers' replies)</label><input name="email" type="email" value="${esc(u?.email)}" maxlength="120" placeholder="e.g. ayesha@dreamindiagroup.com" ${u && u.id === me.id && u.email ? 'disabled title="Another Admin changes your own email"' : ''}>
      <label>Designation (shown under the name in emails to buyers)</label><input name="designation" value="${esc(u?.designation)}" maxlength="80" placeholder="e.g. Senior Executive – Customer Relations">
      ${u ? `<p class="small muted" style="margin:4px 0">Everyone stays signed in for 30 days on their own phone or computer, then gives the password again.</p><input type="hidden" name="staySignedIn" value="${u.stay_signed_in ? 'on' : ''}">` : ''}
      <label>Projects</label>
      <label class="check"><input type="checkbox" name="allProjects" ${u?.all_projects ? 'checked' : ''}> All projects, including future ones</label>
      ${d.projects.map((p) => `<label class="check"><input type="checkbox" name="p${p.id}" ${u?.projects.includes(p.id) ? 'checked' : ''}> ${esc(p.name)}</label>`).join('')}`;
    const pick = (x, u) => ({ name: x.name, username: x.username, role: x.role, phone: x.phone ?? u?.phone, designation: x.designation, email: x.email ?? u?.email, allProjects: x.allProjects === 'on', staySignedIn: x.staySignedIn === 'on', projects: d.projects.filter((p) => x['p' + p.id] === 'on').map((p) => p.id) });
    const showTemp = (r) => {
      const dl = document.createElement('dialog');
      dl.innerHTML = `<form method="dialog"><h2>Temporary password for ${esc(r.username)}</h2><p>${r.emailedTo ? `Emailed to ${esc(r.emailedTo)}. ` : 'No email on this login, so it was not emailed: give it to the person. '}It is shown only once; they must choose their own password when they first sign in.</p>
        <div class="temp">${esc(r.tempPassword)}</div><div class="actions"><button>Done</button></div></form>`;
      document.body.appendChild(dl); dl.addEventListener('close', () => dl.remove()); dl.showModal();
    };
    if ($('#bulkReset')) $('#bulkReset').onclick = () => bulkReset(d);
    $('#add').onclick = () => dialog(form(null), async (x) => { const r = await api('/api/users', { action: 'create', ...pick(x) }); users(r); showTemp(r); });
    if ($('#uq')) { const uf = () => { const q = $('#uq').value.trim().toLowerCase(); document.querySelectorAll('#ut tr[data-s]').forEach((tr) => { tr.style.display = !q || q.split(/\s+/).every((w) => tr.dataset.s.includes(w)) ? '' : 'none'; }); }; $('#uq').oninput = uf; $('#uq').focus(); }
    document.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => { const u = d.users.find((x) => x.id === +b.dataset.edit); dialog(form(u), async (x) => users(await api('/api/users', { action: 'update', id: u.id, ...pick(x, u) }))); }));
    document.querySelectorAll('[data-reset]').forEach((b) => (b.onclick = async () => { const u = d.users.find((x) => x.id === +b.dataset.reset); if (!confirm(`Reset the password for ${u.name}? They will be signed out.`)) return; const r = await api('/api/users', { action: 'reset', id: u.id }); users(r); showTemp(r); }));
    document.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = async () => { const u = d.users.find((x) => x.id === +b.dataset.toggle); if (!u.disabled && !confirm(`Disable ${u.name}? They will be signed out at once.`)) return; users(await api('/api/users', { action: u.disabled ? 'enable' : 'disable', id: u.id })); }));
    if (me.role === 'admin') portalCopyPanel();
  }
  // New temporary passwords for many logins at once: pick the logins, then the list of usernames and passwords is
  // shown once, with a ready message per person (copy for WhatsApp), "Copy all" and "Print".
  function bulkReset(d) {
    const rlabel = (k) => d.roles.find((r) => r.key === k)?.label || k;
    const can = d.users.filter((u) => !u.disabled && u.id !== me.id);
    const dl = document.createElement('dialog'); dl.style.maxWidth = '720px'; dl.style.width = '96vw';
    dl.innerHTML = `<h2>New passwords for many logins</h2>
      <p class="small">Each login you tick gets a new temporary password and is signed out. The list is shown <b>once</b>, for you to send to each person. When they sign in they choose their own password. Your own login is not in the list.</p>
      <div class="actions" style="justify-content:flex-start;margin:0 0 8px"><button class="ghost small" data-pick="all">Tick all</button><button class="ghost small" data-pick="new">Only "awaiting first sign-in"</button><button class="ghost small" data-pick="none">Untick all</button></div>
      <div style="max-height:50vh;overflow:auto;border:1px solid #eaecf0;border-radius:10px;padding:6px 10px">${can.map((u) => `<label class="check"><input type="checkbox" data-u="${u.id}" checked> ${esc(u.name)} <span class="small muted">(${esc(u.username)} · ${esc(rlabel(u.role))}${u.must_change ? ' · awaiting first sign-in' : ''})</span></label>`).join('') || '<p class="muted">No other active logins.</p>'}</div>
      <div class="actions"><button class="ghost" data-x>Cancel</button><button class="danger" data-go>Make new passwords</button></div>`;
    document.body.appendChild(dl); dl.showModal();
    const shut = () => { dl.close(); dl.remove(); };
    $('[data-x]', dl).onclick = shut;
    dl.querySelectorAll('[data-pick]').forEach((b) => (b.onclick = () => dl.querySelectorAll('[data-u]').forEach((c) => { const u = can.find((x) => x.id === +c.dataset.u); c.checked = b.dataset.pick === 'all' || (b.dataset.pick === 'new' && u.must_change); })));
    $('[data-go]', dl).onclick = async (e) => {
      const ids = [...dl.querySelectorAll('[data-u]:checked')].map((c) => +c.dataset.u);
      if (!ids.length) return alert('Tick at least one login.');
      if (!confirm(`Make new passwords for ${ids.length} login${ids.length === 1 ? '' : 's'}? They are signed out, and their old passwords stop working at once.`)) return;
      e.target.disabled = true; e.target.textContent = 'Working…';
      try { const r = await api('/api/users', { action: 'reset-many', ids }); shut(); users(r); bulkList(r.reset); } catch (x) { alert(x.message); e.target.disabled = false; e.target.textContent = 'Make new passwords'; }
    };
  }
  function bulkList(list) {
    const site = location.origin;
    const msg = (u) => `Hello ${u.name}, here is your Dream India ERP login.\n\nOpen: ${site}\nUsername: ${u.username}\nTemporary password: ${u.tempPassword}\n\nWhen you sign in it will ask you to set your own new password. Then type your own email, and enter the 6 digit code sent to that email (check Spam if you do not see it). Keep "Remember this device for 30 days" ticked. Please do not share your password with anyone.`;
    const copy = async (text, btn) => {
      try { await navigator.clipboard.writeText(text); } catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
      if (btn) { const t = btn.textContent; btn.textContent = 'Copied'; setTimeout(() => (btn.textContent = t), 1500); }
    };
    const dl = document.createElement('dialog'); dl.style.maxWidth = '820px'; dl.style.width = '96vw';
    dl.innerHTML = `<h2>New passwords (${list.length})</h2>
      <p class="small"><b>Shown only once.</b> Send each person their own line, privately (not in a group). Close this window only after you have copied or printed the list.</p>
      <div class="table-wrap" style="max-height:55vh;overflow:auto"><table><tr><th>Name</th><th>Username</th><th>Temporary password</th><th></th></tr>
      ${list.map((u, i) => `<tr><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td class="temp" style="font-size:14px;padding:4px 8px">${esc(u.tempPassword)}</td><td><button class="ghost small" data-c="${i}">Copy message</button></td></tr>`).join('')}</table></div>
      <div class="actions"><button class="ghost" data-all>Copy all</button><button class="ghost" data-print>Print</button><button data-done>Done</button></div>`;
    document.body.appendChild(dl); dl.showModal();
    dl.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => copy(msg(list[+b.dataset.c]), b)));
    $('[data-all]', dl).onclick = (e) => copy(list.map((u) => `${u.name} | ${u.username} | ${u.tempPassword}`).join('\n'), e.target);
    $('[data-print]', dl).onclick = () => {
      const w = window.open('', '_blank'); if (!w) return alert('Allow pop-ups to print.');
      w.document.write(`<!doctype html><meta charset="utf-8"><title>ERP logins</title><style>body{font:14px system-ui;padding:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:6px 8px;text-align:left}td.p{font-family:monospace}</style><h2>Dream India ERP: new logins</h2><p>Open ${esc(site)} · set your own password at first sign-in, then add your email and type the code sent there.</p><table><tr><th>Name</th><th>Username</th><th>Temporary password</th></tr>${list.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td class="p">${esc(u.tempPassword)}</td></tr>`).join('')}</table>`);
      w.document.close(); w.focus(); w.print();
    };
    $('[data-done]', dl).onclick = () => { if (confirm('Close the list? The passwords will not be shown again.')) { dl.close(); dl.remove(); } };
    dl.addEventListener('cancel', (e) => { if (!confirm('Close the list? The passwords will not be shown again.')) e.preventDefault(); else setTimeout(() => dl.remove(), 0); });
  }
  // Staff NDA (Admin): switch it on, the text (a change is a new version that everyone signs again), who has signed.
  async function ndaPanel(box) {
    let S; try { S = await api('/api/users?nda=1'); } catch (e) { box.innerHTML = `<h2>Staff confidentiality agreement (NDA)</h2><p class="bad-t small">${esc(e.message)}</p>`; return; }
    const fmtT = (t) => new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    box.innerHTML = `<h2>Staff confidentiality agreement (NDA)</h2>
      <p class="small muted" style="margin:0 0 8px">When this is on, every staff login (not the Admin) sees the agreement at sign-in, must scroll to the end, tick "I agree" and type their initials before using the ERP or the HR portal. Each signature keeps the name, initials, date and time, device and address, and a fingerprint of the exact text. Changing the text makes a new version that everyone signs again.</p>
      <p><b>${S.on ? '<span class="pill good">On</span>' : '<span class="pill grey">Off</span>'}</b> &nbsp; Version ${S.version} · signed by <b>${S.signed}</b> of ${S.total}</p>
      <div class="actions" style="justify-content:flex-start"><button id="ndaSw" class="${S.on ? 'ghost' : ''}">${S.on ? 'Switch off' : 'Switch on'}</button><button class="ghost" id="ndaRead">Read / edit the text</button></div>
      <div class="table-wrap" style="max-height:340px;overflow:auto"><table><tr><th>Name</th><th>Username</th><th>Signed</th><th>Initials</th><th></th></tr>
      ${S.users.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td>${u.signed_at ? fmtT(u.signed_at) : '<span class="muted">Not yet</span>'}</td><td>${esc(u.initials || '')}</td><td>${u.signed_at ? `<button class="ghost small" data-ndacopy="${u.id}">Print copy</button>` : ''}</td></tr>`).join('')}</table></div>`;
    $('#ndaSw').onclick = async () => {
      if (!S.on && !confirm('Switch the NDA on? Every staff login will have to sign it before continuing, from their next page.')) return;
      try { await api('/api/users', { action: 'nda-save', on: !S.on }); toast(S.on ? 'NDA switched off.' : 'NDA switched on.'); ndaPanel(box); } catch (e) { alert(e.message); }
    };
    $('#ndaRead').onclick = () => {
      const dl = document.createElement('dialog'); dl.style.maxWidth = '820px'; dl.style.width = '96vw';
      dl.innerHTML = `<h2>NDA text (version ${S.version})</h2><p class="small muted">Saving a changed text makes version ${S.version + 1}: everyone signs again at their next page.</p>
        <label>Title</label><input id="ndaT" value="${esc(S.title)}" maxlength="150">
        <label>Agreement</label><textarea id="ndaB" style="width:100%;min-height:50vh;font:13px/1.5 system-ui">${esc(S.body)}</textarea>
        <div class="actions"><button class="ghost" data-x>Close</button><button data-save>Save as new version</button></div>`;
      document.body.appendChild(dl); dl.showModal();
      const shut = () => { dl.close(); dl.remove(); };
      $('[data-x]', dl).onclick = shut;
      $('[data-save]', dl).onclick = async () => {
        const title = $('#ndaT', dl).value, body = $('#ndaB', dl).value;
        if (body.trim() === S.body.trim() && title.trim() === S.title.trim()) { shut(); return; }
        if (!confirm(`Save as version ${S.version + 1}? Everyone signs again.`)) return;
        try { await api('/api/users', { action: 'nda-save', title, body }); shut(); toast('Saved as a new version.'); ndaPanel(box); } catch (e) { alert(e.message); }
      };
    };
    box.querySelectorAll('[data-ndacopy]').forEach((b) => (b.onclick = async () => {
      try {
        const c = await api('/api/users?ndaCopy=' + b.dataset.ndacopy);
        const w = window.open('', '_blank'); if (!w) return alert('Allow pop-ups to print.');
        w.document.write(`<!doctype html><meta charset="utf-8"><title>${esc(c.title)} · ${esc(c.name)}</title><style>body{font:14px/1.55 Georgia,serif;max-width:760px;margin:30px auto;padding:0 20px}pre{white-space:pre-wrap;font:inherit}table{border-collapse:collapse;margin-top:20px}td{border:1px solid #bbb;padding:6px 10px}</style>
          <h2>${esc(c.title)}</h2><pre>${esc(c.body)}</pre><h3>Accepted electronically</h3><table>
          <tr><td>Name</td><td>${esc(c.name)}</td></tr><tr><td>Login</td><td>${esc(c.username)}</td></tr><tr><td>Initials</td><td>${esc(c.initials)}</td></tr>
          <tr><td>Date and time (IST)</td><td>${esc(fmtT(c.signed_at))}</td></tr><tr><td>Address</td><td>${esc(c.ip || '')}</td></tr><tr><td>Device</td><td>${esc(c.user_agent || '')}</td></tr>
          <tr><td>Version</td><td>${c.version}</td></tr><tr><td>Text fingerprint (SHA-256)</td><td style="font:11px monospace">${esc(c.text_sha)}</td></tr></table>
          <p style="font-size:12px;color:#555">Read to the end, ticked "I have read the whole agreement and I agree to it" and initialled after signing in with the person's own login and sign-in code.</p>`);
        w.document.close(); w.focus(); w.print();
      } catch (e) { alert(e.message); }
    }));
  }
  // Login security (Admin): codes at sign-in, the WhatsApp template, and the logins a code cannot reach yet.
  async function loginSecurityPanel(box) {
    if (!box) return;
    let S; try { S = await api('/api/users?security=1'); } catch (e) { box.innerHTML = `<h2>Login security</h2><p class="err">${esc(e.message)}</p>`; return; }
    box.innerHTML = `<h2>Login security</h2>
      <p class="small muted" style="margin:0 0 8px">After the password, every sign-in to the ERP and DreamComm asks for a second step: the code from the person's sign-in app (authenticator) if they set one up, otherwise a 6-digit code by email${S.settings.waOtpTemplate ? ' or WhatsApp' : ''}. A login with no email and no app adds its own email at sign-in (it takes a code there). A browser can be remembered for 30 days. Email: ${S.mail ? 'set up' : '<b>not set up</b>'} · WhatsApp codes: ${S.settings.waOtpTemplate ? (S.whatsapp ? 'on' : '<b>WhatsApp not connected</b>') : 'off'}.</p>
      <div class="row" style="grid-template-columns:1fr auto;align-items:end"><div><label>WhatsApp login template ID (Click Connect, one variable: the code; empty = no WhatsApp codes)</label><input id="lsTpl" value="${esc(S.settings.waOtpTemplate)}" maxlength="120" placeholder="none"></div>
      <label class="check" style="margin:0 0 10px"><input type="checkbox" id="lsOn" ${S.settings.enforce ? 'checked' : ''}> Require the code</label></div>
      <p class="small muted">While "Require the code" is off, a login that no code can reach signs in with the password alone (written in the audit log). When it is on, such a login is refused; the Admin reset in Vercel always works.</p>
      <div class="actions"><button class="ghost" id="lsSave">Save</button></div>
      <h3>Active logins (${S.logins.length}): ${S.logins.filter((u) => u.app).length} with a sign-in app, ${S.logins.filter((u) => u.email).length} with an email, ${S.neither.length} with neither</h3>
      <div class="table-wrap"><table><tr><th>Name</th><th>Username</th><th>Sign-in app</th><th>Email</th><th>Mobile</th><th class="num">Remembered</th><th></th></tr>
      ${S.logins.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td>${u.app ? '<span class="pill good">yes</span>' : '<span class="muted">no</span>'}</td>
        <td>${u.email ? esc(u.email) + (u.emailVerified ? ' <span class="pill good">verified</span>' : '') : '<span class="bad-t">none</span>'}</td><td>${u.mobile ? esc(u.mobile) : '<span class="muted">none</span>'}</td><td class="num">${u.devices || ''}</td>
        <td class="num" style="white-space:nowrap">${u.app ? `<button class="ghost small" data-appreset="${u.id}">Reset sign-in app</button>` : ''}</td></tr>`).join('')}</table></div>`;
    $('#lsSave', box).onclick = async () => {
      try { await api('/api/users', { action: 'security', enforce: $('#lsOn', box).checked, waOtpTemplate: $('#lsTpl', box).value }); toast('Saved.'); loginSecurityPanel(box); } catch (e) { alert(e.message); }
    };
    box.querySelectorAll('[data-appreset]').forEach((b) => (b.onclick = async () => {
      const u = S.logins.find((x) => x.id === +b.dataset.appreset);
      if (!confirm(`Reset the sign-in app of ${u.name}? They sign in with an email code until they set one up again.`)) return;
      try { await api('/api/users', { action: 'app-reset', id: u.id }); toast('Sign-in app reset.'); loginSecurityPanel(box); } catch (e) { alert(e.message); }
    }));
  }
  // Copy from the staff portal: logins (same usernames and passwords), HR & Admin, Purchase and Construction.
  async function portalCopyPanel() {
    const box = document.createElement('div'); box.className = 'panel'; box.innerHTML = '<h2>Copy from the staff portal</h2><p class="muted">Checking the portal\'s database…</p>';
    $('#page').appendChild(box);
    let st; try { st = await api('/api/portal?copy=1'); } catch (e) { box.querySelector('p').textContent = e.message; return; }
    if (!st.connected) { box.querySelector('p').textContent = st.hint; return; }
    if (st.found === false) { box.querySelector('p').textContent = st.error; return; }
    box.innerHTML = `<h2>Copy from the staff portal</h2><p class="muted">The portal's database is connected${st.readOnly ? ' (read only)' : ''}. It has <b>${st.users}</b> logins, and ${Object.entries(st.sections).map(([k, v]) => `${esc(k)} (${v} lists)`).join(', ')}.
      Copying brings every login across with the <b>same username and password</b>, and replaces the ERP's HR, Purchase and Construction records with the portal's. The portal itself is not changed. Run it again on switch-over day for a fresh copy.</p>
      <div class="actions"><button id="pcopy">Copy now</button></div><div id="pres"></div>`;
    if (!box.isConnected) return;
    box.querySelector('#pcopy').onclick = async (e) => {
      if (!confirm('Copy the logins, HR, Purchase and Construction from the portal now?')) return;
      e.target.disabled = true; e.target.textContent = 'Copying… (up to a minute)';
      try {
        const r = await api('/api/portal?copy=1', { go: true });
        box.querySelector('#pres').innerHTML = `<p class="ok">Copied. Logins: ${r.users.added} added, ${r.users.updated} updated${r.users.skipped.length ? `, ${r.users.skipped.length} not copied: ${esc(r.users.skipped.join('; '))}` : ''}. Records: ${Object.entries(r.copied).map(([k, v]) => `${esc(k)} ${v}`).join(', ')}.</p>`;
        e.target.textContent = 'Copy again'; e.target.disabled = false;
      } catch (x) { e.target.disabled = false; e.target.textContent = 'Copy now'; box.querySelector('#pres').innerHTML = `<p class="err">${esc(x.message)}</p>`; }
    };
  }


  async function audit() {
    const d = await api('/api/audit?limit=300');
    const summary = (r) => {
      if (r.note) return esc(r.note);
      const a = r.after || {}, b = r.before || {};
      const keys = Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
      return keys.map((k) => `${esc(k)}: ${r.before ? esc(JSON.stringify(b[k] ?? '')) + ' → ' : ''}${esc(JSON.stringify(a[k]))}`).join('<br>');
    };
    $('#page').innerHTML = `<div class="page-head"><div><h1>Audit log</h1><p class="muted">Every change, who made it and when. Entries cannot be edited or deleted.</p></div></div>
      <div class="panel table-wrap"><table><tr><th>When</th><th>Who</th><th>Action</th><th>What</th><th>Details</th></tr>
      ${d.rows.map((r) => `<tr><td style="white-space:nowrap">${esc(fmtDate(r.at))}</td><td>${esc(r.user_name || 'System')}</td><td>${esc(r.action)}</td>
        <td>${esc(r.entity)}${r.entity_id ? ' #' + esc(r.entity_id) : ''}${r.project ? '<br><span class="muted">' + esc(r.project) + '</span>' : ''}</td><td style="font-size:12.5px">${summary(r)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Nothing yet.</td></tr>'}</table></div>`;
  }

  // ---------- formatting ----------
  const toNum = (v) => Number(v || 0);
  const inr = (v, dec = 0) => '₹' + toNum(v).toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const cr = (v) => { const n = toNum(v); return n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(2)} L` : inr(n); };
  const fmtD = (iso) => (iso ? new Date(iso + (iso.length === 10 ? 'T00:00:00' : '')).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
  const todayIso = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const kpi = (v, label, cls = '') => `<div class="kpi ${cls}"><b>${esc(v)}</b><span>${esc(label)}</span></div>`;
  const STATUS = { available: 'Available', blocked: 'Booking pending', booked: 'Booked', registered: 'Registered', held: 'Held', refuge: 'Refuge', rehab: 'Rehab', society: 'Society' };
  function toast(msg, ms) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), ms || 4000); }
  const noProject = () => { $('#page').innerHTML = '<p class="muted">Choose a project at the top.</p>'; };

  // ---------- Sales targets (api/targets.js): each month's target beside what was booked, project and salesperson ----------
  let tgFy = null;
  async function targets() {
    if (!proj) return noProject();
    const v = await api(`/api/targets?project=${proj}${tgFy ? '&fy=' + tgFy : ''}`);
    tgFy = v.fy;
    const pc = (a, t) => (t ? Math.round((a / t) * 100) : null);
    const cell = (x, m) => {
      const t = x.target[m].units, a = x.actual[m].units, past = !v.current || m < v.current, now = m === v.current;
      const tone = !t ? '' : a >= t ? 'good-t' : past ? 'bad-t' : '';
      return `<td class="num${now ? ' tg-now' : ''}"><b class="${tone}">${a}</b>${t ? `<span class="muted"> / ${t}</span>` : ''}</td>`;
    };
    const row = (name, x, strong) => `<tr${strong ? ' class="tg-proj"' : ''}><td>${strong ? `<b>${esc(name)}</b>` : esc(name)}</td>${v.months.map((m) => cell(x, m)).join('')}
      <td class="num"><b>${x.totalActual.units}</b>${x.totalTarget.units ? `<span class="muted"> / ${x.totalTarget.units}</span>` : ''}</td><td class="num">${cr(x.totalActual.value)}${x.totalTarget.value ? `<span class="muted small"><br>of ${cr(x.totalTarget.value)}</span>` : ''}</td></tr>`;
    const P = v.project, U = P.upToNow, gap = U.actual - U.target;
    const yp = pc(P.totalActual.units, P.totalTarget.units), vp = pc(P.totalActual.value, P.totalTarget.value);
    $('#page').innerHTML = `<style>.tg-now{background:#F2F8F6}.tg-proj td{background:#FAFBFC}.tg-k{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin:0 0 14px}.tg-k div{background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 14px}.tg-k b{display:block;font-size:22px}</style>
      <div class="page-head"><div><h1>Sales targets · ${esc(v.projectName)}</h1><p class="muted">What the project means to sell each month, beside the flats actually booked (entered or approved, not cancelled), on the booking date. Each cell is <b>booked</b> / target. A booking counts for its sales person on the booking form, else for the login that entered it.</p></div></div>
      <div class="actions" style="margin:0 0 12px;align-items:center"><button class="ghost small" id="tgPrev">←</button><b>${esc(v.label)}</b><button class="ghost small" id="tgNext">→</button>
        ${v.canEdit ? '<button id="tgSet">Set targets</button>' : ''}<button class="ghost" id="tgXl">Download Excel</button></div>
      <div class="tg-k">
        <div><span class="muted small">Flats booked this year</span><b>${P.totalActual.units}${P.totalTarget.units ? ` <span class="muted" style="font-size:15px">of ${P.totalTarget.units}${yp != null ? ` · ${yp}%` : ''}</span>` : ''}</b></div>
        <div><span class="muted small">Agreement value booked</span><b>${cr(P.totalActual.value)}${P.totalTarget.value ? ` <span class="muted" style="font-size:15px">of ${cr(P.totalTarget.value)}${vp != null ? ` · ${vp}%` : ''}</span>` : ''}</b></div>
        ${v.current && U.target ? `<div><span class="muted small">Up to this month</span><b class="${gap >= 0 ? 'good-t' : 'bad-t'}">${gap >= 0 ? `${gap} ahead` : `${-gap} behind`}</b><span class="small muted">${U.actual} booked against ${U.target}</span></div>` : ''}
      </div>
      ${!P.totalTarget.units && !v.people.some((x) => x.totalTarget.units) ? `<div class="panel"><p class="muted" style="margin:0">No targets for ${esc(v.label)} yet.${v.canEdit ? ' Press <b>Set targets</b> to type in the flats (and value) for each month, for the whole project and for each sales person.' : ' The Admin, Management or Head CRM sets them.'}</p></div>` : ''}
      <div class="table-wrap"><table><tr><th>Sales person</th>${v.monthNames.map((n, i) => `<th class="num${v.months[i] === v.current ? ' tg-now' : ''}">${esc(n)}</th>`).join('')}<th class="num">Year</th><th class="num">Value</th></tr>
        ${row('Whole project', P, true)}${v.people.map((x) => row(x.name, x)).join('')}</table></div>
      ${v.people.length ? '' : '<p class="small muted">No bookings in this year yet.</p>'}`;
    $('#tgPrev').onclick = () => { tgFy = v.fy - 1; targets(); };
    $('#tgNext').onclick = () => { tgFy = v.fy + 1; targets(); };
    $('#tgXl').onclick = async () => { try { const r = await api(`/api/targets?project=${proj}&fy=${v.fy}&excel=1`); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = r.name; document.body.appendChild(a); a.click(); a.remove(); } catch (e) { toast(e.message); } };
    if (!v.canEdit) return;
    $('#tgSet').onclick = () => {
      const lk = (x) => (x ? Math.round((x / 1e5) * 100) / 100 : '');
      const inp = (k, m, val, w) => `<td><input data-k="${k}" data-m="${m}" inputmode="decimal" value="${val === 0 ? '' : val}" style="width:${w}px;min-width:${w}px;padding:6px"></td>`;
      const line = (name, x, i) => `<tr data-row="${i}"><td>${i === 'p' ? '<b>Whole project</b>' : `<input data-name value="${esc(name)}" placeholder="Sales person's name" style="width:150px;padding:6px">`}</td><td class="small muted">${i === 'p' ? 'Flats' : 'Flats'}</td>${v.months.map((m) => inp('u', m, x ? x.target[m].units : '', 54)).join('')}</tr>`
        + (i === 'p' ? `<tr data-row="pv"><td></td><td class="small muted" style="white-space:nowrap">₹ lakh</td>${v.months.map((m) => inp('v', m, lk(P.target[m].value), 54)).join('')}</tr>` : '');
      dialog(`<div><h2>Sales targets · ${esc(v.label)}</h2>
        <p class="small muted">Flats to book each month for the whole project, the agreement value in ₹ lakh (1 crore = 100 lakh), and each sales person's flats. Leave a box empty for no target.</p>
        <div class="table-wrap"><table id="tgGrid"><tr><th></th><th></th>${v.monthNames.map((n) => `<th>${esc(n)}</th>`).join('')}</tr>
          ${line('', P, 'p')}${v.people.map((x, i) => line(x.name, x, i)).join('')}</table></div>
        <p><button type="button" class="ghost small" id="tgAdd">Add a sales person</button> <button type="button" class="ghost small" id="tgCopy">Copy the first month to every month</button></p></div>`,
      async () => {
        const rows = [];
        document.querySelectorAll('#tgGrid tr[data-row]').forEach((tr) => {
          const r = tr.dataset.row, person = r === 'p' || r === 'pv' ? '' : ($('[data-name]', tr).value || '').trim();
          if (r !== 'p' && r !== 'pv' && !person) return;
          tr.querySelectorAll('input[data-m]').forEach((i) => {
            const raw = i.value.trim(); if (!raw) return;
            let x = rows.find((y) => y.person === person && y.month === i.dataset.m);
            if (!x) rows.push((x = { person, month: i.dataset.m, units: 0, value: 0 }));
            if (i.dataset.k === 'u') x.units = Number(raw); else x.value = Math.round(Number(raw) * 1e5);
          });
        });
        try { await api('/api/targets', { action: 'save', projectId: proj, fy: v.fy, rows }); } catch (e) { if (e.data && e.data.problems && e.data.problems.length > 1) e.message += ' ' + e.data.problems.join(' '); throw e; }
        toast('Targets saved.'); targets();
      });
      const dl = [...document.querySelectorAll('dialog')].pop(); if (dl) dl.style.width = 'min(1180px, calc(100vw - 32px))';
      let n = v.people.length;
      $('#tgAdd').onclick = () => { $('#tgGrid tbody').insertAdjacentHTML('beforeend', line('', null, n++)); };
      $('#tgCopy').onclick = () => document.querySelectorAll('#tgGrid tr[data-row]').forEach((tr) => { const ins = tr.querySelectorAll('input[data-m]'); ins.forEach((i) => { if (!i.value) i.value = ins[0].value; }); });
    };
  }


  // ---------- units ----------
  async function units() {
    if (!proj) return noProject();
    const d = await api(`/api/units?project=${proj}`);
    const bTab = +(store.get('erp_bld') || 0);
    const blds = d.buildings.filter((b) => d.units.some((u) => u.building_id === b.id) || b.kind !== 'rehab');
    // Default: all sale wings side by side. A single building can still be picked from the tabs.
    const sideBySide = blds.filter((b) => b.kind !== 'rehab' && d.units.some((u) => u.building_id === b.id));
    const one = blds.find((b) => b.id === bTab);
    const shown = one ? [one] : sideBySide.length ? sideBySide : blds.slice(0, 1);
    const bld = shown.length === 1 ? shown[0] : null;
    const cell = (u) => `<button class="unit s-${u.status}${toNum(u.overdue) > 0 ? ' overdue' : ''}" data-u="${u.id}" title="${esc(u.unit_no)} · ${esc(STATUS[u.status] || u.status)}${u.buyer ? ' · ' + esc(u.buyer) : ''}">${esc(u.unit_no.split('-').pop())}</button>`;
    const legend = (list) => { const counts = {}; for (const u of list) counts[u.status] = (counts[u.status] || 0) + 1;
      return `<div class="legend">${Object.keys(STATUS).filter((k) => counts[k]).map((k) => `<span><i class="sw s-${k}"></i>${STATUS[k]} <b>${counts[k]}</b></span>`).join('')}
        ${list.some((u) => toNum(u.overdue) > 0) ? `<span><i class="sw overdue-sw"></i>Overdue <b>${list.filter((u) => toNum(u.overdue) > 0).length}</b></span>` : ''}</div>`; };
    const tower = (b) => {
      const list = d.units.filter((u) => u.building_id === b.id);
      const floors = [...new Set(list.map((u) => u.floor))].sort((a, b2) => b2 - a);
      const ns = list.filter((u) => ['refuge', 'society', 'rehab'].includes(u.status)).length;
      return `<div class="panel tower">${shown.length > 1 ? `<h2>${esc(b.name)} <span class="muted small">${list.length - ns} saleable flats${ns ? ` (+ ${ns} refuge / society, not for sale)` : ''}</span></h2>` : ''}${legend(list)}
        ${floors.length ? `<div class="floors">${floors.map((f) => `<div class="floor"><span class="fl">${f}</span>${list.filter((u) => u.floor === f).map(cell).join('')}</div>`).join('')}</div>` : '<p class="muted">No units yet in this building.' + (can('users.manage') ? ' For testing, load sample data from the Home page, or import from the CRM sheet.' : '') + '</p>'}</div>`;
    };
    // the summary follows the wing tab: one wing's figures when one wing is picked, all wings otherwise
    const wingSum = one && d.summary ? d.summary.wings.find((w) => w.code === one.code) : null;
    const sumFor = wingSum ? { wings: [wingSum], total: wingSum } : d.summary;
    const shownIds = new Set(shown.map((b) => b.id));
    // Balance to sell (open for sale) or Held: the flats, floor by floor, with the total area
    const flatList = (kind) => {
      const list = d.units.filter((u) => shownIds.has(u.building_id) && !u.sample && (kind === 'held' ? u.status === 'held' : ['available', 'blocked'].includes(u.status)))
        .sort((a, b) => a.unit_no.localeCompare(b.unit_no, 'en', { numeric: true }));
      const area = list.reduce((a, u) => a + toNum(u.carpet_sqft), 0);
      const where = one ? one.name : 'all wings';
      const title = kind === 'held' ? `Held flats, ${where}` : `Flats open for sale, ${where}`;
      const dl = document.createElement('dialog'); dl.className = 'wide';
      dl.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2><p class="muted">${list.length} flat${list.length === 1 ? '' : 's'} · ${Math.round(area).toLocaleString('en-IN')} sq ft carpet. Tap a flat to open it.</p>
        <div class="table-wrap" style="max-height:60vh;overflow:auto"><table><tr><th>Flat</th><th>Floor</th><th>Type</th><th class="num">Carpet sq ft</th>${kind === 'held' ? '<th>Held for / note</th>' : '<th>Status</th>'}</tr>
        ${list.map((u) => `<tr class="click" data-uu="${u.id}"><td><b>${esc(u.unit_no)}</b></td><td>${u.floor ?? ''}</td><td>${esc(u.typology || '')}</td><td class="num">${toNum(u.carpet_sqft) || ''}</td><td class="small">${kind === 'held' ? esc(String(u.sheet_status || u.hold_note || '').replace(/^Sheet status:\s*/i, '')) : esc(STATUS[u.status] || u.status)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">None.</td></tr>'}
        ${list.length ? `<tr class="tot"><th>Total</th><th></th><th>${list.length} flat${list.length === 1 ? '' : 's'}</th><th class="num">${Math.round(area).toLocaleString('en-IN')}</th><th></th></tr>` : ''}</table></div>
        <div class="actions"><button type="button" class="ghost" id="csv">Download (Excel)</button><button type="button" id="cl">Close</button></div></form>`;
      document.body.appendChild(dl); dl.showModal();
      const close = () => { dl.close(); dl.remove(); };
      $('#cl', dl).onclick = close;
      dl.querySelectorAll('[data-uu]').forEach((tr) => (tr.onclick = () => { close(); unitDialog(d.units.find((u) => u.id === +tr.dataset.uu)); }));
      $('#csv', dl).onclick = () => {
        const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const csv = [['Flat', 'Floor', 'Type', 'Carpet sq ft', kind === 'held' ? 'Held for / note' : 'Status'].map(q).join(','), ...list.map((u) => [u.unit_no, u.floor, u.typology, toNum(u.carpet_sqft), kind === 'held' ? String(u.sheet_status || u.hold_note || '').replace(/^Sheet status:\s*/i, '') : STATUS[u.status]].map(q).join(',')), ['Total', '', list.length + ' flats', Math.round(area), ''].map(q).join(',')].join('\n');
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = `${kind === 'held' ? 'held' : 'open-for-sale'}-flats-${todayIso()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      };
    };
    $('#page').innerHTML = `<div class="page-head"><div><h1>Units & inventory</h1><p class="muted">Every unit, floor by floor. A red corner means the buyer has overdue dues.</p></div>
      ${can('inventory.edit') && bld ? '<div class="actions" style="margin:0"><button class="ghost" id="gen">Add units</button></div>' : ''}</div>
      <div class="tabs">${sideBySide.length > 1 ? `<button class="tab ${!one ? 'on' : ''}" data-b="0">All wings</button>` : ''}${blds.map((b) => `<button class="tab ${b === one || (!one && shown.length === 1 && b === shown[0]) ? 'on' : ''}" data-b="${b.id}">${esc(b.name)}</button>`).join('')}</div>
      ${salesStrip(sumFor, { click: true })}
      <div class="towers">${shown.map(tower).join('')}</div>`;
    document.querySelectorAll('[data-ss]').forEach((b) => { const open = () => flatList(b.dataset.ss); b.onclick = open; b.onkeydown = (e) => { if (e.key === 'Enter') open(); }; });
    document.querySelectorAll('.tab[data-b]').forEach((t) => (t.onclick = () => { store.set('erp_bld', t.dataset.b); units(); }));
    document.querySelectorAll('[data-u]').forEach((c) => (c.onclick = () => unitDialog(d.units.find((u) => u.id === +c.dataset.u))));
    if ($('#gen')) $('#gen').onclick = () => dialog(`<h2>Add units to ${esc(bld.name)}</h2>
      <p class="muted">Units are numbered ${esc(bld.code)}-1001, ${esc(bld.code)}-1002 … (building, floor, unit). Existing numbers are skipped.</p>
      <div class="row"><div><label>From floor</label><input name="floorFrom" type="number" min="0" required></div><div><label>To floor</label><input name="floorTo" type="number" min="0" required></div></div>
      <div class="row"><div><label>Units per floor</label><input name="perFloor" type="number" min="1" max="40" required value="8"></div><div><label>Typology for all (optional)</label><input name="typ" placeholder="e.g. 2BHK"></div></div>`,
    async (x) => { const per = +x.perFloor; const r = await api('/api/units', { action: 'generate', buildingId: bld.id, floorFrom: x.floorFrom, floorTo: x.floorTo, perFloor: per, typologies: Array(per).fill(x.typ || '') }); toast(`${r.added} units added.`); units(); });
  }
  function unitDialog(u) {
    const dl = document.createElement('dialog');
    // a unit the Chairman locked (A-305, given free to Adani) can be changed only by him; the server enforces it too
    const editable = can('inventory.edit') && (!u.locked || ['rafi', 'ishaq'].includes(String((me && me.username) || '').toLowerCase()));
    dl.innerHTML = `<form method="dialog"><h2>Unit ${esc(u.unit_no)} <span class="pill grey">${esc(STATUS[u.status] || u.status)}</span>${u.locked ? ' <span class="pill grey">🔒 Locked by the Chairman</span>' : ''}</h2>
      <p class="muted">Floor ${u.floor ?? '—'} · ${esc(u.typology || 'typology not set')} · ${u.carpet_sqft ? toNum(u.carpet_sqft) + ' sq ft carpet' : 'area not set'}</p>
      ${u.booking_id ? `<div class="panel" style="margin:12px 0"><b>${esc(u.buyer || 'Buyer')}</b><br><span class="muted">Agreement value ${inr(u.agreement_value)} · Outstanding ${inr(u.outstanding)}${toNum(u.overdue) > 0 ? ` · <span class="bad-t">overdue ${inr(u.overdue)}</span>` : ''}</span></div>` : ''}
      ${u.hold_note ? `<p class="note">${esc(u.hold_note)}</p>` : ''}
      ${editable && !u.booking_id ? `<div class="row"><div><label>Status</label><select name="status">${['available', 'blocked', 'held', 'refuge', 'rehab', 'society'].map((s) => `<option value="${s}" ${u.status === s ? 'selected' : ''}>${STATUS[s]}</option>`).join('')}</select></div>
        <div><label>Note (why held)</label><input name="holdNote" value="${esc(u.hold_note)}"></div></div>` : ''}
      ${editable ? `<div class="row"><div><label>Typology</label><input name="typology" value="${esc(u.typology)}"></div><div><label>Carpet area (sq ft)</label><input name="carpetSqft" type="number" step="0.01" value="${esc(u.carpet_sqft)}"></div></div>` : ''}
      <div class="actions">${u.booking_id ? `<button type="button" id="open">Open booking</button>` : ''}
        ${!u.booking_id && ['available', 'blocked'].includes(u.status) && can('booking.create') ? '<button type="button" id="book">New booking</button>' : ''}
        ${!u.booking_id ? `<a class="btn ghost" target="_blank" rel="noopener" href="/api/prices?unit=${u.id}&html=1">Cost sheet</a>` : ''}
        ${editable ? '<button value="save" class="ghost">Save unit</button>' : ''}<button type="button" class="ghost" id="close">Close</button></div></form>`;
    document.body.appendChild(dl);
    const close = () => { dl.close(); dl.remove(); };
    $('#close', dl).onclick = close;
    if ($('#open', dl)) $('#open', dl).onclick = () => { close(); go(`#/booking/${u.booking_id}`); };
    if ($('#book', dl)) $('#book', dl).onclick = () => { close(); bookingForm(u); };
    $('form', dl).onsubmit = async (ev) => {
      ev.preventDefault();
      try { await api('/api/units', { action: 'update', id: u.id, ...Object.fromEntries(new FormData(ev.target)) }); close(); units(); } catch (e) { showErr(ev.target, e); }
    };
    dl.showModal();
  }

  // ---------- bookings ----------
  // ---------- flats & buyers: the one list of every flat and buyer; each row opens the flat file ----------
  async function flats() {
    if (!proj) return noProject();
    const [B, F, DB] = await Promise.all([api(`/api/bookings?project=${proj}`), can('ledger.view') ? api(`/api/followups?project=${proj}`).catch(() => ({ rows: [] })) : { rows: [] },
      can('ledger.view') ? api(`/api/dashboard?project=${proj}`).catch(() => null) : null]);
    const fu = new Map(F.rows.map((r) => [r.booking_id, r]));
    // the same lists the Collections figures count (worked out in lib/dashboard.js), by flat
    const inList = (k) => new Set(((DB && DB.actions && DB.actions[k]) || []).map((x) => String(x.unit).toUpperCase()));
    const L = { def: inList('defaulters'), tds: inList('tdsPending'), reg: inList('registrationPending') };
    // Developer's or contractor's bookings only (the two tiles on Sales & CRM)
    const qt = ((location.hash.split('?')[1] || '').match(/t=(developer|contractor)/) || [])[1] || null;
    if (qt === 'contractor') return contractorFlats(B.rows.filter((r) => r.sale_type === 'contractor'));
    const rows = B.rows.filter((r) => !qt || (r.sale_type || 'developer') === qt).map((r) => { const u = String(r.unit_no).toUpperCase(), live = r.status === 'active'; return { ...r, f: fu.get(r.id), def: live && L.def.has(u), tdsOnly: live && L.tds.has(u), regPend: live && L.reg.has(u) }; });
    const req = (r) => r.status === 'active' && (r.cancel_requested_at || r.transfer_requested_at);
    const SETS = [
      ['bookings', 'All bookings', () => true, 'Every booking: active, waiting for approval, cancelled and transferred'],
      ['call', 'Call today', (r) => r.f && r.f.due, 'Buyers with dues whose next call is today or earlier'],
      ['broken', 'Broken promises', (r) => r.f && r.f.broken, 'They promised to pay by a date that has passed'],
      ['never', 'Never called', (r) => r.f && !r.f.count, 'Buyers with dues nobody has called yet'],
      ['overdue', 'Overdue', (r) => r.status === 'active' && toNum(r.overdue) > 0, 'Every buyer with an overdue amount'],
      ['defaulters', 'Defaulters', (r) => r.def, 'Buyers marked Defaulter on their follow-up'],
      ['tds', 'TDS due only', (r) => r.tdsOnly, 'Only the 1% TDS is left to collect'],
      ['regpending', 'Registration pending', (r) => r.regPend, 'Booked, but the agreement is not registered yet'],
      ['approval', 'Waiting for approval', (r) => r.status === 'pending' || req(r), 'New bookings, cancellations and transfers to approve'],
      ['closed', 'Cancelled / transferred', (r) => ['cancelled', 'rejected', 'transferred'].includes(r.status), 'Kept on record'],
    ];
    const qf = (location.hash.split('?')[1] || '').match(/f=(\w+)/);
    // opens on All bookings; a filter is a click away (and the To-Do and dashboard links open one directly)
    let f = (qf && qf[1]) || 'bookings';
    if (f === 'all') f = 'bookings';
    if (!SETS.some(([k]) => k === f)) f = 'bookings';
    const cur = SETS.find(([k]) => k === f);
    // one person's own list (from their Today task): flats given to them, else their wing's flats
    const qw = (location.hash.split('?')[1] || '').match(/who=(\d+)/);
    const T = qw ? await api('/api/comms?status=1').catch(() => null) : null;
    const whoId = qw ? +qw[1] : null, myWings = whoId && T && T.teams ? Object.keys(T.teams).filter((w) => (T.teams[w] || []).map(Number).includes(whoId)) : [];
    const mine = (r) => !whoId || (r.crm_user_id ? r.crm_user_id === whoId : myWings.includes(r.building));
    const list = rows.filter(cur[2]).filter(mine).sort((a, b) => (f === 'bookings' || f === 'closed' || f === 'approval' ? a.unit_no.localeCompare(b.unit_no, 'en', { numeric: true }) : toNum(b.overdue) - toNum(a.overdue)));
    const todo = (r) => r.status === 'pending' ? '<span class="pill">needs approval</span>' : r.cancel_requested_at && r.status === 'active' ? '<span class="pill bad">cancel requested</span>' : r.transfer_requested_at && r.status === 'active' ? '<span class="pill warn">transfer requested</span>'
      : r.status !== 'active' ? `<span class="pill grey">${esc(r.status)}</span>` : f === 'regpending' && r.reg_next ? `<span class="pill warn">next: ${esc(r.reg_next)}</span>` : r.def ? '<span class="pill bad">defaulter</span>' : r.f && r.f.broken ? '<span class="pill bad">promise broken</span>' : r.f && r.f.due ? '<span class="pill warn">call today</span>' : toNum(r.overdue) > 0 ? '<span class="pill warn">overdue</span>' : '<span class="pill good">on track</span>';
    const live = rows.filter((r) => r.status === 'active'), sumOf = (k) => live.reduce((a, r) => a + toNum(r[k]), 0);
    // money columns for logins that see the ledger (Sales sees the flats, not the money)
    const money = can('ledger.view') || rows.some((r) => r.credit_av != null);
    const pctPaid = (r) => { const av = toNum(r.agreement_value); return av > 0 ? (Math.round(toNum(r.credit_av) / av * 1000) / 10) + '%' : '—'; };
    const devHead = qt === 'developer' ? `<div class="panel"><div class="grid4">
        <div><div class="muted small">Flats sold</div><b>${live.length}</b></div><div><div class="muted small">Agreement value</div><b>${inr(sumOf('agreement_value'))}</b></div>
        <div><div class="muted small">Collected (incl. TDS)</div><b>${inr(sumOf('credit_av'))}</b></div><div><div class="muted small">Balance due now / overdue</div><b>${inr(sumOf('outstanding'))}</b> / <b class="${sumOf('overdue') > 0 ? 'bad-t' : ''}">${inr(sumOf('overdue'))}</b></div>
      </div><p class="small muted" style="margin:8px 0 0">Our own sales only. The contractor's flats are under <a href="#/flats?t=contractor">Contractor's bookings</a>.</p></div>` : '';
    $('#page').innerHTML = `<div class="page-head"><div>${qt ? `<p class="crumbs"><a href="#/flats">Flats &amp; buyers</a> › ${qt === 'developer' ? 'Developer’s bookings' : ''}</p>` : ''}<h1>${qt === 'developer' ? 'Developer’s bookings' : 'Flats &amp; buyers'}</h1><p class="muted">Every flat and buyer in one list. Open a flat to see and do everything for it: payments, calls, messages, documents and history.</p></div>
      ${can('booking.create') ? '<div class="actions" style="margin:0"><a class="btn" href="#/units">+ Book a flat</a></div>' : ''}</div>
      ${devHead}<div class="chips">${SETS.map(([k, l, fn, hint]) => { const n = rows.filter(fn).filter(mine).length; return `<button type="button" class="chip ${k === f ? 'on' : ''} ${['call', 'broken'].includes(k) && n ? 'hot' : ''}" data-f="${k}" title="${esc(hint)}">${l} <b>${n}</b></button>`; }).join('')}</div>
      <div class="panel table-wrap"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><input class="search" id="q" placeholder="Search a flat number, buyer name or phone" autofocus style="flex:1;min-width:200px;margin:0">
      ${money ? '<button type="button" class="ghost small" id="flatsXl">Download (Excel)</button>' : ''}</div>
      <p class="small muted" style="margin:4px 0 10px">${esc(cur[3])} · ${list.length} flat${list.length === 1 ? '' : 's'}${whoId ? ` · <b>${esc(((T && T.crmUsers) || []).find((x) => x.id === whoId)?.name || 'one person')}'s list</b>${myWings.length ? ' (wing ' + myWings.join(', ') + ')' : ''} · <a href="#/flats?f=${f}">show everyone</a>` : ''}</p>
      <table class="flats"><tr><th>Flat</th><th>Buyer</th>${money ? '<th class="num">Agreement value</th><th class="num">Paid so far</th><th class="num">% paid</th><th class="num">Due now</th>' : ''}<th>Status</th>${money ? '<th class="num">Overdue</th>' : ''}<th>Last contact</th><th>Next call</th><th>Contact</th></tr>
      ${list.map((r) => `<tr class="click" data-b="${r.id}" data-s="${esc((r.unit_no + ' ' + (r.buyers || '') + ' ' + (r.f && r.f.mobile || '')).toLowerCase())}">
        <td><b>${esc(r.unit_no)}</b>${r.sample ? ' <span class="pill grey">sample</span>' : ''}</td><td>${esc(r.buyers || '')}</td>
        ${money ? `<td class="num">${inr(r.agreement_value)}</td><td class="num">${inr(r.credit_av)}</td><td class="num"><b>${pctPaid(r)}</b></td><td class="num ${toNum(r.outstanding) > 0 ? 'warn-t' : ''}">${toNum(r.outstanding) > 0 ? inr(r.outstanding) : '—'}</td>` : ''}
        <td>${todo(r)}</td>
        ${money ? `<td class="num ${toNum(r.overdue) > 0 ? 'bad-t' : ''}">${toNum(r.overdue) > 0 ? inr(r.overdue) : '—'}</td>` : ''}
        <td class="small">${r.f && r.f.count ? `${fmtD(r.f.last_at.slice(0, 10))} · ${esc(r.f.outcome || r.f.kind || '')}` : r.f ? '<span class="muted">never</span>' : ''}</td>
        <td class="small">${r.f && r.f.next_date ? fmtD(r.f.next_date) : ''}${r.f && r.f.promise_date ? `<br><span class="muted">promised ${fmtD(r.f.promise_date)}</span>` : ''}</td>
        <td class="small" style="white-space:nowrap">${r.f && r.f.mobile && r.f.wa ? `<a href="tel:+91${esc(r.f.mobile)}" data-stop>Call</a> · <a href="${esc(r.f.wa)}" target="_blank" rel="noopener" data-stop>WhatsApp</a>` : ''}</td></tr>`).join('') || `<tr><td colspan="${money ? 11 : 6}" class="muted">Nothing here.</td></tr>`}</table></div>`;
    // the list as it stands (chip and search) to Excel, with the money columns
    const xl = $('#flatsXl'); if (xl) xl.onclick = () => {
      const q = ($('#q').value || '').toLowerCase().trim();
      const shown = list.filter((r) => !q || (r.unit_no + ' ' + (r.buyers || '') + ' ' + (r.f && r.f.mobile || '')).toLowerCase().includes(q));
      const plain = (h) => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent.trim(); };
      const cell = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const head = ['Flat', 'Buyer', 'Agreement value', 'Paid so far (incl. TDS)', '% paid', 'Due now', 'Overdue', 'Balance of agreement value', 'Status', 'Last contact', 'Next call', 'Mobile'];
      const lines = shown.map((r) => { const av = toNum(r.agreement_value), pd = toNum(r.credit_av);
        return [r.unit_no, r.buyers || '', av, pd, av > 0 ? (Math.round(pd / av * 1000) / 10) + '%' : '', toNum(r.outstanding), toNum(r.overdue), Math.max(0, Math.round((av - pd) * 100) / 100), plain(todo(r)),
          r.f && r.f.last_at ? String(r.f.last_at).slice(0, 10) : '', r.f && r.f.next_date ? String(r.f.next_date).slice(0, 10) : '', r.f && r.f.mobile || ''].map(cell).join(','); });
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + [head.map(cell).join(','), ...lines].join('\r\n')], { type: 'text/csv' }));
      a.download = `flats-and-buyers-${f}-${todayIso()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
    document.querySelectorAll('.chip[data-f]').forEach((x) => (x.onclick = () => { const qs = [x.dataset.f !== 'bookings' && 'f=' + x.dataset.f, qt && 't=' + qt, whoId && 'who=' + whoId].filter(Boolean).join('&'); history.replaceState(null, '', '#/flats' + (qs ? '?' + qs : '')); flats(); }));
    document.querySelectorAll('tr[data-b]').forEach((tr) => (tr.onclick = (e) => { if (e.target.closest('[data-stop]')) return; go(`#/booking/${tr.dataset.b}`); }));
    $('#q').oninput = (e) => { const q = e.target.value.toLowerCase().trim(); document.querySelectorAll('tr[data-s]').forEach((tr) => (tr.style.display = tr.dataset.s.includes(q) ? '' : 'none')); };
  }

  // Contractor's bookings: flats given to the contractor at a flat rate, adjusted against the construction bills.
  // Nothing is demanded from these buyers; "adjusted" is what Accounts have set off against the contractor's bills.
  function contractorFlats(all) {
    const rows = all.filter((r) => r.status === 'active').sort((a, b) => a.unit_no.localeCompare(b.unit_no, 'en', { numeric: true }));
    const sum = (arr, k) => arr.reduce((a, r) => a + toNum(r[k]), 0);
    const resold = (r) => !String(r.buyers || '').toLowerCase().includes(String(r.contractor_name || '~').toLowerCase().split(' ')[0]);
    const tf = ((location.hash.split('?')[1] || '').match(/f=(resold|held)/) || [])[1] || 'all';
    const list = rows.filter((r) => tf === 'all' || (tf === 'resold' ? resold(r) : !resold(r)));
    const value = sum(rows, 'agreement_value'), adj = sum(rows, 'credit_av'), area = sum(rows, 'carpet_sqft');
    const rates = [...new Set(rows.map((r) => toNum(r.contractor_rate)).filter(Boolean))], who = [...new Set(rows.map((r) => r.contractor_name).filter(Boolean))];
    $('#page').innerHTML = `<div class="page-head"><div><p class="crumbs"><a href="#/flats">Flats &amp; buyers</a> › Contractor’s bookings</p><h1>Contractor’s bookings</h1>
      <p class="muted">Flats given to ${esc(who.join(', ') || 'the contractor')}${rates.length ? ` at ${rates.map((x) => inr(x)).join(' / ')} a sq ft (carpet)` : ''}, adjusted against the construction bills. Nothing is demanded from these buyers and no receipt or reminder goes to them.</p></div></div>
      <div class="panel"><div class="grid4">
        <div><div class="muted small">Flats</div><b>${rows.length}</b> <span class="small muted">· ${rows.filter(resold).length} resold, ${rows.filter((r) => !resold(r)).length} with the contractor</span></div>
        <div><div class="muted small">Carpet area</div><b>${Math.round(area).toLocaleString('en-IN')} sq ft</b></div>
        <div><div class="muted small">Value of the flats</div><b>${inr(value)}</b></div>
        <div><div class="muted small">Adjusted against bills / balance</div><b>${inr(adj)}</b> / <b class="${value - adj > 1 ? 'warn-t' : ''}">${inr(value - adj)}</b></div>
      </div></div>
      <div class="chips">${[['all', 'All', rows.length], ['resold', 'Resold by the contractor', rows.filter(resold).length], ['held', 'With the contractor', rows.filter((r) => !resold(r)).length]].map(([k, l, n]) => `<button type="button" class="chip ${k === tf ? 'on' : ''}" data-cf="${k}">${l} <b>${n}</b></button>`).join('')}</div>
      <div class="panel table-wrap"><input class="search" id="q" placeholder="Search a flat number or buyer name">
      <table class="flats"><tr><th>Flat</th><th>Held by</th><th class="num">Carpet sq ft</th><th class="num">Rate</th><th class="num">Value</th><th class="num">Adjusted</th><th class="num">Balance</th><th>Registered</th></tr>
      ${list.map((r) => `<tr class="click" data-b="${r.id}" data-s="${esc((r.unit_no + ' ' + (r.buyers || '')).toLowerCase())}"><td><b>${esc(r.unit_no)}</b></td>
        <td>${esc(r.buyers || '')} ${resold(r) ? '<span class="pill">resold</span>' : '<span class="pill grey">contractor</span>'}</td><td class="num">${toNum(r.carpet_sqft) || ''}</td><td class="num">${inr(r.contractor_rate)}</td>
        <td class="num">${inr(r.agreement_value)}</td><td class="num">${inr(r.credit_av)}</td><td class="num">${inr(toNum(r.agreement_value) - toNum(r.credit_av))}</td><td class="small">${r.registration_date ? fmtD(String(r.registration_date).slice(0, 10)) : '<span class="muted">not yet</span>'}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No contractor’s flats in this project.</td></tr>'}
      ${list.length ? `<tr><th>Total</th><th></th><th class="num">${Math.round(sum(list, 'carpet_sqft')).toLocaleString('en-IN')}</th><th></th><th class="num">${inr(sum(list, 'agreement_value'))}</th><th class="num">${inr(sum(list, 'credit_av'))}</th><th class="num">${inr(sum(list, 'agreement_value') - sum(list, 'credit_av'))}</th><th></th></tr>` : ''}</table></div>`;
    document.querySelectorAll('.chip[data-cf]').forEach((x) => (x.onclick = () => { history.replaceState(null, '', '#/flats?t=contractor' + (x.dataset.cf === 'all' ? '' : '&f=' + x.dataset.cf)); flats(); }));
    document.querySelectorAll('tr[data-b]').forEach((tr) => (tr.onclick = () => go(`#/booking/${tr.dataset.b}`)));
    $('#q').oninput = (e) => { const q = e.target.value.toLowerCase().trim(); document.querySelectorAll('tr[data-s]').forEach((tr) => (tr.style.display = tr.dataset.s.includes(q) ? '' : 'none')); };
  }

  async function bookings() {
    if (!proj) return noProject();
    const d = await api(`/api/bookings?project=${proj}`);
    const tab = store.get('erp_btab') || 'pending';
    const sets = {
      pending: d.rows.filter((r) => r.status === 'pending'),
      cancel: d.rows.filter((r) => r.status === 'active' && (r.cancel_requested_at || r.transfer_requested_at)),
      active: d.rows.filter((r) => r.status === 'active'),
      closed: d.rows.filter((r) => ['cancelled', 'rejected', 'transferred'].includes(r.status)),
    };
    const labels = { pending: 'Waiting for approval', cancel: 'Cancellation / transfer requests', active: 'Active', closed: 'Cancelled / transferred / rejected' };
    const rows = sets[tab] || sets.active;
    $('#page').innerHTML = `<div class="page-head"><div><h1>Bookings</h1><p class="muted">New bookings wait for Head CRM approval; the person who entered one cannot approve it.</p></div>
      ${can('booking.create') ? '<div class="actions" style="margin:0"><button id="new">New booking</button></div>' : ''}</div>
      <div class="tabs">${Object.keys(labels).map((k) => `<button class="tab ${k === tab ? 'on' : ''}" data-t="${k}">${labels[k]} <span class="count">${sets[k].length}</span></button>`).join('')}</div>
      <div class="panel table-wrap"><input class="search" id="q" placeholder="Search unit or buyer"><table id="tbl"><tr><th>Unit</th><th>Buyer</th><th>Booked</th><th class="num">Agreement value</th><th class="num">Outstanding</th><th class="num">Overdue</th><th>Entered by</th><th></th></tr>
      ${rows.map((r) => `<tr class="click" data-b="${r.id}" data-s="${esc((r.unit_no + ' ' + (r.buyers || '')).toLowerCase())}"><td><b>${esc(r.unit_no)}</b>${r.sample ? ' <span class="pill grey">sample</span>' : ''}</td><td>${esc(r.buyers || '')}</td><td>${fmtD(r.booking_date)}</td>
        <td class="num">${inr(r.agreement_value)}</td><td class="num">${inr(r.outstanding)}</td><td class="num ${toNum(r.overdue) > 0 ? 'bad-t' : ''}">${inr(r.overdue)}</td><td>${esc(r.created_by_name || 'Import / sample')}</td>
        <td class="num">${r.status === 'pending' ? '<span class="pill">needs approval</span>' : r.cancel_requested_at && r.status === 'active' ? '<span class="pill bad">cancel requested</span>' : r.transfer_requested_at && r.status === 'active' ? '<span class="pill warn">transfer requested</span>' : r.status === 'transferred' ? '<span class="pill grey">transferred</span>' : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Nothing here.</td></tr>'}</table></div>`;
    document.querySelectorAll('.tab[data-t]').forEach((t) => (t.onclick = () => { store.set('erp_btab', t.dataset.t); bookings(); }));
    document.querySelectorAll('tr[data-b]').forEach((tr) => (tr.onclick = () => go(`#/booking/${tr.dataset.b}`)));
    $('#q').oninput = (e) => { const q = e.target.value.toLowerCase(); document.querySelectorAll('tr[data-s]').forEach((tr) => (tr.style.display = tr.dataset.s.includes(q) ? '' : 'none')); };
    if ($('#new')) $('#new').onclick = () => bookingForm(null);
  }

  // Channel partner firms for the booking form (pick one, or type a new firm's name).
  const cpFields = async (cur = {}) => {
    const L = await api(`/api/partners?project=${proj}&firms=1`).catch(() => ({ firms: [] }));
    return `<div class="row"><div><label>Channel partner firm</label><input name="cpName" list="cpfirms" value="${esc(cur.cp_name || '')}" placeholder="choose, or type a new firm"><datalist id="cpfirms">${L.firms.map((f) => `<option value="${esc(f.name)}" data-pct="${f.default_pct ?? ''}">`).join('')}</datalist></div>
      <div><label>Brokerage % of agreement value</label><input name="brokeragePct" inputmode="decimal" value="${cur.brokerage_pct != null ? toNum(cur.brokerage_pct) : ''}" placeholder="e.g. 2"><span class="small muted" id="brkAmt"></span></div></div>`;
  };
  const wireCp = (dl) => {
    const f = $('form', dl), out = $('#brkAmt', dl); if (!f || !out) return;
    const upd = () => { const av = toNum(f.agreementValue && f.agreementValue.value), p = toNum(f.brokeragePct.value); out.textContent = av && p ? `= ${inr(Math.round(av * p / 100))}` : ''; };
    f.cpName.addEventListener('change', () => { const o = [...dl.querySelectorAll('#cpfirms option')].find((x) => x.value === f.cpName.value); if (o && o.dataset.pct && !f.brokeragePct.value) f.brokeragePct.value = o.dataset.pct; upd(); });
    f.addEventListener('input', upd); upd();
  };

  async function bookingForm(unit) {
    let choices = [];
    const cpHtml = await cpFields();
    if (!unit) { const d = await api(`/api/units?project=${proj}`); choices = d.units.filter((u) => ['available', 'blocked'].includes(u.status) && !u.booking_id); }
    const applicant = (i) => `<fieldset class="appl"><legend>Applicant ${i}${i > 1 ? ' (optional)' : ''}</legend>
      <div class="row"><div><label>Full name</label><input name="a${i}_name" ${i === 1 ? 'required' : ''}></div><div><label>Mobile</label><input name="a${i}_phone"></div></div>
      <div class="row"><div><label>PAN</label><input name="a${i}_pan" placeholder="ABCDE1234F"></div><div><label>Aadhaar</label><input name="a${i}_aadhaar" placeholder="12 digits"></div></div>
      <div class="row"><div><label>Email</label><input name="a${i}_email" type="email"></div><div><label>Address</label><input name="a${i}_address"></div></div></fieldset>`;
    const dl = dialog(`<h2>New booking${unit ? ' for ' + esc(unit.unit_no) : ''}</h2>
      ${unit ? '' : `<label>Unit</label><select name="unitId" required><option value="">Choose an available unit</option>${choices.map((u) => `<option value="${u.id}">${esc(u.unit_no)} · ${esc(u.typology || '')} ${u.carpet_sqft ? toNum(u.carpet_sqft) + ' sq ft' : ''}</option>`).join('')}</select>`}
      <div class="row"><div><label>Booking date</label><input name="bookingDate" type="date" max="${todayIso()}" value="${todayIso()}" required></div><div><label>Agreement value (₹)</label><input name="agreementValue" inputmode="decimal" required placeholder="e.g. 9715000"></div></div>
      <div class="row"><div><label>GST rate %</label><input name="gstRate" value="5"></div><div><label>Parking</label><input name="parking" type="number" min="0" value="0"></div></div>
      <div class="row"><div><label>Funding</label><select name="funding"><option value="self">Self funding</option><option value="loan">Home loan</option></select></div><div><label>Loan bank</label><input name="loanBank"></div></div>
      <div class="row"><div><label>Source</label><select name="source"><option>Walk-in</option><option>Channel Partner</option><option>Reference</option><option>Digital</option><option>Other</option></select></div><div><label>Relationship manager</label><input name="rmName"></div></div>
      ${cpHtml}
      ${applicant(1)}<details><summary>Add a second or third applicant</summary>${applicant(2)}${applicant(3)}</details>`,
    async (x) => {
      const applicants = [1, 2, 3].map((i) => ({ name: x[`a${i}_name`], phone: x[`a${i}_phone`], pan: x[`a${i}_pan`], aadhaar: x[`a${i}_aadhaar`], email: x[`a${i}_email`], address: x[`a${i}_address`] })).filter((a) => a.name && a.name.trim());
      const r = await api('/api/bookings', { action: 'create', unitId: unit ? unit.id : x.unitId, bookingDate: x.bookingDate, agreementValue: x.agreementValue, gstRate: x.gstRate, parking: x.parking, funding: x.funding, loanBank: x.loanBank, source: x.source, cpName: x.cpName, brokeragePct: x.brokeragePct, rmName: x.rmName, applicants });
      toast('Booking saved. It now waits for Head CRM approval.');
      go(`#/booking/${r.id}`);
    });
    dl.classList.add('wide');
    wireCp(dl);
  }

  async function bookingPage(id) {
    const d = await api(`/api/bookings?id=${id}`);
    const b = d.booking, bal = d.balance || {};
    const demanded = new Map(d.demands.filter((x) => x.status === 'raised').map((x) => [x.stage_name, x]));
    // ---------- the flat file: one window for one flat and its buyer ----------
    // Everything about the flat is here: money, payments, calls, messages, documents and history. Other lists only link to it.
    const names = d.applicants.map((a) => a.name).join(' & ');
    const live = b.status === 'active';
    const primary = [], more = [];
    if (b.status === 'pending' && can('booking.approve')) primary.push('<button id="approve">Approve booking</button><button class="danger" id="reject">Reject</button>');
    if (live && b.cancel_requested_at && can('cancellation.approve')) primary.push('<button class="danger" id="cancelOk">Approve cancellation</button><button class="ghost" id="cancelNo">Keep the booking</button>');
    if (live && b.transfer_requested_at && can('booking.approve')) primary.push('<button id="trOk">Approve the transfer</button><button class="ghost" id="trNo">Reject the transfer</button>');
    if (live && can('demand.raise')) primary.push('<button id="logf">📞 Log a call</button>');
    if (live && can('receipt.enter')) primary.push('<button id="receipt">₹ Enter a receipt</button>');
    if (live && can('demand.raise')) primary.push('<button class="ghost" id="ffMail">✉ Email the buyer</button>');
    if (live && can('demand.raise')) primary.push('<button class="ghost" id="ffLetter">Demand letter</button>');
    if (live && can('ledger.view')) more.push(`<a href="#/statement/${b.id}">Statement of account (print)</a>`);
    if (live && !b.registration_date && can('booking.create')) more.push('<button id="register">Record agreement and registration</button>');
    if (['active', 'pending'].includes(b.status) && can('buyer.kyc')) more.push('<button id="editContacts2">Edit buyer contact details</button>');
    if (['active', 'pending'].includes(b.status) && can('booking.approve')) more.push('<button id="editBk" title="Only Head CRM can change a booking; every change is kept in the audit log">Edit booking or buyer details</button>');
    if (live && !b.cancel_requested_at && !b.transfer_requested_at && can('booking.create')) more.push('<button id="trReq">Transfer to another flat</button>', '<button id="cancelReq" class="bad-t">Request cancellation</button>');
    const statusPill = { pending: '<span class="pill">waiting for approval</span>', active: '<span class="pill good">active</span>', cancelled: '<span class="pill bad">cancelled</span>', rejected: '<span class="pill bad">rejected</span>', transferred: '<span class="pill grey">transferred</span>' }[b.status] || '';
    const tel = (p) => String(p || '').replace(/\D/g, '').slice(-10);
    const contact = (a) => { const m = tel(a.phone), ok = /^[6-9]\d{9}$/.test(m);
      return `<div class="ff-person"><b>${esc(a.name)}</b><span class="ff-icons">${ok ? `<a class="ic ic-call" href="tel:+91${m}" title="Call ${esc(m)}" aria-label="Call ${esc(m)}">${IC.call}</a><a class="ic ic-wa" href="https://wa.me/91${m}" target="_blank" rel="noopener" title="WhatsApp ${esc(m)}" aria-label="WhatsApp ${esc(m)}">${IC.wa}</a>` : a.phone ? `<span class="small muted">${esc(a.phone)}</span>` : (can('buyer.kyc') && ['active', 'pending'].includes(b.status) ? '<button type="button" class="linkish small addMob">+ add mobile</button>' : '<span class="small muted">no mobile</span>')}${a.email && a.email !== '(hidden)' ? `<a class="ic ic-mail" href="mailto:${esc(a.email)}" title="Email ${esc(a.email)}" aria-label="Email ${esc(a.email)}">${IC.mail}</a>` : ''}</span></div>`; };
    const TABS = [['overview', 'Overview'], ['payments', 'Payments'], ['calls', 'Calls & follow-ups'], ['messages', 'Messages'], ['documents', 'Documents'], ['history', 'History']];
    const qTab = (location.hash.split('?')[1] || '').match(/tab=(\w+)/);
    let tab = qTab && TABS.some(([k]) => k === qTab[1]) ? qTab[1] : 'overview';
    const docBtns = [`<a class="btn ghost small" target="_blank" rel="noopener" href="/api/docs?booking=${b.id}&doc=costsheet">Cost sheet</a>`];
    if (can('buyer.kyc')) docBtns.push(`<a class="btn ghost small" target="_blank" rel="noopener" href="/api/docs?booking=${b.id}&doc=allotment">Allotment letter</a>`, `<a class="btn ghost small" target="_blank" rel="noopener" href="/api/docs?booking=${b.id}&doc=form">Booking form</a>`);
    if (can('ledger.view') && live) docBtns.push(`<a class="btn ghost small" href="#/statement/${b.id}">Statement of account</a>`);
    if (can('buyer.kyc') && live) docBtns.push(`<button class="ghost small" id="welcome">Welcome email${b.welcome_sent_at ? ' (sent ' + fmtD(b.welcome_sent_at.slice(0, 10)) + ')' : ''}</button>`);
    const notes = [
      b.transfer_requested_at && live && d.transfer ? `Transfer to <b>${esc(d.transfer.to_unit)}</b> requested on ${fmtD(String(b.transfer_requested_at).slice(0, 10))}${d.transfer.requested_by ? ' by ' + esc(d.transfer.requested_by) : ''}: new agreement value ${inr(b.transfer_av)}, from ${fmtD(String(b.transfer_date || '').slice(0, 10))}. ${b.transfer_move_receipts ? 'The receipts move to the new flat.' : 'The receipts stay here; Accounts moves them.'} Reason: ${esc(b.transfer_reason || '')}. Waiting for Head CRM.` : '',
      b.status === 'transferred' && d.transfer ? `This booking was transferred to <a href="#/booking/${b.transferred_to}"><b>${esc(d.transfer.to_booking_unit || 'the new flat')}</b></a> on ${fmtD(String(b.cancelled_at || '').slice(0, 10))}. It stays here on record; the receipts are on the new booking.` : '',
      b.transferred_from && d.transfer ? `Transferred from <a href="#/booking/${b.transferred_from}">${esc(d.transfer.from_unit || 'the earlier flat')}</a>. Receipts marked "moved" came across with the buyer.` : '',
      b.cancel_requested_at && live ? `Cancellation requested on ${fmtD(b.cancel_requested_at)}${b.cancel_date ? ', cancelling from ' + fmtD(String(b.cancel_date).slice(0, 10)) : ''}${toNum(b.cancel_charges) ? ', cancellation charges ' + inr(b.cancel_charges) : ''}: ${esc(b.cancel_reason)}. Waiting for Management.` : '',
      b.status === 'pending' ? 'This booking is waiting for Head CRM approval. The person who entered it cannot approve it.' : '',
      d.earlier && d.earlier.length ? `Earlier on this flat: ${d.earlier.map((e) => `<a href="#/booking/${e.id}">${esc(e.buyers || 'buyer')}</a> (cancelled ${fmtD(String(e.cancel_date || e.cancelled_at || '').slice(0, 10))}${e.refund_status ? ', refund ' + esc(e.refund_status) : ''})`).join('; ')}.` : '',
    ].filter(Boolean);
    const cancelBox = b.status === 'cancelled' ? (() => { const c = d.cancellation || {}; const paid = toNum(c.refund_rtgs) + toNum(c.refund_white); const due = c.refund_due != null ? toNum(c.refund_due) : toNum(c.received);
      return `<div class="panel cancel-box"><h2>Cancelled booking · kept on record</h2>
        <p class="muted">This booking was cancelled${c.cancel_date ? ' on ' + fmtD(String(c.cancel_date).slice(0, 10)) : b.cancelled_at ? ' on ' + fmtD(String(b.cancelled_at).slice(0, 10)) : ''}${c.cancelled_by_name ? ', approved by ' + esc(c.cancelled_by_name) : ''}. Reason: ${esc(b.cancel_reason || '—')}. The buyer, their receipts and the refund stay here and in Accounts → Cancelled flats, so the CRM and the books agree.</p>
        <div class="kpis">${kpi(inr(c.received), 'received from this buyer')}${kpi(inr(c.deduction), 'cancellation charges')}${kpi(inr(due), 'refund due')}${kpi(inr(paid), 'refunded so far')}${kpi(esc(c.refund_status || 'Pending'), 'refund status (Accounts)', /^(done|nothing)/i.test(c.refund_status || '') ? '' : 'bad')}</div>
        <p class="small" style="margin-top:10px">${d.current ? `The flat is now booked to <a href="#/booking/${d.current.id}">${esc(d.current.buyers || 'a new buyer')}</a>${d.current.status === 'pending' ? ' (waiting for approval)' : ''}.` : `The flat ${esc(d.unit.unit_no)} is free to book again.${can('booking.create') ? ' <button class="small" id="rebook">Book this flat for a new buyer</button>' : ''}`}</p></div>`; })() : '';
    const nextDue = d.demands.filter((x) => x.status === 'raised' && !x.opening).map((x) => x.due_date).filter(Boolean).sort().pop();
    const ACT = { approve: 'Approved', reject: 'Rejected', create: 'Entered', edit: 'Edited', cancel: 'Cancelled', 'cancel-request': 'Cancellation requested', 'cancel-approve': 'Cancellation approved', register: 'Registration recorded', 'bank-linked': 'Found in the bank', bounce: 'Cheque returned', deposited: 'Deposited', received: 'Received by Accounts', handed: 'Handed to Accounts', 'receipt-email': 'Receipt emailed to the buyer', 'receipt-no': 'Receipt numbered', 'transfer-request': 'Transfer requested', 'transfer-approve': 'Transfer approved', 'transfer-reject': 'Transfer rejected', dates: 'Dates changed', welcome: 'Welcome email sent', raise: 'Raised', update: 'Updated' };
    $('#page').innerHTML = `<p class="crumbs"><a href="#/flats">Flats &amp; buyers</a> › ${esc(d.unit.unit_no)}</p>
      <div class="panel ff-head">
        <div class="ff-id"><h1>${esc(d.unit.unit_no)} <span class="ff-names">${esc(names)}</span> ${statusPill}${b.sample ? ' <span class="pill grey">sample</span>' : ''}</h1>
          <p class="muted">${esc(d.unit.building)} · floor ${d.unit.floor ?? '—'} · ${esc(d.unit.typology || '')} ${d.unit.carpet_sqft ? toNum(d.unit.carpet_sqft) + ' sq ft' : ''} · booked ${fmtD(b.booking_date)}${b.rm_name ? ' · RM ' + esc(b.rm_name) : ''}</p>
          <div class="ff-people">${d.applicants.map(contact).join('')}</div></div>
        <div class="ff-money">${kpi(inr(b.agreement_value), 'agreement value')}${kpi(inr(bal.received_av ?? (toNum(bal.credit_av) - toNum(bal.received_tds))), 'AV received')}${kpi(inr(bal.received_tds), 'TDS received')}${kpi(inr(bal.received_gst), 'GST received')}${(() => {
          // SDR (stamp duty, registration, legal & documentation) and the total, as the flat's ledger in Tally shows them (23 Dec 2026)
          const ok = (d.receipts || []).filter((r) => r.status === 'approved');
          const sdr = ok.reduce((a, r) => a + ['stamp_duty', 'registration', 'other'].reduce((x, h) => x + toNum((r.splits || {})[h]), 0), 0);
          const tot = ok.reduce((a, r) => a + toNum(r.amount), 0);
          return kpi(inr(sdr), 'SDR received') + kpi(inr(tot), 'total received');
        })()}${kpi(inr(bal.outstanding), 'balance due')}${kpi(inr(bal.overdue), 'overdue', toNum(bal.overdue) > 0 ? 'bad' : '')}${kpi(inr(bal.gst_outstanding), 'GST due')}${kpi(nextDue ? fmtD(nextDue) : '—', 'last demand due')}</div>
      </div>
      ${notes.map((n) => `<div class="note" style="margin-bottom:12px">${n}</div>`).join('')}
      ${(() => {
        // TDS (1% under 194-IA when the agreement value is ₹50 lakh or more) for CRM to follow up (Rafi Sir, 25 Dec 2026):
        // due on what the buyer has paid so far, what the TDS Tracker shows deposited on the portal, and the balance
        if (b.status !== 'active') return '';
        const av = toNum(b.agreement_value); if (!av) return '';
        if (av < 5000000) return `<div class="panel" style="padding:10px 14px"><b>TDS</b> <span class="small muted">Agreement value under ₹50 lakh: no TDS is due on this flat.</span></div>`;
        const paid = toNum(bal.credit_av), dueFull = Math.round(av * 0.01), dueNow = Math.round(paid * 0.01);
        const portal = toNum((d.tdsTracker || {}).amount), crmTds = toNum(bal.received_tds), left = Math.round(dueNow - portal);
        return `<div class="panel" style="padding:10px 14px"><b>TDS</b> <span class="small muted">1% of what the buyer pays, deposited by the buyer on the income-tax portal</span>
          <div class="kpis" style="margin-top:6px">${kpi(inr(dueFull), 'TDS on the full agreement value')}${kpi(inr(paid), 'paid so far against the AV')}${kpi(inr(dueNow), 'TDS due on that (1%)')}${kpi(inr(portal), 'TDS received on the portal' + ((d.tdsTracker || {}).n ? ` (${d.tdsTracker.n})` : ''))}${kpi(inr(Math.max(left, 0)), left > 0 ? 'TDS still to follow up' : 'TDS balance', left > 100 ? 'warn' : '')}</div>
          ${crmTds && Math.abs(crmTds - portal) > 100 ? `<p class="small muted" style="margin:4px 0 0">CRM receipts show ₹${Math.round(crmTds).toLocaleString('en-IN')} as TDS; the TDS Tracker shows ₹${Math.round(portal).toLocaleString('en-IN')}. Accounts update the tracker from the portal.</p>` : ''}</div>`;
      })()}
      <div id="ffVerify"></div>
      ${cancelBox}
      ${primary.length || more.length ? `<div class="ff-actions">${primary.join('')}${more.length ? `<details class="ff-more"><summary class="btn ghost">More ▾</summary><div class="ff-menu">${more.join('')}</div></details>` : ''}</div>` : ''}
      <nav class="ff-tabs ff-jump" aria-label="Jump to">${TABS.map(([k, l]) => `<button type="button" data-ff="${k}" aria-current="${k === tab}" aria-selected="${k === tab}">${l}<span class="ff-n" id="ffn-${k}"></span></button>`).join('')}</nav>
      <section class="ff-pane" data-pane="overview">
        <div class="panel" id="ffNext"><h2>Where this buyer stands</h2><p class="muted small">Loading…</p></div>
        ${d.regSteps && b.status === 'active' ? (() => { const nx = d.regSteps.find((x) => !x.done); return `<div class="panel"><h2>Registration ${nx ? `<span class="pill warn" style="margin-left:6px">next: ${esc(nx.label)}</span>` : '<span class="pill good" style="margin-left:6px">registered</span>'}</h2>
          <ol class="regsteps">${d.regSteps.map((x) => `<li class="${x.done ? 'done' : x === nx ? 'next' : ''}"><span class="rs-dot">${x.done ? '✓' : ''}</span><div><b>${esc(x.label)}</b>${x.at && x.key !== 'papers' ? ' · ' + fmtD(String(x.at).slice(0, 10)) : ''}${x.key === 'papers' && x.done && x.at ? `<span class="small muted"> · ticked ${fmtD(String(x.at).slice(0, 10))}${d.regPapersBy ? ' by ' + esc(d.regPapersBy) : ''}</span>` : ''}
            <div class="small muted">${esc(x.how)}</div>${x.manual && live && anyOf('booking.create', 'demand.raise') && !b.registration_date ? `<button class="ghost small" id="regPapers" data-on="${x.done ? 0 : 1}" style="margin-top:4px">${x.done ? 'Untick' : 'Tick: papers are ready'}</button>` : ''}${x.key === 'appointment' && b.registration_appointment && !b.registration_date && live && anyOf('booking.create', 'demand.raise') ? `<button class="ghost small" id="regWa" style="margin-top:4px">WhatsApp the appointment to the buyer</button>` : ''}</div></li>`).join('')}</ol></div>`; })() : ''}
        <div class="two">
          <div class="panel"><h2>Booking</h2><table class="kv">
            <tr><th>Booking date</th><td>${fmtD(b.booking_date)}</td></tr><tr><th>Agreement / registration</th><td>${fmtD(b.agreement_date)} / ${fmtD(b.registration_date)}</td></tr>
            <tr><th>GST rate</th><td>${toNum(b.gst_rate)}%</td></tr><tr><th>Stamp duty / registration fee</th><td>${b.stamp_duty ? inr(b.stamp_duty) : '—'} / ${b.registration_fee ? inr(b.registration_fee) : '—'}</td></tr>
            <tr><th>Funding</th><td>${esc(b.funding === 'loan' ? 'Home loan · ' + (b.loan_bank || '') : b.funding === 'self' ? 'Self' : '—')}</td></tr><tr><th>Parking</th><td>${b.parking}</td></tr>
            <tr><th>Source / CP</th><td>${esc(b.source || '')}${b.cp_id ? ` · <a href="#/cp/${b.cp_id}">${esc(b.cp_name || 'partner')}</a>` : b.cp_name ? ' · ' + esc(b.cp_name) : ''}${!b.source && !b.cp_name ? '—' : ''}</td></tr><tr><th>Brokerage</th><td>${b.brokerage ? inr(b.brokerage) + (b.brokerage_pct != null ? ` (${toNum(b.brokerage_pct)}%)` : '') : '—'}</td></tr></table>
            <h2 style="margin-top:16px">Dates &amp; status ${live && anyOf('booking.create', 'demand.raise') ? '<button class="ghost small" id="editDates" style="float:right">Edit</button>' : ''}</h2><table class="kv">
            <tr><th>Booking form received</th><td>${fmtD(b.booking_form_date)}</td></tr><tr><th>Registration status</th><td>${esc(b.registration_status || (b.registration_date ? 'Done' : '—'))}</td></tr>
            <tr><th>Registration appointment</th><td>${fmtD(b.registration_appointment)}</td></tr><tr><th>Bank NOC</th><td>${fmtD(b.bank_noc_date)}</td></tr>
            <tr><th>Possession</th><td>${fmtD(b.possession_date)}</td></tr><tr><th>Follow-up tag</th><td>${esc(b.crm_status || '—')}</td></tr></table></div>
          <div class="panel"><h2>Buyers</h2>${d.applicants.map((a) => `<p><b>${esc(a.name)}</b><br><span class="muted">PAN ${esc(a.pan || '—')} · Aadhaar ${esc(a.aadhaar || '—')}<br>${esc(a.phone || '')} ${esc(a.email || '')}<br>${esc(a.address || '')}</span></p>`).join('')}
            ${can('buyer.kyc') && ['active', 'pending'].includes(b.status) ? '<button class="ghost small" id="editContacts">Edit mobile, email, Aadhaar, PAN</button>' : ''}
            ${can('buyer.name') && ['active', 'pending'].includes(b.status) ? ' <button class="ghost small" id="editNames">Edit name</button>' : ''}
            ${can('booking.approve') ? '' : '<p class="small muted">A change of name or applicant goes to Head CRM (Edit booking).</p>'}</div>
        </div>
      </section>
      <section class="ff-pane" data-pane="payments"><h2 class="ff-sec">Payments</h2>
        <div class="panel"><h2>Receipts ${live && can('receipt.enter') ? '<button class="small" id="receipt2" style="float:right">Enter a receipt</button>' : ''}</h2>
          ${d.receipts.some((r) => ['pending', 'approved'].includes(r.status)) ? `<p class="small" style="margin:0 0 8px"><a class="btn ghost small" target="_blank" rel="noopener" href="/api/receipts?pdfAll=${b.id}">Download all receipts (one PDF)</a> <a class="btn ghost small" target="_blank" rel="noopener" href="/api/receipts?pdfAll=${b.id}&letter=1" title="Every receipt, then the latest demand letter with the architect's certificate: for the bank">For the bank: receipts + latest demand letter</a></p>` : ''}<div class="table-wrap"><table><tr><th>Date</th><th>Bank / instrument</th><th class="num">Amount</th><th>Split</th><th>Status</th><th>Cheque</th><th></th></tr>
          ${d.receipts.map((r) => `<tr><td>${fmtD(r.received_on)}</td><td>${esc([r.bank, r.instrument_no].filter(Boolean).join(' · ') || r.mode)}</td><td class="num">${inr(r.amount, 2)}</td>
            <td class="small">${Object.entries(r.splits).map(([h, v]) => `${HEAD[h] || h} ${inr(v, 2)}`).join(' · ')}</td><td>${rStatus(r)}</td><td class="small">${r.opening ? '' : chequeCell(r)}</td>
            <td>${['pending', 'approved'].includes(r.status) ? `<button class="ghost small" data-doc="${r.id}">Receipt</button> <a class="btn ghost small" target="_blank" rel="noopener" href="/api/receipts?pdf=${r.id}">Download</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No receipts yet.</td></tr>'}</table></div></div>
        <div class="panel"><h2>Payment plan</h2><div class="table-wrap"><table><tr><th class="num">#</th><th>Stage</th><th class="num">%</th><th class="num">Amount</th><th>Demanded on</th><th>Due</th></tr>
          ${d.plan.map((s) => { const x = demanded.get(s.name); return `<tr class="${x ? '' : 'dim'}"><td class="num">${s.seq}</td><td>${esc(s.name)}</td><td class="num">${toNum(s.pct)}%</td><td class="num">${inr(toNum(b.agreement_value) * toNum(s.pct) / 100)}</td><td>${x ? fmtD(x.demand_date) : 'not yet'}</td><td>${x ? fmtD(x.due_date) : ''}</td></tr>`; }).join('')}</table></div></div>
        ${can('ledger.view') ? `<div class="panel" id="ffLedger"><h2>Ledger <a class="btn ghost small" style="float:right" href="#/statement/${b.id}">Print statement</a></h2><p class="muted small">Loading…</p></div>` : ''}
      </section>
      <section class="ff-pane" data-pane="calls"><h2 class="ff-sec">Calls &amp; follow-ups</h2><div class="panel" id="ffCalls"><h2>Calls &amp; follow-ups</h2><p class="muted small">${can('ledger.view') ? 'Loading…' : 'Not on your login.'}</p></div></section>
      <section class="ff-pane" data-pane="messages"><h2 class="ff-sec">Messages</h2>
        ${can('ledger.view') ? '<div class="panel" id="ccomm"><h2>Communication</h2><p class="muted small">Loading…</p></div>' : ''}
        <div class="panel" id="ffChat"><h2>Dream Chat about this flat</h2><p class="muted small">Loading…</p></div>
      </section>
      <section class="ff-pane" data-pane="documents"><h2 class="ff-sec">Documents</h2>
        <div class="panel"><h2>Letters and forms from the ERP</h2><div class="actions" style="margin:0">${docBtns.join('')}</div></div>
        ${can('buyer.kyc') ? '<div class="panel" id="cdocs"><h2>Customer documents</h2><p class="muted small">Loading…</p></div>' : ''}
      </section>
      <section class="ff-pane" data-pane="history"><h2 class="ff-sec">History</h2><div class="panel"><h2>History</h2><p class="small muted">Every change on this booking, its receipts and demands, newest first.</p><div class="table-wrap"><table><tr><th>When</th><th>What</th><th>Note</th><th>By</th></tr>
        ${(d.history || []).map((h) => `<tr><td class="small">${fmtDate(h.at)}</td><td>${esc((h.entity === 'booking' ? '' : h.entity === 'receipt' ? 'Receipt: ' : 'Demand: ') + (ACT[h.action] || h.action))}</td><td class="small">${esc(h.note || '')}</td><td class="small">${esc(h.user_name || 'ERP')}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Nothing recorded yet.</td></tr>'}</table></div></div></section>`;
    // Everything about the flat is on this one page, section under section; the buttons jump to a section.
    const mark = (k) => document.querySelectorAll('[data-ff]').forEach((x) => { x.setAttribute('aria-selected', x.dataset.ff === k); x.setAttribute('aria-current', x.dataset.ff === k); });
    const showTab = (k, quiet) => { tab = k; mark(k);
      const el = document.querySelector(`.ff-pane[data-pane="${k}"]`);
      if (el && !quiet) el.scrollIntoView({ behavior: k === 'overview' ? 'auto' : 'smooth', block: 'start' });
      history.replaceState(null, '', `#/booking/${b.id}${k === 'overview' ? '' : '?tab=' + k}`); };
    document.querySelectorAll('[data-ff]').forEach((x) => (x.onclick = () => showTab(x.dataset.ff)));
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting && location.hash.startsWith('#/booking/' + b.id)) mark(e.target.dataset.pane); }, { rootMargin: '-120px 0px -65% 0px' });
      document.querySelectorAll('.ff-pane').forEach((x) => io.observe(x));
    }
    const mm = $('.ff-more'); if (mm) { document.addEventListener('click', (e) => { if (mm.open && !mm.contains(e.target)) mm.open = false; }); mm.querySelectorAll('.ff-menu > *').forEach((x) => x.addEventListener('click', () => (mm.open = false))); }
    if (tab !== 'overview') setTimeout(() => showTab(tab), 400); else mark('overview');
    const count = (k, n, hot) => { const el = $('#ffn-' + k); if (el && n) { el.textContent = n; el.classList.toggle('hot', !!hot); } };
    count('payments', d.receipts.length);
    count('history', (d.history || []).length);
    document.querySelectorAll('[data-doc]').forEach((x) => (x.onclick = () => receiptDocDialog(+x.dataset.doc)));
    document.querySelectorAll('[data-notrec]').forEach((x) => (x.onclick = () => dialog(`<h2>Payment not received</h2><p class="small">Use this when the buyer sent a UTR or screenshot but the money never reached our bank (for example a failed or returned NEFT). The receipt is not deleted: once Tejaswini (Head CRM) approves (or at once when she marks it herself), it stops counting in the buyer's payments and stays on record as "not received".</p><label>How do you know it was not received?</label><textarea name="reason" rows="3" placeholder="e.g. NEFT returned to the buyer; Accounts confirmed on 20 Dec, not on the bank statement"></textarea>`,
      async (y) => { const o = await api('/api/changes', { action: 'receipt-not-received', id: +x.dataset.notrec, reason: y.reason }); toast(o.done ? 'Marked not received: it no longer counts in the buyer\'s payments.' : 'Sent to Tejaswini for approval.'); receipts(); })));
    document.querySelectorAll('[data-proof]').forEach((x) => (x.onclick = () => {
      const r = d.rows.find((y) => y.id === +x.dataset.proof); if (!r) return;
      const dl = dialog(`<h2>Attach the payment proof · ${esc(r.unit_no || '')} · ${inr(r.amount, 2)}</h2><p class="small muted">The screenshot of the transfer, a photo of the cheque or DD, the signed cash receipt or the TDS challan. A PDF or a photo.</p>
        <input type="file" id="pxFile" accept="image/*,application/pdf" required><p class="small" id="pxMsg"></p>`, async () => {
        const file = $('#pxFile', dl).files[0]; if (!file) throw new Error('Choose the screenshot, photo or PDF.');
        $('#pxMsg', dl).textContent = 'Uploading…';
        const pages = (await filePages(file)).slice(0, 4);
        await api('/api/receipts', { action: 'proof', id: r.id, pages, name: file.name });
        toast('Proof attached.'); receipts();
      });
    }));
    document.querySelectorAll('[data-ref]').forEach((x) => (x.onclick = () => {
      const r = d.rows.find((y) => y.id === +x.dataset.ref); if (!r) return;
      const dt = String(r.received_on || '').slice(0, 10);
      dialog(`<h2>Bank, UTR / cheque no. and date · ${esc(r.unit_no || '')} · ${inr(r.amount, 2)}</h2><p class="small muted">The bank statement is checked again straight after; the change is kept in the audit log.</p>
        <label>Buyer's bank</label><input name="bank" value="${esc(r.bank || '')}"><label>UTR / cheque no.</label><input name="instrumentNo" value="${esc(r.instrument_no || '')}">
        ${r.status === 'pending' ? `<label>Date paid (as on the proof)</label><input type="date" name="receivedOn" value="${esc(dt)}">` : ''}`,
      async (y) => { const o = await api('/api/receipts', { action: 'edit-ref', id: r.id, bank: y.bank, instrumentNo: y.instrumentNo, receivedOn: y.receivedOn || undefined }); toast(o.receiptStatus === 'approved' ? 'Saved: found on the bank statement and approved.' : o.bankMatch ? `Saved: found on the bank statement (${o.bankMatch}); waiting for Head Accounts.` : 'Saved. Not on the bank statement yet: it is checked again with every statement.'); receipts(); });
    }));
    if ($('#receipt2')) $('#receipt2').onclick = () => $('#receipt').click();
    const reload = (k) => () => go(`#/booking/${b.id}${k ? '?tab=' + k : ''}`);
    if ($('#cdocs')) docsPanel('booking', b.id, $('#cdocs'), `${d.unit.unit_no} · ${names}`).then(() => count('documents', $('#cdocs').querySelectorAll('[data-open]').length)).catch(() => {});
    if ($('#ccomm')) commPanel(b.id, d.unit.unit_no, $('#ccomm')).then(() => count('messages', $('#ccomm').querySelectorAll('.msg').length)).catch(() => {});
    if ($('#ffMail')) $('#ffMail').onclick = () => followupEmail(b.id, d.unit.unit_no, reload('messages'));
    if ($('#ffLetter')) $('#ffLetter').onclick = async () => {
      const L = await api(`/api/letters?project=${proj}`).catch((e) => ({ error: e.message }));
      if (L.error) return alert(L.error);
      const m = L.mail || {};
      const dl = dialog(`<h2>Demand letter · ${esc(d.unit.unit_no)}</h2><p class="muted small">${!m.configured ? 'Email is not set up, so the letter can be printed or marked as sent on WhatsApp or by courier.' : m.live ? 'The email goes to the buyer.' : 'Test version: the email goes only to the test address in Letter settings.'}</p>
        <div class="row"><div><label>Letter type</label><select name="type">${L.types.map((t) => `<option>${esc(t)}</option>`).join('')}</select></div><div><label>Letter date</label><input type="date" name="date" value="${todayIso()}" max="${todayIso()}"></div></div>
        <label>Send</label><select name="via">${m.configured ? '<option value="email">By email</option>' : ''}<option value="print">Print only (open the PDF)</option><option value="whatsapp">Mark sent on WhatsApp</option><option value="courier">Mark sent by courier</option></select>
        <p class="small"><a href="#" id="ffPrev">Preview the letter</a></p>`,
      async (x) => {
        const r = await api('/api/letters', { action: 'prepare', projectId: proj, bookingIds: [b.id], letterType: x.type, letterDate: x.date });
        const id = r.letters[0] && r.letters[0].id; if (!id) throw new Error('No letter was prepared: this buyer may owe less than the minimum in Letter settings.');
        if (x.via === 'email') { const e = await api('/api/letters', { action: 'email', projectId: proj, letterIds: [id] }); const res = e.results[0] || {}; if (res.error) throw new Error(res.error); toast('Letter emailed.'); }
        else if (x.via === 'print') window.open(`/api/letters?pdf=${id}`, '_blank', 'noopener');
        else { await api('/api/letters', { action: 'mark', projectId: proj, letterIds: [id], via: x.via }); toast(`Marked as sent by ${x.via}.`); }
        reload('history')();
      });
      $('[value=save]', dl).textContent = 'Prepare';
      $('#ffPrev', dl).onclick = (e) => { e.preventDefault(); window.open(`/api/letters?preview=${b.id}&type=${encodeURIComponent(dl.querySelector('[name=type]').value)}`, '_blank', 'noopener'); };
    };
    api(`/api/verify?booking=${b.id}`).then((iv) => { const open = iv.rows.filter((x) => x.status === 'open');
      if (open.length) $('#ffVerify').innerHTML = `<div class="note" style="margin-bottom:12px"><b>${open.length} item${open.length === 1 ? '' : 's'} to verify from the import:</b><ul class="small" style="margin:6px 0 0 18px;padding:0">${open.map((x) => `<li>${esc(x.detail)}</li>`).join('')}</ul><a href="#/verify">Open Data to verify</a></div>`; }).catch(() => {});
    // Dream Chat with Accounts about this flat
    (async () => { const el = $('#ffChat');
      try {
        const t = await api(`/api/team?booking=${b.id}`);
        count('messages', ($('#ccomm') ? $('#ccomm').querySelectorAll('.msg').length : 0) + t.rows.length);
        el.innerHTML = `<h2>Dream Chat about this flat <span class="muted small">CRM ↔ Accounts</span></h2>
          <div class="ff-chat">${t.rows.map((m) => `<div class="ff-cm ${m.kind === 'system' ? 'sys' : ''}"><div class="small muted">${esc(m.kind === 'system' ? 'ERP' : m.from_name || '')} → ${m.to_team === 'crm' ? 'CRM' : 'Accounts'} · ${fmtDate(m.created_at)}${m.needs_action ? (m.done_at ? ' · done' : ' · <b>needs an answer</b>') : ''}</div><div>${esc(m.body)}</div></div>`).join('') || '<p class="muted small">No messages about this flat yet.</p>'}</div>
          ${t.team ? `<form id="ffChatF" class="row" style="grid-template-columns:1fr auto;align-items:end;margin-top:10px"><div><label>Message to ${t.team === 'crm' ? 'Accounts' : t.team === 'accounts' ? 'CRM' : 'the other team'}</label><input name="body" required maxlength="2000" placeholder="e.g. Please confirm the cheque for this flat is deposited"></div><div><button>Send</button></div></form>` : ''}`;
        if ($('#ffChatF')) $('#ffChatF').onsubmit = async (e) => { e.preventDefault(); const x = Object.fromEntries(new FormData(e.target));
          try { await api('/api/team', { action: 'post', bookingId: b.id, to: t.team === 'crm' ? 'accounts' : t.team === 'accounts' ? 'crm' : 'accounts', body: x.body }); toast('Sent.'); reload('messages')(); } catch (er) { alert(er.message); } };
      } catch { el.innerHTML = '<h2>Dream Chat about this flat</h2><p class="muted small">Not on your login.</p>'; }
    })();
    if (can('ledger.view')) {
      api(`/api/ledger?booking=${b.id}`).then((L) => { $('#ffLedger').innerHTML = `<h2>Ledger <a class="btn ghost small" style="float:right" href="#/statement/${b.id}">Print statement</a></h2>
        <div class="table-wrap"><table><tr><th>Date</th><th>Particulars</th><th class="num">Demanded</th><th class="num">Received</th><th class="num">Balance</th><th class="num">GST balance</th></tr>
        ${L.lines.map((l) => `<tr><td>${fmtD(l.date)}</td><td>${esc(l.text)}${l.due ? `<br><span class="small muted">due ${fmtD(l.due)}</span>` : ''}</td><td class="num">${l.debit ? inr(l.debit, 2) : ''}</td><td class="num">${l.credit && toNum(l.credit) ? inr(l.credit, 2) : ''}</td><td class="num"><b>${inr(l.balance, 2)}</b></td><td class="num">${inr(l.gstBalance, 2)}</td></tr>`).join('')}</table></div>
        ${L.oldest ? `<p class="small">Oldest unpaid demand: ${esc(L.oldest.stage)}, due ${fmtD(L.oldest.since)} (${L.oldest.days} days ago).</p>` : ''}`;
        }).catch((e) => { $('#ffLedger').innerHTML = `<p class="err">${esc(e.message)}</p>`; });
      const f = await api(`/api/followups?booking=${b.id}`);
      const last = f.rows[0];
      const today = todayIso();
      const late = last && last.promise_date && last.promise_date < today && !d.receipts.some((r) => r.received_on >= last.created_at.slice(0, 10) && ['pending', 'approved'].includes(r.status));
      count('calls', f.rows.length, last && last.next_date && last.next_date <= today && toNum(bal.overdue) > 0);
      $('#ffNext').innerHTML = `<h2>Where this buyer stands</h2><div class="ff-next">
        <div><span class="muted small">Overdue</span><b class="${toNum(bal.overdue) > 0 ? 'bad-t' : 'good-t'}">${toNum(bal.overdue) > 0 ? inr(bal.overdue) : 'Nothing overdue'}</b></div>
        <div><span class="muted small">Last contact</span><b>${last ? `${fmtD(last.created_at.slice(0, 10))} · ${esc(last.kind)}` : 'Never'}</b>${last ? `<span class="small">${esc(last.outcome)}${last.note ? ' · ' + esc(last.note.slice(0, 80)) : ''}${last.by_name ? ' · ' + esc(last.by_name) : ''}</span>` : ''}</div>
        <div><span class="muted small">Promise to pay</span><b class="${late ? 'bad-t' : ''}">${last && last.promise_date ? `${fmtD(last.promise_date)}${last.promise_amount ? ' · ' + inr(last.promise_amount) : ''}${late ? ' (broken)' : ''}` : '—'}</b></div>
        <div><span class="muted small">Next call</span><b class="${last && last.next_date && last.next_date <= today && toNum(bal.overdue) > 0 ? 'bad-t' : ''}">${last && last.next_date ? fmtD(last.next_date) + (last.next_date <= today ? ' (due)' : '') : toNum(bal.overdue) > 0 ? 'Call today' : '—'}</b></div>
        <div><span class="muted small">Last receipt</span><b>${(() => { const r = d.receipts.filter((x) => ['pending', 'approved'].includes(x.status)).sort((x, y) => String(y.received_on).localeCompare(String(x.received_on)))[0]; return r ? `${fmtD(r.received_on)} · ${inr(r.amount)}` : 'None'; })()}</b></div>
      </div>`;
      $('#ffCalls').innerHTML = `<h2>Calls &amp; follow-ups ${$('#logf') ? '<button class="small" id="logf2" style="float:right">Log a call</button>' : ''}</h2><div class="table-wrap"><table><tr><th>When</th><th>How</th><th>Outcome</th><th>Note</th><th>Promise</th><th>Next</th><th>By</th></tr>
        ${f.rows.map((x) => `<tr><td>${fmtD(x.created_at.slice(0, 10))}</td><td>${esc(x.kind)}</td><td>${esc(x.outcome)}</td><td class="small">${esc(x.note || '')}</td><td class="small">${x.promise_date ? fmtD(x.promise_date) + (x.promise_amount ? ' · ' + inr(x.promise_amount) : '') : ''}</td><td class="small">${x.next_date ? fmtD(x.next_date) : ''}</td><td>${esc(x.by_name || '')}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No calls logged yet.</td></tr>'}</table></div>`;
      if ($('#logf')) $('#logf').onclick = () => followupForm(b.id, d.unit.unit_no, f, reload('calls'));
      if ($('#logf2')) $('#logf2').onclick = () => $('#logf').click();
    } else $('#ffNext').hidden = true;
    const act = async (body, msg) => { try { await api('/api/bookings', { id: b.id, ...body }); if (msg) toast(msg); bookingPage(id); } catch (e) { alert(e.message); } };
    if ($('#regPapers')) $('#regPapers').onclick = async (e) => { try { await api('/api/bookings', { action: 'reg.papers', id: b.id, ready: e.target.dataset.on === '1' }); toast(e.target.dataset.on === '1' ? 'Papers marked ready.' : 'Unticked.'); bookingPage(id); } catch (x) { alert(x.message); } };
    if ($('#editDates')) $('#editDates').onclick = () => dialog(`<h2>Dates &amp; status · ${esc(d.unit.unit_no)}</h2>
      <div class="row"><div><label>Booking form received</label><input type="date" name="bookingFormDate" value="${esc(b.booking_form_date || '')}"></div><div><label>Registration status</label><input name="registrationStatus" list="regst" value="${esc(b.registration_status || '')}"><datalist id="regst"><option>Done</option><option>Registration Lineup</option><option>Pending</option></datalist></div></div>
      <div class="row"><div><label>Registration appointment</label><input type="date" name="registrationAppointment" value="${esc(b.registration_appointment || '')}"></div><div><label>Bank NOC date</label><input type="date" name="bankNocDate" value="${esc(b.bank_noc_date || '')}"></div></div>
      <div class="row"><div><label>Possession date</label><input type="date" name="possessionDate" value="${esc(b.possession_date || '')}"></div><div><label>Follow-up tag</label><input name="crmStatus" list="crmst" value="${esc(b.crm_status || '')}"><datalist id="crmst"><option>Defaulter</option><option>Follow Up</option><option>Confirmed</option><option>Part Payment & PDC</option><option>Floor Approval Pending</option><option>Management Reference</option><option>Medical Emergency</option></datalist></div></div>
      <p class="small muted">"No Due", "GST Due" and "TDS Due Only" are worked out from the figures on the dashboard; the tag here is the CRM team's own (Defaulter and so on).</p>`,
    async (x) => { await api('/api/bookings', { action: 'dates', id: b.id, ...x }); toast('Saved.'); bookingPage(id); });
    if ($('#welcome')) $('#welcome').onclick = async () => {
      try {
        const w = await api(`/api/docs?booking=${b.id}&doc=welcome`);
        const dl = dialog(`<h2>Welcome email · ${esc(d.unit.unit_no)}</h2><p class="muted">${w.live ? `Goes to ${esc(w.to.join(', ') || 'no email address on file')}.` : 'Test version: this goes only to the test email address in Letter settings, not to the buyer.'}${w.sentAt ? ` Already sent on ${fmtD(w.sentAt.slice(0, 10))}.` : ''}</p>
          <label>Subject</label><input value="${esc(w.subject)}" disabled><label>Message</label><textarea rows="16" disabled>${esc(w.text)}</textarea>`,
        async () => { const r = await api('/api/docs', { action: 'welcome', bookingId: b.id }); toast(`Welcome email sent to ${r.to}.`); bookingPage(id); });
        $('[value=save]', dl).textContent = 'Send email';
      } catch (e) { alert(e.message); }
    };
    if ($('#approve')) $('#approve').onclick = () => confirm('Approve this booking? The booking-stage demand is raised now, plus any construction stages already completed in this building.') && act({ action: 'approve' }, 'Booking approved.');
    if ($('#regWa')) $('#regWa').onclick = async () => { const when = prompt('Time and place of the registration (goes in the WhatsApp after the date):', '11:00 am at the Sub-Registrar office'); if (!when) return; try { const r = await api('/api/bookings', { action: 'reg-wa', id: b.id, when }); toast(r.to ? 'WhatsApp sent to ' + r.to + '.' : 'Sent.'); } catch (e) { alert(e.message); } };
    if ($('#reject')) $('#reject').onclick = () => { const r = prompt('Reason for rejecting:'); if (r !== null) act({ action: 'reject', reason: r }, 'Booking rejected; the unit is available again.'); };
    if ($('#register')) $('#register').onclick = () => dialog(`<h2>Agreement and registration</h2><p class="muted">Recording the registration raises the registration-stage demand.</p>
      <div class="row"><div><label>Agreement date</label><input type="date" name="agreementDate" max="${todayIso()}"></div><div><label>Registration date</label><input type="date" name="registrationDate" required max="${todayIso()}"></div></div>
      <div class="row"><div><label>Stamp duty (₹)</label><input name="stampDuty" inputmode="decimal"></div><div><label>Registration fee (₹)</label><input name="registrationFee" inputmode="decimal" value="30000"></div></div>`,
    async (x) => { await api('/api/bookings', { action: 'register', id: b.id, ...x }); toast('Registration recorded.'); bookingPage(id); });
    if ($('#receipt')) $('#receipt').onclick = () => receiptForm({ id: b.id, label: `${d.unit.unit_no} · ${names}`, gstRate: toNum(b.gst_rate) }, reload('payments'));
    if ($('#cancelReq')) $('#cancelReq').onclick = () => dialog(`<h2>Request cancellation · ${esc(d.unit.unit_no)}</h2>
      <p class="muted">The booking is not deleted. Once Management approves, it stays on record as Cancelled with the buyer and every receipt, Accounts gets it on the Cancelled flats list for the refund, and the flat becomes free to book again.</p>
      <label>Reason</label><textarea name="reason" rows="2" required></textarea>
      <div class="row"><div><label>Cancellation date</label><input type="date" name="cancelDate" value="${todayIso()}" max="${todayIso()}"></div>
        <div><label>Cancellation charges (₹), if any</label><input name="charges" inputmode="decimal" placeholder="0"></div></div>
      <p class="small muted">Received so far from this buyer: <b>${inr(d.receipts.filter((r) => r.status === 'approved').reduce((a, r) => a + toNum(r.amount), 0))}</b>. Refund due = received − charges.</p>`,
      async (x) => { await api('/api/bookings', { action: 'cancel-request', id: b.id, reason: x.reason, cancelDate: x.cancelDate, charges: x.charges }); toast('Cancellation sent to Management for approval.'); bookingPage(b.id); });
    if ($('#rebook')) $('#rebook').onclick = () => bookingForm({ id: d.unit.id, unit_no: d.unit.unit_no });
    if ($('#trReq')) $('#trReq').onclick = async () => {
      const U = await api(`/api/units?project=${proj}`);
      const free = U.units.filter((x) => ['available', 'blocked'].includes(x.status) && !x.booking_id && x.id !== d.unit.id);
      dialog(`<h2>Transfer ${esc(d.unit.unit_no)} to another flat</h2>
        <p class="muted">The same buyers move to the new flat. Once Head CRM approves, this booking stays on record as Transferred, a new booking is made on the new flat, and (if ticked) the receipts move across. For a different buyer, cancel this booking and make a new one instead.</p>
        <label>New flat</label><select name="toUnitId" required><option value="">Choose an available flat</option>${free.map((x) => `<option value="${x.id}">${esc(x.unit_no)} · ${esc(x.typology || '')} ${x.carpet_sqft ? toNum(x.carpet_sqft) + ' sq ft' : ''}</option>`).join('')}</select>
        <div class="row"><div><label>Agreement value of the new flat (₹)</label><input name="agreementValue" inputmode="decimal" required value="${toNum(b.agreement_value)}"></div><div><label>Transfer date</label><input type="date" name="transferDate" max="${todayIso()}" value="${todayIso()}"></div></div>
        <label class="check"><input type="checkbox" name="moveReceipts" checked> Move this booking's receipts to the new flat</label>
        <label>Reason</label><input name="reason" required>`,
      async (x) => { await api('/api/bookings', { action: 'transfer-request', id: b.id, toUnitId: x.toUnitId, agreementValue: x.agreementValue, transferDate: x.transferDate, moveReceipts: x.moveReceipts === 'on', reason: x.reason }); toast('Transfer sent to Head CRM for approval.'); bookingPage(id); });
    };
    if ($('#trOk')) $('#trOk').onclick = async () => { if (!confirm('Approve the transfer? This booking becomes Transferred, a new booking is made on the new flat with the same buyers, and the demands are raised there.')) return;
      try { const r = await api('/api/bookings', { action: 'transfer-approve', id: b.id }); toast(`Transferred. ${r.receiptsMoved} receipt(s) moved; Accounts has been told in Dream Chat.`); go(`#/booking/${r.newBooking}`); } catch (e) { alert(e.message); } };
    if ($('#trNo')) $('#trNo').onclick = () => { const r = prompt('Reason for rejecting the transfer:'); if (r !== null) act({ action: 'transfer-reject', reason: r }, 'Transfer rejected.'); };
    // CRM staff: the buyers' mobile, email, Aadhaar, PAN and address (names and applicants stay with Head CRM)
    const editContacts = () => {
      const row = (a, i) => `<fieldset class="appl"><legend>${esc(a.name || 'Applicant ' + (i + 1))}</legend>
        <div class="row"><div><label>Mobile</label><input name="p${i}_phone" inputmode="tel" value="${esc(a.phone || '')}" placeholder="10-digit mobile"></div><div><label>Email</label><input name="p${i}_email" type="email" value="${esc(a.email || '')}"></div></div>
        <div class="row"><div><label>Aadhaar</label><input name="p${i}_aadhaar" inputmode="numeric" maxlength="14" value="${esc(a.aadhaar || '')}" placeholder="12 digits"></div><div><label>PAN</label><input name="p${i}_pan" maxlength="10" value="${esc(a.pan || '')}" placeholder="ABCDE1234F" style="text-transform:uppercase"></div></div>
        <label>Address</label><input name="p${i}_address" value="${esc(a.address || '')}"></fieldset>`;
      dialog(`<h2>Buyer contact details · ${esc(d.unit.unit_no)}</h2>
        <p class="muted small">Add or correct the mobile, email, Aadhaar, PAN and address. Every change is kept in the history with the old value. To change a name or add an applicant, ask Head CRM.</p>
        ${d.applicants.map(row).join('')}`,
      async (x) => {
        const people = d.applicants.map((a, i) => ({ phone: x[`p${i}_phone`], email: x[`p${i}_email`], aadhaar: x[`p${i}_aadhaar`], pan: x[`p${i}_pan`], address: x[`p${i}_address`] }));
        await api('/api/bookings', { action: 'contacts', id: b.id, people });
        toast('Buyer details saved.'); reload()();
      });
    };
    // Correct a buyer's name straight away (Rafi Sir, 11 Dec 2026: Tejaswini); the old name stays in the history
    if ($('#editNames')) $('#editNames').onclick = () => dialog(`<h2>Buyer name · ${esc(d.unit.unit_no)}</h2>
        <p class="muted small">Correct the spelling or the full name. The change is made at once and the old name is kept in the history.</p>
        ${d.applicants.map((a, i) => `<label>Applicant ${i + 1}</label><input name="n${i}" value="${esc(a.name || '')}" required maxlength="120">`).join('')}
        <label>Reason</label><input name="reason" required maxlength="300" placeholder="e.g. spelling as per PAN card">`,
      async (x) => {
        const r = await api('/api/bookings', { action: 'names', id: b.id, names: d.applicants.map((a, i) => x['n' + i]), reason: x.reason });
        toast(`Name${r.changed === 1 ? '' : 's'} updated.`); reload()();
      });
    if ($('#editContacts')) $('#editContacts').onclick = editContacts;
    if ($('#editContacts2')) $('#editContacts2').onclick = editContacts;
    document.querySelectorAll('.addMob').forEach((x) => (x.onclick = editContacts));
    if ($('#editBk')) $('#editBk').onclick = async () => {
      const kyc = can('buyer.kyc');
      const cpHtml = await cpFields(b);
      const ap = (i) => { const a = d.applicants[i - 1] || {}; return `<fieldset class="appl"><legend>Applicant ${i}${i > 1 ? ' (optional)' : ''}</legend>
        <div class="row"><div><label>Full name</label><input name="a${i}_name" value="${esc(a.name || '')}" ${i === 1 ? 'required' : ''}></div><div><label>Mobile</label><input name="a${i}_phone" value="${esc(a.phone || '')}"></div></div>
        <div class="row"><div><label>PAN</label><input name="a${i}_pan" value="${esc(a.pan || '')}"></div><div><label>Aadhaar</label><input name="a${i}_aadhaar" value="${esc(a.aadhaar || '')}"></div></div>
        <div class="row"><div><label>Email</label><input name="a${i}_email" value="${esc(a.email || '')}"></div><div><label>Address</label><input name="a${i}_address" value="${esc(a.address || '')}"></div></div></fieldset>`; };
      const dl = dialog(`<h2>Edit booking · ${esc(d.unit.unit_no)}</h2>
        <p class="muted small">Only Head CRM can change a booking. Every change is kept in the audit log with the old and new value and your reason. A new agreement value or GST rate re-works the demands already raised.</p>
        <div class="row"><div><label>Booking date</label><input name="bookingDate" type="date" max="${todayIso()}" value="${esc(String(b.booking_date || '').slice(0, 10))}"></div><div><label>Agreement value (₹, incl. parking)</label><input name="agreementValue" inputmode="decimal" value="${toNum(b.agreement_value)}"></div></div>
        <div class="row"><div><label>GST rate %</label><input name="gstRate" value="${toNum(b.gst_rate)}"></div><div><label>Parking</label><input name="parking" type="number" min="0" value="${b.parking || 0}"></div></div>
        <div class="row"><div><label>Development charges (amenity & possession, ₹)</label><input name="devCharges" inputmode="decimal" value="${b.dev_charges != null ? toNum(b.dev_charges) : ''}"></div><div><label>Relationship manager</label><input name="rmName" value="${esc(b.rm_name || '')}"></div></div>
        <div class="row"><div><label>Funding</label><select name="funding"><option value="self" ${b.funding === 'self' ? 'selected' : ''}>Self funding</option><option value="loan" ${b.funding === 'loan' ? 'selected' : ''}>Home loan</option></select></div><div><label>Loan bank</label><input name="loanBank" value="${esc(b.loan_bank || '')}"></div></div>
        <div class="row"><div><label>Source</label><input name="source" list="srcl" value="${esc(b.source || '')}"><datalist id="srcl"><option>Walk-in</option><option>Channel Partner</option><option>Reference</option><option>Digital</option></datalist></div><div><label>Brokerage (₹, if not a %)</label><input name="brokerage" inputmode="decimal" value="${b.brokerage != null ? toNum(b.brokerage) : ''}"></div></div>
        ${cpHtml}
        ${kyc ? `<details><summary>Applicants</summary>${ap(1)}${ap(2)}${ap(3)}</details>` : ''}
        <label>Reason for the change</label><input name="reason" required placeholder="e.g. agreement value corrected after registration">`,
      async (x) => {
        const body = { action: 'edit', id: b.id, reason: x.reason, bookingDate: x.bookingDate, agreementValue: x.agreementValue, gstRate: x.gstRate, parking: x.parking, devCharges: x.devCharges, rmName: x.rmName, funding: x.funding, loanBank: x.loanBank, source: x.source, cpName: x.cpName, brokerage: x.brokerage, brokeragePct: x.brokeragePct };
        // send only what was changed, so an untouched % does not re-work the brokerage
        const was = { bookingDate: String(b.booking_date || '').slice(0, 10), agreementValue: String(toNum(b.agreement_value)), gstRate: String(toNum(b.gst_rate)), parking: String(b.parking || 0), devCharges: b.dev_charges != null ? String(toNum(b.dev_charges)) : '',
          rmName: b.rm_name || '', funding: b.funding || 'self', loanBank: b.loan_bank || '', source: b.source || '', cpName: b.cp_name || '', brokerage: b.brokerage != null ? String(toNum(b.brokerage)) : '', brokeragePct: b.brokerage_pct != null ? String(toNum(b.brokerage_pct)) : '' };
        for (const k of Object.keys(was)) if (String(body[k] ?? '').trim() === was[k]) delete body[k];
        if (kyc) {
          const ap = [1, 2, 3].map((i) => ({ name: x[`a${i}_name`], phone: x[`a${i}_phone`], pan: x[`a${i}_pan`], aadhaar: x[`a${i}_aadhaar`], email: x[`a${i}_email`], address: x[`a${i}_address`] })).filter((a) => a.name && a.name.trim());
          const sig = (a) => [a.name, a.phone, a.pan, a.aadhaar, a.email, a.address].map((v) => String(v || '').trim()).join('|');
          if (ap.map(sig).join('#') !== d.applicants.map(sig).join('#')) body.applicants = ap;
        }
        const r = await api('/api/bookings', body);
        toast(`${r.changed.length || (body.applicants && !r.pendingApproval) ? `Saved: ${r.changed.length ? r.changed.length + ' field(s) changed' : 'buyer details updated'}${r.demandsReworked ? `, ${r.demandsReworked} demand(s) re-worked` : ''}. ` : ''}${r.pendingApproval ? (body.agreementValue != null && !body.applicants ? 'The new agreement value is sent to Mubeen for approval (he gets an email); it is made once he approves.' : 'The agreement value / buyer name change is sent for approval (the agreement value to Mubeen, a name to Rafi Sir and Sameer); it is made once approved.') : ''}`);
        bookingPage(id);
      });
      dl.classList.add('wide');
      wireCp(dl);
    };
    if ($('#cancelOk')) $('#cancelOk').onclick = () => confirm('Approve the cancellation? The booking stays on record as Cancelled with its receipts, Accounts gets it on the Cancelled flats list for the refund, open demands are cancelled and the flat becomes free to book again.') && act({ action: 'cancel-approve' }, 'Booking cancelled.');
    if ($('#cancelNo')) $('#cancelNo').onclick = () => act({ action: 'cancel-reject' }, 'Cancellation request withdrawn.');
  }
  const HEAD = { av: 'AV', gst: 'GST', tds: 'TDS', stamp_duty: 'Stamp duty (SDR)', registration: 'Registration', other: 'Legal & documentation' };
  // Where a cheque is: with CRM → with Accounts → deposited → in the bank / returned.
  const chequeCell = (r) => {
    if (r.bank_status === 'returned') return `<span class="pill bad">returned</span>${r.bank_on ? `<br><span class="small muted">${fmtD(r.bank_on)}</span>` : ''}`;
    if (r.bank_status === 'cleared') return `<span class="pill good">in the bank</span><br><span class="small muted">${fmtD(r.bank_on)}${r.bank_ref ? ' · ' + esc(r.bank_ref) : ''}${r.bank_match === 'flat and amount' ? ' · matched on flat and amount' : ''}</span>`;
    if (r.mode !== 'cheque' && r.mode !== 'bank') return '';
    if (r.mode === 'bank') return '<span class="small muted">not on the statement yet</span>';
    // a post-dated cheque waits for its date (25 Dec 2026)
    const pdc = !r.deposited_on && String(r.received_on || '').slice(0, 10) > todayIso() ? `<span class="pill">post-dated</span> <span class="small muted">deposit on ${fmtD(String(r.received_on).slice(0, 10))}</span><br>` : '';
    if (pdc) return pdc + (r.acc_received_at ? '<span class="small muted">with Accounts</span>' : r.handed_on ? '<span class="small muted">handed over</span>' : '<span class="small muted">with CRM</span>');
    if (r.deposited_on) return `<span class="pill">deposited</span><br><span class="small muted">${fmtD(r.deposited_on)}${r.deposit_bank ? ' · ' + esc(r.deposit_bank) : ''}${r.deposited_by_name ? ' · ' + esc(r.deposited_by_name) : ''}</span>`;
    if (r.acc_received_at) return `<span class="pill">with Accounts</span><br><span class="small muted">received ${fmtD(String(r.acc_received_at).slice(0, 10))}${r.acc_received_by_name ? ' · ' + esc(r.acc_received_by_name) : ''}</span>`;
    if (r.handed_on) return `<span class="pill warn">handed over</span><br><span class="small muted">${fmtD(r.handed_on)}, not yet confirmed by Accounts</span>`;
    return '<span class="pill warn">with CRM</span>';
  };
  const rStatus = (r) => (r.status === 'approved' && r.approved_note ? `<span class="pill good">approved</span><br><span class="small muted">${esc(r.approved_note)}</span>` : '') || ({ pending: '<span class="pill">waiting for approval</span>', approved: '<span class="pill good">approved</span>', rejected: '<span class="pill grey">rejected</span>', bounced: '<span class="pill bad">bounced</span>', reversed: '<span class="pill bad">reversed</span>' }[r.status] || esc(r.status)) + (r.reverse_reason ? `<br><span class="small muted">${esc(r.reverse_reason)}</span>` : '');

  // ---------- receipts ----------
  // The payment proof on a receipt (9 Dec 2026): pages made here from the photo or PDF; the ERP reads the first page and
  // fills the form (CRM checks it). Required once Head Accounts switches it on (Receipts settings).
  let rcCfg = null;
  function proofPicker(dl, f) {
    let pages = [], name = '', read = null;
    if (!rcCfg) api('/api/receipts?cfg=1').then((c) => { rcCfg = c; }).catch(() => {});
    const msg = $('#pfMsg', dl);
    $('#pfFile', dl).onchange = async (e) => {
      const file = e.target.files[0]; pages = []; read = null; if (!file) { msg.textContent = ''; return; }
      try {
        msg.textContent = 'Getting the proof ready…';
        pages = (await filePages(file)).slice(0, 4); name = file.name;
        msg.textContent = 'Reading the proof…';
        const r = (await api('/api/receipts', { action: 'read-proof', data: pages[0] })).read; read = r;
        const set = (k, v) => { if (v != null && v !== '' && f[k]) f[k].value = v; };
        if (r.amount && !toNum(f.amount.value)) set('amount', r.amount);
        if (r.date && r.date <= todayIso()) set('receivedOn', r.date);
        set('instrumentNo', r.reference || r.chequeNo);
        if (r.payerBank && f.bank && !f.bank.value) set('bank', r.payerBank);
        const m = { neft: 'bank', rtgs: 'bank', imps: 'bank', upi: 'bank', cheque: 'cheque', dd: 'cheque', tds: 'tds', cash: 'other', other: 'other' }[r.mode];
        if (m) set('mode', m);
        f.dispatchEvent(new Event('input'));
        msg.innerHTML = `<span class="good-t">Read from the proof:</span> ${[r.amount ? inr(r.amount, 2) : null, r.date ? fmtD(r.date) : null, (r.reference || r.chequeNo) ? (r.chequeNo && !r.reference ? 'cheque ' : 'ref ') + esc(r.reference || r.chequeNo) : null, r.payerName ? 'from ' + esc(r.payerName) : null, r.payerBank ? esc(r.payerBank) : null].filter(Boolean).join(' · ') || 'nothing clear'}. <b>Check it before saving.</b>${r.note ? `<br><span class="bad-t">${esc(r.note)}</span>` : ''}`;
      } catch (err) { msg.innerHTML = pages.length ? `Proof attached (${pages.length} page${pages.length > 1 ? 's' : ''}). It could not be read: fill the form yourself. <span class="muted">${esc(err.message)}</span>` : `<span class="bad-t">${esc(err.message)}</span>`; }
    };
    return {
      need() { if (!pages.length && rcCfg && rcCfg.proofRequired) throw new Error('Attach the payment proof: the screenshot of the transfer, a photo of the cheque, the cash receipt or the challan.'); },
      body() { return pages.length ? { proof: pages, proofName: name, proofRead: read } : {}; },
    };
  }
  function receiptForm(booking, after, choices, line) {
    const dl = dialog(`<h2>Enter a receipt</h2>
      ${line ? `<div class="panel" style="margin:6px 0 10px;padding:8px 12px;border-left:4px solid #117A65"><b>In the bank:</b> ${inr(line.amount, 2)} on ${fmtD(String(line.txn_date).slice(0, 10))} · ${esc(line.bank || '')}<br><span class="small muted">${esc(line.description || '')}</span></div>` : `<p class="small muted" style="margin:0 0 8px">Online payment? It is entered from <b>Money in the bank: whose is it?</b> once the statement shows it. Here: cheques, TDS and other receipts.</p>`}
      ${booking ? `<p class="muted">${esc(booking.label)}</p>` : `<label>Booking</label><input name="pick" list="bk-list" required placeholder="Type the unit number"><datalist id="bk-list">${choices.map((c) => `<option value="${esc(c.label)}">`).join('')}</datalist>`}
      <label>Payment proof <span class="small muted">screenshot of the transfer, photo of the cheque or DD, cash receipt or TDS challan</span></label>
      <input type="file" id="pfFile" accept="image/*,application/pdf"><p class="small" id="pfMsg" style="margin:4px 0 8px"></p>
      <div class="row"><div><label>Date received <span class="small muted">(post-dated cheque: the cheque's date)</span></label><input type="date" name="receivedOn" value="${todayIso()}" required></div><div><label>Amount (₹)</label><input name="amount" inputmode="decimal" required></div></div>
      <div class="row"><div><label>Mode</label><select name="mode"><option value="bank">Bank transfer</option><option value="cheque">Cheque</option><option value="loan">Loan disbursement</option><option value="tds">TDS certificate</option><option value="other">Other</option></select></div><div><label>Bank (buyer\'s bank)</label><input name="bank" list="inBanks" autocomplete="off" placeholder="Start typing: HDFC, SBI…"><datalist id="inBanks">${INDIAN_BANKS.map((x) => `<option value="${esc(x)}">`).join('')}</datalist></div></div>
      <div class="row"><div><label>UTR / cheque no.</label><input name="instrumentNo"></div><div><label>Into account (last digits)</label><input name="accountNo"></div></div>
      <label id="splitLbl">How it splits <button type="button" class="ghost small" id="auto">Split as AV + GST</button></label>
      <div class="row3">${Object.entries(HEAD).map(([h, l]) => `<div><label class="sub">${l}</label><input name="s_${h}" inputmode="decimal"></div>`).join('')}</div>
      <p class="small muted" id="sumline">The parts must add up to the amount.</p>
      <div id="jodi"></div>
      <label>Note</label><input name="note">`,
    async (x) => {
      let bookingId = booking && booking.id;
      if (!bookingId) { const c = choices.find((c) => c.label === x.pick); if (!c) throw new Error('Choose the booking from the list.'); bookingId = c.id; }
      if (jodi && line) throw new Error('A jodi flat payment from the bank list is not set up yet: enter it the earlier way with Enter a receipt, and tell Rafi Sir.');
      if (jodi) {
        // jodi flats: one payment, one receipt for the buyer; the ERP divides it between the two flats by itself
        pf.need();
        const out = await api('/api/receipts', { action: 'create-joint', bookingId, receivedOn: x.receivedOn, amount: x.amount, mode: x.mode, bank: x.bank, instrumentNo: x.instrumentNo, accountNo: x.accountNo, note: x.note, ...pf.body() });
        toast(`Payment saved for jodi flats ${out.units}. It counts once approved (or matched on the bank statement).`);
        after(); receiptDocDialog(out.id); return;
      }
      const splits = Object.fromEntries(Object.keys(HEAD).map((h) => [h, x['s_' + h]]));
      const body = { action: 'create', bankLineId: line ? line.id : undefined, bookingId, receivedOn: x.receivedOn, amount: x.amount, mode: x.mode, bank: x.bank, instrumentNo: x.instrumentNo, accountNo: x.accountNo, note: x.note, splits, ...pf.body() };
      pf.need();
      let made;
      try { made = await api('/api/receipts', body); }
      catch (e) { if (!(e.data && e.data.duplicate) || e.data.blocked || !confirm(e.message + '\n\nSave it anyway?')) throw e; made = await api('/api/receipts', { ...body, allowDuplicate: true }); }
      toast(made.approved ? 'Saved and approved: the payment is in the bank. The buyer gets the receipt.' : 'Receipt saved. It counts once Head Accounts approves it (or the bank statement matches the cheque).');
      after();
      receiptDocDialog(made.id);
    });
    dl.classList.add('wide');
    const f = $('form', dl);
    // from a bank line: date, amount, mode and UTR are the bank's
    if (line) {
      f.receivedOn.value = String(line.txn_date).slice(0, 10); f.amount.value = toNum(line.amount); f.mode.value = 'bank'; f.instrumentNo.value = line.reference || '';
      [f.receivedOn, f.amount].forEach((i) => (i.readOnly = true)); f.mode.disabled = true;
    }
    const pf = proofPicker(dl, f);
    const sum = () => { const tot = Object.keys(HEAD).reduce((a, h) => a + toNum(f['s_' + h].value), 0); const amt = toNum(f.amount.value); $('#sumline', dl).textContent = `Parts: ${inr(tot, 2)} of ${inr(amt, 2)}${Math.abs(tot - amt) < 0.005 && amt ? ' ✓' : ''}`; };
    f.addEventListener('input', sum);
    // jodi flats: one payment for the pair, entered once; the split between the flats is the ERP's, not the staff's
    let jodi = null;
    const jodiPaint = () => {
      const box = $('#jodi', dl), on = !!jodi;
      box.innerHTML = on ? `<div class="panel" style="margin:10px 0;padding:10px 12px;border-left:4px solid var(--ok, #2e7d32)"><b>Jodi flats ${esc(jodi.flats.map((x) => x.unit).join(' + '))}</b><br><span class="small">Enter the payment once, for both flats together. The buyer gets one receipt.</span></div>` : '';
      dl.querySelectorAll('.row3').forEach((el) => (el.hidden = on)); dl.querySelectorAll('.row3 input').forEach((i) => (i.disabled = on));
      $("#sumline", dl).hidden = on; $("#splitLbl", dl).hidden = on;
    };
    const jodiLoad = async (id) => { jodi = null; if (id) { try { jodi = (await api('/api/receipts?joint=' + id)).joint; } catch { jodi = null; } } jodiPaint(); };
    if (booking && booking.id) jodiLoad(booking.id);
    else if (f.pick) f.pick.addEventListener('change', () => { const c = choices.find((y) => y.label === f.pick.value); jodiLoad(c && c.id); });
    $('#auto', dl).onclick = () => { const amt = toNum(f.amount.value); const rate = (booking && booking.gstRate) || 5; const av = Math.round((amt / (1 + rate / 100)) * 100) / 100; f.s_av.value = av.toFixed(2); f.s_gst.value = (Math.round((amt - av) * 100) / 100).toFixed(2); sum(); };
  }

  // The payment receipt for the buyer: open it as a PDF, or email it (WhatsApp once connected).
  function receiptDocDialog(id) {
    const dl = dialog(`<h2>Payment receipt for the buyer</h2>
      <p class="muted">Opening the receipt gives it its number (DS/2026-27/0001 and so on). A cheque not yet cleared is marked "subject to realisation".</p>
      <div class="actions"><a class="btn" target="_blank" rel="noopener" href="/api/receipts?pdf=${id}">Print / open the receipt (PDF)</a><button type="button" class="ghost" id="rcEmail">Email it to the buyer</button>
        <button type="button" class="ghost" id="rcWa">Send on WhatsApp</button></div>
      <p class="small muted" id="rcMsg"></p>`, async () => {});
    $('[value=save]', dl).remove(); $('[value=cancel]', dl).textContent = 'Close';
    $('#rcWa', dl).onclick = async (e) => {
      e.target.disabled = true;
      try { const r = await api('/api/receipts', { action: 'receipt-whatsapp', id }); $('#rcMsg', dl).innerHTML = `<b class="good-t">✓ Sent on WhatsApp</b> to ${esc(r.to || 'the buyer')}.`; }
      catch (err) { $('#rcMsg', dl).innerHTML = `<span class="bad-t">${esc(err.message)}</span>`; }
      e.target.disabled = false;
    };
    $('#rcEmail', dl).onclick = async (e) => {
      e.target.disabled = true;
      e.target.textContent = 'Sending…';
      try { const r = await api('/api/receipts', { action: 'receipt-email', id }); $('#rcMsg', dl).innerHTML = `<b class="good-t">✓ Sent.</b> Receipt ${esc(r.receiptNo)} emailed to ${esc(r.to.join(', '))}${r.test ? ' (test address: the ERP is not live yet)' : ''}.`;
        // shown as sent; it can be sent again after a moment if the buyer asks
        e.target.textContent = '✓ Emailed'; setTimeout(() => { e.target.disabled = false; e.target.textContent = 'Email it again'; }, 4000); }
      catch (err) { $('#rcMsg', dl).textContent = err.message; e.target.disabled = false; e.target.textContent = 'Email it to the buyer'; }
    };
    return dl;
  }

  async function receipts() {
    if (!proj) return noProject();
    if (/[?&]t=cheques/.test(location.hash)) { store.set('erp_rtab', 'cheques'); history.replaceState(null, '', '#/receipts'); }
    const tab = store.get('erp_rtab') || 'pending';
    // online payments are entered from the bank statement (25 Dec 2026): the credits nobody has entered yet
    const BL = tab === 'inbank' || can('receipt.enter') ? await api(`/api/receipts?project=${proj}&bankLines=1`).catch(() => ({ rows: [] })) : { rows: [] };
    const d = tab === 'inbank' ? { rows: [] } : await api(`/api/receipts?project=${proj}${tab === 'all' || tab === 'cheques' ? '' : '&status=' + tab}`);
    if (tab === 'cheques') d.rows = d.rows.filter((r) => r.mode === 'cheque' && !r.bank_status && ['pending', 'approved'].includes(r.status));
    const labels = { inbank: `Money in the bank: whose is it?${BL.rows.length ? ' (' + BL.rows.length + ')' : ''}`, pending: 'Waiting for approval', cheques: 'Cheques not in the bank yet', approved: 'Approved', bounced: 'Bounced', all: 'All' };
    const canDep = anyOf('accounts.enter', 'receipt.approve');
    const depCol = tab === 'cheques' && canDep;
    // the same cheque / UTR for the same amount on the same flat entered more than once: shown so the extra one can be rejected
    const twinKey = (r) => r.instrument_no ? [r.booking_id, String(r.instrument_no).replace(/\s/g, '').toUpperCase(), toNum(r.amount)].join('|') : null;
    const twinCount = {}; d.rows.filter((r) => !['rejected', 'reversed', 'bounced'].includes(r.status)).forEach((r) => { const k = twinKey(r); if (k) twinCount[k] = (twinCount[k] || 0) + 1; });
    const isTwin = (r) => !['rejected', 'reversed', 'bounced'].includes(r.status) && twinCount[twinKey(r)] > 1;
    $('#page').innerHTML = `<div class="page-head"><div><h1>Receipts</h1><p class="muted">The CRM enters each cheque or transfer and how it splits. The bank statement check (2 pm and 7 pm) finds it in the bank by itself: when the cheque number and amount match, it is approved and counts towards the buyer's balance; otherwise Head Accounts approves it. A returned cheque is marked bounced and the flat's CRM is told.</p></div>
      <div class="actions" style="margin:0">${canDep ? '<button class="ghost" id="bankNow">Look for the cheques in the bank now</button>' : ''}${can('receipt.enter') ? '<button id="new">Enter a receipt</button>' : ''}</div></div>
      <div class="tabs">${Object.keys(labels).map((k) => `<button class="tab ${k === tab ? 'on' : ''}" data-t="${k}">${labels[k]}</button>`).join('')}</div>
      ${tab === 'cheques' && canDep ? `<div class="panel depbar"><b>Deposit</b> <span class="small muted">Tick the cheques going to the bank together, choose the account, then click Deposited.</span>
        <div class="row4" style="margin-top:8px"><div><label>Bank account</label><select id="depBank"><option value="">Choose…</option></select></div><div><label>Deposited on</label><input type="date" id="depOn" max="${todayIso()}" value="${todayIso()}"></div>
        <div style="align-self:end"><label class="check"><input type="checkbox" id="depAll"> Tick all</label></div><div style="align-self:end"><button id="depGo" disabled>Deposited (0)</button></div></div></div>` : ''}
      ${tab === 'inbank' ? `<div class="panel table-wrap"><p class="small muted" style="margin-top:0">Online payments that are on the bank statement and not entered yet. Find whose payment it is, click <b>Enter for a flat</b>, attach the buyer's proof and save. It is approved at once, because the bank already shows it.</p>
        <table><tr><th>Date</th><th>Bank</th><th>Details on the statement</th><th class="num">Amount</th><th>Accounts' tag</th><th></th></tr>
        ${BL.rows.map((l) => `<tr><td>${fmtD(String(l.txn_date).slice(0, 10))}</td><td class="small">${esc(l.bank || '')}</td><td class="small">${esc(l.description || '')}${l.reference ? '<br><span class="muted">' + esc(l.reference) + '</span>' : ''}</td><td class="num">${inr(l.amount, 2)}</td>
          <td class="small">${esc([l.unit_no, l.payer_name].filter(Boolean).join(' · '))}</td><td>${can('receipt.enter') ? `<button class="small" data-bline="${l.id}">Enter for a flat</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Nothing waiting: every payment on the statement is entered.</td></tr>'}</table></div>` : ''}
      <div class="panel table-wrap" ${tab === 'inbank' ? 'hidden' : ''}><input class="search" id="q" placeholder="Search unit, buyer or UTR"><table><tr>${depCol ? '<th class="tick"></th>' : ''}<th>Date</th><th>Unit</th><th>Buyer</th><th>Bank / instrument</th><th class="num">Amount</th><th>Split</th><th>Cheque</th><th>Status</th><th>Entered by</th><th></th></tr>
      ${d.rows.map((r) => `<tr data-s="${esc(((r.unit_no || '') + ' ' + (r.buyers || '') + ' ' + (r.instrument_no || '')).toLowerCase())}">${depCol ? `<td class="tick">${!r.deposited_on ? `<input type="checkbox" class="depck" value="${r.id}" data-amt="${toNum(r.amount)}" aria-label="Deposited">` : ''}</td>` : ''}<td>${fmtD(r.received_on)}</td><td><a href="#/booking/${r.booking_id}">${esc(r.unit_no || '')}</a></td><td>${esc(r.buyers || '')}</td>
        <td>${esc([r.bank, r.instrument_no].filter(Boolean).join(' · ') || r.mode)}</td><td class="num">${inr(r.amount, 2)}</td><td class="small">${Object.entries(r.splits).map(([h, v]) => `${HEAD[h] || h} ${inr(v)}`).join(' · ')}</td>
        <td>${chequeCell(r)}</td><td>${rStatus(r)}${isTwin(r) ? ' <span class="pill bad" title="The same cheque / UTR for the same amount is entered more than once on this flat. Reject the extra one.">entered twice</span>' : ''}</td><td>${esc(r.created_by_name || 'Import / sample')}</td>
        <td class="num row-acts">${r.status === 'pending' && can('receipt.approve') ? `<button class="small" data-ok="${r.id}">Approve</button> <button class="ghost small" data-no="${r.id}">Reject</button>` : ''}
          ${r.status === 'approved' && can('receipt.approve') ? `<button class="danger small" data-bounce="${r.id}">Bounced</button> <button class="ghost small" data-resplit="${r.id}" title="Correct how the amount is split (AV, GST, TDS…)">Correct split</button>` : ''}
          ${['pending', 'approved'].includes(r.status) && anyOf('booking.approve', 'receipt.approve', 'accounts.manage', 'receipt.enter') ? `<button class="ghost small" data-chg="${r.id}" title="Change the amount, date or split: made once Rafi Sir or Sameer approves">Change…</button> <button class="ghost small" data-notrec="${r.id}" title="The buyer showed this payment but it never reached the bank (e.g. NEFT returned): stops counting once Tejaswini (Head CRM) approves; the entry stays on record">Not received…</button>` : ''}
          ${r.status === 'bounced' && can('receipt.approve') ? `<button class="ghost small" data-unbounce="${r.id}" title="Marked bounced by mistake">Not bounced</button>` : ''}
          ${r.mode === 'cheque' && !r.bank_status && ['pending', 'approved'].includes(r.status) ? `${!r.handed_on && !r.deposited_on && can('receipt.enter') ? `<button class="ghost small" data-hand="${r.id}">Given to Accounts</button>` : ''}${!r.acc_received_at && !r.deposited_on && canDep ? ` <button class="ghost small" data-rcv="${r.id}" title="The cheque has reached Accounts">Received</button>` : ''}${!r.deposited_on && canDep ? ` <button class="ghost small" data-dep="${r.id}">Deposited</button>` : ''}` : ''}
          ${r.proof_pages ? `<a class="btn link small" target="_blank" rel="noopener" href="/api/receipts?proof=${r.id}" title="The payment proof${r.proof_pages > 1 ? ' (' + r.proof_pages + ' pages)' : ''}">📎 Proof</a>${r.proof_pages > 1 ? [...Array(r.proof_pages - 1)].map((_, i) => ` <a class="small" target="_blank" rel="noopener" href="/api/receipts?proof=${r.id}&i=${i + 1}">p${i + 2}</a>`).join('') : ''} ` : (['pending', 'approved', 'bounced'].includes(r.status) && anyOf('receipt.approve', 'receipt.fix') ? `<button class="ghost small" data-proof="${r.id}" title="Attach the screenshot, cheque photo, cash receipt or challan">Attach proof</button> ` : '')}
          ${r.status === 'pending' && r.proof_pages && anyOf('receipt.approve', 'receipt.fix') ? `<button class="ghost small" data-proof="${r.id}" title="The proof attached is wrong: put the right one in its place">Replace proof</button> ` : ''}
          ${(r.status === 'pending' || r.status === 'approved') && anyOf('receipt.approve', 'receipt.fix') ? `<button class="ghost small" data-ref="${r.id}" title="Correct the buyer's bank, the UTR / cheque number and, while waiting, the date">Bank / UTR / date…</button> ` : ''}
          ${['pending', 'approved'].includes(r.status) ? `<button class="ghost small" data-doc="${r.id}" title="${r.receipt_no ? 'Receipt ' + esc(r.receipt_no) + (r.receipt_sent_at ? ', emailed' : '') : 'Give the buyer a payment receipt'}">${r.receipt_no ? 'Receipt ✓' : 'Receipt'}</button> <a class="btn ghost small" target="_blank" rel="noopener" href="/api/receipts?pdf=${r.id}" title="Open the receipt to print and hand to the buyer">Print</a>` : ''}
          <a class="btn link small" href="#/${can('accounts.view') && !can('demand.raise') ? 'accteam' : 'team'}/${r.booking_id}" title="Dream Chat with the other team about this flat">Chat</a></td></tr>`).join('') || `<tr><td colspan="${depCol ? 11 : 10}" class="muted">Nothing here.</td></tr>`}</table></div>`;
    document.querySelectorAll('.tab[data-t]').forEach((t) => (t.onclick = () => { store.set('erp_rtab', t.dataset.t); receipts(); }));
    $('#q').oninput = (e) => { const q = e.target.value.toLowerCase(); document.querySelectorAll('tr[data-s]').forEach((tr) => (tr.style.display = tr.dataset.s.includes(q) ? '' : 'none')); };
    const act = async (body, msg) => { try { await api('/api/receipts', body); toast(msg); receipts(); } catch (e) { alert(e.message); } };
    document.querySelectorAll('[data-ok]').forEach((x) => (x.onclick = () => act({ action: 'approve', id: +x.dataset.ok }, 'Receipt approved.')));
    document.querySelectorAll('[data-no]').forEach((x) => (x.onclick = () => { const r = prompt('Reason for rejecting:'); if (r !== null) act({ action: 'reject', id: +x.dataset.no, reason: r }, 'Receipt rejected.'); }));
    document.querySelectorAll('[data-doc]').forEach((x) => (x.onclick = () => receiptDocDialog(+x.dataset.doc)));
    document.querySelectorAll('[data-rcv]').forEach((x) => (x.onclick = () => act({ action: 'received', id: +x.dataset.rcv }, 'Marked: the cheque is with Accounts.')));
    if ($('#depGo')) {
      api('/api/receipts?banks=1').then((r) => { $('#depBank').innerHTML = '<option value="">Choose…</option>' + r.banks.map((b) => `<option>${esc(b.name)}</option>`).join(''); }).catch(() => {});
      const upd = () => { const ck = [...document.querySelectorAll('.depck:checked')]; $('#depGo').disabled = !ck.length; $('#depGo').textContent = `Deposited (${ck.length}${ck.length ? ' · ' + inr(ck.reduce((a, c) => a + toNum(c.dataset.amt), 0)) : ''})`; };
      document.querySelectorAll('.depck').forEach((c) => (c.onchange = upd));
      $('#depAll').onchange = (e) => { document.querySelectorAll('.depck').forEach((c) => { if (c.closest('tr').style.display !== 'none') c.checked = e.target.checked; }); upd(); };
      $('#depGo').onclick = async () => {
        const ids = [...document.querySelectorAll('.depck:checked')].map((c) => +c.value);
        if (!$('#depBank').value && !confirm('No bank account chosen. Mark them deposited anyway?')) return;
        try { const r = await api('/api/receipts', { action: 'deposited', ids, on: $('#depOn').value, bank: $('#depBank').value }); toast(`${r.count} cheque(s) marked deposited${r.skipped ? `, ${r.skipped} skipped (already deposited or in the bank)` : ''}. The bank statement check will find them.`); receipts(); } catch (e) { alert(e.message); }
      };
    }
    document.querySelectorAll('[data-hand]').forEach((x) => (x.onclick = () => act({ action: 'handed', id: +x.dataset.hand }, 'Marked as given to Accounts today.')));
    document.querySelectorAll('[data-dep]').forEach((x) => (x.onclick = () => { const on = prompt('Deposited on (YYYY-MM-DD):', todayIso()); if (on) act({ action: 'deposited', id: +x.dataset.dep, on }, 'Marked deposited. The bank statement check will find it.'); }));
    if ($('#bankNow')) $('#bankNow').onclick = async () => { try { const o = await api('/api/receipts', { action: 'bankcheck' }); toast(`Found in the bank: ${o.linked} (${o.approved} approved by the bank statement, ${o.waiting} for Head Accounts). Returned: ${o.bounced}.`); receipts(); } catch (e) { alert(e.message); } };
    document.querySelectorAll('[data-bounce]').forEach((x) => (x.onclick = () => { const r = prompt('Mark as bounced. Reason (e.g. cheque returned, insufficient funds):'); if (r) act({ action: 'bounce', id: +x.dataset.bounce, reason: r }, 'Marked as bounced; the buyer\'s balance is updated.'); }));
    document.querySelectorAll('[data-unbounce]').forEach((x) => (x.onclick = () => { const r = prompt('Put this receipt back as approved. Why did the cheque not bounce?'); if (r) act({ action: 'unbounce', id: +x.dataset.unbounce, reason: r }, 'Back to approved; the buyer\'s balance is updated.'); }));
    document.querySelectorAll('[data-chg]').forEach((x) => (x.onclick = () => {
      const r = d.rows.find((y) => y.id === +x.dataset.chg); if (!r) return;
      dialog(`<h2>Change a receipt · ${esc(r.unit_no || '')}</h2><p class="small muted">Nothing changes until Rafi Sir or Sameer approves. They get an email; the change and the reason are kept in the audit log.</p>
        <div class="row"><div><label>Amount (₹)</label><input name="amount" inputmode="decimal" value="${toNum(r.amount)}"></div><div><label>Date received</label><input type="date" name="date" value="${String(r.received_on).slice(0, 10)}" max="${todayIso()}"></div></div>
        <p class="small muted" style="margin:8px 0 4px">Split (must add up to the amount)</p>
        <div class="row3">${Object.keys(HEAD).map((h) => `<div><label>${esc(HEAD[h])}</label><input name="s_${h}" inputmode="decimal" value="${r.splits[h] != null ? toNum(r.splits[h]) : ''}"></div>`).join('')}</div>
        <label>Reason</label><input name="reason" required maxlength="300" placeholder="e.g. the bank statement shows ₹1,00,000 on 12 Aug">`,
      async (y) => { const splits = {}; for (const h of Object.keys(HEAD)) splits[h] = y['s_' + h] || ''; await api('/api/changes', { action: 'receipt', id: r.id, amount: y.amount, date: y.date, splits, reason: y.reason }); toast('Sent to Rafi Sir and Sameer for approval.'); receipts(); });
    }));
    document.querySelectorAll('[data-resplit]').forEach((x) => (x.onclick = () => {
      const r = d.rows.find((y) => y.id === +x.dataset.resplit); if (!r) return;
      dialog(`<h2>Correct the split · ${esc(r.unit_no || '')} · ${inr(r.amount, 2)}</h2><p class="small muted">The receipt and its number stay the same; the old and new split are kept in the audit log.</p>
        <div class="row3">${Object.keys(HEAD).map((h) => `<div><label>${esc(HEAD[h])}</label><input name="s_${h}" inputmode="decimal" value="${r.splits[h] != null ? toNum(r.splits[h]) : ''}"></div>`).join('')}</div>
        <label>Reason</label><input name="reason" required maxlength="300" placeholder="e.g. ₹23,810 of it was GST">`,
      async (y) => { const splits = {}; for (const h of Object.keys(HEAD)) if (y['s_' + h]) splits[h] = y['s_' + h]; const o = await api('/api/receipts', { action: 'resplit', id: r.id, splits, reason: y.reason }); toast(o.pendingApproval ? 'Sent to Rafi Sir and Sameer for approval; the split changes once approved.' : 'Split corrected.'); receipts(); });
    }));
    const pickFlat = async (line) => {
      const b = await api(`/api/bookings?project=${proj}`);
      const choices = b.rows.filter((r) => r.status === 'active').map((r) => ({ id: r.id, label: `${r.unit_no} · ${r.buyers || ''}` }));
      receiptForm(null, receipts, choices, line);
    };
    if ($('#new')) $('#new').onclick = () => pickFlat(null);
    document.querySelectorAll('[data-bline]').forEach((x) => (x.onclick = () => pickFlat(BL.rows.find((l) => l.id === +x.dataset.bline))));
  }

  // ---------- stages & demands ----------
  async function demands(siteView) {
    if (!proj) return noProject();
    const d = await api(`/api/demands?project=${proj}${siteView ? '&site=1' : ''}`);
    const done = (bid, s) => d.done.find((x) => x.building_id === bid && x.stage_name === s);
    // the site's page: the stages only, nothing about money
    if (d.site) {
      $('#page').innerHTML = `<div class="page-head"><div><h1>Construction stages</h1><p class="muted">Record each stage the day it is complete, with who certified it. The CRM team is told and takes it from there.</p></div>
        <div class="actions" style="margin:0">${can('stage.record') ? '<button id="stage">Record a completed stage</button>' : ''}</div></div>
        <div class="panel table-wrap"><table><tr><th>Stage</th>${d.buildings.map((b) => `<th>${esc(b.name)}</th>`).join('')}</tr>
          ${d.stages.map((st) => `<tr><td>${esc(st.name)}</td>${d.buildings.map((b) => { const x = done(b.id, st.name); return `<td>${x ? `<span class="pill good">done ${fmtD(x.completed_on)}</span><div class="small muted">${esc(x.certified_by || '')}${x.recorded_by ? ' · recorded by ' + esc(x.recorded_by) : ''}</div>` : '<span class="muted">—</span>'}</td>`; }).join('')}</tr>`).join('')}</table></div>`;
      if ($('#stage')) $('#stage').onclick = () => dialog(`<h2>Record a completed stage</h2>
        <div class="row"><div><label>Building</label><select name="buildingId">${d.buildings.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></div><div><label>Stage</label><select name="stageName">${d.stages.map((x) => `<option>${esc(x.name)}</option>`).join('')}</select></div></div>
        <div class="row"><div><label>Completed on</label><input type="date" name="completedOn" max="${todayIso()}" required></div><div><label>Certified by (architect / engineer)</label><input name="certifiedBy"></div></div>`,
      async (x) => { await api('/api/demands', { action: 'stage.complete', ...x }); toast('Stage recorded. The CRM team takes it from here.'); demands(true); });
      return;
    }
    $('#page').innerHTML = `<div class="page-head"><div><h1>Stages & demands</h1><p class="muted">Site records a stage as complete; CRM prepares the demand run; Head CRM approves it. Buyers pay within ${d.daysToPay} days.</p></div>
      <div class="actions" style="margin:0">${can('stage.record') ? '<button class="ghost" id="stage">Record a completed stage</button>' : ''}${can('demand.raise') ? '<button class="ghost" id="pre">Pre-demand notice</button><button id="run">Prepare a demand run</button>' : ''}${can('demand.approve') ? '<button class="ghost" id="days">Days to pay</button>' : ''}</div></div>
      <div class="panel table-wrap"><h2>Construction stages</h2><table><tr><th>Stage</th>${d.buildings.map((b) => `<th>${esc(b.name)}</th>`).join('')}</tr>
        ${d.stages.map((s) => `<tr><td>${esc(s.name)} <span class="muted">(${toNum(s.pct)}%)</span></td>${d.buildings.map((b) => { const x = done(b.id, s.name); return `<td>${x ? `<span class="pill good" title="${esc([x.certified_by ? 'Certified by ' + x.certified_by : '', x.recorded_by ? 'recorded by ' + x.recorded_by : ''].filter(Boolean).join(', '))}">done ${fmtD(x.completed_on)}</span>${!x.raised && anyOf('stage.record', 'demand.approve') ? ` <button class="link small" data-undo="${x.id}" title="Recorded by mistake? Remove it (only before any demand is raised on it)">Remove</button>` : ''}` : '<span class="muted">—</span>'}</td>`; }).join('')}</tr>`).join('')}</table></div>
      ${d.schedule ? `<div class="panel table-wrap"><h2>Payment schedule</h2><p class="muted small">What each stage of the payment plan is worth across all live bookings, and how much of it has come in. Each buyer's AV and TDS received is applied to their stages in order.</p>
        <table><tr><th>Stage</th><th class="num">%</th><th class="num">Due</th><th class="num">GST on it</th><th class="num">Received (AV + TDS)</th><th class="num">Balance</th></tr>
        ${[...d.schedule.rows, d.schedule.total].map((r, i, a) => `<tr class="${i === a.length - 1 ? 'tot' : ''}"><td>${i === a.length - 1 ? '<b>Total</b>' : esc(r.stage)}</td><td class="num">${Math.round(r.pct * 1000) / 10}%</td><td class="num">${inr(r.due)}</td><td class="num">${inr(r.gst)}</td><td class="num">${inr(r.received)}</td><td class="num ${r.balance > 1000 ? 'bad-t' : ''}">${inr(r.balance)}</td></tr>`).join('')}</table></div>` : ''}
      <div class="panel table-wrap"><h2>Demand runs</h2><table><tr><th>Building</th><th>Stage</th><th>Demand date</th><th>Due</th><th class="num">Letters</th><th class="num">Total</th><th>Status</th><th>Prepared by</th><th>Approved by</th></tr>
        ${d.runs.map((r) => `<tr class="click" data-r="${r.id}"><td>${esc(r.building || '')}</td><td>${esc(r.stage_name)}</td><td>${fmtD(r.demand_date)}</td><td>${fmtD(r.due_date)}</td><td class="num">${r.status === 'draft' ? '—' : r.letters}</td><td class="num">${r.status === 'draft' ? '—' : inr(r.total)}</td>
          <td>${r.status === 'draft' ? '<span class="pill">waiting for approval</span>' : r.status === 'approved' ? '<span class="pill good">raised</span>' : '<span class="pill grey">cancelled</span>'}</td><td>${esc(r.created_by_name || 'Sample')}</td><td>${esc(r.approved_by_name || '')}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No demand runs yet.</td></tr>'}</table></div>
      <div class="panel table-wrap"><h2>Pre-demand notices</h2><p class="muted small">Advance word to buyers, about two weeks ahead, that a stage's demand is coming and what to keep ready. Nothing is charged.</p>
        <table><tr><th>Building</th><th>Stage</th><th>Demand expected</th><th class="num">Buyers</th><th>Status</th><th>Prepared by</th><th>Approved by</th></tr>
        ${(d.pre || []).map((r) => `<tr class="click" data-pre="${r.id}"><td>${esc(r.building_name || r.building || '')}</td><td>${esc(r.stage_name)}</td><td>${fmtD(r.expected_date)}</td><td class="num">${r.status === 'approved' ? `${r.sent} of ${r.items} sent` : '—'}</td>
          <td>${r.status === 'draft' ? '<span class="pill">waiting for approval</span>' : r.status === 'approved' ? '<span class="pill good">sent</span>' : '<span class="pill grey">cancelled</span>'}</td><td>${esc(r.created_by_name || '')}</td><td>${esc(r.approved_by_name || '')}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No pre-demand notices yet.</td></tr>'}</table></div>`;
    document.querySelectorAll('tr[data-r]').forEach((tr) => (tr.onclick = () => go(`#/run/${tr.dataset.r}`)));
    document.querySelectorAll('tr[data-pre]').forEach((tr) => (tr.onclick = () => go(`#/pre/${tr.dataset.pre}`)));
    if ($('#pre')) $('#pre').onclick = () => {
      // stages not yet demanded for that building (a pre-notice goes out before the stage is complete)
      const raised = (bid, s) => d.runs.some((r) => r.building_id === bid && r.stage_name === s && r.status === 'approved');
      const opts = d.buildings.flatMap((b) => d.stages.filter((s) => !raised(b.id, s.name)).map((s) => ({ b, s: s.name, pct: s.pct })));
      const in14 = new Date(Date.now() + 14 * 864e5 + 5.5 * 36e5).toISOString().slice(0, 10);
      dialog(`<h2>Pre-demand notice</h2><p class="muted">Tells every buyer in the building that this stage's demand is coming, with the amount to keep ready (instalment + GST, plus anything already pending). Head CRM approves it before it goes out.</p>
        <label>Building and stage</label><select name="pick">${opts.map((o, i) => `<option value="${i}">${esc(o.b.name)} · ${esc(o.s)} (${toNum(o.pct)}%)</option>`).join('')}</select>
        <label>Demand expected on</label><input type="date" name="expectedDate" value="${in14}" min="${todayIso()}" required>
        <label>Extra line for the letter (optional)</label><textarea name="note" rows="2" maxlength="600" placeholder="e.g. Our CRM team will call you to confirm your payment plan."></textarea>`,
      async (x) => { const o = opts[+x.pick]; const out = await api('/api/demands', { action: 'pre.create', buildingId: o.b.id, stageName: o.s, expectedDate: x.expectedDate, note: x.note }); go(`#/pre/${out.id}`); });
    };
    document.querySelectorAll('[data-undo]').forEach((x) => (x.onclick = async () => {
      const reason = prompt('Remove this stage record? Any draft demand run for it is cancelled too. Reason (e.g. recorded by mistake, a test):');
      if (!reason) return;
      try { await api('/api/demands', { action: 'stage.undo', id: +x.dataset.undo, reason }); toast('Stage record removed.'); demands(); } catch (e) { alert(e.message); }
    }));
    const bOpts = d.buildings.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
    if ($('#stage')) $('#stage').onclick = () => dialog(`<h2>Record a completed stage</h2>
      <div class="row"><div><label>Building</label><select name="buildingId">${bOpts}</select></div><div><label>Stage</label><select name="stageName">${d.stages.map((s) => `<option>${esc(s.name)}</option>`).join('')}</select></div></div>
      <div class="row"><div><label>Completed on</label><input type="date" name="completedOn" max="${todayIso()}" required></div><div><label>Certified by (architect / engineer)</label><input name="certifiedBy"></div></div>`,
    async (x) => { await api('/api/demands', { action: 'stage.complete', ...x }); toast('Stage recorded. CRM can now prepare the demand run.'); demands(); });
    if ($('#run')) $('#run').onclick = () => {
      // only stages still to be demanded: one already raised for the building is not offered again
      const ready = d.buildings.flatMap((b) => d.done.filter((x) => x.building_id === b.id && !x.raised).map((x) => ({ b, s: x.stage_name })));
      if (!ready.length) {
        const next = d.buildings.map((b) => { const s = d.stages.find((st) => !d.done.some((x) => x.building_id === b.id && x.stage_name === st.name)); return s ? `${esc(b.name)}: ${esc(s.name)} (${toNum(s.pct)}%)` : null; }).filter(Boolean);
        return dialog(`<h2>Nothing ready to demand</h2><p>Every stage site has recorded as complete has already been demanded.</p>${next.length ? `<p>Next stage in the payment plan:</p><ul>${next.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}<p class="muted">Once site (or the Admin) records that stage with its date and the architect's certificate (Record a completed stage), it shows here.</p>`, async () => {});
      }
      dialog(`<h2>Prepare a demand run</h2><p class="muted">Only stages site has recorded as complete are listed. Buyers who already have this stage demanded are skipped.</p>
        <label>Building and stage</label><select name="pick">${ready.map((r, i) => `<option value="${i}">${esc(r.b.name)} · ${esc(r.s)}</option>`).join('')}</select>
        <label>Demand date</label><input type="date" name="demandDate" value="${todayIso()}">`,
      async (x) => { const r = ready[+x.pick]; const out = await api('/api/demands', { action: 'run.create', buildingId: r.b.id, stageName: r.s, demandDate: x.demandDate }); go(`#/run/${out.id}`); });
    };
    if ($('#days')) $('#days').onclick = () => dialog(`<h2>Days to pay</h2><label>Days after the demand date</label><input name="daysToPay" type="number" min="1" max="90" value="${d.daysToPay}">`,
      async (x) => { await api('/api/demands', { action: 'settings', ...x }); demands(); });
  }

  // A PDF or a photo as page images (JPEG, base64), made here in the browser: the server keeps no PDF library.
  async function filePages(file) {
    const jpeg = (c) => c.toDataURL('image/jpeg', 0.82).split(',')[1];
    const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.ceil(w); c.height = Math.ceil(h); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); return [c, x]; };
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      await loadScript('/vendor/pdfjs/pdf.js');
      const lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.js';
      const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, disableFontFace: true }).promise;
      if (pdf.numPages > 12) throw new Error('The certificate has more than 12 pages.');
      const out = [];
      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p), v1 = page.getViewport({ scale: 1 });
        const v = page.getViewport({ scale: Math.min(2.5, 1700 / Math.max(v1.width, v1.height)) });
        const [c, x] = canvas(v.width, v.height); await page.render({ canvasContext: x, viewport: v }).promise; out.push(jpeg(c));
      }
      return out;
    }
    if (/^image\//.test(file.type)) {
      const bmp = await createImageBitmap(file), k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
      const [c, x] = canvas(bmp.width * k, bmp.height * k); x.drawImage(bmp, 0, 0, c.width, c.height); return [jpeg(c)];
    }
    throw new Error('Choose a PDF or a photo (JPG or PNG).');
  }

  async function runPage(id) {
    const d = await api(`/api/demands?run=${id}`);
    const r = d.run, W = d.whatsapp || {}, Lt = d.letters;
    const total = d.rows.reduce((a, x) => a + toNum(x.amount), 0), gst = d.rows.reduce((a, x) => a + toNum(x.gst), 0);
    const edit = anyOf('demand.raise', 'demand.approve') && r.status !== 'cancelled';
    const waLine = !W.connected ? '<span class="bad-t">WhatsApp is not connected to the ERP yet</span>, so letters go by email only. It needs the WhatsApp keys added in Vercel (Click Connect, or Meta directly: see Set-up → Inbox).'
      : !W.template ? '<span class="bad-t">No WhatsApp template is set in Letter settings.</span>'
      : `WhatsApp through ${esc(W.provider)}: the demand letter PDF${d.attach ? ' with the certificate' : ''} goes to every buyer's mobile${W.live ? '' : ` (test version: only to ${esc(W.testMobile || 'the test mobile in Letter settings')})`}.`;
    $('#page').innerHTML = `<p class="crumbs"><a href="#/demands">Stages & demands</a> › ${esc(r.building || '')} · ${esc(r.stage_name)}</p>
      <div class="page-head"><div><h1>${esc(r.building || '')} · ${esc(r.stage_name)}</h1><p class="muted">Demand date ${fmtD(r.demand_date)} · due ${fmtD(r.due_date)} · ${r.status === 'draft' ? 'waiting for approval: these buyers will be charged' : r.status === 'approved' ? 'raised' : 'cancelled'}</p></div>
      <div class="actions" style="margin:0">${r.status === 'draft' && can('demand.approve') ? '<button id="ok">Approve and raise demands</button>' : ''}${r.status === 'draft' && anyOf('demand.raise', 'demand.approve') ? '<button class="ghost" id="cancel">Cancel run</button>' : ''}</div></div>
      <div class="panel"><div class="kpis">${kpi(d.rows.length, 'buyers')}${kpi(inr(total), 'demand amount')}${kpi(inr(gst), 'GST')}${Lt ? kpi(Lt.emailed, 'emailed') + kpi(Lt.whatsapp, 'on WhatsApp', W.connected && Lt.whatsapp < Lt.n ? 'bad' : '') : ''}</div></div>
      <div class="panel"><h2>Architect's certificate</h2>
        ${d.attach ? `<p>📎 <a href="/api/demands?runAttach=${r.id}" target="_blank" rel="noopener"><b>${esc(d.attach.name)}</b></a> · ${d.attach.pages} page${d.attach.pages > 1 ? 's' : ''}. It goes with every demand letter of this run: attached to the email, and after the letter on WhatsApp and in print.</p>`
          : `<p class="small muted">Not attached yet. Upload the architect's certificate for this stage (PDF or a photo) ${r.status === 'draft' ? 'before approving' : ''}; it then goes with every demand letter of this run.</p>`}
        ${r.status === 'approved' ? `<p class="small muted">The letters were made when the run was approved${d.attach ? '' : '; emails already sent did not have it, but WhatsApp and printing from now on will'}.</p>` : ''}
        ${edit ? `<div class="actions" style="margin:0"><label class="btn ghost" style="cursor:pointer">${d.attach ? 'Replace' : 'Upload'} the certificate<input type="file" id="attF" accept="application/pdf,image/*" hidden></label>${d.attach ? '<button class="ghost" id="attX">Remove</button>' : ''}<span class="small muted" id="attMsg"></span></div>` : ''}</div>
      <div class="panel"><h2>Email and WhatsApp</h2>
        <p class="small">Email: ${d.mail && d.mail.cannot ? `<span class="bad-t">${esc(d.mail.cannot)}</span>` : `every buyer with an email address gets the letter${d.attach ? ' and the certificate' : ''} by email${d.mail && !d.mail.live ? ` (test version: only to ${esc(d.mail.testEmail || 'the test address')})` : ''}.`}<br>${waLine}</p>
        ${Lt ? `<p class="small">${Lt.n} letters · ${Lt.emailed} emailed · ${Lt.whatsapp} sent on WhatsApp${Lt.wa_failed ? ` · <span class="bad-t">${Lt.wa_failed} could not go on WhatsApp${Lt.wa_error ? ' (' + esc(Lt.wa_error) + ')' : ''}</span>` : ''} · <a href="#/letters">Demand letters page</a></p>
          ${W.connected && W.template && Lt.whatsapp < Lt.n ? `<div class="actions" style="margin:0"><button id="waGo">Send on WhatsApp now (${Lt.n - Lt.whatsapp} left)</button><span class="small muted" style="align-self:center">The rest also go by themselves every 5 minutes.</span></div>` : ''}` : ''}</div>
      <div class="panel table-wrap"><table><tr><th>Unit</th><th>Buyer</th><th class="num">%</th><th class="num">Amount</th><th class="num">GST</th></tr>
        ${d.rows.map((x) => `<tr><td><a href="#/booking/${x.booking_id}">${esc(x.unit_no)}</a></td><td>${esc(x.buyers || '')}</td><td class="num">${toNum(x.pct)}%</td><td class="num">${inr(x.amount, 2)}</td><td class="num">${inr(x.gst, 2)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No buyers to charge.</td></tr>'}</table></div>`;
    if ($('#attF')) $('#attF').onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      const msg = $('#attMsg');
      try {
        msg.textContent = 'Reading the file…';
        const pages = await filePages(file);
        for (let i = 0; i < pages.length; i++) { msg.textContent = `Uploading page ${i + 1} of ${pages.length}…`; await api('/api/demands', { action: 'run.page', id: r.id, i, total: pages.length, name: file.name.replace(/\.[a-z0-9]+$/i, ''), data: pages[i] }); }
        toast(`Certificate attached (${pages.length} page${pages.length > 1 ? 's' : ''}).`); runPage(id);
      } catch (err) { msg.textContent = ''; alert(err.message); }
    };
    if ($('#attX')) $('#attX').onclick = async () => { if (!confirm('Remove the certificate from this run?')) return; try { await api('/api/demands', { action: 'run.unattach', id: r.id }); runPage(id); } catch (e) { alert(e.message); } };
    if ($('#waGo')) $('#waGo').onclick = async (e) => {
      e.target.disabled = true; e.target.textContent = 'Sending…';
      try { const o = await api('/api/demands', { action: 'run.whatsapp', id: r.id }); toast(`${o.sent} sent on WhatsApp${o.errors ? `, ${o.errors} could not be sent${o.firstError ? ' (' + o.firstError + ')' : ''}` : ''}${o.left ? `. ${o.left} left: press again or they go by themselves` : ''}.`, 9000); runPage(id); } catch (err) { alert(err.message); runPage(id); }
    };
    if ($('#ok')) $('#ok').onclick = async () => { if (!confirm(`Raise ${d.rows.length} demands totalling ${inr(total)} plus GST?${d.attach ? '' : "\n\nNo architect's certificate is attached: the letters will go without it."}`)) return; try { const o = await api('/api/demands', { action: 'run.approve', id: r.id }); const L = o.letters || {}; toast(`${o.raised} demands raised. ` + (L.error ? 'Letters: ' + L.error : L.notEmailed ? `${L.letters} letters ready on the Demand letters page (${L.notEmailed})` : L.letters ? `${L.emailed} letters emailed${L.waiting ? ', ' + L.waiting + ' more within 5 minutes' : ''}${L.whatsapp ? ', ' + L.whatsapp + ' WhatsApps sent' : L.whatsappNote ? ' (WhatsApp: ' + L.whatsappNote + ')' : ''}${L.noEmail ? `. ${L.noEmail} buyer${L.noEmail > 1 ? 's have' : ' has'} no email: see Print and courier on Today` : ''}${L.errors ? ', ' + L.errors + ' could not be sent' : ''}.` : ''), 9000); runPage(id); } catch (e) { alert(e.message); } };
    if ($('#cancel')) $('#cancel').onclick = async () => { if (!confirm('Cancel this draft run?')) return; try { await api('/api/demands', { action: 'run.cancel', id: r.id }); go('#/demands'); } catch (e) { alert(e.message); } };
  }

  // Parking inventory: total spaces (set here), allotted (the spaces on each live booking) and the balance free.
  async function parkingPage() {
    if (!proj) return noProject();
    const d = await api(`/api/units?parking=1&project=${proj}`);
    const edit = can('inventory.edit');
    $('#page').innerHTML = `<div class="page-head"><div><h1>Parking</h1><p class="muted">Allotted spaces come from each booking (its number of car parks). Set the total once; the balance is what is still free to sell.</p></div>
      ${edit ? '<div class="actions" style="margin:0"><button id="pkSet">Set total spaces</button></div>' : ''}</div>
      <div class="panel"><div class="kpis">${kpi(d.total || '—', 'total spaces')}${kpi(d.allotted, 'allotted to flats')}${kpi(d.total ? d.balance : '—', 'balance free', d.total && d.balance < 0 ? 'bad' : '')}</div>
        ${!d.total ? '<p class="small muted" style="margin:8px 0 0">The total number of spaces is not set yet.</p>' : d.balance < 0 ? `<p class="small bad-t" style="margin:8px 0 0">${-d.balance} more spaces are allotted than the total. Check the bookings or the total.</p>` : ''}
        ${d.updatedBy ? `<p class="small muted" style="margin:8px 0 0">Total set by ${esc(d.updatedBy)} on ${fmtD(String(d.updatedAt).slice(0, 10))}${d.note ? ': ' + esc(d.note) : ''}.</p>` : ''}</div>
      ${d.byWing.length > 1 ? `<div class="panel table-wrap"><h2>By wing</h2><table><tr><th>Wing</th><th class="num">Total</th><th class="num">Allotted</th><th class="num">Balance</th></tr>
        ${d.byWing.map((w) => `<tr><td>${esc(w.wing)} Wing</td><td class="num">${w.total ?? '—'}</td><td class="num">${w.allotted}</td><td class="num ${w.balance != null && w.balance < 0 ? 'bad-t' : ''}">${w.balance ?? '—'}</td></tr>`).join('')}</table></div>` : ''}
      <div class="panel table-wrap"><h2>Flats with parking (${d.rows.length})</h2><input class="search" id="pq" placeholder="Search flat or buyer">
        <table><tr><th>Flat</th><th>Buyer</th><th class="num">Spaces</th><th>Status</th></tr>
        ${d.rows.map((r) => `<tr class="click" data-b="${r.booking_id}" data-s="${esc((r.unit_no + ' ' + (r.buyers || '')).toLowerCase())}"><td><b>${esc(r.unit_no)}</b></td><td>${esc(r.buyers || '')}</td><td class="num">${r.parking}</td><td>${r.status === 'pending' ? '<span class="pill">waiting for approval</span>' : '<span class="pill good">booked</span>'}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No booking has parking yet.</td></tr>'}</table></div>`;
    document.querySelectorAll('tr[data-b]').forEach((tr) => (tr.onclick = () => go(`#/booking/${tr.dataset.b}`)));
    $('#pq').oninput = (e) => { const q = e.target.value.toLowerCase(); document.querySelectorAll('tr[data-s]').forEach((tr) => (tr.style.display = tr.dataset.s.includes(q) ? '' : 'none')); };
    if ($('#pkSet')) $('#pkSet').onclick = () => dialog(`<h2>Total parking spaces</h2><label>Total spaces in the project</label><input name="total" inputmode="numeric" value="${d.total || ''}" required>
      ${d.byWing.length > 1 ? `<p class="small muted">By wing (optional)</p><div class="row">${d.byWing.map((w) => `<div><label>${esc(w.wing)} Wing</label><input name="w_${esc(w.wing)}" inputmode="numeric" value="${w.total ?? ''}"></div>`).join('')}</div>` : ''}
      <label>Note (optional)</label><input name="note" value="${esc(d.note || '')}" placeholder="e.g. as per the approved plan, incl. stack parking">`,
    async (x) => { const byWing = Object.fromEntries(Object.entries(x).filter(([k]) => k.startsWith('w_')).map(([k, v]) => [k.slice(2), v])); await api('/api/units', { action: 'parking.set', projectId: proj, total: x.total, byWing, note: x.note }); toast('Saved.'); parkingPage(); });
  }

  // Buyers' banks for the "Bank" field on receipts (4 Nov meeting: one list, so names are spelt the same way)
  const INDIAN_BANKS = ["State Bank of India", "HDFC Bank", "ICICI Bank", "Axis Bank", "Kotak Mahindra Bank", "Bank of Baroda", "Punjab National Bank", "Canara Bank", "Union Bank of India", "Bank of India", "Indian Bank", "Central Bank of India", "Bank of Maharashtra", "Indian Overseas Bank", "UCO Bank", "Punjab & Sind Bank", "IDBI Bank", "Yes Bank", "IndusInd Bank", "IDFC First Bank", "Federal Bank", "RBL Bank", "South Indian Bank", "Karnataka Bank", "Karur Vysya Bank", "City Union Bank", "DCB Bank", "Bandhan Bank", "CSB Bank", "Tamilnad Mercantile Bank", "Dhanlaxmi Bank", "Jammu & Kashmir Bank", "Nainital Bank", "AU Small Finance Bank", "Equitas Small Finance Bank", "Ujjivan Small Finance Bank", "Jana Small Finance Bank", "Suryoday Small Finance Bank", "Saraswat Co-operative Bank", "Cosmos Co-operative Bank", "Shamrao Vithal Co-operative Bank (SVC)", "TJSB Sahakari Bank", "Abhyudaya Co-operative Bank", "Bharat Co-operative Bank", "NKGSB Co-operative Bank", "Janata Sahakari Bank", "Kalupur Commercial Co-operative Bank", "The Mumbai District Central Co-operative Bank", "Standard Chartered Bank", "HSBC", "Citibank", "DBS Bank", "Deutsche Bank", "Barclays Bank", "Bank of America", "Emirates NBD", "Mashreq Bank", "Doha Bank", "State Bank of Mauritius", "HDFC Ltd (home loan)", "LIC Housing Finance", "Bajaj Housing Finance", "PNB Housing Finance", "Tata Capital Housing Finance", "Aditya Birla Housing Finance", "ICICI Home Finance", "Axis Bank (home loan)", "SBI (home loan)", "Kotak (home loan)", "L&T Finance", "Piramal Capital & Housing Finance", "Aavas Financiers", "Aadhar Housing Finance", "India Post Payments Bank", "Paytm Payments Bank", "Airtel Payments Bank"];

  async function prePage(id, show) {
    const d = await api(`/api/demands?pre=${id}`);
    const n = d.notice, draft = n.status === 'draft';
    const sum = (k) => d.rows.reduce((a, x) => a + toNum(x[k]), 0);
    // where each letter stands (18 Nov 2026: filter to the buyers the email did not reach, export, print, courier)
    const st = (x) => (x.sent_via === 'email' && x.sent_at ? 'emailed' : x.sent_via === 'courier' ? 'couriered' : x.send_error || !x.has_email ? 'not' : 'pending');
    const TABS = [['all', 'All'], ['not', 'Not emailed (no email or failed)'], ['emailed', 'Emailed'], ['pending', 'Being emailed'], ['couriered', 'Couriered']];
    const cnt = (k) => (k === 'all' ? d.rows.length : d.rows.filter((x) => st(x) === k).length);
    show = draft ? 'all' : show || (cnt('not') ? 'not' : 'all');
    const rows = d.rows.filter((x) => show === 'all' || st(x) === show);
    const unsent = rows.filter((x) => x.id && !x.sent_at);
    const banner = d.mail.cannot ? `<div class="note">${esc(d.mail.cannot)} The notices can still be printed.</div>` : !d.mail.live ? `<div class="note">Test version: emails go <b>only</b> to ${esc(d.mail.testEmail || 'the test address')}, never to buyers.</div>` : '';
    const label = { emailed: 'emailed', couriered: 'couriered', pending: 'being emailed', not: 'not emailed' };
    $('#page').innerHTML = `<p class="crumbs"><a href="#/demands">Stages & demands</a> › Pre-demand notice</p>
      <div class="page-head"><div><h1>${esc(n.building_name)} · ${esc(n.stage_name)}</h1><p class="muted">Pre-demand notice · demand expected ${fmtD(n.expected_date)} · ${draft ? 'waiting for approval' : n.status === 'approved' ? `approved by ${esc(n.approved_by_name || '')} ${fmtD(n.approved_at)}` : 'cancelled'}${n.created_by_name ? ' · prepared by ' + esc(n.created_by_name) : ''}</p></div>
      <div class="actions" style="margin:0">${draft && can('demand.approve') ? '<button id="ok">Approve and send</button>' : ''}${draft && anyOf('demand.raise', 'demand.approve') ? '<button class="ghost" id="cancel">Cancel</button>' : ''}</div></div>
      ${banner}
      ${n.note ? `<div class="panel"><b>Extra line:</b> ${esc(n.note)}</div>` : ''}
      <div class="panel"><div class="kpis">${kpi(d.rows.length, 'buyers')}${kpi(inr(sum('instalment')), 'instalments')}${kpi(inr(sum('gst')), 'GST')}${kpi(inr(sum('arrears')), 'already pending', sum('arrears') > 0 ? 'bad' : '')}${kpi(inr(sum('total')), 'to keep ready')}${draft ? kpi(d.rows.filter((x) => !x.has_email).length, 'no email: print') : kpi(cnt('emailed'), 'emailed') + kpi(cnt('not'), 'not emailed', cnt('not') ? 'bad' : '') + kpi(cnt('couriered'), 'couriered')}</div></div>
      ${draft ? '' : `<div class="tabs">${TABS.map(([k, l]) => `<button class="tab ${k === show ? 'on' : ''}" data-pt="${k}">${l} (${cnt(k)})</button>`).join('')}</div>
      <div class="panel"><div class="actions" style="margin:0"><span class="small muted" style="align-self:center">${rows.length} ${show === 'all' ? 'letters' : label[show] || ''}:</span>
        ${rows.some((x) => x.id) ? `<a class="btn" href="/api/demands?prePdf=${rows.filter((x) => x.id).map((x) => x.id).join(',')}" target="_blank" rel="noopener">Print these letters (one PDF)</a>` : ''}
        ${rows.length ? '<button class="ghost" id="preX">Export this list to Excel (address and phone)</button>' : ''}
        ${unsent.length && show === 'not' && anyOf('demand.raise', 'demand.approve') ? `<button class="ghost" id="couriered">Mark these ${unsent.length} as couriered</button>` : ''}</div>
        ${show === 'not' ? '<p class="small muted" style="margin:8px 0 0">No email address on file, or the email could not be delivered. Print, courier, then mark them as couriered.</p>' : ''}</div>`}
      <div class="panel table-wrap"><table><tr><th>Unit</th><th>Buyer</th><th class="num">%</th><th class="num">Instalment</th><th class="num">GST</th><th class="num">Already pending</th><th class="num">Keep ready</th><th>${draft ? 'Preview' : 'Sent'}</th></tr>
        ${rows.map((x) => `<tr><td><a href="#/booking/${x.booking_id}">${esc(x.unit_no)}</a></td><td>${esc(x.buyers || '')}${x.has_email ? '' : ' <span class="pill grey">no email</span>'}${!draft && (x.address || x.phone) ? `<br><span class="small muted">${esc([x.address, x.phone].filter(Boolean).join(' · '))}</span>` : ''}</td><td class="num">${toNum(x.pct)}%</td><td class="num">${inr(x.instalment)}</td><td class="num">${inr(x.gst)}</td><td class="num ${toNum(x.arrears) > 0 ? 'bad-t' : ''}">${toNum(x.arrears) ? inr(x.arrears) : ''}</td><td class="num"><b>${inr(x.total)}</b></td>
          <td class="small">${draft ? `<a href="/api/demands?prePreview=${n.id}&booking=${x.booking_id}" target="_blank" rel="noopener">letter</a>` : `<a href="/api/demands?prePdf=${x.id}" target="_blank" rel="noopener">letter</a> · ${x.sent_at ? `${esc(x.sent_via || '')} ${fmtD(x.sent_at)}` : x.send_error ? `<span class="bad-t">${esc(x.send_error)}</span>` : x.has_email ? 'being emailed' : 'to courier'}`}</td></tr>`).join('') || `<tr><td colspan="8" class="muted">${d.rows.length ? 'None in this list.' : 'No buyers are waiting for this stage.'}</td></tr>`}</table></div>`;
    document.querySelectorAll('.tab[data-pt]').forEach((x) => (x.onclick = () => prePage(id, x.dataset.pt)));
    if ($('#preX')) $('#preX').onclick = () => {
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const head = ['Unit', 'Buyer', 'Mailing address', 'Phone', 'Email sent to', '%', 'Instalment', 'GST', 'Already pending', 'Keep ready', 'Status', 'Note'];
      const csv = [head, ...rows.map((x) => [x.unit_no, x.buyers, x.address, x.phone, x.sent_via === 'email' ? x.sent_to : '', toNum(x.pct), toNum(x.instalment), toNum(x.gst), toNum(x.arrears), toNum(x.total), label[st(x)], x.send_error || (x.has_email ? '' : 'no email on file')])].map((r) => r.map(q).join(',')).join('\r\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
      a.download = `pre-demand_${n.building_name}_${n.stage_name}_${show}_${todayIso()}.csv`.replace(/[^\w.-]+/g, '_'); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
    if ($('#ok')) $('#ok').onclick = async () => {
      if (!confirm(`Send the pre-demand notice to ${d.rows.length} buyers of ${n.building_name}? Nothing is charged; it tells them the ${n.stage_name} demand is expected around ${fmtD(n.expected_date)}.`)) return;
      try { const o = await api('/api/demands', { action: 'pre.approve', id: n.id }); toast(`${o.notices} notices saved. ` + (o.notEmailed ? `Not emailed: ${o.notEmailed}` : `${o.emailed} emailed${o.waiting ? ', ' + o.waiting + ' more within 5 minutes' : ''}${o.noEmail ? `. ${o.noEmail} have no email: print them from this page` : ''}${o.errors ? ', ' + o.errors + ' could not be sent' : ''}.`), 9000); prePage(id); } catch (e) { alert(e.message); }
    };
    if ($('#cancel')) $('#cancel').onclick = async () => { if (!confirm('Cancel this pre-demand notice?')) return; try { await api('/api/demands', { action: 'pre.cancel', id: n.id }); go('#/demands'); } catch (e) { alert(e.message); } };
    if ($('#couriered')) $('#couriered').onclick = async () => { if (!confirm(`Mark ${unsent.length} letters as sent by courier?`)) return; try { const o = await api('/api/demands', { action: 'pre.couriered', id: n.id, itemIds: unsent.map((x) => x.id) }); toast(`${o.couriered} marked as couriered.`); prePage(id, 'couriered'); } catch (e) { alert(e.message); } };
  }

  // ---------- ledgers ----------
  async function ledgers() {
    if (!proj) return noProject();
    const d = await api(`/api/ledger?project=${proj}`);
    const t = d.totals, filter = store.get('erp_lf') || 'overdue';
    const rows = d.rows.filter((r) => filter === 'all' || (filter === 'overdue' ? toNum(r.overdue) > 0 : toNum(r.advance) > 0))
      .sort((a, b) => (filter === 'overdue' ? (b.days_overdue || 0) - (a.days_overdue || 0) || toNum(b.overdue) - toNum(a.overdue) : a.unit_no.localeCompare(b.unit_no)));
    const ageMax = Math.max(...Object.values(d.ageing).map(toNum), 1);
    $('#page').innerHTML = `<div class="page-head"><div><h1>Customer ledgers</h1><p class="muted">As of ${fmtD(d.asOf)}. Outstanding = agreement value × stages demanded − (AV + TDS) received, the same as the CRM sheet.</p></div></div>
      <div class="panel"><div class="kpis">${kpi(t.bookings, 'live bookings')}${kpi(cr(t.agreementValue), 'agreement value')}${kpi(cr(t.demanded), 'demanded')}${kpi(cr(t.received), 'received')}
        ${kpi(cr(t.outstanding), 'outstanding')}${kpi(cr(t.overdue), 'overdue', toNum(t.overdue) > 0 ? 'bad' : '')}${kpi(cr(t.gstOutstanding), 'GST outstanding')}${kpi(cr(t.advance), 'paid ahead')}</div>
        <h2 style="margin-top:18px">Overdue by age</h2><div class="ageing">${Object.entries(d.ageing).filter(([k]) => k !== 'current').map(([k, v]) => `<div class="age"><span>${k} days</span><div class="bar"><i style="width:${(toNum(v) / ageMax) * 100}%"></i></div><b>${cr(v)}</b></div>`).join('')}</div></div>
      <div class="tabs">${[['overdue', 'Overdue'], ['advance', 'Paid ahead'], ['all', 'All']].map(([k, l]) => `<button class="tab ${k === filter ? 'on' : ''}" data-t="${k}">${l}</button>`).join('')}</div>
      <div class="panel table-wrap"><input class="search" id="q" placeholder="Search unit or buyer"><table><tr><th>Unit</th><th>Buyer</th><th class="num">Agreement value</th><th class="num">Demanded</th><th class="num">Received</th><th class="num">Outstanding</th><th class="num">Overdue</th><th class="num">Days</th><th>Oldest unpaid</th><th>Last receipt</th></tr>
      ${rows.map((r) => `<tr class="click" data-b="${r.booking_id}" data-s="${esc((r.unit_no + ' ' + (r.buyers || '')).toLowerCase())}"><td><b>${esc(r.unit_no)}</b></td><td>${esc(r.buyers || '')}</td><td class="num">${inr(r.agreement_value)}</td><td class="num">${inr(r.demanded)}</td><td class="num">${inr(r.credit_av)}</td>
        <td class="num">${inr(r.outstanding)}</td><td class="num ${toNum(r.overdue) > 0 ? 'bad-t' : ''}">${inr(r.overdue)}</td><td class="num">${r.days_overdue ?? ''}</td><td class="small">${esc(r.oldest_stage || '')}</td><td>${fmtD(r.last_receipt)}</td></tr>`).join('') || '<tr><td colspan="10" class="muted">Nothing here.</td></tr>'}</table></div>`;
    document.querySelectorAll('.tab[data-t]').forEach((x) => (x.onclick = () => { store.set('erp_lf', x.dataset.t); ledgers(); }));
    document.querySelectorAll('tr[data-b]').forEach((tr) => (tr.onclick = () => go(`#/statement/${tr.dataset.b}`)));
    $('#q').oninput = (e) => { const q = e.target.value.toLowerCase(); document.querySelectorAll('tr[data-s]').forEach((tr) => (tr.style.display = tr.dataset.s.includes(q) ? '' : 'none')); };
  }

  async function statementPage(id) {
    const d = await api(`/api/ledger?booking=${id}`);
    const h = d.head, bal = d.balance;
    $('#page').innerHTML = `<p class="crumbs no-print"><a href="#/flats">Flats &amp; buyers</a> › <a href="#/booking/${id}">${esc(h.unit_no)}</a> › Statement</p>
      <div class="actions no-print" style="margin:0 0 14px"><button id="print">Print / save as PDF</button><a class="btn ghost" href="#/booking/${id}">Open booking</a></div>
      <div class="statement panel">
        <div class="st-head"><div><b>${esc(h.company)}</b><br>${esc(h.project)}${h.rera_no ? ' · MahaRERA ' + esc(h.rera_no) : ''}</div><div class="right"><b>Statement of account</b><br>As of ${fmtD(d.asOf)}</div></div>
        <table class="kv"><tr><th>Buyer</th><td>${esc(h.buyers || '')}</td><th>Unit</th><td>${esc(h.unit_no)} · ${esc(h.building)} · ${esc(h.typology || '')} ${h.carpet_sqft ? toNum(h.carpet_sqft) + ' sq ft' : ''}</td></tr>
          <tr><th>Agreement value</th><td>${inr(d.booking.agreement_value, 2)}</td><th>Booking / registration</th><td>${fmtD(d.booking.booking_date)} / ${fmtD(d.booking.registration_date)}</td></tr></table>
        <table class="lines"><tr><th>Date</th><th>Particulars</th><th class="num">Demanded</th><th class="num">Received (AV + TDS)</th><th class="num">Balance</th><th class="num">GST demanded</th><th class="num">GST received</th><th class="num">GST balance</th></tr>
          ${d.lines.map((l) => `<tr><td>${fmtD(l.date)}</td><td>${esc(l.text)}${l.due ? `<br><span class="small muted">due ${fmtD(l.due)}</span>` : ''}</td><td class="num">${l.debit ? inr(l.debit, 2) : ''}</td><td class="num">${l.credit && toNum(l.credit) ? inr(l.credit, 2) : ''}</td><td class="num"><b>${inr(l.balance, 2)}</b></td>
            <td class="num">${l.gstDebit ? inr(l.gstDebit, 2) : ''}</td><td class="num">${l.gstCredit && toNum(l.gstCredit) ? inr(l.gstCredit, 2) : ''}</td><td class="num">${inr(l.gstBalance, 2)}</td></tr>`).join('')}</table>
        <div class="kpis">${kpi(inr(bal.demanded, 2), 'total demanded')}${kpi(inr(bal.credit_av, 2), 'total received')}${kpi(inr(bal.outstanding, 2), 'balance due')}${kpi(inr(bal.overdue, 2), 'overdue', toNum(bal.overdue) > 0 ? 'bad' : '')}${kpi(inr(bal.gst_outstanding, 2), 'GST due')}</div>
        ${d.oldest ? `<p class="small">Oldest unpaid demand: ${esc(d.oldest.stage)}, due ${fmtD(d.oldest.since)} (${d.oldest.days} days ago).</p>` : ''}
        <p class="small muted">Stamp duty and registration charges are shown on receipts but are not part of the balance. Please report any difference to the CRM team.</p></div>`;
    $('#print').onclick = () => window.print();
  }

  // ---------- demand letters ----------
  async function letters() {
    if (!proj) return noProject();
    const d = await api(`/api/letters?project=${proj}`);
    const s = d.settings, m = d.mail;
    const banner = !m.configured ? '<div class="note">The sending email account is not connected to the ERP yet, so letters can be printed or sent on WhatsApp, but not emailed.</div>'
      : !m.live ? `<div class="note">Test version: emails go <b>only</b> to ${s.testEmail ? esc(s.testEmail) : 'the test address (not set yet: open Letter settings)'}, never to buyers.</div>` : '';
    $('#page').innerHTML = `<div class="page-head"><div><h1>Demand letters</h1><p class="muted">Letters and reminders in the CRM team's format. Amounts come from the ledger: stages demanded minus (AV + TDS) received, plus GST due.</p></div>
      ${s.canEdit ? '<div class="actions" style="margin:0"><button class="ghost" id="settings">Letter settings</button></div>' : ''}</div>
      ${banner}
      ${d.courier && d.courier.length ? `<div class="panel" id="courier" style="margin-top:14px"><h3 style="margin:0 0 4px">Print and courier: ${d.courier.length} letter${d.courier.length > 1 ? 's' : ''}</h3>
        <p class="small muted" style="margin:0 0 8px">These buyers have no email address on file, so the letter could not be emailed. Print them, courier them, and ask for an email address on the next call.</p>
        <p class="small">${d.courier.map((c) => `<a href="/api/letters?pdf=${c.id}" target="_blank" rel="noopener">${esc(c.unit_no)}</a>`).join(' · ')}</p>
        <div class="actions" style="margin:0"><a class="btn" href="/api/letters?print=${d.courier.map((c) => c.id).join(',')}" target="_blank" rel="noopener">Print all (one PDF)</a>
        ${can('demand.raise') ? '<button class="ghost" id="couriered">Mark all as couriered</button>' : ''}</div></div>` : ''}
      <div class="panel" style="margin-top:14px"><div class="row4">
        <div><label>Letter type</label><select id="type">${d.types.map((t) => `<option>${esc(t)}</option>`).join('')}</select></div>
        <div><label>Letter date (reminders)</label><input type="date" id="ldate" value="${todayIso()}" max="${todayIso()}"></div>
        <div><label>Show</label><select id="show"><option value="all">All buyers with dues (${d.rows.length})</option><option value="none">Not sent a letter yet</option><option value="overdue">Overdue only</option></select></div>
        <div style="align-self:end"><button id="prepare" ${can('demand.raise') ? '' : 'disabled'}>Prepare letters for ticked buyers</button></div></div>
        <div id="prepared"></div></div>
      <div class="panel table-wrap"><input class="search" id="q" placeholder="Search unit or buyer"><table><tr><th><input type="checkbox" id="all"></th><th>Unit</th><th>Buyer</th><th>Stage reached</th><th class="num">Flat cost due</th><th class="num">GST due</th><th class="num">Overdue</th><th>Last letter</th><th>Email</th><th></th></tr>
      ${d.rows.map((r) => `<tr data-row="${r.booking_id}" data-sent="${r.letter_id ? 1 : 0}" data-over="${toNum(r.overdue) > 0 ? 1 : 0}" data-s="${esc((r.unit_no + ' ' + (r.buyers || '')).toLowerCase())}">
        <td><input type="checkbox" class="pick" value="${r.booking_id}"></td><td><a href="#/booking/${r.booking_id}">${esc(r.unit_no)}</a></td><td>${esc(r.buyers || '')}</td>
        <td>${esc(r.stage_words)} <span class="muted">(${toNum(r.cum_pct)}%)</span></td><td class="num">${inr(r.outstanding)}</td><td class="num">${inr(r.gst_outstanding)}</td><td class="num ${toNum(r.overdue) > 0 ? 'bad-t' : ''}">${inr(r.overdue)}</td>
        <td class="small">${r.letter_id ? `<a href="/api/letters?pdf=${r.letter_id}" target="_blank" rel="noopener">${esc(r.letter_type)}</a><br>${fmtD((r.sent_at || r.letter_at || '').slice(0, 10))} · ${esc(r.sent_via || 'prepared, not sent')}` : '<span class="muted">none</span>'}</td>
        <td>${r.has_email ? 'Yes' : '<span class="muted">No</span>'}</td><td><a class="small" href="#" data-prev="${r.booking_id}">Preview</a></td></tr>`).join('') || '<tr><td colspan="10" class="muted">No buyer has dues above the minimum.</td></tr>'}</table></div>`;
    const visibleRows = () => [...document.querySelectorAll('tr[data-row]')].filter((tr) => tr.style.display !== 'none');
    const apply = () => {
      const q = $('#q').value.toLowerCase(), show = $('#show').value;
      document.querySelectorAll('tr[data-row]').forEach((tr) => {
        const ok = tr.dataset.s.includes(q) && (show === 'all' || (show === 'none' && tr.dataset.sent === '0') || (show === 'overdue' && tr.dataset.over === '1'));
        tr.style.display = ok ? '' : 'none'; if (!ok) $('.pick', tr).checked = false;
      });
    };
    $('#q').oninput = apply; $('#show').onchange = apply;
    if ($('#couriered')) $('#couriered').onclick = async () => { if (!confirm(`Mark ${d.courier.length} letters as sent by courier?`)) return; try { await api('/api/letters', { action: 'mark', projectId: proj, letterIds: d.courier.map((c) => c.id), via: 'courier' }); toast('Marked as couriered.'); letters(); } catch (e) { alert(e.message); } };
    $('#all').onchange = (e) => visibleRows().forEach((tr) => ($('.pick', tr).checked = e.target.checked));
    document.querySelectorAll('[data-prev]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); window.open(`/api/letters?preview=${a.dataset.prev}&type=${encodeURIComponent($('#type').value)}`, '_blank', 'noopener'); }));
    $('#prepare').onclick = async () => {
      const ids = [...document.querySelectorAll('.pick:checked')].map((c) => +c.value);
      if (!ids.length) return alert('Tick the buyers to prepare letters for.');
      const btn = $('#prepare'); btn.disabled = true; btn.textContent = `Preparing ${ids.length}…`;
      try {
        const r = await api('/api/letters', { action: 'prepare', projectId: proj, bookingIds: ids, letterType: $('#type').value, letterDate: $('#ldate').value });
        preparedPanel(r.letters, m);
      } catch (e) { alert(e.message); }
      btn.disabled = false; btn.textContent = 'Prepare letters for ticked buyers';
    };
    if ($('#settings')) $('#settings').onclick = () => { dialog(`<h2>Letter settings</h2>
      <div class="row"><div><label>Delay charges (% a year)</label><input name="delayRate" value="${esc(s.delayRate)}"></div><div><label>Leave out buyers owing less than (₹)</label><input name="minDue" value="${esc(s.minDue)}"></div></div>
      <label>Signed for</label><input name="signedFor" value="${esc(s.signedFor)}">
      <label>CC on every email (once live)</label><input name="cc" value="${esc(s.cc)}" placeholder="crm.prime@dreamindiagroup.com">
      <label>Test email address (test version: all letters go here)</label><input name="testEmail" value="${esc(s.testEmail)}">
      <h3 style="margin:14px 0 4px">WhatsApp templates</h3><p class="small muted">The template IDs Click Connect approved for Dream India are filled in. WhatsApp only lets a business message a buyer first with an approved template. Leave a box empty to go back to the approved ID.</p>
      <div class="row"><div><label>"Please check your email" template</label><input name="waEmailTemplate" list="waTpl" value="${esc(s.waEmailTemplate || '')}" placeholder="template ID"></div><div><label>Letter PDF template (with the letter attached, to every buyer)</label><input name="waPdfTemplate" list="waTpl" value="${esc(s.waPdfTemplate || '')}" placeholder="template ID"></div></div>
      <div class="row"><div><label>Payment reminder (3 days before the due date)</label><input name="waReminderTemplate" list="waTpl" value="${esc(s.waReminderTemplate || '')}" placeholder="template ID"></div><div><label>Payment received (text, when a receipt is entered)</label><input name="waReceivedTemplate" list="waTpl" value="${esc(s.waReceivedTemplate || '')}" placeholder="template ID"></div></div>
      <div class="row"><div><label>Payment receipt with the PDF (used instead, once approved)</label><input name="waReceiptPdfTemplate" list="waTpl" value="${esc(s.waReceiptPdfTemplate || '')}" placeholder="template ID"></div><div></div></div>
      <label>Registration appointment (sent from the flat's Registration panel)</label><input name="waRegTemplate" list="waTpl" value="${esc(s.waRegTemplate || '')}" placeholder="template ID"><datalist id="waTpl"></datalist>
      <label>Test mobile (test version: all WhatsApps go here)</label><input name="testMobile" value="${esc(s.testMobile || '')}" placeholder="98XXXXXXXX">
      <div class="row" style="grid-template-columns:1fr auto auto;align-items:end"><div><label>Send a test WhatsApp with sample values (Rahul Sharma, A-1001, Rs. 4,85,000, 05-Nov-2026)</label><input id="waTestT" list="waTpl" placeholder="template ID" value="${esc(s.waEmailTemplate || '')}"></div><label class="check" style="margin:0 0 10px"><input type="checkbox" id="waTestPdf"> with a sample PDF</label><button type="button" class="ghost" id="waTestB" style="margin-bottom:6px">Send test</button></div>
      <p class="small muted" id="waTestR" style="margin-top:0">Save the test mobile first. The template must show Approved in Click Connect.</p>
      <label>Automatic payment reminders</label><select name="autoReminders"><option value="1">On: email 3 days before the due date, and Reminder I 7 days after if unpaid</option><option value="0" ${s.autoReminders === false ? 'selected' : ''}>Off</option></select>
      <div class="row"><div><label>Signatory name (printed under "For …")</label><input name="signatory" value="${esc(s.signatory || '')}" placeholder="leave blank for no name"></div><div><label>Signatory designation</label><input name="signatoryTitle" value="${esc(s.signatoryTitle || '')}" placeholder="Authorised Signatory"></div></div>
      <label>Reference line (property)</label><input name="reference" value="${esc(s.reference || '')}" placeholder="C.T.S. Nos. 446C/2, Relief Road, Near Oshiwara Bridge, Jogeshwari (W), Mumbai - 400102">
      <h3 style="margin:14px 0 4px">Bank accounts printed on demand letters and receipts</h3><p class="small muted">Leave empty to keep the accounts the letters print today (YES Bank RERA account for the flat cost, YES Bank GST account).</p>
      ${[0, 1, 2].map((i) => { const k = (s.banks || [])[i] || {}; return `<fieldset class="appl"><legend>Account ${i + 1}</legend>
        <div class="row"><div><label>For (particulars)</label><input name="b${i}_particulars" value="${esc(k.particulars || '')}" placeholder="${i === 0 ? 'Flat Cost' : i === 1 ? 'Goods and Services Tax' : ''}"></div><div><label>Cheque favouring</label><input name="b${i}_favouring" value="${esc(k.favouring || '')}" placeholder="${i === 0 ? 'PRIME REALTORS RERA' : i === 1 ? 'PRIME REALTORS AC GST' : ''}"></div></div>
        <div class="row4"><div><label>Bank</label><input name="b${i}_bank" value="${esc(k.bank || '')}"></div><div><label>Account no.</label><input name="b${i}_accountNo" value="${esc(k.accountNo || '')}"></div><div><label>IFSC</label><input name="b${i}_ifsc" value="${esc(k.ifsc || '')}"></div><div><label>Branch</label><input name="b${i}_branch" value="${esc(k.branch || '')}"></div></div></fieldset>`; }).join('')}`,
    async (x) => {
      const banks = [0, 1, 2].map((i) => ({ particulars: x[`b${i}_particulars`], favouring: x[`b${i}_favouring`], bank: x[`b${i}_bank`], accountNo: x[`b${i}_accountNo`], ifsc: x[`b${i}_ifsc`], branch: x[`b${i}_branch`] }));
      await api('/api/letters', { action: 'settings', delayRate: x.delayRate, minDue: x.minDue, signedFor: x.signedFor, cc: x.cc, testEmail: x.testEmail, autoReminders: x.autoReminders === '1', testMobile: x.testMobile, waEmailTemplate: x.waEmailTemplate, waPdfTemplate: x.waPdfTemplate, waReminderTemplate: x.waReminderTemplate, waReceivedTemplate: x.waReceivedTemplate, waRegTemplate: x.waRegTemplate, waReceiptPdfTemplate: x.waReceiptPdfTemplate, signatory: x.signatory, signatoryTitle: x.signatoryTitle, reference: x.reference, banks });
      letters();
    }).classList.add('wide');
      // the approved WhatsApp templates (Click Connect), as choices for the two template boxes
      if ($('#waTestB')) $('#waTestB').onclick = async (e) => { e.target.disabled = true; $('#waTestR').textContent = 'Sending…'; try { const r = await api('/api/letters', { action: 'wa-test', projectId: proj, template: $('#waTestT').value, withPdf: $('#waTestPdf').checked }); $('#waTestR').textContent = 'Sent to ' + r.to + '. Check that phone in a minute.'; } catch (x) { $('#waTestR').innerHTML = '<span class="bad-t">' + esc(x.message) + '</span>'; } e.target.disabled = false; };
      api('/api/comms', { action: 'wa-templates' }).then((r) => { const dl = $('#waTpl'); if (dl) dl.innerHTML = (r.templates || []).filter((t) => /approved/i.test(t.status)).map((t) => `<option value="${esc(t.id)}">${esc(t.name)} · ${t.vars} value${t.vars === 1 ? '' : 's'}</option>`).join(''); }).catch(() => {}); };
  }
  function preparedPanel(list, m) {
    const ids = list.map((l) => l.id), withEmail = list.filter((l) => l.hasEmail).map((l) => l.id);
    $('#prepared').innerHTML = `<div class="ok">${list.length} letter${list.length === 1 ? '' : 's'} prepared (total due ${inr(list.reduce((a, l) => a + l.total, 0))}). Choose how to send them:</div>
      <div class="actions">${m.configured ? `<button id="em">Email ${m.live ? withEmail.length + ' with an email address' : 'all ' + ids.length + ' to the test address'}</button>` : ''}
        <a class="btn ghost" href="/api/letters?print=${ids.join(',')}" target="_blank" rel="noopener">Open all as one PDF to print</a>
        <button class="ghost" id="courier">Mark all sent by courier</button><button class="ghost" id="wa">Mark all sent on WhatsApp</button></div><div id="sendlog" class="small"></div>`;
    const mark = async (via) => { try { await api('/api/letters', { action: 'mark', projectId: proj, letterIds: ids, via }); toast(`Marked ${ids.length} as sent by ${via}.`); letters(); } catch (e) { alert(e.message); } };
    $('#courier').onclick = () => mark('courier'); $('#wa').onclick = () => mark('whatsapp');
    if ($('#em')) $('#em').onclick = async () => {
      const send = m.live ? withEmail : ids;
      if (!send.length) return alert('None of these buyers has an email address.');
      if (!confirm(`Send ${send.length} email${send.length === 1 ? '' : 's'}${m.live ? ' to buyers' : ' to the test address'}?`)) return;
      $('#em').disabled = true; let ok = 0, bad = [];
      for (let i = 0; i < send.length; i += 20) {
        try { const r = await api('/api/letters', { action: 'email', projectId: proj, letterIds: send.slice(i, i + 20) }); for (const x of r.results) if (x.error) bad.push(`${x.unit}: ${x.error}`); else ok++; } catch (e) { bad.push(e.message); break; }
        $('#sendlog').textContent = `Sent ${ok} of ${send.length}…`;
      }
      $('#sendlog').innerHTML = `Sent ${ok}.${bad.length ? ' Not sent: ' + esc(bad.join('; ')) : ''}`;
    };
  }

  // ---------- follow-ups ----------
  async function followups() {
    if (!proj) return noProject();
    const d = await api(`/api/followups?project=${proj}`);
    const tab = store.get('erp_ftab') || 'due';
    const rows = d.rows.filter((r) => tab === 'all' || (tab === 'due' ? r.due : tab === 'broken' ? r.broken : !r.count));
    $('#page').innerHTML = `<div class="page-head"><div><h1>Follow-ups</h1><p class="muted">One shared list of every buyer with overdue dues. Log each call or WhatsApp with its outcome and the next follow-up date.</p></div></div>
      <div class="panel"><div class="kpis">${kpi(d.summary.total, 'buyers owing')}${kpi(d.summary.due, 'to follow up today')}${kpi(d.summary.broken, 'broken promises', d.summary.broken ? 'bad' : '')}${kpi(d.summary.never, 'never contacted')}</div></div>
      <div class="tabs">${[['due', 'Due today'], ['broken', 'Broken promises'], ['never', 'Never contacted'], ['all', 'All']].map(([k, l]) => `<button class="tab ${k === tab ? 'on' : ''}" data-t="${k}">${l}</button>`).join('')}</div>
      <div class="panel table-wrap"><input class="search" id="q" placeholder="Search unit or buyer"><table><tr><th>Unit</th><th>Buyer</th><th class="num">Overdue</th><th>Last follow-up</th><th>Promise</th><th>Next</th><th>Contact</th><th></th></tr>
      ${rows.map((r) => `<tr data-s="${esc((r.unit_no + ' ' + (r.buyers || '')).toLowerCase())}"><td><a href="#/booking/${r.booking_id}">${esc(r.unit_no)}</a></td><td>${esc(r.buyers || '')}</td><td class="num bad-t">${inr(r.overdue)}</td>
        <td class="small">${r.count ? `${esc(r.kind)} · ${esc(r.outcome)}<br><span class="muted">${fmtD(r.last_at.slice(0, 10))} by ${esc(r.last_by || '')}${r.note ? ' · ' + esc(r.note.slice(0, 60)) : ''}</span>` : '<span class="muted">never</span>'}</td>
        <td class="small">${r.promise_date ? `${fmtD(r.promise_date)}${r.promise_amount ? ' · ' + inr(r.promise_amount) : ''}${r.broken ? ' <span class="pill bad">broken</span>' : ''}` : ''}</td>
        <td class="small">${r.next_date ? fmtD(r.next_date) : ''}</td>
        <td class="small" style="white-space:nowrap">${r.mobile ? (r.wa ? `<a href="tel:+91${esc(r.mobile)}">Call</a> · <a href="${esc(r.wa)}" target="_blank" rel="noopener">WhatsApp</a>` : esc(r.mobile)) : '<span class="muted">no mobile</span>'}${r.hasEmail && can('demand.raise') ? ` · <a href="#" data-mail="${r.booking_id}" data-u="${esc(r.unit_no)}">Email</a>` : ''}</td>
        <td>${can('demand.raise') ? `<button class="small" data-log="${r.booking_id}" data-u="${esc(r.unit_no)}">Log</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Nothing here.</td></tr>'}</table></div>`;
    document.querySelectorAll('.tab[data-t]').forEach((t) => (t.onclick = () => { store.set('erp_ftab', t.dataset.t); followups(); }));
    $('#q').oninput = (e) => { const q = e.target.value.toLowerCase(); document.querySelectorAll('tr[data-s]').forEach((tr) => (tr.style.display = tr.dataset.s.includes(q) ? '' : 'none')); };
    document.querySelectorAll('[data-log]').forEach((b) => (b.onclick = () => followupForm(+b.dataset.log, b.dataset.u, d, followups)));
    document.querySelectorAll('[data-mail]').forEach((b) => (b.onclick = (e) => { e.preventDefault(); followupEmail(+b.dataset.mail, b.dataset.u, followups); }));
  }
  async function followupEmail(bookingId, unit, after, reply) {
    const p = await api('/api/followups', { action: 'email', bookingId, preview: true });
    const plus = (n) => { const x = new Date(Date.now() + 5.5 * 3600e3); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    const T = p.templates, first = reply ? T.find((t) => t.key === 'general') : T[0];
    const subj0 = reply ? (/^re:/i.test(reply.subject || '') ? reply.subject : 'Re: ' + (reply.subject || first.subject)) : first.subject;
    const dl = dialog(`<h2>Email · ${esc(unit)}</h2>
      <p class="small muted">To: ${esc(p.to.join(', ') || 'no email on this booking')}. From the CRM mailbox; a copy is kept in this buyer's Communication record and replies come back to it.${p.live ? '' : '<br><b>Test version:</b> the email goes only to the test address in Letter settings, marked [TEST].'}${p.configured ? '' : '<br><span class="bad-t">Email is not set up yet, so it cannot be sent.</span>'}</p>
      <label>Address the buyer${p.people.length > 1 ? 's' : ''} as</label>
      <div class="row">${p.people.map((x) => `<div><select name="sal_${x.id}" required><option value="">Choose…</option>${p.salutations.map((v) => `<option ${x.salutation === v ? 'selected' : ''}>${v}</option>`).join('')}<option value="-" ${x.salutation === null && false ? 'selected' : ''}>(no title)</option></select> <span class="small">${esc(x.name)}</span></div>`).join('')}</div>
      <label>Purpose</label><select name="template">${T.map((t) => `<option value="${t.key}" ${t === first ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select>
      <label>Subject</label><input name="subject" maxlength="200" value="${esc(subj0)}">
      <div class="mail-prev"><div class="small" id="emGreet"></div>
        <textarea name="body" rows="9">${esc(first.body)}</textarea>
        <pre class="mail-sig">${esc(p.signature)}</pre></div>
      ${(p.letters || []).length || (p.receipts || []).length ? `<label>Attach (PDF)</label><div style="max-height:190px;overflow:auto;border:1px solid #e2e8f0;border-radius:8px;padding:6px 10px">
        ${p.letters.map((l) => `<label class="check"><input type="checkbox" name="att_l_${l.id}"> ${esc(l.letter_type)} of ${fmtD(l.letter_date)} · Rs. ${esc(String(l.total || ''))}, due ${fmtD(l.due_date)}</label>`).join('')}
        ${p.receipts.length ? `<label class="check" style="font-weight:600"><input type="checkbox" id="attAllR"> All payment receipts (${p.receipts.length})</label>` : ''}
        ${p.receipts.map((r) => `<label class="check"><input type="checkbox" name="att_r_${r.id}"> Receipt ${esc(r.receipt_no || '(number given on sending)')} · ${fmtD(r.received_on)} · ${inr(r.amount)}${r.instrument_no ? ' · ' + esc(r.instrument_no) : ''}</label>`).join('')}</div>` : ''}
      <label>Attach from your computer</label><input type="file" id="emFiles" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip">
      <p class="small muted" id="emFilesInfo">Up to 5 files, 3 MB in all.</p>
      <label>Next follow-up</label><input type="date" name="nextDate" min="${todayIso()}" value="${plus(3)}">`,
    async (x) => {
      const picked = [...(($('#emFiles', dl) || {}).files || [])];
      if (picked.length > 5) throw new Error('Attach up to 5 files from your computer.');
      if (picked.reduce((a, f) => a + f.size, 0) > 3 * 1024 * 1024) throw new Error('The files from your computer come to more than 3 MB. Choose smaller files, or send them in two emails.');
      const files = await Promise.all(picked.map((f) => new Promise((ok, no) => { const rd = new FileReader(); rd.onload = () => ok({ name: f.name, type: f.type, data: String(rd.result).split(',')[1] || '' }); rd.onerror = () => no(new Error(`Could not read ${f.name}.`)); rd.readAsDataURL(f); })));
      const letterIds = (p.letters || []).filter((l) => x['att_l_' + l.id] === 'on').map((l) => l.id), receiptIds = (p.receipts || []).filter((r) => x['att_r_' + r.id] === 'on').map((r) => r.id);
      const salutations = Object.fromEntries(p.people.map((y) => [y.id, x['sal_' + y.id] === '-' ? '' : x['sal_' + y.id]]));
      const r = await api('/api/followups', { action: 'email', bookingId, template: x.template, subject: x.subject, body: x.body, nextDate: x.nextDate, salutations, replyTo: reply ? reply.id : undefined, letterIds, receiptIds, files });
      toast(r.attached ? `${r.test ? 'Test email' : 'Email'} sent with ${r.attached} attachment${r.attached > 1 ? 's' : ''}; a copy is in the buyer's record.` : r.test ? `Test email sent to ${r.to.join(', ')}.` : 'Email sent; a copy is in the buyer\'s record.'); after();
    });
    $('[value=save]', dl).textContent = 'Send email';
    const greet = () => { const names = p.people.map((y) => { const v = dl.querySelector(`[name=sal_${y.id}]`).value; return `${v && v !== '-' ? v + ' ' : ''}${y.name}`; });
      $('#emGreet', dl).textContent = `Dear ${names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0] || 'Sir / Madam'},`; };
    dl.querySelectorAll('[name^=sal_]').forEach((x) => (x.onchange = greet)); greet();
    $('#emFiles', dl).onchange = (e) => { const fs = [...e.target.files], mb = fs.reduce((a, f) => a + f.size, 0) / 1048576; $('#emFilesInfo', dl).textContent = fs.length ? `${fs.length} file${fs.length > 1 ? 's' : ''}, ${mb.toFixed(1)} MB${mb > 3 || fs.length > 5 ? ' (too much: up to 5 files, 3 MB in all)' : ''}` : 'Up to 5 files, 3 MB in all.'; };
    if ($('#attAllR', dl)) $('#attAllR', dl).onchange = (e) => dl.querySelectorAll('[name^=att_r_]').forEach((c) => (c.checked = e.target.checked));
    dl.querySelector('[name=template]').onchange = (e) => { const t = T.find((z) => z.key === e.target.value); dl.querySelector('[name=subject]').value = reply ? subj0 : t.subject; dl.querySelector('[name=body]').value = t.body; };
  }

  function followupForm(bookingId, unit, d, after) {
    const plus = (n) => { const x = new Date(Date.now() + 5.5 * 3600e3); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    const dl = dialog(`<h2>Log a follow-up · ${esc(unit)}</h2>
      <div class="row"><div><label>How</label><select name="kind">${d.kinds.map((k) => `<option>${esc(k)}</option>`).join('')}</select></div><div><label>Outcome</label><select name="outcome">${d.outcomes.map((k) => `<option>${esc(k)}</option>`).join('')}</select></div></div>
      <label>Note</label><textarea name="note" rows="2"></textarea>
      <div class="row"><div><label>Promised to pay on</label><input type="date" name="promiseDate" min="${todayIso()}"></div><div><label>Promised amount (₹)</label><input name="promiseAmount" inputmode="decimal"></div></div>
      <label>Next follow-up</label><div class="quick">${[[1, 'Tomorrow'], [3, 'In 3 days'], [7, 'In a week'], [15, 'In 15 days']].map(([n, l]) => `<button type="button" class="ghost small" data-n="${plus(n)}">${l}</button>`).join('')}</div>
      <input type="date" name="nextDate" min="${todayIso()}" value="${plus(3)}">`,
    async (x) => { await api('/api/followups', { action: 'add', bookingId, ...x }); toast('Follow-up saved.'); after(); });
    dl.querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => { dl.querySelector('[name=nextDate]').value = b.dataset.n; }));
  }

  // ---------- price list and cost sheet ----------
  async function prices() {
    if (!proj) return noProject();
    const [d, u] = await Promise.all([api(`/api/prices?project=${proj}`), api(`/api/units?project=${proj}`)]);
    const live = d.lists.filter((l) => l.active);
    const cur = live[0];
    const free = u.units.filter((x) => ['available', 'blocked', 'held'].includes(x.status) && !x.booking_id).sort((a, b) => a.unit_no.localeCompare(b.unit_no, 'en', { numeric: true }));
    $('#page').innerHTML = `<div class="page-head"><div><h1>Price list &amp; cost sheet</h1><p class="muted">The current price per sq ft of carpet area, and a cost sheet for any unsold unit: agreement value, GST, stamp duty, registration and the stage-wise payment schedule.</p></div>
      ${d.canEdit ? '<div class="actions" style="margin:0"><button id="newPl">New price list</button></div>' : ''}</div>
      <div class="two">
        <div class="panel"><h2>Make a cost sheet</h2>${cur ? `<form id="csf">
          <label>Unit</label><select name="unit" required><option value="">Choose an unsold unit</option>${free.map((x) => `<option value="${x.id}">${esc(x.unit_no)} · floor ${x.floor ?? '—'} · ${esc(x.typology || '')} ${x.carpet_sqft ? toNum(x.carpet_sqft) + ' sq ft' : ''}${x.status !== 'available' ? ' · ' + esc(STATUS[x.status] || x.status) : ''}</option>`).join('')}</select>
          <div class="row"><div><label>Parking spaces</label><input name="parking" type="number" min="0" value="0"></div><div><label>Discount (₹ per sq ft)</label><input name="discount" inputmode="decimal" placeholder="0"></div></div>
          <div class="row"><div><label>For (buyer name, optional)</label><input name="buyer"></div><div><label>&nbsp;</label><label class="check"><input type="checkbox" name="woman"> First buyer is a woman (1% lower stamp duty)</label></div></div>
          <div id="csOut"></div>
          <div class="actions"><button type="button" class="ghost" id="csCalc">Work it out</button><button type="submit">Open printable cost sheet</button></div></form>` : `<p class="muted">There is no price list yet.${d.canEdit ? ' Add one first.' : ' Head CRM or Management adds it.'}</p>`}</div>
        <div class="panel"><h2>Current price list</h2>${cur ? `<table class="kv"><tr><th>Name</th><td>${esc(cur.name)} · from ${fmtD(cur.effective_from)}</td></tr>
          <tr><th>Base rate</th><td>${inr(cur.base_rate)} per sq ft carpet</td></tr><tr><th>Floor rise</th><td>${toNum(cur.floor_rise) ? `${inr(cur.floor_rise)} per sq ft per floor above floor ${cur.floor_rise_from}` : 'None'}</td></tr>
          <tr><th>Parking</th><td>${toNum(cur.parking_price) ? inr(cur.parking_price) + ' per space' : 'Not charged separately'}</td></tr><tr><th>GST</th><td>${toNum(cur.gst_rate)}%</td></tr>
          <tr><th>Stamp duty</th><td>${toNum(cur.stamp_duty_pct)}% (woman buyer ${toNum(cur.stamp_duty_women_pct)}%)</td></tr><tr><th>Registration fee</th><td>1%, up to ${inr(cur.registration_fee)}</td></tr>
          ${(cur.other_charges || []).map((c) => `<tr><th>${esc(c.name)}</th><td>${inr(c.amount)}</td></tr>`).join('')}${cur.notes ? `<tr><th>Notes</th><td>${esc(cur.notes)}</td></tr>` : ''}</table>` : '<p class="muted">None yet.</p>'}</div>
      </div>
      ${d.lists.length ? `<div class="panel"><h2>All price lists</h2><div class="table-wrap"><table><tr><th>Name</th><th>From</th><th class="num">Base rate</th><th class="num">Floor rise</th><th class="num">Parking</th><th>By</th><th></th></tr>
        ${d.lists.map((l) => `<tr class="${l.active ? '' : 'dim'}"><td>${esc(l.name)} ${l.active ? (l === cur ? '<span class="pill good">current</span>' : '') : '<span class="pill grey">withdrawn</span>'}</td><td>${fmtD(l.effective_from)}</td><td class="num">${inr(l.base_rate)}</td><td class="num">${inr(l.floor_rise)}</td><td class="num">${inr(l.parking_price)}</td><td>${esc(l.created_by_name || '')}</td>
          <td class="num">${d.canEdit && l.active ? `<button class="ghost small" data-off="${l.id}">Withdraw</button>` : ''}</td></tr>`).join('')}</table></div></div>` : ''}`;
    const q = (f) => new URLSearchParams({ unit: f.unit.value, parking: f.parking.value || 0, discount: f.discount.value || 0, woman: f.woman.checked ? '1' : '', buyer: f.buyer.value || '' });
    const f = $('#csf');
    if (f) {
      $('#csCalc').onclick = async () => {
        if (!f.unit.value) return alert('Choose a unit.');
        try { const c = await api('/api/prices?' + q(f));
          $('#csOut').innerHTML = `<div class="kpis" style="margin:10px 0">${kpi(inr(c.agreementValue), 'agreement value')}${kpi(inr(c.gst), 'GST')}${kpi(inr(c.stampDuty), 'stamp duty')}${kpi(inr(c.registration), 'registration')}${kpi(inr(c.total), 'total cost')}</div>`;
        } catch (e) { alert(e.message); }
      };
      f.onsubmit = (e) => { e.preventDefault(); if (!f.unit.value) return alert('Choose a unit.'); window.open('/api/prices?' + q(f) + '&html=1', '_blank', 'noopener'); };
    }
    document.querySelectorAll('[data-off]').forEach((x) => (x.onclick = async () => { if (!confirm('Withdraw this price list? It stays on record but is no longer used for new cost sheets.')) return; try { await api('/api/prices', { action: 'deactivate', id: +x.dataset.off }); prices(); } catch (e) { alert(e.message); } }));
    if ($('#newPl')) $('#newPl').onclick = () => {
      const dl = dialog(`<h2>New price list</h2><p class="muted">Cost sheets use the newest price list still in force. Older ones stay on record.</p>
        <div class="row"><div><label>Name</label><input name="name" required placeholder="e.g. Launch price, October 2026" value="${esc(cur ? '' : '')}"></div><div><label>In force from</label><input type="date" name="effectiveFrom" value="${todayIso()}"></div></div>
        <div class="row"><div><label>Base rate (₹ per sq ft carpet)</label><input name="baseRate" inputmode="decimal" required value="${esc(cur ? toNum(cur.base_rate) : '')}"></div><div><label>Parking (₹ per space)</label><input name="parkingPrice" inputmode="decimal" value="${esc(cur ? toNum(cur.parking_price) : 0)}"></div></div>
        <div class="row"><div><label>Floor rise (₹ per sq ft per floor)</label><input name="floorRise" inputmode="decimal" value="${esc(cur ? toNum(cur.floor_rise) : 0)}"></div><div><label>Floor rise starts above floor</label><input name="floorRiseFrom" type="number" min="0" value="${esc(cur ? cur.floor_rise_from : 0)}"></div></div>
        <div class="row3"><div><label>GST %</label><input name="gstRate" value="${esc(cur ? toNum(cur.gst_rate) : 5)}"></div><div><label>Stamp duty %</label><input name="stampDutyPct" value="${esc(cur ? toNum(cur.stamp_duty_pct) : 6)}"></div><div><label>Woman buyer %</label><input name="stampDutyWomenPct" value="${esc(cur ? toNum(cur.stamp_duty_women_pct) : 5)}"></div></div>
        <div class="row"><div><label>Registration fee cap (₹)</label><input name="registrationFee" value="${esc(cur ? toNum(cur.registration_fee) : 30000)}"></div><div></div></div>
        <label>Other charges outside the agreement value (one per line: name, amount)</label><textarea name="others" rows="3" placeholder="Society formation, 25000&#10;Legal charges, 15000">${esc(cur ? (cur.other_charges || []).map((c) => `${c.name}, ${c.amount}`).join('\n') : '')}</textarea>
        <label>Notes</label><input name="notes" value="${esc(cur?.notes || '')}">`,
      async (x) => {
        const otherCharges = String(x.others || '').split('\n').map((l) => { const m = l.match(/^(.*?)[,:\t]\s*([\d,.]+)\s*$/); return m ? { name: m[1].trim(), amount: m[2].replace(/,/g, '') } : null; }).filter(Boolean);
        await api('/api/prices', { action: 'create', projectId: proj, ...x, otherCharges }); toast('Price list saved.'); prices();
      });
      dl.classList.add('wide');
    };
    if (cur) unsoldList();
  }

  // Every unsold flat with its full cost from the current price list, filterable, printable, downloadable.
  async function unsoldList(parking = 0) {
    let box = $('#unsold');
    if (!box) { $('#page').insertAdjacentHTML('beforeend', '<div class="panel" id="unsold"><h2>All unsold flats</h2><p class="muted small">Working it out…</p></div>'); box = $('#unsold'); }
    const d = await api(`/api/prices?project=${proj}&unsold=1&parking=${parking}`);
    const wings = [...new Set(d.rows.map((r) => r.wing))], types = [...new Set(d.rows.map((r) => r.typology).filter(Boolean))].sort();
    const st = { available: 'available', blocked: 'booking being entered', held: 'held' };
    box.innerHTML = `<h2>All unsold flats (${d.rows.length})</h2><p class="small muted">From the price list "${esc(d.priceList.name)}": carpet area × (base rate + floor rise), ${parking ? parking + ' parking' : 'no parking'}, GST, stamp duty at the normal rate, registration and other charges.</p>
      <div class="row4 no-print"><div><label>Wing</label><select id="uw"><option value="">All</option>${wings.map((w) => `<option>${esc(w)}</option>`).join('')}</select></div><div><label>Type</label><select id="ut"><option value="">All</option>${types.map((t) => `<option>${esc(t)}</option>`).join('')}</select></div>
        <div><label>Show</label><select id="us"><option value="">All unsold</option><option value="available">Available only</option><option value="held">Held only</option></select></div><div><label>Parking spaces</label><input id="up" type="number" min="0" value="${parking}"></div></div>
      <div class="actions no-print"><button class="ghost small" id="uPrint">Print</button><button class="ghost small" id="uCsv">Download (Excel / CSV)</button></div>
      <div class="table-wrap"><table id="utbl"><tr><th>Flat</th><th class="num">Floor</th><th>Type</th><th class="num">Carpet sq ft</th><th class="num">Rate / sq ft</th><th class="num">Agreement value</th><th class="num">GST</th><th class="num">Stamp duty</th><th class="num">Registration</th><th class="num">Other</th><th class="num">Total cost</th><th>Status</th><th></th></tr>
        ${d.rows.map((r) => `<tr data-w="${esc(r.wing)}" data-t="${esc(r.typology || '')}" data-st="${r.status === 'held' ? 'held' : 'available'}"><td><b>${esc(r.unit_no)}</b></td><td class="num">${r.floor ?? ''}</td><td>${esc(r.typology || '')}</td><td class="num">${r.carpet_sqft || ''}</td>
          ${r.error ? `<td colspan="7" class="muted">${esc(r.error)}</td>` : `<td class="num">${inr(r.rate)}</td><td class="num">${inr(r.agreementValue)}</td><td class="num">${inr(r.gst)}</td><td class="num">${inr(r.stampDuty)}</td><td class="num">${inr(r.registration)}</td><td class="num">${r.others ? inr(r.others) : '—'}</td><td class="num"><b>${inr(r.total)}</b></td>`}
          <td class="small">${esc(st[r.status] || r.status)}${r.held_for ? ': ' + esc(r.held_for) : ''}</td><td class="no-print">${r.error ? '' : `<a class="btn link small" target="_blank" rel="noopener" href="/api/prices?unit=${r.id}&parking=${parking}&html=1">Cost sheet</a>`}</td></tr>`).join('')}</table></div>`;
    const filt = () => { const w = $('#uw').value, t = $('#ut').value, x = $('#us').value; document.querySelectorAll('#utbl tr[data-w]').forEach((tr) => { tr.style.display = (!w || tr.dataset.w === w) && (!t || tr.dataset.t === t) && (!x || tr.dataset.st === x) ? '' : 'none'; }); };
    ['uw', 'ut', 'us'].forEach((k) => ($('#' + k).onchange = filt));
    $('#up').onchange = (e) => unsoldList(Math.max(0, parseInt(e.target.value, 10) || 0));
    $('#uPrint').onclick = () => { const w = window.open('', '_blank'); w.document.write(`<html><head><title>Unsold flats</title><style>body{font:12px sans-serif}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:4px}td.num,th.num{text-align:right}.no-print{display:none}</style></head><body><h2>Unsold flats · ${esc(d.priceList.name)}</h2>${$('#utbl').outerHTML.replace(/<tr [^>]*style="display: none;"[^>]*>[\s\S]*?<\/tr>/g, '')}</body></html>`); w.document.close(); w.print(); };
    $('#uCsv').onclick = () => {
      const vis = d.rows.filter((r) => { const w = $('#uw').value, t = $('#ut').value, x = $('#us').value; return (!w || r.wing === w) && (!t || r.typology === t) && (!x || (r.status === 'held' ? 'held' : 'available') === x); });
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = [['Flat', 'Floor', 'Type', 'Carpet sq ft', 'Rate per sq ft', 'Agreement value', 'GST', 'Stamp duty', 'Registration', 'Other', 'Total cost', 'Status']].concat(vis.map((r) => [r.unit_no, r.floor, r.typology, r.carpet_sqft, r.rate, r.agreementValue, r.gst, r.stampDuty, r.registration, r.others, r.total, (st[r.status] || r.status) + (r.held_for ? ': ' + r.held_for : '')])).map((l) => l.map(q).join(',')).join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = `unsold-flats-${todayIso()}.csv`; a.click();
    };
  }

  // ---------- channel partners and brokerage ----------
  // ---------- channel partner ledger, firm by firm ----------
  const cpForm = (f, after) => dialog(`<h2>${f ? 'Partner firm · ' + esc(f.name) : 'Add a channel partner firm'}</h2>
      <label>Firm name</label><input name="name" required value="${esc(f ? f.name : '')}">
      <div class="row"><div><label>Contact person</label><input name="contactPerson" value="${esc(f?.contact_person || '')}"></div><div><label>Mobile</label><input name="phone" value="${esc(f?.phone || '')}"></div></div>
      <div class="row"><div><label>Email</label><input name="email" value="${esc(f?.email || '')}"></div><div><label>Usual brokerage %</label><input name="defaultPct" inputmode="decimal" value="${f?.default_pct != null ? toNum(f.default_pct) : ''}" placeholder="e.g. 2"></div></div>
      <div class="row4"><div><label>PAN</label><input name="pan" value="${esc(f?.pan || '')}"></div><div><label>GSTIN</label><input name="gstin" value="${esc(f?.gstin || '')}"></div><div><label>MahaRERA agent no.</label><input name="reraNo" value="${esc(f?.rera_no || '')}"></div><div><label>Active</label><select name="active"><option value="true">Yes</option><option value="false" ${f && !f.active ? 'selected' : ''}>No</option></select></div></div>
      <label>Note</label><input name="note" value="${esc(f?.note || '')}">`,
    async (x) => { const r = await api('/api/partners', { action: 'cp-save', id: f ? f.id : null, ...x, active: x.active === 'true' }); toast('Saved.'); after(r.id); });

  async function partners() {
    if (!proj) return noProject();
    const d = await api(`/api/partners?project=${proj}&ledger=1`);
    const F = d.firms, sum = (k) => F.reduce((a, f) => a + toNum(f[k]), 0);
    $('#page').innerHTML = `<div class="page-head"><div><h1>Channel partner ledger</h1><p class="muted">Firm by firm: the brokerage earned on its live bookings, the bills received, pass back, payments (RTGS) and what is still owed. A payment counts once someone else has verified it. Brokerage is due once ${d.rule.afterRegistration ? 'the agreement is registered and ' : ''}${d.rule.minReceivedPct}% of the agreement value has been received.</p></div>
      <div class="actions" style="margin:0">${anyOf('accounts.manage', 'accounts.enter', 'tm.manage') ? '<a class="btn ghost" href="#/cpportal">Partner portal: firms, duplicates, invitations</a>' : ''}${d.can.firm ? '<button id="cpAdd">Add a firm</button>' : ''}${d.can.rule ? '<button class="ghost" id="rule">Change the rule</button>' : ''}</div></div>
      <div class="panel" id="cpBills"></div>
      <div class="panel"><div class="kpis">${kpi(F.filter((f) => f.flats).length, 'firms with live bookings')}${kpi(F.reduce((a, f) => a + f.flats, 0), 'bookings via partners')}${kpi(cr(sum('brokerage')), 'brokerage earned')}${kpi(cr(sum('passBack')), 'pass back')}${kpi(cr(sum('paid') + sum('paidBefore')), 'paid (RTGS)')}${kpi(cr(sum('toVerify')), 'waiting to be verified', sum('toVerify') ? 'bad' : '')}${kpi(cr(sum('balance')), 'still owed')}${kpi(cr(sum('dueNow')), 'due now', sum('dueNow') ? 'bad' : '')}</div></div>
      <div class="panel table-wrap"><input class="search" id="cpq" placeholder="Find a firm"><table id="cpt"><tr><th>Firm</th><th class="num">Flats</th><th class="num">Agreement value</th><th class="num">Collected</th><th class="num">Brokerage</th><th class="num">Billed</th><th class="num">Pass back</th><th class="num">Paid (RTGS)</th><th class="num">To verify</th><th class="num">Balance</th><th class="num">Due now</th></tr>
        ${F.map((f) => `<tr class="click" data-cp="${f.id}" data-s="${esc(f.name.toLowerCase())}"><td><b>${esc(f.name)}</b>${f.active ? '' : ' <span class="pill grey">inactive</span>'}${f.cancelled ? `<br><span class="small muted">${f.cancelled} cancelled${f.recoverable ? ', ' + inr(f.recoverable) + ' to recover' : ''}</span>` : ''}</td><td class="num">${f.flats}</td><td class="num">${cr(f.agreementValue)}</td><td class="num">${cr(f.received)}</td>
          <td class="num">${inr(f.brokerage)}</td><td class="num">${f.billed ? inr(f.billed) : '—'}</td><td class="num">${f.passBack ? inr(f.passBack) : '—'}</td><td class="num">${f.paid + f.paidBefore ? inr(f.paid + f.paidBefore) : '—'}</td><td class="num ${f.toVerify ? 'bad-t' : ''}">${f.toVerify ? inr(f.toVerify) : '—'}</td>
          <td class="num"><b>${inr(f.balance)}</b></td><td class="num ${f.dueNow ? 'bad-t' : ''}">${f.dueNow ? inr(f.dueNow) : '—'}</td></tr>`).join('') || '<tr><td colspan="11" class="muted">No channel partner bookings yet.</td></tr>'}</table></div>`;
    billsPanel($('#cpBills'), null).catch(() => { if ($('#cpBills')) $('#cpBills').remove(); });
    document.querySelectorAll('tr[data-cp]').forEach((tr) => (tr.onclick = () => go(`#/cp/${tr.dataset.cp}`)));
    $('#cpq').oninput = (e) => { const v = e.target.value.trim().toLowerCase(); document.querySelectorAll('#cpt tr[data-s]').forEach((tr) => { tr.style.display = !v || tr.dataset.s.includes(v) ? '' : 'none'; }); };
    if ($('#cpAdd')) $('#cpAdd').onclick = () => cpForm(null, (id) => go(`#/cp/${id}`));
    if ($('#rule')) $('#rule').onclick = () => dialog(`<h2>When brokerage becomes due</h2>
      <label class="check"><input type="checkbox" name="afterRegistration" ${d.rule.afterRegistration ? 'checked' : ''}> Only after the agreement is registered</label>
      <label>And at least this % of the agreement value received</label><input name="minReceivedPct" type="number" min="0" max="100" step="0.5" value="${esc(d.rule.minReceivedPct)}">`,
    async (x) => { await api('/api/partners', { action: 'rule', afterRegistration: x.afterRegistration === 'on', minReceivedPct: x.minReceivedPct }); partners(); });
  }

  async function cpPage(id) {
    const d = await api(`/api/partners?project=${proj}&cp=${id}`);
    const f = d.firm;
    const KIND = { bill: 'Bill received', pass_back: 'Pass back', payment: 'Paid (RTGS)' };
    const live = d.bookings.filter((b) => b.status === 'active'), canc = d.bookings.filter((b) => b.status === 'cancelled');
    $('#page').innerHTML = `<p class="crumbs"><a href="#/partners">Channel partner ledger</a> › ${esc(f.name)}</p>
      <div class="page-head"><div><h1>${esc(f.name)}${f.active ? '' : ' <span class="pill grey">inactive</span>'}</h1><p class="muted">${esc([f.contact_person, f.phone, f.email, f.pan ? 'PAN ' + f.pan : '', f.gstin ? 'GSTIN ' + f.gstin : '', f.rera_no ? 'RERA ' + f.rera_no : '', f.default_pct != null ? 'usual brokerage ' + toNum(f.default_pct) + '%' : ''].filter(Boolean).join(' · ') || 'No contact details yet.')}</p></div>
        <div class="actions" style="margin:0">${d.can.firm ? '<button class="ghost" id="cpEdit">Firm details</button>' : ''}${d.can.bill ? '<button class="ghost" data-k="bill">Record a bill</button><button class="ghost" data-k="pass_back">Pass back</button>' : ''}${d.can.pay ? '<button data-k="payment">Record a payment (RTGS)</button>' : ''}</div></div>
      <div class="panel"><div class="kpis">${kpi(f.flats, 'live bookings')}${kpi(cr(f.agreementValue), 'agreement value')}${kpi(cr(f.received), 'collected')}${kpi(inr(f.brokerage), 'brokerage earned')}${kpi(inr(f.passBack), 'pass back')}${kpi(inr(f.paid + f.paidBefore), 'paid (RTGS)')}${kpi(inr(f.toVerify), 'waiting to be verified', f.toVerify ? 'bad' : '')}${kpi(inr(f.balance), 'balance owed')}${kpi(inr(f.dueNow), 'due now', f.dueNow ? 'bad' : '')}</div>
        <p class="small muted">Balance = brokerage earned − pass back − paid. ${f.billed ? `Bills received: ${inr(f.billed)}.` : 'No bills received yet.'}${f.recoverable ? ` <b class="bad-t">${inr(f.recoverable)} was paid on cancelled bookings: recover or adjust it.</b>` : ''}</p></div>
      <div class="panel table-wrap"><h2>Bookings</h2><table><tr><th>Flat</th><th>Buyer</th><th class="num">Agreement value</th><th class="num">%</th><th class="num">Brokerage</th><th class="num">Received</th><th>Registered</th><th class="num">Pass back</th><th class="num">Paid</th><th class="num">Balance</th><th>Status</th></tr>
        ${[...live, ...canc].map((b) => `<tr class="${b.status === 'cancelled' ? 'dim' : ''}"><td><a href="#/booking/${b.booking_id}">${esc(b.unit_no)}</a></td><td>${esc(b.buyers || '')}</td><td class="num">${inr(b.agreement_value)}</td><td class="num">${b.brokerage_pct != null ? toNum(b.brokerage_pct) + '%' : '—'}</td><td class="num">${b.status === 'active' ? inr(b.brokerage) : '—'}</td>
          <td class="num">${toNum(b.received_pct)}%</td><td>${b.registration_date ? fmtD(b.registration_date) : '<span class="muted">no</span>'}</td><td class="num">${b.pass_back ? inr(b.pass_back) : '—'}</td><td class="num">${b.paid + b.paid_before ? inr(b.paid + b.paid_before) : '—'}${b.to_verify ? `<br><span class="small bad-t">${inr(b.to_verify)} to verify</span>` : ''}</td>
          <td class="num">${b.status === 'active' ? inr(b.balance) : '—'}</td><td>${{ Due: '<span class="pill bad">due</span>', 'Not yet due': `<span class="pill grey">not yet due</span><br><span class="small muted">${esc(b.why)}</span>`, Paid: '<span class="pill good">paid</span>', 'No amount': '<span class="pill">no amount</span>', Cancelled: '<span class="pill grey">cancelled</span>', 'Cancelled: recover': '<span class="pill bad">cancelled: recover</span>' }[b.state] || ''}</td></tr>`).join('') || '<tr><td colspan="11" class="muted">No bookings through this firm.</td></tr>'}</table></div>
      <div class="panel table-wrap"><h2>Ledger</h2><table><tr><th>Date</th><th>Entry</th><th>Flat</th><th>Bill / UTR</th><th class="num">Amount</th><th>Status</th><th>By</th><th></th></tr>
        ${d.entries.map((e) => `<tr><td>${fmtD(e.entry_date)}</td><td>${KIND[e.kind] || e.kind}</td><td>${esc(e.unit_no || 'whole firm')}</td><td>${esc(e.reference || '')}${e.note ? `<br><span class="small muted">${esc(e.note)}</span>` : ''}</td><td class="num">${inr(e.amount)}</td>
          <td>${e.kind === 'payment' ? (e.verified_at ? `<span class="pill good">verified</span><br><span class="small muted">${esc(e.verified_name || '')}</span>` : '<span class="pill bad">to verify</span>') : ''}</td><td>${esc(e.by_name || '')}</td>
          <td style="white-space:nowrap">${e.kind === 'payment' && !e.verified_at && d.can.verify && e.created_by !== d.me ? `<button class="small" data-ver="${e.id}">Verify</button>` : ''}${d.can.verify ? ` <button class="link small" data-cx="${e.id}">Cancel</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No bills, pass back or payments yet.</td></tr>'}</table>
        <p class="small muted">Before verifying a payment, check it against the partner's bill, the bookings above and the bank statement. The person who entered a payment cannot verify it.</p></div>
      <div class="panel" id="cpPortalBills"><p class="muted small">Loading…</p></div>
      <div class="panel" id="cpdocs"><h2>Bills and papers</h2><p class="muted small">Loading…</p></div>`;
    docsPanel('cp', f.id, $('#cpdocs'), f.name);
    billsPanel($('#cpPortalBills'), f.id, () => cpPage(id)).catch(() => { if ($('#cpPortalBills')) $('#cpPortalBills').remove(); });
    if ($('#cpEdit')) $('#cpEdit').onclick = () => cpForm(f, () => cpPage(id));
    document.querySelectorAll('[data-k]').forEach((x) => (x.onclick = () => {
      const k = x.dataset.k;
      dialog(`<h2>${KIND[k]} · ${esc(f.name)}</h2>
        <p class="muted">Balance owed ${inr(f.balance)}${f.toVerify ? `, of which ${inr(f.toVerify)} is already paid and waiting to be verified` : ''}.${k === 'payment' ? ' The payment counts once someone else verifies it.' : ''}</p>
        <label>Flat (or the whole firm)</label><select name="bookingId"><option value="">Whole firm</option>${live.map((b) => `<option value="${b.booking_id}">${esc(b.unit_no)} · balance ${inr(b.balance)}${b.state === 'Not yet due' ? ' · not yet due' : ''}</option>`).join('')}</select>
        <div class="row"><div><label>Date</label><input type="date" name="date" max="${todayIso()}" value="${todayIso()}" required></div><div><label>Amount (₹)</label><input name="amount" inputmode="decimal" required></div></div>
        <div class="row"><div><label>${k === 'bill' ? 'Bill / invoice no.' : k === 'payment' ? 'UTR / cheque no.' : 'Reference (optional)'}</label><input name="reference" ${k === 'pass_back' ? '' : 'required'}></div><div><label>Note</label><input name="note" placeholder="${k === 'pass_back' ? 'e.g. passed back to the buyer of A-1002' : ''}"></div></div>
        ${k === 'payment' && can('cancellation.approve') ? '<label class="check"><input type="checkbox" name="override"> Management approves paying before the brokerage is due</label>' : ''}`,
      async (v) => { const r = await api('/api/partners', { action: 'cp-entry', projectId: proj, cpId: f.id, kind: k, ...v, bookingId: v.bookingId || null, override: v.override === 'on' }); toast(r.toVerify ? 'Payment recorded. It counts once someone else verifies it.' : 'Saved.'); cpPage(id); });
    }));
    document.querySelectorAll('[data-ver]').forEach((x) => (x.onclick = async () => { if (!confirm('Verify this payment? Check it against the bill and the bank statement first.')) return; try { await api('/api/partners', { action: 'cp-verify', id: +x.dataset.ver }); toast('Payment verified.'); cpPage(id); } catch (e) { alert(e.message); } }));
    document.querySelectorAll('[data-cx]').forEach((x) => (x.onclick = async () => { const r = prompt('Cancel this entry? It stays in the audit log. Reason:'); if (!r) return; try { await api('/api/partners', { action: 'cp-cancel', id: +x.dataset.cx, reason: r }); cpPage(id); } catch (e) { alert(e.message); } }));
  }

  // ---------- partner bills from the portal (in the CP ledger) ----------
  // The file comes back in parts (a response may carry at most 4.5 MB) and is opened as one file in a new tab.
  async function openBill(id, name) {
    const w = window.open('', '_blank');
    try {
      const parts = []; let p;
      for (let i = 0; ; i++) { p = await api(`/api/partners?billfile=${id}&part=${i}`); parts.push(Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0))); if (i >= p.parts - 1) break; }
      const url = URL.createObjectURL(new Blob(parts, { type: p.mime }));
      if (w) w.location.href = url; else { const a = document.createElement('a'); a.href = url; a.download = name || p.name; a.click(); }
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (e) { if (w) w.close(); alert(e.message); }
  }
  const BILL_ST = { submitted: '<span class="pill warn">to check</span>', checked: '<span class="pill good">checked</span>', rejected: '<span class="pill bad">rejected</span>' };
  async function billsPanel(el, cpId, after) {
    if (!anyOf('accounts.view', 'accounts.enter', 'brokerage.bill', 'brokerage.pay')) { el.remove(); return; }
    const d = await api(`/api/partners?bills=1${cpId ? '&cp=' + cpId : '&status=submitted'}`);
    if (!cpId && !d.rows.length) { el.remove(); return; }
    el.innerHTML = `<h2>${cpId ? 'Bills from the partner portal' : `Partner bills to check (${d.rows.length})`}</h2>
      <p class="small muted">Tax invoices partners sent on the partner portal. Open the bill, check it against the bookings and the brokerage, then mark it checked (it becomes a bill in the ledger) or rejected with the reason (the partner sees it).</p>
      <div class="table-wrap"><table><tr>${cpId ? '' : '<th>Firm</th>'}<th>Bill no.</th><th>Date</th><th class="num">Amount</th><th class="num">GST</th><th>Flats</th><th>Sent</th><th>Status</th><th></th></tr>
      ${d.rows.map((b) => `<tr>${cpId ? '' : `<td><a href="#/cp/${b.cp_id}">${esc(b.firm)}</a><br><span class="small muted">${esc(b.cp_code || '')}</span></td>`}<td><b>${esc(b.bill_no)}</b></td><td>${fmtD(b.bill_date)}</td><td class="num">${inr(b.amount)}</td><td class="num">${inr(b.gst)}</td>
        <td>${esc(b.flats || 'whole firm')}</td><td>${fmtD(String(b.submitted_at || '').slice(0, 10))}</td><td>${BILL_ST[b.status] || esc(b.status)}${b.reason ? `<br><span class="small muted">${esc(b.reason)}</span>` : ''}${b.checked_name ? `<br><span class="small muted">${esc(b.checked_name)}</span>` : ''}</td>
        <td style="white-space:nowrap"><button class="small ghost" data-bopen="${b.id}" data-bn="${esc(b.file_name || '')}">Open</button>${b.status === 'submitted' && d.canCheck ? ` <button class="small" data-bck="${b.id}">Checked</button> <button class="small ghost" data-brj="${b.id}">Reject</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="${cpId ? 8 : 9}" class="muted">No bills from the portal yet.</td></tr>`}</table></div>`;
    el.querySelectorAll('[data-bopen]').forEach((x) => (x.onclick = () => openBill(+x.dataset.bopen, x.dataset.bn)));
    el.querySelectorAll('[data-bck]').forEach((x) => (x.onclick = async () => { if (!confirm('Mark this bill checked? It is then entered as a bill in the ledger.')) return; try { await api('/api/partners', { action: 'cp-bill-check', id: +x.dataset.bck, decision: 'checked' }); toast('Bill checked.'); after ? after() : billsPanel(el, cpId); } catch (e) { alert(e.message); } }));
    el.querySelectorAll('[data-brj]').forEach((x) => (x.onclick = async () => { const r = prompt('Reject this bill? The partner sees the reason. Reason:'); if (!r) return; try { await api('/api/partners', { action: 'cp-bill-check', id: +x.dataset.brj, decision: 'rejected', reason: r }); toast('Bill rejected.'); billsPanel(el, cpId); } catch (e) { alert(e.message); } }));
  }

  // ---------- partner portal (Accounts): firms not on the portal, duplicates, merges, invitations, clean-up sheet ----------
  async function cpPortalPage() {
    const d = await api('/api/partners?portal=1');
    const merges = d.merges, batches = [...new Set(merges.map((m) => m.batch).filter(Boolean))];
    const mRow = (m) => {
      const what = m.reference ? `Mark <b>${esc(m.into.name)}</b> as a reference (direct sale), not a channel partner`
        : m.from.length ? `Merge ${m.from.map((f) => `<b>${esc(f.name)}</b> (${f.bookings} flats)`).join(', ')} into <b>${esc(m.into.name)}</b> (${m.into.bookings} flats)${m.keepName !== m.into.name ? `, named <b>${esc(m.keepName)}</b>` : ''}`
        : `Rename <b>${esc(m.into.name)}</b>${m.keepName !== m.into.name ? ` to <b>${esc(m.keepName)}</b>` : ''}`;
      const ct = Object.entries(m.contacts || {}).map(([k, v]) => `${{ contact: 'contact', mobile: 'mobile', email: 'email', rera: 'RERA', gstin: 'GSTIN' }[k] || k} ${esc(v)}`).join(', ');
      const mine = m.requestedBy === d.me;
      return `<tr><td>#${m.id}${m.batch ? `<br><span class="small muted">${esc(m.batch)}</span>` : ''}</td><td>${what}${ct ? `<br><span class="small muted">Contacts: ${ct}</span>` : ''}${m.note ? `<br><span class="small muted">${esc(m.note)}</span>` : ''}</td><td>${esc(m.requestedName || '')}<br><span class="small muted">${fmtDate(m.requestedAt)}</span></td>
        <td style="white-space:nowrap">${d.can.approve && (!mine || me.role === 'admin') ? `<button class="small" data-mok="${m.id}">Approve</button> <button class="small ghost" data-mno="${m.id}">Reject</button>` : ''}${mine ? ` <button class="link small" data-mcx="${m.id}">Withdraw</button>` : ''}</td></tr>`;
    };
    $('#page').innerHTML = `<p class="crumbs"><a href="#/partners">Channel partner ledger</a> › Partner portal</p>
      <div class="page-head"><div><h1>Partner portal: firms, duplicates and invitations</h1><p class="muted">Firms in the ERP from the bookings and the accounts sheet that are not on the partner portal yet. Clean up duplicate names first (merges are approved by the partner approvers), then invite each firm: it gets a one-time link, verifies a code sent to the mobile and email you confirm, and becomes a partner waiting for approval like any other.</p></div>
        <div class="actions" style="margin:0">${d.can.invite ? '<button class="ghost" id="cuDl">Download clean-up sheet</button>' : ''}${d.can.request ? '<button id="cuUp">Upload cleaned sheet</button><input type="file" id="cuFile" accept=".xlsx,.csv" hidden>' : ''}</div></div>
      <div id="cuPrev"></div>
      ${merges.length ? `<div class="panel table-wrap"><h2>${d.can.approve ? 'Merges to approve' : 'Merges waiting for approval'} (${merges.length})</h2>
        ${d.can.approve && batches.length ? `<div class="actions" style="margin:0 0 10px">${batches.map((b) => `<button class="small" data-bok="${esc(b)}">Approve the whole batch ${esc(b)} (${merges.filter((m) => m.batch === b).length})</button>`).join(' ')}</div>` : ''}
        <table><tr><th>Request</th><th>What</th><th>Asked by</th><th></th></tr>${merges.map(mRow).join('')}</table>
        <p class="small muted">On approval every booking, brokerage entry, document, bill and telecalling record of the merged firms moves to the firm that is kept, in one step. The merged names stay as spellings of the kept firm, so a later import does not split it again. The person who asked cannot approve.</p></div>` : ''}
      ${d.can.invite ? `<div class="panel"><div class="kpis">${kpi(d.notOnPortal.length, 'firms not on the portal')}${kpi(d.notOnPortal.filter((f) => f.bookings).length, 'of them with live bookings')}${kpi(d.duplicates.length, 'possible duplicate groups')}${kpi(d.portalCount, 'firms on the portal')}</div></div>
      ${d.duplicates.length ? `<div class="panel table-wrap"><h2>Possible duplicates</h2><p class="small muted">The same firm written differently: spacing, dots, capitals, plurals, words like Realty / Properties / Pvt Ltd, or the firm named in brackets after a person.</p>
        <table><tr><th>Firms</th><th>Why</th><th></th></tr>${d.duplicates.map((g, i) => `<tr><td>${g.firms.map((f) => `${esc(f.name)} <span class="small muted">#${f.id} · ${f.bookings} flats${f.onPortal ? ' · on the portal ' + esc(f.cpCode || '') : ''}${f.mergeRequest ? ' · in request #' + f.mergeRequest : ''}</span>`).join('<br>')}</td>
          <td class="small">${esc(g.why.join('; '))}</td><td>${d.can.request && !g.firms.some((f) => f.mergeRequest) ? `<button class="small ghost" data-grp="${i}">Ask to merge</button>` : ''}</td></tr>`).join('')}</table></div>` : ''}
      <div class="panel table-wrap"><h2>Firms not on the portal yet</h2><input class="search" id="npq" placeholder="Find a firm">
        <table id="npt"><tr><th>Firm</th><th class="num">Flats</th><th>Projects</th><th>Mobile / email</th><th>Invitation</th><th></th></tr>
        ${d.notOnPortal.map((f) => `<tr data-s="${esc(f.name.toLowerCase())}"><td><b>${esc(f.name)}</b> <span class="small muted">#${f.id}</span>${f.duplicates.length ? `<br><span class="small bad-t">Possible duplicate of ${f.duplicates.map((x) => esc(x.name)).join(', ')}</span>` : ''}</td>
          <td class="num">${f.bookings}${f.cancelled ? `<br><span class="small muted">${f.cancelled} cancelled</span>` : ''}</td><td class="small">${esc(f.projects || '')}</td><td class="small">${esc(f.phone || '—')}<br>${esc(f.email || '—')}</td>
          <td class="small">${f.invite ? (f.invite.used ? 'accepted' : f.invite.live ? `sent ${fmtD(String(f.invite.at).slice(0, 10))}${f.invite.sentTo ? ' to ' + esc(f.invite.sentTo) : ''}<br>expires ${fmtD(String(f.invite.expires).slice(0, 10))}` : 'expired') : '—'}</td>
          <td>${f.merge_request ? `<span class="small muted">merge #${f.merge_request} pending</span>` : `<button class="small" data-inv="${f.id}">${f.invite && f.invite.live ? 'Invite again' : 'Invite to the portal'}</button>`}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Every firm is on the portal.</td></tr>'}</table></div>` : ''}`;
    const reload = () => cpPortalPage();
    document.querySelectorAll('[data-mok],[data-mno]').forEach((x) => (x.onclick = async () => {
      const ok = !!x.dataset.mok, id = +(x.dataset.mok || x.dataset.mno);
      const reason = ok ? '' : prompt('Reject this merge? Reason:'); if (!ok && !reason) return;
      if (ok && !confirm('Approve? The firms are merged now, in one step.')) return;
      try { await api('/api/partners', { action: 'merge-decide', id, approve: ok, reason }); toast(ok ? 'Merged.' : 'Rejected.'); reload(); } catch (e) { alert(e.message); }
    }));
    document.querySelectorAll('[data-bok]').forEach((x) => (x.onclick = async () => { if (!confirm(`Approve every request in batch ${x.dataset.bok}?`)) return; try { const r = await api('/api/partners', { action: 'merge-batch', batch: x.dataset.bok, approve: true }); toast(`${r.done.length} approved${r.failed.length ? `, ${r.failed.length} could not be done` : ''}.`); if (r.failed.length) alert(r.failed.map((f) => `#${f.id}: ${f.reason}`).join('\n')); reload(); } catch (e) { alert(e.message); } }));
    document.querySelectorAll('[data-mcx]').forEach((x) => (x.onclick = async () => { if (!confirm('Withdraw this request?')) return; try { await api('/api/partners', { action: 'merge-cancel', id: +x.dataset.mcx }); reload(); } catch (e) { alert(e.message); } }));
    document.querySelectorAll('[data-grp]').forEach((x) => (x.onclick = () => {
      const g = d.duplicates[+x.dataset.grp], top = g.firms[0];
      dialog(`<h2>Ask to merge</h2><p class="muted">Choose the firm to keep (its bookings, ledger and login stay; the others move into it), tick the firms that are the same, and the name to keep. The partner approvers then approve it.</p>
        <table>${g.firms.map((f) => `<tr><td><label class="check" style="margin:0"><input type="radio" name="into" value="${f.id}" ${f.id === top.id ? 'checked' : ''}> keep</label></td><td><label class="check" style="margin:0"><input type="checkbox" name="from" value="${f.id}" ${f.id === top.id ? '' : 'checked'}> merge</label></td><td>${esc(f.name)} <span class="small muted">#${f.id} · ${f.bookings} flats${f.onPortal ? ' · on the portal' : ''}</span></td></tr>`).join('')}</table>
        <label>Name to keep</label><select name="pick">${g.firms.map((f) => `<option>${esc(f.name)}</option>`).join('')}</select>
        <label>Or type the correct name</label><input name="keepName" placeholder="leave empty to use the name chosen above">
        <label>Note</label><input name="note">`, async (v, form) => {
        const into = +v.into, fromIds = [...form.querySelectorAll('[name=from]:checked')].map((i) => +i.value).filter((i) => i !== into);
        if (!fromIds.length) throw new Error('Tick at least one firm to merge into the one kept.');
        await api('/api/partners', { action: 'merge-request', intoId: into, fromIds, keepName: (v.keepName || '').trim() || v.pick, note: v.note });
        toast('Sent for approval.'); reload();
      });
    }));
    document.querySelectorAll('[data-inv]').forEach((x) => (x.onclick = () => {
      const f = d.notOnPortal.find((r) => r.id === +x.dataset.inv);
      const dl = dialog(`<h2>Invite ${esc(f.name)} to the partner portal</h2><p class="muted">Confirm the firm's mobile and email: the invitation goes there, and so does the code the firm types to set up its login. A new invitation replaces any earlier one; it works once and for 14 days.</p>
        <div class="row"><div><label>Mobile</label><input name="mobile" inputmode="tel" value="${esc(f.phone || '')}"></div><div><label>Email</label><input name="email" type="email" value="${esc(f.email || '')}"></div></div><div id="invRes"></div>`, async (v) => {
        const r = await api('/api/partners', { action: 'invite', id: f.id, mobile: v.mobile, email: v.email });
        alert(`${r.sentTo ? 'Invitation sent to ' + r.sentTo + '.' : r.warning || 'Invitation made.'}\n\nThe link (you can also send it yourself):\n${r.link}`);
        reload();
      });
      dl.querySelector('[value=save]').textContent = 'Invite';
    }));
    if ($('#npq')) $('#npq').oninput = (e) => { const s = e.target.value.trim().toLowerCase(); document.querySelectorAll('#npt tr[data-s]').forEach((tr) => { tr.style.display = !s || tr.dataset.s.includes(s) ? '' : 'none'; }); };
    if ($('#cuDl')) $('#cuDl').onclick = async (e) => {
      e.target.disabled = true;
      try { const r = await api('/api/partners?cleanup=1'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = r.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
      catch (x) { alert(x.message); } finally { e.target.disabled = false; }
    };
    if ($('#cuUp')) {
      $('#cuUp').onclick = () => $('#cuFile').click();
      $('#cuFile').onchange = async (e) => {
        const file = e.target.files[0]; e.target.value = ''; if (!file) return;
        const box = $('#cuPrev'); box.innerHTML = '<div class="panel"><p class="muted">Reading the sheet…</p></div>';
        try {
          const b64 = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('Could not read the file.')); r.readAsDataURL(file); });
          const p = await api('/api/partners', { action: 'cleanup-preview', file: b64, name: file.name });
          const ct = (c) => Object.entries(c || {}).map(([k, v]) => `${k} ${esc(v)}`).join(', ');
          box.innerHTML = `<div class="panel table-wrap"><h2>What the sheet ${esc(file.name)} will do</h2>
            <div class="kpis">${kpi(p.rows, 'firms on the sheet')}${kpi(p.merges, 'merges')}${kpi(p.merged, 'firms merged away')}${kpi(p.renames, 'renamed')}${kpi(p.contactFixes, 'contacts updated')}${kpi(p.references.length, 'marked as reference')}${kpi(p.refused.length, 'refused / not used', p.refused.length ? 'bad' : '')}</div>
            ${p.plan.length ? `<table><tr><th>Rows</th><th>Kept firm</th><th>Merged into it</th><th>Name</th><th>Contacts</th></tr>${p.plan.map((x) => `<tr><td class="small">${esc(x.rows.join(', '))}</td><td>${esc(x.keep.name)} <span class="small muted">#${x.keep.id} · ${x.keep.flats} flats${x.keep.onPortal ? ' · on the portal' : ''}</span></td>
              <td>${x.merge.map((m) => `${esc(m.name)} <span class="small muted">#${m.id} · ${m.flats} flats</span>`).join('<br>') || '—'}</td><td>${x.rename ? `<b>${esc(x.keepName)}</b>` : '<span class="muted">unchanged</span>'}</td><td class="small">${ct(x.contacts) || '—'}</td></tr>`).join('')}</table>` : ''}
            ${p.references.length ? `<h3>Reference / direct sale (never merged or invited)</h3><p>${p.references.map((r) => `${esc(r.name)} <span class="small muted">#${r.id}</span>`).join(', ')}</p>` : ''}
            ${p.refused.length ? `<h3>Refused or not used</h3><table><tr><th>Row</th><th>Firm</th><th>Why</th></tr>${p.refused.map((r) => `<tr><td class="small">${esc(r.row)}</td><td>${esc(r.name || r.id || '')}</td><td class="small">${esc(r.reason)}</td></tr>`).join('')}</table>` : ''}
            <div class="actions">${p.plan.length || p.references.length ? '<button id="cuSend">Send for approval</button>' : ''}<button class="ghost" id="cuX">Close</button></div>
            <p class="small muted">Nothing changes until the partner approvers approve. They can approve the whole batch at once or one by one.</p></div>`;
          $('#cuX').onclick = () => { box.innerHTML = ''; };
          if ($('#cuSend')) $('#cuSend').onclick = async (ev) => { ev.target.disabled = true; try { const r = await api('/api/partners', { action: 'cleanup-submit', file: b64, name: file.name }); toast(`${r.requests.length} requests sent for approval (batch ${r.batch}).`); if (r.failed.length) alert(r.failed.map((f) => `${f.name}: ${f.reason}`).join('\n')); reload(); } catch (x) { ev.target.disabled = false; alert(x.message); } };
        } catch (x) { box.innerHTML = `<div class="panel"><div class="err">${esc(x.message)}</div></div>`; }
      };
    }
  }

  // ---------- accounts (the Master Accounts sheet, tab for tab) ----------
  const accFmt = (c, v) => {
    if (v == null || v === '') return '';
    if (c.type === 'money') return inr(v, Math.abs(toNum(v)) < 100 && toNum(v) % 1 ? 2 : 0);
    if (c.type === 'date') return fmtD(String(v).slice(0, 10));
    if (c.type === 'pct') return (toNum(v) * 100).toFixed(toNum(v) * 100 % 1 ? 1 : 0) + '%';
    if (c.type === 'num') return String(toNum(v) % 1 ? toNum(v) : Math.round(toNum(v)));
    return esc(v);
  };
  const ACC_FILTERS = {
    receipts: [['', 'All'], ['noHead', 'No head'], ['noUnit', 'Customer, no unit'], ['customer', 'Customer receipts'], ['bounced', 'Bounced']],
    payments: [['', 'All'], ['noHead', 'No head'], ['noPayee', 'No payee'], ['needsBill', 'Needs bill details']],
    recon: [['open', 'Open'], ['', 'All']], compliance: [['pending', 'Pending'], ['', 'All']],
    cancellations: [['notRefunded', 'Not refunded yet'], ['refundedRows', 'Refunded'], ['', 'All']],
    pdc: [['pdcPending', 'Pending'], ['pdcNotIssued', 'Not issued yet'], ['pdcCleared', 'Cleared'], ['pdcBounced', 'Bounced / cancelled'], ['pdcPurchase', 'Purchase (to clear)'], ['pdcSra', 'SRA (to clear)'], ['pdcContractor', 'Contractor / other (to clear)'], ['', 'All']],
  };
  // Split rows (Tally style): the original payment on one line as it was, its parts just below it with their bill numbers.
  // The server marks each part with _split = { base, part, n, total }; total is the whole original payment.
  // Journal vouchers a payment out settles (acc_jv_links): their expense lines, shown under the payment, not counted
  // again in the total (16 Nov 2026, Accounts).
  const accJvRows = (r, show) => (r && r._jv ? r._jv.map((j) => (j.lines.filter((l) => l.debit).length ? j.lines.filter((l) => l.debit) : [{ ledger: j.missing ? '(journal not in the ERP yet: run Sync with Tally)' : '', debit: null }]).map((l) => `<tr class="jv-l">${show.map((c) => `<td class="${['money', 'num', 'pct'].includes(c.type) ? 'num' : ''}">${c.key === 'ref_id' ? `↳ ${esc(j.ref)}` : c.key === 'txn_date' ? (j.date ? fmtD(String(j.date).slice(0, 10)) : '') : c.key === 'amount' ? (l.debit != null ? inr(l.debit) : '') : c.key === 'head' ? esc(l.ledger || '') : c.key === 'remark' ? esc(j.narration || 'Journal') : ''}</td>`).join('')}</tr>`).join('')).join('') : '');
  const accSplitRows = (rows, show) => {
    if (!show.some((c) => c.key === 'amount')) return rows.map((r) => ({ r }));
    const groups = new Map();
    rows.forEach((r) => { if (r._split) { if (!groups.has(r._split.base)) groups.set(r._split.base, []); groups.get(r._split.base).push(r); } });
    const out = [], done = new Set();
    for (const r of rows) {
      if (!r._split) { out.push({ r }); continue; }
      const b = r._split.base; if (done.has(b)) continue; done.add(b);
      const parts = groups.get(b).sort((x, y) => x._split.part - y._split.part), same = (k) => (parts.every((p) => (p[k] || '') === (parts[0][k] || '')) ? parts[0][k] : '');
      out.push({ head: { ref_id: b, txn_date: parts[0].txn_date, bank: parts[0].bank, amount: r._split.total, head: same('head'), payee: same('payee'), payer_name: same('payer_name'), unit_no: same('unit_no'),
        description: parts.map((p) => p.description).find(Boolean) || '', remark: `Split into ${r._split.n} parts${parts.length < r._split.n ? ` (${parts.length} shown here)` : ''}` } });
      parts.forEach((p) => out.push({ r: p, part: true }));
    }
    return out;
  };
  const ACC_SHOW = { // columns shown in the list (all columns are in the form)
    receipts: ['ref_id', 'txn_date', 'bank', 'amount', 'head', 'payment_head', 'unit_no', 'payer_name', 'payer_type', 'cheque_status', 'description', 'remark'],
    payments: ['ref_id', 'txn_date', 'bank', 'amount', 'head', 'bill_no', 'unit_no', 'payee', 'remark', 'needs', 'description'],
    cancellations: ['cancel_date', 'unit_no', 'client', 'final_av', 'received', 'deduction', 'refund_due', 'refund_rtgs', 'refund_white', 'refund_status', 'crm_now', 'books_received', 'books_refunded', 'to_refund', 'books_check', 'cp'],
  };
  const accMonth = (ym) => { const [y, m] = String(ym).split('-'); return m ? `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m - 1]} ${y}` : ym; };
  // Filters on the register's dropdown columns (Cash Flow Head, Bank, Payee, Unit…) and "Totals by" for a report
  function accFilterBox(d, state) {
    const fcs = (d.filterCols || []).map((k) => d.reg.cols.find((c) => c.key === k)).filter(Boolean);
    if (!fcs.length) return '';
    const active = Object.values(state.m).some(Boolean) || state.by;
    const ctl = (c) => {
      const L = c.list ? d.lists[c.list] || [] : [], v = state.m[c.key] || '';
      if (c.unit || c.free || L.length > 40) return `<div><label>${esc(c.label)}</label><input class="amf" data-k="${c.key}" value="${esc(v)}" ${c.list ? `list="fl_${c.key}"` : ''} placeholder="${c.unit ? 'A-1001' : 'Any'}">${c.list ? `<datalist id="fl_${c.key}">${L.slice(0, 3000).map((o) => `<option value="${esc(o)}">`).join('')}</datalist>` : ''}</div>`;
      return `<div><label>${esc(c.label)}</label><select class="amf" data-k="${c.key}"><option value="">Any</option><option ${v === '(blank)' ? 'selected' : ''}>(blank)</option>${L.map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}${v && v !== '(blank)' && !L.includes(v) ? `<option selected>${esc(v)}</option>` : ''}</select></div>`;
    };
    return `<details class="acc-filters" ${active ? 'open' : ''} style="margin:12px 0 0"><summary><b>Filters and report</b>${active ? ' <span class="pill">on</span>' : ''} <span class="small muted">filter by head, bank, payee or unit, and total by any of them or by month</span></summary>
      <div class="row" style="grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px;margin-top:8px">${fcs.map(ctl).join('')}
        <div><label>Totals by</label><select id="aby"><option value="">No totals</option>${fcs.map((c) => `<option value="${c.key}" ${state.by === c.key ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}${d.reg.dateKey ? `<option value="month" ${state.by === 'month' ? 'selected' : ''}>Month</option>` : ''}</select></div></div>
      ${active ? '<div class="actions" style="margin:6px 0 0"><button class="ghost small" id="aclear">Clear filters</button></div>' : ''}</details>`;
  }
  // Totals by head (or payee, bank, month…); with dates chosen, the project till date beside each line
  function accGroupsTable(G, amount, total, when, print) {
    const td = !!G.tillDate, N = print ? 'n' : 'num', pct = (v) => (amount ? (Math.round((v || 0) / amount * 1000) / 10) + '%' : '');
    return `<table><tr><th>${esc(G.label)}</th><th class="${N}">Rows${td ? ' (' + esc(when) + ')' : ''}</th><th class="${N}">Total${td ? ' (' + esc(when) + ')' : ''}</th><th class="${N}">Share</th>${td ? `<th class="${N}">Rows (project till date)</th><th class="${N}">Total (project till date)</th>` : ''}</tr>
      ${G.rows.map((g) => `<tr ${print ? '' : `data-g="${esc(g.name)}" style="cursor:pointer"`}><td>${esc(G.by === 'month' ? accMonth(g.name) : g.name)}</td><td class="${N}">${g.n.toLocaleString('en-IN')}</td><td class="${N}">${g.amount != null ? inr(g.amount) : ''}</td><td class="${N}">${pct(g.amount)}</td>${td ? `<td class="${N}">${g.tdN.toLocaleString('en-IN')}</td><td class="${N}">${inr(g.tdAmount)}</td>` : ''}</tr>`).join('')}
      <tr class="${print ? 't' : 'tot'}"><td><b>Total</b></td><td class="${N}"><b>${total.toLocaleString('en-IN')}</b></td><td class="${N}"><b>${amount != null ? inr(amount) : ''}</b></td><td></td>${td ? `<td class="${N}"><b>${G.tillDate.n.toLocaleString('en-IN')}</b></td><td class="${N}"><b>${inr(G.tillDate.amount)}</b></td>` : ''}</tr></table>`;
  }
  function accGroupsPanel(G, amount, total, when) {
    return `<div class="panel table-wrap"><h2>Total by ${esc(G.label)} <span class="small muted">(${G.rows.length}; tap one to see its rows)</span></h2>${accGroupsTable(G, amount, total, when, false)}</div>`;
  }
  // Cancelled flats, the simple view: what each old buyer paid, what was refunded and what is still to refund.
  // The full register (every column, editing) is at #/reg-cancellations/full.
  async function cancelledView() {
    const d = await api('/api/accounts?reg=cancellations&limit=1000&filter=');
    const isDone = (s) => /^(done|nothing to refund)/i.test(String(s || '').trim());
    const rows = d.rows.map((r) => {
      // paid: the list's figure, or what the books show the old buyer paid; due: the refund decided (RTGS + Bank, or the
      // refund due), else what was paid; refunded: what the books show paid back to the old buyer
      const st = isDone(r.refund_status) ? 'Refunded' : /chq|cheque|issued/i.test(r.refund_status || '') ? 'Cheque issued' : 'To refund';
      const paid = toNum(r.received) || toNum(r.books_received);
      const due = toNum(r.refund_rtgs) + toNum(r.refund_white) || (r.refund_due != null && r.refund_due !== '' ? toNum(r.refund_due) : paid);
      const back = toNum(r.books_refunded);
      const left = st === 'Refunded' ? 0 : Math.max(0, due - back);
      return { r, paid, due, back, left, st };
    });
    const T = (f) => rows.filter(f);
    const sum = (a, k) => a.reduce((x, y) => x + y[k], 0);
    const pend = T((x) => x.st !== 'Refunded'), done = T((x) => x.st === 'Refunded');
    let tab = store.get('erp_cv_tab') || 'pend', q = '';
    const draw = () => {
      const list = (tab === 'pend' ? pend : tab === 'done' ? done : rows).filter((x) => !q || `${x.r.unit_no} ${x.r.client} ${x.r.cp || ''}`.toLowerCase().includes(q))
        .sort((a, b) => b.left - a.left || String(b.r.cancel_date || '').localeCompare(String(a.r.cancel_date || '')));
      const pill = (x) => x.st === 'Refunded' ? '<span class="pill good">Refunded</span>' : x.st === 'Cheque issued' ? '<span class="pill warn">Cheque issued</span>' : '<span class="pill bad">To refund</span>';
      $('#cvT').innerHTML = `<table><tr><th>Flat</th><th>Old buyer</th><th>Cancelled on</th><th class="num">Paid by buyer</th><th class="num">Refund due</th><th class="num">Refunded (books)</th><th class="num">Still to refund</th><th>Status</th><th>Flat now</th></tr>
        ${list.map((x) => `<tr class="clickable" data-u="${esc(x.r.unit_no)}"><td><b>${esc(x.r.unit_no)}</b></td><td>${esc(x.r.client || '')}</td><td class="small">${x.r.cancel_date ? fmtD(String(x.r.cancel_date).slice(0, 10)) : ''}</td>
          <td class="num">${x.paid ? inr(x.paid) : '—'}</td><td class="num">${inr(x.due)}</td><td class="num">${x.back ? inr(x.back) : '—'}</td><td class="num">${x.left ? `<b class="bad-t">${inr(x.left)}</b>` : '—'}</td><td>${pill(x)}</td><td class="small muted">${esc(String(x.r.crm_now || '').replace(/ — CRM not cancelled/, ' (CRM not cancelled!)'))}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">None.</td></tr>'}
        <tr class="total"><td colspan="3"><b>${list.length} flats</b></td><td class="num"><b>${inr(sum(list, 'paid'))}</b></td><td class="num"><b>${inr(sum(list, 'due'))}</b></td><td class="num"><b>${inr(sum(list, 'back'))}</b></td><td class="num"><b>${inr(sum(list, 'left'))}</b></td><td colspan="2"></td></tr></table>`;
      document.querySelectorAll('#cvT tr[data-u]').forEach((tr) => (tr.onclick = () => { store.set('erp_acc_cancellations', JSON.stringify({ q: tr.dataset.u, filter: '' })); go('#/reg-cancellations/full'); }));
      document.querySelectorAll('#cvTabs button').forEach((b) => b.classList.toggle('ghost', b.dataset.t !== tab));
    };
    $('#page').innerHTML = `<div class="page-head"><div><h1>Cancelled flats & refunds</h1><p class="muted">Every cancelled booking: what the old buyer paid, the refund due (RTGS + Bank as decided), what the books (Tally) show paid back to them, and what is still to refund. Tap a flat to see or edit all its details.</p></div>
        <div class="actions" style="margin:0"><a class="btn ghost" href="#/reg-cancellations/full">Full register (edit, Excel)</a></div></div>
      <div class="panel"><div class="kpis">
        <div class="kpi"><b>${rows.length}</b><span>cancelled flats</span></div>
        <div class="kpi"><b>${inr(sum(rows, 'paid'))}</b><span>paid by the old buyers</span></div>
        <div class="kpi"><b class="good-t">${done.length}</b><span>refunded</span></div>
        <div class="kpi bad"><b>${pend.length}</b><span>still to refund</span></div>
        <div class="kpi bad"><b>${inr(sum(rows, 'left'))}</b><span>still to refund (₹)</span></div></div></div>
      <div class="panel"><div class="row" style="grid-template-columns:auto 1fr;align-items:center;gap:12px">
        <div class="hubtabs" id="cvTabs"><button type="button" data-t="pend">Still to refund (${pend.length})</button><button type="button" data-t="done">Refunded (${done.length})</button><button type="button" data-t="all">All (${rows.length})</button></div>
        <input id="cvQ" placeholder="Search flat, buyer or partner"></div>
        <div class="table-wrap" id="cvT" style="margin-top:10px"></div></div>`;
    $('#cvTabs').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; tab = b.dataset.t; store.set('erp_cv_tab', tab); draw(); };
    $('#cvQ').oninput = (e) => { q = e.target.value.trim().toLowerCase(); draw(); };
    draw();
  }

  // Debit / credit notes against the vendor's bills (Mrunali, 14 Dec 2026): each note with its vendor, the bills it is
  // adjusted against, and the vendor's open bills to adjust it against
  async function notesBills() {
    const d = await api('/api/bills?notes=1'); if (!d.notes.length) return;
    const grid = $('.acc-grid'); if (!grid) return;
    grid.closest('.panel').insertAdjacentHTML('beforebegin', `<div class="panel" id="nbPanel"><h2>Notes against vendors and bills</h2>
      <p class="small muted">Each debit / credit note, the vendor it is for and the bill it is adjusted against. Choose the bill and press Adjust; the bill's outstanding goes down and it shows in that vendor's ledger (Bills &amp; vendor ledger).</p>
      <div class="table-wrap"><table><tr><th>Note</th><th>Date</th><th>Vendor</th><th class="num">Amount</th><th>Adjusted against</th><th class="num">Not yet adjusted</th><th></th></tr>
      ${d.notes.map((x) => `<tr><td>${esc(x.type)} ${esc(x.no || x.ref)}</td><td>${fmtD(x.date)}</td><td>${x.vendorBills ? `<a href="#/bills" data-nv="${esc(x.vendor)}">${esc(x.party)}</a>` : `${esc(x.party)} <span class="pill warn" title="No bill of this vendor in the ERP under this name">no bills</span>`}</td><td class="num">${inr(x.amount, 2)}</td>
        <td class="small">${x.links.map((l) => `bill ${esc(l.billNo)} · ${inr(l.amount, 2)}${d.can.edit ? ` <button class="link small" data-nbu="${l.id}" title="Take this adjustment off">✕</button>` : ''}`).join('<br>') || '<span class="muted">not adjusted</span>'}</td>
        <td class="num">${x.left > 1 ? inr(x.left, 2) : '–'}</td>
        <td>${d.can.edit && x.left > 1 && x.open.length ? `<select class="small" data-nbs="${esc(x.ref)}">${x.open.map((b) => `<option value="${b.id}">bill ${esc(b.billNo)} · ${fmtD(b.date)} · ${inr(b.outstanding)} due</option>`).join('')}</select> <button class="small" data-nba="${esc(x.ref)}">Adjust</button>` : ''}</td></tr>`).join('')}</table></div></div>`);
    const P = $('#nbPanel');
    P.querySelectorAll('[data-nba]').forEach((b) => (b.onclick = async () => {
      const ref = b.dataset.nba, sel = P.querySelector(`[data-nbs="${CSS.escape(ref)}"]`);
      try { await api('/api/bills', { action: 'link', billId: +sel.value, noteRef: ref }); toast('Adjusted against the bill.'); P.remove(); notesBills(); } catch (e) { alert(e.message); }
    }));
    P.querySelectorAll('[data-nbu]').forEach((b) => (b.onclick = async () => {
      if (!confirm('Take this note off the bill?')) return;
      try { await api('/api/bills', { action: 'unlink', linkId: +b.dataset.nbu }); toast('Taken off.'); P.remove(); notesBills(); } catch (e) { alert(e.message); }
    }));
  }

  async function accRegister(key, opts = {}) {
    const st = JSON.parse(store.get(accKey(key)) || '{}');
    const f0 = ACC_FILTERS[key] ? ACC_FILTERS[key][0][0] : '';
    const state = { q: st.q || '', from: st.from || '', to: st.to || '', filter: st.filter ?? f0, m: st.m || {}, by: st.by || '', limit: 200, ...opts };
    // column filters (m_head=Salary|Rent) and "totals by" (by=head | month): the same on screen, in print and in Excel
    const mqs = () => Object.fromEntries([...Object.entries(state.m).filter(([, v]) => v).map(([k, v]) => ['m_' + k, v]), ...(state.by ? [['by', state.by]] : [])]);
    const qs = new URLSearchParams({ reg: key, q: state.q, from: state.from, to: state.to, filter: state.filter, limit: state.limit, ...mqs() });
    let d = await api('/api/accounts?' + qs);
    // the first tab (e.g. "Not refunded yet") is empty and nobody chose it: show All instead of an empty list
    if (!d.rows.length && st.filter === undefined && opts.filter === undefined && f0 && state.filter === f0 && !state.q && !state.from && !state.to) {
      state.filter = ''; qs.set('filter', ''); d = await api('/api/accounts?' + qs);
    }
    const R = d.reg, cols = R.cols, show = ACC_SHOW[key] ? ACC_SHOW[key].map((k) => (k === 'ref_id' ? { key: 'ref_id', label: R.idLabel, type: 'text' } : cols.find((c) => c.key === k))) : [...(R.prefix ? [{ key: 'ref_id', label: R.idLabel, type: 'text' }] : []), ...cols];
    $('#page').innerHTML = `<div class="page-head"><div><h1>${esc(R.title)}</h1><p class="muted">${esc(R.help)}</p></div>
        ${d.can.enter ? `<div class="actions" style="margin:0">${key === 'compliance' ? '<button class="ghost" id="accYear">Add this year\'s due dates</button>' : ''}${['receipts', 'payments'].includes(key) ? '<button class="ghost" id="fixDl">Download corrections sheet</button><button class="ghost" id="fixUp">Upload corrections</button><input type="file" id="fixUpI" accept=".xlsx" hidden>' : ''}${key === 'pdc' ? '<button class="ghost" id="pdcTpl">PDC Excel format</button><button class="ghost" id="pdcUp">Upload PDC Excel</button><input type="file" id="pdcUpI" accept=".xlsx" hidden>' : ''}${key === 'tds' ? '<button class="ghost" id="tdsUp">Import Excel or Form 26AS PDF</button><input type="file" id="tdsUpI" accept=".xlsx,.pdf" hidden>' : ''}<button id="accNew">${['receipts', 'payments'].includes(key) && me.role !== 'admin' ? 'Add a cash entry' : 'Add a row'}</button></div>` : ''}</div>
      <div class="panel"><div class="row" style="align-items:end;gap:10px;grid-template-columns:2fr 1fr 1fr auto">
        <div><label>Search</label><input id="aq" value="${esc(state.q)}" placeholder="Any word, name, unit or reference"></div>
        ${R.cols.some((c) => c.type === 'date') ? `<div><label>From</label><input type="date" id="af" value="${esc(state.from)}"></div><div><label>To</label><input type="date" id="at" value="${esc(state.to)}"></div>` : '<div></div><div></div>'}
        <div><button class="ghost" id="ago">Show</button></div></div>
        ${accFilterBox(d, state)}
        ${ACC_FILTERS[key] ? `<div class="tabs" style="margin:12px 0 0">${ACC_FILTERS[key].map(([k, l]) => `<button class="tab ${k === state.filter ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>` : ''}
        ${d.amount != null ? `<div class="acc-total"><span>Total${state.q ? ` for “${esc(state.q)}”` : ''}${state.from || state.to ? ` · ${state.from ? fmtD(state.from) : 'start'} to ${state.to ? fmtD(state.to) : 'today'}` : ''}</span><b>${inr(d.amount)}</b><span class="small muted">${d.total.toLocaleString('en-IN')} rows${d.notReceived ? (key === 'payments' ? ` · ${d.notReceived.n} returned cheque${d.notReceived.n === 1 ? '' : 's'} we issued (${inr(d.notReceived.amount)}) left out` : ` · cleared only: ${d.notReceived.n} bounced / returned / not in bank (${inr(d.notReceived.amount)}) left out`) : ''}</span></div>` : ''}
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:10px 0 0"><p class="small muted" style="margin:0;flex:1">${d.rows.length < d.total ? `Showing ${d.rows.length} of ` : ''}${d.total.toLocaleString('en-IN')} rows${d.amount != null ? ` · total ${inr(d.amount)}` : ''}. Tap a row to ${d.can.enter ? 'edit' : 'see'} it.</p>
          ${(key === 'receipts' || key === 'payments') && can('reports.view') ? '<a class="btn small" href="#/report/cfheads">Cash flow by head</a>' : ''}${d.total ? '<button class="ghost small" id="aprint">Print</button><button class="ghost small" id="axls">Export to Excel</button>' : ''}</div></div>
      ${d.groups ? accGroupsPanel(d.groups, d.amount, d.total, state.from || state.to ? `${state.from ? fmtD(state.from) : 'start'} to ${state.to ? fmtD(state.to) : 'today'}` : 'all dates') : ''}
      <div class="panel"><div class="table-wrap acc-grid"><table><tr>${show.map((c) => `<th class="${['money', 'num', 'pct'].includes(c.type) ? 'num' : ''}">${esc(c.label)}</th>`).join('')}</tr>
        ${accSplitRows(d.rows, show).map(({ r, head, part }) => head ? `<tr class="split-h">${show.map((c) => `<td class="${['money', 'num', 'pct'].includes(c.type) ? 'num' : c.type === 'long' ? 'small wrap' : ''}">${c.key in head && head[c.key] ? accFmt(c, head[c.key]) : ''}</td>`).join('')}</tr>`
          : `<tr data-id="${r.id}" class="${r.cheque_status === 'Bounced' || r.reverses || r.returned_by ? 'dim' : ''}${part ? ' split-p' : ''}">${show.map((c) => `<td class="${['money', 'num', 'pct'].includes(c.type) ? 'num' : c.type === 'long' || c.key === 'needs' ? 'small wrap' : ''}">${c.key === 'needs' && r.needs ? `<span class="bad-t">${esc(r.needs)}</span>` : part && c.key === 'ref_id' ? '↳ ' + accFmt(c, r[c.key]) : accFmt(c, r[c.key])}${key === 'journals' && c.key === 'narration' && r._paidBy ? ` <span class="ok small">· paid by ${esc(r._paidBy.join(', '))}</span>` : ''}</td>`).join('')}</tr>${accJvRows(r, show)}`).join('') || `<tr><td colspan="${show.length}" class="muted">${Object.values(state.m).some(Boolean) ? 'No rows match the filters above. <button class="ghost small" id="aclear2">Clear filters</button>' : 'Nothing here.'}</td></tr>`}</table></div>
        ${d.rows.length < d.total ? '<div class="actions"><button class="ghost" id="amore">Show more</button></div>' : ''}</div>`;
    if (['tenants', 'rentLinks', 'cancellations'].includes(key) && d.rows.length) $('.acc-grid table tr').insertAdjacentHTML('afterend', `<tr class="tot">${show.map((c, i) => `<td class="num"><b>${c.type === 'money' && !['monthly_rent', 'split_amount'].includes(c.key) ? inr(d.rows.reduce((a, r) => a + toNum(r[c.key]), 0)) : i === 0 ? 'Totals' : ''}</b></td>`).join('')}</tr>`);
    if (key === 'notes') notesBills().catch((e) => console.warn(e));
    const save = () => store.set(accKey(key), JSON.stringify({ q: state.q, from: state.from, to: state.to, filter: state.filter, m: state.m, by: state.by }));
    const reload = (o = {}) => { Object.assign(state, o); save(); accRegister(key, { limit: state.limit }); };
    const readM = () => { const m = {}; document.querySelectorAll('.amf').forEach((el) => { if (el.value.trim()) m[el.dataset.k] = el.value.trim(); }); return m; };
    $('#ago').onclick = () => reload({ q: $('#aq').value.trim(), from: $('#af') ? $('#af').value : '', to: $('#at') ? $('#at').value : '', m: readM(), by: $('#aby') ? $('#aby').value : state.by });
    document.querySelectorAll('select.amf, #aby').forEach((el) => (el.onchange = () => $('#ago').click()));
    document.querySelectorAll('input.amf').forEach((el) => (el.onkeydown = (e) => { if (e.key === 'Enter') $('#ago').click(); }));
    if ($('#aclear')) $('#aclear').onclick = () => reload({ m: {}, by: '' });
    if ($('#aclear2')) $('#aclear2').onclick = () => reload({ m: {}, by: '' });
    // a row of the totals: show just those rows
    document.querySelectorAll('tr[data-g]').forEach((tr) => (tr.onclick = () => { if (d.groups.by === 'month') { const [y, mo] = tr.dataset.g.split('-').map(Number); const last = new Date(Date.UTC(y, mo, 0)).getUTCDate(); reload({ from: `${tr.dataset.g}-01`, to: `${tr.dataset.g}-${String(last).padStart(2, '0')}` }); } else reload({ m: { ...state.m, [d.groups.by]: tr.dataset.g } }); }));
    $('#aq').onkeydown = (e) => { if (e.key === 'Enter') $('#ago').click(); };
    document.querySelectorAll('.tab[data-f]').forEach((b) => (b.onclick = () => reload({ filter: b.dataset.f })));
    if ($('#amore')) $('#amore').onclick = () => accRegister(key, { limit: state.limit + 400 });
    // Print / Excel: every row the search and dates find (not only this page), with the total and a total per payee
    const expQs = (kind) => new URLSearchParams({ reg: key, q: state.q, from: state.from, to: state.to, filter: state.filter, export: kind, cols: show.map((c) => c.key).join(','), ...mqs() });
    if ($('#axls')) $('#axls').onclick = () => { location.href = '/api/accounts?' + expQs('xlsx'); };
    if ($('#aprint')) $('#aprint').onclick = async () => {
      const w = window.open('', '_blank'); if (!w) return alert('Allow pop-ups for the ERP to print.');
      w.document.write('<p style="font:14px Arial;padding:20px">Preparing…</p>');
      try {
        const x = await api('/api/accounts?' + expQs('rows'));
        const cs = x.cols, num = (c) => ['money', 'num', 'pct'].includes(c.type);
        const ai = cs.findIndex((c) => c.key === 'amount');
        const st = 'body{font:12px Arial,sans-serif;margin:24px;color:#111}h1{font-size:18px;margin:0 0 2px}p{margin:2px 0 12px;color:#444}table{border-collapse:collapse;width:100%;margin:0 0 18px}th,td{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f2f4f7}td.n,th.n{text-align:right;white-space:nowrap}tr.t td{font-weight:700;background:#f7f7f7}tr.sh td{font-weight:700;background:#eef3fb}@media print{body{margin:10mm}}';
        const G = x.groups;
        const body = `<h1>${esc(x.head.title)}${x.head.search ? ' · ' + esc(x.head.search) : ''}</h1><p>${x.head.filters ? esc(x.head.filters) + ' · ' : ''}${esc(x.head.when)} · ${x.head.rows} rows${x.head.amount != null ? ' · total' + (x.head.notReceived ? ' cleared' : '') + ' <b>' + inr(x.head.amount) + '</b>' + (x.head.notReceived ? ` (${x.head.notReceived.n} bounced / not in bank, ${inr(x.head.notReceived.amount)}, left out)` : '') : ''} · printed ${fmtD(todayIso())}</p>
          ${G && G.rows.length ? accGroupsTable(G, x.head.amount, x.head.rows, x.head.when, true) : ''}
          ${x.byWho.length > 1 && !(G && G.by === (x.whoLabel === 'Payee' ? 'payee' : 'payer_name')) ? `<table><tr><th>${esc(x.whoLabel)}</th><th class="n">Rows</th><th class="n">Total</th></tr>${x.byWho.map((b) => `<tr><td>${esc(b.name)}</td><td class="n">${b.n}</td><td class="n">${inr(b.amount)}</td></tr>`).join('')}</table>` : ''}
          <table><tr>${cs.map((c) => `<th class="${num(c) ? 'n' : ''}">${esc(c.label)}</th>`).join('')}</tr>${x.rows.map((r) => `<tr class="${r._head ? 'sh' : ''}">${cs.map((c, i) => `<td class="${num(c) ? 'n' : ''}">${r._split && i === 0 ? '&nbsp;&nbsp;↳ ' : ''}${accFmt(c, r[c.key])}</td>`).join('')}</tr>`).join('')}
          ${ai >= 0 ? `<tr class="t">${cs.map((c, i) => `<td class="${num(c) ? 'n' : ''}">${i === 0 ? 'Total' : i === ai ? inr(x.head.amount) : ''}</td>`).join('')}</tr>` : ''}</table>`;
        w.document.open(); w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(x.head.title)}${x.head.search ? ' - ' + esc(x.head.search) : ''}</title><style>${st}</style></head><body>${body}</body></html>`); w.document.close();
        setTimeout(() => w.print(), 300);
      } catch (e) { w.close(); alert(e.message); }
    };
    // Split one row over several heads. For a Tally voucher with several ledgers the parts are filled in from it.
    const splitRow = (row) => {
      const total = Number(row.amount), headCol = cols.find((c) => c.key === 'head'), L = (headCol && d.lists[headCol.list]) || [];
      const pre = String(row.description || '').split(' · ')[0].split('; ').map((p) => p.match(/^(.*\S) ₹([\d,]+(?:\.\d+)?)$/)).filter(Boolean).map((m) => ({ head: m[1], amount: Number(m[2].replace(/,/g, '')) }));
      const fit = pre.length > 1 && Math.abs(pre.reduce((a, x) => a + x.amount, 0) - total) < 0.01;
      const start = fit ? pre : [{ head: row.head || '', amount: total, bill: row.bill_no || '' }, { head: '', amount: '' }];
      const inv = key === 'payments';
      const line = (x = {}) => `<tr><td><input name="h" list="dl_sph" value="${esc(x.head || '')}" style="min-width:260px"></td><td><input name="a" inputmode="decimal" value="${x.amount === '' || x.amount == null ? '' : esc(String(x.amount))}" style="width:140px"></td>${inv ? `<td><input name="b" value="${esc(x.bill || '')}" placeholder="Invoice no." style="width:150px"></td>` : ''}<td><button type="button" class="ghost sm" data-rm>✕</button></td></tr>`;
      const dl = dialog(`<h2>Split ${esc(row.ref_id || '')} · ${inr(total)}</h2>
        <p class="small muted">Each part becomes its own row (${esc(row.ref_id || '')}/1, /2 …) with the same date, bank and reference, so the bank statement still matches them as one line. The parts must add up to ${inr(total)}.${fit ? ' <b>Filled in from the Tally voucher.</b>' : ''}</p>
        <datalist id="dl_sph">${L.slice(0, 3000).map((o) => `<option value="${esc(o)}">`).join('')}</datalist>
        <div class="table-wrap"><table id="spT"><tr><th>Head</th><th>Amount</th>${inv ? '<th>Invoice no.</th>' : ''}<th></th></tr>${start.map(line).join('')}</table></div>
        <p><button type="button" class="ghost sm" id="spAdd">+ Add a part</button> <span id="spSum" class="small"></span></p>
        <label>Reason (needed if the month is closed)</label><input name="reason">`,
        async (x, f) => {
          const parts = [...f.querySelectorAll('#spT tr')].slice(1).map((tr) => ({ head: tr.querySelector('[name=h]').value.trim(), amount: tr.querySelector('[name=a]').value.trim(), bill_no: tr.querySelector('[name=b]') ? tr.querySelector('[name=b]').value.trim() : '' })).filter((p) => p.head || p.amount);
          const r = await api('/api/accounts', { action: 'split-row', reg: key, id: row.id, parts, reason: x.reason || '' });
          toast(r.single ? `Saved on ${r.ids[0]} (not split).` : `Split into ${r.ids.length} rows: ${r.ids.join(', ')}`, 6000); accRegister(key, { limit: state.limit });
        });
      dl.classList.add('wide');
      const sum = () => { const s = [...dl.querySelectorAll('[name=a]')].reduce((a, i) => a + (Number(String(i.value).replace(/[,₹\s]/g, "")) || 0), 0), left = Math.round((total - s) * 100) / 100; $('#spSum', dl).innerHTML = Math.abs(left) < 0.01 ? '<span class="good-t">Adds up to ' + inr(total) + '</span>' : `<span class="bad-t">${left > 0 ? inr(left) + ' still to give' : inr(-left) + ' too much'}</span>`; };
      dl.addEventListener('input', sum);
      dl.addEventListener('click', (e) => { if (e.target.closest('[data-rm]')) { e.target.closest('tr').remove(); sum(); } });
      $('#spAdd', dl).onclick = () => { $('#spT', dl).insertAdjacentHTML('beforeend', line()); sum(); };
      sum();
    };
    const form = (row) => {
      const cashOnly = !row && ['receipts', 'payments'].includes(key) && me.role !== 'admin'; // the statements bring in every bank row
      const v = (c) => (row ? row[c.key] : c.key === R.cols.find((x) => x.type === 'date')?.key ? todayIso() : cashOnly && c.key === 'bank' ? 'Cash' : '');
      const field = (c) => {
        if (c.calc) return row && row[c.key] != null && row[c.key] !== '' ? `<div><label>${esc(c.label)}</label><input value="${esc(c.type === 'money' ? inr(row[c.key]) : c.type === 'date' ? fmtD(String(row[c.key]).slice(0, 10)) : row[c.key])}" disabled></div>` : '';
        const val = v(c) == null ? '' : v(c), req = c.required ? 'required' : '', dis = d.can.enter ? '' : 'disabled';
        if (c.type === 'list') {
          const L = d.lists[c.list] || [];
          if (c.free || L.length > 40) return `<div><label>${esc(c.label)}</label><input name="${c.key}" list="dl_${c.key}" value="${esc(val)}" ${req} ${dis}><datalist id="dl_${c.key}">${L.slice(0, 3000).map((o) => `<option value="${esc(o)}">`).join('')}</datalist></div>`;
          return `<div><label>${esc(c.label)}</label><select name="${c.key}" ${req} ${dis}><option value=""></option>${L.map((o) => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}${val && !L.includes(val) ? `<option selected>${esc(val)}</option>` : ''}</select></div>`;
        }
        if (c.type === 'long') return `<div class="wide"><label>${esc(c.label)}</label><textarea name="${c.key}" rows="2" ${req} ${dis}>${esc(val)}</textarea></div>`;
        const t = c.type === 'date' ? 'date' : 'text', shown = c.type === 'pct' && val !== '' ? (toNum(val) * 100).toString() + '%' : c.type === 'date' ? String(val).slice(0, 10) : val;
        return `<div><label>${esc(c.label)}${c.hint ? ` <span class="small muted">(${esc(c.hint)})</span>` : ''}</label><input type="${t}" name="${c.key}" value="${esc(shown)}" ${c.type === 'money' || c.type === 'num' ? 'inputmode="decimal"' : ''} ${c.unit ? 'placeholder="A-1001"' : ''} ${req} ${dis}></div>`;
      };
      const main = cols.filter((c) => !c.bill), bill = cols.filter((c) => c.bill);
      const dl = dialog(`<h2>${row ? esc(R.title) + (row.ref_id ? ' · ' + esc(row.ref_id) : '') : (cashOnly ? 'New cash entry · ' : 'New row · ') + esc(R.title)}</h2>
        ${cashOnly ? '<p class="small muted">Bank rows come in from the statements: open the statement\'s row and fill its head and unit. Add here only money paid or received in cash.</p>' : ''}
        ${row && row.imported ? '<p class="small muted">Came in from the accounts sheet.</p>' : ''}
        <div class="acc-form">${main.map(field).join('')}</div>
        ${key === 'payments' && row && row.id ? '<div id="jvBox" class="panel" style="margin:12px 0;padding:10px 12px"><b>Journal entries this payment settles</b> <span class="small muted">Loading…</span></div>' : ''}
        ${bill.length ? `<details ${row && row.needs ? 'open' : ''}><summary><b>Bill details</b>${row && row.needs ? ` <span class="bad-t small">${esc(row.needs)}</span>` : ''}</summary><div class="acc-form">${bill.map(field).join('')}</div></details>` : ''}
        ${d.can.enter && (row ? ['receipts', 'payments'].includes(key) : key === 'payments') ? `<p><button type="button" class="ghost" id="splitRow">${row ? 'Split into several heads…' : 'Save and split into several heads…'}</button> <span class="small muted">only when one amount goes to two or more heads, e.g. one TDS payment for 194J, 194I, 194C and 194H${row ? '' : '. Otherwise just press Save.'}</span></p>` : ''}`,
      async (x) => { if (!d.can.enter) return; const data = {}; for (const c of cols) if (!c.calc && c.key in x) data[c.key] = x[c.key]; const r = await api('/api/accounts', { action: 'save', reg: key, id: row ? row.id : undefined, data, poId: form.poId || undefined }); if (form.poId) toast(r.billPaid ? 'Purchase bill marked Paid.' : 'Saved, but the purchase bill could not be marked Paid: ' + (r.billError || ''), 6000); toast(row ? 'Saved.' : `Added${r.ref_id ? ' as ' + r.ref_id : ''}.`); accRegister(key, { limit: state.limit }); });
      dl.classList.add('wide');
      if (!d.can.enter) $('[value=save]', dl).remove();
      if ($('#jvBox', dl)) {
        // the Tally journals behind a reimbursement: link the ones this payment pays back
        const jvLine = (j) => `<div style="border-top:1px solid #e2e8f0;padding:6px 0"><b>${esc(j.ref)}</b> · ${j.date ? fmtD(String(j.date).slice(0, 10)) : ''}${j.narration ? ' · ' + esc(j.narration) : ''}<div class="small">${j.lines.map((l) => `${esc(l.ledger)} ${l.debit ? 'Dr ' + inr(l.debit) : 'Cr ' + inr(l.credit)}`).join(' · ')}</div>`;
        const draw = (r) => {
          if (!r.linked.length && !(d.can.enter && r.suggest.length)) { $('#jvBox', dl).remove(); return; }
          const left = Math.round((r.payment.amount - r.linkedTotal) * 100) / 100;
          $('#jvBox', dl).innerHTML = `<b>Journal entries this payment settles</b> <span class="small muted">e.g. expenses booked to ${esc(r.payment.payee || 'the payee')} in Tally, paid back by this payment</span>
            ${r.linked.map((j) => jvLine(j) + (d.can.enter ? ` <button type="button" class="ghost sm" data-unjv="${esc(j.ref)}">Unlink</button>` : '') + '</div>').join('') || '<p class="small muted" style="margin:6px 0">None linked yet.</p>'}
            ${r.linked.length ? `<p class="small ${Math.abs(left) < 0.01 ? 'ok' : 'bad-t'}" style="margin:4px 0">Linked expenses ${inr(r.linkedTotal)} of the payment's ${inr(r.payment.amount)}${Math.abs(left) < 0.01 ? ': fully accounted for.' : ` · ${inr(Math.abs(left))} ${left > 0 ? 'not explained yet' : 'more than the payment'}`}</p>` : ''}
            ${d.can.enter && r.suggest.length ? `<p class="small" style="margin:8px 0 2px"><b>Journals to link</b> (crediting ${esc(r.payment.payee || '')}, not linked to any payment):</p>${r.suggest.map((j) => jvLine(j) + ` <button type="button" class="ghost sm" data-jv="${esc(j.ref)}">Link</button>${j.exact ? ' <span class="ok small">same amount</span>' : ''}</div>`).join('')}` : ''}`;
          $('#jvBox', dl).querySelectorAll('[data-jv],[data-unjv]').forEach((bt) => (bt.onclick = async () => {
            try { draw(await api('/api/accounts', { action: bt.dataset.jv ? 'jv-link' : 'jv-unlink', id: row.id, journal: bt.dataset.jv || bt.dataset.unjv })); } catch (e) { alert(e.message); }
          }));
        };
        api(`/api/accounts?view=jv&id=${row.id}`).then(draw).catch((e) => { $('#jvBox', dl).innerHTML = `<b>Journal entries this payment settles</b> <span class="small bad-t">${esc(e.message)}</span>`; });
      }
      if ($('#splitRow', dl)) $('#splitRow', dl).onclick = async () => {
        if (row) { dl.close(); dl.remove(); return splitRow(row); }
        // a new payment: save it as one row first (the full amount), then split it
        const f = $('form', dl); if (!f.reportValidity()) return;
        const x = Object.fromEntries(new FormData(f)), data = {}; for (const c of cols) if (!c.calc && c.key in x) data[c.key] = x[c.key];
        try {
          const r = await api('/api/accounts', { action: 'save', reg: key, data });
          dl.close(); dl.remove();
          splitRow({ id: r.id, ref_id: r.ref_id, amount: Number(String(data.amount || '').replace(/[,₹\s]/g, '')), head: data.head || '', description: data.description || '' });
        } catch (e) { showErr(f, e); }
      };
      form.poId = null;
      if (key === 'payments' && d.can.enter) payHelp(dl, row);
      if (key === 'receipts' && d.can.enter) recHelp(dl, row);
      if (key === 'pdc' && d.can.enter) pdcHelp(dl);
    };
    // PDC: type the bill amount, GST rate and TDS section; the GST, TDS and cheque amount fill themselves (public/pdc-math.js).
    // A figure typed by hand is kept; the line under the form says whether it all adds up.
    const pdcHelp = (dl) => {
      const f = $('form', dl), I = (k) => f.elements[k], M = window.PdcMath;
      if (!M || !I('invoice_amount')) return;
      const box = document.createElement('div'); box.className = 'wide small'; box.style.margin = '4px 0';
      I('amount').closest('div').after(box);
      const hand = new Set(['cgst', 'sgst', 'igst', 'tds_amount', 'amount'].filter((k) => I(k) && I(k).value !== ''));
      ['cgst', 'sgst', 'igst', 'tds_amount', 'amount'].forEach((k) => I(k) && I(k).addEventListener('input', () => hand.add(k)));
      const val = (k) => (I(k) ? I(k).value : '');
      const run = (e) => {
        if (e && ['invoice_amount', 'gst_rate', 'gst_type', 'tds_section'].includes(e.target.name)) ['cgst', 'sgst', 'igst', 'tds_amount', 'amount'].forEach((k) => hand.delete(k));
        const r = Object.fromEntries(['invoice_amount', 'gst_rate', 'gst_type', 'tds_section', 'cgst', 'sgst', 'igst', 'tds_amount', 'amount'].map((k) => [k, val(k)]));
        const c = M.calc({ ...r, cgst: hand.has('cgst') ? r.cgst : '', sgst: hand.has('sgst') ? r.sgst : '', igst: hand.has('igst') ? r.igst : '', tds_amount: hand.has('tds_amount') ? r.tds_amount : '' });
        if (!c) { box.textContent = 'Type the bill amount (before GST), the GST rate and the TDS section: the GST, TDS and cheque amount fill themselves.'; return; }
        const put = (k, v) => { if (I(k) && !hand.has(k) && v != null) I(k).value = v ? String(v) : ''; };
        if (c.cgst != null) { put('cgst', c.cgst); put('sgst', c.sgst); put('igst', c.igst); }
        put('tds_amount', c.tds);
        const now = Object.fromEntries(['invoice_amount', 'gst_rate', 'gst_type', 'tds_section', 'cgst', 'sgst', 'igst', 'tds_amount', 'amount'].map((k) => [k, val(k)]));
        put('amount', M.calc(now).cheque);
        const fin = Object.fromEntries(Object.keys(now).map((k) => [k, val(k)])), cc = M.calc(fin), ok = M.check(fin);
        box.innerHTML = `Bill ${inr(cc.base, 2)} + GST ${inr(cc.total - cc.base, 2)} = invoice ${inr(cc.total, 2)} − TDS ${inr(+String(fin.tds_amount).replace(/[,₹\s]/g, '') || 0, 2)} = <b>cheque ${inr(cc.cheque, 2)}</b> ${ok === 'OK' ? '<span class="ok">✓ adds up</span>' : `<span class="bad-t">${esc(ok)}</span>`}`;
      };
      f.addEventListener('input', run); f.addEventListener('change', run); run();
    };
    // Receipts (bank): type the flat and the rest fills itself (24 Nov 2026, accounts: "map the unit and customer
    // directly in the ERP"): the buyer's name, Current buyer / earlier buyer, the head, and AV or GST by the bank.
    // Flats are also suggested from the bank narration when a buyer's name is in it.
    let recBooks = null;
    const recHelp = async (dl, row) => {
      const f = $('form', dl), I = (k) => f.elements[k];
      if (!I('unit_no')) return;
      const box = document.createElement('div'); box.className = 'wide small'; box.style.margin = '-4px 0 6px';
      I('unit_no').closest('div').after(box);
      // the project on the page (the picker may be absent: the login opened the project from Home), kept per project
      const pj = $('#proj')?.value || proj || '';
      try { if (!recBooks || recBooks.pj !== pj) { recBooks = (await api('/api/bookings?project=' + encodeURIComponent(pj))).rows || []; recBooks.pj = pj; } } catch { recBooks = []; recBooks.pj = null; }
      const norm = (u) => { const m = String(u || '').toUpperCase().replace(/\s+/g, '').match(/^([A-Z]+)-?(\d{2,4})$/); return m ? `${m[1]}-${m[2]}` : String(u || '').trim().toUpperCase(); };
      const of = (u) => { const L = recBooks.filter((b) => b.unit_no === u); return { cur: L.find((b) => ['active', 'pending'].includes(b.status)), old: L.filter((b) => !['active', 'pending'].includes(b.status)) }; };
      const set = (k, v, force) => { const e = I(k); if (!e || v == null) return; if (force || !e.value) { if (e.tagName === 'SELECT' && ![...e.options].some((o) => o.value === v)) e.add(new Option(v, v)); e.value = v; } };
      const fill = (force) => {
        const u = norm(I('unit_no').value); if (!u) { box.innerHTML = ''; return; }
        I('unit_no').value = u;
        const { cur, old } = of(u);
        if (!cur && !old.length) { box.innerHTML = `<span class="bad-t">${esc(u)} has no booking in this project. Check the flat number.</span>`; return; }
        const who = cur ? cur.buyers : old[0].buyers;
        set('payer_name', `${u} ${who || ''}`.trim(), force);
        set('payer_type', cur ? 'Current buyer' : 'Other / earlier buyer', true);
        set('head', 'Receipts From Customers');
        set('payment_head', /gst/i.test(I('bank')?.value || '') ? 'GST' : 'AV');
        box.innerHTML = `${esc(u)}: <b>${esc(who || '')}</b> · ${cur ? 'current buyer' : 'earlier buyer (cancelled booking)'}${cur && old.length ? ` · earlier: ${esc(old.map((b) => b.buyers).join(', '))}` : ''}`;
      };
      I('unit_no').addEventListener('change', () => fill(true));
      // flats whose buyer's name is in the narration
      if (!I('unit_no').value) {
        const text = ` ${String(I('description')?.value || row?.description || '').toUpperCase().replace(/[^A-Z]/g, ' ')} `;
        const score = (b) => String(b.buyers || '').toUpperCase().split(/[^A-Z]+/).filter((w) => w.length >= 4 && text.includes(` ${w} `)).length;
        const sug = recBooks.filter((b) => ['active', 'pending'].includes(b.status)).map((b) => [b, score(b)]).filter(([, n]) => n >= 1).sort((a, b) => b[1] - a[1]).slice(0, 4);
        if (sug.length) {
          box.innerHTML = `From the narration: ${sug.map(([b]) => `<button type="button" class="ghost sm" data-u="${esc(b.unit_no)}">${esc(b.unit_no)} ${esc(b.buyers || '')}</button>`).join(' ')}`;
          box.querySelectorAll('[data-u]').forEach((bt) => (bt.onclick = () => { I('unit_no').value = bt.dataset.u; fill(true); }));
        }
      } else if (row) fill(false);
    };
    // Payments Out: pay an approved purchase bill (fills the row), and TDS from the head's section and rate
    const payHelp = async (dl, row) => {
      const P = await api('/api/accounts?view=bills').catch(() => ({ bills: [], tds: {} }));
      const F = (k) => dl.querySelector(`[name="${k}"]`);
      const setV = (k, v) => { const el = F(k); if (!el || v == null || v === '') return; if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === String(v))) el.add(new Option(v, v)); el.value = v; };
      const pctIn = (el) => toNum(String(el.value).replace('%', '')) / 100;
      const work = () => {
        const T = P.tds[F('head') && F('head').value];
        if (T) { if (F('tds_section') && !F('tds_section').value) F('tds_section').value = T.sec; if (F('tds_rate') && !F('tds_rate').value && T.rate != null) F('tds_rate').value = (T.rate * 100) + '%'; }
        // 194C: 1% for an individual or HUF (PAN's 4th letter P or H), 2% for a firm or company, unless the rate was typed
        const pan = String(F('vendor_pan') && F('vendor_pan').value || '').toUpperCase().trim();
        if (F('tds_rate') && !F('tds_rate').dataset.typed && /^194C$/i.test(F('tds_section') && F('tds_section').value || '') && /^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) F('tds_rate').value = /^[A-Z]{3}[PH]/.test(pan) ? '1%' : '2%';
        const base = toNum(F('taxable_value') && F('taxable_value').value), rate = F('tds_rate') && F('tds_rate').value ? pctIn(F('tds_rate')) : 0;
        if (base && rate && F('tds_deducted') && !F('tds_deducted').dataset.typed) F('tds_deducted').value = Math.round(base * rate);
        // the invoice: total bill = taxable value + GST; the bank paid total bill − TDS
        const gstV = F('gst_on_bill') && F('gst_on_bill').value !== '' ? toNum(F('gst_on_bill').value) : null;
        if (base && gstV != null && F('total_bill') && !F('total_bill').dataset.typed) F('total_bill').value = Math.round((base + gstV) * 100) / 100;
        const tot = toNum(F('total_bill') && F('total_bill').value), ded = toNum(F('tds_deducted') && F('tds_deducted').value);
        if (tot && F('net_payable') && !F('net_payable').dataset.typed) F('net_payable').value = Math.round((tot - ded) * 100) / 100;
        if (form.poId && !row && F('net_payable') && toNum(F('net_payable').value) && F('amount')) F('amount').value = toNum(F('net_payable').value); // pay the bill less TDS (a statement row keeps its own amount)
      };
      ['head', 'taxable_value', 'gst_on_bill', 'tds_rate', 'total_bill', 'tds_deducted', 'vendor_pan', 'tds_section'].forEach((k) => F(k) && F(k).addEventListener('change', work));
      ['tds_deducted', 'net_payable', 'total_bill', 'tds_rate'].forEach((k) => F(k) && F(k).addEventListener('input', () => (F(k).dataset.typed = 1)));
      if ((row && row.bill_ids) || !P.bills.length) return; // a statement's payment row can be matched to the bill it pays
      const box = document.createElement('div'); box.className = 'note'; box.style.margin = '0 0 10px';
      box.innerHTML = `<label style="margin:0 0 4px"><b>Paying an approved purchase bill?</b> (${P.bills.length} approved by Management, waiting to be paid)</label><select id="poPick"><option value="">No, an ordinary payment</option>${P.bills.map((b) => `<option value="${esc(b.id)}">${esc(b.vendor || 'Vendor')} · ${esc(b.material || '')}${b.billNo ? ' · bill ' + esc(b.billNo) : ''} · ${inr(b.amount)}${b.payOn ? ' · pay on ' + fmtD(b.payOn) : ''}</option>`).join('')}</select>
        <p class="small muted" style="margin:4px 0 0">Choosing one fills the payee, head${row ? '' : ', amount'} and bill details. When you save, the order is marked Paid on the Purchase page.</p>`;
      const h2 = dl.querySelector('h2'); h2.after(box);
      $('#poPick', dl).onchange = (e) => {
        const b = P.bills.find((x) => x.id === e.target.value); form.poId = b ? b.id : null; if (!b) return;
        setV('payee', b.vendor); setV('head', b.head); if (!row) setV('amount', b.amount); setV('total_bill', b.amount); setV('bill_no', b.billNo); setV('bill_date', b.billDate); setV('bill_ids', b.poNo || b.id);
        setV('description', `${b.material || 'Purchase'} · ${b.line ? b.line.replace('|', ' ') : ''}`.trim()); setV('remark', 'Against approved purchase bill ' + (b.poNo || b.id));
        const det = dl.querySelector('details'); if (det) det.open = true; work();
      };
    };
    // GST, TDS, income tax and RERA due dates for the financial year, from today on (lib/compliance-dates.js)
    if ($('#pdcTpl')) $('#pdcTpl').onclick = async () => { try { const r = await api('/api/accounts', { action: 'pdc-template' }); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = r.name; document.body.appendChild(a); a.click(); a.remove(); } catch (e) { alert(e.message); } };
    // corrections in Excel: download the rows that still need a head, flat or payer; fill them in Excel; upload (shown first)
    if ($('#fixDl')) $('#fixDl').onclick = async (e) => {
      const bt = e.target; bt.disabled = true;
      try { const r = await api('/api/accounts', { action: 'fix-sheet' }); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = r.name; document.body.appendChild(a); a.click(); a.remove(); toast(`Sheet downloaded: ${r.counts.receipts} receipts and ${r.counts.payments} payments to complete, biggest first.`, 6000); }
      catch (err) { alert(err.message); } finally { bt.disabled = false; }
    };
    if ($('#fixUp')) { $('#fixUp').onclick = () => $('#fixUpI').click(); $('#fixUpI').onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      const file = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1] || ''); fr.onerror = () => no(new Error('Could not read the file')); fr.readAsDataURL(f); });
      try {
        const p = await api('/api/accounts', { action: 'fix-preview', file });
        const lab = { head: 'Head', payment_head: 'Payment head', unit_no: 'Flat', payer_name: 'Payer', payer_type: 'Payer type', cheque_status: 'Cheque status', remark: 'Remark', payee: 'Payee', total_bill: 'Total bill', tds_deducted: 'TDS' };
        const v = (x) => (x == null || x === '' ? '—' : esc(String(x)));
        const dl = document.createElement('dialog'); dl.className = 'wide';
        dl.innerHTML = `<form method="dialog"><h2>Corrections from the sheet</h2>
          <p>${p.changes.length ? `<b>${p.changes.length}</b> rows will change.` : 'Nothing to change: every row is as in the ERP.'}${p.inClosed ? ` ${p.inClosed} of them are in a closed month (up to ${fmtD(p.closed)}) and are left out: change those one by one with a reason.` : ''}</p>
          ${p.problemCount ? `<div class="panel" style="border-left:4px solid #c0392b"><b>${p.problemCount} rows could not be taken</b> (fix them in the sheet and upload again; the rest are saved):<ul class="small">${p.problems.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
          <div class="table-wrap acc-grid" style="max-height:50vh"><table><tr><th>ERP ID</th><th>Date</th><th class="num">Amount</th><th>Change</th></tr>
          ${p.changes.slice(0, 400).map((c) => `<tr><td>${esc(c.ref)}</td><td>${fmtD(c.date)}</td><td class="num">${inr(c.amount)}</td><td class="small">${Object.entries(c.changes).map(([k, [a, b]]) => `${lab[k] || k}: ${v(a)} → <b>${v(b)}</b>`).join('<br>')}</td></tr>`).join('')}</table></div>
          ${p.changes.length > 400 ? `<p class="small muted">Showing 400 of ${p.changes.length}.</p>` : ''}
          <div class="actions">${p.changes.length ? '<button type="button" id="fixGo">Save these changes</button>' : ''}<button value="cancel" class="ghost">Close</button></div></form>`;
        document.body.appendChild(dl); dl.addEventListener('close', () => dl.remove()); dl.showModal();
        if ($('#fixGo', dl)) $('#fixGo', dl).onclick = async (ev) => { ev.target.disabled = true; ev.target.textContent = 'Saving…';
          try { const r = await api('/api/accounts', { action: 'fix-apply', file }); dl.close(); toast(`${r.saved} rows corrected.${r.skippedClosed ? ` ${r.skippedClosed} in a closed month left out.` : ''}`, 6000); accRegister(key, { filter: '' }); }
          catch (err) { alert(err.message); ev.target.disabled = false; ev.target.textContent = 'Save these changes'; } };
      } catch (err) { alert(err.message); }
    }; }
    // TDS Tracker from Excel (25 Dec 2026): the headings are read by name (Unit / Flat, TDS Amount, Paid On, Challan…)
    if ($('#tdsUp')) { $('#tdsUp').onclick = () => $('#tdsUpI').click(); $('#tdsUpI').onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      const file = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1] || ''); fr.onerror = () => no(new Error('Could not read the file')); fr.readAsDataURL(f); });
      try {
        const p = await api('/api/accounts', { action: 'tds-import-preview', file }), s2 = p.summary;
        const extra = `${p.already ? `\n${p.already} rows are already in the tracker and are left out.` : ''}${p.problems.length ? `\n\nNot added (${p.problems.length}):\n` + p.problems.slice(0, 12).join('\n') : ''}`;
        if (!s2.rows) { alert('Nothing new to add.' + extra); return; }
        if (!confirm(`${s2.rows} TDS entries to add, ${inr(s2.amount)}, for ${s2.flats} flats.${extra}\n\nAdd them?`)) return;
        const r = await api('/api/accounts', { action: 'tds-import', file }); toast(`${r.added} TDS entries added.`, 6000); accRegister(key, { filter: '' });
      } catch (err) { alert(err.message); }
    }; }
    if ($('#pdcUp')) { $('#pdcUp').onclick = () => $('#pdcUpI').click(); $('#pdcUpI').onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      const file = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1] || ''); fr.onerror = () => no(new Error('Could not read the file')); fr.readAsDataURL(f); });
      try {
        const p = await api('/api/accounts', { action: 'pdc-import-preview', file }), s2 = p.summary;
        const msg = `${s2.rows} rows to add, ${inr(s2.amount)}:\n· Purchase cheques: ${s2.purchase} (${inr(s2.purchaseAmount)})\n· SRA cheques: ${s2.sra} (${inr(s2.sraAmount)})\n· Cheque not given yet: ${s2.notIssued} (${inr(s2.notIssuedAmount)})${p.already ? `\n${p.already} rows are already in the register and are left out.` : ''}${p.problems.length ? `\n\nNot read:\n${p.problems.join('\n')}` : ''}\n\nAdd them?`;
        if (!s2.rows) { alert(`Nothing new to add.${p.already ? ` ${p.already} rows are already in the register.` : ''}${p.problems.length ? '\n' + p.problems.join('\n') : ''}`); return; }
        if (!confirm(msg)) return;
        const r = await api('/api/accounts', { action: 'pdc-import', file }); toast(`${r.added} PDC rows added.`, 6000); accRegister(key, { filter: '' });
      } catch (err) { alert(err.message); }
    }; }
    if ($('#accYear')) $('#accYear').onclick = async (e) => {
      e.target.disabled = true;
      try {
        const r = await api('/api/accounts', { action: 'compliance-year' });
        toast(r.added ? `${r.added} due dates added for ${r.label}${r.there ? ` (${r.there} were already in the calendar)` : ''}. Check the RERA dates against MahaRERA's rules.` : `All the due dates for ${r.label} are already in the calendar.`, 7000);
        accRegister(key, { filter: '' });
      } catch (err) { alert(err.message); e.target.disabled = false; }
    };
    if ($('#accNew')) $('#accNew').onclick = () => form(null);
    document.querySelectorAll('tr[data-id]').forEach((tr) => (tr.onclick = () => form(d.rows.find((r) => r.id === +tr.dataset.id))));
  }

  // Training videos: one short screen recording per task; watched ones are ticked, and Admin sees who has watched what.
  async function training() {
    const d = await api('/api/training');
    const teams = [...new Set(d.modules.map((m) => m.team))];
    const done = d.modules.filter((m) => d.watched[m.id]).length;
    $('#page').innerHTML = `<div class="page-head"><div><h1>Training videos</h1><p class="muted">Short videos of the ERP, made on sample data. Watch the ones for your team; each is ticked when you reach the end. You have watched ${done} of ${d.modules.length}.</p></div></div>
      ${d.modules.length ? '' : '<div class="panel"><h2>New videos are being recorded</h2><p class="muted">The training videos are being made again for the final version of the ERP: one complete course for Sales and CRM and one for Accounts. They will appear here as soon as they are ready.</p></div>'}
      ${teams.map((t) => `<h2 class="sec">${esc(t)}</h2><div class="tr-grid">${d.modules.filter((m) => m.team === t).map((m) => `<div class="tr">
        <video controls preload="metadata" playsinline data-m="${m.id}" src="/training/${m.id}.mp4" poster="/training/${m.id}.jpg"></video>
        <div class="tr-body"><h3>${esc(m.title)}</h3><p class="small muted" style="margin:0">${esc(m.sub)}</p>
          <div class="tr-foot">${d.watched[m.id] ? `<span class="pill good">Watched ${fmtD(String(d.watched[m.id]).slice(0, 10))}</span>` : '<span class="pill grey">Not watched yet</span>'}
            ${d.watched[m.id] ? '' : `<button class="ghost small mk" data-m="${m.id}">Mark as watched</button>`}</div></div></div>`).join('')}</div>`).join('')}
      ${d.team ? `<div class="panel" style="margin-top:22px"><h2>Who has watched what</h2><div class="table-wrap"><table><tr><th>Name</th>${d.modules.map((m) => `<th title="${esc(m.title)}" class="small">${esc(m.title)}</th>`).join('')}<th class="num">Done</th></tr>
        ${d.team.map((x) => `<tr><td>${esc(x.name)}</td>${d.modules.map((m) => `<td>${x.watched[m.id] ? '<span class="good-t">✓</span>' : ''}</td>`).join('')}<td class="num">${Object.keys(x.watched).length} / ${d.modules.length}</td></tr>`).join('')}</table></div></div>` : ''}`;
    const mark = async (m) => { try { await api('/api/training', { action: 'watched', module: m }); training(); } catch (x) { alert(x.message); } };
    document.querySelectorAll('video[data-m]').forEach((v) => { if (!d.watched[v.dataset.m]) v.addEventListener('ended', () => mark(v.dataset.m)); });
    document.querySelectorAll('.mk').forEach((b) => (b.onclick = () => mark(b.dataset.m)));
  }

  // Daily To-Do (CRM or Accounts): the 9 am audit's findings and people's own tasks, ticked off through the day.
  // ---------- communication with buyers (email both ways, WhatsApp) ----------
  const chIcon = (c) => (c.channel === 'whatsapp' ? 'WhatsApp' : 'Email') + (c.direction === 'in' ? ' from buyer' : ' sent');
  const tick = (d) => ({ sent: '✓', delivered: '✓✓', read: '✓✓ read', failed: 'failed' }[d] || '');
  function msgHtml(c, opts = {}) {
    const att = (c.attachments || []).map((a, i) => a.docId ? `<button class="link small" data-doc="${a.docId}" data-n="${esc(a.name)}">📎 ${esc(a.name)}</button>` : (a.url || a.whatsappMedia) ? `<a class="small" href="${esc(a.url || waMediaUrl(c.id, i))}" target="_blank" rel="noopener">📎 ${esc(a.name)}</a>` : `<span class="small muted">📎 ${esc(a.name)}${a.note ? ' (' + esc(a.note) + ')' : ''}</span>`).join(' ');
    const long = (c.body || '').length > 420;
    return `<div class="msg ${c.direction} ${c.read_at || c.direction === 'out' ? '' : 'unread'}" data-id="${c.id}" title="Click to see the full message" style="cursor:pointer">
      <div class="msg-h"><b>${chIcon(c)}</b>${opts.unit && c.unit_no ? ` · <a href="#/booking/${c.booking_id}">${esc(c.unit_no)}</a>` : ''} · <span class="muted">${fmtDate(c.sent_at)}</span>
        ${c.direction === 'out' ? `<span class="muted small"> · ${esc(c.sent_by_name || 'ERP')}${c.delivery ? ' · ' + tick(c.delivery) : ''}</span>` : `<span class="muted small"> · ${esc(c.from_addr || '')}</span>`}</div>
      ${c.subject ? `<div class="msg-s">${esc(c.subject)}</div>` : ''}
      <div class="msg-b ${long ? 'clip' : ''}">${esc(c.body || '').replace(/\n/g, '<br>')}</div>${long ? '<button class="link small" data-more>Show all</button>' : ''}
      ${att ? `<div class="msg-a">${att}</div>` : ''}
      ${opts.actions || ''}</div>`;
  }
  // 19 Nov 2026: a click on a message opens it in full: who it went to, when, by whom, the words exactly as sent,
  // WhatsApp delivery, and the attachments to open again.
  function msgDetail(c) {
    const wa = c.channel === 'whatsapp', out = c.direction === 'out';
    const st = { sent: 'Sent (one tick)', delivered: 'Delivered (two ticks)', read: 'Read by the buyer (blue ticks)', failed: 'Failed: not delivered' }[c.delivery] || c.delivery || '';
    const att = (c.attachments || []).map((a, i) => `<li>${(a.url || a.whatsappMedia) ? `<a href="${esc(a.url || waMediaUrl(c.id, i))}" target="_blank" rel="noopener">📎 ${esc(a.name)}</a>` : a.docId ? `<button class="link" data-doc="${a.docId}" data-n="${esc(a.name)}">📎 ${esc(a.name)}</button>` : `📎 ${esc(a.name)}${a.note ? ' (' + esc(a.note) + ')' : ''}`}</li>`).join('');
    const row = (k, v) => (v ? `<tr><td class="muted" style="width:120px">${k}</td><td>${v}</td></tr>` : '');
    const dl = dialog(`<h2>${chIcon(c)}</h2>
      <table class="small" style="margin-bottom:10px">${row('When', esc(fmtDate(c.sent_at)))}${row(out ? 'To' : 'From', esc(out ? c.to_addr || '' : c.from_addr || ''))}${row(out ? 'Sent by' : 'To', esc(out ? c.sent_by_name || 'The ERP, by itself' : c.to_addr || ''))}
        ${wa && out ? row('WhatsApp', esc(st)) : ''}${row(wa ? 'Template' : 'Subject', esc(wa ? String(c.subject || '').replace(/^Template: /, '') : c.subject || ''))}${row('Kind', esc(c.kind || ''))}</table>
      <div class="panel" style="white-space:pre-wrap;margin:0 0 10px">${esc(c.body || '(no text)')}</div>
      ${att ? `<p class="small"><b>Attachments</b></p><ul class="small" style="margin-top:4px">${att}</ul>` : '<p class="small muted">No attachments.</p>'}
      ${out && !att && /PDF attached/.test(c.body || '') ? '<p class="small muted">Sent before 19 Nov 2026, when only a summary was kept. Messages from now on show the full text and the files.</p>' : ''}`, async () => {});
    $('[value=save]', dl).remove(); $('[value=cancel]', dl).textContent = 'Close';
    dl.querySelectorAll('[data-doc]').forEach((x) => (x.onclick = () => openDoc(+x.dataset.doc, x.dataset.n)));
  }
  function wireMsgs(el, rows) {
    el.querySelectorAll('[data-more]').forEach((x) => (x.onclick = (e) => { e.stopPropagation(); x.previousElementSibling.classList.remove('clip'); x.remove(); }));
    el.querySelectorAll('[data-doc]').forEach((x) => (x.onclick = (e) => { e.stopPropagation(); openDoc(+x.dataset.doc, x.dataset.n); }));
    if (rows) el.querySelectorAll('.msg[data-id]').forEach((m) => (m.onclick = (e) => {
      if (e.target.closest('a,button,select,input,textarea')) return;
      const c = rows.find((r) => r.id === +m.dataset.id); if (c) msgDetail(c);
    }));
  }
  async function commPanel(bookingId, unit, el) {
    const d = await api(`/api/comms?booking=${bookingId}`);
    const unread = d.rows.filter((c) => c.direction === 'in' && !c.read_at).map((c) => c.id);
    el.innerHTML = `<h2>Communication <span class="muted small">${d.rows.length} message${d.rows.length === 1 ? '' : 's'}</span>
        ${d.canAct ? `<span style="float:right"><button class="ghost small" id="cmMail">Email</button> ${d.whatsapp.configured ? '<button class="ghost small" id="cmWa">WhatsApp</button>' : ''}</span>` : ''}</h2>
      <p class="small">CRM in charge: <b>${esc(d.crm.people.join(', ') || 'nobody yet')}</b> <span class="muted">(${d.crm.by === 'flat' ? 'set for this flat' : d.crm.by === 'wing' ? 'wing team' : 'no wing team yet, so Head CRM'})</span>
        ${d.canTeams ? ` · <select id="cmOwn" class="small"><option value="">Use the wing team</option>${d.crmUsers.map((x) => `<option value="${x.id}" ${x.id === d.crm.own ? 'selected' : ''}>${esc(x.name)} only</option>`).join('')}</select>` : ''}</p>
      ${d.whatsapp.configured ? '' : '<p class="small muted">WhatsApp messages will appear here once the WhatsApp Business number is connected.</p>'}
      <div class="msgs">${d.rows.map((c) => msgHtml(c, { actions: c.direction === 'in' && c.channel === 'email' && d.canAct ? `<div class="msg-x"><button class="link small" data-reply="${c.id}">Reply</button></div>` : '' })).join('') || '<p class="muted">No emails or WhatsApps with this buyer yet. Emails sent from the ERP, and the buyer\'s replies, appear here.</p>'}</div>`;
    wireMsgs(el, d.rows);
    const again = () => commPanel(bookingId, unit, el);
    if ($('#cmMail', el)) $('#cmMail', el).onclick = () => followupEmail(bookingId, unit, again);
    if ($('#cmOwn', el)) $('#cmOwn', el).onchange = async (e) => { await api('/api/comms', { action: 'allocate', bookingId, userId: e.target.value || null }); toast('CRM in charge updated.'); again(); };
    el.querySelectorAll('[data-reply]').forEach((x) => (x.onclick = () => { const c = d.rows.find((r) => r.id === +x.dataset.reply); followupEmail(bookingId, unit, again, c); }));
    if ($('#cmWa', el)) $('#cmWa', el).onclick = () => {
      const dl = dialog(`<h2>WhatsApp · ${esc(unit)}</h2>${d.whatsapp.window ? '<label>Message</label><textarea name="text" rows="5" required></textarea><p class="small muted">The buyer messaged in the last 24 hours, so a normal message can be sent.</p>'
        : '<p class="small muted">The buyer has not messaged in the last 24 hours. WhatsApp allows only an approved template.</p><label>Template name</label><input name="template" required placeholder="e.g. payment_reminder"><label>Values for {{1}}, {{2}}… (one per line)</label><textarea name="params" rows="3"></textarea>'}`,
      async (x) => { await api('/api/comms', { action: 'whatsapp', bookingId, text: x.text, template: x.template, params: x.params ? x.params.split('\n').map((s) => s.trim()).filter(Boolean) : [] }); toast('WhatsApp sent.'); again(); });
      $('[value=save]', dl).textContent = 'Send';
    };
    if (unread.length && d.canAct) api('/api/comms', { action: 'read', ids: unread }).catch(() => {});
  }
  // ---------- install as an app on the computer ----------
  // Chrome and Edge offer to install the ERP (its own window and a Dream India icon on the desktop / dock).
  let installEv = null;
  try { if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {}); } catch {}
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEv = e; const b = $('#instApp'); if (b) b.hidden = false; });
  window.addEventListener('appinstalled', () => { installEv = null; const b = $('#instApp'); if (b) b.hidden = true; });
  const standalone = () => window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
  function installButton() {
    if (standalone()) return '';
    return `<button class="ghost small" id="instApp" ${installEv ? '' : 'hidden'} title="Install the ERP on this computer: its own window and a Dream India icon">Install app</button>`;
  }
  function wireInstall() {
    const b = $('#instApp'); if (!b) return;
    b.onclick = async () => { if (!installEv) { alert('Use the install icon at the right end of the Chrome or Edge address bar, or Chrome menu → Cast, save and share → Install page as app.'); return; } installEv.prompt(); await installEv.userChoice.catch(() => {}); installEv = null; b.hidden = true; };
  }

  // ---------- a new version of the ERP ----------
  // The ERP is one page that stays open all day, so a release is not picked up until the page is reloaded. Every few
  // minutes the page checks whether app.js has changed on the server and, if so, offers to reload.
  (() => {
    let first = null, shown = false;
    const tag = async () => { try { const r = await fetch('/app.js', { method: 'HEAD', cache: 'no-store' }); return r.headers.get('etag') || r.headers.get('last-modified'); } catch { return null; } };
    const check = async () => {
      if (shown) return;
      const t = await tag(); if (!t) return;
      if (!first) { first = t; return; }
      if (t !== first) {
        shown = true;
        const b = document.createElement('div'); b.className = 'upd no-print';
        b.innerHTML = '<span>The ERP has been updated.</span><button type="button">Reload now</button>';
        b.querySelector('button').onclick = () => location.reload();
        document.body.appendChild(b);
      }
    };
    check(); setInterval(check, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  })();

  // ---------- Dream Chat: the chat window (CRM ↔ Accounts), on every page ----------
  // A button in the bottom corner; the window opens over the page in use. New messages come in every few seconds
  // (every 30 s while the tab is in the background), with a sound and a pop-up, and a desktop notification when allowed.
  const chat = (() => {
    let el = null, last = 0, seenTop = 0, open = false, timer = null, rows = [], team = null, myId = null, unread = 0, busy = false;
    const allowed = () => !!me && anyOf('ledger.view', 'accounts.view', 'receipt.enter');
    const full = () => `#/${can('accounts.view') && !can('demand.raise') ? 'accteam' : 'team'}`;
    const tName = (t) => (t === 'crm' ? 'CRM' : 'Accounts');
    const time = (x) => { const d = new Date(x), today = new Date().toDateString() === d.toDateString(); return d.toLocaleString('en-IN', today ? { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' } : { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }); };
    // Sounds: a swoosh when a message goes, a soft two-note chime when one comes in. Browsers keep a page silent
    // until it is clicked or typed in once, so the sound is switched on at the first click or key press.
    let actx = null;
    const audio = () => { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch {} return actx; };
    ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, audio, { once: false, passive: true }));
    const soundOn = () => store.get('erp_chat_sound') !== 'off';
    function sound(kind) {
      if (!soundOn()) return;
      const a = audio(); if (!a || a.state !== 'running') return;
      const t0 = a.currentTime;
      if (kind === 'out') {
        // swoosh: a burst of noise swept through a band-pass filter
        const len = 0.32, buf = a.createBuffer(1, Math.floor(a.sampleRate * len), a.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
        src.buffer = buf; f.type = 'bandpass'; f.Q.value = 1.2;
        f.frequency.setValueAtTime(500, t0); f.frequency.exponentialRampToValueAtTime(5000, t0 + len);
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.5, t0 + 0.07); g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
        src.connect(f).connect(g).connect(a.destination); src.start(t0); src.stop(t0 + len);
      } else if (kind === 'mail') {
        // a buyer's email or WhatsApp: three bright bell notes going up, clearly not the Dream Chat chime
        [[1047, 0], [1319, 0.11], [1568, 0.22]].forEach(([fq, t]) => { const o = a.createOscillator(), o2 = a.createOscillator(), g = a.createGain(); o.type = 'triangle'; o.frequency.value = fq; o2.type = 'sine'; o2.frequency.value = fq * 2;
          g.gain.setValueAtTime(0.0001, t0 + t); g.gain.exponentialRampToValueAtTime(0.3, t0 + t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + t + 0.6);
          o.connect(g); o2.connect(g); g.connect(a.destination); o.start(t0 + t); o2.start(t0 + t); o.stop(t0 + t + 0.65); o2.stop(t0 + t + 0.65); });
      } else {
        [[784, 0], [1175, 0.12]].forEach(([fq, t]) => { const o = a.createOscillator(), g = a.createGain(); o.type = 'sine'; o.frequency.value = fq;
          g.gain.setValueAtTime(0.0001, t0 + t); g.gain.exponentialRampToValueAtTime(0.25, t0 + t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + t + 0.35);
          o.connect(g).connect(a.destination); o.start(t0 + t); o.stop(t0 + t + 0.4); });
      }
    }
    function mount() {
      if (!allowed()) return unmount();
      if (el) return;
      el = document.createElement('div'); el.className = 'chatw no-print';
      el.innerHTML = `<div class="chatpop" hidden></div>
        <div class="chatp" hidden role="dialog" aria-label="Dream Chat">
          <div class="chath"><b>Dream Chat</b> <span class="small" style="opacity:.75">CRM ↔ Accounts</span><span>${anyOf('users.manage', 'mgmt.view') ? '<button type="button" class="chats" id="chTest" title="The ERP sends you a message in 10 seconds, so you can hear the chime">Test sound</button>' : ''}<button type="button" class="chats" id="chSnd"></button><a href="${full()}" class="small" id="chFull">Full page</a><button type="button" class="chatx" aria-label="Close">×</button></span></div>
          <div class="chatl" id="chL"><p class="muted small">Loading…</p></div>
          <form class="chatf" id="chF">
            <div class="chatr"><span id="chTo"></span><input name="unit" placeholder="Flat (optional)" maxlength="12"><label class="check small"><input type="checkbox" name="needsAction" value="1"> Needs an answer</label></div>
            <div class="chatr"><textarea name="body" rows="2" placeholder="Type a message. Enter sends, Shift+Enter for a new line" required></textarea><button>Send</button></div>
          </form>
        </div>
        <button type="button" class="chatb" aria-label="Dream Chat">💬<span class="chatn" hidden></span></button>`;
      document.body.appendChild(el);
      el.querySelector('.chatb').onclick = () => (open ? close() : show());
      el.querySelector('.chatx').onclick = close;
      const snd = el.querySelector('#chSnd');
      const showSnd = () => { snd.textContent = soundOn() ? '🔔 Sound on' : '🔕 Sound off'; snd.title = soundOn() ? 'Sound for Dream Chat and for buyers\' emails. Click to turn it off' : 'Click to turn the sound on (you hear the chat chime, then the email tone)'; };
      snd.onclick = () => { store.set('erp_chat_sound', soundOn() ? 'off' : 'on'); showSnd(); if (soundOn()) { sound('in'); if (can('ledger.view')) setTimeout(() => sound('mail'), 900); } };
      showSnd();
      const tb = el.querySelector('#chTest');
      if (tb) tb.onclick = () => { tb.disabled = true; tb.textContent = 'Coming in 10 s…'; close(); setTimeout(async () => { try { await api('/api/team', { action: 'test' }); await load(); } catch (e) { alert(e.message); } tb.disabled = false; tb.textContent = 'Test sound'; }, 10000); };
      el.querySelector('#chFull').onclick = close;
      el.querySelector('.chatpop').onclick = () => { el.querySelector('.chatpop').hidden = true; show(); };
      const f = el.querySelector('#chF');
      f.body.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); f.requestSubmit(); } };
      f.onsubmit = async (e) => {
        e.preventDefault(); if (busy) return;
        const x = Object.fromEntries(new FormData(f)); if (!String(x.body || '').trim()) return;
        busy = true;
        try { await api('/api/team', { action: 'post', to: x.to || (team === 'crm' ? 'accounts' : 'crm'), body: x.body, unit: (x.unit || '').trim() || null, needsAction: !!x.needsAction }); f.body.value = ''; f.needsAction.checked = false; sound('out'); await load(); }
        catch (err) { alert(err.message); } finally { busy = false; }
      };
      load(true); schedule();
    }
    function unmount() { clearTimeout(timer); if (el) el.remove(); el = null; last = 0; seenTop = 0; rows = []; open = false; }
    function schedule() { clearTimeout(timer); timer = setTimeout(async () => { await load(); if (el) schedule(); }, document.hidden ? 30000 : 8000); }
    async function load(initial) {
      if (!el) return;
      try {
        const d = await api(initial ? '/api/team?recent=1' : `/api/team?after=${last}`);
        team = d.team; myId = d.me;
        const fresh = initial ? d.rows : d.rows.filter((m) => m.id > last);
        if (initial) { rows = []; last = 0; }
        if (fresh.length) {
          rows = rows.concat(fresh).slice(-200); last = fresh[fresh.length - 1].id;
          const others = fresh.filter((m) => m.from_user !== myId && m.id > seenTop);
          seenTop = Math.max(seenTop, last);
          if (!initial && others.length) { if (!open || document.hidden) ring(others[others.length - 1], others.length); else sound('in'); }
        }
        unread = d.unread.n;
        if (open && unread && !document.hidden) seen();
        badge(); if (open) render(initial || fresh.length);
      } catch { /* offline for a moment: try again next time */ }
    }
    function badge() { if (!el) return; const b = el.querySelector('.chatn'); b.hidden = !unread; b.textContent = unread > 99 ? '99+' : unread; }
    function seen() { unread = 0; badge(); api('/api/team', { action: 'read' }).catch(() => {}); }
    function render(scroll) {
      const L = el.querySelector('#chL'), atEnd = L.scrollHeight - L.scrollTop - L.clientHeight < 40;
      L.innerHTML = rows.map((m) => `<div class="cmsg ${m.kind === 'system' ? 'sys' : m.from_user === myId ? 'me' : ''} ${m.needs_action && !m.done_at ? 'open' : ''}">
          <div class="cmeta"><b>${m.kind === 'system' ? 'ERP' : esc(m.from_name || '')}</b> → ${tName(m.to_team)}${m.unit_no ? ` · <a href="#/booking/${m.booking_id}">${esc(m.unit_no)}</a>` : ''} · <span class="muted">${time(m.created_at)}</span></div>
          <div class="cbody">${esc(m.body).replace(/\n/g, '<br>')}</div>
          ${m.needs_action ? `<div class="cact">${m.done_at ? '<span class="pill good">done</span>' : `<span class="pill warn">needs an answer</span> <button type="button" class="small ghost" data-cd="${m.id}">Mark done</button>`}</div>` : ''}</div>`).join('') || '<p class="muted small">No messages yet. Write to the other team below.</p>';
      L.querySelectorAll('[data-cd]').forEach((b) => (b.onclick = async () => { try { await api('/api/team', { action: 'done', id: +b.dataset.cd }); const m = rows.find((r) => r.id === +b.dataset.cd); if (m) m.done_at = new Date().toISOString(); render(); } catch (e) { alert(e.message); } }));
      if (scroll || atEnd) L.scrollTop = L.scrollHeight;
      el.querySelector('#chTo').innerHTML = team === 'both' ? '<select name="to"><option value="accounts">To Accounts</option><option value="crm">To CRM</option></select>' : `<span class="small muted">To ${tName(team === 'crm' ? 'accounts' : 'crm')}</span>`;
    }
    async function show() {
      open = true; el.querySelector('.chatp').hidden = false; el.querySelector('.chatpop').hidden = true;
      el.classList.add('on');
      try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch {}
      await load(true); seen(); el.querySelector('#chF').body.focus();
    }
    function close() { open = false; if (el) { el.querySelector('.chatp').hidden = true; el.classList.remove('on'); } }
    function ring(m, k) {
      const who = m.kind === 'system' ? 'ERP' : m.from_name || 'New message';
      const text = `${m.unit_no ? m.unit_no + ': ' : ''}${m.body}`.slice(0, 140);
      const pop = el.querySelector('.chatpop');
      pop.innerHTML = `<b>${esc(who)}</b>${k > 1 ? ` <span class="muted small">+${k - 1} more</span>` : ''}<br>${esc(text)}`;
      pop.hidden = false; clearTimeout(pop._t); pop._t = setTimeout(() => (pop.hidden = true), 9000);
      sound('in');
      try { if (document.hidden && 'Notification' in window && Notification.permission === 'granted') { const nn = new Notification(`${who} · Dream Chat`, { body: text, tag: 'erp-chat' }); nn.onclick = () => { window.focus(); show(); nn.close(); }; } } catch {}
    }
    document.addEventListener('visibilitychange', () => { if (el && !document.hidden) { load(); schedule(); } });
    return { mount, unmount, seen, sound };
  })();

  // Buyers' emails and WhatsApps: the "✉ N new" badge stays live (checked every minute, every 3 minutes in the
  // background), and every new one plays its own tone (three rising bell notes, not the Dream Chat chime) with a
  // pop-up and, when the tab is in the background, a desktop notification. Uses the same Sound on / off switch.
  const mailWatch = (() => {
    let n = null, lastId = 0, timer = null;
    function draw() {
      const host = $('.top .who'); if (!host) return;
      let a = host.querySelector('.mbadge.mail');
      if (!n) { if (a) a.remove(); return; }
      if (!a) { host.insertAdjacentHTML('beforeend', '<a class="mbadge mail" href="#/comms" title="Buyers\' emails and WhatsApps on your flats, not read yet"></a>'); a = host.querySelector('.mbadge.mail'); }
      a.textContent = `✉ ${n} new`;
    }
    function pop(m) {
      const who = m.buyers || m.from_addr || 'A buyer', text = `${m.unit_no ? m.unit_no + ' · ' : ''}${m.subject || (m.channel === 'whatsapp' ? 'WhatsApp message' : 'Email')}`;
      let el = document.getElementById('mailpop');
      if (!el) { el = document.createElement('a'); el.id = 'mailpop'; el.className = 'mailpop no-print'; document.body.appendChild(el); }
      el.href = m.booking_id ? `#/booking/${m.booking_id}?tab=messages` : '#/comms';
      el.innerHTML = `<b>✉ ${m.channel === 'whatsapp' ? 'WhatsApp' : 'Email'} from ${esc(who)}</b><br>${esc(text.slice(0, 140))}`;
      el.hidden = false; clearTimeout(el._t); el._t = setTimeout(() => (el.hidden = true), 12000);
      el.onclick = () => (el.hidden = true);
      try { if (document.hidden && 'Notification' in window && Notification.permission === 'granted') { const nn = new Notification(`${m.channel === 'whatsapp' ? 'WhatsApp' : 'Email'} from ${who}`, { body: text, tag: 'erp-mail-' + m.id }); nn.onclick = () => { window.focus(); location.hash = el.href.split('#')[1] ? '#' + el.href.split('#')[1] : '#/comms'; nn.close(); }; } } catch {}
    }
    async function check() {
      if (!me || !can('ledger.view')) return;
      try {
        const r = await api('/api/comms?badge=1');
        const id = r.last ? r.last.id : 0;
        if (n !== null && id > lastId && r.last) { chat.sound('mail'); pop(r.last); }
        n = r.mine; lastId = Math.max(lastId, id); draw();
      } catch { /* offline for a moment */ }
    }
    function schedule() { clearTimeout(timer); timer = setTimeout(async () => { await check(); schedule(); }, document.hidden ? 180000 : 60000); }
    document.addEventListener('visibilitychange', () => { if (!document.hidden && me) { check(); schedule(); } });
    window.__erpMailCheck = check; // the training recorder shows a new email arriving
    return { paint: () => { draw(); check(); schedule(); }, check };
  })();

  // ---------- SDR (stamp duty and registration) challans ----------
  async function sdrPage() {
    if (!proj) return noProject();
    const d = await api(`/api/sdr?project=${proj}`);
    const KL = { stamp_duty: 'Stamp duty', registration: 'Registration', both: 'Stamp duty + registration' };
    const SL = { generated: 'Generated', paid: 'Paid', used: 'Used at registration', cancelled: 'Cancelled', refund_claimed: 'Refund claimed' };
    const has = new Set(d.rows.filter((r) => r.status !== 'cancelled').map((r) => r.unit_no));
    const regNo = d.flats.filter((f) => f.registration_date && !has.has(f.unit_no));
    $('#page').innerHTML = `<div class="page-head"><div><h1>SDR challans</h1><p class="muted">Every stamp duty and registration challan, one per flat. A second challan for the same flat is refused unless Head Accounts gives the reason, and the same GRN can never be entered twice, so the same duty is not paid twice.</p></div>
      ${d.canEnter ? '<div class="actions" style="margin:0"><button id="sdrAdd">Add a challan</button></div>' : ''}</div>
      ${d.dupes.length ? `<div class="err">Flats with more than one stamp duty challan: ${d.dupes.map((x) => `${esc(x.unit_no)} (${x.n}, ${inr(x.amount)})`).join(', ')}. Check each one: claim a refund for a challan that was not used.</div>` : ''}
      <div class="panel"><div class="kpis">${kpi(d.rows.filter((r) => r.status !== 'cancelled').length, 'challans')}${kpi(inr(d.rows.filter((r) => r.status !== 'cancelled').reduce((a, r) => a + toNum(r.amount), 0)), 'total')}${kpi(regNo.length, 'registered flats with no challan here', regNo.length ? 'bad' : '')}${kpi(d.dupes.length, 'flats with two challans', d.dupes.length ? 'bad' : '')}</div></div>
      <div class="panel table-wrap"><input class="search" id="q" placeholder="Search flat or GRN"><table><tr><th>Flat</th><th>For</th><th>GRN / challan no.</th><th>Date</th><th class="num">Amount</th><th>Paid from</th><th>Status</th><th>Entered by</th><th></th></tr>
        ${d.rows.map((r) => `<tr data-s="${esc((r.unit_no + ' ' + (r.grn || '') + ' ' + (r.challan_no || '')).toLowerCase())}" class="${r.status === 'cancelled' ? 'dim' : ''}"><td>${r.booking_id ? `<a href="#/booking/${r.booking_id}">${esc(r.unit_no)}</a>` : esc(r.unit_no)}</td><td>${esc(KL[r.kind] || r.kind)}</td>
          <td>${esc([r.grn, r.challan_no].filter(Boolean).join(' · ') || '—')}</td><td>${fmtD(r.challan_date)}</td><td class="num">${inr(r.amount)}</td><td>${esc(r.paid_from || '')}</td>
          <td>${esc(SL[r.status] || r.status)}${r.duplicate_reason ? `<br><span class="small bad-t">second challan: ${esc(r.duplicate_reason)}</span>` : ''}${r.note ? `<br><span class="small muted">${esc(r.note)}</span>` : ''}</td><td>${esc(r.by_name || '')}</td>
          <td>${d.canEnter ? `<button class="ghost small" data-ed="${r.id}">Update</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No challans entered yet.</td></tr>'}</table></div>
      ${regNo.length ? `<div class="panel table-wrap"><h2>Registered flats with no challan here (${regNo.length})</h2><p class="small muted">Registered in the ERP, but their stamp duty challan is not in this register yet. Enter the challan so the register is complete.</p><table><tr><th>Flat</th><th>Buyer</th><th>Registered</th><th class="num">Stamp duty</th><th class="num">SDR received from buyer</th></tr>
        ${regNo.slice(0, 300).map((f) => `<tr><td><a href="#/booking/${f.booking_id}">${esc(f.unit_no)}</a></td><td>${esc(f.buyers || '')}</td><td>${fmtD(f.registration_date)}</td><td class="num">${f.stamp_duty ? inr(f.stamp_duty) : '—'}</td><td class="num">${inr(f.sdr_received)}</td></tr>`).join('')}</table></div>` : ''}`;
    $('#q').oninput = (e) => { const q = e.target.value.toLowerCase(); document.querySelectorAll('tr[data-s]').forEach((tr) => (tr.style.display = tr.dataset.s.includes(q) ? '' : 'none')); };
    const form = (dup) => dialog(`<h2>Add a stamp duty / registration challan</h2>
      <div class="row"><div><label>Flat</label><input name="unit" required placeholder="A-1001" list="sdrfl"><datalist id="sdrfl">${d.flats.map((f) => `<option value="${esc(f.unit_no)}">${esc(f.buyers || '')}</option>`).join('')}</datalist></div>
        <div><label>For</label><select name="kind">${d.kinds.map((k) => `<option value="${k}">${KL[k]}</option>`).join('')}</select></div></div>
      <div class="row"><div><label>GRN</label><input name="grn"></div><div><label>Challan no.</label><input name="challanNo"></div></div>
      <div class="row"><div><label>Challan date</label><input type="date" name="challanDate" max="${todayIso()}" value="${todayIso()}"></div><div><label>Amount (₹)</label><input name="amount" inputmode="decimal" required></div></div>
      <div class="row"><div><label>Paid from (bank)</label><input name="paidFrom"></div><div><label>Status</label><select name="status">${d.statuses.filter((x) => x !== 'cancelled').map((k) => `<option value="${k}">${SL[k]}</option>`).join('')}</select></div></div>
      <label>Note</label><input name="note">
      <div id="sdrWarn"></div>`,
    async (x, f) => {
      const body = { action: 'add', projectId: proj, ...x };
      try { await api('/api/sdr', body); toast('Challan added.'); sdrPage(); }
      catch (e) {
        if (!(e.data && e.data.duplicate)) throw e;
        if (!d.canManage) throw new Error(e.message + ' Ask Head Accounts if a second challan is really needed.');
        const reason = prompt(e.message + '\n\nIf a second challan is really needed (the first failed, a re-registration), type the reason. Otherwise press Cancel.');
        if (!reason) throw new Error('Not added: this flat already has a challan.');
        await api('/api/sdr', { ...body, duplicateReason: reason }); toast('Second challan added, with the reason recorded.'); sdrPage();
      }
    });
    if ($('#sdrAdd')) $('#sdrAdd').onclick = () => form();
    document.querySelectorAll('[data-ed]').forEach((b) => (b.onclick = () => { const r = d.rows.find((x) => x.id === +b.dataset.ed);
      dialog(`<h2>Challan · ${esc(r.unit_no)}</h2><div class="row"><div><label>Status</label><select name="status">${d.statuses.map((k) => `<option value="${k}" ${k === r.status ? 'selected' : ''}>${SL[k]}</option>`).join('')}</select></div><div><label>Paid from</label><input name="paidFrom" value="${esc(r.paid_from || '')}"></div></div>
        <label>Note</label><input name="note" value="${esc(r.note || '')}">
        <label>Reason (needed to cancel the challan or bring a cancelled one back; Head Accounts only)</label><input name="reason">`, async (x) => {
          const body = { action: 'update', projectId: proj, id: r.id, ...x };
          try { await api('/api/sdr', body); }
          catch (e) {
            if (!(e.data && e.data.duplicate)) throw e;
            const why = prompt(e.message + '\n\nIf this really is a second challan for the flat, type the reason. Otherwise press Cancel.');
            if (!why) throw new Error('Not changed: this flat already has a challan.');
            await api('/api/sdr', { ...body, duplicateReason: why });
          }
          toast('Saved.'); sdrPage(); }); }));
  }

  // ---------- Dream Chat, full page ----------
  async function teamPage(bookingId) {
    const base = location.hash.split('/')[1] === 'accteam' ? 'accteam' : 'team';
    const f = store.get('erp_tmf') || 'all';
    const d = await api(`/api/team?f=${f}${bookingId ? '&booking=' + bookingId : ''}`);
    const toDefault = d.team === 'crm' ? 'accounts' : d.team === 'accounts' ? 'crm' : 'accounts';
    const who = (m) => (m.kind === 'system' ? 'ERP' : esc(m.from_name || ''));
    const teamName = (t) => (t === 'crm' ? 'CRM' : 'Accounts');
    const time = (x) => new Date(x).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
    const mine = (m) => m.from_name && m.kind !== 'system' && d.team !== 'both' && ((d.team === 'crm' && m.to_team === 'accounts') || (d.team === 'accounts' && m.to_team === 'crm'));
    $('#page').innerHTML = `<div class="page-head"><div><h1>Dream Chat${d.flat ? ' · ' + esc(d.flat.unit_no) : ''}</h1><p class="muted">Dream Chat: one conversation between the CRM team and Accounts. The 💬 button at the bottom of every page opens it too. Tag a flat so the message is kept with it. Tick "needs an answer" when you are asking for something: it stays open until the other team marks it done. The ERP also posts here: cheques found in the bank, and cheques returned.</p></div>
      ${d.flat ? `<div class="actions" style="margin:0"><a class="btn ghost" href="#/${base}">All messages</a><a class="btn ghost" href="#/booking/${d.flat.id}">Open the booking</a></div>` : ''}</div>
      <div class="panel"><div class="kpis">${kpi(d.open.accounts, 'open for Accounts', d.open.accounts ? 'bad' : '')}${kpi(d.open.crm, 'open for CRM', d.open.crm ? 'bad' : '')}</div></div>
      <div class="tabs">${[['all', 'All'], ['open', 'Needs an answer'], ['mine', 'For my team']].map(([k, l]) => `<button class="tab ${k === f ? 'on' : ''}" data-t="${k}">${l}</button>`).join('')}</div>
      <div class="panel chat" id="chat">${d.rows.map((m) => `<div class="cmsg ${m.kind === 'system' ? 'sys' : mine(m) ? 'me' : ''} ${m.needs_action && !m.done_at ? 'open' : ''}">
          <div class="cmeta"><b>${who(m)}</b> → ${teamName(m.to_team)}${m.unit_no ? ` · <a href="#/${base}/${m.booking_id}">${esc(m.unit_no)}</a>` : ''} · <span class="muted">${time(m.created_at)}</span></div>
          <div class="cbody">${esc(m.body).replace(/\n/g, '<br>')}</div>
          ${m.needs_action ? `<div class="cact">${m.done_at ? `<span class="pill good">done</span> <span class="small muted">${esc(m.done_name || '')} ${time(m.done_at)}</span> <button class="link small" data-re="${m.id}">Reopen</button>` : `<span class="pill warn">needs an answer</span> <button class="small" data-done="${m.id}">Mark done</button>`}</div>` : ''}
        </div>`).join('') || '<p class="muted">No messages yet.</p>'}</div>
      <form class="panel" id="tmf"><div class="row4">
        ${d.team === 'both' ? `<div><label>For</label><select name="to"><option value="accounts">Accounts</option><option value="crm">CRM</option></select></div>` : `<div><label>For</label><input value="${teamName(toDefault)}" disabled></div>`}
        <div><label>Flat (optional)</label><input name="unit" placeholder="e.g. A-1001" value="${d.flat ? esc(d.flat.unit_no) : ''}" ${d.flat ? 'readonly' : ''}></div>
        <div style="align-self:end"><label class="check"><input type="checkbox" name="needsAction" value="1"> Needs an answer</label></div><div></div></div>
        <label>Message</label><textarea name="body" rows="3" required placeholder="e.g. Please confirm cheque 004512 of A-1001 is deposited"></textarea>
        <div class="actions"><button>Send</button></div></form>`;
    const c = $('#chat'); c.scrollTop = c.scrollHeight;
    document.querySelectorAll('.tab[data-t]').forEach((t) => (t.onclick = () => { store.set('erp_tmf', t.dataset.t); teamPage(bookingId); }));
    const act = async (body) => { try { await api('/api/team', body); teamPage(bookingId); } catch (e) { alert(e.message); } };
    document.querySelectorAll('[data-done]').forEach((x) => (x.onclick = () => act({ action: 'done', id: +x.dataset.done })));
    document.querySelectorAll('[data-re]').forEach((x) => (x.onclick = () => act({ action: 'reopen', id: +x.dataset.re })));
    $('#tmf').onsubmit = async (ev) => {
      ev.preventDefault(); const x = Object.fromEntries(new FormData(ev.target));
      try { await api('/api/team', { action: 'post', to: x.to || toDefault, body: x.body, needsAction: !!x.needsAction, bookingId: d.flat ? d.flat.id : null, unit: d.flat ? null : (x.unit || '').trim() || null }); chat.sound('out'); teamPage(bookingId); } catch (e) { alert(e.message); }
    };
    chat.seen();
  }

  async function comms() {
    if (/[?&]f=waiting/.test(location.hash)) store.set('erp_cmf', 'waiting');
    const f = store.get('erp_cmf') || 'mine';
    const [d, st] = await Promise.all([api(`/api/comms?inbox=1&f=${f}`), api('/api/comms?status=1')]);
    const m = st.mail;
    const mailLine = !m.configured ? '<span class="bad-t">The mailbox is not connected yet (email settings in Vercel), so buyers\' replies are not read.</span>'
      : m.error ? `<span class="bad-t">Last check of ${esc(m.mailbox || 'the mailbox')} failed: ${esc(m.error)}</span>` : `Replies are read from ${esc(m.mailbox || 'the mailbox')} every 5 minutes${m.lastRun ? ' · last checked ' + fmtDate(m.lastRun) : ''}.`;
    $('#page').innerHTML = `<div class="page-head"><div><h1>Communication inbox</h1><p class="muted">Buyers' email replies and WhatsApps. Each one is also kept in the buyer's Communication record on their booking. A message the ERP could not match to a flat waits here until you link it.</p></div>
        <div class="actions" style="margin:0">${st.canSync && m.configured ? '<button class="ghost" id="cmSync">Check the mailbox now</button>' : ''}</div></div>
      <div class="panel"><p class="small">${mailLine}<br>WhatsApp: ${st.whatsapp.configured ? 'connected through ' + esc(st.whatsapp.provider) : 'not connected yet'}.${st.whatsapp.ccm ? (st.whatsapp.hook && st.whatsapp.hook.key !== 'ccm-webhook-error' ? ' Replies and delivery ticks come in (webhook connected ' + fmtDate(st.whatsapp.hook.done_at) + ').' : st.whatsapp.hook ? ` <span class="bad-t">The webhook could not be connected: ${esc(st.whatsapp.hook.info.error)}</span>` : ' The webhook connects by itself within 5 minutes.') : ''}${st.whatsapp.ccm && me.perms.includes('users.manage') ? ' <button class="ghost small" id="waHook">Connect the WhatsApp webhook</button>' : ''}${me.perms.includes('users.manage') ? ' <button class="ghost small" id="waMeta">Check the Meta connection</button>' : ''}</p><div id="waMetaOut"></div>
        <div class="kpis"><button type="button" class="kpi kbtn ${d.counts.new ? 'bad' : ''}" data-goto="new" title="Show the messages nobody has read yet"><b>${esc(d.counts.new)}</b><span>not read yet →</span></button><button type="button" class="kpi kbtn ${d.counts.unmatched ? 'bad' : ''}" data-goto="unmatched" title="Show the messages the ERP could not match to a flat"><b>${esc(d.counts.unmatched)}</b><span>to link to a flat →</span></button></div></div>
      ${st.canTeams ? `<details class="panel cm-teams" ${Object.values(st.teams || {}).some((x) => (x || []).length) ? '' : 'open'}><summary><h2 style="display:inline">CRM teams</h2> <span class="small muted">${['A', 'B'].map((w) => `${w} Wing: ${esc(st.crmUsers.filter((x) => (st.teams[w] || []).map(Number).includes(x.id)).map((x) => x.name).join(', ') || 'nobody yet')}`).join(' · ')} · tap to change</span></summary><p class="small muted">Who is told when a buyer replies. Everyone ticked for a wing gets the reply on their own Daily To-Do, the red badge at the top, and an email to their own address (set on Logins). A flat can also be given to one person on its booking page.</p>
        <div class="two">${['A', 'B'].map((w) => `<div><b>${w} Wing</b>${st.crmUsers.map((x) => `<label class="check"><input type="checkbox" data-w="${w}" value="${x.id}" ${(st.teams[w] || []).map(Number).includes(x.id) ? 'checked' : ''}> ${esc(x.name)}</label>`).join('')}</div>`).join('')}</div>
        <div class="actions"><button class="ghost small" id="cmTeams">Save the CRM teams</button></div></details>` : ''}
      <div class="tabs">${[['mine', `Mine${d.counts.mine ? ' (' + d.counts.mine + ')' : ''}`], ['waiting', `Waiting for our reply${d.counts.waiting ? ' (' + d.counts.waiting + ')' : ''}`], ['new', 'All not read'], ['unmatched', 'To link'], ['all', 'All received']].map(([k, l]) => `<button class="tab ${k === f ? 'on' : ''}" data-t="${k}">${l}</button>`).join('')}</div>
      <div class="panel msgs" id="cml">${d.rows.map((c) => msgHtml(c, { unit: true, actions: d.canAct ? `<div class="msg-x">${c.status === 'unmatched' ? `<button class="small" data-link="${c.id}">Link to a flat</button> <button class="link small" data-dis="${c.id}">Not about a buyer</button>${c.matched_by ? ` <span class="small muted">(${esc(c.matched_by)})</span>` : ''}` : `${c.waiting ? `<span class="pill ${c.age_hours > 72 ? 'bad' : 'warn'}">waiting ${c.age_hours >= 48 ? Math.round(c.age_hours / 24) + ' days' : c.age_hours + ' hours'} for our reply</span> ` : ''}<a class="small" href="#/booking/${c.booking_id}">Open the booking to reply</a>${!c.read_at ? ` · <button class="link small" data-read="${c.id}">Mark read</button>` : ''}${c.waiting ? ` · <button class="link small" data-nr="${c.id}">No reply needed</button>` : ''}`}</div>` : '' })).join('') || '<p class="muted">Nothing here.</p>'}</div>`;
    wireMsgs($('#cml'), d.rows);
    document.querySelectorAll('.tab[data-t]').forEach((t) => (t.onclick = () => { store.set('erp_cmf', t.dataset.t); comms(); }));
    document.querySelectorAll('[data-goto]').forEach((t) => (t.onclick = () => { store.set('erp_cmf', t.dataset.goto); comms(); }));
    if ($('#waMeta')) $('#waMeta').onclick = async (e) => {
      e.target.disabled = true;
      try {
        const r = await api('/api/comms', { action: 'wa-meta-check' });
        const opts = (r.approved || []).map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
        const lt = (r.used || []).map((t) => `<tr><td>${esc(t.name)}<br><span class="muted">${t.where.map(esc).join(', ')}</span></td><td>${t.onMeta ? `<span class="good-t">Ready on Meta</span>${t.metaName ? ' as ' + esc(t.metaName) : ''}` : `<span class="bad-t">Not on Meta</span>`}</td>
          <td><select data-wamap="${esc(t.name)}"><option value="">${t.metaName ? 'Use the same name' : 'Same name (default)'}</option>${opts}</select></td></tr>`).join('');
        $('#waMetaOut').innerHTML = `<div class="panel small"><b>Meta (WhatsApp Cloud API)</b><br>${r.missing && r.missing.length ? `Still to add in Vercel: ${r.missing.map(esc).join(', ')}.<br>` : ''}${r.error ? `<span class="bad-t">${esc(r.error)}</span><br>` : ''}${r.number ? `Number ${esc(r.number)} · ${esc(r.name || '')} · quality ${esc(r.quality || '–')} · limit ${esc(r.tier || '–')} · ${r.templates} approved templates.<br>` : ''}${r.active ? 'The ERP is sending through Meta now.' : r.number ? (r.allReady ? '<span class="good-t">Everything is ready.</span> Set WHATSAPP_PROVIDER=meta in Vercel to switch.' : 'Some templates the ERP uses are not on the Meta account yet: pick the Meta template for each, or get it approved.') : ''}
          ${lt ? `<div class="tbl" style="margin-top:8px"><table class="small"><tr><th>Template the ERP uses</th><th>On Meta</th><th>Send as</th></tr>${lt}</table></div><button class="small" id="waMapSave" style="margin-top:8px">Save template names</button>` : ''}</div>`;
        $('#waMetaOut').querySelectorAll('select[data-wamap]').forEach((sel) => { const t = (r.used || []).find((x) => x.name === sel.dataset.wamap); if (t && t.metaName) sel.value = t.metaName; });
        if ($('#waMapSave')) $('#waMapSave').onclick = async () => {
          const names = {}; $('#waMetaOut').querySelectorAll('select[data-wamap]').forEach((sel) => { names[sel.dataset.wamap] = sel.value; });
          try { await api('/api/comms', { action: 'wa-meta-map', names }); toast('Saved. Check again to see the result.'); $('#waMeta').click(); } catch (x) { alert(x.message); }
        };
      } catch (x) { alert(x.message); }
      e.target.disabled = false;
    };
    if ($('#waHook')) $('#waHook').onclick = async (e) => { e.target.disabled = true; try { const r = await api('/api/comms', { action: 'wa-webhook' }); toast('Click Connect will now send WhatsApp replies and delivery ticks to the ERP.', 6000); } catch (x) { alert(x.message); } e.target.disabled = false; };
    if ($('#cmTeams')) $('#cmTeams').onclick = async () => { const teams = { A: [], B: [] }; document.querySelectorAll('[data-w]:checked').forEach((x) => teams[x.dataset.w].push(+x.value)); await api('/api/comms', { action: 'teams', teams }); toast('CRM teams saved.'); };
    if ($('#cmSync')) $('#cmSync').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Checking…'; try { const r = await api('/api/comms', { action: 'sync' }); toast(r.ok ? `Checked ${r.looked} new emails: ${r.saved} saved, ${r.inbox} to link.` : r.error || r.reason); } catch (x) { alert(x.message); } comms(); };
    document.querySelectorAll('[data-read]').forEach((x) => (x.onclick = async () => { await api('/api/comms', { action: 'read', ids: [+x.dataset.read] }); comms(); }));
    document.querySelectorAll('[data-dis]').forEach((x) => (x.onclick = async () => { await api('/api/comms', { action: 'dismiss', id: +x.dataset.dis }); toast('Removed from the inbox.'); comms(); }));
    document.querySelectorAll('[data-nr]').forEach((x) => (x.onclick = async () => { await api('/api/comms', { action: 'noreply', id: +x.dataset.nr }); toast('Marked: no reply needed.'); comms(); }));
    document.querySelectorAll('[data-link]').forEach((x) => (x.onclick = async () => {
      const bk = await api(`/api/bookings?project=${proj}`);
      const list = (bk.rows || bk.bookings || []).filter((r) => r.status === 'active');
      const dl = dialog(`<h2>Link this message to a flat</h2><label>Flat</label><input name="q" list="cmUnits" required placeholder="Type the flat, e.g. A-1203"><datalist id="cmUnits">${list.map((r) => `<option value="${esc(r.unit_no)}">${esc(r.buyers || r.applicants || '')}</option>`).join('')}</datalist>`,
        async (v) => { const r = list.find((b) => b.unit_no.toUpperCase() === String(v.q).trim().toUpperCase()); if (!r) throw new Error('Pick a flat with a live booking.'); await api('/api/comms', { action: 'link', id: +x.dataset.link, bookingId: r.id }); toast(`Linked to ${r.unit_no}.`); comms(); });
      $('[value=save]', dl).textContent = 'Link';
    }));
  }

  // ---------- customer documents (kept in Google Drive) ----------
  let DOCS = null;
  const docsMeta = async () => (DOCS ||= await api('/api/custdocs?status=1'));
  const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  window.ErpOpenDoc = (id, name) => openDoc(id, name);
  window.ErpUploadDoc = (owner, id, label, after) => uploadDoc(owner, id, label, after);
  async function openDoc(id, name) {
    const w = window.open('', '_blank');
    if (w) w.document.write('<p style="font:15px system-ui;padding:24px">Opening ' + esc(name || 'the document') + '…</p>');
    try {
      const info = await api(`/api/custdocs?file=${id}&info=1`);
      if (info.size <= 4000000 && /^(application\/pdf|image\/)/.test(info.mime)) { // straight from the server, so it opens in every browser
        const direct = `/api/custdocs?file=${id}&inline=1`;
        if (w) w.location.href = direct; else location.href = direct;
        return;
      }
      const parts = [];
      for (let i = 0; i < info.parts; i++) {
        const r = await fetch(`/api/custdocs?file=${id}&part=${i}`, { credentials: 'same-origin' });
        if (!r.ok) { let m = 'Could not open the file.'; try { m = (await r.json()).error || m; } catch {} throw new Error(m); }
        parts.push(await r.arrayBuffer());
        if (w && info.parts > 1) w.document.body.innerHTML = `<p style="font:15px system-ui;padding:24px">Opening ${esc(info.name)}… ${Math.round(((i + 1) / info.parts) * 100)}%</p>`;
      }
      const url = URL.createObjectURL(new Blob(parts, { type: info.mime }));
      if (w && /^(application\/pdf|image\/)/.test(info.mime)) { w.location.href = url; setTimeout(() => { try { if (w.document && w.document.body && /Opening/.test(w.document.body.textContent || '')) w.document.body.innerHTML = `<p style="font:15px system-ui;padding:24px">If it did not open, <a href="${url}" download="${esc(info.name)}">download ${esc(info.name)}</a>.</p>`; } catch { /* the PDF opened */ } }, 2500); }
      else { if (w) w.close(); const a = document.createElement('a'); a.href = url; a.download = info.name; a.click(); }
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (e) { if (w) w.close(); alert(e.message); }
  }
  async function uploadDoc(owner, id, label, after) {
    const m = await docsMeta();
    if (!m.connected) { alert(m.canConnect ? 'Connect Google Drive first, on the Customer documents page.' : 'Google Drive is not connected yet. Ask the Admin to connect it on the Customer documents page.'); return; }
    const dl = dialog(`<h2>Add a document · ${esc(label)}</h2>
      <label>What is it?</label><select name="kind">${m.kinds[owner].map((k) => `<option>${esc(k)}</option>`).join('')}</select>
      ${owner === 'tax' ? '<label>Year or period</label><input name="title" maxlength="160" required placeholder="e.g. AY 2024-25 (FY 2023-24), or GSTR-3B October 2026">' : '<label>Note (optional)</label><input name="title" maxlength="160" placeholder="e.g. Registered on 12 Oct, Sub-registrar Andheri 4">'}
      <label>File (PDF, photo, Word or Excel, up to 40 MB)</label><input type="file" name="file" required accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.doc,.docx,.xls,.xlsx,application/pdf,image/*">
      <p class="small muted" id="upP">The file goes into Google Drive, in this ${owner === 'tenant' ? 'tenant' : owner === 'cp' ? 'partner' : owner === 'project' ? 'project' : owner === 'tax' ? 'company' : 'flat'}'s folder.</p>`,
    async (x, f) => {
      const file = f.querySelector('[name=file]').files[0];
      if (!file) throw new Error('Choose the file.');
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      const mime = file.type || { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', webp: 'image/webp' }[ext] || '';
      if (!m.types[mime]) throw new Error('Upload a PDF, a photo (JPG, PNG) or a Word or Excel file.');
      if (file.size > m.max) throw new Error('That file is over 40 MB. Scan it at a lower resolution, or in black and white.');
      const btn = f.querySelector('[value=save]'); btn.disabled = true;
      try {
        const st = await api('/api/custdocs', { action: 'start', owner, id, kind: x.kind, title: x.title, fileName: file.name, mime, size: file.size });
        for (let i = 0; i < st.parts; i++) {
          f.querySelector('#upP').textContent = `Uploading… ${Math.round((i / st.parts) * 100)}%`;
          const buf = new Uint8Array(await file.slice(i * st.part, Math.min(file.size, (i + 1) * st.part)).arrayBuffer());
          let bin = ''; for (let k = 0; k < buf.length; k += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(k, k + 0x8000));
          await api('/api/custdocs', { action: 'part', docId: st.docId, index: i, data: btoa(bin) });
        }
      } catch (e) { btn.disabled = false; f.querySelector('#upP').textContent = 'The upload stopped. Choose the file and try again.'; throw e; }
      toast('Document saved to Google Drive.'); after();
    });
    $('[value=save]', dl).textContent = 'Upload';
  }
  async function docsPanel(owner, id, el, label) {
    const [m, d] = await Promise.all([docsMeta(), api(`/api/custdocs?${owner}=${id}`)]);
    const have = new Set(d.rows.map((r) => r.kind));
    const missing = owner === 'booking' ? m.check.filter((k) => !have.has(k)) : [];
    el.innerHTML = `<h2>${owner === 'tenant' ? 'Tenant documents' : owner === 'cp' ? 'Bills and papers (Google Drive)' : 'Customer documents'} ${d.canAdd ? '<button class="small" data-up style="float:right">Add a document</button>' : ''}</h2>
      ${m.connected ? '' : '<p class="small bad-t">Google Drive is not connected yet, so documents cannot be added. ' + (m.canConnect ? '<a href="#/custdocs">Connect it</a>.' : 'Ask the Admin to connect it.') + '</p>'}
      ${missing.length ? `<p class="small muted">Still to upload: ${missing.map(esc).join(' · ')}</p>` : ''}
      <div class="table-wrap"><table><tr><th>Document</th><th>File</th><th>Added</th><th></th></tr>
      ${d.rows.map((r) => `<tr><td><b>${esc(r.kind)}</b>${r.title ? `<br><span class="small muted">${esc(r.title)}</span>` : ''}</td><td class="small">${esc(r.file_name)}<br><span class="muted">${esc(m.types[r.mime] || '')} · ${kb(+r.size)}</span></td>
        <td class="small">${fmtDate(r.ready_at || r.created_at)}<br><span class="muted">${esc(r.by_name || '')}</span></td>
        <td style="white-space:nowrap"><button class="ghost small" data-open="${r.id}" data-n="${esc(r.file_name)}">Open</button>${d.canRemove ? ` <button class="link small" data-rm="${r.id}">Remove</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No documents yet.</td></tr>'}</table></div>`;
    const again = () => docsPanel(owner, id, el, label);
    el.querySelectorAll('[data-open]').forEach((x) => (x.onclick = () => openDoc(+x.dataset.open, x.dataset.n)));
    if ($('[data-up]', el)) $('[data-up]', el).onclick = () => uploadDoc(owner, id, label, again);
    el.querySelectorAll('[data-rm]').forEach((x) => (x.onclick = () => dialog('<h2>Remove this document?</h2><p class="muted small">It is hidden from the list but stays in Google Drive, and the audit log keeps who removed it and why.</p><label>Why?</label><input name="reason" required maxlength="300" placeholder="e.g. Wrong flat, uploaded again">',
      async (v) => { await api('/api/custdocs', { action: 'remove', docId: +x.dataset.rm, reason: v.reason }); toast('Removed.'); again(); })));
  }
  async function custdocs() {
    const msg = new URLSearchParams(location.search).get('drive');
    if (msg) history.replaceState(null, '', '/' + location.hash);
    DOCS = null;
    const m = await docsMeta();
    const tab = store.get('erp_cdtab') || (can('buyer.kyc') ? 'flats' : 'tenants');
    const conn = m.connected ? `<p class="small">Google Drive connected${m.email ? ' (' + esc(m.email) + ')' : ''}${m.folder ? ` · <a href="${esc(m.folder)}" target="_blank" rel="noopener">Open the folder in Drive ↗</a>` : ''}${m.canConnect ? ' · <button class="link small" id="gdOff">Disconnect</button>' : ''}</p>`
      : m.canConnect ? (m.configured ? `<div class="note"><b>Connect Google Drive.</b> Sign in with the Google account whose Drive will keep the documents (the Chairman's) and allow the ERP to "see, edit, create and delete only the specific Google Drive files you use with this app". It can never see anything else in that Drive.<div class="actions" style="margin-top:10px"><a class="btn" href="/api/custdocs?oauth=start">Connect Google Drive</a></div></div>`
          : `<div class="note"><b>One-time set-up needed.</b> Google sign-in for the ERP is not set up yet (GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET in Vercel). The redirect address to give Google is <code>${esc(m.redirectUri)}</code>.</div>`)
      : '<p class="small bad-t">Google Drive is not connected yet. Ask the Admin to connect it.</p>';
    $('#page').innerHTML = `<div class="page-head"><div><h1>Customer documents</h1><p class="muted">Signed and scanned papers for every flat and SRA tenant: agreement, Index II, KYC, signed letters. They are kept in Google Drive, one folder per flat, and open here for the logins allowed to see buyer documents.</p></div></div>
      ${msg ? `<div class="${msg === 'connected' ? 'note' : 'err'}" style="margin-bottom:12px">${msg === 'connected' ? 'Google Drive is connected. Documents can now be uploaded.' : esc(msg)}</div>` : ''}
      <div class="panel">${conn}</div>
      <div class="tabs">${[['flats', 'Flats', can('buyer.kyc')], ['tenants', 'SRA tenants', can('accounts.view')]].filter((t) => t[2]).map(([k, l]) => `<button class="tab ${k === tab ? 'on' : ''}" data-t="${k}">${l}</button>`).join('')}</div>
      <div id="cdl"><div class="panel muted">Loading…</div></div>`;
    document.querySelectorAll('.tab[data-t]').forEach((t) => (t.onclick = () => { store.set('erp_cdtab', t.dataset.t); custdocs(); }));
    if ($('#gdOff')) $('#gdOff').onclick = async () => { if (!confirm('Disconnect Google Drive? Documents already uploaded stay in Drive, but they cannot be opened here until it is connected again.')) return; await api('/api/custdocs', { action: 'disconnect' }); custdocs(); };
    const out = $('#cdl');
    if (tab === 'tenants') {
      const d = await api('/api/custdocs?tenants=1');
      const f = store.get('erp_cdtf') || 'all';
      const rows = d.rows.filter((r) => f === 'all' || !r.agreements);
      out.innerHTML = `<div class="panel"><div class="kpis">${kpi(d.rows.length, 'tenants')}${kpi(d.rows.filter((r) => r.agreements).length, 'with a signed agreement')}${kpi(d.rows.filter((r) => !r.agreements).length, 'agreement still to upload', d.rows.some((r) => !r.agreements) ? 'bad' : '')}</div>
        <div class="tabs" style="margin:12px 0 0">${[['all', 'All'], ['missing', 'Agreement missing']].map(([k, l]) => `<button class="tab ${k === f ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div></div>
        <div class="panel table-wrap"><table><tr><th class="num">Survey no.</th><th>Tenant</th><th>Status</th><th>Agreement</th><th class="num">Documents</th><th></th></tr>
        ${rows.map((r) => `<tr><td class="num">${r.survey_no == null ? '' : +r.survey_no}</td><td>${esc(r.name || '')}</td><td class="small">${esc(r.status || '')}</td><td>${r.agreements ? '<span class="pill good">uploaded</span>' : '<span class="pill bad">missing</span>'}</td><td class="num">${r.docs}</td>
          <td><button class="ghost small" data-ten="${r.id}" data-l="${esc('Survey ' + (r.survey_no == null ? '' : +r.survey_no) + ' · ' + (r.name || ''))}">Documents</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No tenants here.</td></tr>'}</table></div><div class="panel" id="tdocs" hidden></div>`;
      document.querySelectorAll('[data-f]').forEach((t) => (t.onclick = () => { store.set('erp_cdtf', t.dataset.f); custdocs(); }));
      document.querySelectorAll('[data-ten]').forEach((x) => (x.onclick = () => { const el = $('#tdocs'); el.hidden = false; docsPanel('tenant', +x.dataset.ten, el, x.dataset.l); el.scrollIntoView({ behavior: 'smooth' }); }));
      return;
    }
    if (!proj) return noProject();
    const d = await api(`/api/custdocs?project=${proj}`);
    const short = { 'Booking form (signed)': 'Booking form', 'Allotment letter (signed)': 'Allotment', 'KYC: PAN, Aadhaar, photo': 'KYC', 'Agreement for sale (registered)': 'Agreement', 'Index II / registration receipt': 'Index II' };
    const f = store.get('erp_cdf') || 'all';
    const missingOf = (r) => d.check.filter((k) => !r.kinds[k]);
    const rows = d.rows.filter((r) => (f === 'all' ? true : f === 'agreement' ? !r.kinds['Agreement for sale (registered)'] && (r.registration_date || /done/i.test(r.registration_status || '')) : missingOf(r).length));
    const full = d.rows.filter((r) => !missingOf(r).length).length;
    out.innerHTML = `<div class="panel"><div class="kpis">${kpi(d.rows.length, 'live bookings')}${kpi(full, 'with every key paper')}${kpi(d.rows.filter((r) => r.kinds['Agreement for sale (registered)']).length, 'registered agreements uploaded')}${kpi(d.rows.filter((r) => !r.kinds['Agreement for sale (registered)'] && (r.registration_date || /done/i.test(r.registration_status || ''))).length, 'registered, agreement not uploaded', 'bad')}</div>
      <div class="tabs" style="margin:12px 0 0">${[['all', 'All flats'], ['missing', 'Something missing'], ['agreement', 'Registered, agreement missing']].map(([k, l]) => `<button class="tab ${k === f ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div></div>
      <div class="panel table-wrap"><input class="search" id="q" placeholder="Search unit or buyer"><table><tr><th>Unit</th><th>Buyer</th>${d.check.map((k) => `<th>${esc(short[k] || k)}</th>`).join('')}<th class="num">Other</th></tr>
      ${rows.map((r) => { const other = Object.entries(r.kinds).filter(([k]) => !d.check.includes(k)).reduce((a, [, v]) => a + v, 0);
        return `<tr data-s="${esc((r.unit_no + ' ' + (r.buyers || '')).toLowerCase())}"><td><a href="#/booking/${r.booking_id}">${esc(r.unit_no)}</a></td><td class="small">${esc(r.buyers || '')}</td>${d.check.map((k) => `<td>${r.kinds[k] ? '<span class="good-t">✓</span>' : '<span class="muted">—</span>'}</td>`).join('')}<td class="num">${other || ''}</td></tr>`; }).join('') || '<tr><td colspan="8" class="muted">Nothing here.</td></tr>'}</table></div>
      <p class="small muted">Open a flat to upload its papers. Each flat has its own folder in Google Drive.</p>`;
    document.querySelectorAll('[data-f]').forEach((t) => (t.onclick = () => { store.set('erp_cdf', t.dataset.f); custdocs(); }));
    $('#q').oninput = (e) => { const q = e.target.value.toLowerCase(); document.querySelectorAll('tr[data-s]').forEach((tr) => (tr.style.display = tr.dataset.s.includes(q) ? '' : 'none')); };
    if (can('buyer.kyc') && m.connected) crmFolder(out);
  }

  // The Signature CRM's shared Drive folder of flat files: what is new there, and a button that copies it onto the flats.
  async function crmFolder(out) {
    const box = document.createElement('div'); box.className = 'panel'; box.innerHTML = '<p class="muted small">Checking the CRM documents folder…</p>';
    out.prepend(box);
    let c;
    try { c = await api(`/api/custdocs?crmfolder=${proj}`); } catch (e) { box.innerHTML = `<p class="small bad-t">CRM documents folder: ${esc(e.message)}</p>`; return; }
    if (!c.available) { box.remove(); return; }
    const list = (rows, label) => rows.length ? `<details style="margin-top:8px"><summary class="small">${rows.length} ${label}</summary><ul class="small">${rows.slice(0, 200).map((r) => `<li>${esc(r.name)}${r.flat ? ' (read as ' + esc(r.flat) + ')' : ''}${r.why ? ' — ' + esc(r.why) : ''}</li>`).join('')}</ul></details>` : '';
    box.innerHTML = `<h3 style="margin:0 0 6px">From the CRM documents folder</h3>
      <p class="small muted" style="margin:0 0 10px">The flat files the CRM team puts in the shared <a href="${esc(c.folder)}" target="_blank" rel="noopener">Drive folder ↗</a> are copied onto each flat here. The flat is read from the file name, e.g. "DREAM SIGNATURE B 2402.pdf".</p>
      <div class="kpis">${kpi(c.total, 'files in the folder')}${kpi(c.already, 'already on their flats')}${kpi(c.ready, 'new, ready to bring in')}${kpi(c.noFlat.length + c.noBooking.length, 'need a look')}</div>
      ${c.ready ? `<p class="small" style="margin:10px 0 0">${Object.entries(c.kinds).map(([k, n]) => `${n} × ${esc(k)}`).join(' · ')}</p><button class="primary" id="crmGo" style="margin-top:10px">Bring in the ${c.ready} new file${c.ready > 1 ? 's' : ''}</button><span class="small muted" id="crmMsg" style="margin-left:10px"></span>` : ''}
      ${list(c.noBooking, 'files for flats with no live booking in the ERP')}${list(c.noFlat, 'files where the flat number could not be read: rename them with the wing and flat, e.g. "B 2402"')}${list(c.skipped, 'files left out')}`;
    if ($('#crmGo')) $('#crmGo').onclick = async (ev) => {
      ev.target.disabled = true; let n = 0, bad = [];
      try {
        for (let i = 0; i < 200; i++) {
          $('#crmMsg').textContent = `Copying… ${n} done`;
          const r = await api('/api/custdocs', { action: 'crmfolder', projectId: proj });
          n += r.imported; bad = r.failed;
          if (!r.left || (!r.imported && r.failed.length)) break;
        }
        toast(`${n} file${n === 1 ? '' : 's'} brought in${bad.length ? `; ${bad.length} could not be copied` : ''}.`);
        custdocs();
      } catch (e) { $('#crmMsg').textContent = e.message; ev.target.disabled = false; }
    };
  }

  // Management dashboard: the key figures of every department on one screen (Admin and Management).
  // Saleable flats, area sold and the average sale rate (Units & inventory, and the Management dashboard).
  function salesStrip(S, { title = 'Sales summary', link = '', click = false } = {}) {
    if (!S || !S.total) return '';
    const T = S.total, money = T.saleValue != null;
    const sq = (v) => `${Math.round(v).toLocaleString('en-IN')} sq ft`;
    const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 + '%' : '—');
    // with click: Balance to sell and Held open the list of those flats (Units & inventory)
    const box = (label, big, sub, cls = '', key = '') => `<div class="ss-b ${cls}${click && key ? ' ss-click' : ''}"${click && key ? ` data-ss="${key}" role="button" tabindex="0" title="Show these flats"` : ''}><span class="ss-l">${label}${click && key ? ' <span class="ss-go">→</span>' : ''}</span><b class="ss-v">${big}</b>${sub ? `<span class="ss-s">${sub}</span>` : ''}</div>`;
    const rows = S.wings.length > 1 ? [...S.wings, { ...T, name: 'Total', code: 'T' }] : S.wings; // one wing: no separate total row
    const miss = [T.soldNoDev ? `${T.soldNoDev} sold flat${T.soldNoDev > 1 ? 's have' : ' has'} no development charges in the ERP yet` : '', T.soldNoArea ? `${T.soldNoArea} sold flat${T.soldNoArea > 1 ? 's have' : ' has'} no carpet area` : ''].filter(Boolean);
    return `<section class="panel ss">
      <div class="ss-head"><h2>${esc(title)}</h2>${link ? `<a class="small" href="${esc(link)}">Units & inventory →</a>` : ''}</div>
      <div class="ss-grid">
        ${box('Saleable flats', T.saleable.toLocaleString('en-IN'), `${sq(T.saleableSqft)} carpet${T.notForSale ? ` · ${T.notForSale} refuge / society not counted` : ''}`)}
        ${box('Sold', T.sold.toLocaleString('en-IN'), `${sq(T.soldSqft)} · ${pct(T.soldSqft, T.saleableSqft)} of the area`, 'good')}
        ${box('Balance to sell', T.balance.toLocaleString('en-IN'), `${sq(T.balanceSqft)} open for sale`, 'warn', 'balance')}
        ${T.held ? box(T.heldMgmt === T.held ? 'Held by management' : 'Held back', T.held.toLocaleString('en-IN'), `${sq(T.heldSqft)} · not for sale now`, 'grey', 'held') : ''}
        ${money ? box('Sale value of flats sold', cr(T.saleValue), `Agreement value incl. parking ${cr(T.av)} + amenity & possession ${cr(T.dev)}`) : ''}
        ${money ? box('Average sale rate', T.avgRate ? '₹' + T.avgRate.toLocaleString('en-IN') + ' / sq ft' : '—', 'Sale value ÷ carpet area sold', 'brand') : ''}
      </div>
      <div class="table-wrap"><table class="ss-t"><tr><th></th><th class="num">Saleable flats</th><th class="num">Saleable sq ft</th><th class="num">Sold</th><th class="num">Sold sq ft</th><th class="num">Balance to sell</th><th class="num">Balance sq ft</th><th class="num">Held</th><th class="num">Held sq ft</th>${money ? '<th class="num">Sale value</th><th class="num">Avg ₹ / sq ft</th>' : ''}</tr>
        ${rows.map((w) => `<tr class="${w.code === 'T' ? 'tot' : ''}"><td>${w.code === 'T' ? '<b>Total</b>' : esc(w.name)}</td><td class="num">${w.saleable}</td><td class="num">${Math.round(w.saleableSqft).toLocaleString('en-IN')}</td><td class="num">${w.sold}</td><td class="num">${Math.round(w.soldSqft).toLocaleString('en-IN')}</td>
          <td class="num">${w.balance}</td><td class="num">${Math.round(w.balanceSqft).toLocaleString('en-IN')}</td><td class="num">${w.held}</td><td class="num">${Math.round(w.heldSqft).toLocaleString('en-IN')}</td>${money ? `<td class="num">${cr(w.saleValue)}</td><td class="num"><b>${w.avgRate ? '₹' + w.avgRate.toLocaleString('en-IN') : '—'}</b></td>` : ''}</tr>`).join('')}</table></div>
      ${T.held ? `<p class="small"><b>${T.heldMgmt === T.held ? 'Held by management' : 'Held back'}:</b> ${S.wings.filter((w) => w.held).map((w) => `${esc(w.name)}: ${w.heldBy.map((h) => `${esc(h.name)} ${h.flats} (floor${h.floors.length > 1 ? 's' : ''} ${h.floors.join(', ')})${h.management ? '' : ' (not management)'}`).join(' · ')}`).join(' &nbsp;|&nbsp; ')}</p>` : ''}
      ${miss.length ? `<p class="small warn-t">${esc(miss.join(' · '))}.</p>` : ''}
    </section>`;
  }

  // ---------- Collections dashboard (inside the ERP; the figures are the ERP's own, from lib/dashboard.js) ----------
  // Overview: the project's money and sales at a glance. Collections: forecast, day by day, month by month.
  // Lists of buyers are not here: they are in Flats & buyers (tabs) and the 9 am Today list.
  const cInr = (n, exact) => { n = +n || 0; const a = Math.abs(n), sg = n < 0 ? '−' : ''; if (exact || a < 1e5) return sg + '₹' + Math.round(a).toLocaleString('en-IN'); if (a >= 1e7) return sg + '₹' + (a / 1e7).toFixed(a >= 1e9 ? 1 : 2) + ' Cr'; return sg + '₹' + (a / 1e5).toFixed(2) + ' L'; };
  const cCnt = (n) => (+n || 0).toLocaleString('en-IN');
  const cPct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');
  const cDay = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  const cMon = (m) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
  const cFig = (label, val, tn = '', note = '', link = '') => `<${link ? `a href="${esc(link)}"` : 'div'} class="mfig ${tn}"><span>${esc(label)}</span><b>${esc(val)}</b>${note ? `<small>${esc(note)}</small>` : ''}</${link ? 'a' : 'div'}>`;
  // A bar chart drawn as SVG (stacked when there are several series; negative values go below the line)
  function barSvg(labels, series, { h = 220, count = false } = {}) {
    const lab = (v) => (count ? String(Math.round(v)) : cInr(v));
    const n = labels.length; if (!n || !series.some((x) => x.data.some((v) => +v))) return '<p class="muted small">Nothing to show yet.</p>';
    const W = 900, pl = 64, pr = 8, pt = 10, pb = 26, ih = h - pt - pb, bw = (W - pl - pr) / n;
    const up = labels.map((_, i) => series.reduce((a, s) => a + Math.max(0, s.data[i] || 0), 0)), dn = labels.map((_, i) => series.reduce((a, s) => a + Math.min(0, s.data[i] || 0), 0));
    const max = Math.max(1, ...up), min = Math.min(0, ...dn), span = max - min, y = (v) => pt + ((max - v) / span) * ih;
    const ticks = [max, ...(count && max < 2 ? [] : [max / 2]), 0, ...(min < 0 && y(min) - y(0) > 16 ? [min] : [])];
    let bars = '';
    labels.forEach((l, i) => { let pos = 0, neg = 0; const w = Math.min(bw * 0.7, 56), x = pl + i * bw + (bw - w) / 2;
      for (const s of series) { const v = s.data[i] || 0; if (!v) continue;
        const a = v > 0 ? pos : neg, b = a + v; if (v > 0) pos = b; else neg = b;
        bars += `<rect x="${x.toFixed(1)}" y="${Math.min(y(a), y(b)).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(1, Math.abs(y(a) - y(b))).toFixed(1)}" rx="2" fill="${s.color}"><title>${esc(l)} · ${esc(s.name)}: ${esc(count ? String(v) : cInr(v, true))}</title></rect>`; } });
    const every = Math.ceil(n / 10);
    const xl = labels.map((l, i) => (i % every ? '' : `<text x="${(pl + i * bw + bw / 2).toFixed(1)}" y="${h - 8}" text-anchor="middle">${esc(l)}</text>`)).join('');
    const yl = ticks.map((v) => `<line x1="${pl}" x2="${W - pr}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#E6E8E3"/><text x="${pl - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${esc(lab(v))}</text>`).join('');
    const legend = series.length > 1 ? `<div class="cleg">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
    return `${legend}<svg class="csvg" viewBox="0 0 ${W} ${h}" role="img" aria-label="bar chart">${yl}${bars}${xl}</svg>`;
  }
  // The ERP's own collections page, built around four questions: how much came in, where the money stands,
  // how old the dues are, and what is coming next. A period switch drives the "came in" figures.
  let collPeriod = 'all';
  async function collections() {
    if (!proj) return noProject();
    $('#page').innerHTML = '<p class="muted">Working out the figures…</p>';
    const M = await api(`/api/dashboard?project=${proj}`);
    const t = M.totals, d = M.daily || [], today = M.meta.today;
    const sum = (a, f) => a.reduce((s, x) => s + (+(typeof f === 'function' ? f(x) : x[f]) || 0), 0);
    const iso = (x) => x.toISOString().slice(0, 10), dt = (s) => new Date(s + 'T00:00:00Z');
    const addD = (s, k) => { const x = dt(s); x.setUTCDate(x.getUTCDate() + k); return iso(x); };
    const fyStart = (s) => { const y = +s.slice(0, 4) - (+s.slice(5, 7) < 4 ? 1 : 0); return `${y}-04-01`; };
    const m0 = today.slice(0, 8) + '01', pm0 = addD(m0, -1).slice(0, 8) + '01';
    const first = (M.monthly && M.monthly[0] ? M.monthly[0].month + '-01' : (d.length ? d[d.length - 1].date : today));
    const P = {
      all: { label: 'Whole project', from: first < '2000' ? today : first, to: today, prev: ['9999-01-01', '9999-01-01'], vs: '' },
      month: { label: 'This month', from: m0, to: today, prev: [pm0, addD(pm0, +today.slice(8, 10) - 1)], vs: 'the same days last month' },
      last: { label: 'Last month', from: pm0, to: addD(m0, -1), prev: [addD(pm0, -1).slice(0, 8) + '01', addD(pm0, -1)], vs: 'the month before' },
      d30: { label: 'Last 30 days', from: addD(today, -29), to: today, prev: [addD(today, -59), addD(today, -30)], vs: 'the 30 days before' },
      fy: { label: 'This financial year', from: fyStart(today), to: today, prev: [addD(fyStart(today), -365), addD(today, -365)], vs: 'the same point last year' },
    };
    const p = P[collPeriod] || P.month;
    const inP = (a, b) => d.filter((x) => x.date >= a && x.date <= b);
    const cur = inP(p.from, p.to), prev = inP(p.prev[0], p.prev[1]);
    const got = sum(cur, 'net'), was = sum(prev, 'net'), chg = was ? Math.round(((got - was) / was) * 100) : null;
    const ret = sum(cur, 'returns'), retK = sum(cur, 'returnCount');
    const whole = collPeriod === 'all';
    const AG = M.ageing || { total: 0, buyers: 0, buckets: [] }, F = M.forecast || { dueNext30: 0, promised: 0, nextStages: [] };
    const demanded = sum(M.units.filter((u) => u.booked), 'demanded'), rec = t.receivedAV, notDue = Math.max(0, t.agreementValue - Math.max(demanded, rec)), unpaid = Math.max(0, demanded - rec);
    const card = (label, value, sub, tn = '', link = '') => `<${link ? `a href="${esc(link)}"` : 'div'} class="cv-card ${tn}"><span>${esc(label)}</span><b>${esc(value)}</b>${sub ? `<small>${sub}</small>` : ''}</${link ? 'a' : 'div'}>`;
    // chart: by day for a month or 30 days, by month for the year
    const byMonth = collPeriod === 'fy' || collPeriod === 'all';
    let labels, ser;
    if (byMonth) { const mo = (M.monthly || []).filter((x) => x.month >= p.from.slice(0, 7)); labels = mo.map((x) => cMon(x.month)); ser = [['CRM team', '#117A65', mo.map((x) => x.crm)], ['Sales team', '#7FBFAE', mo.map((x) => x.sales)], ['Returned', '#B42318', mo.map((x) => -x.returns)]]; }
    else { const days = []; for (let k = p.from; k <= p.to; k = addD(k, 1)) days.push(k); const by = Object.fromEntries(cur.map((x) => [x.date, x]));
      labels = days.map((k) => String(+k.slice(8, 10))); ser = [['CRM team', '#117A65', days.map((k) => (by[k] ? by[k].crm : 0))], ['Sales team', '#7FBFAE', days.map((k) => (by[k] ? by[k].sales : 0))], ['Returned', '#B42318', days.map((k) => (by[k] ? -by[k].returns : 0))]]; }
    const chartHtml = barSvg(labels, ser.map(([name, color, data]) => ({ name, color, data })), { h: 240 });
    // wing by wing, for the same period
    const wingOf = (u) => String(u || '').trim().charAt(0).toUpperCase();
    const wings = Object.keys(M.byWing || {}).sort();
    const wingCard = (w) => { const W = M.byWing[w] || {}, items = cur.flatMap((x) => x.items || []).filter((i) => wingOf(i.unit) === w);
      const g = sum(items.filter((i) => i.kind !== 'return'), 'amount') - sum(items.filter((i) => i.kind === 'return'), 'amount');
      return `<div class="cv-wing"><h3>Wing ${esc(w)}</h3><div class="cv-wrow"><span>${esc(p.label)}</span><b>${cInr(g)}</b></div><div class="cv-wrow"><span>Received of agreement value</span><b>${cPct(W.receivedAV, W.agreementValue)}</b></div>
        <div class="cv-bar"><i style="width:${W.agreementValue ? Math.min(100, (W.receivedAV / W.agreementValue) * 100).toFixed(1) : 0}%"></i></div>
        <div class="cv-wrow"><span>Balance due</span><b class="warn-t">${cInr(W.balanceDue)}</b></div><div class="cv-wrow"><span>Flats sold · registered</span><b>${cCnt(W.booked)} · ${cCnt(W.registered)}</b></div></div>`; };
    const maxAge = Math.max(1, ...AG.buckets.map(([, v]) => v));
    const seg = (v, c, l) => (v > 0 ? `<i style="width:${((v / Math.max(1, t.agreementValue)) * 100).toFixed(2)}%;background:${c}" title="${esc(l)}: ${esc(cInr(v))}"></i>` : '');
    $('#page').innerHTML = `<div class="page-head"><div><h1>Collections</h1><p class="muted">${esc((projectList.find((x) => x.id === proj) || {}).name || '')} · live from the ERP${M.meta.lastBankDate ? ', bank entries up to ' + esc(fmtD(M.meta.lastBankDate)) : ''}</p></div>
        <div class="chips" style="margin:0">${Object.entries(P).map(([k, x]) => `<button type="button" class="chip ${k === collPeriod ? 'on' : ''}" data-cp="${k}">${esc(x.label)}</button>`).join('')}</div></div>
      <div class="cv-kpis">
        ${whole ? card('Total collected · whole project', cInr(t.receivedAV + t.receivedGST), `${esc(cInr(t.receivedAV))} towards the flats + ${esc(cInr(t.receivedGST))} GST · <b class="good-t">${cPct(t.receivedAV, t.agreementValue)}</b> of the agreement value of ${esc(cInr(t.agreementValue))}`, 'good', '#/receipts')
          : card(`Collected · ${p.label.toLowerCase()}`, cInr(got), chg == null ? `${cCnt(sum(cur, 'count'))} receipt${sum(cur, 'count') === 1 ? '' : 's'}` : `<b class="${chg >= 0 ? 'good-t' : 'bad-t'}">${chg >= 0 ? '▲' : '▼'} ${Math.abs(chg)}%</b> against ${esc(p.vs)}`, 'good', '#/receipts')}
        ${card('Overdue now', cInr(AG.total), `${cCnt(AG.buyers)} buyer${AG.buyers === 1 ? '' : 's'}${AG.buckets[3] && AG.buckets[3][1] ? ` · <b class="bad-t">${esc(cInr(AG.buckets[3][1]))}</b> over 90 days` : ''}`, AG.total ? 'bad' : 'good', '#/flats?f=overdue')}
        ${card('Coming in · next 30 days', cInr(F.dueNext30 + F.promised), `${esc(cInr(F.dueNext30))} falling due · ${esc(cInr(F.promised))} promised on calls`, 'warn')}
        ${card(`Returned · ${p.label.toLowerCase()}`, cInr(ret), `${cCnt(retK)} cheque${retK === 1 ? '' : 's'} or transfer${retK === 1 ? '' : 's'}`, ret ? 'bad' : '')}
      </div>
      <div class="panel"><div class="cv-h"><h2>How much came in</h2><span class="muted small">${esc(p.label)}${byMonth ? ', month by month' : ', day by day'}${whole && (M.monthly || []).length ? ` · bank receipts since ${esc(cMon(M.monthly[0].month))}` : ''}</span></div>${chartHtml}</div>
      <div class="two">
        <div class="panel"><div class="cv-h"><h2>Where the money stands</h2><span class="muted small">agreement value of flats sold: ${esc(cInr(t.agreementValue))}</span></div>
          <div class="cv-stack">${seg(rec, '#117A65', 'Received')}${seg(unpaid, '#B7791F', 'Demanded, not paid')}${seg(notDue, '#D9DDD6', 'Not demanded yet')}</div>
          <div class="cv-legend">
            <div><i style="background:#117A65"></i><span>Received</span><b>${cInr(rec)}</b><em>${cPct(rec, t.agreementValue)}</em></div>
            <div><i style="background:#B7791F"></i><span>Demanded, not paid</span><b>${cInr(unpaid)}</b><em>${cPct(unpaid, t.agreementValue)}</em></div>
            <div><i style="background:#D9DDD6"></i><span>Not demanded yet</span><b>${cInr(notDue)}</b><em>${cPct(notDue, t.agreementValue)}</em></div>
          </div>
          <p class="small muted" style="margin:10px 0 0">Plus GST: ${esc(cInr(t.receivedGST))} received, ${esc(cInr(t.gstDue))} due. TDS: ${esc(cInr(sum(M.units, 'tdsPaid')))} paid by buyers, ${esc(cInr(sum(M.units, 'tdsDue')))} to come.</p></div>
        <div class="panel"><div class="cv-h"><h2>How old the dues are</h2><a class="small" href="#/flats?f=overdue">See the buyers →</a></div>
          <div class="cv-age">${AG.buckets.map(([l, v], i) => `<a href="#/flats?f=overdue"><span>${esc(l)}</span><div class="cv-bar"><i style="width:${((v / maxAge) * 100).toFixed(1)}%;background:${['#7FBFAE', '#E3B25E', '#D9822B', '#B42318'][i]}"></i></div><b>${cInr(v)}</b></a>`).join('') || '<p class="muted small">Nothing overdue.</p>'}</div>
          ${(AG.top || []).length ? `<h3 class="cv-sub">Largest overdue</h3><div class="cv-top">${AG.top.map(([l, v]) => `<div><span>${esc(l)}</span><b>${esc(v)}</b></div>`).join('')}</div>` : ''}</div>
      </div>
      <div class="panel"><div class="cv-h"><h2>What is coming next</h2><a class="small" href="#/demands">Stages &amp; demands →</a></div>
        <div class="cv-next">${F.nextStages.map((x) => `<div><span>Wing ${esc(x.wing)} · next stage</span><b>${esc(x.stage.replace(/^On (Completion of )?/, ''))}</b><small>${x.pct}% of ${cCnt(x.bookings)} bookings · ${esc(cInr(x.amount + x.gst))} with GST</small></div>`).join('')}
          <div><span>Falling due in 30 days</span><b>${cInr(F.dueNext30)}</b><small>${cCnt(F.dueNext30Count)} buyer${F.dueNext30Count === 1 ? '' : 's'}</small></div>
          <div><span>Promised on calls, 30 days</span><b>${cInr(F.promised)}</b><small>${cCnt(F.promisedCount)} promise${F.promisedCount === 1 ? '' : 's'} · <a href="#/flats?f=call">calls</a></small></div></div></div>
      <div class="panel"><div class="cv-h"><h2>Wing by wing</h2><span class="muted small">${esc(p.label)}</span></div><div class="cv-wings">${wings.map(wingCard).join('')}</div></div>`;
    document.querySelectorAll('[data-cp]').forEach((b) => (b.onclick = () => { collPeriod = b.dataset.cp; collections(); }));
  }

  // ---------- Accounts dashboard (the ERP's own page; the figures are the accounts model in lib/master-model.js) ----------
  // Cash in the bank, money in and out, collections by head, payments by head, and what needs attention.
  let adPeriod = 'm';
  async function accdash(refresh) {
    $('#page').innerHTML = '<p class="muted">Working out the figures…</p>';
    const r = await api('/api/acc-dashboard' + (refresh === true ? '?refresh=1' : ''));
    const D = r.model || r, C = D.C, PH = D.PH || {}, B = D.banks || [];
    const PL = { m: D.monthLabel, fy: D.fyLabel, td: 'Till date' };
    const card = (label, value, sub, tn = '', link = '') => `<${link ? `a href="${esc(link)}"` : 'div'} class="cv-card ${tn}"><span>${esc(label)}</span><b>${esc(value)}</b>${sub ? `<small>${sub}</small>` : ''}</${link ? 'a' : 'div'}>`;
    // bank groups: the rows above "SIGNATURE - TOTAL", then above "ASPIRE - TOTAL", then the grand total
    const iS = B.findIndex((b) => /^SIGNATURE\s*-\s*TOTAL$/i.test(b.b)), iA = B.findIndex((b) => /^ASPIRE\s*-\s*TOTAL$/i.test(b.b));
    const Z = { cl: 0, rc: 0, py: 0 }, G = B.find((b) => /^GRAND TOTAL$/i.test(b.b)) || Z;
    const groups = [['Dream Signature', iS >= 0 ? B.slice(0, iS) : [], B[iS] || Z], ['Dream Aspire', iA >= 0 ? B.slice(iS + 1, iA) : [], B[iA] || Z]].filter(([, rows, t]) => rows.length || t.cl);
    // collections for the period: AV, GST, SDR and unclassified from current buyers, plus TDS paid by buyers, less refunds
    const REF = PH['Flat - Cancelled Refunded'] || { m: 0, fy: 0, td: 0, n: 0 }, TP = (D.tds && D.tds.per) || { m: 0, fy: 0, td: 0, n: 0 };
    const heads = [['Agreement value', C.AV], ['GST', C.GST], ['SDR (stamp duty and registration)', C.SDR], ['Not split by head yet', C.Unclassified]];
    const p = adPeriod, inBank = heads.reduce((s, [, x]) => s + (x[p] || 0), 0), net = inBank + (TP[p] || 0) - (REF[p] || 0);
    const pays = Object.entries(PH).map(([k, x]) => [k, x]).sort((a, b) => (b[1][p] || 0) - (a[1][p] || 0));
    const paidOut = pays.reduce((s, [, x]) => s + (x[p] || 0), 0);
    // what needs attention (from the same checks as the 9 am audit)
    const badChecks = (D.checks || []).filter((c) => c === 'Check').length, openRI = (D.ri || []).filter((x) => x.st === 'Open');
    const K = D.D || {}, att = [
      badChecks ? ['bad', `${badChecks} month-end check${badChecks === 1 ? '' : 's'} not OK`, '#/checks'] : null,
      openRI.length ? ['warn', `${openRI.length} reconciling item${openRI.length === 1 ? '' : 's'} open: ${cInr(openRI.reduce((s, x) => s + (+x.amt || 0), 0))}`, '#/reg-recon'] : null,
      C.nounit && C.nounit.n ? ['warn', `${C.nounit.n} receipt${C.nounit.n === 1 ? '' : 's'} not linked to a flat yet: ${cInr(C.nounit.td)}`, '#/reg-receipts'] : null,
      C.bounced && C.bounced.n ? ['warn', `${C.bounced.n} bounced cheque${C.bounced.n === 1 ? '' : 's'} on record: ${cInr(C.bounced.td)}`, '#/reg-receipts'] : null,
      K['GST shortfall on AV received'] > 1000 ? ['warn', `GST short on agreement value already received: ${cInr(K['GST shortfall on AV received'])}`, '#/accreports'] : null,
      K['Units registered but SDR short'] ? ['warn', `${K['Units registered but SDR short']} flat${K['Units registered but SDR short'] === 1 ? '' : 's'} registered with stamp duty still short`, '#/sdr'] : null,
      (D.pdc && D.pdc.rows || []).filter((x) => x.left != null && x.left <= 7 && x.left >= 0).length ? ['warn', `${(D.pdc.rows || []).filter((x) => x.left <= 7 && x.left >= 0).length} PDC due in the next 7 days: ${cInr((D.pdc.rows || []).filter((x) => x.left <= 7 && x.left >= 0).reduce((s, x) => s + x.amt, 0))}`, '#/reg-pdc'] : null,
    ].filter(Boolean);
    const flow = D.flow12 || [];
    const maxPay = Math.max(1, ...pays.slice(0, 10).map(([, x]) => x[p] || 0));
    $('#page').innerHTML = `<div class="page-head"><div><h1>Accounts dashboard</h1><p class="muted">${esc((projectList.find((x) => x.id === proj) || {}).name || '')} · bank balances as of ${esc(D.asof || '—')}, live from the registers</p></div>
        <div class="chips" style="margin:0">${Object.entries(PL).map(([k, l]) => `<button type="button" class="chip ${k === adPeriod ? 'on' : ''}" data-ap="${k}">${esc(l)}</button>`).join('')}<button type="button" class="chip" id="adRe" title="Read the registers again">Refresh</button></div></div>
      <div class="cv-kpis">
        ${card('Cash in bank · all accounts', cInr(G.cl), `as of ${esc(D.asof || '—')}`, '', '#/balances')}
        ${card(`Net collections · ${p === 'td' ? 'till date' : PL[p]}`, cInr(net), `${esc(cInr(inBank))} into the bank + ${esc(cInr(TP[p] || 0))} TDS paid by buyers − ${esc(cInr(REF[p] || 0))} refunds`, 'good', '#/reg-receipts')}
        ${card(`Paid out · ${p === 'td' ? 'till date' : PL[p]}`, cInr(paidOut), `${cCnt(pays.reduce((s, [, x]) => s + (x.n || 0), 0))} payments in all`, 'warn', '#/reg-payments')}
        ${card('Needs attention', String(att.length), att.length ? 'see the list below' : 'everything checks out', att.length ? 'bad' : 'good', '#/checks')}
      </div>
      <div class="panel"><div class="cv-h"><h2>Cash in the bank</h2><a class="small" href="#/balances">Daily Bank Balance →</a></div>
        <div class="cv-wings">${groups.map(([name, rows, t]) => `<div class="cv-wing"><h3>${esc(name)} <span class="muted small" style="font-weight:400">· ${rows.length} account${rows.length === 1 ? '' : 's'}</span></h3><div class="cv-wrow"><span>Closing balance</span><b>${cInr(t.cl)}</b></div>
          ${rows.map((b) => `<div class="cv-wrow small"><span>${esc(b.b)}${b.asof !== undefined ? ` <span class="muted"${b.asof && b.asof !== D.asof ? ' style="color:#B42318"' : ''}>· ${b.asof ? 'as of ' + esc(b.asof) : 'no statement yet'}</span>` : ''}</span><b style="font-weight:600">${cInr(b.cl)}</b></div>`).join('')}</div>`).join('') || '<p class="muted small">No bank balances entered yet.</p>'}</div></div>
      <div class="panel"><div class="cv-h"><h2>Money in and out</h2><span class="muted small">last 12 months, from the registers</span></div>
        ${barSvg(flow.map((x) => cMon(x.m)), [{ name: 'Money in', color: '#117A65', data: flow.map((x) => x.in) }, { name: 'Money out', color: '#B42318', data: flow.map((x) => -x.out) }], { h: 240 })}</div>
      <div class="two">
        <div class="panel"><div class="cv-h"><h2>Collections by head</h2><span class="muted small">${esc(PL[p])}</span></div>
          <div class="table-wrap"><table><tr><th>Head</th><th class="num">Receipts</th><th class="num">Amount</th></tr>
          ${heads.map(([l, x]) => `<tr><td>${esc(l)}</td><td class="num">${cCnt(x.n)}</td><td class="num">${cInr(x[p] || 0)}</td></tr>`).join('')}
          <tr><td>TDS paid by buyers (counted as received)</td><td class="num">${cCnt(TP.n)}</td><td class="num">${cInr(TP[p] || 0)}</td></tr>
          <tr><td>Less: refunds on cancelled flats</td><td class="num">${cCnt(REF.n)}</td><td class="num bad-t">−${cInr(REF[p] || 0)}</td></tr>
          <tr class="tot"><td><b>Net collections</b></td><td></td><td class="num"><b>${cInr(net)}</b></td></tr>
          <tr class="dim"><td>From earlier buyers of a flat</td><td class="num">${cCnt(C.other.n)}</td><td class="num">${cInr(C.other[p] || 0)}</td></tr></table></div></div>
        <div class="panel"><div class="cv-h"><h2>Payments by head</h2><a class="small" href="#/reg-payments">Payments Out →</a></div>
          <div class="cv-age">${pays.slice(0, 10).filter(([, x]) => x[p]).map(([k, x]) => `<a href="#/reg-payments"><span title="${esc(k)}">${esc(k)}</span><div class="cv-bar"><i style="width:${(((x[p] || 0) / maxPay) * 100).toFixed(1)}%;background:#B7791F"></i></div><b>${cInr(x[p])}</b></a>`).join('') || '<p class="muted small">No payments in this period.</p>'}</div>
          ${pays.length > 10 ? `<p class="small muted" style="margin:8px 0 0">Top 10 of ${pays.length} heads. All of them are in Reports &amp; Tally.</p>` : ''}</div>
      </div>
      <div class="panel"><div class="cv-h"><h2>Needs attention</h2><a class="small" href="#/acctodo">Today’s list →</a></div>
        ${att.length ? `<ul class="mg-att">${att.map(([tn, text, link]) => `<li class="${tn}"><a href="${esc(link)}"><span class="dot"></span><span>${esc(text)}</span><b>→</b></a></li>`).join('')}</ul>` : '<div class="mg-clear">✓ All clear. The registers check out.</div>'}</div>`;
    document.querySelectorAll('[data-ap]').forEach((b) => (b.onclick = () => { adPeriod = b.dataset.ap; accdash(); }));
    $('#adRe').onclick = () => accdash(true);
  }

  // ---------- CA / Tax (inside the ERP; the figures and the click-through lists are page-ca.js, unchanged) ----------
  const loadScript = (src) => new Promise((ok, no) => { if (document.querySelector(`script[data-src="${src}"]`)) return ok(); const e = document.createElement('script'); e.src = src; e.dataset.src = src; e.onload = ok; e.onerror = () => no(new Error('Could not load ' + src)); document.head.appendChild(e); });
  async function caPage() {
    const body = await (await fetch('/ca-body.html', { cache: 'no-store' })).text();
    const SECS = [['#gst', 'GST'], ['#tdsp', 'TDS payable'], ['#rera', 'RERA'], ['#cash', 'Cash flow'], ['#comp', 'Compliance'], ['#ctds', 'Customer TDS'], ['#nonrev', 'Non-revenue receipts'], ['#filed', 'Filed returns']];
    $('#page').innerHTML = `<div class="page-head ca-head"><div><h1>CA / Tax</h1><div class="ca-meta"><span class="dot"></span><span id="asof"></span><span id="live">Loading…</span><span id="user" hidden></span></div></div>
        <div class="actions" style="margin:0;align-items:center"><label class="small" style="margin:0;display:flex;gap:6px;align-items:center">Period <select id="per" aria-label="Period" style="width:auto"></select></label><button class="ghost small" id="reload" type="button" hidden>Refresh</button></div></div>
      <div class="ca-scope"><nav class="ca-nav" aria-label="Sections">${SECS.map(([id, l], i) => `<button type="button" data-sec="${id}" class="${i ? '' : 'on'}">${l}</button>`).join('')}</nav>${body}</div>`;
    await loadScript('/drill.js'); await loadScript('/page-ca.js'); await loadScript('/rera-filing.js');
    window.CAPage(); window.ReraFiling(document.getElementById('reraFiling'));
    filedReturns();
  }
  // Filed returns (Rafi Sir, 5 Dec 2026): copies of the filed ITRs, GST and TDS returns of the company whose books are open
  async function filedReturns() {
    const el = document.getElementById('filedList'); if (!el) return;
    let d; try { d = await api('/api/custdocs?tax=1'); } catch (e) { el.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
    const by = {}; for (const r of d.rows) (by[r.title || 'Other'] ||= []).push(r);
    el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><p class="sub" style="margin:0">${esc(d.company)}: income tax returns, GST and TDS returns as filed, with their acknowledgements, kept in the ERP's Google Drive.</p>
        ${d.canAdd ? '<button type="button" id="filedUp">+ Upload a filed return</button>' : ''}</div>
      ${d.rows.length ? Object.entries(by).map(([y, rs]) => `<h3 style="margin:14px 0 6px">${esc(y)}</h3><div class="tbl"><table><tr><th>Return</th><th>File</th><th>Uploaded</th><th></th></tr>
        ${rs.map((r) => `<tr><td>${esc(r.kind)}</td><td><a href="#" data-open="${r.id}" data-n="${esc(r.file_name)}">${esc(r.file_name)}</a> <span class="muted small">${(Number(r.size) / 1048576).toFixed(1)} MB</span></td><td>${esc(r.by_name || '')} · ${fmtD(String(r.created_at).slice(0, 10))}</td>
          <td>${d.canRemove ? `<button type="button" class="ghost small" data-rm="${r.id}">Remove</button>` : ''}</td></tr>`).join('')}</table></div>`).join('')
        : '<p class="muted">No filed returns uploaded yet.</p>'}`;
    el.querySelectorAll('[data-open]').forEach((x) => (x.onclick = (e) => { e.preventDefault(); openDoc(+x.dataset.open, x.dataset.n); }));
    el.querySelectorAll('[data-rm]').forEach((x) => (x.onclick = async () => { const reason = prompt('Why is this copy removed?'); if (!reason) return; try { await api('/api/custdocs', { action: 'remove', docId: +x.dataset.rm, reason }); filedReturns(); } catch (e) { alert(e.message); } }));
    if ($('#filedUp')) $('#filedUp').onclick = () => uploadDoc('tax', 0, d.company, filedReturns);
  }

  // Management dashboard, Today: a table of wings side by side (Wing A vs Wing B, Inventory)
  function mgTable(title, T, first) {
    const crs = (v) => { const a = Math.abs(v); return a >= 1e7 ? `₹${(v / 1e7).toFixed(2)} Cr` : a >= 1e5 ? `₹${(v / 1e5).toFixed(2)} L` : inr(v); };
    return `<section class="mpanel"><h2>${esc(title)}</h2><div class="table-wrap"><table class="mg-tbl"><tr><th>${esc(first)}</th>${T.names.map((w) => `<th class="num">${first ? esc(w) : 'Wing ' + esc(w)}</th>`).join('')}<th class="num">${first ? 'Units' : 'Total'}</th></tr>
      ${T.rows.map((r) => `<tr><td>${esc(r.label)}</td>${r.wings.map((v) => `<td class="num">${r.money ? crs(v) : Number(v).toLocaleString('en-IN')}</td>`).join('')}<td class="num"><b>${r.money ? crs(r.total) : Number(r.total).toLocaleString('en-IN')}</b></td></tr>`).join('')}</table></div></section>`;
  }
  // the last 30 days of collections from buyers, one bar a day
  function mgChart(rows) {
    const max = Math.max(1, ...rows.map((r) => r.amt)), W = 400, H = 150, bw = W / rows.length, L = rows.length - 1;
    const step = max >= 1e7 ? 1e7 / 4 : max >= 4e6 ? 1e6 : max >= 1e6 ? 5e5 : max >= 2e5 ? 1e5 : Math.max(1e4, Math.ceil(max / 4 / 1e4) * 1e4);
    const top = Math.ceil(max / step) * step, y = (v) => H - (v / top) * H;
    const lab = (v) => (v >= 1e7 ? `₹${(v / 1e7).toFixed(2)} Cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(0)} L` : inr(v));
    const ticks = []; for (let v = 0; v <= top + 1; v += step) ticks.push(v);
    const tot = rows.reduce((a, r) => a + r.amt, 0);
    return `<figure class="mg-chart"><figcaption class="small muted">Collections from buyers, last 30 days · ${esc(fmtD(rows[0].d))} to ${esc(fmtD(rows[rows.length - 1].d))}</figcaption>
      <svg viewBox="-62 -8 ${W + 70} ${H + 28}" role="img" aria-label="Daily collections, last 30 days, total ${esc(inr(tot))}">
        ${ticks.map((v) => `<line x1="0" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line, #E4E7EC)"/><text x="-6" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="#5E6A72">${lab(v)}</text>`).join('')}
        ${rows.map((r, i) => (r.amt ? `<rect x="${i * bw + bw * 0.18}" y="${y(r.amt)}" width="${bw * 0.64}" height="${H - y(r.amt)}" rx="2" fill="#117A65"><title>${esc(fmtD(r.d))}: ${esc(inr(r.amt))}</title></rect>` : '')).join('')}
        ${rows.map((r, i) => ((L - i) % 7 === 0 ? `<text x="${i * bw + bw / 2}" y="${H + 20}" text-anchor="${i === L ? 'end' : 'middle'}" font-size="12" fill="#5E6A72">${esc(fmtD(r.d).replace(/ \d{4}$/, ''))}</text>` : '')).join('')}
      </svg></figure>`;
  }
  async function mgmt() {
    const pq = proj ? `?project=${proj}` : '';
    $('#page').innerHTML = heroHtml('Management', 'Management dashboard', 'Working out today’s figures…', ['#/home', 'Home']);
    const d = await api('/api/mgmt' + pq);
    const tone = (t) => (t === 'bad' ? 'bad' : t === 'warn' ? 'warn' : t === 'good' ? 'good' : '');
    const href = (h) => esc(h || '#/mgmt');
    const card = (t) => `<article class="mg-card ${tone(t.tone)}">
        <a class="mg-top" href="${href(t.link)}"><span class="mg-t">${esc(t.title)}</span><span class="mg-v">${esc(t.value)}</span>${t.sub ? `<span class="mg-s">${esc(t.sub)}</span>` : ''}</a>
        ${(t.lines || []).length ? `<ul class="mg-l">${t.lines.map(([l, v, tn, h]) => `<li class="${tone(tn)}">${h ? `<a href="${href(h)}">${esc(l)}</a>` : `<span>${esc(l)}</span>`}<b>${esc(v)}</b></li>`).join('')}</ul>` : ''}
        ${t.list && t.list.rows.length ? `<div class="mg-h">${esc(t.list.h)}</div><ul class="mg-l">${t.list.rows.map(([l, v]) => `<li><span>${esc(l)}</span><b>${esc(v)}</b></li>`).join('')}</ul>` : ''}
        ${t.note ? `<p class="mg-n">${esc(t.note)}</p>` : ''}
        <a class="mg-go" href="${href(t.link)}">Open →</a></article>`;
    const at = new Date(d.generatedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
    // Today: six numbers and only what needs attention. Full report: every figure, for the monthly review.
    let view = store.get('erp_mg_view') === 'full' ? 'full' : 'today';
    const D = d.daily || { top: [], attention: [], limits: {} }, O = d.overview;
    // the same look as the Collections dashboard: a grid of figures, big coloured numbers, a short line under each
    const fig = (x) => `<a class="mfig ${tone(x.tone)}" href="${href(x.link)}"><span>${esc(x.title)}</span><b>${esc(x.value)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</a>`;
    const rfig = (t) => `<a class="mfig ${tone(t.tone)}" href="${href(t.link)}"><span>${esc(t.title)}</span><b>${esc(t.value)}</b>${t.sub ? `<small>${esc(t.sub)}</small>` : ''}
        ${(t.lines || []).length ? `<ul>${t.lines.slice(0, 5).map(([l, v, tn]) => `<li class="${tone(tn)}"><i>${esc(l)}</i><em>${esc(v)}</em></li>`).join('')}</ul>` : ''}</a>`;
    const att = D.attention.length
      ? `<ul class="mg-att">${D.attention.map((a) => `<li class="${tone(a.tone)}"><a href="${href(a.link)}"><span class="dot"></span><span>${esc(a.text)}</span><b>→</b></a></li>`).join('')}</ul>`
      : '<div class="mg-clear">✓ All clear. Nothing needs your attention today.</div>';
    $('#page').innerHTML = `<div class="hero mg-hero"><div class="hero-in"><a class="back" href="#/home">← Home</a><span class="eyebrow">${esc(d.project ? d.project.name : '')} · ${esc(fmtD(d.today))}</span>
        <h1>Management dashboard</h1>
        <div class="mg-sync"><span class="dot"></span><span>Figures as of ${at} today, live from the ERP</span><span class="mg-act"><button class="mg-btn" id="mgSum" title="The daily message to Admin and Management">10 am message</button><button class="mg-btn" id="mgLim" title="When an item comes on the attention list">Alert limits</button><button class="mg-btn" id="mgRe">Refresh</button></span></div>
        <nav class="mg-tabs2" role="tablist">${[['today', 'Today'], ['full', 'Full report']].map(([k, l]) => `<button type="button" role="tab" data-mv="${k}" aria-selected="${k === view}">${l}</button>`).join('')}</nav></div></div>
      <div class="hm mg">
        <div data-mvp="today" ${view === 'today' ? '' : 'hidden'}>
          ${O ? `<div class="mfigs mfigs2 f5">${O.figures.map(fig).join('')}</div>
          <section class="mpanel"><div class="mp-head"><h2>Daily collections</h2><a class="btn ghost small" href="#/collections">Open collections</a></div>
            <div class="mfigs mfigs2 in">${O.collections.map(fig).join('')}</div>${mgChart(O.chart)}</section>
          ${mgTable(`${O.wings.names.map((w) => 'Wing ' + w).join(' vs ')}`, O.wings, '')}
          ${mgTable('Inventory', O.inventory, 'Status')}` : `<div class="mfigs">${D.top.map(fig).join('')}</div>`}
          <section class="mpanel"><h2>Needs your attention ${D.attention.length ? `<span class="mg-cnt">${D.attention.length}</span>` : ''}</h2>${att}</section>
        </div>
        <div data-mvp="full" ${view === 'full' ? '' : 'hidden'}>
          ${salesStrip(d.sales, { title: 'Sales: saleable flats, area sold and the average rate', link: '#/units' })}
          ${d.sections.map((s) => `<section class="mpanel"><h2>${esc(s.title)}</h2><div class="mfigs in">${s.tiles.map(rfig).join('')}</div></section>`).join('')}
        </div>
      </div>`;
    document.querySelectorAll('[data-mv]').forEach((b) => (b.onclick = () => { view = b.dataset.mv; store.set('erp_mg_view', view);
      document.querySelectorAll('[data-mv]').forEach((x) => x.setAttribute('aria-selected', x.dataset.mv === view));
      document.querySelectorAll('[data-mvp]').forEach((x) => (x.hidden = x.dataset.mvp !== view)); }));
    $('#mgRe').onclick = () => mgmt();
    $('#mgSum').onclick = async () => {
      const r = await api('/api/mgmt', { action: 'summary' }), S = r.settings, admin = me.role === 'admin';
      const who = (l) => l.map((p) => `${esc(p.name)} <span class="muted">(${p.email ? esc(p.email) : 'no email'}${p.phone ? ' · ' + esc(p.phone) : ''})</span>`).join('<br>') || '<span class="muted">nobody</span>';
      const dl = dialog(`<h2>10 am message</h2>
        <p class="muted small">Every day at 10 am to Admin and Management by email, and on WhatsApp once Click Connect is connected and the template below is set.${r.live ? '' : ' <b>Test version:</b> it goes only to the test email and test mobile in Letter settings.'}</p>
        <p class="small"><b>Goes to</b><br>${who(r.to)}</p>
        <p class="small"><b>Purchase approvals go to</b> (one-tap link by email, WhatsApp template below)<br>${who(r.approvers)}</p>
        <label>Today's message</label><pre style="white-space:pre-wrap;background:#F7F8F5;border:1px solid #DDE1DB;border-radius:8px;padding:12px;font:13px/1.45 inherit;max-height:320px;overflow:auto">${esc(r.summary.text)}</pre>
        ${admin ? `<div class="row"><div><label>WhatsApp template for the 10 am message (Click Connect ID, 5 values)</label><input name="summaryTemplate" value="${esc(S.summaryTemplate)}" placeholder="e.g. daily_summary_ab12"></div>
          <div><label>WhatsApp template for purchase approvals (Click Connect ID, 6 values)</label><input name="approvalTemplate" value="${esc(S.approvalTemplate)}" placeholder="e.g. purchase_approval_cd34"></div></div>
          <label>WhatsApp template for social media post approvals (Click Connect ID, 3 values: post, goes out, approval link)</label><input name="postTemplate" value="${esc(S.postTemplate || '')}" placeholder="e.g. post_approval_ef56">
          <label>WhatsApp template for the 6 pm daily report reminder to the Site Head (Click Connect ID, 2 values: day, link)</label><input name="dprTemplate" value="${esc(S.dprTemplate || '')}" placeholder="e.g. dpr_reminder_ab12">
          <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="summaryOff" ${S.summaryOff ? 'checked' : ''} style="width:auto"> Switch the 10 am message off</label>` : ''}
        <p><button type="button" class="ghost" id="sumSend">Send it now</button></p>`,
      async (x) => { if (admin) await api('/api/mgmt', { action: 'summary-settings', settings: { summaryTemplate: x.summaryTemplate, approvalTemplate: x.approvalTemplate, postTemplate: x.postTemplate, dprTemplate: x.dprTemplate, summaryOff: x.summaryOff === 'on' } }); toast('Saved.'); });
      if (!admin) $('[value=save]', dl).hidden = true;
      $('#sumSend', dl).onclick = async (e) => { e.target.disabled = true; try { const s2 = (await api('/api/mgmt', { action: 'summary-send' })).result;
        toast(s2.email && s2.email.sent ? `Sent to ${s2.email.to.join(', ')}.` : `Not emailed: ${(s2.email && s2.email.reason) || 'unknown'}`); } catch (er) { toast(er.message); } e.target.disabled = false; };
    };
    $('#mgLim').onclick = () => { const L = D.limits;
      const f = (k, label, unit) => `<div><label>${label}</label><input name="${k}" inputmode="decimal" value="${esc(L[k] ?? '')}"><span class="small muted">${unit}</span></div>`;
      dialog(`<h2>Alert limits</h2><p class="muted small">An item comes on "Needs your attention" only when it crosses these limits.</p>
        <div class="row">${f('approvalDays', 'Approval waiting more than', 'days')}${f('hindranceDays', 'Site hindrance open more than', 'days')}</div>
        <div class="row">${f('taxDays', 'Tax or compliance filing due within', 'days (overdue ones always show)')}${f('siteDelay', 'Tower behind the slab schedule by more than', 'days')}</div>
        <div class="row">${f('refundDays', 'Refund on a cancelled flat pending more than', 'days')}${f('tallyGap', 'Tally and CRM differ by more than', '₹')}</div>
        <div class="row">${f('brokenAmount', 'Broken promises to pay totalling at least', '₹')}<div></div></div>`,
      async (x) => { await api('/api/mgmt', { action: 'alerts', limits: x }); toast('Saved.'); mgmt(); }); };
  }

  async function dailyTodo(dept, dateArg) {
    const name = dept === 'crm' ? 'Sales & CRM' : 'Accounts';
    const date = dateArg || store.get('erp_todo_date_' + dept) || todayIso();
    const d = await api(`/api/tasks?dept=${dept}&date=${date}`);
    const isToday = d.date === d.today;
    // Team members open on their own list; the heads (who can run the audit) see the whole team's.
    // Two tabs for everyone (Rafi Sir, 1 Dec 2026): "Mine" is only what is given to me; "Mine + whole team" adds the lines
    // given to the whole team. The heads also get everyone's open lines and the done ones. "Team" is the department only.
    const tabs = [['mine', 'Mine'], ['team', 'Mine + whole team'], ...(d.can.run ? [['open', 'Everyone\'s open'], ['all', 'All, with done']] : [])];
    let f = store.get('erp_todo_f2_' + dept) || 'mine'; if (!tabs.some(([k]) => k === f)) f = 'mine';
    const inTeam = new Set(d.team.map((t) => t.id));
    const rows = d.rows.filter((r) => (f === 'mine' ? !r.done_at && r.assigned_to === d.me : f === 'team' ? !r.done_at && (r.assigned_to === d.me || !r.assigned_to)
      : f === 'open' ? !r.done_at && (!r.assigned_to || inTeam.has(r.assigned_to) || r.assigned_to === d.me) : true));
    const open = d.rows.filter((r) => !r.done_at), urgent = open.filter((r) => r.priority === 'high');
    const run = d.runs[0];
    const ago = (x) => { const k = Math.round((Date.parse(d.date) - Date.parse(x)) / 864e5); return k > 0 ? `open since ${fmtD(x)} (${k} day${k > 1 ? 's' : ''})` : ''; };
    const who = (r) => (d.can.edit && !r.done_at ? `<select class="asg small" data-id="${r.id}"><option value="">Whole team</option>${r.assigned_to && !d.team.some((t) => t.id === r.assigned_to) ? `<option value="${r.assigned_to}" selected>${esc(r.assigned_name || 'Someone else')}</option>` : ''}${d.team.map((t) => `<option value="${t.id}" ${t.id === r.assigned_to ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>` : r.assigned_name ? esc(r.assigned_name) : 'Whole team');
    const line = (r) => `<div class="td ${r.done_at ? 'done' : ''} ${r.priority === 'high' && !r.done_at ? 'hi' : ''}">
        <div class="td-tick">${d.can.edit ? `<input type="checkbox" class="tk" data-id="${r.id}" ${r.done_at ? 'checked' : ''} aria-label="Done">` : r.done_at ? '✓' : ''}</div>
        <div class="td-body"><div class="td-title">${r.link ? `<a href="${esc(r.link)}">${esc(r.title)}</a>` : esc(r.title)} ${r.priority === 'high' && !r.done_at ? '<span class="pill bad">Urgent</span>' : ''}</div>
          ${r.detail ? `<div class="small muted">${esc(r.detail)}</div>` : ''}
          <div class="td-meta small">${r.source === 'audit' ? '<span class="pill grey">9 am audit</span>' : `<span class="pill">Added by ${esc(r.created_name || '—')}${r.task_date !== d.date ? ' on ' + fmtD(r.task_date) : ''}</span>`}
            ${r.done_at ? `<span>${r.cleared ? 'Cleared by the audit' : 'Done by ' + esc(r.done_name || '—')} · ${fmtDate(r.done_at)}${r.done_note && !r.cleared ? ' · “' + esc(r.done_note) + '”' : ''}</span>` : `<span>${ago(r.since || r.task_date)}</span>`}
            ${r.source === 'own' && !r.done_at && d.can.edit && (r.created_by === d.me || d.can.run) ? `<button class="link rm" data-id="${r.id}">Remove</button>` : ''}</div></div>
        <div class="td-who small">${who(r)}${d.can.edit && !r.done_at ? `<input class="note small" data-id="${r.id}" placeholder="Note when ticking (optional)">` : ''}</div></div>`;
    $('#page').innerHTML = `<div class="page-head"><div><h1>${name} · Daily To-Do</h1>
        <p class="muted">${dept === 'accounts' ? 'Every morning at 9 am the ERP audits the books and lists what needs doing; the list is also emailed to the accounts mailbox.' : 'Every morning at 9 am the ERP lists today’s calls, approvals and letters, and what Accounts found that the CRM must fix.'} Tick each line when it is done. Your own tasks stay on the list until ticked; an audit line that is not fixed comes back the next morning.</p></div>
        <div class="actions">${isToday && (['admin', 'management'].includes(me.role) || (dept === 'crm' && me.role === 'head_crm') || (dept === 'accounts' && me.role === 'head_accounts')) ? `<button class="ghost" id="dayRepB">Today's 8 pm report</button>` : ''}${d.can.run && isToday ? '<button class="ghost" id="rerun">Run the audit again</button>' : ''}</div></div>
      <div class="kpis"><div class="kpi"><span>Open</span><b>${open.length}</b></div><div class="kpi"><span>Urgent</span><b class="${urgent.length ? 'bad-t' : ''}">${urgent.length}</b></div><div class="kpi"><span>Done</span><b class="good-t">${d.rows.length - open.length}</b></div>
        <div class="kpi"><span>Audit</span><b style="font-size:14px">${run ? `${new Date(run.run_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })} · ${run.found} found${run.error ? ' · error' : ''}` : isToday ? 'Runs at 9 am' : 'Did not run'}</b></div></div>
      <div class="panel"><div class="row" style="grid-template-columns:180px 1fr;align-items:end"><div><label>Day</label><input type="date" id="tdd" value="${esc(d.date)}" max="${esc(d.today)}"></div>
        <div class="tabs" style="margin:0">${tabs.map(([k, l]) => `<button class="tab ${k === f ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div></div>
        ${run && run.error ? `<p class="err">The audit could not finish: ${esc(run.error)}</p>` : ''}
        ${run && run.mail && dept === 'accounts' ? `<p class="small muted">Email: ${run.mail.sent ? 'sent to ' + esc((run.mail.to || []).join(', ')) + (run.mail.test ? ' (test address)' : '') : esc(run.mail.reason || 'not sent')}</p>` : ''}
        <div class="tdl">${rows.map(line).join('') || `<p class="muted">${f === 'open' ? 'Nothing open. Well done.' : 'Nothing here.'}</p>`}</div></div>
      ${d.can.edit && isToday ? `<form class="panel" id="addT"><h2>Add a task</h2><div class="row" style="grid-template-columns:2fr 1fr auto;align-items:end"><div><label>Task</label><input name="title" required maxlength="200" placeholder="e.g. Call the bank about the A-1203 cheque"></div>
        <div><label>For</label><select name="assignedTo"><option value="">Whole team</option>${d.team.map((t) => `<option value="${t.id}" ${t.id === d.me ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div><div><button>Add</button></div></div></form>` : ''}`;
    $('#tdd').onchange = (e) => { store.set('erp_todo_date_' + dept, e.target.value === d.today ? '' : e.target.value); dailyTodo(dept, e.target.value); };
    document.querySelectorAll('.tab[data-f]').forEach((b) => (b.onclick = () => { store.set('erp_todo_f2_' + dept, b.dataset.f); dailyTodo(dept, d.date); }));
    const act = async (body) => { try { await api('/api/tasks', body); dailyTodo(dept, d.date); } catch (x) { alert(x.message); } };
    // a link to a register with ?filter= or ?q= opens that register already filtered (the IDs in the line)
    document.querySelectorAll('.td-title a[href*="?"]').forEach((a) => (a.onclick = (e) => {
      const [h, qs] = a.getAttribute('href').split('?'); const p = new URLSearchParams(qs), reg = h.replace('#/reg-', '');
      if (!/^#\/reg-/.test(h)) return; e.preventDefault();
      const k = accKey(reg), cur = JSON.parse(store.get(k) || '{}');
      store.set(k, JSON.stringify({ ...cur, filter: p.get('filter') || '', q: p.get('q') || '', from: '', to: '', m: {}, by: '' }));
      location.hash = h;
    }));
    document.querySelectorAll('.tk').forEach((c) => (c.onchange = () => { const note = document.querySelector(`.note[data-id="${c.dataset.id}"]`); act(c.checked ? { action: 'done', id: +c.dataset.id, note: note ? note.value : '' } : { action: 'undo', id: +c.dataset.id }); }));
    document.querySelectorAll('.asg').forEach((s) => (s.onchange = () => act({ action: 'assign', id: +s.dataset.id, userId: s.value || null })));
    document.querySelectorAll('.rm').forEach((b) => (b.onclick = () => act({ action: 'remove', id: +b.dataset.id })));
    if ($('#dayRepB')) $('#dayRepB').onclick = () => dayReport(['admin', 'management'].includes(me.role) ? dept : dept).catch((e) => alert(e.message));
    if ($('#rerun')) $('#rerun').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Running…'; try { const r = await api('/api/tasks', { action: 'run', dept }); toast(`Audit done: ${r.found} found.`); dailyTodo(dept, d.date); } catch (x) { e.target.disabled = false; alert(x.message); } };
    if ($('#addT')) $('#addT').onsubmit = (e) => { e.preventDefault(); const x = Object.fromEntries(new FormData(e.target)); act({ action: 'add', dept, title: x.title, assignedTo: x.assignedTo || null }); };
  }

  async function accBalances(dateArg) {
    const date = dateArg || store.get('erp_bal_date') || todayIso();
    const d = await api('/api/accounts?view=balances&date=' + date);
    const row = (r, bold) => `<tr class="${bold ? 'tot' : ''}"><td>${bold ? `<b>${esc(r.grp)} – total</b>` : esc(r.bank)}</td><td class="small">${bold ? '' : esc(r.account_no || '')}</td><td class="num">${inr(r.opening)}${!bold && r.openingFrom ? `<div class="small muted" title="The balance the bank statement shows at the end of this day">bank, ${fmtD(r.openingFrom)}</div>` : ''}</td><td class="num">${inr(r.receipts)}</td><td class="num">${inr(r.payments)}</td><td class="num"><b>${inr(r.closing)}</b></td>
      <td class="num">${bold ? (r.perBank ? inr(r.perBank) : '') : d.can.enter ? `<input class="stated" data-b="${r.id}" value="${r.perBank == null ? '' : (Math.round(r.perBank * 100) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}" inputmode="decimal" style="width:140px;text-align:right">` : r.perBank == null ? '' : inr(r.perBank)}</td>
      <td class="num ${!bold && r.difference != null && Math.abs(r.difference) > 1 ? 'bad-t' : ''}">${bold || r.difference == null ? '' : inr(r.difference, 2)}</td><td class="num">${inr(r.bf)}</td></tr>`;
    const groups = [...new Set(d.rows.map((r) => r.grp))];
    $('#page').innerHTML = `<div class="page-head"><div><h1>Daily Bank Balance</h1><p class="muted">Every day, add one row per bank in Daily entries (date, bank, receipts, payments). The summary shows opening, receipts, payments and closing for the report date. Type the balance the bank shows in Balance per Bank: the Difference must be blank or zero. For banks read from their statement, Opening is the balance the statement shows at the end of the previous day; for the others, Opening = balance brought forward on ${fmtD(d.bfDate)} plus every entry before the report date.</p></div></div>
      <div class="panel"><div class="row" style="grid-template-columns:200px auto;align-items:end"><div><label>Report date</label><input type="date" id="bd" value="${esc(d.date)}"></div><div></div></div>
        <div class="table-wrap" style="margin-top:12px"><table><tr><th>Bank</th><th>A/c No.</th><th class="num">Opening</th><th class="num">Receipts</th><th class="num">Payments</th><th class="num">Closing</th><th class="num">Balance per Bank</th><th class="num">Difference</th><th class="num">B/F</th></tr>
          ${groups.map((g) => d.rows.filter((r) => r.grp === g).map((r) => row(r)).join('') + row(d.groups.find((x) => x.grp === g), true)).join('')}
          <tr class="tot"><td><b>Grand total</b></td><td></td><td class="num">${inr(d.groups.reduce((a, g) => a + g.opening, 0))}</td><td class="num">${inr(d.groups.reduce((a, g) => a + g.receipts, 0))}</td><td class="num">${inr(d.groups.reduce((a, g) => a + g.payments, 0))}</td><td class="num"><b>${inr(d.groups.reduce((a, g) => a + g.closing, 0))}</b></td><td></td><td></td><td class="num">${inr(d.groups.reduce((a, g) => a + g.bf, 0))}</td></tr></table></div></div>
      <div class="panel"><h2>Closing balances for ${fmtD(d.date)}</h2>${d.confirmed ? `<p><span class="pill good">confirmed</span> by ${esc(d.confirmed.by || '')}, ${new Date(d.confirmed.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}${d.confirmed.note ? ' · ' + esc(d.confirmed.note) : ''}</p>` : `<p class="small muted" style="margin:0 0 8px">Receipts and payments for each day are filled in from the bank statements read at 7 pm, with the balance each bank shows. Check that Closing agrees with Balance per Bank, then confirm.</p>`}
        ${d.can.enter ? `<div class="row" style="grid-template-columns:1fr auto;align-items:end"><div><label>Note (needed only if a bank does not agree)</label><input id="cfNote" maxlength="300"></div><button id="cfDay" class="${d.confirmed ? 'ghost' : ''}">${d.confirmed ? 'Confirm again' : 'Confirm the closing balances'}</button></div>` : ''}</div>
      <div class="panel"><div class="page-head" style="margin:0 0 8px"><h2 style="margin:0">Daily entries (latest 60)</h2>${d.can.enter ? '<button id="addEntry">Add a day\'s entry</button>' : ''}</div>
        <div class="table-wrap"><table><tr><th>Date</th><th>Bank</th><th class="num">Receipts</th><th class="num">Payments</th><th>Remarks</th><th>Entered by</th></tr>
        ${d.entries.map((e) => `<tr><td>${fmtD(e.entry_date)}</td><td>${esc(e.bank)}</td><td class="num">${e.receipts == null ? '' : inr(e.receipts)}</td><td class="num">${e.payments == null ? '' : inr(e.payments)}</td><td class="small">${esc(e.remarks || '')}</td><td class="small">${esc(e.entered_by || '')}</td></tr>`).join('')}</table></div>
        <div class="actions"><a class="btn ghost" href="#/reg-daily">All daily entries</a></div></div>`;
    $('#bd').onchange = (e) => { store.set('erp_bal_date', e.target.value); accBalances(e.target.value); };
    if ($('#cfDay')) $('#cfDay').onclick = async () => { try { await api('/api/accounts', { action: 'confirm-day', date: d.date, note: $('#cfNote').value }); toast('Closing balances confirmed.'); accBalances(d.date); } catch (e) { alert(e.message); } };
    // Balance per Bank reads with Indian commas (48,88,019); commas are stripped when it is saved
    document.querySelectorAll('input.stated').forEach((i) => (i.onblur = () => { const n = Number(String(i.value).replace(/[₹,\s]/g, '')); if (i.value.trim() && Number.isFinite(n)) i.value = n.toLocaleString('en-IN', { maximumFractionDigits: 2 }); }));
    document.querySelectorAll('input.stated').forEach((i) => (i.onchange = async () => { try { await api('/api/accounts', { action: 'stated', bankId: +i.dataset.b, date: d.date, balance: i.value }); accBalances(d.date); } catch (e) { alert(e.message); } }));
    if ($('#addEntry')) $('#addEntry').onclick = async () => {
      const L = (await api('/api/accounts?view=lists')).lists;
      dialog(`<h2>Daily entry</h2><div class="row"><div><label>Date</label><input type="date" name="entry_date" value="${esc(d.date)}" required></div><div><label>Bank</label><select name="bank" required><option value=""></option>${L.dailyBank.map((b) => `<option>${esc(b)}</option>`).join('')}</select></div></div>
        <div class="row"><div><label>Receipts (₹)</label><input name="receipts" inputmode="decimal"></div><div><label>Payments (₹)</label><input name="payments" inputmode="decimal"></div></div><label>Remarks</label><input name="remarks">`,
      async (x) => { await api('/api/accounts', { action: 'save', reg: 'daily', data: { ...x, entered_by: me.name } }); toast('Entry added.'); accBalances(d.date); });
    };
  }

  async function bankAuto(runId) {
    const [d, pd] = await Promise.all([api('/api/bank-auto'), api('/api/bank-auto?view=pdc')]);
    const run = runId ? (await api('/api/bank-auto?run=' + runId)).run : d.last;
    const S = d.settings || {};
    const ist = (t) => (t ? new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
    const trig = { schedule: 'automatic', drive: 'Run from Drive', upload: 'Uploaded', compare: 'Comparison' };
    const amt = (v) => (v == null || v === '' ? '' : inr(v));
    const dd = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? fmtD(v) : esc(v || ''));
    const list = (rows, empty) => rows && rows.length ? `<div class="table-wrap acc-grid"><table><tr><th>What</th><th>Bank</th><th>Date</th><th class="num">Amount</th><th>Bank description</th><th>Where</th><th>What to do</th></tr>
      ${rows.map((x) => `<tr><td><b>${esc(x.what)}</b></td><td>${esc(x.bank || '')}</td><td>${dd(x.date)}</td><td class="num">${amt(x.amount)}</td><td class="small">${esc(x.description || '')}</td><td class="small">${esc(x.where || '')}</td><td class="small">${esc(x.todo || '')}</td></tr>`).join('')}</table></div>` : `<p class="muted">${empty}</p>`;
    const cmp = run && run.trigger === 'compare';
    const head = run && cmp && run.ok ? `Comparison of the books with the bank statements, ${ist(run.run_at)}${run.by_name ? ' (' + esc(run.by_name) + ')' : ''}, for lines from ${fmtD(run.compare_from)}. Nothing was added or changed. <b>${run.differences.length}</b> differences below: lines on a statement that are not in the books, entries in the books that are not on the statement, and entries under the wrong bank.`
      : run ? (run.ok ? `Run ${ist(run.run_at)} (${esc(trig[run.trigger] || run.trigger)}${run.by_name ? ', ' + esc(run.by_name) : ''}). Added <b>${run.added.receipts || 0}</b> receipts and <b>${run.added.payments || 0}</b> payments (Source = Bank statement auto). ${run.updated ? run.updated + ' marked Bounced. ' : ''}${run.differences.length} differences below. Lines from ${fmtD(S.statement_start || '2026-10-01')} onwards are checked.`
      : `<span class="bad-t">Run ${ist(run.run_at)} failed: ${esc(run.error || '')}</span>`) : 'No run yet.';
    const pdcRows = pd.due || [];
    $('#page').innerHTML = `<div class="page-head"><div><h1>Bank Auto Check</h1><p class="muted">Bank statements matched to Receipts and Payments Out twice a day, at 2 pm and 7 pm (upload the morning statements to the Drive folder "Daily Bank Statements - upload here" by 1:45 pm, and the end-of-day statements by 6:30 pm; the 7 pm run adds only what is new). Lines missing from the ERP are added with Source "Bank statement auto" and the remark "Added from bank statement. Fill head and payee."; the Daily Bank Balance is filled from each statement's own totals, and the statement's closing balance goes into Balance per Bank. Nothing is ever deleted.</p></div>
        <div class="actions" style="margin:0">${d.can.enter ? `<label class="small" style="display:flex;align-items:center;gap:6px">from <input type="date" id="cmpFrom" value="2024-01-01"></label><button class="ghost" id="cmpDrive" ${d.google ? '' : 'disabled'} title="Checks every statement line from the date you give against Receipts and Payments Out, both ways. Nothing is added or changed.">Compare books with the statements</button><button id="runDrive" ${d.google ? '' : 'disabled'}>Run now from Drive</button><button class="ghost" id="upl">Upload statements (PDF or Excel)</button><input type="file" id="uplf" accept=".xlsx,.xls,.pdf" multiple hidden>` : ''}</div></div>
      ${runId ? `<p><a href="#/bankauto">← Latest run</a></p>` : ''}
      <div class="panel"><p style="margin:0">${head}</p></div>
      ${run && run.ok ? `<div class="panel"><h2>Statements</h2><div class="table-wrap acc-grid"><table><tr><th>Bank</th><th>File</th><th>Statement from</th><th>Statement up to</th><th class="num">Lines checked</th><th class="num">${cmp ? 'Money in not in books' : 'Receipts added'}</th><th class="num">${cmp ? 'Money out not in books' : 'Payments added'}</th><th class="num">${cmp ? '' : 'Marked bounced'}</th><th class="num">Closing per statement</th><th>Note</th></tr>
          ${run.banks.map((b) => `<tr><td><b>${esc(b.bank)}</b></td><td class="small">${esc(b.file)}</td><td>${fmtD(b.from)}</td><td>${fmtD(b.to)}</td><td class="num">${b.lines}</td><td class="num">${b.receiptsAdded}</td><td class="num">${b.paymentsAdded}</td><td class="num">${b.rowsUpdated || ''}</td><td class="num">${amt(b.closing)}</td><td class="small">${esc(b.note || '')}</td></tr>`).join('')}</table></div>
          ${run.files.filter((f) => f.error || f.skipped || f.undated).map((f) => `<p class="small ${f.error ? 'bad-t' : 'muted'}">${esc(f.file)}: ${esc(f.error || f.skipped || `${f.undated} lines had "########" instead of a date; they were dated from the description or the line above.`)}</p>`).join('')}</div>
        ${run.differences.length > 10 ? (() => { const g = {}; for (const x of run.differences) { const k = x.what + '|' + (x.bank || ''); const o = (g[k] ||= { what: x.what, bank: x.bank || '', n: 0, amt: 0 }); o.n++; o.amt += Number(x.amount) || 0; }
          const rows = Object.values(g).sort((a, b) => a.bank.localeCompare(b.bank) || b.amt - a.amt);
          return `<div class="panel"><h2>Summary by bank</h2><div class="table-wrap"><table><tr><th>Bank</th><th>What</th><th class="num">Lines</th><th class="num">Amount</th></tr>${rows.map((r) => `<tr><td>${esc(r.bank)}</td><td>${esc(r.what)}</td><td class="num">${r.n}</td><td class="num">${inr(r.amt)}</td></tr>`).join('')}</table></div></div>`; })() : ''}
        <div class="panel"><h2>Differences (${run.differences.length})</h2>${list(run.differences, 'None: every statement line from the start date is in the ERP, and every ERP entry is on its statement.')}</div>
        ${cmp ? '' : `<div class="panel"><h2>New bank receipts the team must tag (${run.tagging.length})</h2><p class="small muted">Receipts added from the statement where the flat could not be filled. Open Receipts (bank), find the Receipt ID and fill Cash Flow Head, Payment Head, Unit and Payer.</p>${list(run.tagging, 'Nothing to tag.')}</div>`}
        ${!cmp && run.added_rows && run.added_rows.length ? `<details class="panel"><summary><b>${cmp ? 'Statement lines not in the books' : 'Rows added in this run'} (${run.added_rows.length})</b></summary><div class="table-wrap acc-grid"><table><tr><th>ID</th><th>Register</th><th>Bank</th><th>Date</th><th class="num">Amount</th><th>Unit</th><th>Description</th></tr>
          ${run.added_rows.map((r) => `<tr><td>${esc(r.ref)}</td><td>${r.side === 'receipt' ? 'Receipts' : 'Payments Out'}</td><td>${esc(r.bank)}</td><td>${fmtD(r.date)}</td><td class="num">${inr(r.amount)}</td><td>${esc(r.unit || '')}</td><td class="small">${esc(r.description)}</td></tr>`).join('')}</table></div></details>` : ''}` : ''}
      <div class="two"><div class="panel"><h2>Runs</h2><div class="table-wrap"><table><tr><th>Run (IST)</th><th>How</th><th class="num">Receipts added</th><th class="num">Payments added</th><th class="num">Differences</th></tr>
          ${d.runs.map((r) => `<tr class="click" data-run="${r.id}"><td>${ist(r.run_at)}</td><td class="small">${esc(trig[r.trigger] || r.trigger)}${r.by_name ? ' · ' + esc(r.by_name) : ''}</td>${r.ok ? `<td class="num">${r.added.receipts || 0}</td><td class="num">${r.added.payments || 0}</td><td class="num">${r.n_diff}</td>` : `<td colspan="3" class="bad-t small">${esc(r.error || 'Failed')}</td>`}</tr>`).join('') || '<tr><td colspan="5" class="muted">No runs yet.</td></tr>'}</table></div></div>
        <div class="panel"><h2>PDC reminder emails</h2><p class="small muted">Every morning at about 9:20 am: an email for each cheque due in 2 days (48-hour reminder) and in 1 day (24-hour reminder), to ${esc(S.pdc_to || '')}${S.pdc_cc ? ', copy to ' + esc(S.pdc_cc) : ''}. The date sent is written on the PDC row. ${pd.test ? `<b>Test version: the emails go only to the test address${pd.to.length ? ' (' + esc(pd.to.join(', ')) + ')' : ''}.</b>` : ''}</p>
          ${!pd.mail ? '<p class="bad-t small">Email is not set up yet (SMTP app password), so reminders cannot be sent.</p>' : ''}
          <div class="table-wrap"><table><tr><th>Reminder</th><th>Cheque issued to</th><th class="num">Amount</th><th>Due</th></tr>${pdcRows.map((x) => `<tr><td>${x.kind === '48h' ? '48-hour' : '24-hour'}</td><td>${esc(x.issued_to)}</td><td class="num">${inr(x.amount)}</td><td>${fmtD(x.due_date)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No reminder due today.</td></tr>'}</table></div>
          ${d.can.manage && pdcRows.length && pd.mail ? '<div class="actions"><button class="ghost" id="pdcSend">Send today\'s reminders now</button></div>' : ''}</div></div>
      ${d.can.manage ? `<details class="panel"><summary><b>Settings</b></summary><form id="bas">
        <div class="row"><div><label>Check statement lines from</label><input type="date" name="statement_start" value="${esc(S.statement_start || '')}"></div><div><label>PDC reminders to</label><input name="pdc_to" value="${esc(S.pdc_to || '')}"></div></div>
        <div class="row"><div><label>Drive folders read (links or IDs, comma between)</label><input name="statement_folders" value="${esc(S.statement_folders || '')}"></div><div><label>PDC reminders copy to</label><input name="pdc_cc" value="${esc(S.pdc_cc || '')}"></div></div>
        <p class="small muted">Each folder must be shared with ${esc(d.serviceEmail || 'the ERP\'s Google account')} as Viewer. The newest file for each bank is read (one level of sub-folders too). The bank is told from the file name: 8650, Misc / 9046, 0700 / 100%, 0131 / GST, 0111 / SDR, 0501 / 30%, 0800 / 70%.</p>
        <div class="actions"><button>Save settings</button></div></form></details>` : ''}`;
    document.querySelectorAll('tr[data-run]').forEach((tr) => (tr.onclick = () => go('#/bankauto/' + tr.dataset.run)));
    const busy = (b, on) => { if (b) { b.disabled = on; b.textContent = on ? 'Working…' : b.dataset.l || b.textContent; } };
    const done = (r) => { toast(`Added ${r.added.receipts} receipts and ${r.added.payments} payments; ${r.differences.length} differences.`); go('#/bankauto'); };
    if ($('#cmpDrive')) { const b = $('#cmpDrive'); b.dataset.l = b.textContent; b.onclick = async () => {
      busy(b, true);
      try { const r = await api('/api/bank-auto', { action: 'compare', from: $('#cmpFrom') ? $('#cmpFrom').value : '2024-01-01' }); toast(`Compared: ${r.differences.length} differences.`); go('#/bankauto/' + r.id); } catch (e) { alert(e.message); busy(b, false); } }; }
    if ($('#runDrive')) { const b = $('#runDrive'); b.dataset.l = b.textContent; b.onclick = async () => { busy(b, true); try { done(await api('/api/bank-auto', { action: 'drive' })); } catch (e) { alert(e.message); busy(b, false); } }; }
    if ($('#upl')) {
      const b = $('#upl'); b.dataset.l = b.textContent;
      b.onclick = () => $('#uplf').click();
      $('#uplf').onchange = async (ev) => {
        const fl = [...ev.target.files]; if (!fl.length) return;
        if (fl.reduce((a, f) => a + f.size, 0) > 3e6) return alert('Upload at most 3 MB at a time (upload the statements a few at a time).');
        busy(b, true);
        try {
          const files = await Promise.all(fl.map((f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res({ name: f.name, data: String(r.result).split(',')[1] }); r.onerror = rej; r.readAsDataURL(f); })));
          done(await api('/api/bank-auto', { action: 'upload', files }));
        } catch (e) { alert(e.message); busy(b, false); }
      };
    }
    if ($('#pdcSend')) $('#pdcSend').onclick = async () => { try { const r = await api('/api/bank-auto', { action: 'pdc-send' }); toast(r.reason || `Sent ${r.sent.length} reminder${r.sent.length === 1 ? '' : 's'}.`); bankAuto(); } catch (e) { alert(e.message); } };
    if ($('#bas')) $('#bas').onsubmit = async (ev) => { ev.preventDefault(); try { await api('/api/bank-auto', { action: 'settings', ...Object.fromEntries(new FormData(ev.target)) }); toast('Settings saved.'); bankAuto(); } catch (e) { showErr(ev.target, e); } };
  }


  // ---- Bills & vendor ledger (Mrunali, 5 Dec 2026): every vendor bill with its GST split and TDS, the payments and
  // debit / credit notes against it, and what is outstanding; a vendor's whole ledger; payments still to tie to a bill
  // ---------- Inter-company transfers (Rafi Sir, 8 Dec 2026): Prime Realtors, Dream India Builders, Dream India Apex and the
  // other group companies; from the bank registers of each company's books, so it is as fresh as the day's statements ----------
  let icPair = null, icSide = 0, icView = 'ledger';
  async function icPage(refresh) {
    $('#page').innerHTML = '<p class="muted">Working out the transfers…</p>';
    const M = await api('/api/intercompany' + (refresh === true ? '?refresh=1' : ''));
    const amt = (v) => (Math.abs(v) < 0.5 ? '—' : inr(v));
    const C = M.companies, nm = (k) => C[k].short;
    const BK = { signature: 'Prime (Dream Signature)', aspire: 'DIB (Dream Aspire)', legacy: 'DIB (Dream Legacy)' };
    if (!icPair || !M.pairs.some((p) => p.key === icPair)) icPair = M.pairs[0].key;
    const P = M.pairs.find((p) => p.key === icPair); if (icSide >= P.sides.length) icSide = 0;
    const poss = (n) => (/s$/i.test(n) ? n + "'" : n + "'s");
    const owes = (p, s) => (Math.abs(s.balance) < 1 ? 'Square' : s.balance > 0 ? `${nm(p.b)} owes ${nm(p.a)}` : `${nm(p.a)} owes ${nm(p.b)}`);
    const card = (p) => { const s = p.sides[0] || { sent: 0, back: 0, balance: 0, n: 0, books: '' };
      return `<div role="button" tabindex="0" class="panel ic-card ${p.key === icPair ? 'on' : ''}" data-icp="${esc(p.key)}" style="text-align:left;cursor:pointer;margin:0;border:${p.key === icPair ? '2px solid var(--accent, #1d4ed8)' : '1px solid var(--line, #ddd)'}">
        <div class="muted small">${esc(nm(p.a))} ↔ ${esc(nm(p.b))}${p.sides.length > 1 ? '' : ` · per ${esc(poss(s.books || C[p.a].name))} books`}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;margin-top:6px">
          <span class="small">${esc(nm(p.a))} → ${esc(nm(p.b))}</span><b class="num">${amt(s.sent)}</b>
          <span class="small">${esc(nm(p.b))} → ${esc(nm(p.a))} (returned)</span><b class="num">${amt(s.back)}</b>
          <span class="small">Balance</span><b class="num" style="color:${Math.abs(s.balance) < 1 ? 'inherit' : '#B42318'}">${amt(Math.abs(s.balance))}</b></div>
        <div class="small muted" style="margin-top:4px">${esc(owes(p, s))}${p.recon && Math.abs(p.recon.diff) >= 1 ? ` · the two books differ by ${esc(cInr(Math.abs(p.recon.diff)))}` : ''}</div></div>`; };
    const main = M.pairs.filter((p) => p.main), other = M.pairs.filter((p) => !p.main);
    $('#page').innerHTML = `<div class="page-head"><div><h1>Inter-company transfers</h1><p class="muted">Money between the group's companies, from each company's bank registers (Receipts and Payments Out), so it moves with every day's bank statements. A row counts when its head, payee or the bank narration names the other company. Bank registers up to: ${Object.entries(M.upto).map(([b, d]) => `${esc(BK[b] || b)} ${fmtD(d)}`).join(' · ')}.</p></div>
      <div class="actions"><button class="ghost" id="icXl">Download Excel</button><button class="ghost" id="icRe">Refresh</button></div></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px">${main.map(card).join('')}</div>
      ${other.length ? `<h3 style="margin:16px 0 6px">Other group companies</h3><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px">${other.map(card).join('')}</div>` : ''}
      <div id="icBody" style="margin-top:14px"></div>`;
    document.querySelectorAll('[data-icp]').forEach((b) => { b.onclick = () => { icPair = b.dataset.icp; icSide = 0; icPage(); }; b.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.onclick(); } }; });
    $('#icRe').onclick = () => icPage(true);
    $('#icXl').onclick = () => { location.href = '/api/intercompany?xlsx=1'; };
    const S = P.sides[icSide];
    const body = $('#icBody');
    if (!S) { body.innerHTML = '<div class="panel"><p class="muted">No transfers between these two in the registers.</p></div>'; return; }
    const A = nm(P.a), B = nm(P.b);
    const recon = P.recon ? `<div class="panel" style="margin-bottom:10px"><b>Both companies' books</b>
        <div class="table-wrap" style="margin-top:6px"><table><tr><th>As per the books of</th><th class="num">${esc(A)} → ${esc(B)}</th><th class="num">${esc(B)} → ${esc(A)}</th><th class="num">Balance</th><th class="num">Entries</th></tr>
        ${P.sides.map((s) => `<tr><td>${esc(s.books)}</td><td class="num">${amt(s.sent)}</td><td class="num">${amt(s.back)}</td><td class="num"><b>${amt(s.balance)}</b></td><td class="num">${s.n}</td></tr>`).join('')}</table></div>
        <p class="small muted" style="margin:6px 0 0">${P.recon.matched} transfer${P.recon.matched === 1 ? '' : 's'} are in both books (same amount, within 5 days). Only in ${esc(poss(P.sides[0].books))} books: ${P.recon.onlyA} (${esc(cInr(P.recon.onlyAAmt))}). Only in ${esc(poss((P.sides[1] || {}).books || ''))} books: ${P.recon.onlyB} (${esc(cInr(P.recon.onlyBAmt))}). The rows marked "not in the other books" below are the ones to look at.</p></div>` : '';
    const views = [['ledger', 'Ledger'], ['fy', 'By year'], ['month', 'By month']];
    body.innerHTML = `${recon}<div class="panel"><div class="row" style="align-items:end">
        ${P.sides.length > 1 ? `<div><label>As per the books of</label><select id="icSd">${P.sides.map((s, i) => `<option value="${i}" ${i === icSide ? 'selected' : ''}>${esc(s.books)}</option>`).join('')}</select></div>` : `<div><label>As per the books of</label><div>${esc(S.books)}</div></div>`}
        <div><label>Show</label><div class="chips">${views.map(([k, l]) => `<button class="chip ${k === icView ? 'on' : ''}" data-icv="${k}">${l}</button>`).join('')}</div></div>
        ${icView === 'ledger' ? `<div><label>Search</label><input id="icQ" placeholder="narration, head, amount"></div>` : ''}</div>
        <div class="kpis" style="margin-top:10px">${kpi(amt(S.sent), `${A} → ${B}`)}${kpi(amt(S.back), `${B} → ${A} (returned)`)}${kpi(amt(Math.abs(S.balance)), owes(P, S), Math.abs(S.balance) >= 1 ? 'warn' : '')}${kpi(String(S.n), 'entries')}</div>
        ${Object.keys(S.byKind || {}).length > 1 ? `<p class="small muted">Of what ${esc(poss(S.books === C[P.a].name ? A : B))} books show going out: ${Object.entries(S.byKind).map(([k, v]) => `${esc(k.toLowerCase())} ${esc(cInr(v))}`).join(', ')}.</p>` : ''}
        <div class="table-wrap" id="icT" style="margin-top:10px"></div></div>`;
    if ($('#icSd')) $('#icSd').onchange = (e) => { icSide = +e.target.value; icPage(); };
    document.querySelectorAll('[data-icv]').forEach((b) => (b.onclick = () => { icView = b.dataset.icv; icPage(); }));
    const grp = (rows, lab) => `<table><tr><th>${lab}</th><th class="num">${esc(A)} → ${esc(B)}</th><th class="num">${esc(B)} → ${esc(A)}</th><th class="num">Net</th><th class="num">Balance</th><th class="num">Entries</th></tr>
      ${rows.map((g) => `<tr><td>${esc(g.key)}</td><td class="num">${amt(g.sent)}</td><td class="num">${amt(g.back)}</td><td class="num">${amt(g.net)}</td><td class="num"><b>${amt(g.balance)}</b></td><td class="num">${g.n}</td></tr>`).join('')}</table>`;
    if (icView === 'fy') { $('#icT').innerHTML = grp(S.byFy, 'Financial year'); return; }
    if (icView === 'month') { $('#icT').innerHTML = grp(S.byMonth.map((g) => ({ ...g, key: new Date(g.key + '-01').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) })), 'Month'); return; }
    const draw = () => {
      const q = ($('#icQ').value || '').trim().toLowerCase();
      const rows = S.ledger.filter((x) => !q || `${x.ref} ${x.bank} ${x.description} ${x.head} ${x.party} ${x.amount}`.toLowerCase().includes(q)).slice().reverse();
      $('#icT').innerHTML = rows.length ? `<table><tr><th>Date</th><th>Ref</th><th>Bank</th><th>Narration</th><th>Head</th><th class="num">${esc(A)} → ${esc(B)}</th><th class="num">${esc(B)} → ${esc(A)}</th><th class="num">Balance</th>${P.recon ? '<th></th>' : ''}</tr>
        ${rows.slice(0, 600).map((x) => `<tr><td>${fmtD(x.date)}</td><td>${esc(x.ref)}</td><td class="small">${esc(x.bank)}</td><td class="small">${esc(x.description).slice(0, 90)}${x.kind === 'Paid on its behalf' && x.sent ? ' <span class="pill grey">paid on its behalf</span>' : ''}</td><td class="small">${esc(x.head)}${x.party && x.party !== x.head ? `<br><span class="muted">${esc(x.party)}</span>` : ''}</td>
          <td class="num">${amt(x.sent)}</td><td class="num">${amt(x.back)}</td><td class="num"><b>${amt(x.balance)}</b></td>${P.recon ? `<td>${x.matched ? '' : '<span class="pill warn">not in the other books</span>'}</td>` : ''}</tr>`).join('')}</table>
        ${rows.length > 600 ? `<p class="muted">Showing the latest 600 of ${rows.length}: search to narrow, or download the Excel.</p>` : ''}` : '<p class="muted">No entry matches.</p>';
    };
    $('#icQ').oninput = draw; draw();
  }

  async function billsPage() {
    const tab = store.get('erp_bills_tab') || 'bills';
    const d = await api('/api/bills?list=1');
    const T = d.totals, ed = d.can.edit;
    const q0 = store.get('erp_bills_q') || '', st0 = store.get('erp_bills_st') || 'open';
    const tabs = [['bills', `Bills (${T.bills})`], ['vendors', `Vendors (${d.vendors.length})`], ['tolink', 'Payments to link']];
    const amt = (v) => (Math.abs(v) < 0.5 ? '—' : inr(v));
    const stPill = (s) => `<span class="pill ${s === 'Settled' ? 'good' : s === 'Not paid' ? 'bad' : s === 'Part paid' ? 'warn' : 'grey'}">${esc(s)}</span>`;
    $('#page').innerHTML = `<div class="page-head"><div><h1>Bills & vendor ledger</h1><p class="muted">Every vendor bill (from Tally, and bills added here) with the payments made against it, the debit / credit notes adjusted, and what is still outstanding. Outstanding = total − TDS − payments − notes.</p></div>
      <div class="actions">${ed ? '<button id="blAdd">+ Add a bill</button><button class="ghost" id="blMatch">Link payments to bills</button>' : ''}</div></div>
      <div class="panel"><div class="kpis">${kpi(String(T.bills), 'bills')}${kpi(inr(T.total), 'billed (with GST)')}${kpi(inr(T.tds), 'TDS deducted')}${kpi(inr(T.paid), 'paid against bills')}${kpi(inr(T.notes), 'debit / credit notes')}${kpi(inr(T.outstanding), 'outstanding', T.outstanding > 0 ? 'warn' : '')}</div></div>
      <div class="chips" style="margin:10px 0">${tabs.map(([k, l]) => `<button class="chip ${k === tab ? 'on' : ''}" data-bt="${k}">${esc(l)}</button>`).join('')}</div>
      <div id="blBody"></div><div id="blOrphan"></div>`;
    // notes whose vendor has no bill here would show under no vendor: listed so none is lost (25 Dec 2026)
    api('/api/bills?notes=1').then((n) => { const o = n.notes.filter((x) => !x.vendorBills); if (!o.length || !$('#blOrphan')) return;
      $('#blOrphan').innerHTML = `<div class="panel"><details><summary class="small">${o.length} debit / credit note${o.length === 1 ? '' : 's'} from vendors with no bill here yet</summary><div class="table-wrap"><table><tr><th>Note</th><th>Date</th><th>Vendor</th><th class="num">Amount</th><th>Narration</th></tr>${o.map((x) => `<tr><td>${esc(x.type)} ${esc(x.no || x.ref)}</td><td>${fmtD(x.date)}</td><td>${esc(x.party)}</td><td class="num">${inr(x.amount, 2)}</td><td class="small">${esc((x.narration || '').slice(0, 100))}</td></tr>`).join('')}</table></div></details></div>`; }).catch(() => {});
    document.querySelectorAll('[data-bt]').forEach((b) => (b.onclick = () => { store.set('erp_bills_tab', b.dataset.bt); billsPage(); }));
    if ($('#blAdd')) $('#blAdd').onclick = () => billForm(null);
    if ($('#blMatch')) $('#blMatch').onclick = async () => { const r = await api('/api/bills', { action: 'match' }); toast(`${r.linked} payment${r.linked === 1 ? '' : 's'} and notes linked (${r.byTally} by Tally voucher, ${r.byNo} by bill no., ${r.byNote} debit notes).`); billsPage(); };
    const body = $('#blBody');
    if (tab === 'bills') {
      body.innerHTML = `<div class="panel"><div class="row"><div><label>Search vendor, bill no. or expense</label><input id="blQ" value="${esc(q0)}" placeholder="e.g. Skyway or INV-204"></div>
        <div><label>Show</label><select id="blSt">${[['open', 'Outstanding'], ['all', 'All bills'], ['Not paid', 'Not paid'], ['Part paid', 'Part paid'], ['Settled', 'Settled'], ['Paid more than the bill', 'Paid more than the bill']].map(([k, l]) => `<option value="${k}" ${k === st0 ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
        <div class="table-wrap" id="blT" style="margin-top:10px"></div></div>`;
      const draw = () => {
        const q = $('#blQ').value.trim().toLowerCase(), st = $('#blSt').value;
        store.set('erp_bills_q', q); store.set('erp_bills_st', st);
        const rows = d.bills.filter((b) => (st === 'all' ? true : st === 'open' ? Math.abs(b.outstanding) >= 1 : b.status === st) && (!q || `${b.party} ${b.billNo} ${b.expense} ${b.tally || ''}`.toLowerCase().includes(q)));
        $('#blT').innerHTML = rows.length ? `<table><tr><th>Bill date</th><th>Vendor</th><th>Bill no.</th><th class="num">Taxable</th><th class="num">GST</th><th class="num">Total</th><th class="num">TDS</th><th class="num">Paid</th><th class="num">Notes</th><th class="num">Outstanding</th><th></th></tr>
          ${rows.slice(0, 400).map((b) => `<tr class="click" data-bill="${b.id}"><td>${fmtD(b.billDate)}</td><td><a href="#" data-vend="${esc(b.vendor)}">${esc(b.party)}</a></td><td>${esc(b.billNo)}${b.manual ? ` <span class="pill grey">${b.pdc ? 'PDC' : 'ERP'}</span> <span class="pill ${/^Waiting|could not/.test(b.tallyState || '') ? 'warn' : /Tally/.test(b.tallyState || '') && !/next sync/.test(b.tallyState) ? 'good' : 'grey'}" title="${esc(b.tallyState || '')}">${/^Waiting/.test(b.tallyState || '') ? 'Not to Tally yet' : /could not/.test(b.tallyState || '') ? 'Tally error' : /next sync/.test(b.tallyState || '') ? 'To Tally tonight' : 'In Tally'}</span>` : ''}</td>
            <td class="num">${amt(b.taxable)}</td><td class="num">${amt(b.gst)}</td><td class="num">${amt(b.total)}</td><td class="num">${amt(b.tds)}</td><td class="num">${amt(b.paid)}</td><td class="num">${b.notes ? `${amt(b.notes)}<br><span class="pill good" title="A debit note is set against this bill: open the bill to see it">debit note adjusted</span>` : amt(b.notes)}</td><td class="num"><b>${amt(b.outstanding)}</b></td><td>${stPill(b.status)}</td></tr>`).join('')}</table>
          ${rows.length > 400 ? `<p class="muted">Showing 400 of ${rows.length}: search to narrow.</p>` : ''}` : '<p class="muted">No bill matches.</p>';
      };
      $('#blQ').oninput = draw; $('#blSt').onchange = draw; draw();
    } else if (tab === 'vendors') {
      body.innerHTML = `<div class="panel"><div class="row"><div><label>Search vendor</label><input id="bvQ" value="${esc(q0)}"></div></div><div class="table-wrap" id="bvT" style="margin-top:10px"></div></div>`;
      const draw = () => {
        const q = $('#bvQ').value.trim().toLowerCase();
        const rows = d.vendors.filter((v) => !q || v.name.toLowerCase().includes(q));
        $('#bvT').innerHTML = `<table><tr><th>Vendor</th><th class="num">Bills</th><th class="num">Billed</th><th class="num">TDS</th><th class="num">Paid</th><th class="num">Notes</th><th class="num">Outstanding</th><th>Last bill</th></tr>
          ${rows.slice(0, 500).map((v) => `<tr class="click" data-vend="${esc(v.key)}"><td><b>${esc(v.name)}</b></td><td class="num">${v.bills}</td><td class="num">${amt(v.billed)}</td><td class="num">${amt(v.tds)}</td><td class="num">${amt(v.paid)}</td><td class="num">${amt(v.notes)}</td><td class="num"><b>${amt(v.outstanding)}</b></td><td>${fmtD(v.last)}</td></tr>`).join('')}</table>`;
      };
      $('#bvQ').oninput = draw; draw();
    } else {
      body.innerHTML = '<div class="panel"><p class="muted">Loading…</p></div>';
      const t = await api('/api/bills?tolink=1');
      body.innerHTML = `<div class="panel"><p class="muted">Payments Out that carry bill details, or are under a head that needs a bill, and are not yet against a bill. Open one to link it, or use “Link payments to bills” to let the ERP link the ones it can tell for itself.</p>
        <div class="table-wrap"><table><tr><th>Payment</th><th>Date</th><th>Payee</th><th>Head</th><th>Bill no.</th><th class="num">Amount</th><th class="num">Not yet against a bill</th><th>Why listed</th></tr>
        ${t.rows.slice(0, 500).map((p) => `<tr class="click" data-tlp="${esc(p.payee)}"><td>${esc(p.ref)}</td><td>${fmtD(p.date)}</td><td>${esc(p.payee || '—')}${p.vendorHasBills ? '' : ' <span class="pill grey">no bills yet</span>'}</td><td>${esc(p.head || '')}</td><td>${esc(p.billNo)}</td>
          <td class="num">${inr(p.amount)}</td><td class="num"><b>${inr(p.left)}</b></td><td>${esc(p.why)}</td></tr>`).join('')}</table>${t.rows.length > 500 ? `<p class="muted">First 500 of ${t.rows.length}.</p>` : ''}${t.rows.length ? '' : '<p class="muted">Nothing to link.</p>'}</div></div>`;
    }
    body.onclick = (e) => {
      const v = e.target.closest('[data-vend]'); if (v) { e.preventDefault(); return vendorLedger(v.dataset.vend); }
      const b = e.target.closest('[data-bill]'); if (b) return billDetail(+b.dataset.bill);
      const t = e.target.closest('[data-tlp]'); if (t && t.dataset.tlp) { const key = t.dataset.tlp.toLowerCase().replace(/\b(m\/s\.?|messrs\.?)\s*/g, '').replace(/[^a-z0-9]/g, ''); return vendorLedger(key); }
    };
  }
  function billForm(b, after) {
    const tally = b && !b.manual;
    const f = (n, l, v, x = '') => `<div><label>${l}</label><input name="${n}" value="${esc(v == null ? '' : v)}" ${x} ${tally && !['cgst', 'sgst', 'igst', 'gstin', 'note'].includes(n) ? 'disabled' : ''}></div>`;
    dialog(`<h2>${b && b.id ? (tally ? 'Bill from Tally' : 'Edit bill') : 'Add a bill'}</h2>${tally ? '<p class="muted">This bill comes from Tally: only the GST split, GSTIN and note can be filled in here. The rest changes in Tally.</p>' : ''}
      <div class="row">${f('party', 'Vendor', b && b.party, 'required list="blVendors"')}${f('billNo', 'Bill no.', b && b.billNo, 'required')}${f('billDate', 'Bill date', b && b.billDate, 'type="date" required')}</div>
      <datalist id="blVendors"></datalist>
      <div class="row">${f('taxable', 'Taxable value', b && b.taxable, 'inputmode="decimal" required')}${f('cgst', 'CGST', b && b.cgst, 'inputmode="decimal"')}${f('sgst', 'SGST', b && b.sgst, 'inputmode="decimal"')}${f('igst', 'IGST', b && b.igst, 'inputmode="decimal"')}</div>
      <div class="row">${f('total', 'Total bill (blank: taxable + GST)', b && b.total, 'inputmode="decimal"')}${f('tdsSection', 'TDS section', b && b.tdsSection, 'placeholder="194C"')}${f('tds_rate', 'TDS rate (e.g. 0.02)', b && b.tdsRate, 'inputmode="decimal"')}${f('tds', 'TDS deducted', b && b.tds, 'inputmode="decimal"')}</div>
      <div class="row">${f('expense', 'Expense ledger in Tally (e.g. RMC - M-45)', b && b.expense, 'list="blExp"')}<datalist id="blExp"></datalist>${f('pan', 'PAN', b && b.pan)}${f('gstin', 'GSTIN', b && b.gstin)}</div>
      <div class="row">${f('note', 'Note', b && b.note)}</div>`,
    async (x) => { const r = await api('/api/bills', { action: 'save', id: b ? b.id : null, data: x }); toast('Saved.'); if (after) after(r); else billDetail(r.id); });
    // vendors and expense ledgers as Tally spells them, so the bill can go to Tally
    api('/api/bills?ledgers=1').then((L) => {
      const o = (a) => a.map((v) => `<option value="${esc(v)}">`).join('');
      if ($('#blVendors')) $('#blVendors').innerHTML = o(L.vendors || []);
      if ($('#blExp')) $('#blExp').innerHTML = o(L.expense || []);
    }).catch(() => null);
  }
  async function billDetail(id) {
    const d = await api('/api/bills?id=' + id);
    const b = d.bill, ed = d.can.edit;
    const dl = document.createElement('dialog'); dl.className = 'wide'; dl.style.width = 'min(1100px, calc(100vw - 32px))';
    const money = (v) => (v == null ? '—' : inr(v, 2));
    dl.innerHTML = `<div style="display:flex;justify-content:space-between;gap:10px"><h2 style="margin:0">${esc(b.party)} · bill ${esc(b.billNo || '—')}</h2><button class="ghost" data-x>Close</button></div>
      ${b.manual && b.tallyState ? `<p class="small"><b>Tally:</b> ${esc(b.tallyState)}</p>` : ''}<p class="muted">${fmtD(b.billDate)}${b.tally ? ' · Tally ' + esc(b.tally) : ' · added in the ERP'}${b.expense ? ' · ' + esc(b.expense) : ''}${b.gstin ? ' · GSTIN ' + esc(b.gstin) : ''}${b.pan ? ' · PAN ' + esc(b.pan) : ''}</p>
      <div class="kpis">${kpi(inr(b.taxable, 2), 'taxable')}${kpi(b.igst ? 'IGST ' + inr(b.igst, 2) : b.cgst || b.sgst ? `CGST ${inr(b.cgst || 0, 2)} + SGST ${inr(b.sgst || 0, 2)}` : inr(b.gst, 2), 'GST')}${kpi(inr(b.total, 2), 'total bill')}${kpi(inr(b.tds, 2), 'TDS ' + (b.tdsSection || ''))}${kpi(inr(b.outstanding, 2), 'outstanding', b.outstanding > 1 ? 'warn' : '')}</div>
      <h3>History</h3><div class="table-wrap"><table><tr><th>Date</th><th>What</th><th>Ref</th><th class="num">Amount</th><th class="num">Balance</th><th></th></tr>
      ${d.history.map((h) => `<tr><td>${fmtD(h.date)}</td><td>${h.kind === 'bill' ? 'Bill (net of TDS)' : h.kind === 'payment' ? `Payment · ${esc(h.bank || '')}${h.payment && Math.abs(h.payment - h.amount) > 1 ? ` (part of ${inr(h.payment)})` : ''}` : esc(h.type || 'Note')}${h.how ? ` <span class="muted small">· ${esc(h.how)}</span>` : ''}</td><td>${esc(h.ref || '')}</td>
        <td class="num">${h.kind === 'bill' ? money(h.amount) : '−' + money(h.amount)}</td><td class="num"><b>${money(h.balance)}</b></td><td>${ed && h.linkId ? `<button class="ghost small" data-unlink="${h.linkId}">Unlink</button>` : ''}</td></tr>`).join('')}</table></div>
      ${ed ? `<h3>Link a payment or note</h3>
        ${d.freePays.length ? `<div class="table-wrap"><table><tr><th>Payment</th><th>Date</th><th>Head</th><th>Bill no.</th><th class="num">Not yet against a bill</th><th class="num">Amount to set against this bill</th><th></th></tr>
          ${d.freePays.map((p) => `<tr><td>${esc(p.ref)}</td><td>${fmtD(p.date)}</td><td>${esc(p.head || '')}</td><td>${esc(p.billNo)}</td><td class="num">${inr(p.left, 2)}</td><td class="num"><input style="width:120px" data-amt="p${p.id}" value="${Math.min(p.left, Math.max(b.outstanding, 0)) || p.left}"></td><td><button class="small" data-lp="${p.id}">Link</button></td></tr>`).join('')}</table></div>` : `<p class="muted">No payment to ${esc(b.party)} is free to link. (A payment shows here when its payee is the bill's vendor.)</p>`}
        ${d.freeNotes.length ? `<div class="table-wrap"><table><tr><th>Note</th><th>Date</th><th>Narration</th><th class="num">Not yet adjusted</th><th class="num">Amount</th><th></th></tr>
          ${d.freeNotes.map((n) => `<tr><td>${esc(n.type)} ${esc(n.ref)}</td><td>${fmtD(n.date)}</td><td>${esc((n.narration || '').slice(0, 80))}</td><td class="num">${inr(n.left, 2)}</td><td class="num"><input style="width:120px" data-amt="n${esc(n.ref)}" value="${n.left}"></td><td><button class="small" data-ln="${esc(n.ref)}">Adjust</button></td></tr>`).join('')}</table></div>` : ''}
        <div class="actions" style="margin-top:10px"><button class="ghost" data-edit>${b.manual ? 'Edit bill' : 'GST split, GSTIN, note'}</button>${b.manual && !d.history.some((h) => h.linkId) ? '<button class="ghost" data-del>Remove bill</button>' : ''}<button class="ghost" data-vend>Vendor ledger</button><button class="ghost" data-bnote>+ Debit note against this bill</button></div>` : '<div class="actions"><button class="ghost" data-vend>Vendor ledger</button></div>'}`;
    document.body.appendChild(dl); dl.showModal();
    const close = () => { dl.close(); dl.remove(); };
    dl.onclick = async (e) => {
      try {
        if (e.target.closest('[data-x]')) return close();
        if (e.target.closest('[data-vend]')) { close(); return vendorLedger(b.vendor); }
        if (e.target.closest('[data-bnote]')) { close(); return noteForm([b], { party: b.party, billNo: b.billNo }, () => billDetail(id)); }
        if (e.target.closest('[data-edit]')) { close(); return billForm(b); }
        const amtOf = (k) => (dl.querySelector(`[data-amt="${k}"]`) || {}).value;
        const lp = e.target.closest('[data-lp]'); if (lp) { await api('/api/bills', { action: 'link', billId: id, paymentId: +lp.dataset.lp, amount: amtOf('p' + lp.dataset.lp) }); close(); toast('Linked.'); return billDetail(id); }
        const ln = e.target.closest('[data-ln]'); if (ln) { await api('/api/bills', { action: 'link', billId: id, noteRef: ln.dataset.ln, amount: amtOf('n' + ln.dataset.ln) }); close(); toast('Adjusted.'); return billDetail(id); }
        const ul = e.target.closest('[data-unlink]'); if (ul) { if (!confirm('Take this off the bill? The payment or note itself stays as it is.')) return; await api('/api/bills', { action: 'unlink', linkId: +ul.dataset.unlink }); close(); return billDetail(id); }
        if (e.target.closest('[data-del]')) { const reason = prompt('Why is this bill removed?'); if (!reason) return; await api('/api/bills', { action: 'delete', id, reason }); close(); toast('Removed.'); return billsPage(); }
      } catch (x) { alert(x.message); }
    };
    dl.addEventListener('close', () => { if (location.hash.startsWith('#/bills')) billsPage(); });
  }
  // A debit / credit note added from Bills & vendors (Accounts, 25 Dec 2026): the vendor, and the bill no. it is against;
  // the bill's outstanding comes down at once. It stays in the ERP.
  function noteForm(bills, pre, after) {
    const vendors = [...new Set(bills.map((b) => b.party))].sort();
    const dl = dialog(`<h2>Add a debit / credit note</h2>
      <div class="row"><div><label>Type</label><select name="kind"><option>Debit Note</option><option>Credit Note</option></select></div><div><label>Date of the note</label><input type="date" name="date" value="${todayIso()}" required></div></div>
      <div class="row"><div><label>Vendor</label><input name="party" list="nf-v" required value="${esc(pre ? pre.party : '')}"><datalist id="nf-v">${vendors.map((v) => `<option value="${esc(v)}">`).join('')}</datalist></div>
        <div><label>Against bill no.</label><input name="billNo" list="nf-b" value="${esc(pre ? pre.billNo : '')}" placeholder="the vendor's invoice no."><datalist id="nf-b"></datalist></div></div>
      <div class="row"><div><label>Note no. (vendor's)</label><input name="no"></div><div><label>Total of the note (₹)</label><input name="amount" inputmode="decimal" required></div></div>
      <div class="row4"><div><label>Amount before GST</label><input name="taxable" inputmode="decimal"></div><div><label>CGST</label><input name="cgst" inputmode="decimal"></div><div><label>SGST</label><input name="sgst" inputmode="decimal"></div><div><label>IGST</label><input name="igst" inputmode="decimal"></div></div>
      <label>Reason</label><input name="reason" maxlength="500" placeholder="e.g. short supply, rate difference, rejected material">
      <p class="small muted">A debit note against a bill brings that bill's outstanding down at once. It stays in the ERP: it is not sent to Tally.</p>`,
      async (x) => { const r = await api('/api/bills', { action: 'note-save', data: x }); toast(r.bill ? `Saved against bill ${r.bill}.` : 'Note saved.'); after(); });
    const f = $('form', dl);
    const fill = () => { const v = f.party.value.trim().toLowerCase(); $('#nf-b', dl).innerHTML = bills.filter((b) => b.party.toLowerCase() === v).map((b) => `<option value="${esc(b.billNo)}">${fmtD(b.billDate)} · outstanding ${inr(b.outstanding)}</option>`).join(''); };
    f.party.addEventListener('change', fill); fill();
  }
  async function vendorLedger(key) {
    const d = await api('/api/bills?vendor=' + encodeURIComponent(key));
    const v = d.vendor, ed = d.can.edit;
    const dl = document.createElement('dialog'); dl.className = 'wide'; dl.style.width = 'min(1100px, calc(100vw - 32px))';
    dl.innerHTML = `<div style="display:flex;justify-content:space-between;gap:10px"><h2 style="margin:0">${esc(v.name)} · vendor ledger</h2><button class="ghost" data-x>Close</button></div>
      <div class="kpis">${kpi(String(v.bills), 'bills')}${kpi(inr(v.billed), 'billed')}${kpi(inr(v.tds), 'TDS')}${kpi(inr(v.paid), 'paid against bills')}${kpi(inr(v.notes), 'notes against bills')}${kpi(inr(d.allNotes.filter((n) => /^debit/i.test(n.type)).reduce((a, n) => a + n.amount, 0)), 'debit notes received')}${kpi(inr(v.outstanding), 'outstanding on bills', v.outstanding > 1 ? 'warn' : '')}${kpi(inr(v.onAccount), 'paid, not against a bill')}</div>
      <div class="table-wrap"><table><tr><th>Bill date</th><th>Bill no.</th><th class="num">Total</th><th class="num">TDS</th><th>Payments and notes against it</th><th class="num">Outstanding</th></tr>
      ${d.bills.map((b) => `<tr class="click" data-bill="${b.id}"><td>${fmtD(b.billDate)}</td><td>${esc(b.billNo)}</td><td class="num">${inr(b.total)}</td><td class="num">${inr(b.tds)}</td>
        <td>${b.links.length ? b.links.map((l) => `${l.kind === 'payment' ? esc(l.ref) : esc(l.type) + ' ' + esc(l.ref)} ${fmtD(l.date)} <b>${inr(l.amount)}</b>`).join('<br>') : '<span class="muted">nothing yet</span>'}</td><td class="num"><b>${inr(b.outstanding)}</b></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No bills for this vendor yet.</td></tr>'}</table></div>
      ${d.onAccount.length ? `<h3>Payments not against a bill</h3><div class="table-wrap"><table><tr><th>Payment</th><th>Date</th><th>Head</th><th>Bill no.</th><th class="num">Amount</th><th class="num">Not against a bill</th></tr>
        ${d.onAccount.map((p) => `<tr><td>${esc(p.ref)}</td><td>${fmtD(p.date)}</td><td>${esc(p.head || '')}</td><td>${esc(p.billNo)}</td><td class="num">${inr(p.amount)}</td><td class="num"><b>${inr(p.left)}</b></td></tr>`).join('')}</table></div>` : ''}
      <h3>Debit / credit notes <span class="small muted">(from Tally, and entered here)</span></h3>
      ${d.allNotes.length ? `<div class="table-wrap"><table><tr><th>Note</th><th>Date</th><th>Note no.</th><th>Reason / narration</th><th class="num">Amount</th><th>Set against</th><th class="num">Not adjusted</th><th></th></tr>${d.allNotes.map((n) => `<tr><td>${esc(n.type)}<br><span class="small muted">${esc(n.ref)}${n.manual ? ' · ' + esc(n.tally) : ''}</span></td><td>${fmtD(n.date)}</td><td>${esc(n.no || '')}</td><td class="small">${esc((n.narration || '').slice(0, 120))}</td><td class="num">${inr(n.amount, 2)}</td>
        <td class="small">${n.against.length ? n.against.map((a) => `bill ${esc(a.bill)} ${inr(a.amount)}`).join('<br>') : '<span class="muted">not against a bill</span>'}</td><td class="num"><b>${inr(n.left, 2)}</b></td><td>${ed && n.left > 1 && /^debit/i.test(n.type) && d.bills.some((b) => b.outstanding > 1) ? `<div style="display:flex;gap:4px;flex-wrap:wrap"><select data-nbill="${esc(n.ref)}" style="max-width:190px">${d.bills.filter((b) => b.outstanding > 1).map((b) => `<option value="${b.id}">${esc(b.billNo)} · ${inr(b.outstanding)} due</option>`).join('')}</select><input data-namt="${esc(n.ref)}" value="${n.left}" style="width:100px"><button class="small" data-nset="${esc(n.ref)}">Settle</button></div>` : ''}${ed && n.manual ? ` <button class="ghost small" data-ned="${n.id}">Edit</button> <button class="ghost small" data-nrm="${n.id}">Remove</button>` : ''}</td></tr>`).join('')}</table></div>` : '<p class="small muted">No debit or credit notes for this vendor yet.</p>'}
      ${ed ? '<div class="actions"><button class="ghost" data-addnote="Debit Note">+ Add a debit note</button><button class="ghost" data-addnote="Credit Note">+ Add a credit note</button><button class="ghost" data-stmt>Download the ledger (PDF)</button></div>' : '<div class="actions"><button class="ghost" data-stmt>Download the ledger (PDF)</button></div>'}
      ${ed ? '<div class="actions"><button class="ghost" data-add>+ Add a bill for this vendor</button></div>' : ''}`;
    document.body.appendChild(dl); dl.showModal();
    dl.onclick = (e) => {
      if (e.target.closest('[data-x]')) { dl.close(); dl.remove(); return; }
      const b = e.target.closest('[data-bill]'); if (b) { dl.close(); dl.remove(); billDetail(+b.dataset.bill); return; }
      if (e.target.closest('[data-add]')) { dl.close(); dl.remove(); billForm({ party: v.name, manual: true, id: null }); }
      const ns = e.target.closest('[data-nset]');
      if (ns) { const ref = ns.dataset.nset, billId = +dl.querySelector(`[data-nbill="${ref}"]`).value, amount = dl.querySelector(`[data-namt="${ref}"]`).value;
        api('/api/bills', { action: 'link', billId, noteRef: ref, amount }).then(() => { toast('Settled against the bill.'); dl.close(); dl.remove(); vendorLedger(key); }).catch((x) => alert(x.message)); return; }
      const rm = e.target.closest('[data-nrm]'); if (rm) { const reason = prompt('Why is this note removed?'); if (!reason) return; api('/api/bills', { action: 'note-remove', id: +rm.dataset.nrm, reason }).then(() => { dl.close(); dl.remove(); vendorLedger(key); }).catch((x) => alert(x.message)); return; }
      const an = e.target.closest('[data-addnote]'), ned = e.target.closest('[data-ned]');
      if (an || ned) {
        const N0 = ned ? d.allNotes.find((x) => x.manual && x.id === +ned.dataset.ned) : null; // a note entered here, being corrected
        const kind = N0 ? N0.type : an.dataset.addnote, open = d.bills.filter((b) => b.outstanding > 1 || (N0 && b.id === N0.billId));
        const dl2 = dialog(`<h2>${N0 ? 'Correct the ' : ''}${esc(kind)} · ${esc(v.name)}</h2><input type="hidden" name="kind" value="${esc(kind)}">
          <div class="row"><div><label>Date of the note</label><input type="date" name="date" value="${todayIso()}" required></div></div>
          <div class="row"><div><label>Note no. (vendor's)</label><input name="no"></div><div><label>Against bill (optional)</label><select name="billId"><option value="">Not against a bill</option>${open.map((b) => `<option value="${b.id}">${esc(b.billNo)} · ${fmtD(b.billDate)} · outstanding ${inr(b.outstanding)}</option>`).join('')}</select></div></div>
          <div class="row4"><div><label>Amount before GST</label><input name="taxable" inputmode="decimal"></div><div><label>CGST</label><input name="cgst" inputmode="decimal"></div><div><label>SGST</label><input name="sgst" inputmode="decimal"></div><div><label>IGST</label><input name="igst" inputmode="decimal"></div></div>
          <label>Total of the note (₹)</label><input name="amount" inputmode="decimal" required>
          <label>Reason</label><input name="reason" maxlength="500" placeholder="e.g. short supply, rate difference, rejected material">
          <p class="small muted">It shows in this vendor's ledger at once. It stays in the ERP: it is not sent to Tally.</p>`,
          async (x) => { await api('/api/bills', { action: 'note-save', id: N0 ? N0.id : undefined, data: { ...x, party: v.name } }); toast(N0 ? 'Note corrected.' : 'Note saved.'); dl.close(); dl.remove(); vendorLedger(key); });
        if (N0) { const f2 = $('form', dl2); f2.date.value = N0.date || todayIso(); f2.no.value = N0.no || ''; f2.billId.value = N0.billId || ''; f2.amount.value = N0.amount; f2.reason.value = N0.narration || '';
          for (const k of ['taxable', 'cgst', 'sgst', 'igst']) f2[k].value = N0[k] != null ? N0[k] : ''; }
        return;
      }
      if (e.target.closest('[data-stmt]')) {
        const w = window.open('', '_blank'); if (!w) return alert('Allow pop-ups for the ERP to print.');
        const rows = d.statement, dr = rows.reduce((a, r) => a + r.debit, 0), cr = rows.reduce((a, r) => a + r.credit, 0);
        const m = (x) => (x ? inr(x, 2) : '');
        w.document.write(`<html><head><title>${esc(v.name)} · ledger</title><style>body{font:12px Arial,sans-serif;margin:28px;color:#111}h1{font-size:18px;margin:0}p{margin:2px 0 14px;color:#444}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:5px 7px;text-align:left;vertical-align:top}th{background:#f2f2f2}td.n,th.n{text-align:right;white-space:nowrap}tr.t td{font-weight:bold;background:#fafafa}.k{display:flex;gap:24px;margin:8px 0 14px}.k div b{display:block;font-size:15px}</style></head><body>
          <h1>${esc(v.name)} · vendor ledger</h1><p>${esc((document.querySelector('#proj option:checked') || {}).textContent || '')} · printed ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
          <div class="k"><div><b>${v.bills}</b>bills</div><div><b>${inr(v.billed)}</b>billed</div><div><b>${inr(v.tds)}</b>TDS</div><div><b>${inr(dr)}</b>paid + debit notes</div><div><b>${inr(cr - dr)}</b>balance we owe</div></div>
          <table><tr><th>Date</th><th>Entry</th><th>Ref</th><th>Details</th><th class="n">Debit (paid / note)</th><th class="n">Credit (bill, net of TDS)</th><th class="n">Balance</th></tr>
          ${rows.map((r) => `<tr><td>${fmtD(r.date)}</td><td>${esc(r.what)}</td><td>${esc(r.ref)}</td><td>${esc(r.detail || '')}</td><td class="n">${m(r.debit)}</td><td class="n">${m(r.credit)}</td><td class="n">${inr(r.balance, 2)}</td></tr>`).join('')}
          <tr class="t"><td colspan="4">Total</td><td class="n">${inr(dr, 2)}</td><td class="n">${inr(cr, 2)}</td><td class="n">${inr(cr - dr, 2)}</td></tr></table></body></html>`);
        w.document.close(); w.print(); return;
      }
    };
  }

  async function booksCrm() {
    const d = await api(`/api/books-crm?project=${proj || ''}`);
    const T = d.totals, S = d.byState;
    const st = store.get('erp_bc_state') || 'differ', q0 = store.get('erp_bc_q') || '';
    const STATES = ['More in the books', 'More in the CRM', 'Only in the books', 'Only in the CRM', 'No booking in the CRM', 'Agrees', 'Nothing received'];
    const pill = (s) => `<span class="pill ${s === 'Agrees' ? 'good' : s === 'Nothing received' ? 'grey' : 'bad'}">${esc(s)}</span>`;
    const diffN = (v) => `<span class="${Math.abs(v) <= 1000 ? 'good-t' : 'bad-t'}">${v > 0 ? '+' : ''}${inr(v)}</span>`;
    const src = d.source === 'Tally' ? 'Tally' : 'the accounts registers';
    $('#page').innerHTML = `<div class="page-head"><div><h1>Tally vs CRM</h1><p class="muted">Money received from each flat's buyer: in ${esc(src)} (Receipts and Payments Out in the ERP) against the CRM ledger. Bounced cheques are left out on both sides. A flat agrees when the two are within ₹1,000. Tap a flat to see its receipts side by side.</p></div></div>
      <div class="panel"><div class="kpis">${kpi(inr(T.books), 'received per ' + src)}${kpi(inr(T.crm), 'received per the CRM')}${kpi((T.books - T.crm > 0 ? '+' : '') + inr(T.books - T.crm), 'difference (books − CRM)', Math.abs(T.books - T.crm) > 1000 ? 'bad' : '')}${kpi(((S['Agrees'] || {}).n || 0) + ' of ' + d.rows.filter((r) => r.state !== 'Nothing received').length, 'flats that agree')}</div>
        <div class="table-wrap" style="margin-top:12px"><table><tr><th></th><th class="num">Agreement value</th><th class="num">GST</th><th class="num">SDR</th><th class="num">Not split</th><th class="num">Total</th></tr>
          <tr><td>${esc(src === 'Tally' ? 'Tally' : 'Books')}</td><td class="num">${inr(T.booksAv)}</td><td class="num">${inr(T.booksGst)}</td><td class="num">${inr(T.booksSdr)}</td><td class="num">${inr(T.booksUn)}</td><td class="num"><b>${inr(T.books)}</b></td></tr>
          <tr><td>CRM</td><td class="num">${inr(T.crmAv)}</td><td class="num">${inr(T.crmGst)}</td><td class="num">${inr(T.crmSdr)}</td><td class="num">—</td><td class="num"><b>${inr(T.crm)}</b></td></tr>
          <tr class="tot"><td>Difference</td><td class="num">${diffN(T.booksAv - T.crmAv)}</td><td class="num">${diffN(T.booksGst - T.crmGst)}</td><td class="num">${diffN(T.booksSdr - T.crmSdr)}</td><td class="num">${inr(T.booksUn)}</td><td class="num">${diffN(T.books - T.crm)}</td></tr></table></div>
        <p class="small muted">Cheques that came back are left out on both sides: ${T.nReturned} in the books (${inr(T.returned)}), where the deposit and its return are both entered. Money of buyers whose booking was cancelled (Accounts → Cancelled flats) is left out too: ${T.nCancelled} receipts, ${inr(T.cancelled)}. Also in the books: ${inr(T.paidBack)} other payments to flats' ledgers (not a returned cheque), ${inr(T.refund)} refunds on cancelled flats, ${inr(T.other)} from earlier buyers of a flat, and ${d.noUnit.k} customer receipts with no flat (${inr(d.noUnit.amt)}). TDS by customers: ${inr(T.booksTds)} on the TDS Tracker, ${inr(T.crmTds)} in the CRM; it is not in either total. The split into AV, GST and SDR in Tally follows the bank account the money came into.</p></div>
      <div class="panel"><div class="row" style="grid-template-columns:260px 1fr auto;align-items:end;gap:12px"><div><label>Show</label><select id="bcs"><option value="differ">Flats that differ (${d.rows.filter((r) => !['Agrees', 'Nothing received'].includes(r.state)).length})</option><option value="all">All flats (${d.rows.length})</option>${STATES.map((x) => `<option value="${esc(x)}">${esc(x)} (${(S[x] || {}).n || 0})</option>`).join('')}</select></div>
        <div><label>Search flat or buyer</label><input id="bcq" value="${esc(q0)}" placeholder="A-1001 or name"></div><div><button class="ghost" id="bccsv">Download CSV</button></div></div>
        <div class="table-wrap acc-grid" style="margin-top:12px"><table id="bct"></table></div><p class="small muted" id="bcn"></p></div>`;
    $('#bcs').value = st;
    const shown = () => { const s1 = $('#bcs').value, q = $('#bcq').value.trim().toLowerCase(); return d.rows.filter((r) => (s1 === 'all' ? true : s1 === 'differ' ? !['Agrees', 'Nothing received'].includes(r.state) : r.state === s1) && (!q || (r.unit + ' ' + r.buyer).toLowerCase().includes(q))); };
    const draw = () => {
      const rows = shown();
      $('#bct').innerHTML = `<tr><th>Flat</th><th>Buyer</th><th class="num">AV books</th><th class="num">AV CRM</th><th class="num">GST books</th><th class="num">GST CRM</th><th class="num">SDR books</th><th class="num">SDR CRM</th><th class="num">Books total</th><th class="num">CRM total</th><th class="num">Difference</th><th>Result</th><th class="num">Cancelled buyers' money</th><th class="num">Cheques came back</th><th class="num">Other paid to flat</th></tr>`
        + rows.slice(0, 600).map((r) => `<tr class="click" data-u="${esc(r.unit)}"><td><b>${esc(r.unit)}</b></td><td>${esc(r.buyer)}</td><td class="num">${inr(r.booksAv)}</td><td class="num">${inr(r.crmAv)}</td><td class="num">${inr(r.booksGst)}</td><td class="num">${inr(r.crmGst)}</td><td class="num">${inr(r.booksSdr)}</td><td class="num">${inr(r.crmSdr)}</td><td class="num"><b>${inr(r.books)}</b></td><td class="num"><b>${inr(r.crm)}</b></td><td class="num">${diffN(r.diff)}</td><td>${pill(r.state)}</td><td class="num">${r.cancelled ? inr(r.cancelled) : ''}</td><td class="num">${r.returned ? inr(r.returned) : ''}</td><td class="num">${r.paidBack ? inr(r.paidBack) : ''}</td></tr>`).join('');
      $('#bcn').textContent = rows.length > 600 ? `Showing 600 of ${rows.length}; search to narrow.` : `${rows.length} flats, biggest difference first.`;
      document.querySelectorAll('#bct tr[data-u]').forEach((tr) => (tr.onclick = () => flat(tr.dataset.u)));
    };
    $('#bcs').onchange = () => { store.set('erp_bc_state', $('#bcs').value); draw(); };
    $('#bcq').oninput = () => { store.set('erp_bc_q', $('#bcq').value); draw(); };
    $('#bccsv').onclick = () => {
      const H = ['Flat', 'Buyer', 'CRM status', 'Agreement value', 'AV books', 'AV CRM', 'GST books', 'GST CRM', 'SDR books', 'SDR CRM', 'Not split (books)', 'Books total', 'CRM total', 'Difference', 'Result', 'Cancelled buyers money', 'Cheques came back', 'Other paid to flat', 'Refunds', 'From earlier buyers', 'TDS (tracker)', 'TDS (CRM)'];
      const K = ['unit', 'buyer', 'status', 'av', 'booksAv', 'crmAv', 'booksGst', 'crmGst', 'booksSdr', 'crmSdr', 'booksUn', 'books', 'crm', 'diff', 'state', 'cancelled', 'returned', 'paidBack', 'refund', 'other', 'booksTds', 'crmTds'];
      const csv = '﻿' + [H, ...shown().map((r) => K.map((k) => r[k]))].map((r) => r.map((v) => /[",\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : (v ?? '')).join(',')).join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `tally-vs-crm-${todayIso()}.csv`; document.body.appendChild(a); a.click(); a.remove();
    };
    draw();
    async function flat(unit) {
      const x = await api(`/api/books-crm?project=${proj || ''}&unit=${encodeURIComponent(unit)}`);
      const bk = x.books, cr = x.crm;
      const tag = (r) => r.pair ? r.split ? `<span class="pill good">matched (${r.split} entries together)</span>` : (Math.abs(r.days) > 7 ? `<span class="pill grey">matched, ${Math.abs(r.days)} days apart</span>` : '<span class="pill good">matched</span>') : '<span class="pill bad">not on the other side</span>';
      const dl = document.createElement('dialog'); dl.className = 'wide';
      dl.innerHTML = `<form method="dialog"><h2>${esc(unit)} · ${esc(x.booking.buyer || '')}</h2><p class="muted">Agreement value ${inr(x.booking.av)} · ${esc(x.booking.status || '')}. ${x.unmatched.books} receipts in the books and ${x.unmatched.crm} in the CRM have no match on the other side.</p>
        ${x.cancelled && x.cancelled.length ? `<h3>Cancelled bookings on this flat (${x.cancelled.length})</h3><div class="table-wrap acc-grid"><table><tr><th>Cancelled</th><th>Client</th><th class="num">Received (refund list)</th><th>Refund status</th></tr>${x.cancelled.map((c) => `<tr><td>${fmtD(c.cancel_date)}</td><td>${esc(c.client || '')}</td><td class="num">${inr(c.received)}</td><td>${esc(c.refund_status || '')}</td></tr>`).join('')}</table></div>` : ''}
        <h3>In the books (${bk.length})</h3><div class="table-wrap acc-grid"><table><tr><th>Date</th><th>ID</th><th>Bank</th><th>Head</th><th class="num">Amount</th><th>Ledger / payer</th><th></th></tr>
        ${bk.map((r) => `<tr><td>${fmtD(r.date)}</td><td class="small">${esc(r.ref || '')}</td><td class="small">${esc(r.bank)}</td><td>${esc(r.head)}</td><td class="num">${inr(r.amount)}</td><td class="small">${esc(r.payer || r.desc || '')}</td><td>${r.bounced ? '<span class="pill grey">bounced</span>' : r.returnedOn ? `<span class="pill grey">came back ${fmtD(r.returnedOn)}</span>` : r.cancelledBuyer ? `<span class="pill grey">cancelled buyer${r.oldName ? ' (' + esc(r.oldName) + ')' : ''}</span>` : r.other ? '<span class="pill grey">earlier buyer</span>' : tag(r)}${!r.pair && !r.bounced && !r.returnedOn ? `<div class="no-print" style="margin-top:4px">${can('accounts.enter') ? `<button type="button" class="ghost small" data-mv="${r.id}">Move to flat…</button> ` : ''}${(can('accounts.enter') || can('booking.approve')) && x.booking.buyer && r.payer ? `<button type="button" class="ghost small" data-sp="${r.id}" title="The Tally ledger name and the CRM buyer are the same person">Same person as ${esc(x.booking.buyer.split(' ')[0])}</button>` : ''}</div>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">None.</td></tr>'}</table></div>
        ${x.paid.length ? `<h3>Paid to this flat's ledger in the books (${x.paid.length})</h3><div class="table-wrap acc-grid"><table><tr><th>Date</th><th>ID</th><th>Bank</th><th>Head</th><th class="num">Amount</th></tr>${x.paid.map((p) => `<tr><td>${fmtD(p.date)}</td><td class="small">${esc(p.ref || '')}</td><td class="small">${esc(p.bank)}</td><td>${esc(p.head)}${p.isReturn ? ' <span class="pill grey">cheque came back</span>' : ''}</td><td class="num">${inr(p.amount)}</td></tr>`).join('')}</table></div>` : ''}
        <h3>In the CRM ledger (${cr.length})</h3><div class="table-wrap acc-grid"><table><tr><th>Date</th><th>Mode</th><th>Bank</th><th>Cheque / UTR</th><th class="num">Amount (without TDS)</th><th>Split</th><th></th></tr>
        ${cr.map((r) => `<tr><td>${fmtD(r.date)}</td><td>${esc(r.mode || '')}</td><td class="small">${esc(r.bank || '')}</td><td class="small">${esc(r.ref || '')}</td><td class="num">${inr(r.amount)}</td><td class="small">${esc(r.split || '')}</td><td>${r.status !== 'approved' ? `<span class="pill grey">${esc(r.status)}</span>` : r.oldBuyer ? `<span class="pill bad">cancelled buyer's payment${r.oldBuyer !== true ? ' (' + esc(r.oldBuyer) + ')' : ''}</span>` : r.amount > 0 ? tag(r) : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">None.</td></tr>'}</table></div>
        <div class="actions"><button value="cancel">Close</button></div></form>`;
      document.body.appendChild(dl); dl.addEventListener('close', () => dl.remove()); dl.showModal();
      dl.querySelectorAll('[data-mv]').forEach((bt) => (bt.onclick = async () => {
        const r = bk.find((y) => y.id === +bt.dataset.mv); const to = prompt(`Move this ${inr(r.amount)} receipt of ${fmtD(r.date)} to which flat? (e.g. A-1001)`); if (!to) return;
        const why = prompt('Why does it belong to that flat? (kept in the audit log)'); if (!why) return;
        try { await api('/api/accounts', { action: 'move-receipt', id: r.id, unit: to, reason: why }); toast(`Moved to ${to.toUpperCase()}. Correct it in Tally as well.`); dl.close(); booksCrm(); } catch (e) { alert(e.message); }
      }));
      dl.querySelectorAll('[data-sp]').forEach((bt) => (bt.onclick = async () => {
        const r = bk.find((y) => y.id === +bt.dataset.sp);
        try { await api('/api/accounts', { action: 'same-person', name: r.payer, sameAs: x.booking.buyer, unit }); toast(`Noted: "${r.payer}" is ${x.booking.buyer}.`); dl.close(); booksCrm(); } catch (e) { alert(e.message); }
      }));
    }
  }

  // Dues & actions: balances due grouped by the CRM follow-up status (as on the old dashboard), then every flat with search.
  // Reports: every report from the CRM and Accounts in one place. Reports that live on their own page are linked; the
  // others open in the report view below (same filters, search, print and Excel for each).
  async function reportsHub() {
    const L = (await api('/api/reports?list=1')).reports;
    const page = (k) => { const p = PAGES.find((x) => x.key === k); return p && p.show(); };
    const R = (k) => { const r = L.find((x) => x.key === k); return r ? { t: r.title, s: r.sub, href: '#/report/' + k } : null; };
    const P = (k, t, s2, extra) => (page(k) ? { t, s: s2, href: '#/' + k + (extra || '') } : null);
    const AR = (tab, t, s2) => (page('accreports') ? { t, s: s2, href: '#/accreports', rep: tab } : null);
    const S = [
      ['Sales', [P('units', 'Inventory', 'Every flat: sold, available or held, by wing and floor'), R('bookings'), R('cancellations'), R('partners'), P('partners', 'Channel partner ledger', 'Each partner firm: brokerage, bills, pass back and balance'), P('reg-cancellations', 'Cancelled flats & refunds', 'What each old buyer paid, refund due and still to refund')]],
      ['Collections', [P('notices', 'Ageing & cancellation notices', 'Flats overdue more than 30, 60, 90 or 120 days; tick buyers to send a notice of default'), P('dues', 'Dues & actions', 'Balance due by follow-up status, flat by flat'), P('collections', 'Collections', 'Collections dashboard'), R('collections'), R('ageing'), R('stages'), R('cheques'), P('demands', 'Stages & demands', 'Stages, demand letters raised and due dates')]],
      ['Customer', [P('flats', 'Customer statement', 'Open a flat, then Statement, for the buyer\'s full account'), R('tds'), P('queries', 'Buyer details missing', 'PAN, email or mobile missing, one line per flat'), P('verify', 'Data to verify', 'Items from the CRM import still to check')]],
      ['Accounts', [AR('byHead', 'Payments by head', 'Heads by month, total and project till date'), AR('payees', 'Payees', 'Every payee with what was paid and billed'), AR('vendorBills', 'Vendor bills', 'Bills against payments'), AR('register', 'Salary & expense register', 'Month by month per person, for Form 16 and 24Q'), AR('partners', 'Channel partner accounts', 'Brokerage agreed, paid and due per firm'),
        R('cashflow'), R('cfheads'), R('investors'), P('balances', 'Daily Bank Balance', 'Bank by bank, every day'), P('bankauto', 'Bank Auto Check', 'Statements against the books'), P('accdash', 'Accounts dashboard', 'Banks, collections, units and PDC at a glance'), AR('tally', 'Tally export', 'Receipts and payments as Tally vouchers')]],
      ['Tax & compliance', [AR('gst', 'GST report', 'GST payable, received and due, flat by flat'), AR('sdr', 'SDR report', 'Stamp duty and registration, flat by flat'), P('reg-tds', 'TDS Tracker', 'TDS deducted and challans paid'), R('rera'), P('reg-compliance', 'Compliance calendar', 'GST, TDS and RERA due dates'), P('ca', 'CA / Tax', 'GST, TDS payable, RERA quarterly and the CA pack')]],
      ['Audit', [P('queries', 'Open queries', 'Every correction still to make, with who fixes it'), P('bookscrm', 'Tally vs CRM', 'Each flat in Tally against the CRM'), P('checks', 'Checks', 'Daily checks on the registers'), P('reg-recon', 'Reconciling Items', 'Bank and books not yet agreeing'), P('audit', 'Audit log', 'Who changed what, and when')]],
      ['Management', [P('mgmt', 'Management dashboard', 'Today, collections, wings and inventory')]],
    ].map(([h, items]) => [h, items.filter(Boolean)]).filter(([, items]) => items.length);
    $('#page').innerHTML = `<div class="page-head"><div><h1>Reports</h1><p class="muted">Every report from the CRM and Accounts. Each one has search and Excel; tap a line to open the flat or ledger.</p></div></div>
      <div class="panel no-print" style="padding:10px 16px"><input id="rpQ" placeholder="Find a report (for example ageing, GST, salary)"></div>
      ${S.map(([h, items]) => `<section class="rp-sec"><h2 class="rp-h">${esc(h)}</h2><div class="rp-grid">${items.map((x) => `<a class="rp-card" href="${x.href}" ${x.rep ? `data-rep="${x.rep}"` : ''}><b>${esc(x.t)}</b><span>${esc(x.s)}</span></a>`).join('')}</div></section>`).join('')}`;
    document.querySelectorAll('.rp-card[data-rep]').forEach((a) => (a.onclick = () => store.set('erp_accrep', a.dataset.rep)));
    $('#rpQ').oninput = (e) => { const w = e.target.value.trim().toLowerCase(); document.querySelectorAll('.rp-sec').forEach((sec) => { let k = 0; sec.querySelectorAll('.rp-card').forEach((c) => { const sh = !w || c.textContent.toLowerCase().includes(w); c.hidden = !sh; if (sh) k++; }); sec.hidden = !k; }); };
  }

  // One report from /api/reports: filters, search, sortable table with totals, print and Excel.
  async function reportView(key) {
    const st = JSON.parse(store.get('erp_rep_' + key) || '{}');
    const f = { from: st.from || '', to: st.to || '', wing: st.wing || '', status: st.status || '', q: '', sort: null };
    const load = async () => {
      const qs = new URLSearchParams({ name: key, project: proj || '', from: f.from, to: f.to, wing: f.wing, status: f.status });
      const d = await api('/api/reports?' + qs);
      const has = (x) => (d.filters || []).includes(x);
      const statuses = has('status') ? (await api(`/api/dues?project=${proj || ''}`)).rows.map((r) => r.status).filter((v, i, a) => a.indexOf(v) === i).sort() : [];
      const fy = todayIso().slice(5, 7) >= '04' ? +todayIso().slice(0, 4) : +todayIso().slice(0, 4) - 1;
      $('#page').innerHTML = `<div class="page-head"><div><h1>${esc(d.title)}</h1><p class="muted">${esc(d.sub || '')}</p></div>
          <div class="actions no-print" style="margin:0"><a class="btn ghost" id="rvX" href="#">Export to Excel</a><button class="ghost" id="rvP">Print</button></div></div>
        <div class="panel no-print"><div class="row" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;align-items:end">
          ${has('from') ? `<div><label>From</label><input type="date" id="rvF" value="${esc(f.from)}"></div><div><label>To</label><input type="date" id="rvT" value="${esc(f.to)}"></div>` : ''}
          ${has('wing') ? `<div><label>Wing</label><select id="rvW"><option value="">Both</option><option ${f.wing === 'A' ? 'selected' : ''}>A</option><option ${f.wing === 'B' ? 'selected' : ''}>B</option></select></div>` : ''}
          ${has('status') ? `<div><label>Follow-up status</label><select id="rvS"><option value="">All</option>${statuses.map((x) => `<option ${x === f.status ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>` : ''}
          <div style="grid-column:span 2"><label>Search</label><input id="rvQ" placeholder="Search this report" value="${esc(f.q)}"></div></div>
          ${has('from') ? `<div class="tabs" style="margin:10px 0 0"><button class="tab" data-p="fy">This year (Apr ${fy}–Mar ${fy + 1})</button><button class="tab" data-p="lfy">Last year</button><button class="tab" data-p="m">This month</button><button class="tab" data-p="all">All dates</button></div>` : ''}</div>
        <div class="panel"><p class="small muted" id="rvN" style="margin:0 0 8px"></p><div class="table-wrap acc-grid" id="rvTb"></div>${d.note ? `<p class="small muted" style="margin:10px 0 0">${esc(d.note)}</p>` : ''}</div>`;
      const draw = () => {
        const body = d.rows.filter((r) => !r._total), tot = d.rows.find((r) => r._total);
        let L = body.filter((r) => !f.q || d.cols.some((c) => String(r[c.k] ?? '').toLowerCase().includes(f.q)));
        if (f.sort) { const c = d.cols.find((x) => x.k === f.sort); L = L.slice().sort((a, b) => (c.t === 'm' || c.t === 'n' ? (Number(b[c.k]) || 0) - (Number(a[c.k]) || 0) : String(a[c.k] ?? '').localeCompare(String(b[c.k] ?? '')))); }
        const t2 = tot && f.q ? Object.fromEntries(d.cols.map((c, i) => [c.k, i === 0 ? 'Total (shown)' : (c.t === 'm' || (c.t === 'n' && !c.noSum)) ? L.reduce((a, r) => a + (Number(r[c.k]) || 0), 0) : ''])) : tot;
        const cell = (r, c) => { const v = r[c.k]; return c.t === 'm' ? (v || v === 0 ? (v ? inr(v) : '—') : '') : c.t === 'n' ? (v ?? '') : c.t === 'd' ? (v ? fmtD(v) : '') : esc(v ?? ''); };
        $('#rvN').textContent = `${L.length} line${L.length === 1 ? '' : 's'} · tap a heading to sort${L.some((r) => r._href || r._ledger) ? ', a line to open it' : ''}`;
        $('#rvTb').innerHTML = `<table><tr>${d.cols.map((c) => `<th class="${c.t === 'm' || c.t === 'n' ? 'num' : ''}" data-k="${c.k}" style="cursor:pointer">${esc(c.l)}${f.sort === c.k ? ' ▾' : ''}</th>`).join('')}</tr>
          ${L.slice(0, 2000).map((r, i) => `<tr class="${r._href || r._ledger ? 'clickable' : ''}" data-i="${body.indexOf(r)}">${d.cols.map((c) => `<td class="${c.t === 'm' || c.t === 'n' ? 'num' : ''}">${cell(r, c)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${d.cols.length}" class="muted">Nothing for these filters.</td></tr>`}
          ${t2 ? `<tr class="tot">${d.cols.map((c) => `<td class="${c.t === 'm' || c.t === 'n' ? 'num' : ''}"><b>${cell(t2, c)}</b></td>`).join('')}</tr>` : ''}</table>`;
        $('#rvTb').querySelectorAll('th[data-k]').forEach((th) => (th.onclick = () => { f.sort = th.dataset.k; draw(); }));
        $('#rvTb').querySelectorAll('tr.clickable').forEach((tr) => (tr.onclick = () => { const r = body[+tr.dataset.i]; if (r._ledger) openLedger(r._ledger.reg, r._ledger.col, r._ledger.v, f.from, f.to); else if (r._href) go(r._href); }));
        $('#rvX').href = '/api/reports?' + new URLSearchParams({ name: key, project: proj || '', from: f.from, to: f.to, wing: f.wing, status: f.status, q: f.q, export: 'xlsx' });
      };
      const save = () => { store.set('erp_rep_' + key, JSON.stringify({ from: f.from, to: f.to, wing: f.wing, status: f.status })); load(); };
      if ($('#rvF')) { $('#rvF').onchange = (e) => { f.from = e.target.value; save(); }; $('#rvT').onchange = (e) => { f.to = e.target.value; save(); }; }
      if ($('#rvW')) $('#rvW').onchange = (e) => { f.wing = e.target.value; save(); };
      if ($('#rvS')) $('#rvS').onchange = (e) => { f.status = e.target.value; save(); };
      $('#rvQ').oninput = (e) => { f.q = e.target.value.trim().toLowerCase(); draw(); };
      $('#rvP').onclick = () => print();
      document.querySelectorAll('.tab[data-p]').forEach((b) => (b.onclick = () => { const t = todayIso(); if (b.dataset.p === 'fy') { f.from = `${fy}-04-01`; f.to = `${fy + 1}-03-31`; } else if (b.dataset.p === 'lfy') { f.from = `${fy - 1}-04-01`; f.to = `${fy}-03-31`; } else if (b.dataset.p === 'm') { f.from = t.slice(0, 8) + '01'; f.to = t; } else { f.from = ''; f.to = ''; } save(); }));
      draw();
    };
    $('#page').innerHTML = '<p class="muted">Working it out…</p>';
    await load();
  }

  // Changes waiting for approval (receipt amount, date or split; agreement value; buyer name).
  async function changesPage() {
    const tab = store.get('erp_chg') || 'pending';
    const d = await api('/api/changes?status=' + tab);
    const L = { pending: 'Waiting for approval', approved: 'Approved', rejected: 'Rejected', all: 'All' };
    $('#page').innerHTML = `<div class="page-head"><div><h1>Change approvals</h1><p class="muted">${d.approver ? 'Changes asked for by Head CRM and Head Accounts. Nothing changes until you approve; each one is kept in the audit log.' : 'The changes you asked for. Rafi Sir or Sameer approves each one; nothing changes before that.'}</p></div></div>
      <div class="tabs">${Object.keys(L).map((k) => `<button class="tab ${k === tab ? 'on' : ''}" data-t="${k}">${L[k]}${k === 'pending' && d.pending ? ` (${d.pending})` : ''}</button>`).join('')}</div>
      <div class="panel table-wrap"><table><tr><th>Asked</th><th>Flat</th><th>What</th><th>Change</th><th>Reason</th><th>Asked by</th><th>Status</th><th></th></tr>
      ${d.rows.map((c) => `<tr><td class="small">${fmtDate(c.requested_at)}</td><td><b>${esc(c.unit_no || '')}</b></td><td>${esc({ receipt: 'Receipt', 'booking-av': 'Agreement value', 'buyer-name': 'Buyer name' }[c.kind] || c.kind)}</td>
        <td class="small" style="white-space:pre-line">${esc(c.summary || '')}</td><td class="small">${esc(c.reason)}</td><td>${esc(c.requested_by_name || '')}</td>
        <td>${c.status === 'pending' ? '<span class="pill warn">Waiting</span>' : c.status === 'approved' ? `<span class="pill good">Approved</span><div class="small muted">${esc(c.decided_by_name || '')}</div>` : `<span class="pill bad">Rejected</span><div class="small muted">${esc(c.decided_by_name || '')}${c.decision_note ? ': ' + esc(c.decision_note) : ''}</div>`}</td>
        <td class="row-acts">${c.status === 'pending' && (c.canDecide ?? d.approver) ? `<button class="small" data-ap="${c.id}">Approve</button> <button class="ghost small" data-rj="${c.id}">Reject</button>` : ''}${c.booking_id ? ` <a class="btn link small" href="#/booking/${c.booking_id}">Flat</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Nothing here.</td></tr>'}</table></div>`;
    document.querySelectorAll('.tab[data-t]').forEach((t) => (t.onclick = () => { store.set('erp_chg', t.dataset.t); changesPage(); }));
    document.querySelectorAll('[data-ap]').forEach((x) => (x.onclick = async () => { x.disabled = true; try { await api('/api/changes', { action: 'decide', id: +x.dataset.ap, approve: true }); toast('Approved: the change is made.'); changesPage(); } catch (e) { alert(e.message); x.disabled = false; } }));
    document.querySelectorAll('[data-rj]').forEach((x) => (x.onclick = async () => { const note = prompt('Why is it rejected? (the person who asked sees this)'); if (note === null) return; try { await api('/api/changes', { action: 'decide', id: +x.dataset.rj, approve: false, note }); toast('Rejected.'); changesPage(); } catch (e) { alert(e.message); } }));
  }

  // Ageing & cancellation notices (Rafi Sir, 1 Dec 2026): flats whose oldest unpaid instalment is older than 30/60/90/120
  // days; tick buyers to send the notice of default and intention to cancel (as per the agreement where registered, as per
  // the allotment letter where not), by email from legal@ and as one PDF to print for registered post.
  async function noticesPage() {
    const [L, N] = await Promise.all([api(`/api/ledger?project=${proj}`), api(`/api/notices?project=${proj}`)]);
    const notice = new Map(N.rows.map((n) => [n.booking_id, n]));
    const st = JSON.parse(store.get('erp_notices') || '{}');
    const f = { days: st.days || 90, show: st.show || 'all', wing: st.wing || '', q: '' };
    const picked = new Set();
    const all = L.rows.filter((r) => toNum(r.overdue) > 0 && r.days_overdue != null && !r.sample);
    const tdy = todayIso();
    const state = (r) => { const n = notice.get(r.booking_id); if (!n) return null; return { n, over: String(n.cure_until).slice(0, 10) < tdy }; };
    const wings = [...new Set(all.map((r) => r.building).filter(Boolean))].sort();
    if (f.wing && !wings.includes(f.wing)) f.wing = '';
    const inWing = (r) => !f.wing || r.building === f.wing;
    const tiles = () => [30, 60, 90, 120].map((t) => { const x = all.filter(inWing).filter((r) => r.days_overdue > t); return [t, x.length, x.reduce((a, r) => a + toNum(r.overdue), 0)]; });
    const counts = [30, 60, 90, 120].map((t) => { const x = all.filter((r) => r.days_overdue > t); return [t, x.length, x.reduce((a, r) => a + toNum(r.overdue), 0)]; });
    $('#page').innerHTML = `<div class="page-head"><div><h1>Ageing &amp; cancellation notices</h1><p class="muted">Flats whose oldest unpaid instalment is older than the days you pick. Tick buyers to send a notice of default and intention to cancel: by email from ${esc(N.legal || 'the legal@ mailbox')} and as one PDF to print for registered post. The buyer gets ${N.cureDays} days; the cancellation itself still goes to Management.</p></div>
        <div class="actions" style="margin:0"><a class="btn ghost" id="ntX" href="#">Export to Excel</a></div></div>
      ${N.legal ? '' : '<div class="panel" style="border-color:#E8B04A"><b>The legal@ mailbox is not connected yet.</b> Notices can be saved and printed; email starts once LEGAL_SMTP_USER and LEGAL_SMTP_PASS are added in Vercel.</div>'}
      <div class="kpis" id="ntK">${counts.map(([t, n, a]) => `<button type="button" class="kpi ntk ${t === f.days ? 'on' : ''}" data-t="${t}" style="text-align:left;cursor:pointer"><b>${n} flats</b><span>over ${t} days · ${cr(a)} overdue</span></button>`).join('')}</div>
      <div class="panel"><div class="row no-print" style="grid-template-columns:160px 140px 200px 1fr;gap:10px;align-items:end">
        <div><label>Overdue more than</label><select id="ntD">${[30, 60, 90, 120].map((t) => `<option value="${t}" ${t === f.days ? 'selected' : ''}>${t} days</option>`).join('')}</select></div>
        <div><label>Wing</label><select id="ntW"><option value="">All wings</option>${wings.map((w) => `<option value="${esc(w)}" ${w === f.wing ? 'selected' : ''}>${esc(w)} Wing</option>`).join('')}</select></div>
        <div><label>Notice</label><select id="ntS"><option value="all">All</option><option value="none">No notice yet</option><option value="sent">Notice sent, period running</option><option value="over">Period over: ready to cancel</option></select></div>
        <div><label>Search</label><input id="ntQ" placeholder="Flat or buyer"></div></div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:8px 0"><p class="small muted" id="ntN" style="margin:0"></p><button class="ghost small no-print" id="ntTA" type="button">Tick all</button></div><div class="table-wrap" id="ntT"></div></div>
      <div class="sticky-act no-print" id="ntA" style="position:sticky;bottom:0;background:var(--panel,#fff);border-top:1px solid #ddd;padding:10px 0;display:none;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap">
        <b id="ntC"></b><div class="actions" style="margin:0"><button class="ghost" id="ntClr">Clear</button><button class="ghost" id="ntPv">See the notice</button><button class="ghost" id="ntPr" hidden>Print notices</button>${N.canSend ? '<button id="ntGo">Send notices…</button>' : '<span class="small muted">Head CRM or Management sends the notices.</span>'}</div></div>`;
    $('#ntS').value = f.show;
    const list = () => all.filter(inWing).filter((r) => r.days_overdue > f.days).filter((r) => { const s = state(r); return f.show === 'all' || (f.show === 'none' && !s) || (f.show === 'sent' && s && !s.over) || (f.show === 'over' && s && s.over); })
      .filter((r) => !f.q || `${r.unit_no} ${r.buyers}`.toLowerCase().includes(f.q)).sort((a, b) => b.days_overdue - a.days_overdue);
    const pill = (d) => `<span class="pill ${d > 120 ? 'bad' : d > 90 ? 'warn' : 'grey'}">${d}</span>`;
    const stTxt = (r) => { const s = state(r); if (!s) return '—'; const n = s.n; return `<span class="pill ${s.over ? 'bad' : 'warn'}" title="${esc(n.ref_no)}">${s.over ? 'Ready to cancel' : 'Sent ' + fmtD(String(n.notice_date).slice(0, 10))}</span><div class="small muted">${n.emailed_to ? 'emailed' : n.email_error ? esc(n.email_error) : 'not emailed'}${n.printed_at ? ' · printed' : ''} · till ${fmtD(String(n.cure_until).slice(0, 10))}</div>`; };
    const act = () => { const n = picked.size, a = all.filter((r) => picked.has(r.booking_id)).reduce((x, r) => x + toNum(r.overdue), 0); $('#ntA').style.display = n ? 'flex' : 'none'; $('#ntC').textContent = `${n} flat${n > 1 ? 's' : ''} ticked · ${cr(a)} overdue`;
      const sent = all.filter((r) => picked.has(r.booking_id) && state(r)); $('#ntPr').hidden = !sent.length || !N.canSend; $('#ntPr').textContent = `Print ${sent.length} notice${sent.length === 1 ? '' : 's'}`; };
    const draw = () => {
      const R = list();
      for (const id of [...picked]) if (!R.some((r) => r.booking_id === id)) picked.delete(id);
      $('#ntN').textContent = `${R.length} flats · ${cr(R.reduce((a, r) => a + toNum(r.overdue), 0))} overdue · tap a flat to open it`;
      $('#ntTA').textContent = `Tick all ${R.length}`; $('#ntTA').hidden = !R.length;
      $('#ntT').innerHTML = `<table><tr><th><input type="checkbox" id="ntAll" style="width:auto" aria-label="Tick all"></th><th>Flat</th><th>Buyer</th><th class="num">Agreement value</th><th class="num">Received</th><th class="num">Overdue</th><th class="num">Days</th><th>Oldest unpaid</th><th>Last receipt</th><th>Notice</th></tr>
        ${R.map((r) => `<tr><td><input type="checkbox" class="ntc" data-b="${r.booking_id}" ${picked.has(r.booking_id) ? 'checked' : ''} style="width:auto" aria-label="Tick ${esc(r.unit_no)}"></td><td><a href="#/booking/${r.booking_id}"><b>${esc(r.unit_no)}</b></a></td><td>${esc(r.buyers || '')}</td><td class="num">${inr(r.agreement_value)}</td><td class="num">${inr(toNum(r.received_av) + toNum(r.received_tds))}</td><td class="num"><b>${inr(r.overdue)}</b></td><td class="num">${pill(r.days_overdue)}</td><td>${esc(r.oldest_stage || '')}</td><td>${r.last_receipt ? fmtD(String(r.last_receipt).slice(0, 10)) : '—'}</td><td>${stTxt(r)}</td></tr>`).join('') || '<tr><td colspan="10" class="muted">No flats past this many days.</td></tr>'}</table>`;
      $('#ntAll').checked = R.length && R.every((r) => picked.has(r.booking_id));
      $('#ntAll').onchange = (e) => { R.forEach((r) => (e.target.checked ? picked.add(r.booking_id) : picked.delete(r.booking_id))); draw(); };
      document.querySelectorAll('.ntc').forEach((c) => (c.onchange = () => { c.checked ? picked.add(+c.dataset.b) : picked.delete(+c.dataset.b); act(); }));
      tiles().forEach(([t, n, a]) => { const b = document.querySelector(`.ntk[data-t="${t}"]`); if (b) b.innerHTML = `<b>${n} flats</b><span>over ${t} days${f.wing ? ' · ' + esc(f.wing) + ' Wing' : ''} · ${cr(a)} overdue</span>`; });
      document.querySelectorAll('.ntk').forEach((b) => b.classList.toggle('on', +b.dataset.t === f.days));
      act(); store.set('erp_notices', JSON.stringify({ days: f.days, show: f.show, wing: f.wing }));
    };
    $('#ntD').onchange = (e) => { f.days = +e.target.value; draw(); };
    document.querySelectorAll('.ntk').forEach((b) => (b.onclick = () => { f.days = +b.dataset.t; $('#ntD').value = String(f.days); draw(); }));
    $('#ntS').onchange = (e) => { f.show = e.target.value; draw(); };
    $('#ntW').onchange = (e) => { f.wing = e.target.value; draw(); };
    $('#ntQ').oninput = (e) => { f.q = e.target.value.trim().toLowerCase(); draw(); };
    $('#ntClr').onclick = () => { picked.clear(); draw(); };
    $('#ntPr').onclick = () => { const l = all.filter((r) => picked.has(r.booking_id) && state(r)).map((r) => state(r).n.id); if (l.length) window.open(`/api/notices?print=${l.join(',')}`, '_blank'); };
    $('#ntTA').onclick = () => { list().forEach((r) => picked.add(r.booking_id)); draw(); };
    $('#ntPv').onclick = () => { const id = [...picked][0]; if (id) window.open(`/api/notices?preview=${id}`, '_blank'); };
    $('#ntX').onclick = (e) => { e.preventDefault(); const R = list(); const rows = [['Wing', 'Flat', 'Buyer', 'Agreement value', 'Received', 'Overdue', 'Days', 'Oldest unpaid', 'Notice', 'Notice ref', 'Period ends'], ...R.map((r) => { const s = state(r); return [r.building || '', r.unit_no, r.buyers, toNum(r.agreement_value), toNum(r.received_av) + toNum(r.received_tds), toNum(r.overdue), r.days_overdue, r.oldest_stage || '', s ? (s.over ? 'Ready to cancel' : 'Sent') : '', s ? s.n.ref_no : '', s ? String(s.n.cure_until).slice(0, 10) : '']; })];
      const csvTxt = rows.map((x) => x.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csvTxt], { type: 'text/csv' })); a.download = `Ageing over ${f.days} days${f.wing ? ' ' + f.wing + ' Wing' : ''} ${tdy}.csv`; a.click(); };
    if ($('#ntGo')) $('#ntGo').onclick = () => {
      const R = all.filter((r) => picked.has(r.booking_id)), again = R.filter((r) => state(r));
      dialog(`<h2>Send ${R.length} notice${R.length > 1 ? 's' : ''} of default</h2>
        <p class="muted">${R.map((r) => esc(r.unit_no)).join(', ')} · ${cr(R.reduce((a, r) => a + toNum(r.overdue), 0))} overdue.</p>
        <p class="small">Each buyer gets their own notice on the letterhead: as per the agreement where it is registered, as per the allotment letter where it is not. It gives ${N.cureDays} days to pay. Each is saved with its reference and shown on the flat's history.</p>
        ${again.length ? `<p class="small" style="color:#B42318">${again.map((r) => esc(r.unit_no)).join(', ')} already had a notice; a new one will be sent.</p>` : ''}
        <label class="check"><input type="checkbox" name="email" ${N.legal ? 'checked' : 'disabled'}> Email each buyer from ${esc(N.legal || 'legal@ (not connected yet)')}</label>
        <p class="small muted">Then press "Print for post" in the next window for one PDF of all the notices and the address sheet.</p>`,
      async (x) => {
        // in batches of 15 so a long list (every flat on the report) never runs past the server's time limit
        const ids = R.map((y) => y.booking_id), r = { results: [] };
        for (let k = 0; k < ids.length; k += 15) {
          toast(`Sending notices ${k + 1}–${Math.min(k + 15, ids.length)} of ${ids.length}…`);
          const part = await api('/api/notices', { action: 'send', bookingIds: ids.slice(k, k + 15), email: x.email === 'on' });
          r.results.push(...part.results);
        }
        const ok = r.results.filter((y) => y.noticeId), mailed = ok.filter((y) => y.emailedTo), notMailed = ok.filter((y) => !y.emailedTo), failed = r.results.filter((y) => !y.noticeId);
        const pr = (l) => `/api/notices?print=${l.map((y) => y.noticeId).join(',')}`;
        setTimeout(() => dialog(`<h2>${ok.length} notice${ok.length === 1 ? '' : 's'} sent</h2>
          <div class="kpis" style="margin:8px 0"><div class="kpi"><span>Emailed</span><b class="good-t">${mailed.length}</b></div><div class="kpi"><span>Not emailed: print for post</span><b class="${notMailed.length ? 'bad-t' : ''}">${notMailed.length}</b></div></div>
          ${notMailed.length ? `<p class="small">Not emailed: ${notMailed.map((y) => `<b>${esc(y.unit || '')}</b>${y.error ? ' (' + esc(y.error.replace(/: print it for registered post\.?/, '')) + ')' : ''}`).join(', ')}</p>` : ''}
          ${failed.length ? `<p class="small" style="color:#B42318">Not sent: ${failed.map((y) => `<b>${esc(y.unit || '')}</b> ${esc(y.error || '')}`).join('; ')}</p>` : ''}
          <div class="actions">${notMailed.length ? `<a class="btn" target="_blank" rel="noopener" href="${pr(notMailed)}">Print the ${notMailed.length} not emailed</a>` : ''}
            ${ok.length ? `<a class="btn ${notMailed.length ? 'ghost' : ''}" target="_blank" rel="noopener" href="${pr(ok)}">Print all ${ok.length} for registered post</a>` : ''}</div>
          <p class="small muted">Each PDF has the notices and an address sheet for the post office. You can print them again later from this page: tick the flats and press "Print notices".</p>`, async () => {}), 50);
        picked.clear(); noticesPage();
      });
    };
    draw();
  }

  async function duesPage() {
    const d = await api(`/api/dues?project=${proj || ''}`);
    const R = d.rows;
    const st0 = JSON.parse(store.get('erp_dues') || '{}');
    const f = { q: '', status: '', wing: '', due: st0.due ?? true, sort: st0.sort || 'avDue' };
    const cr2 = (v) => cr(v);
    const by = {}; for (const r of R) { if (!r.avDue) continue; const x = (by[r.status] ||= { A: 0, B: 0, n: 0, due: 0, gst: 0 }); x[r.wing] = (x[r.wing] || 0) + 1; x.n++; x.due += r.avDue; x.gst += r.gstDue; }
    const groups = Object.entries(by).sort((a, b) => b[1].due - a[1].due);
    const tone = (s) => /defaulter/i.test(s) ? 'bad' : /follow|pending|part|pdc/i.test(s) ? 'warn' : 'grey';
    const tot = groups.reduce((a, [, x]) => ({ A: a.A + (x.A || 0), B: a.B + (x.B || 0), n: a.n + x.n, due: a.due + x.due, gst: a.gst + x.gst }), { A: 0, B: 0, n: 0, due: 0, gst: 0 });
    const statuses = [...new Set(R.map((r) => r.status))].sort();
    $('#page').innerHTML = `<div class="page-head"><div><h1>Dues &amp; actions</h1><p class="muted">Outstanding balances grouped by the CRM follow-up status, and every flat with what is due. Tap a status to see its flats.</p></div>
        <div class="actions" style="margin:0"><a class="btn ghost" id="duX" href="#">Export to Excel</a><button class="ghost" id="duP">Print</button></div></div>
      <div class="panel"><h2>Outstanding by follow-up status</h2><div class="table-wrap"><table><tr><th>Status</th><th class="num">Wing A</th><th class="num">Wing B</th><th class="num">Units</th><th class="num">Balance due (AV)</th><th class="num">GST due</th></tr>
        ${groups.map(([k, x]) => `<tr class="clickable" data-s="${esc(k)}"><td><span class="pill ${tone(k)}">${esc(k)}</span></td><td class="num">${x.A || 0}</td><td class="num">${x.B || 0}</td><td class="num">${x.n}</td><td class="num"><b>${cr2(x.due)}</b></td><td class="num">${cr2(x.gst)}</td></tr>`).join('')}
        <tr class="total"><td><b>Total</b></td><td class="num"><b>${tot.A}</b></td><td class="num"><b>${tot.B}</b></td><td class="num"><b>${tot.n}</b></td><td class="num"><b>${cr2(tot.due)}</b></td><td class="num"><b>${cr2(tot.gst)}</b></td></tr></table></div></div>
      <div class="panel" id="duList"><h2>Flats</h2>
        <div class="row no-print" style="grid-template-columns:2fr 1fr 110px auto;gap:10px;align-items:end">
          <div><label>Search</label><input id="duQ" placeholder="Flat, buyer, mobile or partner"></div>
          <div><label>Follow-up status</label><select id="duS"><option value="">All statuses</option>${statuses.map((x) => `<option>${esc(x)}</option>`).join('')}</select></div>
          <div><label>Wing</label><select id="duW"><option value="">Both</option><option>A</option><option>B</option></select></div>
          <label class="small" style="display:flex;gap:6px;align-items:center;margin-bottom:10px"><input type="checkbox" id="duD" ${f.due ? 'checked' : ''} style="width:auto"> Only flats with a balance due</label></div>
        <p class="small muted" id="duN" style="margin:8px 0"></p><div class="table-wrap" id="duT"></div></div>`;
    const cols = [['unit', 'Flat'], ['status', 'Follow-up status'], ['buyer', 'Buyer'], ['phone', 'Mobile'], ['cp', 'Channel partner'], ['av', 'Agreement value', 1], ['demanded', 'Demanded', 1], ['received', 'Received', 1], ['avDue', 'AV due', 1], ['gstDue', 'GST due', 1], ['due', 'AV + GST due', 1], ['lastReceipt', 'Last receipt']];
    const list = () => R.filter((r) => (!f.status || r.status === f.status) && (!f.wing || r.wing === f.wing) && (!f.due || r.avDue > 0) && (!f.q || `${r.unit} ${r.buyer} ${r.phone} ${r.cp} ${r.status}`.toLowerCase().includes(f.q)));
    const draw = () => {
      const L = list().sort((a, b) => { const k = f.sort, m = cols.find((c) => c[0] === k); return m && m[2] ? b[k] - a[k] : String(a[k]).localeCompare(String(b[k])); });
      $('#duN').textContent = `${L.length} flats · AV due ${cr2(L.reduce((a, r) => a + r.avDue, 0))} · GST due ${cr2(L.reduce((a, r) => a + r.gstDue, 0))} · tap a column heading to sort, a flat to open it`;
      $('#duT').innerHTML = `<table><tr>${cols.map(([k, l, m]) => `<th class="${m ? 'num' : ''}" data-k="${k}" style="cursor:pointer">${esc(l)}${f.sort === k ? ' ▾' : ''}</th>`).join('')}</tr>
        ${L.slice(0, 600).map((r) => `<tr class="clickable" data-b="${r.id}">${cols.map(([k, , m]) => `<td class="${m ? 'num' : ''}">${k === 'unit' ? `<b>${esc(r.unit)}</b>` : k === 'status' ? `<span class="pill ${tone(r.status)}">${esc(r.status)}</span>` : k === 'lastReceipt' ? (r.lastReceipt ? fmtD(r.lastReceipt) : '—') : m ? (r[k] ? inr(r[k]) : '—') : esc(r[k] || '')}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}" class="muted">None.</td></tr>`}</table>${L.length > 600 ? '<p class="small muted">Showing 600; the Excel file has them all.</p>' : ''}`;
      $('#duT').querySelectorAll('th[data-k]').forEach((th) => (th.onclick = () => { f.sort = th.dataset.k; store.set('erp_dues', JSON.stringify({ due: f.due, sort: f.sort })); draw(); }));
      $('#duT').querySelectorAll('tr[data-b]').forEach((tr) => (tr.onclick = () => go('#/booking/' + tr.dataset.b)));
      $('#duX').href = `/api/dues?${new URLSearchParams({ project: proj || '', export: 'xlsx', q: f.q, status: f.status, wing: f.wing, due: f.due ? '1' : '' })}`;
    };
    $('#duQ').oninput = (e) => { f.q = e.target.value.trim().toLowerCase(); draw(); };
    $('#duS').onchange = (e) => { f.status = e.target.value; draw(); };
    $('#duW').onchange = (e) => { f.wing = e.target.value; draw(); };
    $('#duD').onchange = (e) => { f.due = e.target.checked; store.set('erp_dues', JSON.stringify({ due: f.due, sort: f.sort })); draw(); };
    $('#duP').onclick = () => print();
    document.querySelectorAll('tr[data-s]').forEach((tr) => (tr.onclick = () => { f.status = tr.dataset.s; $('#duS').value = f.status; draw(); $('#duList').scrollIntoView({ behavior: 'smooth' }); }));
    draw();
  }

  async function openQueries() {
    $('#page').innerHTML = '<div class="page-head"><div><h1>Open queries</h1><p class="muted">Working it out… (about half a minute)</p></div></div>';
    const d = await api(`/api/queries?project=${proj || ''}`);
    const amt = (v) => v == null || v === '' ? '' : inr(Math.round(v));
    const teams = ['All', 'CRM', 'Accounts', 'By flat'];
    const ED = { kyc: [['pan', 'PAN', 'ABCDE1234F', 120], ['email', 'Email', 'name@mail.com', 170], ['mobile', 'Mobile', '98XXXXXXXX', 120]], tds: [['flat', 'Flat', 'A-1001', 80]], nounit: [['flat', 'Flat', 'A-1001', 80]] };
    const sec = (s, i) => `<details class="panel" ${s.count && i < 2 ? 'open' : ''} data-team="${esc(s.team)}"><summary style="cursor:pointer;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b>${esc(s.title)}</b><span class="pill ${s.count ? 'bad' : 'good'}">${s.count ? s.count.toLocaleString('en-IN') + ' open' : 'None'}</span><span class="pill grey">${esc(s.team)}</span>${s.amount ? `<span class="small muted">${inr(s.amount)}</span>` : ''}</summary>
      <p class="small muted" style="margin:8px 0">${esc(s.fix)} <a href="${s.where}">Open where it is fixed →</a>${s.asOf ? ` · comparison of ${fmtD(String(s.asOf).slice(0, 10))}` : ''}</p>
      ${s.count ? `<div class="table-wrap"><table><tr><th>#</th><th>Flat</th><th>Bank</th><th>Date</th><th>Item</th><th>Detail</th><th class="num">Amount</th>${(ED[s.key] || []).map((f) => `<th>${esc(f[1])}</th>`).join('')}<th>${s.key === 'verify' ? 'Note (closes it)' : 'Note (explains it)'}</th></tr>
      ${s.rows.slice(0, 300).map((r, k) => `<tr><td>${k + 1}</td><td>${r.unit ? `<b>${esc(r.unit)}</b>` : esc(r.ref || '')}</td><td class="small">${esc(r.bank || '')}</td><td class="small">${r.date ? fmtD(r.date) : ''}</td><td>${esc(r.item || '')}</td><td class="small">${esc(r.detail || '')}</td><td class="num">${amt(r.amount)}</td>${(ED[s.key] || []).map((f) => `<td><input class="oqi" data-key="${esc(r.key)}" data-f="${f[0]}" data-w="${esc((r.unit || r.ref || '') + ' · ' + s.title)}" placeholder="${esc(f[2])}" style="min-width:${f[3]}px"></td>`).join('')}<td><input class="oqi" data-key="${esc(r.key)}" data-f="note" data-w="${esc((r.unit || r.ref || '') + ' · ' + s.title)}" placeholder="What was checked" style="min-width:200px"></td></tr>`).join('')}</table></div>${s.count > 300 ? `<p class="small muted">Showing 300 of ${s.count.toLocaleString('en-IN')}; the Excel file has them all.</p>` : ''}` : ''}</details>`;
    $('#page').innerHTML = `<div class="page-head"><div><h1>Open queries</h1><p class="muted">${d.total.toLocaleString('en-IN')} corrections still open across the CRM and Accounts${d.explained ? ` (${d.explained.toLocaleString('en-IN')} more explained in uploaded sheets)` : ''}. Download the Excel, fill the ✎ columns and upload it back to make the corrections. Each list says who fixes it and where; an item drops off by itself once it is corrected.</p></div>
      <div class="actions no-print"><a class="btn ghost" href="/api/queries?project=${proj || ''}&export=xlsx">Download Excel to correct</a><button id="oqS">Save changes</button><button class="ghost" id="oqU">Upload corrections</button><input type="file" id="oqF" accept=".xlsx" hidden><button class="ghost" id="oqP">Print</button></div></div>
      <div id="oqOut"></div>
      <div class="panel no-print"><div class="hubtabs" id="oqT">${teams.map((t, i) => `<button type="button" class="${i ? 'ghost' : ''}" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <div class="table-wrap" style="margin-top:10px"><table><tr><th>Team</th><th>Query</th><th class="num">Open</th><th class="num">Amount</th></tr>${d.sections.map((s) => `<tr><td>${esc(s.team)}</td><td>${esc(s.title)}</td><td class="num">${s.count.toLocaleString('en-IN')}</td><td class="num">${s.amount ? inr(s.amount) : ''}</td></tr>`).join('')}</table></div></div>
      ${d.sections.map(sec).join('')}
      <div class="panel" id="oqFlat" hidden><h2>Flat by flat</h2><p class="small muted">Every open item on each flat, from all the lists above, the flats with the most to fix first. Open the flat, fix each item where it says; a fixed item drops off by itself.</p>
        <div class="table-wrap"><table><tr><th>#</th><th>Flat</th><th class="num">Items</th><th>Team</th><th>What to fix</th><th class="num">Amount</th></tr>
        ${(d.byFlat || []).slice(0, 600).map((f, i) => `<tr><td>${i + 1}</td><td><b><a href="#/flats?q=${encodeURIComponent(f.unit)}">${esc(f.unit)}</a></b></td><td class="num">${f.items.length}</td><td class="small">${esc(f.teams.join(' + '))}</td>
          <td class="small">${f.items.map((x) => `<div><a href="${x.where}">${esc(x.list)}</a>: ${esc(x.item)}${x.detail ? ` <span class="muted">· ${esc(x.detail)}</span>` : ''}${x.amount ? ` · ${amt(Math.abs(x.amount))}` : ''}</div>`).join('')}</td><td class="num">${f.amount ? inr(f.amount) : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No flat has anything open.</td></tr>'}</table></div></div>`;
    if (d.trend && d.trend.length > 1) { const a = d.trend[0], z = d.trend[d.trend.length - 1]; $('#page h1').insertAdjacentHTML('afterend', `<p class="small"><b>${z.total.toLocaleString('en-IN')}</b> open today · <b>${a.total.toLocaleString('en-IN')}</b> on ${fmtD(a.d)} · ${a.total - z.total >= 0 ? `${(a.total - z.total).toLocaleString('en-IN')} cleared` : `${(z.total - a.total).toLocaleString('en-IN')} more`} since then</p>`); }
    $('#oqP').onclick = () => print();
    $('#oqS').onclick = async (e) => {
      const M = {};
      document.querySelectorAll('input.oqi').forEach((i) => { const v = i.value.trim(); if (!v) return; const k = i.dataset.key; (M[k] ||= { key: k, where: i.dataset.w })[i.dataset.f] = v; });
      const rows = Object.values(M);
      if (!rows.length) return toast('Type a correction or a note first.');
      e.target.disabled = true;
      try {
        const r = await api('/api/queries', { action: 'save', project: proj, rows, apply: true });
        if (r.errors.length) { $('#oqOut').innerHTML = `<div class="panel"><p class="bad-t">Nothing was saved. Please correct:</p><ul class="small">${r.errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`; scrollTo(0, 0); e.target.disabled = false; return; }
        toast(`Saved ${r.changes.length} change${r.changes.length === 1 ? '' : 's'}.`); openQueries();
      } catch (x) { alert(x.message); e.target.disabled = false; }
    };
    $('#oqU').onclick = () => $('#oqF').click();
    $('#oqF').onchange = async (ev) => {
      const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
      if (f.size > 3e6) return alert('The file is over 3 MB.');
      const file = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(f); });
      const box = $('#oqOut'); box.innerHTML = '<div class="panel"><p class="muted">Reading the file…</p></div>';
      try {
        const r = await api('/api/queries', { action: 'upload', project: proj, file });
        const W = { PAN: 'PAN', Email: 'Email', Mobile: 'Mobile', Flat: 'Flat', Checked: 'Closed as checked', Explained: 'Explained' };
        const by = {}; r.changes.forEach((c) => { by[c.what] = (by[c.what] || 0) + 1; });
        box.innerHTML = `<div class="panel"><h2>Corrections in ${esc(f.name)}</h2>
          ${r.errors.length ? `<p class="bad-t">${r.errors.length} line(s) need fixing in the file first; nothing is saved until they are right:</p><ul class="small">${r.errors.slice(0, 50).map((e) => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
          <p>${r.changes.length ? Object.entries(by).map(([k, v]) => `${v} × ${esc(W[k] || k)}`).join(' · ') : 'No corrections found: fill the ✎ columns and upload again.'}</p>
          ${r.changes.length ? `<div class="table-wrap"><table><tr><th>Where</th><th>Change</th><th>Value</th></tr>${r.changes.slice(0, 300).map((c) => `<tr><td class="small">${esc(c.where)}</td><td>${esc(W[c.what] || c.what)}</td><td class="small">${esc(c.value)}</td></tr>`).join('')}</table></div>` : ''}
          ${r.changes.length && !r.errors.length ? `<div class="actions"><button id="oqA">Save these ${r.changes.length} corrections</button><button class="ghost" id="oqC">Cancel</button></div>` : ''}</div>`;
        if ($('#oqC')) $('#oqC').onclick = () => { box.innerHTML = ''; };
        if ($('#oqA')) $('#oqA').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Saving…';
          try { const x = await api('/api/queries', { action: 'upload', project: proj, file, apply: true }); toast(`Saved ${x.changes.length} corrections.`); openQueries(); } catch (y) { alert(y.message); e.target.disabled = false; e.target.textContent = 'Save'; } };
      } catch (x) { box.innerHTML = `<div class="panel"><p class="bad-t">${esc(x.message)}</p></div>`; }
    };
    $('#oqT').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const t = b.dataset.t;
      $('#oqT').querySelectorAll('button').forEach((x) => x.classList.toggle('ghost', x !== b));
      document.querySelectorAll('details[data-team]').forEach((x) => { x.hidden = t === 'By flat' || (t !== 'All' && !x.dataset.team.includes(t)); });
      $('#oqFlat').hidden = t !== 'By flat'; };
  }

  async function accChecks() {
    const d = await api(`/api/accounts?view=checks&project=${proj || ''}`);
    const lastM = (() => { const t = new Date(Date.now() + 5.5 * 3600e3); t.setUTCDate(0); return t.toISOString().slice(0, 7); })();
    const bad = d.rows.filter((x) => x.result === 'Check').length;
    const closeBox = `<div class="panel"><h2>Close the month</h2><p class="small muted" style="margin:0 0 8px">${d.closed ? `The books are closed up to <b>${fmtD(d.closed.date)}</b> (by ${esc(d.closed.by || '')}, ${fmtD(String(d.closed.at).slice(0, 10))}). An entry dated on or before that day can be changed only by Head Accounts, with a reason, and it is marked in the audit log.` : 'No month is closed yet. Once a month is closed, entries dated in it can be changed only by Head Accounts, with a reason.'}</p>
      ${d.can.manage ? `<div class="row" style="grid-template-columns:180px auto auto;align-items:end;justify-content:start"><div><label>Month</label><input type="month" id="clm" value="${lastM}" max="${lastM}"></div><button id="closeM">Close the month</button>${d.closed ? '<button class="ghost" id="reopenM">Reopen to an earlier month</button>' : ''}</div>${bad ? `<p class="small bad-t" style="margin:6px 0 0">${bad} check${bad > 1 ? 's say' : ' says'} Check. Fix ${bad > 1 ? 'them' : 'it'} before closing.</p>` : ''}` : ''}</div>`;
    $('#page').innerHTML = `<div class="page-head"><div><h1>Checks</h1><p class="muted">Month end: every line in the Result column should say OK. If one says Check, fix the entry it points to. "For review" lines are not expected to be zero; they are explained unit by unit on the reports.</p></div></div>
      ${closeBox}
      <div class="panel" id="caPack"><h2>Monthly pack for the CA</h2><p class="muted small">Loading…</p></div>
      <div class="panel" id="ckT"><div class="table-wrap"><table><tr><th>#</th><th>Check</th><th class="num">Figure</th><th>Result</th><th>What it means</th></tr>
        ${d.rows.map((x, i) => `<tr${x.detail ? ` class="clickable" data-ck="${i}" title="Tap to see the entries"` : ''}><td>${i + 1}</td><td>${esc(x.check)}${x.detail ? `<div class="small"><a href="#" data-ck="${i}">▸ Show the ${x.detail.reduce((a, y) => a + y.count, 0).toLocaleString('en-IN')} entries</a></div>` : ''}</td><td class="num">${typeof x.figure === 'number' ? x.figure.toLocaleString('en-IN') : esc(x.figure)}</td><td>${x.result === 'OK' ? '<span class="pill good">OK</span>' : x.result === 'Check' ? '<span class="pill bad">Check</span>' : '<span class="pill grey">For review</span>'}</td><td class="small">${esc(x.means || '')}</td></tr>
          ${x.detail ? `<tr data-ckd="${i}" hidden><td></td><td colspan="4"><div class="table-wrap"><table class="small"><tr><th>${x.detail[0].col === 'head' ? 'Head' : x.detail[0].col === 'unit_no' ? 'Unit' : x.detail[0].col === null && x.detail[0].reg === 'receipts' && /unit/i.test(x.check) ? 'Payer' : 'Entry'}</th><th class="num">Entries</th><th class="num">Amount</th><th>IDs (tap one to open it)</th><th></th></tr>
            ${x.detail.map((y) => `<tr><td>${esc(y.label)}</td><td class="num">${y.count}</td><td class="num">₹${Number(y.amount).toLocaleString('en-IN')}</td><td>${y.ids.map((id) => `<a href="#" class="ckid" data-reg="${y.reg}" data-id="${esc(id)}">${esc(id)}</a>`).join(', ')}${y.count > y.ids.length ? ` and ${y.count - y.ids.length} more` : ''}</td><td>${y.col ? `<a href="#" class="ckall" data-reg="${y.reg}" data-col="${y.col}" data-v="${esc(y.value)}">Open all ${y.count}</a>` : ''}</td></tr>`).join('')}</table></div></td></tr>` : ''}`).join('')}</table></div></div>`;
    (async () => {
      const P = await api('/api/accounts?view=capack').catch(() => null); const box = $('#caPack'); if (!box) return;
      if (!P) { box.remove(); return; } // a login without the CA pack (Head CRM on Checks) does not see a panel stuck on Loading
      const S = P.settings, lm = (() => { const t = new Date(Date.now() + 5.5 * 3600e3); t.setUTCDate(0); return t.toISOString().slice(0, 7); })();
      box.innerHTML = `<h2>Monthly pack for the CA</h2><p class="small muted" style="margin:0 0 8px">On the ${S.day || 5}th of every month the ERP emails the CA one Excel file for the month before: a summary of GST, TDS and RERA collections, and the month's Receipts, Payments Out, TDS entries, PDCs and Daily Bank Balance entries.${P.live ? '' : ' <b>Test version: it goes only to the test email address in Letter settings.</b>'}</p>
        ${P.last.length ? `<p class="small">Sent: ${P.last.map((x) => `${esc(x.month)} on ${fmtD(String(x.at).slice(0, 10))} to ${esc((x.to || []).join(', '))}${x.test ? ' (test)' : ''}`).join(' · ')}</p>` : '<p class="small muted">Not sent yet.</p>'}
        ${d.can.manage ? `<div class="row" style="grid-template-columns:1fr 1fr 160px;align-items:end"><div><label>CA's email</label><input id="cpTo" value="${esc(S.to || '')}" placeholder="ca@firm.com"></div><div><label>CC</label><input id="cpCc" value="${esc(S.cc || '')}"></div><div><label>Send by itself</label><select id="cpOn"><option value="1">Yes, on the ${S.day || 5}th</option><option value="0" ${S.on === false ? 'selected' : ''}>No</option></select></div></div>
        <div class="actions"><button class="ghost" id="cpSave">Save</button><a class="btn ghost" href="/api/accounts?view=capack&download=${lm}">Download ${lm}</a><button id="cpSend">Send ${lm} now</button></div>` : `<div class="actions"><a class="btn ghost" href="/api/accounts?view=capack&download=${lm}">Download ${lm}</a></div>`}`;
      if ($('#cpSave')) $('#cpSave').onclick = async () => { try { await api('/api/accounts', { action: 'ca-pack', to: $('#cpTo').value, cc: $('#cpCc').value, on: $('#cpOn').value === '1' }); toast('Saved.'); } catch (e) { alert(e.message); } };
      if ($('#cpSend')) $('#cpSend').onclick = async (e) => { e.target.disabled = true; try { const r = await api('/api/accounts', { action: 'ca-pack', send: true, month: lm }); toast('Sent to ' + r.to.join(', ') + (r.test ? ' (test address)' : '')); accChecks(); } catch (x) { e.target.disabled = false; alert(x.message); } };
    })();
    const openReg = (reg, patch) => { const k = accKey(reg), cur = JSON.parse(store.get(k) || '{}'); store.set(k, JSON.stringify({ ...cur, q: '', filter: '', from: '', to: '', m: {}, by: '', ...patch })); location.hash = '#/reg-' + reg; };
    $('#ckT').addEventListener('click', (e) => {
      const id = e.target.closest('a.ckid'); if (id) { e.preventDefault(); return openReg(id.dataset.reg, { q: id.dataset.id }); }
      const all = e.target.closest('a.ckall'); if (all) { e.preventDefault(); return openReg(all.dataset.reg, { m: { [all.dataset.col]: all.dataset.v || '(blank)' } }); }
      const t = e.target.closest('[data-ck]'); if (!t || e.target.closest('a:not([data-ck])')) return; e.preventDefault();
      const row = document.querySelector(`tr[data-ckd="${t.dataset.ck}"]`); if (!row) return; row.hidden = !row.hidden;
      const a = document.querySelector(`a[data-ck="${t.dataset.ck}"]`); if (a) a.textContent = a.textContent.replace(/^[▸▾] (Show|Hide)/, row.hidden ? '▸ Show' : '▾ Hide');
    });
    if ($('#closeM')) $('#closeM').onclick = async () => { const m = $('#clm').value; if (bad && !confirm(`${bad} checks still say Check. Close ${m} anyway?`)) return; if (!confirm(`Close the books for ${m}? Entries dated in it can then be changed only by Head Accounts, with a reason.`)) return; try { await api('/api/accounts', { action: 'close-month', month: m }); toast('Month closed.'); accChecks(); } catch (e) { alert(e.message); } };
    if ($('#reopenM')) $('#reopenM').onclick = async () => { const m = prompt('Reopen the books back to the end of which month? (YYYY-MM, before the one closed now)'); if (!m) return; const why = prompt('Why are the books being reopened?'); if (!why) return; try { await api('/api/accounts', { action: 'close-month', month: m.trim(), reopen: true, reason: why }); toast('Books reopened.'); accChecks(); } catch (e) { alert(e.message); } };
  }

  // Payments by Head: the accounts sheet's pivot. Heads down the side, months across, the total for the months chosen
  // and the project till date. Tap an amount to see those payments in the register.
  async function accByHead(out) {
    const st = JSON.parse(store.get('erp_byhead') || '{}');
    const L = await api('/api/accounts?view=lists');
    const qs = new URLSearchParams({ view: 'report', name: 'byHead', from: st.from || '', to: st.to || '', bank: st.bank || '' });
    const d = await api('/api/accounts?' + qs);
    const ml = (m) => { const [y, mo] = m.split('-'); return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+mo - 1]}-${y.slice(2)}`; };
    const t = todayIso(), fy = +t.slice(5, 7) >= 4 ? +t.slice(0, 4) : +t.slice(0, 4) - 1;
    const amt = (v) => (v ? Math.round(v).toLocaleString('en-IN') : '0');
    const grid = (title, B, reg, col) => `<div class="panel"><h2>${esc(title)}</h2><div class="table-wrap acc-grid byhead"><table>
      <tr><th>Cash Flow Head</th>${d.months.map((m) => `<th class="num">${ml(m)}</th>`).join('')}<th class="num">Total ${ml(d.from)} to ${ml(d.to)}</th><th class="num">Project till date</th></tr>
      ${[...B.rows, B.total].map((x) => { const tot = x.head === 'Total'; return `<tr class="${tot ? 'tot' : ''}"><td>${tot ? '<b>Total</b>' : `<a href="#" class="bhl" data-reg="${reg}" data-col="${col}" data-h="${esc(x.head)}" title="Open this head's ledger for the months shown">${esc(x.head)}</a>`}</td>${d.months.map((m) => `<td class="num">${!tot && x.months[m] ? `<a href="#" class="bh" data-reg="${reg}" data-col="${col}" data-h="${esc(x.head)}" data-m="${m}">${amt(x.months[m])}</a>` : amt(x.months[m])}</td>`).join('')}<td class="num"><b>${amt(x.total)}</b></td><td class="num"><b>${amt(x.tillDate)}</b></td></tr>`; }).join('')}
      </table></div></div>`;
    out.innerHTML = `<div class="panel"><div class="row" style="grid-template-columns:repeat(auto-fill,minmax(170px,1fr));align-items:end;gap:10px">
        <div><label>From month</label><input type="month" id="bhf" value="${esc(d.from)}"></div><div><label>To month</label><input type="month" id="bht" value="${esc(d.to)}"></div>
        <div><label>Bank account</label><select id="bhb"><option value="">All banks</option>${(L.lists.bank || []).map((b) => `<option ${b === d.bank ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></div>
        <div><button class="ghost" id="bhgo">Show</button></div></div>
      <div class="tabs" style="margin:10px 0 0"><button class="tab" data-p="fy">This year (Apr ${fy}–Mar ${fy + 1})</button><button class="tab" data-p="lfy">Last year</button><button class="tab" data-p="m">This month</button><button class="tab" data-p="all">All months</button></div>
      <div style="display:flex;gap:10px;align-items:center;margin-top:10px"><p class="small muted" style="margin:0;flex:1">Live from Receipts and Payments Out. Bounced cheques are left out of the receipts. "Project till date" is everything since the first entry${d.bank ? ' in this bank' : ''}, whatever months are shown. Tap an amount to see those entries.</p>
        <button class="ghost small" id="bhp">Print</button><a class="btn ghost small" href="/api/accounts?${new URLSearchParams({ ...Object.fromEntries(qs), export: 'xlsx' })}">Export to Excel</a></div></div>
      <div class="panel no-print" style="padding:10px 16px"><input id="bhq" placeholder="Search a head (for example Salary, SRA, Mandal)"></div>
      <div id="bhgrids">${grid('PAYMENTS (money out)', d.payments, 'payments', 'head')}${grid('RECEIPTS (money in, excluding bounced cheques)', d.receipts, 'receipts', 'head')}${grid('CUSTOMER RECEIPTS BY PAYMENT HEAD (AV / GST / SDR)', d.customer, 'receipts', 'payment_head')}</div>`;
    const save = (o) => { store.set('erp_byhead', JSON.stringify({ ...st, ...o })); accByHead(out); };
    $('#bhgo').onclick = () => save({ from: $('#bhf').value, to: $('#bht').value, bank: $('#bhb').value });
    $('#bhb').onchange = () => $('#bhgo').click();
    const mm = t.slice(0, 7);
    document.querySelectorAll('.tab[data-p]').forEach((b) => (b.onclick = () => save(b.dataset.p === 'fy' ? { from: `${fy}-04`, to: `${fy + 1}-03` } : b.dataset.p === 'lfy' ? { from: `${fy - 1}-04`, to: `${fy}-03` } : b.dataset.p === 'm' ? { from: mm, to: mm } : { from: '', to: '' })));
    $('#bhq').oninput = (e) => { const w = e.target.value.trim().toLowerCase(); document.querySelectorAll('#bhgrids tr').forEach((tr) => { if (tr.querySelector('th') || tr.classList.contains('tot')) return; tr.hidden = !!w && !tr.textContent.toLowerCase().includes(w); }); };
    document.querySelectorAll('a.bhl').forEach((a) => (a.onclick = (e) => {
      e.preventDefault(); const [y, mo] = d.to.split('-').map(Number), last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      const k = accKey(a.dataset.reg), cur = JSON.parse(store.get(k) || '{}');
      store.set(k, JSON.stringify({ ...cur, q: '', filter: '', from: d.from ? `${d.from}-01` : '', to: d.to ? `${d.to}-${String(last).padStart(2, '0')}` : '', m: { ...(d.bank ? { bank: d.bank } : {}), [a.dataset.col]: a.dataset.h === '(no head)' ? '(blank)' : a.dataset.h }, by: '' }));
      location.hash = '#/reg-' + a.dataset.reg;
    }));
    document.querySelectorAll('a.bh').forEach((a) => (a.onclick = (e) => {
      e.preventDefault(); const [y, mo] = a.dataset.m.split('-').map(Number), last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      const k = accKey(a.dataset.reg), cur = JSON.parse(store.get(k) || '{}');
      store.set(k, JSON.stringify({ ...cur, q: '', filter: '', from: `${a.dataset.m}-01`, to: `${a.dataset.m}-${String(last).padStart(2, '0')}`, m: { ...(d.bank ? { bank: d.bank } : {}), [a.dataset.col]: a.dataset.h === '(no head)' ? '(blank)' : a.dataset.h }, by: '' }));
      location.hash = '#/reg-' + a.dataset.reg;
    }));
    $('#bhp').onclick = () => {
      const w = window.open('', '_blank'); if (!w) return alert('Allow pop-ups for the ERP to print.');
      const css = 'body{font:10px Arial,sans-serif;margin:16px;color:#111}h1{font-size:15px;margin:0 0 4px}h2{font-size:12px;margin:14px 0 4px}p{margin:0 0 8px;color:#444}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:2px 4px;text-align:right;white-space:nowrap}th:first-child,td:first-child{text-align:left;white-space:normal}th{background:#f2f4f7}tr.tot td{font-weight:700;background:#f7f7f7}a{color:inherit;text-decoration:none}@page{size:A3 landscape;margin:10mm}';
      w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Payments by Head ${esc(d.from)} to ${esc(d.to)}</title><style>${css}</style></head><body><h1>Receipts and payments by cash flow head, by month${d.bank ? ' · ' + esc(d.bank) : ''}</h1><p>${ml(d.from)} to ${ml(d.to)} · printed ${fmtD(t)}. Bounced cheques are left out of the receipts.</p>${$('#bhgrids').innerHTML.replace(/<div class="panel">/g, '<div>')}</body></html>`);
      w.document.close(); setTimeout(() => w.print(), 300);
    };
  }
  // Opens a register (Receipts, Payments Out) filtered to one payee, head or flat: that payee's or head's ledger.
  function openLedger(reg, col, v, from = '', to = '') {
    const k = accKey(reg), cur = JSON.parse(store.get(k) || '{}');
    const m = col === 'unit_no' ? {} : { [col]: v === '(no payee)' || v === '(no head)' ? '(blank)' : v };
    store.set(k, JSON.stringify({ ...cur, q: col === 'unit_no' ? v : '', filter: '', from, to, m, by: '' }));
    location.hash = '#/reg-' + reg;
  }
  async function accReports() {
    const tab0 = store.get('erp_accrep'), tab = ['units', 'tds', 'bounced'].includes(tab0) || !tab0 ? 'byHead' : tab0;
    const T = [['byHead', 'Payments by head'], ['gst', 'GST report'], ['sdr', 'SDR report'], ['payees', 'Payees'], ['partners', 'Channel partner accounts'], ['vendorBills', 'Vendor bills'], ['register', 'Salary & expense register'], ['tally', 'Tally export']];
    $('#page').innerHTML = `<div class="page-head"><div><h1>Accounts reports</h1><p class="muted">The report tabs of the accounts sheet, worked out live from the registers.</p></div></div>
      <div class="tabs">${T.map(([k, l]) => `<button class="tab ${k === tab ? 'on' : ''}" data-t="${k}">${l}</button>`).join('')}</div><div id="rep"><div class="panel muted">Loading…</div></div>`;
    document.querySelectorAll('.tab[data-t]').forEach((b) => (b.onclick = () => { store.set('erp_accrep', b.dataset.t); accReports(); }));
    const out = $('#rep');
    // a column with a 4th item {reg, col} links each value to that register filtered to it (the payee's or head's ledger)
    const cell = (v, t, L) => { const txt = t === 'm' ? (v ? inr(v) : '—') : t === 'n' ? (v ?? '') : esc(v ?? ''); return L && v && v !== 'Total' ? `<a href="#" class="led" data-reg="${L.reg}" data-col="${L.col}" data-v="${esc(v)}" title="Open the ledger">${txt}</a>` : txt; };
    const table = (cols, rows, opts = {}) => `<div class="panel">${opts.head || ''}<div class="row no-print" style="grid-template-columns:1fr auto;align-items:center;margin:0 0 8px"><input class="repq" placeholder="Search this report"><span class="small muted repn">${rows.length} rows</span></div><div class="table-wrap acc-grid"><table><tr>${cols.map(([l, , t]) => `<th class="${t ? 'num' : ''}">${esc(l)}</th>`).join('')}</tr>
      ${rows.slice(0, opts.limit || 1500).map((r) => `<tr>${cols.map(([, f, t, L]) => `<td class="${t ? 'num' : ''}">${cell(f(r), t, L)}</td>`).join('')}</tr>`).join('')}</table></div>${rows.length > (opts.limit || 1500) ? `<p class="small muted">Showing ${opts.limit || 1500} of ${rows.length}.</p>` : ''}</div>`;
    const P = proj || '';
    const wire = () => {
      out.querySelectorAll('a.led').forEach((x) => (x.onclick = (e) => { e.preventDefault(); openLedger(x.dataset.reg, x.dataset.col, x.dataset.v); }));
      out.querySelectorAll('.repq').forEach((q) => (q.oninput = () => {
        const w = q.value.trim().toLowerCase(), tb = q.closest('.panel').querySelector('table'); let k = 0;
        tb.querySelectorAll('tr').forEach((tr, i) => { if (!i) return; const show = !w || tr.textContent.toLowerCase().includes(w); tr.hidden = !show; if (show) k++; });
        q.parentElement.querySelector('.repn').textContent = `${k} rows`;
      }));
    };
    new MutationObserver(() => wire()).observe(out, { childList: true });
    if (tab === 'byHead') return accByHead(out);
    if (tab === 'tally') {
      const m0 = todayIso().slice(0, 8) + '01';
      out.innerHTML = `<div class="panel"><h2>Export to Tally</h2><p class="muted">Receipts and Payments Out for a period, as Tally vouchers. Bounced cheques are left out. Each receipt debits the bank ledger and credits its cash flow head; each payment the reverse. The bank and head names must exist as ledgers in Tally (create them once, with the same names), or Tally will report them as missing.</p>
        <div class="row" style="grid-template-columns:1fr 1fr"><div><label>From</label><input type="date" id="tf" value="${m0}"></div><div><label>To</label><input type="date" id="tt" value="${todayIso()}"></div></div>
        <div class="actions"><button id="tx">Download Tally XML (Import Data)</button><button class="ghost" id="tc">Download day book (CSV)</button></div></div>`;
      const dl = (fmt) => { location.href = `/api/accounts?view=tally&from=${$('#tf').value}&to=${$('#tt').value}&format=${fmt}`; };
      $('#tx').onclick = () => dl('xml'); $('#tc').onclick = () => dl('csv');
      return;
    }
    if (tab === 'register') {
      const fy = +(store.get('erp_regfy') || 0) || (todayIso().slice(5, 7) >= '04' ? +todayIso().slice(0, 4) : +todayIso().slice(0, 4) - 1), head = store.get('erp_reghead') || 'Salary';
      const [d, L] = await Promise.all([api(`/api/accounts?view=report&name=register&fy=${fy}&head=${encodeURIComponent(head)}`), api('/api/accounts?view=lists')]);
      const mlab = (m) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
      out.innerHTML = `<div class="panel"><div class="row" style="grid-template-columns:1fr 1fr"><div><label>Cash flow head</label><select id="rh">${L.lists.paymentHead2.map((h) => `<option ${h === head ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></div>
        <div><label>Financial year starting April</label><input id="ry" type="number" value="${fy}"></div></div><p class="small muted">Straight from Payments Out. Salary paid through another person shows under that person; payments with no payee show as "(no payee)". Use this for Form 16 and the 24Q TDS return.</p></div>` +
        table([['Payee', (r) => r.payee, '', { reg: 'payments', col: 'payee' }], ['PAN', (r) => r.pan], ...d.months.map((m) => [mlab(m), (r) => r[m] || 0, 'm']), ['Total for the year', (r) => r.total, 'm']], [{ payee: 'Total', pan: '', ...Object.fromEntries(d.months.map((m) => [m, d.rows.reduce((a, r) => a + (r[m] || 0), 0)])), total: d.rows.reduce((a, r) => a + r.total, 0) }, ...d.rows]);
      $('#rh').onchange = (e) => { store.set('erp_reghead', e.target.value); accReports(); };
      $('#ry').onchange = (e) => { store.set('erp_regfy', e.target.value); accReports(); };
      return;
    }
    const d = await api(`/api/accounts?view=report&name=${tab}&project=${P}`);
    if (tab === 'gst') out.innerHTML = table([['Unit', (r) => r.unit, '', { reg: 'receipts', col: 'unit_no' }], ['Applicant', (r) => r.applicant], ['Status', (r) => r.status], ['Agreement value', (r) => r.av, 'm'], ['GST payable', (r) => r.gstPayable, 'm'], ['AV received (bank)', (r) => r.avReceived, 'm'], ['GST due on AV received', (r) => r.gstDueOnReceived, 'm'], ['GST received (bank)', (r) => r.gstReceived, 'm'], ['Shortfall on received', (r) => r.shortfall, 'm'], ['GST outstanding (full)', (r) => r.outstanding, 'm'], ['GST per CRM (ERP)', (r) => r.crm, 'm'], ['Status', (r) => r.state]], d.rows);
    else if (tab === 'sdr') out.innerHTML = table([['Unit', (r) => r.unit, '', { reg: 'receipts', col: 'unit_no' }], ['Applicant', (r) => r.applicant], ['Status', (r) => r.status], ['Registration', (r) => r.registration], ['Stamp duty', (r) => r.stampDuty, 'm'], ['Registration fee', (r) => r.registrationFee, 'm'], ['SDR payable', (r) => r.payable, 'm'], ['SDR received (bank)', (r) => r.received, 'm'], ['SDR paid out (challans)', (r) => r.paidOut, 'm'], ['Held (received − paid)', (r) => r.held, 'm'], ['To collect', (r) => r.toCollect, 'm'], ['SDR per CRM (ERP)', (r) => r.crm, 'm'], ['Status', (r) => r.state]], d.rows);
    else if (tab === 'partners') {
      const cols = [['CP firm', (r) => r.firm], ['Flats', (r) => r.flats, 'n'], ['Agreement value', (r) => r.av, 'm'], ['Brokerage agreed', (r) => r.agreed, 'm'], ['Billed by CP', (r) => r.billed, 'm'],
        ['Paid as per CRM', (r) => r.paidCrm, 'm'], ['Paid as per books', (r) => r.paidBooks, 'm'], ['TDS deducted (books)', (r) => r.tdsBooks, 'm'], ['Books less CRM', (r) => r.difference, 'm'], ['Check', (r) => r.state],
        ['Balance brokerage', (r) => r.balance, 'm'], ['Due now (rule)', (r) => r.dueNow, 'm'], ['Last paid', (r) => (r.lastPaid ? fmtD(r.lastPaid) : '')], ['Units', (r) => r.units]];
      const sum = (k) => d.rows.reduce((a, r) => a + (r[k] || 0), 0);
      out.innerHTML = `<div class="panel"><p class="muted">One line per channel partner firm. "Paid as per CRM" is the brokerage released or paid on the CRM side; "Paid as per books" is Payments Out under a commission or brokerage head, matched by the partner's flats or the firm's name. Due now follows the brokerage rule (${d.rule && d.rule.afterRegistration ? 'after registration, ' : ''}${d.rule ? d.rule.minReceivedPct : 10}% of agreement value received).</p>
        <div class="kpis">${kpi(d.rows.length, 'CP firms')}${kpi(inr(sum('agreed')), 'brokerage agreed')}${kpi(inr(sum('paidBooks') + sum('tdsBooks')), 'paid in the books (with TDS)')}${kpi(inr(sum('balance')), 'balance brokerage')}${kpi(inr(sum('dueNow')), 'due now')}${kpi(d.rows.filter((r) => r.state !== 'Agrees').length, 'firms where CRM and books differ', d.rows.some((r) => r.state !== 'Agrees') ? 'bad' : '')}</div>
        ${d.unmatched.n ? `<p class="small bad-t">${d.unmatched.n} commission payments (${inr(d.unmatched.amount)}) in the books could not be matched to a partner: give them the unit or the partner's name as payee.</p>` : ''}
        <div class="actions"><button class="ghost small" id="cpCsv">Download for Excel (CSV)</button></div></div>` + table(cols, d.rows);
      $('#cpCsv').onclick = () => {
        const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const csv = [cols.map(([l]) => q(l)).join(','), ...d.rows.map((r) => cols.map(([, f, t]) => (t ? Math.round(+f(r) || 0) : q(f(r)))).join(','))].join('\r\n');
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = `channel-partner-accounts-${todayIso()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      };
    }
    else if (tab === 'payees') out.innerHTML = table([['Payee', (r) => r.payee, '', { reg: 'payments', col: 'payee' }], ['Type', (r) => r.type], ['PAN', (r) => r.pan], ['GSTIN', (r) => r.gstin], ['TDS section', (r) => r.tdsSection], ['Usual cash flow head', (r) => r.usualHead, '', { reg: 'payments', col: 'head' }], ['Needs invoice?', (r) => r.needsInvoice], ['No. of payments', (r) => r.n, 'n'], ['Total paid', (r) => r.paid, 'm'], ['Total billed', (r) => r.billed, 'm'], ['TDS on bills', (r) => r.tds, 'm']], d.rows);
    else if (tab === 'vendorBills') out.innerHTML = table([['Payment ID', (r) => r.ref_id], ['Paid on', (r) => fmtD(r.txn_date)], ['Payee', (r) => r.payee, '', { reg: 'payments', col: 'payee' }], ['Head', (r) => r.head, '', { reg: 'payments', col: 'head' }], ['Bill date', (r) => (r.bill_date ? fmtD(r.bill_date) : '')], ['Vendor PAN', (r) => r.vendor_pan], ['Bill no.', (r) => r.bill_no], ['Taxable', (r) => r.taxable_value, 'm'], ['GST', (r) => r.gst_on_bill, 'm'], ['Total bill', (r) => r.total_bill, 'm'], ['TDS section', (r) => r.tds_section || r.tdsSectionUsual], ['TDS deducted', (r) => r.tds_deducted, 'm'], ['Paid', (r) => r.amount, 'm'], ['Challan', (r) => r.tds_challan], ['What staff need to add', (r) => r.needs]], d.rows);
  }

  async function accSetup() {
    const [d, imp] = await Promise.all([api('/api/accounts?view=lists'), api('/api/accounts?view=import')]);
    $('#page').innerHTML = `<div class="page-head"><div><h1>Banks, heads &amp; import</h1><p class="muted">Cash flow heads and bank accounts are set up here only. Head Accounts, Mrunali and Dixita add a new head when one is needed (Rafi Sir, 14 and 17 Dec 2026). The head map decides the cash flow section, TDS section and rate, and whether a payment needs a bill.</p></div></div>
      <div class="panel" id="tlink"><h2>Tally link</h2><p class="muted small">Loading…</p></div>
      ${imp.can && imp.can.manage ? `<div class="panel" id="tsync"><h2>Sync with Tally</h2>
        <p class="muted">Makes Receipts, Payments Out and Journals the same as Tally for one period. In Tally: Display → Account Books → Receipt Register, Payment Register, Contra Register and Journal Register, each "Detailed", for the <b>same period</b> (F2), then Export to Excel. Upload all four here.</p>
        <p class="muted small">Vouchers that already match stay exactly as they are (heads, units, bill details and splits stay). Ones that differ are replaced by Tally's, keeping what was filled for the same ledger. Missing ones are added, and rows from Tally that Tally no longer has are removed. A voucher with several ledgers becomes one row per ledger. Entries made in the ERP that Tally does not have yet are listed, never deleted. Journals for the period are replaced by Tally's.</p>
        ${imp.lastSync ? `<p class="ok">Last sync ${fmtDate(imp.lastSync.created_at)} by ${esc(imp.lastSync.by_name || '')}: ${fmtD(imp.lastSync.after.period.from)} to ${fmtD(imp.lastSync.after.period.to)}.</p>` : ''}
        <div class="row" style="grid-template-columns:1fr 1fr 1fr 1fr"><div><label>Receipt Register</label><input type="file" id="sr" accept=".xlsx"></div><div><label>Payment Register</label><input type="file" id="sp" accept=".xlsx"></div><div><label>Contra Register</label><input type="file" id="sc" accept=".xlsx"></div><div><label>Journal Register</label><input type="file" id="sj" accept=".xlsx"></div></div>
        <div class="actions"><button class="ghost" id="spv">Check against Tally (changes nothing)</button><button id="sgo">Make the ERP the same as Tally</button></div><div id="sout"></div></div>` : ''}
      ${imp.can && imp.can.manage ? `<div class="panel" id="tnotes"><h2>Debit &amp; credit notes from Tally</h2>
        <p class="muted">In Tally: Display → Account Books → Debit Note Register (and Credit Note Register, if any), "Detailed", for the period you want (F2), then Export to Excel. Upload it here. The notes for that period are replaced by the register's and show under Accounts → Receipts &amp; payments → <a href="#/reg-notes">Debit / Credit notes</a>. Receipts, Payments Out and Journals are not touched, and Sync with Tally leaves the notes alone.</p>
        ${imp.lastNotes ? `<p class="ok">Last uploaded ${fmtDate(imp.lastNotes.created_at)} by ${esc(imp.lastNotes.by_name || '')}: ${imp.lastNotes.after.vouchers} notes (${inr(imp.lastNotes.after.amount)}), ${fmtD(imp.lastNotes.after.period.from)} to ${fmtD(imp.lastNotes.after.period.to)}.</p>` : ''}
        <div class="row"><div><label>Debit Note Register (.xlsx)</label><input type="file" id="ndn" accept=".xlsx"></div><div><label>Credit Note Register (.xlsx, optional)</label><input type="file" id="ncn" accept=".xlsx"></div></div>
        <div class="actions"><button class="ghost" id="npv">Read and check (changes nothing)</button><button id="ngo">Bring the notes into the ERP</button></div><div id="nout"></div></div>` : ''}
      ${!imp.live ? `<div class="panel"><h2>Import from Tally</h2>
        <p class="muted">Upload the Receipt Register, the Payment Register and the Contra Register exported from Tally to Excel. Every bank line becomes one row in Receipts or Payments Out (flat ledgers such as "B-2401 Name" fill the Unit), the bank accounts are set up from Tally's bank ledgers, and the Daily Bank Balance is worked out from Tally. Everything now in Receipts, Payments Out and the Daily Bank Balance is replaced. Then use Bank Auto Check → "Compare with the bank statements" to see what differs.</p>
        ${imp.lastTally ? `<p class="ok">Last Tally import ${fmtDate(imp.lastTally.created_at)} by ${esc(imp.lastTally.by_name || '')}: ${imp.lastTally.after.receipts} receipts and ${imp.lastTally.after.payments} payments, ${fmtD(imp.lastTally.after.from)} to ${fmtD(imp.lastTally.after.to)}.</p>` : ''}
        <div class="row" style="grid-template-columns:1fr 1fr 1fr"><div><label>Receipt Register (.xlsx)</label><input type="file" id="tr" accept=".xlsx"></div><div><label>Payment Register (.xlsx)</label><input type="file" id="tp" accept=".xlsx"></div><div><label>Contra Register (.xlsx)</label><input type="file" id="tc" accept=".xlsx"></div></div>
        <div class="actions"><button class="ghost" id="tpv">Read the files and check them</button><button id="tim">Import from Tally</button></div><div id="tout"></div></div>` : ''}
      ${!imp.live ? `<div class="panel"><h2>Cancelled flats: the refund list</h2>
        <p class="muted">Upload the accounts team's refund sheet (the "Unit Refund" tab: Cancellation Date, Unit, Refund Status, Client Name, Cleared, RTGS, Bank). Each row goes into Accounts → Cancelled flats, where it is checked against the CRM and the books. Rows from an earlier upload are replaced; rows typed in the ERP stay.</p>
        ${imp.lastRefunds ? `<p class="ok">Last uploaded ${fmtDate(imp.lastRefunds.created_at)} by ${esc(imp.lastRefunds.by_name || '')}: ${imp.lastRefunds.after.rows} cancellations, ${imp.lastRefunds.after.pending} not refunded yet (${inr(imp.lastRefunds.after.pendingAmount)}).</p>` : ''}
        <div class="row"><div><label>Refund list (.xlsx)</label><input type="file" id="rfl" accept=".xlsx"></div><div></div></div>
        <div class="actions"><button id="rfi">Upload the refund list</button></div></div>` : ''}
      <div class="panel"><h2>Import from the Master Accounts sheet</h2>
        <p class="muted">Reads every tab the accounts team types into (Receipts, Payments Out, Daily Bank Balance, PDC, TDS Tracker, Reconciling Items, Compliance Calendar, SRA Tenants, Tenant Rent Links), the Lists and CA Settings tabs, and CP Commissions (brokerage released). Rows from an earlier import are replaced; rows entered in the ERP stay. The sheet is never changed. ${imp.live ? '<b>The ERP is live, so this is switched off.</b>' : 'Until go-live you can run it as often as you like to bring the ERP up to date with the sheet.'}</p>
        ${imp.last ? `<p class="ok">Last imported ${fmtDate(imp.last.created_at)} by ${esc(imp.last.by_name || '')}: ${imp.last.after.receipts} receipts, ${imp.last.after.payments} payments.</p>` : ''}
        ${!imp.live ? `<div class="actions"><button class="ghost" id="ipv" ${imp.configured ? '' : 'disabled'}>Read the sheet and check it</button><button id="imp" ${imp.configured ? '' : 'disabled'}>Import now</button></div><div id="ipo"></div>
        <div class="panel" style="margin-top:12px;border-color:var(--bad,#b42318)"><h2>Clear accounts data (test version)</h2><p class="muted">Empties every accounts register: Receipts, Payments Out, Daily Bank Balance entries and balances, PDC, TDS Tracker, Reconciling Items, Compliance Calendar, SRA Tenants, Tenant Rent Links and the Bank Auto Check runs. Bank accounts, cash flow heads and settings stay. CRM data (bookings, demands, customer receipts) is not touched. The sheet can be imported again at any time.</p>
        <div class="actions"><input id="clrc" placeholder="Type CLEAR" style="width:140px"><button class="danger" id="clr">Clear accounts data</button></div></div>` : ''}</div>
      <div class="two"><div class="panel"><div class="page-head" style="margin:0 0 8px"><h2 style="margin:0">Bank accounts</h2><button class="ghost small" id="nb">Add</button></div><p class="small muted">As written in the Bank Account column of Receipts and Payments Out.</p><div class="table-wrap"><table>${d.banks.map((b) => `<tr><td>${esc(b.name)}</td><td class="small muted">${esc(b.account_no || '')}</td></tr>`).join('')}</table></div>
        <h2 style="margin-top:16px">Daily Bank Balance banks</h2><div class="table-wrap"><table><tr><th>Bank</th><th>A/c No.</th><th>Group</th><th class="num">B/F</th></tr>${d.dailyBanks.map((b) => `<tr><td>${esc(b.name)}</td><td class="small">${esc(b.account_no || '')}</td><td>${esc(b.grp)}</td><td class="num">${inr(b.bf_balance)}</td></tr>`).join('')}</table></div></div>
      <div class="panel"><div class="page-head" style="margin:0 0 8px"><h2 style="margin:0">Cash flow heads (head map)</h2><button class="ghost small" id="nh">Add</button></div><div class="table-wrap" style="max-height:620px"><table><tr><th>Side</th><th>Head</th><th>Section</th><th>TDS</th><th>Needs bill</th><th>Payee type</th></tr>
        ${d.heads.filter((h) => h.active !== false).map((h) => `<tr class="click" data-h="${h.id}"><td>${h.side}</td><td>${esc(h.name)}</td><td class="small">${esc(h.section || '')}</td><td class="small">${esc([h.tds_section, h.tds_rate ? (toNum(h.tds_rate) * 100).toFixed(1) + '%' : ''].filter(Boolean).join(' '))}</td><td>${h.needs_bill ? 'Yes' : ''}</td><td class="small">${esc(h.payee_type || '')}</td></tr>`).join('')}</table></div></div></div>`;
    const headForm = (h) => dialog(`<h2>${h ? 'Cash flow head' : 'New cash flow head'}</h2>
      <div class="row"><div><label>Side</label><select name="side" ${h ? 'disabled' : ''}><option value="payment" ${h?.side === 'payment' ? 'selected' : ''}>Payment</option><option value="receipt" ${h?.side === 'receipt' ? 'selected' : ''}>Receipt</option></select></div><div><label>Name</label><input name="name" value="${esc(h?.name || '')}" ${h ? 'readonly' : 'required'}></div></div>
      <div class="row"><div><label>Cash flow section</label><select name="section">${['Operating', 'Investing', 'Financing', 'Internal transfer'].map((x) => `<option ${h?.section === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div><div><label>Indirect method line</label><input name="indirectLine" value="${esc(h?.indirect_line || '')}"></div></div>
      <div class="row3"><div><label>TDS section</label><input name="tdsSection" value="${esc(h?.tds_section || '')}" placeholder="194C"></div><div><label>TDS rate %</label><input name="tdsRate" value="${h?.tds_rate ? toNum(h.tds_rate) * 100 : ''}"></div><div><label>Payee type</label><input name="payeeType" value="${esc(h?.payee_type || '')}"></div></div>
      <div class="row"><div><label>Non-revenue category</label><input name="category" value="${esc(h?.category || '')}"></div><div><label class="check"><input type="checkbox" name="needsBill" ${h?.needs_bill ? 'checked' : ''}> Needs a bill (its payments go to Vendor bills)</label></div></div>
      <label>Note</label><input name="note" value="${esc(h?.note || '')}">`,
    async (x) => { await api('/api/accounts', { action: 'head', ...x, side: h ? h.side : x.side, name: h ? h.name : x.name, needsBill: x.needsBill === 'on' }); accSetup(); });
    $('#nh').onclick = () => headForm(null);
    document.querySelectorAll('tr[data-h]').forEach((tr) => (tr.onclick = () => headForm(d.heads.find((h) => h.id === +tr.dataset.h))));
    $('#nb').onclick = () => dialog('<h2>New bank account</h2><label>Name (as it should appear in Receipts and Payments Out)</label><input name="name" required><label>Account no.</label><input name="accountNo">', async (x) => { await api('/api/accounts', { action: 'bank', ...x }); accSetup(); });
    const summ = (s) => `<div class="kpis" style="margin:10px 0">${kpi(s.receipts.toLocaleString('en-IN'), 'receipts')}${kpi(inr(s.receiptsCleared), 'received, bounced left out')}${kpi(s.payments.toLocaleString('en-IN'), 'payments')}${kpi(inr(s.paymentsAmount), 'paid out')}${kpi(s.daily, 'daily entries')}${kpi(s.tds, 'TDS entries')}${kpi(s.recon, 'reconciling items')}${kpi(s.tenants, 'SRA tenants')}${kpi(s.rentLinks, 'rent links')}${kpi(s.heads, 'heads')}${kpi(inr(s.cpReleased), 'CP brokerage released')}</div>
      ${Object.values(s.gaps).some(Boolean) ? `<p class="small muted">Rows with a blank required column (they come in as they are, to fill in the ERP): ${Object.entries(s.gaps).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ')}.</p>` : ''}`;
    if ($('#ipv')) $('#ipv').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Reading…'; try { const r = await api('/api/accounts', { action: 'import-preview', projectId: proj }); $('#ipo').innerHTML = summ(r.summary); } catch (x) { alert(x.message); } e.target.disabled = false; e.target.textContent = 'Read the sheet and check it'; };
    // Sync with Tally: the four registers go up in parts (a request is limited in size), then the action names them.
    const syncFiles = async () => {
      const f = [['#sr', 'Receipt'], ['#sp', 'Payment'], ['#sc', 'Contra'], ['#sj', 'Journal']].map(([k, l]) => [$(k).files[0], l]);
      const miss = f.filter(([x]) => !x).map(([, l]) => l);
      if (miss.length) throw new Error(`Choose the ${miss.join(', ')} Register${miss.length > 1 ? 's' : ''} too. All four are needed, for the same period.`);
      const out = [];
      for (const [x] of f) {
        const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(x); });
        const id = 'ts' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), size = 3000000, of = Math.max(1, Math.ceil(data.length / size));
        for (let i = 0; i < of; i++) await api('/api/accounts', { action: 'file-part', id, part: i, of, data: data.slice(i * size, (i + 1) * size) });
        out.push({ name: x.name, fileId: id });
      }
      return out;
    };
    let synced = null;
    const sTable = (title, rows, cols) => rows && rows.length ? `<h3 style="margin:14px 0 6px">${title}</h3><div class="table-wrap"><table><tr>${cols.map((c) => `<th class="${c[2] || ''}">${c[0]}</th>`).join('')}</tr>${rows.map((r) => `<tr>${cols.map((c) => `<td class="${c[2] || ''} small">${c[2] === 'num' ? (c[1](r) == null ? '' : inr(c[1](r))) : esc(c[1](r) == null ? '' : String(c[1](r)))}</td>`).join('')}</tr>`).join('')}</table></div>` : '';
    const sShow = (r, done) => {
      const side = (lbl, x) => `<li><b>${lbl}</b>: ${x.same.toLocaleString('en-IN')} already the same · ${x.replace} ${done ? 'replaced' : 'to replace'} · ${x.add} ${done ? 'added' : 'to add'} · ${x.remove} ${done ? 'removed' : 'to remove'}${x.twins && x.twins.length ? ` · ${x.twins.length} entered twice ${done ? 'merged' : 'to merge'}` : ''}${x.erpOnly ? ` · <span class="bad-t">${x.erpOnly} made in the ERP, not in Tally yet</span>` : ''}</li>`;
      const ch = [...r.payments.changes.map((c) => ({ ...c, side: 'Payment' })), ...r.receipts.changes.map((c) => ({ ...c, side: 'Receipt' }))];
      const only = [...r.payments.erpOnlyRows.map((c) => ({ ...c, side: 'Payment' })), ...r.receipts.erpOnlyRows.map((c) => ({ ...c, side: 'Receipt' }))];
      $('#sout').innerHTML = `<p class="${done ? 'ok' : ''}">${done ? 'Done.' : 'What would change'} · ${fmtD(r.period.from)} to ${fmtD(r.period.to)}${r.period.sameForAll ? '' : ' <span class="bad-t">(the four registers are not for the same period: only the dates all of them cover are synced)</span>'}</p>
        <ul>${side('Payments Out', r.payments)}${side('Receipts', r.receipts)}<li><b>Journals</b>: ${r.journals.now} vouchers (${r.journals.lines} lines) from Tally${r.journals.before ? `, replacing ${r.journals.before}` : ''}</li>${r.done && r.done.bounces ? `<li><b>Bounced cheques</b>: ${r.done.bounces} cheque returns in Tally paired with the receipt they reverse; those receipts are now Bounced and left out of totals</li>` : ''}</ul>
        ${r.check ? `<p class="${r.check.different.length ? '' : 'ok'}"><b>Ledger check after the sync:</b> ${r.check.matching} of ${r.check.ledgers} ledgers match Tally exactly.${r.check.different.length ? ' The rest are below, with the reason in the lists above (usually entries made in the ERP that Tally does not have yet).' : ''}</p>` : ''}
        ${r.check ? sTable('Ledgers that still differ', r.check.different.slice(0, 200), [['Ledger', (x) => x.ledger], ['Tally Dr', (x) => x.tallyDr, 'num'], ['Tally Cr', (x) => x.tallyCr, 'num'], ['ERP Dr', (x) => x.erpDr, 'num'], ['ERP Cr', (x) => x.erpCr, 'num'], ['ERP − Tally', (x) => x.diff, 'num']]) : ''}
        ${sTable(done ? 'What changed' : 'What will change', ch.slice(0, 300), [['', (x) => x.side], ['What', (x) => x.what], ['Tally voucher', (x) => x.voucher], ['Date', (x) => fmtD(x.date)], ['Ledgers', (x) => x.ledgers], ['Tally', (x) => x.tally, 'num'], ['ERP', (x) => x.erp, 'num'], ['ERP IDs', (x) => x.erpIds]])}
        ${sTable(done ? 'Entered twice: merged into Tally\'s row (what was filled on the ERP row was kept)' : 'Entered twice (the same bank line as an ERP row and as Tally\'s voucher): the ERP row will be merged into Tally\'s, keeping what was filled on it', [...(r.payments.twins || []).map((c) => ({ ...c, side: 'Payment' })), ...(r.receipts.twins || []).map((c) => ({ ...c, side: 'Receipt' }))], [['', (x) => x.side], ['ERP row (removed)', (x) => x.erp], ['Tally row (kept)', (x) => x.tally], ['Date', (x) => fmtD(x.date)], ['Bank', (x) => x.bank], ['Payee / payer', (x) => x.who], ['Amount', (x) => x.amount, 'num']])}
        ${sTable('Made in the ERP, not in Tally yet (enter these in Tally, or correct them in the ERP)', only, [['', (x) => x.side], ['ID', (x) => x.id], ['Date', (x) => fmtD(x.date)], ['Bank', (x) => x.bank], ['Payee / payer', (x) => x.who], ['Amount', (x) => x.amount, 'num'], ['Source', (x) => x.source]])}
        ${r.problems && r.problems.length ? sTable('To check in Tally', r.problems, [['What', (x) => x.what], ['Voucher', (x) => x.where], ['Detail', (x) => x.detail]]) : ''}`;
    };
    if ($('#spv')) $('#spv').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Reading the registers…'; try { synced = await syncFiles(); sShow(await api('/api/accounts', { action: 'tally-sync-preview', files: synced }), false); } catch (x) { alert(x.message); } e.target.disabled = false; e.target.textContent = 'Check against Tally (changes nothing)'; };
    if ($('#sgo')) $('#sgo').onclick = async (e) => {
      if (!confirm('Make Receipts, Payments Out and Journals the same as these Tally registers for their period? Matching vouchers stay as they are; the rest follow Tally.')) return;
      e.target.disabled = true; e.target.textContent = 'Syncing… (up to a minute)';
      try { const files = synced || await syncFiles(); synced = null; sShow(await api('/api/accounts', { action: 'tally-sync', files }), true); toast('The ERP now follows Tally for that period.'); } catch (x) { alert(x.message); }
      e.target.disabled = false; e.target.textContent = 'Make the ERP the same as Tally';
    };
    // Debit & credit notes: the register(s) go up in parts like Sync's, then the action names them.
    const noteFiles = async () => {
      const f = [$('#ndn').files[0], $('#ncn').files[0]].filter(Boolean);
      if (!f.length) throw new Error('Choose the Debit Note Register exported from Tally first.');
      const out = [];
      for (const x of f) {
        const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(x); });
        const id = 'tn' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), size = 3000000, of = Math.max(1, Math.ceil(data.length / size));
        for (let i = 0; i < of; i++) await api('/api/accounts', { action: 'file-part', id, part: i, of, data: data.slice(i * size, (i + 1) * size) });
        out.push({ name: x.name, fileId: id });
      }
      return out;
    };
    let noted = null;
    ['#ndn', '#ncn'].forEach((k) => { if ($(k)) $(k).onchange = () => { noted = null; }; });
    const nShow = (r, done) => { const s = r.summary;
      $('#nout').innerHTML = `<p class="${done ? 'ok' : ''}">${done ? 'Done.' : 'In the register'} · ${fmtD(r.period.from)} to ${fmtD(r.period.to)}: ${s.debitNotes} debit note${s.debitNotes === 1 ? '' : 's'}${s.creditNotes ? `, ${s.creditNotes} credit note${s.creditNotes === 1 ? '' : 's'}` : ''}, ${inr(s.amount)} in all (${s.lines} ledger lines)${done ? `. ${r.done.removed ? `${r.before} notes already in the ERP for these dates were replaced.` : ''}` : r.before ? `. The ${r.before} notes already in the ERP for these dates will be replaced.` : '.'}</p>`
        + sTable(done ? 'Notes brought in' : 'Notes to bring in', r.vouchers, [['Voucher', (x) => x.voucher], ['Date', (x) => fmtD(x.date)], ['Type', (x) => x.type], ['No.', (x) => x.no], ['Party', (x) => x.party], ['Against', (x) => x.items], ['Amount', (x) => x.amount, 'num'], ['Narration', (x) => x.narration]]); };
    if ($('#npv')) $('#npv').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Reading…'; try { noted = await noteFiles(); nShow(await api('/api/accounts', { action: 'tally-notes-preview', files: noted }), false); } catch (x) { alert(x.message); } e.target.disabled = false; e.target.textContent = 'Read and check (changes nothing)'; };
    if ($('#ngo')) $('#ngo').onclick = async (e) => {
      if (!confirm('Bring these debit / credit notes into the ERP? Notes already there for the same dates are replaced by the register\'s.')) return;
      e.target.disabled = true; e.target.textContent = 'Bringing in…';
      try { const files = noted || await noteFiles(); noted = null; const r = await api('/api/accounts', { action: 'tally-notes', files }); nShow(r, true); toast(`${r.summary.vouchers} notes are in the ERP.`); } catch (x) { alert(x.message); }
      e.target.disabled = false; e.target.textContent = 'Bring the notes into the ERP';
    };
    const tallyFiles = async () => {
      const f = [$('#tr').files[0], $('#tp').files[0], $('#tc').files[0]].filter(Boolean);
      if (!$('#tr').files[0] || !$('#tp').files[0]) throw new Error('Choose the Receipt Register and the Payment Register (and the Contra Register for transfers between your own accounts).');
      return Promise.all(f.map((x) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res({ name: x.name, data: String(r.result).split(',')[1] }); r.onerror = rej; r.readAsDataURL(x); })));
    };
    const tallyShow = (r) => { const s = r.summary; $('#tout').innerHTML = `<p class="ok">${s.receipts.toLocaleString('en-IN')} receipts (${inr(s.receiptsTotal)}) and ${s.payments.toLocaleString('en-IN')} payments (${inr(s.paymentsTotal)}), ${fmtD(s.from)} to ${fmtD(s.to)}. Banks: ${esc(s.banks.join(', '))}.${s.pdcs ? ` ${s.pdcs} post-dated payments (${inr(s.pdcTotal)}) are left out: the PDC register comes from the PDC Excel only.` : ''}</p>`
      + (r.problems && r.problems.length ? `<div class="table-wrap"><table><tr><th>To check in Tally</th><th>Voucher</th><th>Detail</th></tr>${r.problems.map((p) => `<tr><td>${esc(p.what)}</td><td class="small">${esc(p.where)}</td><td class="small">${esc(p.detail)}</td></tr>`).join('')}</table></div>` : ''); };
    if ($('#tpv')) $('#tpv').onclick = async (e) => { e.target.disabled = true; try { tallyShow(await api('/api/accounts', { action: 'tally-preview', files: await tallyFiles() })); } catch (x) { alert(x.message); } e.target.disabled = false; };
    if ($('#tim')) $('#tim').onclick = async (e) => { if (!confirm('Replace Receipts, Payments Out and the Daily Bank Balance with the Tally registers?')) return; e.target.disabled = true; e.target.textContent = 'Importing… (up to a minute)'; try { const r = await api('/api/accounts', { action: 'tally-import', files: await tallyFiles() }); toast(`Imported ${r.summary.receipts} receipts and ${r.summary.payments} payments from Tally.`); accSetup(); } catch (x) { alert(x.message); e.target.disabled = false; e.target.textContent = 'Import from Tally'; } };
    if ($('#rfi')) $('#rfi').onclick = async (e) => {
      const f = $('#rfl').files[0]; if (!f) return alert('Choose the refund list first.');
      e.target.disabled = true;
      try {
        const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });
        const r = await api('/api/accounts', { action: 'refunds-import', files: [{ name: f.name, data }] });
        toast(`Uploaded ${r.rows} cancellations; ${r.pending} not refunded yet (${inr(r.pendingAmount)}).`); go('#/reg-cancellations');
      } catch (x) { alert(x.message); e.target.disabled = false; }
    };
    if ($('#clr')) $('#clr').onclick = async (e) => { if ($('#clrc').value.trim() !== 'CLEAR') return alert('Type CLEAR in the box first.'); e.target.disabled = true; try { const r = await api('/api/accounts', { action: 'clear', confirm: 'CLEAR' }); toast(`Cleared: ${r.removed.acc_receipts} receipts and ${r.removed.acc_payments} payments removed.`); accSetup(); } catch (x) { alert(x.message); e.target.disabled = false; } };
    if ($('#imp')) $('#imp').onclick = async (e) => { if (!confirm('Import the accounts sheet into the ERP? Rows from the last import are replaced; rows entered in the ERP stay.')) return; e.target.disabled = true; e.target.textContent = 'Importing… (up to a minute)'; try { const r = await api('/api/accounts', { action: 'import', projectId: proj }); toast(`Imported ${r.counts.receipts} receipts and ${r.counts.payments} payments.`); accSetup(); } catch (x) { alert(x.message); e.target.disabled = false; e.target.textContent = 'Import now'; } };
    // the Tally link: Tally's server fetches new receipts and payments from the ERP with its own key
    const tlink = async (shownKey) => {
      const T = await api('/api/accounts?view=tallylink').catch(() => null); const box = $('#tlink'); if (!T || !box) return;
      const can2 = me.perms.includes('accounts.manage') || me.role === 'admin', sum = (k) => T.receipts[k] + T.payments[k];
      box.innerHTML = `<h2>Tally link</h2><p class="small muted" style="margin:0 0 8px">Tally's server fetches the receipts and payments entered in the ERP (not those brought in from Tally or the old sheet) and imports them into Tally as vouchers, in the company below. Nothing is sent until the start date is set: set it to the go-live date. Give the Tally company's IT person the key and the one-page note; they set it up on the Tally server.</p><p class="small" style="margin:0 0 8px"><b>No developer needed:</b> <a href="/tally/DreamIndia-TallySync.ps1" download>download the Tally sync file</a> and put it on the computer or server where TallyPrime runs. The set-up steps (about 15 minutes) are at the top of the file. It then sends the new entries into Tally every 15 minutes and reports back here.</p>
        <div class="kpis"><div class="kpi"><b>${sum('waiting')}</b><span>waiting to go to Tally</span></div><div class="kpi"><b>${sum('changed')}</b><span>changed after Tally took them</span></div><div class="kpi"><b>${sum('done')}</b><span>in Tally</span></div><div class="kpi ${sum('errors') ? 'bad' : ''}"><b>${sum('errors')}</b><span>Tally could not import</span></div></div>
        <p class="small">${T.lastPull ? 'Tally last fetched ' + fmtDate(T.lastPull.at) + ' (' + T.lastPull.vouchers + ' vouchers).' : 'Tally has not fetched anything yet.'} ${T.lastAck ? 'Last confirmed ' + fmtDate(T.lastAck.at) + ': ' + T.lastAck.ok + ' imported' + (T.lastAck.failed ? ', ' + T.lastAck.failed + ' failed' : '') + '.' : ''}</p>
        ${T.errors.length ? `<p class="small bad-t">${T.errors.map((e) => esc(e.ref_id) + ': ' + esc(String(e.tally_note).replace(/^Tally could not import: /, ''))).join(' · ')}</p>` : ''}
        <div class="note" style="margin:8px 0"><b>Tally's ledger names</b> <span class="small muted">(so every entry lands on the right ledger, not ERP Suspense)</span><br>
          <span class="small">In Tally: Display More Reports &gt; List of Accounts &gt; Export (Excel). Upload that file here once, and again when new flats or parties are added.</span>
          <div class="row" style="grid-template-columns:1fr auto auto;align-items:end;margin-top:6px"><input type="file" id="tlLedFile" accept=".xlsx"><button type="button" id="tlLedUp">Upload ledger list</button><button type="button" class="ghost" id="tlFix">Download: ERP entries in Tally with their right ledger</button></div></div>
        <div class="note" style="margin:8px 0" id="tlEnt"></div>
        <div class="note" style="margin:8px 0" id="tlBills"><b>Bills for Tally</b> <span class="small muted">(bills entered in the ERP, as one file for Tally's own Import)</span><br><span class="small muted">Reading…</span></div>
        ${can2 ? `<div class="row" style="grid-template-columns:1fr 180px auto auto;align-items:end"><div><label>Company name exactly as in Tally</label><input id="tlCo" value="${esc(T.company)}"></div><div><label>Send entries dated from</label><input type="date" id="tlStart" value="${esc(T.start || '')}"></div><button class="ghost" id="tlSave">Save</button><button id="tlKey">${T.hasKey ? 'Make a new key' : 'Make the key'}</button></div>
          <p class="small muted" style="margin:4px 0 0">${T.hasKey ? 'A key was made by ' + esc(T.keyMadeBy || '') + ' on ' + fmtDate(T.keyMadeAt) + '. Making a new one stops the old one.' : 'No key yet.'}</p>` : ''}
        <details style="margin-top:10px"><summary><b>Ledger names in Tally</b> <span class="small muted">(${T.ledgers.filter((l) => l.tally).length} of ${T.ledgers.length} matched; leave blank where the name is the same in Tally)</span></summary>
          <div class="table-wrap" style="max-height:420px;overflow:auto;margin-top:6px"><table><tr><th>In the ERP</th><th>Kind</th><th>Name in Tally</th></tr>${T.ledgers.map((l, i) => `<tr><td>${esc(l.name)}</td><td class="small muted">${esc(l.kind)}</td><td>${can2 ? `<input class="tlMap" data-k="${esc(l.name)}" value="${esc(l.tally)}" placeholder="same">` : esc(l.tally || 'same')}</td></tr>`).join('')}</table></div>
          ${can2 ? '<div class="actions"><button class="ghost" id="tlMapSave">Save the ledger names</button></div>' : ''}</details>
        ${shownKey ? `<div class="note" style="margin-top:8px"><b>For the TallyPrime add-on (Tally on the cloud):</b> <button type="button" id="tlTdl">Download the "Sync with ERP" add-on with this key</button><br><span class="small">Put the file in the company's folder on the Tally server and load it once in TallyPrime: F1 Help → TDL &amp; Add-On → F4 Manage Local TDLs. "Sync with ERP" then appears on the Gateway of Tally.</span></div>` : ''}
        ${shownKey ? `<div class="note" style="margin-top:8px"><b>The key (shown only now):</b><br><code style="user-select:all;word-break:break-all">${esc(shownKey)}</code><br><span class="small">Copy it and give it to the Tally IT person directly (not by email to many people). It is not shown again; if it is lost, make a new one.</span></div>` : ''}`;
      if ($('#tlMapSave')) $('#tlMapSave').onclick = async () => { const m = {}; document.querySelectorAll('.tlMap').forEach((i) => { if (i.value.trim()) m[i.dataset.k] = i.value.trim(); }); try { await api('/api/accounts', { action: 'tally-link', ledgerMap: m }); toast('Ledger names saved.'); } catch (e) { alert(e.message); } };
      if ($('#tlLedUp')) $('#tlLedUp').onclick = async () => {
        const f = $('#tlLedFile').files[0]; if (!f) return alert('Choose the Excel file exported from Tally first.');
        const data = await new Promise((ok, no) => { const rd = new FileReader(); rd.onload = () => ok(String(rd.result).split(',')[1] || ''); rd.onerror = () => no(new Error('Could not read the file.')); rd.readAsDataURL(f); });
        try { const r = await api('/api/accounts', { action: 'tally-ledger-list', file: data, name: f.name }); toast(`${r.total} Tally ledger names known now${r.dropped ? ` (${r.dropped} old names Tally no longer has were dropped)` : ''}. Press Show under Entries for Tally again before downloading.`); } catch (e) { alert(e.message); }
      };
      // bills: one file for TallyPrime's own Import (Gateway of Tally > Import > Transactions), 14 Dec 2026
      const tlBills = async () => {
        const el = $('#tlBills'); if (!el) return;
        let d; try { d = await api('/api/accounts', { action: 'tally-bills' }); } catch (e) { el.innerHTML = '<b>Bills for Tally</b><br><span class="small bad-t">' + esc(e.message) + '</span>'; return; }
        el.innerHTML = `<b>Bills for Tally</b> <span class="small muted">(bills entered in the ERP; Tally takes them through its own Import, nothing is installed on the Tally server)</span>
          <div class="kpis" style="margin:6px 0"><div class="kpi"><b>${d.ready.length}</b><span>ready</span></div><div class="kpi ${d.waiting.length ? 'warn' : ''}"><b>${d.waiting.length}</b><span>waiting (a ledger is missing in Tally)</span></div></div>
          ${d.newVendors && d.newVendors.length ? `<div class="small" style="margin:4px 0">The file also makes ${d.newVendors.length} new vendor ledger${d.newVendors.length === 1 ? '' : 's'} in Tally (Sundry Creditors): ${esc(d.newVendors.join(', '))}.</div>` : ''}
          ${d.suspense ? `<div class="small warn-t" style="margin:4px 0">${d.suspense} entr${d.suspense === 1 ? 'y goes' : 'ies go'} to ERP Suspense because Tally has no ledger of that name (see "Ledger in Tally" below). After importing, move ${d.suspense === 1 ? 'it' : 'them'} to the right ledger by journal in Tally.</div>` : ''}
          ${d.held && d.held.length ? `<div class="small bad-t" style="margin:4px 0">${d.held.length} held back: Tally has no bank ledger named ${esc([...new Set(d.held.map((x) => x.bank))].join(', '))}. Set the bank's Tally name on this page, then press Show again.</div>` : ''}
          <span class="small">1. Press Download. 2. In TallyPrime, in this company: Gateway of Tally &gt; Import &gt; Transactions, choose the file, Import. Each bill comes in as a Purchase voucher with GST and TDS, against the vendor's bill no.</span>
          <div class="actions" style="margin:6px 0"><button type="button" id="tlbGo" ${d.ready.length ? '' : 'disabled'}>Download ${d.ready.length} bill${d.ready.length === 1 ? '' : 's'} for Tally</button>${d.last ? ` <button type="button" class="ghost" id="tlbAgain">Download the last file again (${d.last.n}, ${fmtDate(d.last.at)}, ${esc(d.last.by || '')})</button>` : ''}</div>
          ${d.waiting.length ? `<details><summary class="small">Why ${d.waiting.length} wait</summary><div class="table-wrap" style="max-height:260px;overflow:auto"><table><tr><th>Bill</th><th>Vendor</th><th>Date</th><th class="num">Total</th><th>Waiting for</th></tr>${d.waiting.map((x) => `<tr><td>${esc(x.billNo || x.ref)}</td><td>${esc(x.party)}</td><td>${fmtD(x.date)}</td><td class="num">${inr(x.total)}</td><td class="small">${esc(x.hold)}</td></tr>`).join('')}</table></div><p class="small muted">Create the missing ledger in Tally, upload the ledger list above again, and the bill becomes ready.</p></details>` : ''}`;
        const dl = async (again) => {
          try {
            const r = await api('/api/accounts', { action: 'tally-bills-file', again });
            const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([r.xml], { type: 'application/xml' })); a.download = r.name; document.body.appendChild(a); a.click(); a.remove();
            toast(`${r.n} bill${r.n === 1 ? '' : 's'} in the file. Import it in Tally now.`); tlBills();
          } catch (e) { alert(e.message); }
        };
        if ($('#tlbGo')) $('#tlbGo').onclick = () => dl(false);
        if ($('#tlbAgain')) $('#tlbAgain').onclick = () => dl(true);
      };
      tlBills();
      // receipts, payments and contra as one file for Tally's own Import, by date (21 Dec 2026)
      const tlEnt = async (from, to) => {
        const el = $('#tlEnt'); if (!el) return;
        const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
        from = from || store.get('erp_tlef') || today; to = to || today;
        let d; try { d = await api('/api/accounts', { action: 'tally-entries', from, to }); } catch (e) { el.innerHTML = '<b>Entries for Tally</b><br><span class="small bad-t">' + esc(e.message) + '</span>'; return; }
        const L = d.last;
        el.innerHTML = `<b>Entries for Tally</b> <span class="small muted">(receipts, payments and contra from the ERP, as one file for Tally's own Import: the sure way)</span>
          <div class="actions" style="margin:6px 0"><label class="small">From <input type="date" id="tleF" value="${esc(from)}"></label> <label class="small">To <input type="date" id="tleT" value="${esc(to)}"></label> <button type="button" class="ghost" id="tleShow">Show</button></div>
          <div class="kpis" style="margin:6px 0"><div class="kpi ${d.n ? 'warn' : ''}"><b>${d.n}</b><span>not yet in Tally</span></div>${d.days.map((x) => `<div class="kpi"><b>${x.n}</b><span>${esc(fmtD(x.day))}</span></div>`).join('')}</div>
          ${d.suspense ? `<div class="small warn-t" style="margin:4px 0">${d.suspense} entr${d.suspense === 1 ? 'y goes' : 'ies go'} to ERP Suspense because Tally has no ledger of that name (see "Ledger in Tally" below). After importing, move ${d.suspense === 1 ? 'it' : 'them'} to the right ledger by journal in Tally.</div>` : ''}
          ${d.held && d.held.length ? `<div class="small bad-t" style="margin:4px 0">${d.held.length} held back: Tally has no bank ledger named ${esc([...new Set(d.held.map((x) => x.bank))].join(', '))}. Set the bank's Tally name on this page, then press Show again.</div>` : ''}
          <span class="small">1. Press Download. 2. In TallyPrime, in this company: Gateway of Tally &gt; Import &gt; Transactions, choose the file, Import. 3. Only when Tally shows no error, press "Tally imported them". If Tally shows an error, don't press it: send a screenshot from the Help page. Importing the same file twice does not make double entries.</span>
          <div class="actions" style="margin:6px 0"><button type="button" id="tleGo" ${d.n ? '' : 'disabled'}>Download ${d.n} entr${d.n === 1 ? 'y' : 'ies'} for Tally</button>
</div>
          ${L && !L.done ? `<div class="panel" id="tleAsk" style="margin:8px 0;padding:10px 12px;border-left:4px solid #d97706"><b>Did the import go through?</b> <span class="small muted">(the file of ${esc(fmtD(String(L.at).slice(0, 10)))}, ${L.n} entries, ${esc(fmtD(L.from))} to ${esc(fmtD(L.to))})</span><br>
            <span class="small">After Import, Tally shows how many vouchers it imported and whether there were errors. Choose what you saw:</span>
            <div class="actions" style="margin:6px 0"><button type="button" id="tleYes">Yes: imported, no error</button> <button type="button" class="danger" id="tleNo">No: Tally showed an error</button></div><div id="tleMsg"></div></div>`
          : L && L.done ? `<div class="small good-t" style="margin:6px 0">✓ The file of ${esc(fmtD(String(L.at).slice(0, 10)))} (${L.n} entries, ${esc(fmtD(L.from))} to ${esc(fmtD(L.to))}) went through: in Tally since ${esc(fmtD(String(L.done).slice(0, 10)))}${L.doneBy ? ', confirmed by ' + esc(L.doneBy) : ''}.</div>` : ''}
          ${d.rows.length ? `<details><summary class="small">The entries</summary><div class="table-wrap" style="max-height:260px;overflow:auto"><table><tr><th>ID</th><th>Date</th><th>Type</th><th>Bank</th><th>Ledger in Tally</th><th class="num">Amount</th></tr>${d.rows.map((x) => `<tr><td>${esc(x.id)}</td><td>${esc(fmtD(x.date))}</td><td>${esc(x.type)}</td><td>${esc(x.bank)}</td><td>${esc(x.ledger)}${x.erpLedger ? ` <span class="small muted">(ERP: ${esc(x.erpLedger)})</span>` : ''}</td><td class="num">${inr(x.amount, 2)}</td></tr>`).join('')}</table></div></details>` : ''}`;
        $('#tleShow').onclick = () => { try { store.set('erp_tlef', $('#tleF').value); } catch {} tlEnt($('#tleF').value, $('#tleT').value); };
        if ($('#tleGo')) $('#tleGo').onclick = async () => {
          try {
            const r = await api('/api/accounts', { action: 'tally-entries-file', from: $('#tleF').value, to: $('#tleT').value });
            const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([r.xml], { type: 'application/xml' })); a.download = r.name; document.body.appendChild(a); a.click(); a.remove();
            toast(`${r.n} entries in the file. Import it in Tally now.`); tlEnt($('#tleF').value, $('#tleT').value);
          } catch (e) { alert(e.message); }
        };
        // one clear answer after the import (23 Dec 2026: Accounts were not sure whether it had gone through)
        if ($('#tleYes')) $('#tleYes').onclick = async () => {
          try {
            const r = await api('/api/accounts', { action: 'tally-entries-done' });
            $('#tleAsk').innerHTML = `<b class="good-t">✓ Done. It went through.</b> ${r.imported} entr${r.imported === 1 ? 'y is' : 'ies are'} now marked as in Tally and will not be sent again.`;
            setTimeout(() => tlEnt($('#tleF').value, $('#tleT').value), 4000);
          } catch (e) { $('#tleMsg').innerHTML = `<b class="bad-t">Not saved:</b> ${esc(e.message)}`; }
        };
        if ($('#tleNo')) $('#tleNo').onclick = () => {
          $('#tleMsg').innerHTML = `<b class="bad-t">It did not go through, and nothing has been marked.</b> The entries stay on this list. Send a photo of Tally's error from the <a href="#/help">Help</a> page (Report a problem). Once it is fixed, download and import again: it will not make double entries.`;
        };
      };
      tlEnt();
      if ($('#tlFix')) $('#tlFix').onclick = async () => {
        try {
          const r = await api('/api/accounts', { action: 'tally-sent' });
          const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
          const lines = [['Voucher No. (ERP ID)', 'Type', 'Date', 'Amount', 'Flat', 'Ledger it should be in Tally', 'Ledger name known in Tally?'].map(q).join(',')]
            .concat(r.rows.map((x) => [x.id, x.type, x.date, x.amount, x.unit || '', x.ledger, x.knownLedger ? 'Yes' : 'No: check'].map(q).join(',')));
          const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv' })); a.download = 'ERP entries in Tally - right ledgers.csv'; document.body.appendChild(a); a.click(); a.remove();
        } catch (e) { alert(e.message); }
      };
      if ($('#tlTdl')) $('#tlTdl').onclick = async () => {
        const t = await (await fetch('/tally/DreamIndia-ERP.tdl', { cache: 'no-store' })).text();
        const f = t.replace(/__KEY__/g, shownKey).replace(/__BASE__/g, location.origin).replace(/__COMPANY__/g, T.company || '').replace(/__MADE__/g, new Date().toLocaleString('en-IN')).replace(/__FROM__/g, (() => { const d = new Date(); return '1-Apr-' + (d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1); })());
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([f], { type: 'text/plain' })); a.download = 'DreamIndia-ERP.tdl'; document.body.appendChild(a); a.click(); a.remove();
      };
      if ($('#tlSave')) $('#tlSave').onclick = async () => { try { await api('/api/accounts', { action: 'tally-link', company: $('#tlCo').value, start: $('#tlStart').value }); toast('Saved.'); tlink(); } catch (e) { alert(e.message); } };
      if ($('#tlKey')) $('#tlKey').onclick = async () => { if (T.hasKey && !confirm('Make a new key? The old key stops working at once, so Tally must be given the new one.')) return; try { const r = await api('/api/accounts', { action: 'tally-link', newKey: true }); tlink(r.key); } catch (e) { alert(e.message); } };
    };
    tlink();
  }

  // ---------- import from the CRM sheet ----------
  const KIND = {
    'crm-vs-ledger': 'CRM Follow up and Ledger differ', 'ledger-vs-bank': 'Ledger and bank statement differ', 'shared-instrument': 'Same payment on two units',
    'ledger-total': 'Ledger lines do not match its total', 'ledger-unassigned': 'Ledger lines outside any total', 'no-ledger': 'No Ledger block', 'held-unit': 'Held / management unit',
    'money-on-unsold': 'Money against an unsold unit', 'no-agreement-value': 'Sold without agreement value', 'bank-tag': 'Bank entry not tagged to a unit', 'ledger-orphan': 'Ledger block for unknown unit',
    'due-pct-mismatch': 'Due % does not match the plan', 'no-due-pct': 'No Due %', 'no-booking-date': 'No booking date', 'no-buyer-name': 'No buyer name', 'bad-pan': 'PAN looks wrong',
    'no-mobile': 'No mobile number', 'no-email': 'No email address', 'duplicate-unit': 'Unit listed twice', 'unknown-building': 'Wing not set up', 'no-dates': 'No dates at all',
  };
  async function importPage() {
    if (!proj) return noProject();
    const s = await api(`/api/import?project=${proj}`);
    const page = $('#page');
    page.innerHTML = `<div class="page-head"><div><h1>Import from the CRM sheet</h1><p class="muted">Reads the Master Dream Signature sheet (Developer's Bookings, CRM Follow up, Ledger and Rera Bank Stat.), shows what it found and everything that does not add up, then imports it. The sheet itself is never changed.</p></div></div>
      ${!s.configured ? `<div class="err">The ERP is not connected to Google Sheets yet. In Vercel, add <b>GOOGLE_SERVICE_ACCOUNT_JSON</b> to the dream-india-erp project (the same value the staff portal uses), then redeploy.</div>` : ''}
      ${s.last ? `<div class="ok">Imported on ${fmtD(s.last.created_at.slice(0, 10))} by ${esc(s.last.by_name || '')}: ${s.last.summary.bookings} bookings, ${s.last.summary.receipts} receipts, ${s.last.summary.issues} items to verify. <a href="#/verify">Open Data to verify</a></div>` : ''}
      ${s.counts.real && s.canReset ? `<div class="panel"><h2>Import again</h2><p class="muted">Test version only. Removes everything imported into this project (units, bookings, buyers, demands, receipts, letters, follow-ups, bank entries and the items to verify) so you can read the sheet and import it again. The CRM sheet is not touched. Once the ERP is live this button disappears.</p>
        <div class="actions"><button id="reset" class="danger">Clear imported data</button></div></div>` : ''}
      ${s.counts.real ? '' : `<div class="panel"><h2>Step 1: read the sheet</h2><p class="muted">Nothing is saved at this step.${s.counts.sample ? ' The sample data currently loaded will be removed when you import.' : ''}</p>
        <div class="actions"><button id="read" ${s.configured ? '' : 'disabled'}>Read the sheet and check it</button></div></div><div id="preview"></div>`}`;
    // vendor bills, GST and TDS from Tally (each project's Tally Reports folder on Drive)
    if (bookOf() === 'signature' || bookOf() === 'aspire') {
      page.insertAdjacentHTML('afterbegin', `<div class="panel"><h2>Vendor bills, GST and TDS from Tally</h2><p class="muted">Reads the Purchase, Journal and Payment Registers and the TDS workings in the "Tally Reports – Vendor bills, TDS &amp; GST" folder on Drive. Every bill is kept (for the CA / Tax page), and each Payments Out row that paid a bill (same vendor, amount = bill less TDS, or a few bills together) gets the bill no., taxable value, GST, total, TDS and the vendor's PAN, where empty.</p>
        <div class="actions"><button id="tbRead">Check the Tally reports</button></div><div id="tbOut"></div></div>`);
      const li = (a) => (a.length ? `<ul class="small">${a.map((x) => `<li>${x}</li>`).join('')}</ul>` : '<p class="small muted">None.</p>');
      const inr = (v) => '₹' + Math.round(Number(v) || 0).toLocaleString('en-IN');
      $('#tbRead').onclick = async () => {
        $('#tbRead').disabled = true; $('#tbRead').textContent = 'Reading… (up to a minute)';
        try {
          const p = await api('/api/import', { action: 'tally-bills-preview', projectId: proj });
          $('#tbOut').innerHTML = `<p class="small muted">${esc(p.files.join(', '))}</p>
            <div class="kpis">${kpi(p.bills, 'bills in Tally')}${kpi(p.payments, 'vendor payments in the ERP')}${kpi(p.matched, 'paid a bill')}${kpi(p.filled, 'payments to fill')}${kpi(p.pan, 'PANs')}${kpi(p.unmatched, 'payments on account')}</div>
            <h3>Already filled and different from Tally (not changed)</h3>${li(p.differ.map((d) => `${esc(d.ref)} ${esc(d.payee)} ${inr(d.amount)}: ${d.differ.map((x) => `${esc(x.what)} ERP ${inr(x.erp)}, Tally ${inr(x.tally)}`).join('; ')}`))}
            <h3>Largest payments that paid no single bill (on account or part payments)</h3>${li(p.unmatchedTop.map((x) => `${esc(x.date)} ${esc(x.payee)} ${inr(x.amount)}`))}
            <div class="actions"><button id="tbGo">Save the ${p.bills} bills and fill ${p.filled} payments</button></div>`;
          $('#tbGo').onclick = async () => {
            // two clicks, no browser dialog (some browsers block it, and the button then seems dead)
            if (!$('#tbGo').dataset.sure) { $('#tbGo').dataset.sure = 1; $('#tbGo').textContent = `Click again to save ${p.bills} bills and fill ${p.filled} payments`; return; }
            $('#tbGo').disabled = true; $('#tbGo').textContent = 'Saving… (up to two minutes)';
            try { const r = await api('/api/import', { action: 'tally-bills-commit', projectId: proj }); toast(`Saved ${r.bills} bills; filled ${r.filled} payments.`); $('#tbGo').textContent = 'Done'; } catch (e) { alert(e.message); $('#tbGo').disabled = false; }
          };
        } catch (e) { alert(e.message); }
        $('#tbRead').disabled = false; $('#tbRead').textContent = 'Check again';
      };
    }
    // Dream Aspire: the buyers' names, numbers, emails, addresses and PANs from the CRM's collection report
    if (bookOf() === 'aspire') {
      page.insertAdjacentHTML('afterbegin', `<div class="panel"><h2>Buyers' contact details (Dream Aspire)</h2><p class="muted">Reads the latest "Collection Report" in the Aspire CRM folder on Drive (sheet DATA): names, contact number, email, address and PAN of each buyer. Only empty details are filled; a buyer on the sheet that the booking lacks is added; anything that differs is listed for the CRM to check, not changed.</p>
        <div class="actions"><button id="ctRead">Check the collection report</button></div><div id="ctOut"></div></div>`);
      const li = (a) => (a.length ? `<ul class="small">${a.map((x) => `<li>${x}</li>`).join('')}</ul>` : '<p class="small muted">None.</p>');
      $('#ctRead').onclick = async () => {
        $('#ctRead').disabled = true; $('#ctRead').textContent = 'Reading…';
        try {
          const p = await api('/api/import', { action: 'aspire-contacts-preview', projectId: proj });
          $('#ctOut').innerHTML = `<p class="small muted">${esc(p.file)}: ${p.flats} flats on the sheet, ${p.bookings} bookings in the ERP.</p>
            <div class="kpis">${kpi(p.buyers, 'buyers updated')}${kpi(p.phones, 'numbers')}${kpi(p.emails, 'emails')}${kpi(p.addresses, 'addresses')}${kpi(p.pans, 'PANs')}${kpi(p.names, 'names in full')}${kpi(p.added.length, 'co-buyers added')}</div>
            <h3>Co-buyers to add</h3>${li(p.added.map((x) => `${esc(x.unit)}: ${esc(x.name)}`))}
            <h3>Different in the ERP and the sheet (not changed: check each)</h3>${li(p.differ.map((d) => `${esc(d.unit)} buyer ${d.applicant}, ${esc(d.what)}: ERP "${esc(d.erp)}", sheet "${esc(d.sheet)}"`))}
            <h3>Points on the sheet</h3>${li(p.issues.map((i) => `${esc(i.unit)}: ${esc(i.note)}`))}
            <h3>Booked flats not on the sheet (${p.notInSheet.length})</h3><p class="small">${esc(p.notInSheet.join(', '))}</p>
            <div class="actions"><button id="ctGo">Update ${p.buyers} buyers and add ${p.added.length} co-buyers</button></div>`;
          $('#ctGo').onclick = async () => {
            if (!$('#ctGo').dataset.sure) { $('#ctGo').dataset.sure = 1; $('#ctGo').textContent = `Click again to update ${p.buyers} buyers and add ${p.added.length} co-buyers`; return; }
            $('#ctGo').disabled = true; $('#ctGo').textContent = 'Updating…';
            try { const r = await api('/api/import', { action: 'aspire-contacts-commit', projectId: proj }); toast(`Updated ${r.buyers} buyers, added ${r.added} co-buyers.`); $('#ctGo').textContent = 'Done'; } catch (e) { alert(e.message); $('#ctGo').disabled = false; }
          };
        } catch (e) { alert(e.message); }
        $('#ctRead').disabled = false; $('#ctRead').textContent = 'Check again';
      };
      // each buyer's agreement value, stamp duty, registration and other charges from their signed cost sheet
      page.insertAdjacentHTML('afterbegin', `<div class="panel"><h2>Figures from the signed cost sheets</h2><p class="muted">Reads the "Cost sheet figures" workbook in the Aspire CRM documents folder on Drive (one row per flat, taken from each buyer's signed cost sheet). Stamp duty, registration and other charges (payable at possession, with GST) go onto each booking; a different agreement value is changed and the demands already raised are worked out again. Rows marked Check are only listed.</p>
        <div class="actions"><button id="csRead">Check the cost sheet figures</button></div><div id="csOut"></div></div>`);
      $('#csRead').onclick = async () => {
        $('#csRead').disabled = true; $('#csRead').textContent = 'Reading…';
        try {
          const p = await api('/api/import', { action: 'aspire-costsheet-preview', projectId: proj });
          const rs = (n) => n == null ? '–' : '₹' + Math.round(n).toLocaleString('en-IN');
          const lbl = { stamp_duty: 'stamp duty', registration_fee: 'registration', dev_charges: 'other charges' };
          $('#csOut').innerHTML = `<p class="small muted">${esc(p.file)}: ${p.rows} flats on the sheet, ${p.bookings} bookings in the ERP; ${p.same} already match.</p>
            <div class="kpis">${kpi(p.avChanges.length, 'agreement values to change')}${kpi(p.changes.length, 'bookings to fill')}${kpi(p.checks.length, 'to check by hand')}${kpi(p.notBooked.length, 'not booked in the ERP')}</div>
            <h3>Agreement values that change (${p.avChanges.length})</h3><table class="tbl small"><tr><th>Flat</th><th>ERP now</th><th>Cost sheet</th><th>Difference</th></tr>${p.avChanges.map((a) => `<tr><td>${esc(a.unit)}</td><td>${rs(a.from)}</td><td>${rs(a.to)}</td><td>${rs(a.to - a.from)}</td></tr>`).join('')}</table>
            <h3>Stamp duty, registration and other charges (${p.changes.length})</h3>${li(p.changes.map((c) => `${esc(c.unit)}: ${Object.entries(c.set).map(([k, v]) => `${lbl[k]} ${rs(c.before[k])} → ${rs(v)}`).join(', ')}`))}
            <h3>To check by hand (not changed)</h3>${li(p.checks.map((c) => `${esc(c.unit || c.flat)}: ${esc(c.note)}${c.sheetAv != null ? ` (ERP ${rs(c.erpAv)}, sheet ${rs(c.sheetAv)})` : ''}`).concat(p.issues.map((i) => `${esc(i.flat)}: ${esc(i.note)}`)))}
            <h3>On the sheet but not booked in the ERP</h3><p class="small">${esc(p.notBooked.join(', ') || 'none')}</p><h3>Booked in the ERP with no cost sheet</h3><p class="small">${esc(p.noSheet.join(', ') || 'none')}</p>
            ${p.canSave ? `<div class="actions"><button id="csGo">Save the cost sheet figures</button></div>` : '<p class="muted">Only the Chairman or Sameer can save these (they change agreement values).</p>'}`;
          if ($('#csGo')) $('#csGo').onclick = async () => {
            if (!$('#csGo').dataset.sure) { $('#csGo').dataset.sure = 1; $('#csGo').textContent = `Click again to change ${p.avChanges.length} agreement values and fill ${p.changes.length} bookings`; return; }
            $('#csGo').disabled = true; $('#csGo').textContent = 'Saving…';
            try { const r = await api('/api/import', { action: 'aspire-costsheet-commit', projectId: proj }); toast(`Saved: ${r.avDone} agreement values, ${r.updated} bookings filled, ${r.demandsRedone} demands worked out again.`); $('#csGo').textContent = 'Done'; } catch (e) { alert(e.message); $('#csGo').disabled = false; }
          };
        } catch (e) { alert(e.message); }
        $('#csRead').disabled = false; $('#csRead').textContent = 'Check again';
      };
      // TDS: PAN, section and TDS onto the payments, and each payment's challan, from Accounts' TDS working and challan summary
      page.insertAdjacentHTML('afterbegin', `<div class="panel"><h2>TDS from the TDS working and challan summary</h2><p class="muted">Reads the newest "TDS Working" and "TDS Challan Summary" sheets in Drive (01 – Accounts (Aspire)): each TDS row goes onto the payment that paid it (PAN, section, TDS), and the challans onto the payments' TDS year by year (challan no. and deposit date). Only empty details are filled.</p>
        <div class="actions"><button id="tdRead">Check the TDS sheets</button></div><div id="tdOut"></div></div>`);
      $('#tdRead').onclick = async () => {
        $('#tdRead').disabled = true; $('#tdRead').textContent = 'Reading…';
        try {
          const p = await api('/api/import', { action: 'aspire-tds-preview', projectId: proj });
          const rs = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
          $('#tdOut').innerHTML = `<p class="small muted">${esc(p.files)}: ${p.rows} TDS rows, ${p.challans} challans; ${p.matched} rows found in the payments.</p>
            <div class="kpis">${kpi(p.filled, 'payments filled')}${kpi(p.pans, 'PANs')}${kpi(p.tds, 'TDS amounts')}${kpi(p.challansPlaced, 'challans placed')}${kpi(p.lateDeposits, 'deposited late')}${kpi(p.notDeposited, 'TDS with no challan')}</div>
            <h3>By financial year</h3><table class="tbl small"><tr><th>Year</th><th>TDS deducted</th><th>Deposited</th><th>Short (+) / over (−)</th><th>Interest</th><th>Late fee</th></tr>
            ${p.summary.map((y) => `<tr><td>${esc(y.fy)}</td><td>${rs(y.tds)}</td><td>${rs(y.deposited)}</td><td class="${Math.abs(y.gap) > 1 ? 'bad-t' : ''}">${rs(y.gap)}</td><td>${rs(y.interest)}</td><td>${rs(y.late)}</td></tr>`).join('')}</table>
            <h3>TDS rows not found in the payments (${p.unmatched}): largest</h3>${li(p.unmatchedTop.map((x) => `${fmtD(x.date)} ${esc(x.party)}: paid ${rs(x.paid)}, TDS ${rs(x.tds)}`))}
            <div class="actions"><button id="tdGo">Fill ${p.filled} payments</button></div>`;
          $('#tdGo').onclick = async () => {
            if (!$('#tdGo').dataset.sure) { $('#tdGo').dataset.sure = 1; $('#tdGo').textContent = `Click again to fill ${p.filled} payments`; return; }
            $('#tdGo').disabled = true; $('#tdGo').textContent = 'Filling…';
            try { const r = await api('/api/import', { action: 'aspire-tds-commit', projectId: proj }); toast(`Filled ${r.filled} payments: ${r.pans} PANs, ${r.tds} TDS amounts, ${r.challansPlaced} challans.`); $('#tdGo').textContent = 'Done'; } catch (e) { alert(e.message); $('#tdGo').disabled = false; }
          };
        } catch (e) { alert(e.message); }
        $('#tdRead').disabled = false; $('#tdRead').textContent = 'Check again';
      };
      // the bank entries' heads, payees and flats from Accounts' cash flow workbook
      page.insertAdjacentHTML('afterbegin', `<div class="panel"><h2>Heads and payees from the Dream Aspire Cash Flow sheet</h2><p class="muted">Reads the newest "Dream Aspire Cash Flow" workbook in Drive (01 – Accounts (Aspire) / Cash Flow, FD, Loans &amp; Refunds), sheets ASPIRE_EXPENSES and ASPIRE_COLLECTION. Each line is matched to its bank entry in Payments Out or Receipts by date, amount, bank and narration. Only empty Cash Flow Heads, payees, payers and flats are filled; a head the ERP has that differs is listed, not changed.</p>
        <div class="actions"><button id="cfRead">Check the cash flow sheet</button></div><div id="cfOut"></div></div>`);
      $('#cfRead').onclick = async () => {
        $('#cfRead').disabled = true; $('#cfRead').textContent = 'Reading… (up to a minute)';
        try {
          const p = await api('/api/import', { action: 'aspire-cashflow-preview', projectId: proj });
          const fills = p.paymentHeads + p.payees + p.receiptHeads + p.payers + p.units;
          $('#cfOut').innerHTML = `<p class="small muted">${esc(p.file)}: ${p.sheet.payments.toLocaleString('en-IN')} payments and ${p.sheet.receipts.toLocaleString('en-IN')} receipts on the sheet; ${p.matched.payments.toLocaleString('en-IN')} and ${p.matched.receipts.toLocaleString('en-IN')} found in the ERP.</p>
            <div class="kpis">${kpi(p.paymentHeads, 'payment heads')}${kpi(p.payees, 'payees')}${kpi(p.receiptHeads, 'receipt heads')}${kpi(p.payers, 'payers')}${kpi(p.units, 'flats on receipts')}${kpi(p.newHeads.length, 'new heads')}</div>
            <p class="small">Still without a head after this: ${p.erpNoHeadLeft.payments} payments and ${p.erpNoHeadLeft.receipts} receipts (not on the sheet).</p>
            <h3>New heads to add (${p.newHeads.length})</h3>${li(p.newHeads.map((h) => `${h.side === 'payment' ? 'Payment' : 'Receipt'}: ${esc(h.name)} (${esc(h.section)})`))}
            <h3>Head in the ERP differs from the sheet (${p.differ}, not changed)</h3>${li(p.differTop.map((d) => `${d.side === 'payment' ? 'Payment' : 'Receipt'}: ERP "${esc(d.erp)}", sheet "${esc(d.sheet)}" × ${d.n}`))}
            <h3>On the sheet, not found in the ERP (${p.notInErp.payments} payments, ${p.notInErp.receipts} receipts): largest</h3>${li(p.notInErp.sample.map((x) => `${x.side === 'payment' ? 'Paid' : 'Received'} ${fmtD(x.date)} ₹${Number(x.amount).toLocaleString('en-IN')} ${esc(x.desc)} (${esc(x.head)}, line ${x.line})`))}
            <div class="actions"><button id="cfGo">Fill ${fills.toLocaleString('en-IN')} entries</button></div>`;
          $('#cfGo').onclick = async () => {
            if (!$('#cfGo').dataset.sure) { $('#cfGo').dataset.sure = 1; $('#cfGo').textContent = `Click again to fill ${fills.toLocaleString('en-IN')} entries`; return; }
            $('#cfGo').disabled = true; $('#cfGo').textContent = 'Filling…';
            try { const r = await api('/api/import', { action: 'aspire-cashflow-commit', projectId: proj }); toast(`Filled ${r.paymentHeads} payment heads, ${r.payees} payees, ${r.receiptHeads} receipt heads.`); $('#cfGo').textContent = 'Done'; } catch (e) { alert(e.message); $('#cfGo').disabled = false; }
          };
        } catch (e) { alert(e.message); }
        $('#cfRead').disabled = false; $('#cfRead').textContent = 'Check again';
      };
    }
    if ($('#reset')) $('#reset').onclick = async () => {
      const t = prompt('This removes all imported data for this project so it can be imported again. Type CLEAR to confirm.');
      if (t === null) return;
      try { const r = await api('/api/import', { action: 'reset', projectId: proj, confirm: t.trim().toUpperCase() }); toast(`Cleared ${r.removedUnits} units. You can import again now.`); importPage(); } catch (e) { alert(e.message); }
    };
    if (!$('#read')) return;
    let dates = {};
    $('#read').onclick = async () => {
      $('#read').disabled = true; $('#read').textContent = 'Reading… (up to a minute)';
      try { const p = await api('/api/import', { action: 'preview', projectId: proj, stageDates: dates }); dates = p.stageDates; showPreview(p); } catch (e) { alert(e.message); }
      $('#read').disabled = false; $('#read').textContent = 'Read the sheet again';
    };
    function showPreview(p) {
      const s = p.summary;
      const keys = Object.keys(p.stageDates).sort();
      $('#preview').innerHTML = `<div class="panel"><h2>Step 2: what the sheet holds</h2><div class="kpis">${kpi(s.units, 'units')}${kpi(s.bookings, 'bookings')}${kpi(s.registered, 'registered')}${kpi(cr(s.agreementValue), 'agreement value')}${kpi(cr(s.demanded), 'demanded')}
          ${kpi(cr(s.receivedAv + s.receivedTds), 'received AV + TDS')}${kpi(cr(s.receivedGst), 'GST received')}${kpi(s.receipts, 'receipts')}</div>
        <p class="small muted">Units: ${Object.entries(s.byStatus).map(([k, v]) => `${STATUS[k] || k} ${v}`).join(' · ')}</p></div>
        <div class="panel"><h2>Step 3: confirm when each stage was demanded</h2><p class="muted">The sheet records only each buyer's latest demand date. These dates are the most common ones found; correct any that are wrong. A buyer booked after a stage date is demanded on their booking date instead.</p>
          <table>${keys.map((k) => { const [w, st] = k.split('|'); return `<tr><td>${esc(w)} Wing</td><td>${esc(st)}</td><td><input type="date" data-k="${esc(k)}" value="${esc(p.stageDates[k] || '')}"></td></tr>`; }).join('')}</table></div>
        <div class="panel"><h2>Step 4: items the team will verify (${s.issues})</h2><p class="muted">These are imported as they are and listed on the "Data to verify" page, where CRM and Accounts check and close each one.</p>
          <table><tr><th>Type</th><th class="num">Count</th><th>Example</th></tr>${Object.entries(s.issuesByKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<tr><td>${esc(KIND[k] || k)}</td><td class="num">${n}</td><td class="small">${esc((p.examples[k] || [])[0] ? `${p.examples[k][0].unit || ''} ${p.examples[k][0].detail}` : '')}</td></tr>`).join('')}</table></div>
        <div class="panel"><h2>Step 5: import</h2><p class="muted">Imports all units, bookings, buyers, demands and receipts into Dream Signature. Receipts come in as approved (the money is already in the bank) and are marked as imported.</p>
          <div class="actions"><button id="go">Import ${s.bookings} bookings now</button></div><div id="result"></div></div>`;
      document.querySelectorAll('[data-k]').forEach((i) => (i.onchange = () => { dates[i.dataset.k] = i.value; }));
      $('#go').onclick = async () => {
        if (keys.some((k) => !dates[k])) return alert('Enter a date for every stage first.');
        if (!confirm(`Import ${s.bookings} bookings, ${s.receipts} receipts and ${s.issues} items to verify into the ERP?`)) return;
        $('#go').disabled = true; $('#go').textContent = 'Importing…';
        try { const r = await api('/api/import', { action: 'commit', projectId: proj, stageDates: dates }); toast(`Imported ${r.bookings} bookings and ${r.receipts} receipts.`); go('#/verify'); }
        catch (e) { $('#go').disabled = false; $('#go').textContent = `Import ${s.bookings} bookings now`; alert(e.message); }
      };
    }
  }

  // ---------- data to verify ----------
  async function verify() {
    if (!proj) return noProject();
    const tab = store.get('erp_vtab') || 'open';
    const [d, DB] = await Promise.all([api(`/api/verify?project=${proj}&status=${tab}`), can('ledger.view') ? api(`/api/dashboard?project=${proj}`).catch(() => null) : null]);
    const kinds = [...new Set(d.rows.map((r) => r.kind))];
    // checks worked out from the live figures (they clear by themselves once the entry is corrected)
    const live = DB && DB.actions ? [['sdrGaps', 'SDR received and SDR paid do not agree', (x) => `difference ${inr(x.sdrDifference)}`], ['missingDates', 'Key dates missing', (x) => `missing: ${x.missing || ''}`]].map(([k, h, f]) => [h, DB.actions[k] || [], f]) : [];
    const kf = store.get('erp_vkind') || '';
    const rows = d.rows.filter((r) => !kf || r.kind === kf);
    $('#page').innerHTML = `<div class="page-head"><div><h1>Data to verify</h1><p class="muted">Everything the import found that does not add up. Check each against the documents and the bank, correct it in the ERP if needed, then close it with a note of what was done.</p></div></div>
      <div class="panel"><div class="kpis">${kpi(d.counts.open, 'open')}${kpi(d.counts.money, 'involve money', d.counts.money ? 'bad' : '')}${kpi(d.counts.resolved, 'closed')}</div></div>
      ${live.filter(([, r]) => r.length).map(([h, r, f]) => `<details class="panel"><summary><b>${esc(h)}</b> <span class="pill warn">${r.length}</span> <span class="small muted">from the live figures; clears once the flat is corrected · tap to see</span></summary>
        <div class="table-wrap" style="margin-top:10px"><table><tr><th>Flat</th><th>Buyer</th><th></th></tr>${r.map((x) => `<tr><td><b>${esc(x.unit)}</b></td><td>${esc(x.applicant || '')}</td><td class="small">${esc(f(x))}</td></tr>`).join('')}</table></div></details>`).join('')}
      <div class="tabs">${[['open', 'Open'], ['resolved', 'Closed']].map(([k, l]) => `<button class="tab ${k === tab ? 'on' : ''}" data-t="${k}">${l}</button>`).join('')}
        <select id="kind" class="proj" style="margin-left:8px"><option value="">All types</option>${kinds.map((k) => `<option value="${esc(k)}" ${k === kf ? 'selected' : ''}>${esc(KIND[k] || k)}</option>`).join('')}</select></div>
      <div class="panel table-wrap"><input class="search" id="q" placeholder="Search unit or text"><table><tr><th>Unit</th><th>Type</th><th>What was found</th><th>${tab === 'open' ? '' : 'Resolution'}</th></tr>
      ${rows.map((r) => `<tr data-s="${esc(((r.unit_no || '') + ' ' + r.detail).toLowerCase())}"><td style="white-space:nowrap">${r.booking_id ? `<a href="#/booking/${r.booking_id}">${esc(r.unit_no)}</a>` : esc(r.unit_no || 'Project')}</td>
        <td class="small">${r.severity === 'money' ? '<span class="pill bad">money</span> ' : '<span class="pill grey">data</span> '}${esc(KIND[r.kind] || r.kind)}</td><td class="small">${esc(r.detail)}</td>
        <td class="small">${tab === 'open' ? (d.canResolve ? `<button class="small" data-fix="${r.id}">Close</button>` : '') : `${esc(r.resolution || '')}<br><span class="muted">${esc(r.resolved_by_name || '')} · ${fmtD((r.resolved_at || '').slice(0, 10))}</span>${d.canResolve ? ` <a href="#" data-re="${r.id}">reopen</a>` : ''}`}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Nothing here.</td></tr>'}</table></div>`;
    // Aspire: each buyer's actual payments from the CRM transaction sheet (CRM checks, Accounts saves)
    if (bookOf() === 'aspire' && anyOf('inventory.view', 'ledger.view')) {
      $('#page .page-head').insertAdjacentHTML('afterend', `<div class="panel"><h2>Payments from the CRM transaction sheet</h2><p class="muted">Reads the "transaction details" workbook in the Aspire CRM folder on Drive. Each flat's single opening entry is replaced by the payments listed on the sheet, principal and GST separately, so GST shows as received only where it was paid. Payments already entered in the ERP are not added again. CRM checks the list; Accounts saves it.</p>
        <div class="actions"><button id="txRead">Check the transaction sheet</button></div><div id="txOut"></div></div>`);
      $('#txRead').onclick = async () => {
        $('#txRead').disabled = true; $('#txRead').textContent = 'Reading…';
        try {
          const p = await api('/api/import', { action: 'aspire-receipts-preview', projectId: proj });
          const rs = (n) => '₹' + Math.round(n || 0).toLocaleString('en-IN');
          const li = (a) => (a.length ? `<ul class="small">${a.map((x) => `<li>${x}</li>`).join('')}</ul>` : '<p class="small muted">None.</p>');
          $('#txOut').innerHTML = `<p class="small muted">${esc(p.file)}: ${p.flats} flats.</p>
            <div class="kpis">${kpi(p.differ.length, 'flats that change')}${kpi(p.issues.length, 'points to check')}</div>
            <div class="table-wrap"><table class="tbl small"><tr><th>Flat</th><th>Received now</th><th>By the sheet</th><th>GST now</th><th>GST by the sheet</th></tr>${p.differ.map((x) => `<tr><td>${esc(x.unit)}</td><td>${rs(x.before)}</td><td>${rs(x.after)}</td><td>${rs(x.gstBefore)}</td><td>${rs(x.gstAfter)}</td></tr>`).join('')}</table></div>
            <h3>Points to check</h3>${li(p.issues.map((i) => `${esc(i.unit || '')}: ${esc(i.detail || i.note || '')}`))}
            ${p.canSave ? `<div class="actions"><button id="txGo">Save the payments</button></div>` : '<p class="muted">Check the list. If the sheet is right, ask Accounts to save it. If not, correct the sheet on Drive and check again.</p>'}`;
          if ($('#txGo')) $('#txGo').onclick = async () => {
            if (!$('#txGo').dataset.sure) { $('#txGo').dataset.sure = 1; $('#txGo').textContent = `Click again to update ${p.differ.length} flats`; return; }
            $('#txGo').disabled = true; $('#txGo').textContent = 'Saving…';
            try { const r = await api('/api/import', { action: 'aspire-receipts-commit', projectId: proj }); toast(`Saved: ${r.flats} flats, ${r.added} payments.`); $('#txGo').textContent = 'Done'; } catch (e) { alert(e.message); $('#txGo').disabled = false; }
          };
        } catch (e) { alert(e.message); }
        $('#txRead').disabled = false; $('#txRead').textContent = 'Check again';
      };
    }
    document.querySelectorAll('.tab[data-t]').forEach((t) => (t.onclick = () => { store.set('erp_vtab', t.dataset.t); verify(); }));
    $('#kind').onchange = (e) => { store.set('erp_vkind', e.target.value); verify(); };
    $('#q').oninput = (e) => { const q = e.target.value.toLowerCase(); document.querySelectorAll('tr[data-s]').forEach((tr) => (tr.style.display = tr.dataset.s.includes(q) ? '' : 'none')); };
    document.querySelectorAll('[data-fix]').forEach((b) => (b.onclick = () => dialog(`<h2>Close this item</h2><p class="small">${esc(d.rows.find((r) => r.id === +b.dataset.fix).detail)}</p>
      <label>What was checked or corrected</label><textarea name="resolution" rows="3" required placeholder="e.g. Checked bank statement: ₹1,50,000 received on 12 Mar into the collection account; receipt added in the ERP."></textarea>`,
    async (x) => { await api('/api/verify', { action: 'resolve', id: +b.dataset.fix, ...x }); toast('Closed.'); verify(); })));
    document.querySelectorAll('[data-re]').forEach((a) => (a.onclick = async (e) => { e.preventDefault(); await api('/api/verify', { action: 'reopen', id: +a.dataset.re }); verify(); }));
  }

  start();
})();

// ---------- pick lists (Rafi Sir, 10 Dec 2026: "Dixita is not getting drop down in cash flow head") ----------
// The browser's own suggestion list shows nothing until you type, hides everything once the box has a value, and
// barely works on iPad. Every box with a list now opens the whole list on a tap, filters as you type (any case,
// spacing or punctuation, words in any order) and takes a tap or Enter.
(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const key = (s) => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  let menu = null, box = null, items = [], hi = -1;
  const close = () => { if (menu) menu.remove(); menu = null; box = null; hi = -1; };
  const opts = (inp) => {
    const id = inp.dataset.pickList || inp.getAttribute('list');
    const dl = id && document.getElementById(id);
    return dl ? [...dl.options].map((o) => ({ v: o.value, t: o.textContent && o.textContent !== o.value ? o.textContent : '' })) : [];
  };
  const draw = () => {
    if (!box) return;
    const all = opts(box), q = key(box.dataset.pickTyped || ''), words = q ? q.split(' ') : [];
    const nq = q.replace(/ /g, '');
    items = all.filter((o) => { const k = key(o.v + ' ' + o.t); return !words.length || words.every((w) => k.includes(w)) || k.replace(/ /g, '').includes(nq); })
      .map((o, i) => [o, i, /^[a-z]/i.test(o.v) && !/\d{6,}/.test(o.v) ? 0 : 1]).sort((a, b) => a[2] - b[2] || a[1] - b[1]).map((x) => x[0]).slice(0, 300); // real names first, bank narrations last
    hi = items.length ? 0 : -1;
    const r = box.getBoundingClientRect(), below = window.innerHeight - r.bottom, up = below < 220 && r.top > below;
    Object.assign(menu.style, { left: r.left + 'px', width: Math.max(r.width, 260) + 'px', maxHeight: Math.min(320, (up ? r.top : below) - 12) + 'px', top: up ? '' : r.bottom + 2 + 'px', bottom: up ? window.innerHeight - r.top + 2 + 'px' : '' });
    menu.innerHTML = items.length ? items.map((o, i) => `<div class="pk-i${i === hi ? ' on' : ''}" data-i="${i}">${esc(o.v)}${o.t ? ` <span class="muted small">${esc(o.t)}</span>` : ''}</div>`).join('') + (items.length === 300 ? '<div class="pk-n muted small">Type to narrow the list</div>' : '') : '<div class="pk-n muted small">Nothing on the list matches</div>';
  };
  const pick = (i) => { const o = items[i]; if (!o || !box) return; box.value = o.v; box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new Event('change', { bubbles: true })); close(); };
  const open = (inp) => {
    if (inp.disabled || inp.readOnly) return;
    if (inp.getAttribute('list')) { inp.dataset.pickList = inp.getAttribute('list'); inp.removeAttribute('list'); inp.setAttribute('autocomplete', 'off'); }
    if (box === inp) return;
    close(); box = inp; inp.dataset.pickTyped = '';
    menu = document.createElement('div'); menu.className = 'pk-menu';
    (inp.closest('dialog') || document.body).appendChild(menu);
    menu.addEventListener('mousedown', (e) => { e.preventDefault(); const el = e.target.closest('.pk-i'); if (el) pick(+el.dataset.i); });
    draw();
  };
  document.addEventListener('focusin', (e) => { const t = e.target; if (t instanceof HTMLInputElement && (t.getAttribute('list') || t.dataset.pickList)) open(t); else if (menu && !(menu.contains(t))) close(); });
  document.addEventListener('click', (e) => { const t = e.target; if (t instanceof HTMLInputElement && t.dataset.pickList && t !== box) open(t); });
  document.addEventListener('focusout', (e) => { if (e.target === box) setTimeout(() => { if (document.activeElement !== box) close(); }, 150); });
  document.addEventListener('input', (e) => { if (e.target === box && e.isTrusted) { box.dataset.pickTyped = box.value; draw(); } });
  document.addEventListener('keydown', (e) => {
    if (!menu || e.target !== box) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(0, Math.min(items.length - 1, hi + (e.key === 'ArrowDown' ? 1 : -1))); menu.querySelectorAll('.pk-i').forEach((el, i) => el.classList.toggle('on', i === hi)); menu.querySelector('.pk-i.on')?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter' && box.dataset.pickTyped && hi >= 0) { e.preventDefault(); pick(hi); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') close();
  }, true);
  window.addEventListener('resize', close);
  document.addEventListener('scroll', (e) => { if (menu && !menu.contains(e.target)) close(); }, true);
})();
