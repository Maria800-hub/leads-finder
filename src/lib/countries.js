'use strict';
const { listRegions } = require('./regions');

const ALIASES = { uae: 'AE', 'u a e': 'AE', ksa: 'SA', usa: 'US', 'united states of america': 'US', uk: 'GB', 'great britain': 'GB', england: 'GB',
  'south korea': 'KR', 'republic of korea': 'KR', korea: 'KR', 'czech republic': 'CZ', holland: 'NL', turkiye: 'TR', 'türkiye': 'TR' };
const norm = (s) => String(s || '').toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();

/** Finds the country of a free-text value (name, ISO code or common alias) among the given countries. */
function matchCountry(text, countries) {
  const n = norm(text);
  if (!n) return null;
  const direct = countries.find((c) => n === norm(c.name) || n === c.code.toLowerCase());
  if (direct) return direct;
  const code = ALIASES[n];
  return code ? countries.find((c) => c.code === code) || null : null;
}

let known = null;
function knownCountries() {
  if (!known) {
    known = new Map();
    for (const r of listRegions()) for (const c of r.countries) known.set(c.code, { code: c.code, name: c.name });
  }
  return known;
}

/** Country from the web address ending (example.de -> Germany). Ambiguous endings like .co are ignored. */
function countryFromDomain(domain) {
  const tld = String(domain || '').split('.').pop().toUpperCase();
  const code = tld === 'UK' ? 'GB' : tld;
  if (code === 'CO' || code.length !== 2) return null;
  return knownCountries().get(code) || null;
}

module.exports = { matchCountry, countryFromDomain };
