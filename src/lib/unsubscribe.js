'use strict';
/** Opt-out: signed links, email footer, List-Unsubscribe headers, and saving the opt-out. */
const crypto = require('crypto');
const { cfg } = require('../config');
const db = require('../db');

const FREE_MAIL = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'live.com', 'icloud.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'mail.com']);
const normalizeEmail = (e) => String(e || '').trim().toLowerCase();

let secretCache = null;
async function getSecret() {
  if (secretCache) return secretCache;
  let s = await db.getSetting('unsubscribe_secret', '');
  if (!s) { s = crypto.randomBytes(32).toString('hex'); await db.setSetting('unsubscribe_secret', s); }
  return (secretCache = s);
}
async function sign(email) {
  return crypto.createHmac('sha256', await getSecret()).update('unsub:' + normalizeEmail(email)).digest('base64url');
}
async function verify(email, token) {
  if (!token) return false;
  const a = Buffer.from(await sign(email));
  const b = Buffer.from(String(token));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function publicBase() {
  const c = cfg();
  return c.publicBaseUrl || `http://localhost:${c.port}`;
}
const isPublicHttps = () => /^https:\/\/(?!localhost|127\.)/i.test(cfg().publicBaseUrl);

/** Footer text/html and extra headers for one email. */
async function compliance(to, fromEmail, profile) {
  const url = `${publicBase()}/unsubscribe?e=${encodeURIComponent(normalizeEmail(to))}&t=${await sign(to)}`;
  const address = (profile.address || '').trim();
  const text = `\n\n--\nTo stop receiving emails from us, unsubscribe here: ${url}${address ? '\n' + address : ''}`;
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/\r?\n/g, '<br/>');
  const html = `<hr/><p style="font-size:12px;color:#666">To stop receiving emails from us, <a href="${url}">unsubscribe here</a>.${address ? '<br/>' + esc(address) : ''}</p>`;
  const headers = { 'List-Unsubscribe': `<${url}>${fromEmail ? `, <mailto:${fromEmail}?subject=unsubscribe>` : ''}` };
  if (isPublicHttps()) headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  return { text, html, headers, url };
}

/** Saves an opt-out. Company domains are blocked too; free-mail domains never are. */
async function applyUnsubscribe(rawEmail, source = 'unsubscribe link') {
  const email = normalizeEmail(rawEmail);
  if (!email.includes('@')) throw new Error('Invalid email address');
  const domain = email.split('@')[1];
  const domainToStore = FREE_MAIL.has(domain) ? null : domain;
  await db.query(
    `INSERT INTO suppression (email, domain, reason, notes) VALUES ($1, $2, 'UNSUBSCRIBE', $3)
     ON CONFLICT (email) DO UPDATE SET reason = 'UNSUBSCRIBE', notes = EXCLUDED.notes, created_at = now()`,
    [email, domainToStore, `Opt-out via ${source} on ${new Date().toISOString().slice(0, 10)}`]
  );
  return { email, domain: domainToStore };
}

async function isSuppressed(email, domain) {
  const r = await db.query('SELECT reason FROM suppression WHERE email = $1 OR ($2::text IS NOT NULL AND domain = $2) LIMIT 1', [normalizeEmail(email), domain || null]);
  return r.rows[0]?.reason || null;
}

module.exports = { FREE_MAIL, normalizeEmail, verify, compliance, applyUnsubscribe, isSuppressed, isPublicHttps };
