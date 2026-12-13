'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const { cfg } = require('./config');
const db = require('./db');
const unsub = require('./lib/unsubscribe');
const { router } = require('./routes');
const { recoverStuck } = require('./pipeline');
const events = require('./lib/events');

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const page = (title, body) => '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) +
  '</title></head><body style="font-family:system-ui,sans-serif;max-width:480px;margin:64px auto;padding:0 20px;color:#1E2B28"><h1 style="font-size:22px">' + esc(title) + '</h1>' + body + '</body></html>';

// ----- simple password login (only when APP_PASSWORD is set) -----
let sessionSecret = null;
async function secret() {
  if (sessionSecret) return sessionSecret;
  let s = await db.getSetting('session_secret', '');
  if (!s) { s = crypto.randomBytes(32).toString('hex'); await db.setSetting('session_secret', s); }
  return (sessionSecret = s);
}
const sign = async (v) => crypto.createHmac('sha256', await secret()).update(v).digest('hex');
async function makeSession() {
  const exp = String(Date.now() + 7 * 24 * 3600 * 1000);
  return `${exp}.${await sign('session:' + exp)}`;
}
async function validSession(cookieHeader) {
  const m = /(?:^|;\s*)lg_session=([^;]+)/.exec(cookieHeader || '');
  if (!m) return false;
  const [exp, sig] = decodeURIComponent(m[1]).split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const a = Buffer.from(await sign('session:' + exp));
  const b = Buffer.from(sig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
// n8n (or another tool) can call the API with the header  X-Api-Key: <N8N_API_KEY>  instead of logging in.
function apiKeyOk(req) {
  const key = cfg().n8nApiKey;
  const given = String(req.headers['x-api-key'] || '');
  if (key.length < 16 || !given) return false;
  const a = Buffer.from(crypto.createHash('sha256').update(given).digest('hex'));
  const b = Buffer.from(crypto.createHash('sha256').update(key).digest('hex'));
  return crypto.timingSafeEqual(a, b);
}
const isLocalHost = (req) => !process.env.VERCEL && /^(localhost|127\.0\.0\.1|\[::1\])$/i.test((req.headers.host || '').replace(/:\d+$/, ''));
const isHttps = (req) => Boolean(req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https');

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILS = 10;
const loginFailures = new Map();
function checkLoginLimit(ip) {
  const rec = loginFailures.get(ip);
  if (!rec) return true;
  if (Date.now() - rec.firstAt > LOGIN_WINDOW_MS) { loginFailures.delete(ip); return true; }
  return rec.count < LOGIN_MAX_FAILS;
}
function noteLoginFail(ip) {
  const now = Date.now();
  const rec = loginFailures.get(ip);
  if (!rec || now - rec.firstAt > LOGIN_WINDOW_MS) loginFailures.set(ip, { count: 1, firstAt: now });
  else rec.count += 1;
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    if (isHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });

  // Public: unsubscribe (signed links only)
  app.get('/unsubscribe', async (req, res) => {
    const email = unsub.normalizeEmail(req.query.e);
    if (!email || !(await unsub.verify(email, req.query.t))) return res.status(400).send(page('This link is not valid', '<p>The unsubscribe link is invalid or incomplete.</p>'));
    const action = '/unsubscribe?e=' + encodeURIComponent(email) + '&t=' + encodeURIComponent(String(req.query.t));
    res.send(page('Unsubscribe', '<p>Stop all emails to <b>' + esc(email) + '</b>?</p><form method="POST" action="' + esc(action) + '"><button type="submit" style="padding:12px 20px;font-size:15px;border-radius:10px;border:0;background:#2F7D6B;color:#fff">Yes, unsubscribe me</button></form>'));
  });
  app.post('/unsubscribe', async (req, res) => {
    const email = unsub.normalizeEmail(req.query.e);
    if (!email || !(await unsub.verify(email, req.query.t))) return res.status(400).send(page('This link is not valid', '<p>The unsubscribe link is invalid or incomplete.</p>'));
    try {
      await unsub.applyUnsubscribe(email, 'unsubscribe link');
      events.emit('unsubscribe.received', { email });
      res.send(page('You are unsubscribed', '<p>We will not email <b>' + esc(email) + '</b> again.</p>'));
    } catch (_) {
      res.status(500).send(page('Something went wrong', '<p>Please reply to the email with the word "unsubscribe".</p>'));
    }
  });

  // Everything else: protected
  app.use(async (req, res, next) => {
    try {
      const c = cfg();
      const viaKey = apiKeyOk(req);
      if (!c.appPassword && !isLocalHost(req) && !viaKey) {
        return res.status(403).send(page('Not available', '<p>Set APP_PASSWORD in .env to use this app from another address.</p>'));
      }
      if (req.path === '/api/session' || req.path === '/api/login' || req.path === '/api/logout') return next();
      if (c.appPassword && req.path.startsWith('/api/') && !viaKey && !(await validSession(req.headers.cookie))) {
        return res.status(401).json({ success: false, message: 'Please log in.' });
      }
      next();
    } catch (err) { next(err); }
  });

  app.get('/api/session', async (req, res) => {
    const required = Boolean(cfg().appPassword);
    res.json({ success: true, auth_required: required, authenticated: required ? await validSession(req.headers.cookie) : true });
  });
  app.post('/api/login', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkLoginLimit(ip)) return res.status(429).json({ success: false, message: 'Too many login attempts. Please wait a few minutes.' });
    const pw = cfg().appPassword;
    const given = String(req.body?.password || '');
    const a = Buffer.from(crypto.createHash('sha256').update(given).digest('hex'));
    const b = Buffer.from(crypto.createHash('sha256').update(pw).digest('hex'));
    if (!pw || !crypto.timingSafeEqual(a, b)) {
      noteLoginFail(ip);
      return res.status(401).json({ success: false, message: 'Wrong password.' });
    }
    loginFailures.delete(ip);
    const sec = isHttps(req) ? '; Secure' : '';
    res.setHeader('Set-Cookie', `lg_session=${encodeURIComponent(await makeSession())}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${sec}`);
    res.json({ success: true });
  });
  app.post('/api/logout', (req, res) => {
    const sec = isHttps(req) ? '; Secure' : '';
    res.setHeader('Set-Cookie', `lg_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${sec}`);
    res.json({ success: true });
  });

  app.use('/api', router);
  app.use('/api', (req, res) => res.status(404).json({ success: false, message: 'Not found' }));

  const dist = path.join(__dirname, '..', 'web', 'dist');
  if (!process.env.VERCEL && fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
  } else {
    app.get('/', (req, res) => res.send(page('Leads_Gen', '<p>The web app is not built yet. Run <code>npm run build:web</code>.</p>')));
  }
  return app;
}

async function start() {
  await db.migrate();
  await recoverStuck();
  const c = cfg();
  const server = createApp().listen(c.port, c.host, () => {
    console.log(`Leads_Gen is running at http://${c.host === '0.0.0.0' ? 'localhost' : c.host}:${c.port}`);
    console.log(`Send mode: ${c.sendMode}${c.sendMode === 'simulation' ? ' (no real emails are sent)' : ''}`);
  });
  return server;
}

if (require.main === module) {
  start().catch((err) => {
    console.error('Could not start Leads_Gen:', err.message);
    if (/ECONNREFUSED|password authentication/i.test(err.message)) console.error('Check DATABASE_URL in .env and that PostgreSQL is running.');
    process.exit(1);
  });
}

module.exports = { createApp, start };
