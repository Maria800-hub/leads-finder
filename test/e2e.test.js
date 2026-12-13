'use strict';
/**
 * End-to-end test with a REAL PostgreSQL database and fake external services
 * (search, places, AI, company websites). No real emails, no real API calls.
 *   node test/e2e.test.js        (needs TEST_DATABASE_URL or the default below)
 */
const assert = require('assert');
const http = require('http');

// Make the fake company hostnames (*.test) point to this computer without touching the hosts file.
const dns = require('dns');
const realLookup = dns.lookup;
dns.lookup = (host, opts, cb) => {
  if (typeof opts === 'function') { cb = opts; opts = {}; }
  if (/\.(test|de)$/.test(host)) return opts && opts.all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4);
  return realLookup(host, opts, cb);
};

const MOCK_PORT = 45678;
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres:testpw@127.0.0.1:5432/leads_gen_test';
Object.assign(process.env, {
  BRAVE_SEARCH_API_KEY: 'k-brave', BRAVE_BASE_URL: `http://127.0.0.1:${MOCK_PORT}`,
  GOOGLE_PLACES_API_KEY: 'k-places', PLACES_BASE_URL: `http://127.0.0.1:${MOCK_PORT}`,
  GEMINI_API_KEY: 'k-gemini', GEMINI_BASE_URL: `http://127.0.0.1:${MOCK_PORT}`,
  HUNTER_API_KEY: '', HUNTER_BASE_URL: `http://127.0.0.1:${MOCK_PORT}`,
  ALLOW_PRIVATE_FETCH: '1', CRAWL_DELAY_MS: '0', SEND_MODE: 'simulation', DAILY_SEND_LIMIT: '20',
  SKIP_COUNTRIES: 'CA,DE', PUBLIC_BASE_URL: '', N8N_API_KEY: 'n8n-secret-key-0123456789', N8N_WEBHOOK_URL: `http://127.0.0.1:${MOCK_PORT}/n8n-hook`, APP_PASSWORD: '', MAX_LEADS_PER_SEARCH: '40'
});

const { Client } = require('pg');
const db = require('../src/db');
const { createApp } = require('../src/server');
const unsub = require('../src/lib/unsubscribe');

// ---------- fake world ----------
const page = (title, desc, lang, body) => `<html lang="${lang}"><head><title>${title}</title><meta name="description" content="${desc}"></head><body>${body}</body></html>`;
const SITES = {
  'alpha-safety.test': {
    '/': page('Alpha Safety Supplies | Home', 'Distributor of safety gloves and helmets for construction', 'en', '<a href="/contact">Contact</a> We sell safety gloves and helmets to contractors.'),
    '/contact': page('Contact', '', 'en', 'Email <a href="mailto:info@alpha-safety.test">info@alpha-safety.test</a> <a href="tel:+971 4 555 0101">call</a>')
  },
  'beta-supply.test': { '/': page('بيتا للتوريدات', 'موزع معدات السلامة', 'ar', 'للتواصل sales@beta-supply.test قفازات سلامة') },
  'shared-both.test': { '/': page('Shared Both Trading', 'Industrial trading company', 'en', 'contact@shared-both.test industrial gloves') },
  'places-only.test': { '/': page('Places Only LLC', 'Local retailer', 'en', 'We sell tools. No contact email on the page.') },
  'omega-imports.test': { '/': page('Omega Imports LLC', 'Importer of safety gloves', 'en', 'sales@omega-imports.test nitrile gloves importer') },
  'sigma-trading.test': { '/': page('Sigma Trading Co', 'Industrial supplies trader', 'en', 'info@sigma-trading.test helmets and gloves') },
  'dirco-industries.test': { '/': page('Dirco Industries', 'Industrial equipment', 'en', 'info@dirco-industries.test') },
  'exhibitor-one.test': { '/': page('Exhibitor One', 'Safety exhibitor', 'en', 'contact@exhibitor-one.test') },
  'exhibitor-two.test': { '/': page('Exhibitor Two', 'Protective wear', 'en', 'No email shown here, use our form.') },
  'messe-partner.de': { '/': page('Messe Partner GmbH', 'Handel mit Schutzausrüstung', 'de', 'info@messe-partner.de') },
  'expo-hall.test': { '/': `<html><body><a href="/stand/1">Stand 1</a> <a href="http://exhibitor-one.test:${MOCK_PORT}/">Exhibitor One</a> <a href="http://exhibitor-two.test:${MOCK_PORT}/">Exhibitor <b>Two</b></a> <a href="http://messe-partner.de:${MOCK_PORT}/">Messe Partner</a> <a href="https://www.facebook.com/expo">Facebook</a></body></html>` },
  'delta-blocked.test': { '/': page('Delta', '', 'en', 'x'), '/robots.txt': 'User-agent: *\nDisallow: /' }
};
const BRAVE = {
  'United Arab Emirates': ['http://alpha-safety.test:%P%/', 'https://www.facebook.com/alpha', 'http://shared-both.test:%P%/about'],
  'Saudi Arabia': ['http://beta-supply.test:%P%/', 'http://gamma-dead.test:%P%/', 'http://delta-blocked.test:%P%/']
};
const seen = { geminiHeader: false, braveHeader: false, placesMask: '', hooks: [] };

const mock = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (code, obj, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type }); res.end(typeof obj === 'string' ? obj : JSON.stringify(obj)); };
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const host = (req.headers.host || '').replace(/:\d+$/, '');
    if (SITES[host]) {
      const html = SITES[host][url.pathname];
      if (html === undefined) return send(404, 'nope', 'text/plain');
      return send(200, html, url.pathname === '/robots.txt' ? 'text/plain' : 'text/html');
    }
    if (host === 'gamma-dead.test') return send(500, 'boom', 'text/plain');
    if (url.pathname === '/res/v1/web/search') {
      seen.braveHeader = req.headers['x-subscription-token'] === 'k-brave';
      const q = url.searchParams.get('q') || '';
      const RESOLVE = { 'Sigma Trading': 'sigma-trading.test', 'Dirco Industries': 'dirco-industries.test' };
      if (q.includes('official website')) {
        const name = Object.keys(RESOLVE).find((n) => q.includes(`"${n}"`));
        return send(200, { web: { results: name ? [{ url: `http://${RESOLVE[name]}:${MOCK_PORT}/`, title: `${name} - Official`, description: name }] : [] } });
      }
      if (q.includes('site:kompass.com')) {
        const results = q.includes('United Arab Emirates') ? [{ url: 'https://ae.kompass.com/c/dirco/1/', title: 'Dirco Industries - Dubai | Kompass', description: 'x' }, { url: 'https://ae.kompass.com/c/none/2/', title: 'Home', description: 'x' }] : [];
        return send(200, { web: { results } });
      }
      const key = Object.keys(BRAVE).find((k) => q.includes(k));
      const results = (key ? BRAVE[key] : []).map((u) => ({ url: u.replace('%P%', MOCK_PORT), title: 'r', description: 'd' }));
      return send(200, { web: { results } });
    }
    if (url.pathname === '/n8n-hook') {
      seen.hooks.push({ key: req.headers['x-api-key'], body: JSON.parse(body || '{}') });
      return send(200, { ok: true });
    }
    if (url.pathname === '/v2/domain-search') {
      seen.hunterAuth = req.headers.authorization === 'Bearer k-hunter';
      const d = url.searchParams.get('domain');
      const emails = d === 'exhibitor-two.test' ? [{ value: 'Lena@exhibitor-two.test', confidence: 88, verification: { status: 'valid' } }, { value: 'bad@exhibitor-two.test', confidence: 95, verification: { status: 'invalid' } }] : [];
      return send(200, { data: { domain: d, emails } });
    }
    if (url.pathname === '/v1/places:searchText') {
      seen.placesMask = req.headers['x-goog-fieldmask'] || '';
      const b = JSON.parse(body || '{}');
      const places = /United Arab Emirates/.test(b.textQuery) ? [
        { displayName: { text: 'Shared Both Trading' }, websiteUri: `http://shared-both.test:${MOCK_PORT}/`, nationalPhoneNumber: '04 000 0000' },
        { displayName: { text: 'Places Only LLC' }, websiteUri: `http://places-only.test:${MOCK_PORT}/` },
        { displayName: { text: 'No website' } }
      ] : [];
      return send(200, { places });
    }
    if (/:generateContent$/.test(url.pathname)) {
      seen.geminiHeader = req.headers['x-goog-api-key'] === 'k-gemini';
      const prompt = JSON.parse(body).contents[0].parts[0].text;
      const wrap = (o) => send(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] });
      if (/buyer types/i.test(prompt)) return wrap({ buyer_types: ['construction contractors', 'industrial distributors'] });
      if (/Decide how likely/.test(prompt)) {
        if (prompt.includes('We sell: industrial helmets') && prompt.includes('alpha-safety.test')) return wrap({ score: 55, reason: 'Sells gloves more than helmets', description_en: 'Safety equipment distributor', language: 'en' });
        if (prompt.includes('alpha-safety.test')) return wrap({ score: 91, reason: 'Distributes safety gloves to contractors', description_en: 'Safety equipment distributor', language: 'en' });
        if (prompt.includes('beta-supply.test')) return wrap({ score: 72, reason: 'Sells safety equipment', description_en: 'Safety equipment dealer', language: 'ar' });
        return wrap({ score: 35, reason: 'General trading', description_en: 'Trading company', language: 'en' });
      }
      if (/first outreach email/.test(prompt)) {
        const o = { subject_en: 'Safety gloves for you', body_en: 'Hello,\n\nWe supply safety gloves.\n\nWould you like a price list?\n\nMaria' };
        if (/language code ar/.test(prompt)) { o.subject_local = 'قفازات سلامة'; o.body_local = 'مرحبا\n\nنحن نورد قفازات السلامة.\n\nماريا'; }
        return wrap(o);
      }
      return wrap({});
    }
    send(404, { error: 'unknown ' + url.pathname });
  });
});

// ---------- helpers ----------
let base = '';
let cookie = '';
async function api(method, path, body, headers = {}) {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, json, text, headers: res.headers };
}
async function waitSearch(id) {
  for (let i = 0; i < 120; i++) {
    const r = await api('GET', `/api/searches/${id}`);
    if (r.json.search.status !== 'RUNNING') return r.json.search;
    await new Promise((x) => setTimeout(x, 250));
  }
  throw new Error('search timed out');
}
const step = (n) => console.log('ok', n);

(async () => {
  // fresh database (also tests auto-creation of the database)
  const u = new URL(process.env.DATABASE_URL); const dbName = u.pathname.slice(1); u.pathname = '/postgres';
  const admin = new Client({ connectionString: u.toString() }); await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`); await admin.end();
  await new Promise((r) => mock.listen(MOCK_PORT, '127.0.0.1', r));
  await db.migrate();
  const server = await new Promise((r) => { const s = createApp().listen(0, '127.0.0.1', () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
  step('1 database created, tables migrated, app started');

  // 2. meta
  let r = await api('GET', '/api/meta');
  assert.strictEqual(r.json.regions.length, 14);
  const av = Object.fromEntries(r.json.sources.map((s) => [s.id, s.available]));
  assert.deepStrictEqual([av.business_websites, av.google_places, av.shipment_data, av.b2b_directories, av.trade_shows, av.email_enrichment], [true, true, true, true, true, false]);
  assert.strictEqual(r.json.send.mode, 'simulation');
  step('2 meta: 14 regions, sources availability from keys');

  // 3. profile required before drafts
  r = await api('POST', '/api/drafts', { lead_ids: [1] });
  assert.strictEqual(r.status, 400);
  await api('PUT', '/api/profile', { business_name: 'Maria Exports', offer: 'safety gloves and helmets', sender_name: 'Maria', address: '1 Example Street, Lahore' });

  // 4. search
  r = await api('POST', '/api/searches', { category: 'safety gloves', region: 'gcc', sources: ['business_websites', 'google_places', 'shipment_data'] });
  assert.strictEqual(r.status, 200);
  const s1 = await waitSearch(r.json.id);
  assert.strictEqual(s1.status, 'DONE', s1.error);
  assert.deepStrictEqual(s1.plan.buyer_types, ['construction contractors', 'industrial distributors']);
  assert.ok(s1.plan.countries[0].queries.some((q) => q.language === 'ar'));
  assert.strictEqual(s1.sources_skipped[0].id, 'shipment_data');
  assert.deepStrictEqual(s1.counts, { candidates: 6, new: 6, duplicates: 0, suppressed: 0, dead: 2, ready: 4, unresolved: 0, enriched: 0 });
  assert.match(s1.sources_skipped[0].reason, /No imported rows/);
  assert.ok(seen.braveHeader && seen.geminiHeader);
  assert.match(seen.placesMask, /websiteUri/);
  await new Promise((x) => setTimeout(x, 300));
  const finished = seen.hooks.find((h) => h.body.event === 'search.finished' && h.body.search_id === s1.id);
  assert.ok(finished && finished.key === 'n8n-secret-key-0123456789' && finished.body.status === 'DONE' && finished.body.counts.ready === 4);
  step('3 search: plan by AI, 6 candidates (facebook excluded), 2 dead (500 and robots.txt), 4 ready');

  // 5. leads
  r = await api('GET', '/api/leads');
  const leads = r.json.leads;
  assert.deepStrictEqual(leads.slice(0, 2).map((l) => l.domain), ['alpha-safety.test', 'beta-supply.test']); // best scores first
  assert.deepStrictEqual(leads.slice(2).map((l) => l.domain).sort(), ['places-only.test', 'shared-both.test']);
  const by = Object.fromEntries(leads.map((l) => [l.domain, l]));
  const alpha = by['alpha-safety.test']; const beta = by['beta-supply.test']; const shared = by['shared-both.test']; const placesOnly = by['places-only.test'];
  assert.strictEqual(alpha.score, 91);
  assert.strictEqual(alpha.email, 'info@alpha-safety.test');
  assert.strictEqual(alpha.phone, '+971 4 555 0101');
  assert.deepStrictEqual(alpha.found_via, ['Business websites']);
  assert.strictEqual(alpha.country_name, 'United Arab Emirates');
  assert.strictEqual(beta.local_language, 'ar');
  assert.strictEqual(beta.country_code, 'SA');
  assert.deepStrictEqual([...shared.found_via].sort(), ['Business websites', 'Google Maps / Places']);
  assert.strictEqual(shared.phone, '04 000 0000');
  assert.strictEqual(placesOnly.email, null);
  assert.deepStrictEqual(placesOnly.found_via, ['Google Maps / Places']);
  r = await api('GET', '/api/leads?source=Google%20Maps%20%2F%20Places');
  assert.deepStrictEqual(r.json.leads.map((l) => l.domain).sort(), ['places-only.test', 'shared-both.test']);
  step('4 leads: score, email, phone, country, language, found via, source filter');

  // 6. repeat search -> duplicates
  r = await api('POST', '/api/searches', { category: 'safety gloves', region: 'gcc', sources: ['business_websites'] });
  const s2 = await waitSearch(r.json.id);
  assert.strictEqual(s2.counts.new, 0);
  assert.ok(s2.counts.duplicates >= 3);
  const domainsOf = (resp) => resp.json.leads.map((l) => l.domain).sort();
  r = await api('GET', `/api/leads?search_id=${s1.id}`);
  assert.deepStrictEqual(domainsOf(r), ['alpha-safety.test', 'beta-supply.test', 'places-only.test', 'shared-both.test']);
  r = await api('GET', `/api/leads?search_id=${s2.id}`);   // known companies found again belong to the new search too
  assert.deepStrictEqual(domainsOf(r), ['alpha-safety.test', 'beta-supply.test', 'shared-both.test']);
  r = await api('GET', '/api/leads?search_id=latest');
  assert.deepStrictEqual(domainsOf(r), ['alpha-safety.test', 'beta-supply.test', 'shared-both.test']);
  r = await api('GET', '/api/searches'); assert.strictEqual(r.json.searches[0].id, s2.id);
  step('5 repeat search finds no new leads, only duplicates; each search lists its own leads');

  // 7. drafts
  r = await api('POST', '/api/drafts', { lead_ids: leads.map((l) => l.id) });
  assert.strictEqual(r.json.created, 3);
  assert.deepStrictEqual(r.json.skipped.map((x) => x.reason), ['No email address found']);
  r = await api('GET', '/api/drafts');
  const dAlpha = r.json.drafts.find((d) => d.domain === 'alpha-safety.test');
  const dBeta = r.json.drafts.find((d) => d.domain === 'beta-supply.test');
  const dShared = r.json.drafts.find((d) => d.domain === 'shared-both.test');
  assert.ok(dBeta.body_local && dBeta.local_language === 'ar');
  assert.strictEqual(dAlpha.body_local, null);
  assert.deepStrictEqual([dAlpha.checks.not_suppressed, dAlpha.checks.region_allowed, dAlpha.checks.footer_included], [true, true, true]);
  r = await api('POST', '/api/drafts', { lead_ids: [alpha.id] });
  assert.strictEqual(r.json.skipped[0].reason, 'A draft is already waiting');
  step('6 drafts: AI draft, local-language version for Arabic lead, skips lead without email and duplicate drafts');

  // 8. edit + send (simulation)
  r = await api('PUT', `/api/drafts/${dAlpha.id}`, { subject_en: 'Edited subject' });
  assert.strictEqual(r.status, 200);
  r = await api('POST', `/api/drafts/${dAlpha.id}/send`, { language: 'en' });
  assert.deepStrictEqual([r.status, r.json.simulated], [200, true]);
  r = await api('POST', `/api/drafts/${dAlpha.id}/send`, { language: 'en' });
  assert.strictEqual(r.status, 409);
  r = await api('POST', `/api/drafts/${dAlpha.id}/send`, { language: 'local' });
  assert.strictEqual(r.status, 409);
  r = await api('POST', `/api/drafts/${dBeta.id}/send`, { language: 'local' });
  assert.strictEqual(r.status, 200);
  step('7 send in simulation: no double send, local-language send works');

  // 9. unsubscribe flow blocks the next send
  const tok = await unsub.compliance('contact@shared-both.test', 'me@x.com', { address: 'A' });
  assert.match(tok.text, /unsubscribe\?e=contact%40shared-both\.test&t=/);
  const link = new URL(tok.url);
  let rr = await fetch(base + link.pathname + link.search);
  assert.strictEqual(rr.status, 200);
  assert.match(await rr.text(), /Yes, unsubscribe me/);
  rr = await fetch(base + '/unsubscribe?e=contact%40shared-both.test&t=bad'); assert.strictEqual(rr.status, 400);
  rr = await fetch(base + link.pathname + link.search, { method: 'POST' }); assert.strictEqual(rr.status, 200);
  r = await api('GET', '/api/suppression');
  const rec = r.json.records.find((x) => x.email === 'contact@shared-both.test');
  assert.strictEqual(rec.reason, 'UNSUBSCRIBE'); assert.strictEqual(rec.domain, 'shared-both.test');
  r = await api('POST', `/api/drafts/${dShared.id}/send`, { language: 'en' });
  assert.strictEqual(r.status, 400); assert.match(r.json.message, /suppression/i);
  r = await api('GET', '/api/drafts');
  assert.strictEqual(r.json.drafts.find((d) => d.id === dShared.id).status, 'PENDING');
  await new Promise((x) => setTimeout(x, 300));
  assert.ok(seen.hooks.some((h) => h.body.event === 'unsubscribe.received' && h.body.email === 'contact@shared-both.test'));
  assert.ok(seen.hooks.some((h) => h.body.event === 'draft.sent' && h.body.company === 'Alpha Safety Supplies' && h.body.simulated === true));
  step('8 unsubscribe link saves opt-out and blocks the pending draft; n8n gets draft.sent and unsubscribe.received');

  // 10. region rule
  const ca = await db.query(`INSERT INTO leads (domain, company_name, website_url, country_code, country_name, email, status, score) VALUES ('ca-buyer.test','CA Buyer','http://ca-buyer.test','CA','Canada','x@ca-buyer.test','READY',80) RETURNING id`);
  r = await api('POST', '/api/drafts', { lead_ids: [ca.rows[0].id] });
  assert.strictEqual(r.json.created, 0); assert.match(r.json.skipped[0].reason, /region rule/);
  step('9 Canada is skipped by the region rule');

  // 11. live mode guard, daily limit
  const fresh = await db.query(`INSERT INTO leads (domain, company_name, website_url, country_code, country_name, email, status, score, description_en) VALUES ('live-test.test','Live Test Co','http://live-test.test','AE','United Arab Emirates','buyer@live-test.test','READY',60,'Trading') RETURNING id`);
  r = await api('POST', '/api/drafts', { lead_ids: [fresh.rows[0].id] });
  assert.strictEqual(r.json.created, 1);
  r = await api('GET', '/api/drafts');
  const pending = r.json.drafts.filter((d) => d.status === 'PENDING' && d.domain === 'live-test.test');
  assert.strictEqual(pending.length, 1);
  process.env.SEND_MODE = 'live';
  r = await api('POST', `/api/drafts/${pending[0].id}/send`, { language: 'en' });
  assert.strictEqual(r.status, 400); assert.match(r.json.message, /Live sending is not ready/);
  process.env.SEND_MODE = 'simulation';
  const sentNow = (await api('GET', '/api/meta')).json.send.sent_today;
  process.env.DAILY_SEND_LIMIT = String(sentNow);
  r = await api('POST', `/api/drafts/${pending[0].id}/send`, { language: 'en' });
  assert.strictEqual(r.status, 400); assert.match(r.json.message, /Daily limit/);
  process.env.DAILY_SEND_LIMIT = '20';
  step('10 live mode refuses without mailbox/public https/address; daily limit enforced');

  // 12. skip + CSV
  r = await api('POST', `/api/drafts/${pending[0].id}/skip`); assert.strictEqual(r.status, 200);
  r = await fetch(base + '/api/leads.csv'); const csv = await r.text();
  assert.match(csv, /Alpha Safety Supplies/); assert.match(csv, /info@alpha-safety\.test/);
  step('11 skip draft, CSV export');

  // 13. manual suppression
  r = await api('POST', '/api/suppression', { email: 'Boss@Competitor.com', reason: 'COMPETITOR' });
  assert.strictEqual(r.status, 200);
  r = await api('POST', '/api/suppression', {}); assert.strictEqual(r.status, 400);
  step('12 manual suppression');

  // 13b. the four extra sources
  process.env.HUNTER_API_KEY = 'k-hunter';
  r = await api('POST', '/api/shipments/import', { csv: 'Name,Country\nx,y' }); // no company column -> name column is accepted, but no product/website
  assert.strictEqual(r.status, 200);
  await api('DELETE', '/api/shipments');
  r = await api('POST', '/api/shipments/import', { csv: 'Foo,Bar\n1,2' });
  assert.strictEqual(r.status, 400); assert.match(r.json.message, /Company/);
  const csv2 = `Company,Country,Product Description,Website,Shipments\n` +
    `Omega Imports LLC,UAE,safety gloves nitrile,http://omega-imports.test:${MOCK_PORT}/,12\n` +
    `Sigma Trading,Saudi Arabia,"industrial helmets, gloves",,8\n` +
    `Wrong Product Co,Qatar,textile fabrics,http://wrong-product.test:${MOCK_PORT}/,3\n` +
    `Outside Region Co,Germany,safety gloves,,5\n`;
  r = await api('POST', '/api/shipments/import', { csv: csv2 });
  assert.deepStrictEqual([r.json.imported, r.json.total], [4, 4]);

  r = await api('POST', '/api/searches', { category: 'safety gloves', region: 'gcc', sources: ['email_enrichment'] });
  assert.strictEqual(r.status, 400);

  r = await api('POST', '/api/searches', {
    category: 'safety gloves', region: 'gcc',
    sources: ['shipment_data', 'b2b_directories', 'trade_shows', 'email_enrichment'],
    trade_show_urls: `http://expo-hall.test:${MOCK_PORT}/\nnot-a-url`
  });
  assert.strictEqual(r.status, 200);
  const s3 = await waitSearch(r.json.id);
  assert.strictEqual(s3.status, 'DONE', s3.error);
  assert.deepStrictEqual(s3.options.trade_show_urls, [`http://expo-hall.test:${MOCK_PORT}/`]);
  assert.deepStrictEqual(s3.sources_skipped, []);
  assert.deepStrictEqual(s3.counts, { candidates: 6, new: 6, duplicates: 0, suppressed: 0, dead: 0, ready: 6, unresolved: 0, enriched: 1 });
  assert.ok(seen.hunterAuth);
  r = await api('GET', '/api/leads');
  const L = Object.fromEntries(r.json.leads.map((l) => [l.domain, l]));
  assert.deepStrictEqual(L['omega-imports.test'].found_via, ['Import/export shipment data']);
  assert.strictEqual(L['omega-imports.test'].country_name, 'United Arab Emirates'); // "UAE" in the CSV
  assert.strictEqual(L['sigma-trading.test'].country_code, 'SA');                  // website found through search
  assert.deepStrictEqual(L['dirco-industries.test'].found_via, ['B2B directories']);
  assert.strictEqual(L['dirco-industries.test'].country_code, 'AE');
  assert.deepStrictEqual(L['exhibitor-one.test'].found_via, ['Trade-show exhibitor lists']);
  assert.strictEqual(L['exhibitor-one.test'].country_code, null);
  assert.strictEqual(L['exhibitor-two.test'].email, 'lena@exhibitor-two.test');   // from Hunter, valid address with best confidence
  assert.match(L['exhibitor-two.test'].email_source, /^Hunter \(88% sure\)/);
  assert.strictEqual(L['exhibitor-one.test'].email_source, 'Website');
  assert.strictEqual(L['messe-partner.de'].country_code, 'DE');                    // from the .de ending
  assert.strictEqual(L['messe-partner.de'].region_blocked, true);
  assert.ok(!L['wrong-product.test'] && !('outside-region.test' in L));
  r = await api('POST', '/api/drafts', { lead_ids: [L['messe-partner.de'].id] });
  assert.strictEqual(r.json.created, 0); assert.match(r.json.skipped[0].reason, /region rule/);

  // trade-show source without addresses is skipped with a reason, directory pages are never opened
  r = await api('POST', '/api/searches', { category: 'safety gloves', region: 'uk_ireland', sources: ['business_websites', 'trade_shows'] });
  const s4 = await waitSearch(r.json.id);
  assert.strictEqual(s4.status, 'DONE');
  assert.match(s4.sources_skipped[0].reason, /No exhibitor list addresses/);
  await api('DELETE', '/api/shipments');
  r = await api('GET', '/api/shipments'); assert.strictEqual(r.json.total, 0);
  process.env.HUNTER_API_KEY = '';
  step('13b shipment CSV, B2B directories, trade-show lists and Hunter email lookup all work; ccTLD country rule applies');

  // 13c. a new category shows only its own leads, scored for that category; old leads stay in "all"
  r = await api('POST', '/api/searches', { category: 'industrial helmets', region: 'gcc', sources: ['business_websites'] });
  const s5 = await waitSearch(r.json.id);
  assert.strictEqual(s5.status, 'DONE', s5.error);
  r = await api('GET', `/api/leads?search_id=${s5.id}`);
  assert.deepStrictEqual(domainsOf(r), ['alpha-safety.test', 'beta-supply.test']);   // shared-both unsubscribed earlier, so it stays out
  assert.strictEqual(s5.counts.suppressed, 1);
  assert.strictEqual(r.json.leads.find((l) => l.domain === 'alpha-safety.test').score, 55);   // scored again for helmets
  r = await api('GET', '/api/leads?search_id=latest');
  assert.strictEqual(r.json.leads.find((l) => l.domain === 'alpha-safety.test').score, 55);
  r = await api('GET', `/api/leads?search_id=${s1.id}`);
  assert.strictEqual(r.json.leads.find((l) => l.domain === 'alpha-safety.test').score, 91);   // gloves search keeps its own score
  assert.ok(!domainsOf(r).includes('exhibitor-one.test'));
  r = await api('GET', '/api/leads');
  assert.ok(r.json.leads.length >= 10 && r.json.leads.some((l) => l.domain === 'exhibitor-one.test'));  // "all leads" keeps everything
  step('13c new category shows only its own leads with its own scores; "all leads" keeps the history');

  // 14. security: remote host without password, then password login
  const hostBlocked = await new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path: '/api/meta', headers: { Host: 'evil.example.com' } }, (res) => resolve(res.statusCode));
  });
  assert.strictEqual(hostBlocked, 403);
  const unsubRemote = await new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path: '/unsubscribe?e=a&t=b', headers: { Host: 'evil.example.com' } }, (res) => resolve(res.statusCode));
  });
  assert.strictEqual(unsubRemote, 400); // reachable (public), but the token is invalid
  process.env.APP_PASSWORD = 'secret-pw';
  r = await api('GET', '/api/meta'); assert.strictEqual(r.status, 401);
  r = await api('GET', '/api/meta', null, { 'X-Api-Key': 'n8n-secret-key-0123456789' }); assert.strictEqual(r.status, 200);   // n8n gets in with the key
  r = await api('GET', '/api/meta', null, { 'X-Api-Key': 'wrong-key-wrong-key-wrong' }); assert.strictEqual(r.status, 401);
  const viaKeyRemote = await new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path: '/api/session', headers: { Host: 'n8n.example.com', 'X-Api-Key': 'n8n-secret-key-0123456789' } }, (res) => resolve(res.statusCode));
  });
  assert.strictEqual(viaKeyRemote, 200);
  r = await api('POST', '/api/login', { password: 'wrong' }); assert.strictEqual(r.status, 401);
  r = await api('POST', '/api/login', { password: 'secret-pw' }); assert.strictEqual(r.status, 200);
  cookie = r.headers.get('set-cookie').split(';')[0];
  r = await api('GET', '/api/meta'); assert.strictEqual(r.status, 200);
  process.env.APP_PASSWORD = '';
  cookie = '';
  step('13 remote hosts blocked without a password; password login works; unsubscribe stays public');

  // 15. SSRF guard
  delete process.env.ALLOW_PRIVATE_FETCH;
  const { crawlCompany } = require('../src/lib/crawler');
  const blocked = await crawlCompany(`http://127.0.0.1:${MOCK_PORT}/`);
  assert.strictEqual(blocked.ok, false); assert.match(blocked.error, /Blocked/);
  step('14 crawler refuses private addresses');

  server.close(); mock.close(); await db.close();
  console.log('\nALL END-TO-END TESTS PASSED');
  process.exit(0);
})().catch((e) => { console.error('\nFAIL:', e); process.exit(1); });
