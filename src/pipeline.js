'use strict';
/**
 * The agent pipeline for one search:
 * PLANNING (AI) -> DISCOVERY (code) -> VALIDATING (code) -> READING (crawl + AI scoring + optional email lookup) -> DONE
 */
const dns = require('dns').promises;
const { cfg } = require('./config');
const db = require('./db');
const { planSearch } = require('./lib/planner');
const brave = require('./lib/brave');
const places = require('./lib/places');
const hunter = require('./lib/hunter');
const shipments = require('./lib/shipments');
const { crawlCompany } = require('./lib/crawler');
const { scoreLead } = require('./lib/scoring');
const { getRegion } = require('./lib/regions');
const { toLead } = require('./lib/domains');
const { resolveWebsite, companyFromTitle } = require('./lib/resolve');
const { extractExhibitors } = require('./lib/tradeshow');
const { countryFromDomain } = require('./lib/countries');
const events = require('./lib/events');

let vercelWaitUntil = null;
try { ({ waitUntil: vercelWaitUntil } = require('@vercel/functions')); } catch (_) {}
const defer = (promise) => { if (process.env.VERCEL && typeof vercelWaitUntil === 'function') vercelWaitUntil(promise); };

const SOURCES = [
  { id: 'business_websites', label: 'Business websites', gives: 'Email, phone, products, company size', needs: 'Brave Search API key', configured: () => brave.isConfigured() },
  { id: 'google_places', label: 'Google Maps / Places', gives: 'Local retailers and wholesalers, phone, website', needs: 'Google Places API key', configured: () => places.isConfigured() },
  { id: 'shipment_data', label: 'Import/export shipment data', gives: 'Who imports what, from whom, how often', needs: 'A CSV exported from ImportYeti, Panjiva or similar', configured: () => true },
  { id: 'b2b_directories', label: 'B2B directories', gives: 'Companies listed on Kompass, Europages, ThomasNet, IndiaMART (found through search results)', needs: 'Brave Search API key', configured: () => brave.isConfigured() },
  { id: 'trade_shows', label: 'Trade-show exhibitor lists', gives: 'Companies actively buying or selling', needs: 'Web addresses of exhibitor list pages', configured: () => true },
  { id: 'email_enrichment', label: 'Email enrichment', gives: 'Finds an email when the website shows none (Hunter)', needs: 'Hunter API key', configured: () => hunter.isConfigured(), enrichment: true }
];
const LABEL = Object.fromEntries(SOURCES.map((s) => [s.id, s.label]));
const DIR_BY_REGION = { western_europe: 'europages.com', eastern_europe: 'europages.com', uk_ireland: 'europages.com', north_america: 'thomasnet.com', south_asia: 'indiamart.com' };

async function describeSources() {
  const ship = await shipments.summary().catch(() => ({ total: 0 }));
  return SOURCES.map((s) => {
    const available = s.configured();
    let hint = null;
    if (s.id === 'shipment_data') hint = ship.total ? `${ship.total} rows imported` : 'Import a CSV on the Data sources page';
    if (s.id === 'trade_shows') hint = 'Paste exhibitor list addresses';
    return { id: s.id, label: s.label, gives: s.gives, needs: s.needs, available, note: available ? null : 'Unavailable', hint, enrichment: Boolean(s.enrichment) };
  });
}

function deriveName(domain, crawl) {
  const fromSite = (crawl.siteName || '').trim();
  if (fromSite && fromSite.length <= 80) return fromSite;
  const t = (crawl.title || '').split(/[|\-–—:]/)[0].trim();
  if (t.length >= 2 && t.length <= 80) return t;
  return domain.split('.')[0].replace(/[-_]/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
}

async function mapLimit(items, limit, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const idx = i++; await fn(items[idx], idx); }
  }));
}

const JSON_COLS = ['plan', 'counts', 'sources_skipped', 'sources', 'options'];
async function setSearch(id, fields) {
  const keys = Object.keys(fields);
  const sets = keys.map((k, i) => `${k} = $${i + 2}${JSON_COLS.includes(k) ? '::jsonb' : ''}`).join(', ');
  const vals = keys.map((k) => (JSON_COLS.includes(k) ? JSON.stringify(fields[k]) : fields[k]));
  await db.query(`UPDATE searches SET ${sets} WHERE id = $1`, [id, ...vals]);
}

function cleanUrls(input) {
  const list = Array.isArray(input) ? input : String(input || '').split(/\r?\n/);
  return [...new Set(list.map((x) => String(x).trim()).filter((x) => /^https?:\/\//i.test(x)))].slice(0, 5);
}

async function startSearch({ category, regionId, sourceIds, tradeShowUrls }) {
  category = String(category || '').trim().slice(0, 200);
  if (!category) throw Object.assign(new Error('Please enter a product category.'), { status: 400 });
  const region = getRegion(regionId);
  if (!region) throw Object.assign(new Error('Please choose a region.'), { status: 400 });

  const described = await describeSources();
  const requested = Array.isArray(sourceIds) && sourceIds.length ? sourceIds : ['business_websites'];
  const active = [];
  const skipped = [];
  for (const sid of requested) {
    const s = described.find((d) => d.id === sid);
    if (!s) continue;
    if (s.available) active.push(sid); else skipped.push({ id: sid, label: s.label, reason: s.note });
  }
  if (!active.some((a) => a !== 'email_enrichment')) {
    throw Object.assign(new Error('None of the selected sources can find companies right now. ' + (skipped[0] ? `${skipped[0].label}: ${skipped[0].reason}.` : 'Tick at least one place to look.')), { status: 400 });
  }
  const options = { trade_show_urls: cleanUrls(tradeShowUrls) };
  const r = await db.query(
    `INSERT INTO searches (category, region, region_label, sources, sources_skipped, options) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb) RETURNING id`,
    [category, region.id, region.label, JSON.stringify(active), JSON.stringify(skipped), JSON.stringify(options)]
  );
  const id = r.rows[0].id;
  const job = runSearch(id).catch(async (err) => {
    await setSearch(id, { status: 'FAILED', error: err.message.slice(0, 300), finished_at: new Date() }).catch(() => {});
  });
  defer(job);
  return id;
}

async function runSearch(id) {
  const c = cfg();
  const s = (await db.query('SELECT * FROM searches WHERE id = $1', [id])).rows[0];
  const region = getRegion(s.region);
  const counts = { candidates: 0, new: 0, duplicates: 0, suppressed: 0, dead: 0, ready: 0, unresolved: 0, enriched: 0 };
  const providerErrors = [];
  const skipped = [...s.sources_skipped];

  // 1. Planning
  const plan = await planSearch(s.category, s.region);
  await setSearch(id, { plan, stage: 'DISCOVERY' });

  // 2. Discovery
  const found = new Map();
  const addResult = (it, country, sourceId) => {
    const l = toLead(it.url);
    if (!l) return;
    const label = LABEL[sourceId];
    const ex = found.get(l.domain);
    if (ex) {
      if (!ex.found_via.includes(label)) ex.found_via.push(label);
      if (!ex.phone && it.phone) ex.phone = it.phone;
      if (!ex.country_code && country) { ex.country_code = country.code; ex.country_name = country.name; }
      return;
    }
    found.set(l.domain, { ...l, title: it.title || '', phone: it.phone || null, country_code: country?.code || null, country_name: country?.name || null, found_via: [label] });
  };

  const totalQueries = plan.countries.reduce((n, x) => n + x.queries.length, 0) || 1;
  const perQuery = Math.min(Math.max(Math.ceil((c.maxLeads * 2) / totalQueries), 3), 10);
  let dirBudget = Math.max(5, Math.floor(c.maxLeads / 2));
  const dirs = ['kompass.com', DIR_BY_REGION[s.region]].filter((d, i, a) => d && a.indexOf(d) === i);

  for (const country of plan.countries) {
    if (s.sources.includes('business_websites')) {
      for (const q of country.queries) {
        const out = await brave.searchBrave(q.text, { count: perQuery });
        if (out.ok) out.results.forEach((it) => addResult(it, country, 'business_websites'));
        else providerErrors.push(out.error || out.state);
      }
    }
    if (s.sources.includes('google_places')) {
      const out = await places.searchPlaces(`${s.category} ${country.name}`, { regionCode: country.code, count: perQuery });
      if (out.ok) out.results.forEach((it) => addResult(it, country, 'google_places'));
      else providerErrors.push(out.error || out.state);
    }
    if (s.sources.includes('b2b_directories')) {
      // Directory pages are never opened. Only the search results are read, then each company's own site is looked up.
      for (const d of dirs) {
        if (dirBudget <= 0) break;
        const out = await brave.searchBrave(`${s.category} ${country.name} site:${d}`, { count: 5 });
        if (!out.ok) { providerErrors.push(out.error || out.state); continue; }
        for (const it of out.results) {
          if (dirBudget <= 0) break;
          const name = companyFromTitle(it.title);
          if (!name) continue;
          dirBudget--;
          const lead = await resolveWebsite(name, country.name);
          if (lead) addResult({ url: lead.website, title: name }, country, 'b2b_directories'); else counts.unresolved++;
        }
      }
    }
  }

  if (s.sources.includes('shipment_data')) {
    const rows = await shipments.rowsForRegion(region.countries, s.category, c.maxLeads);
    if (!rows.length) {
      skipped.push({ id: 'shipment_data', label: LABEL.shipment_data, reason: 'No imported rows match this region and product' });
    } else {
      let budget = c.maxLeads;
      for (const r of rows) {
        let lead = r.website ? toLead(r.website) : null;
        if (!lead && budget > 0) { budget--; lead = await resolveWebsite(r.company, r.countryObj.name); }
        if (lead) addResult({ url: lead.website, title: r.company }, r.countryObj, 'shipment_data'); else counts.unresolved++;
      }
    }
  }

  if (s.sources.includes('trade_shows')) {
    const urls = s.options?.trade_show_urls || [];
    if (!urls.length) {
      skipped.push({ id: 'trade_shows', label: LABEL.trade_shows, reason: 'No exhibitor list addresses were given' });
    } else {
      for (const u of urls) {
        const out = await extractExhibitors(u);
        if (out.ok) out.results.forEach((it) => addResult(it, null, 'trade_shows'));
        else skipped.push({ id: 'trade_shows', label: LABEL.trade_shows, reason: `${new URL(u).hostname}: ${out.error}` });
      }
    }
  }

  counts.candidates = found.size;
  await setSearch(id, { counts, stage: 'VALIDATING', sources_skipped: skipped });
  if (found.size === 0 && providerErrors.length) {
    await setSearch(id, { status: 'FAILED', error: String(providerErrors[0]).slice(0, 300), finished_at: new Date() });
    events.emit('search.finished', { search_id: id, category: s.category, region: s.region_label, status: 'FAILED', error: String(providerErrors[0]).slice(0, 300), counts });
    return;
  }

  // 3. Validating: suppression, known companies, cap
  const fresh = [];
  const refound = [];
  const candidates = [...found.values()].sort((a, b) => b.found_via.length - a.found_via.length);
  for (const cand of candidates) {
    const sup = await db.query('SELECT 1 FROM suppression WHERE domain = $1 LIMIT 1', [cand.domain]);
    if (sup.rows.length) { counts.suppressed++; continue; }
    const known = await db.query('SELECT id, domain, status, company_name, country_name, page_summary FROM leads WHERE domain = $1', [cand.domain]);
    if (known.rows.length) {
      counts.duplicates++;
      const k = known.rows[0];
      await db.query(
        `UPDATE leads SET found_via = (SELECT COALESCE(jsonb_agg(DISTINCT v), '[]'::jsonb) FROM jsonb_array_elements_text(found_via || $2::jsonb) AS v) WHERE id = $1`,
        [k.id, JSON.stringify(cand.found_via)]
      );
      // the company is part of THIS search too, so it shows up in this search's list
      await db.query(
        `INSERT INTO search_leads (search_id, lead_id, found_via) VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (search_id, lead_id) DO UPDATE SET found_via = EXCLUDED.found_via`,
        [id, k.id, JSON.stringify(cand.found_via)]
      );
      if (k.status === 'READY') refound.push(k);
      continue;
    }
    if (fresh.length >= c.maxLeads) continue;
    const cc = cand.country_code ? { code: cand.country_code, name: cand.country_name } : countryFromDomain(cand.domain);
    const ins = await db.query(
      `INSERT INTO leads (search_id, domain, company_name, website_url, country_code, country_name, found_via, phone)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8) ON CONFLICT (domain) DO NOTHING RETURNING id`,
      [id, cand.domain, cand.title.split(/[|\-–—:]/)[0].trim().slice(0, 80) || cand.domain, cand.website, cc?.code || null, cc?.name || null, JSON.stringify(cand.found_via), cand.phone]
    );
    if (ins.rows.length) {
      fresh.push({ ...cand, id: ins.rows[0].id, country_name: cc?.name || null });
      await db.query(`INSERT INTO search_leads (search_id, lead_id, found_via) VALUES ($1, $2, $3::jsonb) ON CONFLICT DO NOTHING`, [id, ins.rows[0].id, JSON.stringify(cand.found_via)]);
    } else counts.duplicates++;
  }
  counts.new = fresh.length;
  await setSearch(id, { counts, stage: 'READING' });

  // 4. Reading websites, finding emails, scoring
  await mapLimit(fresh, 4, async (cand) => {
    try {
      const crawl = await crawlCompany(cand.website, { delayMs: c.crawlDelayMs });
      if (!crawl.ok) {
        counts.dead++;
        await db.query(`UPDATE leads SET status = 'DEAD', error = $2 WHERE id = $1`, [cand.id, String(crawl.error).slice(0, 200)]);
      } else {
        let email = crawl.emails[0] || null;
        let emailSource = email ? 'Website' : null;
        if (!email && s.sources.includes('email_enrichment') && hunter.isConfigured()) {
          const h = await hunter.findEmail(cand.domain);
          if (h) { email = h.email; emailSource = `Hunter${h.confidence != null ? ` (${h.confidence}% sure)` : ''}`; counts.enriched++; }
        }
        let mx = null;
        if (email) {
          try { mx = (await dns.resolveMx(email.split('@')[1])).length > 0; } catch (_) { mx = false; }
        }
        const name = deriveName(cand.domain, crawl);
        const sc = await scoreLead({ category: s.category, lead: { company_name: name, domain: cand.domain, country_name: cand.country_name || 'unknown' }, crawl });
        await db.query(
          `UPDATE leads SET company_name = $2, email = $3, email_mx_ok = $4, email_source = $5, phone = COALESCE($6, phone), local_language = $7,
             description_en = $8, score = $9, score_reason = $10, page_summary = $11::jsonb, status = 'READY' WHERE id = $1`,
          [cand.id, name, email, mx, emailSource, crawl.phone, sc.language, sc.description_en, sc.score, sc.reason,
            JSON.stringify({ title: crawl.title, description: crawl.description, text: (crawl.text || '').slice(0, 2000), lang: crawl.lang, emails: crawl.emails.slice(0, 3) })]
        );
        await db.query(`UPDATE search_leads SET score = $3, score_reason = $4 WHERE search_id = $1 AND lead_id = $2`, [id, cand.id, sc.score, sc.reason]);
        counts.ready++;
      }
    } catch (err) {
      counts.dead++;
      await db.query(`UPDATE leads SET status = 'DEAD', error = $2 WHERE id = $1`, [cand.id, err.message.slice(0, 200)]).catch(() => {});
    }
    await setSearch(id, { counts });
  });

  // 5. Companies we already knew: score them again for THIS category (using the website text saved earlier)
  await mapLimit(refound.slice(0, c.maxLeads), 4, async (k) => {
    try {
      if (k.page_summary) {
        const sc = await scoreLead({ category: s.category, lead: { company_name: k.company_name, domain: k.domain, country_name: k.country_name || 'unknown' }, crawl: k.page_summary });
        await db.query(`UPDATE search_leads SET score = $3, score_reason = $4 WHERE search_id = $1 AND lead_id = $2`, [id, k.id, sc.score, sc.reason]);
      } else {
        await db.query(`UPDATE search_leads sl SET score = l.score, score_reason = l.score_reason FROM leads l WHERE l.id = sl.lead_id AND sl.search_id = $1 AND sl.lead_id = $2`, [id, k.id]);
      }
    } catch (_) { /* keep the lead without a category score */ }
  });

  await setSearch(id, { counts, status: 'DONE', stage: 'DONE', finished_at: new Date() });
  events.emit('search.finished', { search_id: id, category: s.category, region: s.region_label, status: 'DONE', counts });
}

async function recoverStuck() {
  await db.query(`UPDATE searches SET status = 'FAILED', error = 'Server restarted while the search was running', finished_at = now() WHERE status = 'RUNNING'`);
}

module.exports = { SOURCES, describeSources, startSearch, runSearch, recoverStuck };
