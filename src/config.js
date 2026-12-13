'use strict';
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const bool = (v, d) => (v === undefined || v === '' ? d : String(v).toLowerCase() !== 'false');
const int = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };

// Read at call time so tests (and .env edits before start) are always respected.
function cfg() {
  const e = process.env;
  return {
    port: int(e.PORT, 4000),
    host: e.HOST || '127.0.0.1',
    n8nApiKey: (e.N8N_API_KEY || '').trim(),
    n8nWebhookUrl: (e.N8N_WEBHOOK_URL || '').trim(),
    appPassword: (e.APP_PASSWORD || '').trim(),
    databaseUrl: e.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/leads_gen',
    braveKey: (e.BRAVE_SEARCH_API_KEY || '').trim(),
    braveBase: e.BRAVE_BASE_URL || 'https://api.search.brave.com',
    placesKey: (e.GOOGLE_PLACES_API_KEY || '').trim(),
    placesBase: e.PLACES_BASE_URL || 'https://places.googleapis.com',
    placesPhone: bool(e.PLACES_INCLUDE_PHONE, true),
    geminiKey: (e.GEMINI_API_KEY || '').trim(),
    geminiModel: e.GEMINI_MODEL || 'gemini-3.5-flash',
    geminiBase: e.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com',
    ollamaModel: (e.OLLAMA_MODEL || '').trim(),
    ollamaUrl: (e.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, ''),
    hunterKey: (e.HUNTER_API_KEY || '').trim(),
    hunterBase: e.HUNTER_BASE_URL || 'https://api.hunter.io',
    smtpHost: e.SMTP_HOST || 'smtp.gmail.com',
    smtpPort: int(e.SMTP_PORT, 465),
    smtpUser: (e.SMTP_USER || '').trim(),
    smtpPass: (e.SMTP_PASS || '').trim(),
    fromName: (e.FROM_NAME || '').trim(),
    sendMode: String(e.SEND_MODE || 'simulation').toLowerCase() === 'live' ? 'live' : 'simulation',
    publicBaseUrl: (e.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, ''),
    dailyLimit: int(e.DAILY_SEND_LIMIT, 20),
    skipCountries: (e.SKIP_COUNTRIES === undefined ? 'CA,DE' : e.SKIP_COUNTRIES).split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
    maxLeads: int(e.MAX_LEADS_PER_SEARCH, 40),
    crawlDelayMs: int(e.CRAWL_DELAY_MS, 1500),
    allowPrivateFetch: e.ALLOW_PRIVATE_FETCH === '1'
  };
}

module.exports = { cfg };
