'use strict';
/** Scores how well a company fits the product, and writes an English summary of what it does. */
const llm = require('./llm');

const STOP = new Set(['with', 'from', 'that', 'this', 'your', 'have', 'and', 'for', 'the', 'products', 'product', 'supply', 'supplier', 'wholesale']);

function heuristic(category, crawl) {
  const words = [...new Set(String(category).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w)))];
  const hay = `${crawl.title || ''} ${crawl.description || ''} ${crawl.text || ''}`.toLowerCase();
  const hits = words.filter((w) => hay.includes(w));
  const score = Math.max(10, Math.min(85, 20 + hits.length * 18 + (crawl.emails?.length ? 5 : 0)));
  return {
    score,
    reason: hits.length ? `Website mentions: ${hits.slice(0, 4).join(', ')}` : 'No clear mention of the product on the website',
    description_en: (crawl.description || crawl.title || '').slice(0, 220),
    language: crawl.lang || null,
    usedAi: false
  };
}

async function scoreLead({ category, lead, crawl }) {
  if (!llm.isConfigured()) return heuristic(category, crawl);
  try {
    const out = await llm.generateJson(
      `We sell: ${category}\n\nCompany: ${lead.company_name} (${lead.domain}), country: ${lead.country_name}\n` +
      `Website title: ${crawl.title}\nMeta description: ${crawl.description}\nWebsite text (may be in another language):\n${(crawl.text || '').slice(0, 2500)}\n\n` +
      'Decide how likely this company is to BUY our product in bulk (a distributor, wholesaler, retailer, contractor or end user). ' +
      'Return JSON: {"score": 0-100, "reason": "max 120 chars, English, concrete", "description_en": "max 200 chars, English, what the company does", "language": "ISO 639-1 code of the website language"}.',
      { system: 'You qualify business leads for an exporter. Be strict: low scores for companies that do not buy this product. Answer with JSON only.' }
    );
    const score = Math.max(0, Math.min(100, Math.round(Number(out.score))));
    if (!Number.isFinite(score)) throw new Error('bad score');
    return {
      score,
      reason: String(out.reason || '').slice(0, 160),
      description_en: String(out.description_en || '').slice(0, 260),
      language: /^[a-z]{2}$/i.test(out.language || '') ? out.language.toLowerCase() : (crawl.lang || null),
      usedAi: true
    };
  } catch (err) {
    const h = heuristic(category, crawl);
    h.reason = `${h.reason} (AI unavailable: ${err.message.slice(0, 60)})`;
    return h;
  }
}

module.exports = { scoreLead, heuristic };
