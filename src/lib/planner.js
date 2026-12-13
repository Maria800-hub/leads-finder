'use strict';
/** Turns "product category + region" into a search plan: buyer types and per-country queries. */
const { getRegion, LOCAL_TERMS } = require('./regions');
const llm = require('./llm');

async function getBuyerTypes(category, regionLabel) {
  if (!llm.isConfigured()) return { types: ['wholesaler distributor'], usedAi: false };
  try {
    const out = await llm.generateJson(
      `Product: ${category}\nTarget market: ${regionLabel}\n` +
      'List up to 3 short English buyer types that purchase this product in bulk (for example "construction contractors" or "industrial distributors"). ' +
      'Return JSON like {"buyer_types": ["...", "..."]}.',
      { system: 'You help an exporter find business buyers. Answer with JSON only.' }
    );
    const types = (Array.isArray(out.buyer_types) ? out.buyer_types : [])
      .map((t) => String(t).trim()).filter((t) => t && t.length < 60).slice(0, 3);
    return types.length ? { types, usedAi: true } : { types: ['wholesaler distributor'], usedAi: false };
  } catch (_) {
    return { types: ['wholesaler distributor'], usedAi: false };
  }
}

async function planSearch(category, regionId, { maxCountries = 8 } = {}) {
  const region = getRegion(regionId);
  if (!region) throw new Error('Unknown region');
  const { types, usedAi } = await getBuyerTypes(category, region.label);
  const countries = region.countries.slice(0, maxCountries).map((c) => {
    const queries = types.slice(0, 2).map((t) => ({ text: `${category} ${t} ${c.name}`, language: 'en' }));
    for (const lang of c.languages) {
      if (lang !== 'en' && LOCAL_TERMS[lang]) {
        queries.push({ text: `${category} ${LOCAL_TERMS[lang][0]} ${c.name}`, language: lang });
        break;
      }
    }
    return { code: c.code, name: c.name, languages: c.languages, queries };
  });
  return { region: { id: region.id, label: region.label }, buyer_types: types, used_ai: usedAi, countries };
}

module.exports = { planSearch };
