'use strict';
/**
 * Tells n8n (or any tool) that something happened, by posting JSON to N8N_WEBHOOK_URL.
 * Fire and forget: it never slows down or breaks the app if n8n is off.
 * Events: search.finished, draft.sent, unsubscribe.received
 */
const { cfg } = require('../config');

let vercelWaitUntil = null;
try { ({ waitUntil: vercelWaitUntil } = require('@vercel/functions')); } catch (_) {}

function emit(event, data = {}) {
  const c = cfg();
  if (!c.n8nWebhookUrl) return Promise.resolve();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5000);
  const p = fetch(c.n8nWebhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(c.n8nApiKey ? { 'X-Api-Key': c.n8nApiKey } : {}) },
    body: JSON.stringify({ event, at: new Date().toISOString(), ...data }),
    signal: ctl.signal
  }).catch(() => { /* n8n is not reachable: ignore */ }).finally(() => clearTimeout(timer));
  if (process.env.VERCEL && typeof vercelWaitUntil === 'function') vercelWaitUntil(p);
  return p;
}

module.exports = { emit };
