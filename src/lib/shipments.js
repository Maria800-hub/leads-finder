'use strict';
/** Shipment / customs data the user imported from a CSV (ImportYeti, Panjiva or any provider). */
const db = require('../db');
const { parseShipmentCsv } = require('./csv');
const { matchCountry } = require('./countries');

async function importCsv(text) {
  const { rows, error } = parseShipmentCsv(text);
  if (error) throw Object.assign(new Error(error), { status: 400 });
  for (let i = 0; i < rows.length; i += 400) {
    const chunk = rows.slice(i, i + 400);
    const params = [];
    const values = chunk.map((r, j) => {
      params.push(r.company, r.country, r.product, r.website, r.shipments);
      const o = j * 5;
      return `($${o + 1}, $${o + 2}, $${o + 3}, $${o + 4}, $${o + 5})`;
    });
    await db.query(`INSERT INTO shipment_rows (company, country, product, website, shipments) VALUES ${values.join(',')}`, params);
  }
  return rows.length;
}

async function summary() {
  const total = (await db.query('SELECT count(*)::int AS n FROM shipment_rows')).rows[0].n;
  const by = await db.query(`SELECT COALESCE(country, 'Not stated') AS country, count(*)::int AS n FROM shipment_rows GROUP BY 1 ORDER BY n DESC LIMIT 8`);
  return { total, countries: by.rows };
}

const clearAll = () => db.query('DELETE FROM shipment_rows');

/** Rows for the region's countries whose product text mentions the category (rows without product text are kept). */
async function rowsForRegion(regionCountries, category, limit) {
  const all = (await db.query('SELECT company, country, product, website, shipments FROM shipment_rows ORDER BY shipments DESC NULLS LAST, id LIMIT 20000')).rows;
  const words = [...new Set(String(category).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4))];
  const out = [];
  for (const r of all) {
    const c = matchCountry(r.country, regionCountries);
    if (!c) continue;
    if (r.product && words.length && !words.some((w) => r.product.toLowerCase().includes(w))) continue;
    out.push({ ...r, countryObj: c });
    if (out.length >= limit) break;
  }
  return out;
}

module.exports = { importCsv, summary, clearAll, rowsForRegion };
