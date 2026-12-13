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

// ----- password hashing & signed cookie sessions -----
let sessionSecret = null;
async function secret() {
  if (sessionSecret) return sessionSecret;
  let s = await db.getSetting('session_secret', '');
  if (!s) { s = crypto.randomBytes(32).toString('hex'); await db.setSetting('session_secret', s); }
  return (sessionSecret = s);
}
const sign = async (v) => crypto.createHmac('sha256', await secret()).update(v).digest('hex');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
const DUMMY_HASH = hashPassword('dummy-timing-guard-password');

function verifyPassword(password, stored) {
  const parts = String(stored || '').split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function makeSession(userId = 0) {
  const exp = String(Date.now() + 7 * 24 * 3600 * 1000);
  const uid = String(Number(userId) || 0);
  return `${exp}.${uid}.${await sign(`session:${exp}:${uid}`)}`;
}
async function readSession(cookieHeader) {
  const m = /(?:^|;\s*)lg_session=([^;]+)/.exec(cookieHeader || '');
  if (!m) return null;
  const parts = decodeURIComponent(m[1]).split('.');
  if (parts.length === 2) {
    const [exp, sig] = parts;
    if (!exp || !sig || Number(exp) < Date.now()) return null;
    const a = Buffer.from(await sign('session:' + exp));
    const b = Buffer.from(sig);
    return a.length === b.length && crypto.timingSafeEqual(a, b) ? { userId: 0 } : null;
  }
  if (parts.length === 3) {
    const [exp, uid, sig] = parts;
    if (!exp || !uid || !sig || Number(exp) < Date.now()) return null;
    const a = Buffer.from(await sign(`session:${exp}:${uid}`));
    const b = Buffer.from(sig);
    return a.length === b.length && crypto.timingSafeEqual(a, b) ? { userId: parseInt(uid, 10) || 0 } : null;
  }
  return null;
}
async function activeUser(cookieHeader) {
  const sess = await readSession(cookieHeader);
  if (!sess) return null;
  if (!sess.userId) return { id: 0, name: '', email: '' };
  const r = await db.query('SELECT id, name, email FROM users WHERE id = $1', [sess.userId]);
  return r.rows[0] || null;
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
const signupCounts = new Map();
function checkLimit(map, ip, max) {
  const rec = map.get(ip);
  if (!rec) return true;
  if (Date.now() - rec.firstAt > LOGIN_WINDOW_MS) { map.delete(ip); return true; }
  return rec.count < max;
}
function noteHit(map, ip) {
  const now = Date.now();
  const rec = map.get(ip);
  if (!rec || now - rec.firstAt > LOGIN_WINDOW_MS) map.set(ip, { count: 1, firstAt: now });
  else rec.count += 1;
}
const checkLoginLimit = (ip) => checkLimit(loginFailures, ip, LOGIN_MAX_FAILS);
const noteLoginFail = (ip) => noteHit(loginFailures, ip);

function setSessionCookie(req, res, token) {
  const sec = isHttps(req) ? '; Secure' : '';
  res.setHeader('Set-Cookie', `lg_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${sec}`);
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
      const authRequired = Boolean(c.appPassword || process.env.VERCEL);
      if (!authRequired && !isLocalHost(req) && !viaKey) {
        return res.status(403).send(page('Not available', '<p>Set APP_PASSWORD in .env to use this app from another address.</p>'));
      }
      if (req.path === '/api/session' || req.path === '/api/login' || req.path === '/api/signup' || req.path === '/api/logout') return next();
      if (authRequired && req.path.startsWith('/api/') && !viaKey && !(await activeUser(req.headers.cookie))) {
        return res.status(401).json({ success: false, message: 'Please log in.' });
      }
      next();
    } catch (err) { next(err); }
  });

  app.get('/api/session', async (req, res) => {
    const required = Boolean(cfg().appPassword || process.env.VERCEL);
    const user = required ? await activeUser(req.headers.cookie) : null;
    res.json({
      success: true,
      auth_required: required,
      authenticated: required ? Boolean(user) : true,
      user: user && user.id ? user : null
    });
  });
  app.post('/api/signup', async (req, res, next) => {
    try {
      const ip = req.ip || 'unknown';
      if (!checkLimit(signupCounts, ip, LOGIN_MAX_FAILS)) return res.status(429).json({ success: false, message: 'Too many sign-up attempts. Please wait a few minutes.' });
      noteHit(signupCounts, ip);
      const name = String(req.body?.name || '').trim().slice(0, 100);
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      if (!name) return res.status(400).json({ success: false, message: 'Please enter your name.' });
      if (!EMAIL_RE.test(email) || email.length > 254) return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
      if (password.length < 8) return res.status(400).json({ success: false, message: 'Password must be at least 8 characters.' });
      if (password.length > 128) return res.status(400).json({ success: false, message: 'Password is too long.' });
      const hash = hashPassword(password);
      const r = await db.query(
        'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING RETURNING id, name, email',
        [name, email, hash]
      );
      if (!r.rows.length) return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
      const user = r.rows[0];
      setSessionCookie(req, res, await makeSession(user.id));
      res.status(201).json({ success: true, user });
    } catch (err) { next(err); }
  });
  app.post('/api/login', async (req, res, next) => {
    try {
      const ip = req.ip || 'unknown';
      if (!checkLoginLimit(ip)) return res.status(429).json({ success: false, message: 'Too many login attempts. Please wait a few minutes.' });
      const email = String(req.body?.email || '').trim().toLowerCase();
      const given = String(req.body?.password || '');
      if (email) {
        if (!given || given.length > 128) {
          noteLoginFail(ip);
          return res.status(401).json({ success: false, message: 'Invalid email or password.' });
        }
        const r = await db.query('SELECT id, name, email, password_hash FROM users WHERE email = $1', [email]);
        const row = r.rows[0];
        const ok = row ? verifyPassword(given, row.password_hash) : (verifyPassword(given, DUMMY_HASH) && false);
        if (!ok) {
          noteLoginFail(ip);
          return res.status(401).json({ success: false, message: 'Invalid email or password.' });
        }
        loginFailures.delete(ip);
        const user = { id: row.id, name: row.name, email: row.email };
        setSessionCookie(req, res, await makeSession(user.id));
        return res.json({ success: true, user });
      }
      const pw = cfg().appPassword;
      const a = Buffer.from(crypto.createHash('sha256').update(given).digest('hex'));
      const b = Buffer.from(crypto.createHash('sha256').update(pw).digest('hex'));
      if (!pw || !crypto.timingSafeEqual(a, b)) {
        noteLoginFail(ip);
        return res.status(401).json({ success: false, message: 'Wrong password.' });
      }
      loginFailures.delete(ip);
      setSessionCookie(req, res, await makeSession(0));
      res.json({ success: true, user: null });
    } catch (err) { next(err); }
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
