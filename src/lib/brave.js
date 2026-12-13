'use strict';
const { cfg } = require('../config');

function isConfigured() { return Boolean(cfg().braveKey); }

async function searchBrave(q, { count = 10 } = {}) {
  const c = cfg();
  if (!c.braveKey) return { ok: false, state: 'NOT_CONFIGURED', error: 'BRAVE_SEARCH_API_KEY is not set', results: [] };
  const url = `${c.braveBase}/res/v1/web/search?q=${encodeURIComponent(q)}&count=${Math.min(Math.max(count, 1), 20)}`;
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json', 'X-Subscription-Token': c.braveKey } });
    if (!res.ok) {
      const txt = (await res.text().catch(() => '')).slice(0, 200);
      return { ok: false, state: res.status === 429 ? 'RATE_LIMITED' : 'PROVIDER_ERROR', error: `Brave Search ${res.status}: ${txt}`, results: [] };
    }
    const data = await res.json();
    const results = (data?.web?.results || []).map((r) => ({ url: r.url, title: r.title || '', snippet: r.description || '' }));
    return { ok: true, state: 'SUCCESS', results };
  } catch (err) {
    return { ok: false, state: 'PROVIDER_ERROR', error: err.message, results: [] };
  }
}

module.exports = { searchBrave, isConfigured };
