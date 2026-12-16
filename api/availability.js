// Public: which flats of a project are available, for the tower explorer on the company website (Rafi Sir, 16 Dec 2026).
// GET ?project=SIGNATURE → { project, updated, units: [{ no, wing, floor, type, sqft, status }] }
// Only sale towers; status is available / sold / unavailable. No prices, buyers, bookings or notes ever leave here.
const db = require('../lib/db');
const { route, fail, str } = require('../lib/http');

const PUBLIC = { SIGNATURE: 'Dream Signature', ASPIRE: 'Dream Aspire' };
const SITES = /^https:\/\/([a-z0-9-]+\.)*(dreamindiarealty\.com|dreamindiagroup\.com)$/i;
const statusOf = (s) => (s === 'available' ? 'available' : s === 'booked' || s === 'registered' ? 'sold' : 'unavailable');

module.exports = route({
  GET: async (req, res) => {
    const code = str(req.query.project, 20).toUpperCase();
    if (!PUBLIC[code]) throw fail(404, 'Not found.');
    const rows = await db.q(`select u.unit_no, b.code as wing, u.floor, u.typology, u.carpet_sqft, u.status
        from units u join buildings b on b.id = u.building_id join projects p on p.id = u.project_id
        where p.code = $1 and b.kind = 'sale' and not coalesce(u.sample, false) and u.status not in ('refuge', 'rehab', 'society')
        order by b.code, u.floor nulls last, u.unit_no`, [code]);
    const origin = String(req.headers.origin || '');
    if (SITES.test(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120, stale-while-revalidate=600');
    return res.json({ project: PUBLIC[code], updated: new Date().toISOString(),
      units: rows.map((r) => ({ no: r.unit_no, wing: r.wing, floor: r.floor, type: r.typology || null, sqft: r.carpet_sqft == null ? null : Math.round(+r.carpet_sqft), status: statusOf(r.status) })) });
  },
});
