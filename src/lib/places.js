'use strict';
/** Google Places API (New) Text Search. Official API; needs GOOGLE_PLACES_API_KEY. */
const { cfg } = require('../config');

function isConfigured() { return Boolean(cfg().placesKey); }

async function searchPlaces(textQuery, { regionCode, count = 10 } = {}) {
  const c = cfg();
  if (!c.placesKey) return { ok: false, state: 'NOT_CONFIGURED', error: 'GOOGLE_PLACES_API_KEY is not set', results: [] };
  const fields = ['places.displayName', 'places.websiteUri', 'places.formattedAddress'];
  if (c.placesPhone) fields.push('places.nationalPhoneNumber');
  const body = { textQuery, pageSize: Math.min(Math.max(count, 1), 20) };
  if (regionCode) body.regionCode = regionCode;
  try {
    const res = await fetch(`${c.placesBase}/v1/places:searchText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': c.placesKey, 'X-Goog-FieldMask': fields.join(',') },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const txt = (await res.text().catch(() => '')).slice(0, 200);
      return { ok: false, state: res.status === 429 ? 'RATE_LIMITED' : 'PROVIDER_ERROR', error: `Places API ${res.status}: ${txt}`, results: [] };
    }
    const data = await res.json();
    const results = (data.places || []).filter((p) => p.websiteUri).map((p) => ({
      url: p.websiteUri, title: p.displayName?.text || '', snippet: p.formattedAddress || '', phone: p.nationalPhoneNumber || null
    }));
    return { ok: true, state: 'SUCCESS', results };
  } catch (err) {
    return { ok: false, state: 'PROVIDER_ERROR', error: err.message, results: [] };
  }
}

module.exports = { searchPlaces, isConfigured };
