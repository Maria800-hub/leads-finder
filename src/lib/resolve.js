'use strict';
/** Finds the official website of a company that we only know by name (uses the search API). */
const brave = require('./brave');
const { toLead } = require('./domains');

const GENERIC = new Set(['home', 'search', 'results', 'companies', 'company', 'suppliers', 'products', 'directory', 'contact', 'login', 'about']);

function companyFromTitle(title) {
  const part = String(title || '').split(/\s[-|–—:]\s|\s\|\s/)[0].trim();
  if (part.length < 3 || part.length > 70 || GENERIC.has(part.toLowerCase())) return null;
  return part;
}

async function resolveWebsite(company, countryName) {
  if (!brave.isConfigured()) return null;
  const out = await brave.searchBrave(`"${company}" ${countryName || ''} official website`.trim(), { count: 5 });
  if (!out.ok) return null;
  const name = company.toLowerCase();
  const token = name.split(/[^a-z0-9]+/).filter((w) => w.length >= 4)[0] || null;
  for (const it of out.results) {
    const lead = toLead(it.url);
    if (!lead) continue;
    const text = `${it.title} ${it.snippet}`.toLowerCase();
    // accept only when the name clearly matches, to avoid attaching the wrong company
    if ((token && lead.domain.replace(/[^a-z0-9]/g, '').includes(token)) || text.includes(name)) return { ...lead, title: it.title };
  }
  return null;
}

module.exports = { resolveWebsite, companyFromTitle };
