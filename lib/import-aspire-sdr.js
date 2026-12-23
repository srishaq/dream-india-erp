// Dream Aspire: the stamp duty, registration and legal charges each buyer paid, with dates, from the CRM's
// "SDR amount" workbook (Savita, 17 Dec 2026). Columns:
//   SR.NO. | FLAT NO. | SDR AMOUNT | Registration | Legal & Documentation | total | Date
// A row with no SR.NO. is a further payment for the flat above. Each row becomes one approved receipt on the flat's
// booking, split stamp duty / registration / other (legal), marked as an import (opening) so it can be told apart.
// A row that matches a receipt already in the ERP (same amount within 10 days, or the same SDR total) is not added again.
// Dates on the sheet are month/day/year (2/29/2024, 12/7/2025); real date cells are read as dates.
const audit = require('./audit');
const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const num = (v) => { if (v == null || v === '') return 0; const n = typeof v === 'number' ? v : Number(String(v).replace(/[,₹\s]/g, '')); return Number.isFinite(n) ? n : 0; };

function dateOf(v) {
  const s = clean(v);
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/); if (!m) return null;
  let [, mo, d, y] = m.map(Number); if (y < 100) y += 2000;
  if (mo > 12 && d <= 12) [d, mo] = [mo, d]; // a day/month date slipped in
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2015 || y > 2035) return null;
  if (d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parse(tabs) {
  const sheet = (tabs || []).find((t) => (t.rows || []).some((r) => r.some((c) => /flat\s*no/i.test(String(c || ''))))) || (tabs || [])[0];
  if (!sheet) throw new Error('The workbook has no sheet with a "FLAT NO." column.');
  const rows = sheet.rows || [];
  const h = rows.findIndex((r) => r.some((c) => /flat\s*no/i.test(String(c || ''))));
  const head = rows[h].map((c) => clean(c).toLowerCase());
  const col = (re) => head.findIndex((c) => re.test(c));
  const C = { flat: col(/flat/), sdr: col(/sdr|stamp/), reg: col(/regist/), legal: col(/legal|document/), total: col(/^total/), date: col(/date/) };
  if (C.flat < 0 || C.sdr < 0 || C.date < 0) throw new Error('The sheet needs FLAT NO., SDR AMOUNT and Date columns.');
  const lines = [], issues = [];
  for (const r of rows.slice(h + 1)) {
    const flatN = num(r[C.flat]); if (!flatN) continue;
    const unit = `A-${Math.round(flatN)}`;
    const sdr = r2(num(r[C.sdr])), reg = C.reg >= 0 ? r2(num(r[C.reg])) : 0, legal = C.legal >= 0 ? r2(num(r[C.legal])) : 0;
    const amount = r2(sdr + reg + legal); if (!amount) continue;
    const date = dateOf(r[C.date]);
    if (!date) { issues.push({ unit, kind: 'no-date', detail: `${unit}: no readable date for ${amount.toLocaleString('en-IN')}; not added.` }); continue; }
    const total = C.total >= 0 ? r2(num(r[C.total])) : amount;
    // differences up to ₹100 are rounding: not raised (Rafi Sir, 22 Dec 2026: "clear anything up to 100 rupees")
    if (total && Math.abs(total - amount) > 100) issues.push({ unit, kind: 'total', detail: `${unit} ${date}: SDR + registration + legal = ${amount.toLocaleString('en-IN')} but the total column says ${total.toLocaleString('en-IN')}; the parts were used.` });
    lines.push({ unit, date, sdr, reg, legal, amount });
  }
  return { lines, issues, summary: { lines: lines.length, flats: new Set(lines.map((l) => l.unit)).size, amount: r2(lines.reduce((a, l) => a + l.amount, 0)) } };
}

async function plan(q, parsed, projectId) {
  const issues = [...parsed.issues];
  const units = [...new Set(parsed.lines.map((l) => l.unit))];
  const bks = await q(`select distinct on (u.unit_no) u.unit_no, k.id from units u join bookings k on k.unit_id = u.id
      where u.project_id = $1 and u.unit_no = any($2::text[]) and k.status in ('active', 'pending') order by u.unit_no, k.id desc`, [projectId, units]);
  const B = new Map(bks.map((x) => [x.unit_no, x.id]));
  const ent = await q(`select r.id, r.booking_id, r.received_on::text as date, r.amount, coalesce(sum(s.amount) filter (where s.head in ('stamp_duty', 'registration', 'other')), 0) as sdr
      from receipts r join receipt_splits s on s.receipt_id = r.id where r.booking_id = any($1::int[]) and r.status in ('approved', 'pending') group by r.id`, [bks.map((x) => x.id)]);
  const add = [], dup = [], noBooking = [];
  for (const u of units) {
    const k = B.get(u), mine = parsed.lines.filter((l) => l.unit === u);
    if (!k) { noBooking.push(u); continue; }
    const have = ent.filter((e) => e.booking_id === k && Number(e.sdr) > 0).map((e) => ({ ...e, used: false }));
    const haveTotal = r2(have.reduce((a, e) => a + Number(e.sdr), 0)), sheetTotal = r2(mine.reduce((a, l) => a + l.amount, 0));
    if (have.length && Math.abs(haveTotal - sheetTotal) <= 1) { dup.push(...mine.map((l) => ({ ...l, why: 'the same SDR total is already in the ERP' }))); continue; }
    for (const l of mine) {
      const m = have.find((e) => !e.used && (Math.abs(Number(e.sdr) - l.amount) <= 1 || Math.abs(Number(e.amount) - l.amount) <= 1) && Math.abs(Date.parse(e.date) - Date.parse(l.date)) <= 10 * 864e5);
      if (m) { m.used = true; dup.push({ ...l, why: `already in the ERP (receipt ${m.id})` }); } else add.push({ ...l, booking: k });
    }
  }
  if (noBooking.length) issues.push({ unit: null, kind: 'no-booking', detail: `No booking in the ERP for ${noBooking.join(', ')}: not added.` });
  return { add, dup, noBooking, issues, amount: r2(add.reduce((a, l) => a + l.amount, 0)) };
}

async function commit(t, parsed, { projectId, user, source }) {
  const p = await plan(t.q, parsed, projectId);
  let added = 0;
  for (const [i, l] of p.add.entries()) {
    const key = `aspire-sdr:${l.unit}:${l.date}:${l.amount}`;
    if (await t.one('select 1 from receipts where import_key = $1 limit 1', [key])) continue; // saved by an earlier run
    const r = await t.one(`insert into receipts (project_id, booking_id, received_on, amount, mode, status, approved_at, opening, note, import_key)
        values ($1, $2, $3, $4, 'bank', 'approved', now(), true, $5, $6) returning id`,
      [projectId, l.booking, l.date, l.amount, `Stamp duty, registration and legal charges, from the Aspire CRM "SDR amount" sheet (${source}).`, key]);
    if (!r) continue;
    const parts = [['stamp_duty', l.sdr], ['registration', l.reg], ['other', l.legal]].filter(([, a]) => a > 0);
    for (const [head, a] of parts) await t.q('insert into receipt_splits (receipt_id, head, amount) values ($1, $2, $3)', [r.id, head, a]);
    added++; void i;
  }
  const run = await t.one('insert into import_runs (project_id, source, summary, created_by) values ($1, $2, $3, $4) returning id', [projectId, source, { ...parsed.summary, added, kind: 'aspire-sdr' }, user.id]);
  if (p.issues.length) await t.q(`insert into import_issues (run_id, project_id, unit_no, kind, severity, detail) select $1, $2, x.unit, x.kind, 'money', x.detail from json_to_recordset($3::json) as x(unit text, kind text, detail text)`, [run.id, projectId, JSON.stringify(p.issues)]);
  await audit.record(t.q, { user, action: 'import', entity: 'aspire-sdr', entityId: run.id, after: { added, alreadyIn: p.dup.length, noBooking: p.noBooking } });
  return { added, alreadyIn: p.dup.length, noBooking: p.noBooking, issues: p.issues.length, amount: p.amount };
}

// Saved by the 5-minute job once for each version of the sheet in the Aspire CRM folder (as the cost sheets were), with
// a summary emailed (Rafi Sir asked for it to be put in the ERP, 17 Dec 2026).
async function runOnce() {
  const db = require('./db');
  const KEY = 'sdr:aspire:done';
  const last = (await db.one('select value from settings where key = $1', [KEY]))?.value;
  const prj = await db.one("select id from projects where code = 'ASPIRE'"); if (!prj) return { skipped: 'no Aspire project' };
  const drive = require('./drive');
  const files = (await drive.statementFiles([require('./custdocs-import').FOLDER('ASPIRE')])).filter((f) => /^sdr\s*amount/i.test(f.name) && /\.xlsx?$/i.test(f.name));
  if (!files.length) return { skipped: 'no SDR amount sheet' };
  const mod = String(files[0].modifiedTime || '');
  if (last && mod <= String(last.sheetModified || '')) return { skipped: 'already saved' };
  const user = await db.one("select * from users where not disabled and username in ('rafi', 'ishaq') order by username = 'rafi' desc limit 1")
    || await db.one("select * from users where not disabled and role = 'admin' order by id limit 1");
  const source = `${files[0].name} (Drive, ${mod.slice(0, 10)})`;
  const parsed = parse(require('./xlsx').read(await drive.download(files[0])));
  const p = await plan(db.q, parsed, prj.id);
  const out = await db.tx((t) => commit(t, parsed, { projectId: prj.id, user, source }));
  const rs = (n) => 'Rs ' + Math.round(n).toLocaleString('en-IN');
  const summary = { at: new Date().toISOString(), sheetModified: mod, source, ...out };
  await db.q("insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value", [KEY, JSON.stringify(summary)]);
  const text = [`Dream Aspire: the stamp duty, registration and legal charges from ${source} are in the ERP.`, '',
    `Receipts added: ${out.added} (${rs(out.amount)}) on ${new Set(p.add.map((l) => l.unit)).size} flats`,
    `Already in the ERP, not added again: ${p.dup.length}${p.dup.length ? ' (' + [...new Set(p.dup.map((d) => d.unit))].join(', ') + ')' : ''}`,
    `No booking in the ERP: ${p.noBooking.join(', ') || 'none'}`, '',
    ...(p.issues.filter((i) => i.kind !== 'no-booking').length ? ['To check:', ...p.issues.filter((i) => i.kind !== 'no-booking').map((i) => '  ' + i.detail)] : [])].join('\n');
  const mail = await require('./staff-alerts').email({ to: [user.email, 'srishaq@gmail.com'].filter(Boolean), subject: 'Dream Aspire SDR amounts saved in the ERP', text }).catch((e) => ({ error: e.message }));
  return { ...summary, mail };
}

module.exports = { parse, plan, commit, dateOf, runOnce };
