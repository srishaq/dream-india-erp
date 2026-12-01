// Screens for the site team's step-by-step PDF guide (Construction on the phone). Runs the ERP on an EMPTY database
// with made-up sample data only (Sample Steel Suppliers …), signs in as a sample Site Head and saves phone screenshots.
//   DATABASE_URL=postgres://…/empty_db OUT=/path node scripts/make-site-guide.js
require('./login-code-helper');
process.env.PORT = process.env.PORT || '3320';
require('./dev-server');
const path = require('path');
const { chromium, devices } = require('playwright');
const db = require('../lib/db');
const auth = require('../lib/auth');
const BASE = `http://localhost:${process.env.PORT}`, PW = 'guide-pass-1', OUT = process.env.OUT || '/tmp/site-guide';
const ist = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, k) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
async function api(cookie, p, body) {
  const r = await fetch(BASE + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Origin: BASE, ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${p}: ${j.error || r.status}`);
  return { j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}
(async () => {
  try {
    await new Promise((r) => setTimeout(r, 400));
    await api('', '/api/session', { action: 'setup', name: 'Demo Admin', username: 'demo', password: PW });
    const sig = await db.one("select id from projects where code = 'SIGNATURE'");
    for (const [u, n, r] of [['sitehead', 'Site Head', 'site_head'], ['sameer', 'Management', 'management'], ['farhan', 'Purchase', 'purchase_team']]) {
      const x = await db.one('insert into users (username, name, role, password_hash, all_projects, email) values ($1, $2, $3, $4, true, $5) returning id', [u, n, r, auth.hashPassword(PW), u + '@example.com']);
      await db.q('insert into user_projects (user_id, project_id) values ($1, $2) on conflict do nothing', [x.id, sig.id]).catch(() => {});
    }
    const as = async (u) => (await api('', '/api/session', { action: 'login', username: u, password: PW })).cookie;
    const sh = await as('sitehead'), sameer = await as('sameer'), farhan = await as('farhan');
    const t = ist(), y = addDays(t, -1);
    const S = (await api(sh, '/api/site')).j;
    const A = Object.values(S.towers).find((x) => x.key === 'a'), sl = [...A.slabs].sort((x, z) => x.seq - z.seq);
    for (const [i, s0] of sl.slice(0, 3).entries()) await api(sh, '/api/site', { op: 'set', col: 'progress', id: s0.id, data: { status: 'cast', stage: 'cast', actualStart: addDays(t, -60 + i * 15), actualEnd: addDays(t, -50 + i * 15) } });
    await api(sh, '/api/site', { op: 'set', col: 'progress', id: sl[3].id, data: { status: 'progress', stage: 'reinforcement', actualStart: addDays(t, -5) } });
    const kv = require('../lib/portal/kv');
    for (const s0 of sl.slice(0, 4)) { const d = await kv.hget('site:progress', s0.id); await kv.hset('site:progress', s0.id, { ...d, updatedAt: addDays(t, -2) + 'T10:00:00.000Z' }); }
    await api(sh, '/api/site', { op: 'set', col: 'dpr', id: y, data: { date: y, weather: 'Clear', contractor: 'Sample Infrastructure', total: 96,
      labour: [{ trade: 'Carpenter', count: 40 }, { trade: 'Steel fixer', count: 26 }, { trade: 'Helper / labour', count: 28 }, { trade: 'Mason', count: 2 }],
      work: [{ tag: 'a', text: '1) Column steel binding 2) Beam bottom & slab shuttering 3) Curing' }, { tag: 'b', text: 'Material shifting' }, { tag: 'site', text: 'Steel cutting & bending' }], issues: '' } });
    const P = (ck, b) => api(ck, '/api/me?purchase=1', b);
    const g = (await api(sh, '/api/me?purchase=1')).j;
    const line = (g.budget.lines.find((l) => l.steel > 0 && !/Foundation/.test(l.floor)) || g.budget.lines[0]).key;
    const steel = (await P(sh, { op: 'request', data: { material: 'Steel', items: [{ spec: '12 mm', qty: 6 }, { spec: '16 mm', qty: 9 }], line, wing: 'A wing', neededBy: addDays(t, 3) } })).j.doc;
    await P(sameer, { op: 'approve', id: steel.id, data: {} });
    await P(farhan, { op: 'order', id: steel.id, data: { vendor: 'Sample Steel Suppliers', items: [{ spec: '12 mm', qty: 6, rate: 61500 }, { spec: '16 mm', qty: 9, rate: 60800 }], amount: 916200, billNo: 'SSS-2291', poNo: 'PO-2291' } });

    const browser = await chromium.launch();
    const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 2 });
    const [name, value] = sh.split('=');
    await ctx.addCookies([{ name, value, url: BASE }]);
    const page = await ctx.newPage();
    const shot = async (f, sel) => { await page.waitForTimeout(700); if (sel) await (await page.$(sel)).screenshot({ path: path.join(OUT, f) }); else await page.screenshot({ path: path.join(OUT, f) }); console.log('shot', f); };
    const open = async (h = 'today') => { await page.goto(`${BASE}/site#${h}`); await page.waitForSelector('.four', { timeout: 20000 }); await page.waitForTimeout(800); };
    await open(); await shot('01-home.png');
    await page.evaluate(() => window.scrollTo(0, document.querySelector('.dlist').getBoundingClientRect().top + window.scrollY - 80)); await shot('02-home-lower.png');
    await page.evaluate(() => window.scrollTo(0, 0)); await page.click('[data-lang-set="hi"]'); await shot('03-hindi.png');
    await page.click('[data-lang-set="en"]');
    await page.click('[data-qdpr]'); await page.waitForSelector('#sheetForm'); await shot('04-dpr-top.png');
    await page.evaluate(() => { const el = document.querySelector('.warea'); el.scrollIntoView({ block: 'start' }); }); await shot('05-dpr-work.png');
    await page.evaluate(() => { const b = [...document.querySelectorAll('.wchip[data-cast]')][0]; b.click(); b.scrollIntoView({ block: 'center' }); }); await shot('06-dpr-casting.png');
    await page.evaluate(() => document.querySelector('#q-iss').scrollIntoView({ block: 'center' })); await shot('07-dpr-send.png');
    await page.click('[data-close]'); await page.waitForTimeout(400);
    await page.evaluate(() => document.querySelector('.bld').scrollIntoView({ block: 'center' })); await shot('08-slab-chips.png');
    await page.click('.bld [data-qstage*=":cast"]'); await page.waitForSelector('#qs-date'); await shot('09-slab-cast.png');
    await page.click('[data-close]'); await page.waitForTimeout(400);
    await page.evaluate(() => window.scrollTo(0, 0)); await page.click('[data-prec]'); await page.waitForTimeout(800); await shot('10-came-pick.png');
    await page.click('#sheetForm [data-prcv]'); await page.waitForSelector('#c-no'); await shot('11-came-form.png');
    await page.click('[data-close]'); await page.waitForTimeout(400);
    await page.click('[data-newh]'); await page.waitForTimeout(800); await shot('12-problem.png');
    await page.click('[data-close]'); await page.waitForTimeout(400);
    await page.click('[data-preq]'); await page.waitForTimeout(800); await shot('13-request.png');
    await page.click('[data-close]').catch(() => {});
    await browser.close();
    process.exit(0);
  } catch (e) { console.error(e); process.exit(1); }
})();
