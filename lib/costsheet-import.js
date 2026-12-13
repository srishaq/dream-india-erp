// Dream Aspire: each buyer's figures from their signed cost sheet (Savita's 82 scanned cost sheets, Dec 2026), read
// from a workbook ("Cost sheet figures") in the Aspire CRM documents folder on Drive or an uploaded copy.
// One row per flat: Flat, Agreement value, Stamp duty, Registration, Legal, GST, Other charges, Total, Check, Note.
//   - stamp duty, registration fee and the other charges (payable at possession, GST included) go onto the booking
//     as they are; a blank cell changes nothing
//   - a different agreement value is changed and the demands already raised are worked out again; so only the
//     Chairman or Sameer can save (anyone with the import page can look)
//   - a jodi flat on one sheet ("1602+1603", Rafi Sir 12 Dec 2026: one unit) is compared as one: the flats' agreement
//     values together against the sheet's; a new total and the charges are split by each flat's agreement value
//   - a row marked Check = Yes (a hand-written change on the sheet, or one sheet for two flats) is listed, not changed
const C = require('./changes');
const audit = require('./audit');

const num = (v) => { if (v == null || v === '') return null; const n = Number(String(v).replace(/[₹,\s]/g, '')); return Number.isFinite(n) ? n : null; };
const head = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
const COLS = { flat: ['flat', 'flatno', 'unit'], av: ['agreementvalue', 'av'], sd: ['stampduty'], reg: ['registration', 'registrationfee', 'registrationprocessingfees'],
  legal: ['legal', 'legalcharges'], gst: ['gst', 'gstonav'], other: ['othercharges', 'otherchargespossession', 'devcharges', 'developmentcharges'], total: ['total'],
  check: ['check', 'checkbyhand'], note: ['note', 'notes', 'remarks'], date: ['date', 'costsheetdate'] };

function parse(tabs) {
  const issues = [], rows = [];
  for (const t of tabs) {
    const hi = t.rows.findIndex((r) => (r || []).some((c) => COLS.flat.includes(head(c))) && (r || []).some((c) => COLS.av.includes(head(c))));
    if (hi < 0) continue;
    const idx = {}; t.rows[hi].forEach((c, i) => { for (const [k, names] of Object.entries(COLS)) if (idx[k] == null && names.includes(head(c))) idx[k] = i; });
    for (const r of t.rows.slice(hi + 1)) {
      const flat = String(r?.[idx.flat] ?? '').trim(); if (!flat) continue;
      const g = (k) => (idx[k] == null ? null : num(r[idx[k]]));
      const row = { flat, av: g('av'), sd: g('sd'), reg: g('reg'), legal: g('legal'), gst: g('gst'), other: g('other'), total: g('total'),
        check: /^y/i.test(String(r[idx.check] ?? '').trim()), note: String(r[idx.note] ?? '').trim(), date: String(r[idx.date] ?? '').trim() };
      const pair = flat.match(/^(\d{3,4})\s*[+&/,-]\s*(\d{3,4})$/); if (pair) { row.flat = flat.replace(/\s+/g, ''); row.flats = [pair[1], pair[2]]; rows.push(row); continue; }
      if (!/^\d{3,4}$/.test(flat)) { issues.push({ flat, note: `${row.note || 'not one flat number'}: not changed` }); continue; }
      rows.push(row);
    }
    break;
  }
  if (!rows.length) throw Object.assign(new Error('No rows with a Flat and an Agreement value column were found.'), { status: 400 });
  return { rows, issues };
}

// what would change, flat by flat
async function plan(q, parsed, projectId) {
  const bks = await q(`select b.id, b.status, b.agreement_value, b.stamp_duty, b.registration_fee, b.dev_charges, b.brokerage_pct, b.sale_type, u.unit_no, u.id as unit_id
    from bookings b join units u on u.id = b.unit_id where u.project_id = $1 and b.status in ('active', 'pending') and not b.sample and u.category = 'residential' order by u.unit_no`, [projectId]);
  const byFlat = new Map(); for (const b of bks) { const k = String(b.unit_no).replace(/\D/g, ''); if (!byFlat.has(k)) byFlat.set(k, []); byFlat.get(k).push(b); }
  const changes = [], avChanges = [], checks = [], notBooked = [], same = [];
  const eq = (a, b) => a != null && b != null && Math.abs(Number(a) - Number(b)) < 1;
  for (const r of parsed.rows) {
    if (r.flats) { // a jodi flat: one sheet for both
      const list = r.flats.map((f) => byFlat.get(f) || []);
      if (list.some((l) => l.length !== 1)) { checks.push({ flat: r.flat, note: `${r.flats.join(' and ')} are not both booked once in the ERP: not changed` }); continue; }
      if (r.check) { checks.push({ flat: r.flat, unit: r.flats.join(' + '), note: r.note || 'check by hand', erpAv: list.reduce((a, l) => a + Number(l[0].agreement_value), 0), sheetAv: r.av }); continue; }
      const bs = list.map((l) => l[0]), erpAv = bs.reduce((a, b) => a + Number(b.agreement_value), 0);
      const part = (total, i) => { if (total == null) return null; const shares = bs.map((b) => Math.round(total * Number(b.agreement_value) / erpAv)); shares[shares.length - 1] = total - shares.slice(0, -1).reduce((a, x) => a + x, 0); return shares[i]; };
      const avDiff = r.av != null && Math.abs(erpAv - r.av) >= 1;
      bs.forEach((b, i) => {
        const set = {};
        for (const [k, col] of [['sd', 'stamp_duty'], ['reg', 'registration_fee'], ['other', 'dev_charges']]) { const v = part(r[k], i); if (v != null && !eq(b[col], v)) set[col] = v; }
        if (avDiff) avChanges.push({ bookingId: b.id, unit: b.unit_no, from: Number(b.agreement_value), to: part(r.av, i), brokeragePct: b.brokerage_pct, note: `jodi ${r.flats.join(' + ')}: sheet ₹${r.av.toLocaleString('en-IN')} for both` });
        if (Object.keys(set).length) changes.push({ bookingId: b.id, unit: b.unit_no, set, before: { stamp_duty: b.stamp_duty, registration_fee: b.registration_fee, dev_charges: b.dev_charges } });
      });
      if (!avDiff && !changes.some((c) => bs.some((b) => b.id === c.bookingId))) same.push(r.flat);
      continue;
    }
    const list = byFlat.get(r.flat) || [];
    if (!list.length) { notBooked.push(r.flat); continue; }
    if (list.length > 1) { checks.push({ flat: r.flat, note: 'more than one booking on this flat in the ERP: not changed' }); continue; }
    const b = list[0], set = {};
    if (r.check) { checks.push({ flat: r.flat, unit: b.unit_no, note: r.note || 'check by hand', erpAv: Number(b.agreement_value), sheetAv: r.av }); continue; }
    if (r.sd != null && !eq(b.stamp_duty, r.sd)) set.stamp_duty = r.sd;
    if (r.reg != null && !eq(b.registration_fee, r.reg)) set.registration_fee = r.reg;
    if (r.other != null && !eq(b.dev_charges, r.other)) set.dev_charges = r.other;
    const avDiff = r.av != null && !eq(b.agreement_value, r.av);
    if (avDiff) avChanges.push({ bookingId: b.id, unit: b.unit_no, from: Number(b.agreement_value), to: r.av, brokeragePct: b.brokerage_pct, note: r.note });
    if (Object.keys(set).length) changes.push({ bookingId: b.id, unit: b.unit_no, set, before: { stamp_duty: b.stamp_duty, registration_fee: b.registration_fee, dev_charges: b.dev_charges } });
    if (!Object.keys(set).length && !avDiff) same.push(r.flat);
  }
  const onSheet = new Set(parsed.rows.flatMap((r) => r.flats || [r.flat]));
  const noSheet = [...byFlat.keys()].filter((k) => !onSheet.has(k) && byFlat.get(k)[0].sale_type !== 'contractor').map((k) => byFlat.get(k)[0].unit_no); // contractor's flats have no developer cost sheet
  return { bookings: bks.length, changes, avChanges, checks, notBooked, noSheet, same: same.length, issues: parsed.issues };
}

async function commit(t, parsed, { projectId, user, source }) {
  if (!C.isApprover(user)) throw Object.assign(new Error('Only Syed Rafi Ishaq or Syed Sameer Ishaq can save the cost sheet figures (they change agreement values).'), { status: 403 });
  const p = await plan(t.q, parsed, projectId);
  for (const c of p.changes) {
    const cols = Object.keys(c.set);
    await t.q(`update bookings set ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1`, [c.bookingId, ...cols.map((k) => c.set[k])]);
    await audit.record(t.q, { user, action: 'edit', entity: 'booking', entityId: c.bookingId, projectId, before: Object.fromEntries(cols.map((k) => [k, c.before[k]])), after: c.set, note: `From the signed cost sheet (${source})` });
  }
  let avDone = 0, redone = 0;
  for (const a of p.avChanges) {
    const reason = `Signed cost sheet (${source})${a.note ? ': ' + a.note : ''}`;
    const brokerage = a.brokeragePct != null ? Math.round(a.to * Number(a.brokeragePct)) / 100 : null;
    await t.q(`update bookings set agreement_value = $2${brokerage != null ? ', brokerage = $3' : ''} where id = $1`, brokerage != null ? [a.bookingId, a.to, brokerage] : [a.bookingId, a.to]);
    redone += (await t.q(`update demands d set amount = round(b.agreement_value * d.pct / 100, 2), gst = round(round(b.agreement_value * d.pct / 100, 2) * b.gst_rate / 100, 2)
      from bookings b where b.id = d.booking_id and d.booking_id = $1 and d.status = 'raised' and not d.opening returning d.id`, [a.bookingId])).length;
    await audit.record(t.q, { user, action: 'edit', entity: 'booking', entityId: a.bookingId, projectId, before: { agreement_value: a.from }, after: { agreement_value: a.to }, note: reason });
    avDone++;
  }
  return { plan: p, updated: p.changes.length, avDone, demandsRedone: redone };
}

module.exports = { parse, plan, commit };

// Rafi Sir, 12 Dec 2026: "these are the ones that we take as the final value ... make this the final one". Saved once by
// the 5-minute job (as his login), from the "Cost sheet figures" sheet on Drive, and the result emailed to him.
async function runOnce() {
  const db = require('./db');
  const KEY = 'costsheet:aspire:done';
  const last = await db.one('select value from settings where key = $1', [KEY]);
  const prj = await db.one("select id from projects where code = 'ASPIRE'"); if (!prj) return { skipped: 'no Aspire project' };
  const user = await db.one("select * from users where not disabled and username in ('rafi', 'ishaq') order by username = 'rafi' desc limit 1")
    || await db.one("select * from users where not disabled and role = 'admin' order by id limit 1");
  const drive = require('./drive');
  const files = (await drive.statementFiles([require('./custdocs-import').FOLDER('ASPIRE')])).filter((f) => /cost\s*sheet\s*figures/i.test(f.name) && !/\.pdf$/i.test(f.name));
  if (!files.length) return { skipped: 'no Cost sheet figures sheet' };
  // saved again only when the sheet has been changed since the last save (Savita's answers, 13 Dec 2026)
  const mod = String(files[0].modifiedTime || '');
  if (last?.value && (!last.value.sheetModified ? mod <= String(last.value.at) : mod <= String(last.value.sheetModified))) return { skipped: 'already saved' };
  const source = `${files[0].name} (Drive, ${String(files[0].modifiedTime).slice(0, 10)})`;
  const parsed = parse(require('./xlsx').read(await drive.download(files[0])));
  const out = await db.tx((t) => commit(t, parsed, { projectId: prj.id, user, source }));
  const p = out.plan, rs = (n) => n == null ? '-' : 'Rs ' + Math.round(n).toLocaleString('en-IN');
  const summary = { at: new Date().toISOString(), sheetModified: mod, by: user.username, source, avDone: out.avDone, updated: out.updated, demandsRedone: out.demandsRedone, same: p.same, checks: p.checks.length, notBooked: p.notBooked, noSheet: p.noSheet };
  await db.q("insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value", [KEY, JSON.stringify(summary)]);
  const text = [`Dream Aspire: the figures from the signed cost sheets are saved in the ERP (${source}).`, '',
    `Agreement values changed: ${out.avDone} (demands worked out again: ${out.demandsRedone})`,
    ...p.avChanges.map((a) => `  ${a.unit}: ${rs(a.from)} -> ${rs(a.to)}`), '',
    `Bookings given stamp duty, registration and other charges: ${out.updated}`, `Already matching: ${p.same}`, '',
    'Not changed, to check by hand:', ...p.checks.map((c) => `  ${c.unit || c.flat}: ${c.note}`), ...p.issues.map((i) => `  ${i.flat}: ${i.note}`), '',
    `On the sheet but not booked in the ERP: ${p.notBooked.join(', ') || 'none'}`, `Booked in the ERP with no cost sheet: ${p.noSheet.join(', ') || 'none'}`].join('\n');
  const mail = await require('./staff-alerts').email({ to: [user.email, 'srishaq@gmail.com'], subject: 'Dream Aspire cost sheet figures saved in the ERP', text }).catch((e) => ({ error: e.message }));
  return { ...summary, mail };
}

module.exports.runOnce = runOnce;
