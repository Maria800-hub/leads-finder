'use strict';
/** Domain helpers shared by the discovery sources. */
const EXCLUDED = ['facebook.com', 'instagram.com', 'linkedin.com', 'twitter.com', 'x.com', 'youtube.com', 'tiktok.com', 'pinterest.com', 'reddit.com',
  'wikipedia.org', 'alibaba.com', 'aliexpress.com', 'amazon.com', 'ebay.com', 'made-in-china.com', 'indiamart.com', 'google.com', 'bing.com', 'yelp.com',
  'tripadvisor.com', 'glassdoor.com', 'indeed.com', 'europages.com', 'europages.co.uk', 'kompass.com', 'thomasnet.com', 'yellowpages.com', 'github.com',
  'medium.com', 'quora.com', 'importyeti.com', 'panjiva.com', 'dnb.com', 'zoominfo.com', 'crunchbase.com'];
const isExcluded = (d) => EXCLUDED.some((x) => d === x || d.endsWith('.' + x));

/** url -> { domain, website } for a company homepage, or null if it is not a usable company site. */
function toLead(url) {
  try {
    const raw = String(url || '').trim();
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
    if (!/^https?:$/.test(u.protocol)) return null;
    const domain = u.hostname.toLowerCase().replace(/^www\./, '');
    if (!domain.includes('.') || isExcluded(domain)) return null;
    return { domain, website: u.origin };
  } catch (_) { return null; }
}

module.exports = { toLead, isExcluded };
