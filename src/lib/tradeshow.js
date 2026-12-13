'use strict';
/** Reads a public exhibitor-list page and returns the companies it links to (their own websites). */
const { safeFetch } = require('./safeFetch');
const { isAllowed } = require('./robots');
const { toLead } = require('./domains');

async function extractExhibitors(pageUrl) {
  try {
    const u0 = new URL(pageUrl);
    if (!/^https?:$/.test(u0.protocol)) return { ok: false, error: 'Only http and https addresses are supported' };
    if (!(await isAllowed(pageUrl))) return { ok: false, error: 'The page asks not to be read (robots.txt)' };
    const r = await safeFetch(pageUrl, { maxBytes: 3000000 });
    if (!r.ok) return { ok: false, error: `The page answered ${r.status}` };
    const baseHost = new URL(r.url).hostname.toLowerCase().replace(/^www\./, '');
    const seen = new Set();
    const results = [];
    for (const m of r.text.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      let u;
      try { u = new URL(m[1], r.url); } catch (_) { continue; }
      const host = u.hostname.toLowerCase().replace(/^www\./, '');
      if (host === baseHost || host.endsWith('.' + baseHost)) continue; // links inside the show's own site
      const lead = toLead(u.href);
      if (!lead || seen.has(lead.domain)) continue;
      seen.add(lead.domain);
      results.push({ url: lead.website, title: m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) });
      if (results.length >= 80) break;
    }
    return { ok: true, results };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

module.exports = { extractExhibitors };
