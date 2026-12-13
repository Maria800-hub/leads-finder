'use strict';
/**
 * Reads a company website politely: robots.txt respected, a delay between requests,
 * homepage plus up to two contact/about pages. Pulls emails, phone, description and page text.
 */
const { safeFetch } = require('./safeFetch');
const { isAllowed } = require('./robots');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CONTACT_PATH = /(contact|about|kontakt|contacto|contatti|contato|impressum|uber-uns|nous-contacter|a-propos|iletisim|hakkimizda)/i;
const ASSET_EXT = /\.(png|jpe?g|gif|webp|svg|ico|css|js|pdf|zip|mp4|woff2?)$/i;
const JUNK_EMAIL = /(sentry|wixpress|example\.|your-?email|domain\.com|@2x|u003e)/i;
const ROLE_OK = /^(info|sales|contact|hello|office|export|enquiries|enquiry|inquiries|procurement|purchasing|support)@/i;

function htmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#?\w+;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function metaContent(html, key) {
  const a = html.match(new RegExp(`<meta[^>]+(?:name|property)=["']${key}["'][^>]*content=["']([^"']*)["']`, 'i'));
  if (a) return a[1].trim();
  const b = html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:name|property)=["']${key}["']`, 'i'));
  return b ? b[1].trim() : '';
}

function extractEmails(html, leadDomain) {
  const decoded = html.replace(/&#0*64;|&commat;|%40/gi, '@');
  const found = new Set();
  for (const m of decoded.matchAll(/[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi)) {
    const e = m[0].toLowerCase().replace(/^[.%+-]+/, '');
    const tld = e.split('.').pop();
    if (tld.length < 2 || tld.length > 24 || ASSET_EXT.test(e) || JUNK_EMAIL.test(e)) continue;
    found.add(e);
  }
  const rank = (e) => {
    const d = e.split('@')[1];
    let s = 0;
    if (d === leadDomain || d.endsWith('.' + leadDomain) || leadDomain.endsWith('.' + d)) s += 10;
    if (ROLE_OK.test(e)) s += 2;
    if (/(no-?reply|donotreply)/i.test(e)) s -= 20;
    return s;
  };
  return [...found].sort((a, b) => rank(b) - rank(a));
}

function extractPhone(html) {
  const tel = html.match(/href=["']tel:([^"']+)["']/i);
  if (tel) return decodeURIComponent(tel[1]).replace(/\s+/g, ' ').trim();
  const m = html.match(/\+\d[\d\s().-]{7,18}\d/);
  return m ? m[0].trim() : null;
}

function findContactLinks(html, baseUrl) {
  const base = new URL(baseUrl);
  const out = [];
  for (const m of html.matchAll(/href=["']([^"'#]+)["']/gi)) {
    try {
      const u = new URL(m[1], baseUrl);
      if (u.hostname.replace(/^www\./, '') !== base.hostname.replace(/^www\./, '')) continue;
      if (ASSET_EXT.test(u.pathname) || !CONTACT_PATH.test(u.pathname)) continue;
      const key = u.origin + u.pathname;
      if (!out.includes(key) && key !== base.origin + base.pathname) out.push(key);
    } catch (_) { /* bad href */ }
  }
  return out.slice(0, 2);
}

async function crawlCompany(websiteUrl, { delayMs = 1500 } = {}) {
  const domain = new URL(websiteUrl).hostname.replace(/^www\./, '');
  try {
    if (!(await isAllowed(websiteUrl))) return { ok: false, error: 'Blocked by robots.txt' };
    const home = await safeFetch(websiteUrl);
    if (!home.ok) return { ok: false, error: `Website answered ${home.status}` };
    const pages = [{ url: home.url, html: home.text }];
    for (const link of findContactLinks(home.text, home.url)) {
      try {
        if (!(await isAllowed(link))) continue;
        await sleep(delayMs);
        const r = await safeFetch(link);
        if (r.ok) pages.push({ url: r.url, html: r.text });
      } catch (_) { /* optional pages may fail */ }
    }
    const allHtml = pages.map((p) => p.html).join('\n');
    const homeHtml = pages[0].html;
    const title = (homeHtml.match(/<title[^>]*>([^<]*)/i) || [, ''])[1].trim();
    const lang = ((homeHtml.match(/<html[^>]*\blang=["']?([a-zA-Z-]+)/i) || [, ''])[1] || '').split('-')[0].toLowerCase() || null;
    return {
      ok: true,
      pages: pages.length,
      title,
      siteName: metaContent(homeHtml, 'og:site_name'),
      description: metaContent(homeHtml, 'description') || metaContent(homeHtml, 'og:description'),
      lang,
      emails: extractEmails(allHtml, domain),
      phone: extractPhone(allHtml),
      text: htmlToText(allHtml).slice(0, 3500)
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

module.exports = { crawlCompany, extractEmails, htmlToText };
