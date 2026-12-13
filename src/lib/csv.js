'use strict';
/** Small CSV reader for shipment exports (quotes, BOM, comma / semicolon / tab). */

function parseRows(text) {
  const t = String(text || '').replace(/^\ufeff/, '');
  const firstLine = t.split(/\r?\n/, 1)[0] || '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let q = false;
  for (const ch of firstLine) { if (ch === '"') q = !q; else if (!q && counts[ch] !== undefined) counts[ch]++; }
  const delim = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  const rows = [];
  let row = [], cell = '', inQ = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (inQ) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') inQ = false; else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

const HEADERS = {
  company: ['company', 'company name', 'name', 'importer', 'importer name', 'consignee', 'buyer', 'organization', 'organisation'],
  country: ['country', 'country code', 'importer country', 'destination country', 'destination'],
  product: ['product', 'products', 'description', 'goods', 'product description', 'commodity', 'hs description', 'top products'],
  website: ['website', 'url', 'domain', 'web', 'site', 'company website'],
  shipments: ['shipments', 'total shipments', 'shipment count', 'count']
};

/** -> { rows: [{company,country,product,website,shipments}], error } */
function parseShipmentCsv(text, maxRows = 5000) {
  const all = parseRows(text);
  if (all.length < 2) return { rows: [], error: 'The file has no data rows.' };
  const head = all[0].map((h) => h.trim().toLowerCase());
  const idx = {};
  for (const [field, names] of Object.entries(HEADERS)) idx[field] = head.findIndex((h) => names.includes(h));
  if (idx.company < 0) return { rows: [], error: 'The file needs a column named Company (or Importer / Consignee / Name).' };
  const rows = [];
  for (const r of all.slice(1, maxRows + 1)) {
    const get = (f) => (idx[f] >= 0 ? (r[idx[f]] || '').trim() : '');
    const company = get('company').slice(0, 200);
    if (!company) continue;
    const ship = parseInt(get('shipments').replace(/[^0-9]/g, ''), 10);
    rows.push({ company, country: get('country').slice(0, 80) || null, product: get('product').slice(0, 300) || null, website: get('website').slice(0, 200) || null, shipments: Number.isFinite(ship) ? ship : null });
  }
  return { rows, error: rows.length ? null : 'No usable rows found.' };
}

module.exports = { parseShipmentCsv };
