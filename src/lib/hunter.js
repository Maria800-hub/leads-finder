'use strict';
/** Hunter.io Domain Search: finds email addresses for a company domain. Needs HUNTER_API_KEY. */
const { cfg } = require('../config');

const isConfigured = () => Boolean(cfg().hunterKey);

async function findEmail(domain) {
  const c = cfg();
  if (!c.hunterKey) return null;
  try {
    const res = await fetch(`${c.hunterBase}/v2/domain-search?domain=${encodeURIComponent(domain)}&limit=10`, {
      headers: { Authorization: `Bearer ${c.hunterKey}`, Accept: 'application/json' }
    });
    if (!res.ok) return null;
    const data = await res.json();
    const emails = (data?.data?.emails || []).filter((e) => e.value && e.verification?.status !== 'invalid');
    emails.sort((a, b) => (b.confidence || 0) - (a.confidence || 0));
    const best = emails[0];
    return best ? { email: String(best.value).toLowerCase(), confidence: best.confidence ?? null } : null;
  } catch (_) {
    return null;
  }
}

module.exports = { isConfigured, findEmail };
