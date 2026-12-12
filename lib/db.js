// Database access for the API. q/one run a single statement; tx runs a function inside
// BEGIN … COMMIT on the same connection (ROLLBACK on any error).
const pg = require('./pg');

const configured = () => !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);

const timing = require('./timing');
// Read-only work (the Claude link, lib/mcp-tools.js): inside readOnly(fn) every query runs in its own READ ONLY
// transaction, so Postgres itself refuses any insert, update or delete, whatever code the work calls.
const { AsyncLocalStorage } = require('async_hooks');
const ro = new AsyncLocalStorage();
const readOnly = (fn) => ro.run(true, fn);
const isReadOnly = () => ro.getStore() === true;
async function roRun(c, fn) {
  await c.script('begin transaction read only');
  try { return await fn(); } finally { await c.script('rollback').catch(() => {}); }
}
// each query's time is added to the request's Server-Timing (lib/timing.js)
const q = (text, params) => { const asked = Date.now(); const ro_ = isReadOnly(); return pg.exclusive(async (c) => { const s = Date.now(); try { return ro_ ? await roRun(c, async () => (await c.query(text, params)).rows) : (await c.query(text, params)).rows; } finally { timing.query(text, s - asked, Date.now() - s); } }); };
const one = async (text, params) => (await q(text, params))[0] || null;
const script = (text) => { if (isReadOnly()) return Promise.reject(new Error('Not allowed in read-only work.')); return pg.exclusive((c) => c.script(text)); };

function tx(fn) {
  const ro_ = isReadOnly();
  return pg.exclusive(async (c) => {
    await c.query(ro_ ? 'BEGIN READ ONLY' : 'BEGIN');
    const api = {
      q: async (t, p) => (await c.query(t, p)).rows,
      one: async (t, p) => (await c.query(t, p)).rows[0] || null,
    };
    try {
      const out = await fn(api);
      await c.query('COMMIT');
      return out;
    } catch (e) {
      try { await c.query('ROLLBACK'); } catch {}
      throw e;
    }
  });
}

module.exports = { configured, q, one, tx, script, readOnly, isReadOnly, reset: pg.reset };
