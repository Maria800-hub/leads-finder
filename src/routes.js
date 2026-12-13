'use strict';
const express = require('express');
const { cfg } = require('./config');
const db = require('./db');
const llm = require('./lib/llm');
const brave = require('./lib/brave');
const places = require('./lib/places');
const mailer = require('./lib/mailer');
const unsub = require('./lib/unsubscribe');
const { listRegions } = require('./lib/regions');
const { generateDraft } = require('./lib/drafts');
const { describeSources, startSearch } = require('./pipeline');
const shipments = require('./lib/shipments');
const hunter = require('./lib/hunter');
const events = require('./lib/events');

const router = express.Router();
const wrap = (fn) => (req, res) => fn(req, res).catch((err) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ success: false, message: status < 500 ? err.message : 'Internal server error' });
});
const bad = (message, status = 400) => Object.assign(new Error(message), { status });

// ---------- profile and status ----------
const PROFILE_KEYS = ['business_name', 'offer', 'sender_name', 'address'];
async function getProfile() {
  const p = {};
  for (const k of PROFILE_KEYS) p[k] = await db.getSetting('profile.' + k, '');
  return p;
}

async function sentToday() {
  const r = await db.query(`SELECT count(*)::int AS n FROM drafts WHERE status = 'SENT' AND sent_at >= date_trunc('day', now())`);
  return r.rows[0].n;
}

function liveBlockers(profile) {
  const c = cfg();
  const out = [];
  if (!mailer.smtpConfigured()) out.push('Sender mailbox is not configured');
  if (!unsub.isPublicHttps()) out.push('Public https address is not configured');
  if (!profile.address) out.push('Add your postal address under Your business');
  if (!profile.business_name) out.push('Add your business name under Your business');
  return c.sendMode === 'live' ? out : out; // listed in both modes so the user sees what live needs
}

router.get('/meta', wrap(async (req, res) => {
  const c = cfg();
  const profile = await getProfile();
  res.json({
    success: true,
    regions: listRegions(),
    sources: await describeSources(),
    shipments: await shipments.summary(),
    profile,
    keys: {
      brave: brave.isConfigured(), places: places.isConfigured(), hunter: hunter.isConfigured(), ai: llm.provider(),
      smtp: mailer.smtpConfigured(), public_https: unsub.isPublicHttps()
    },
    send: {
      mode: c.sendMode, daily_limit: c.dailyLimit, sent_today: await sentToday(),
      from_email: c.smtpUser || null, skip_countries: c.skipCountries, live_requirements: liveBlockers(profile)
    }
  });
}));

router.put('/profile', wrap(async (req, res) => {
  const b = req.body || {};
  for (const k of PROFILE_KEYS) if (typeof b[k] === 'string') await db.setSetting('profile.' + k, b[k].trim().slice(0, 500));
  res.json({ success: true, profile: await getProfile() });
}));

// ---------- searches ----------
router.post('/searches', wrap(async (req, res) => {
  const { category, region, sources, trade_show_urls: tradeShowUrls } = req.body || {};
  const id = await startSearch({ category, regionId: region, sourceIds: sources, tradeShowUrls });
  res.json({ success: true, id });
}));

router.get('/searches', wrap(async (req, res) => {
  const r = await db.query(`SELECT id, category, region_label, status, counts, created_at FROM searches ORDER BY id DESC LIMIT 40`);
  res.json({ success: true, searches: r.rows });
}));

router.get('/searches/latest', wrap(async (req, res) => {
  const r = await db.query('SELECT * FROM searches ORDER BY id DESC LIMIT 1');
  res.json({ success: true, search: r.rows[0] || null });
}));

router.get('/searches/:id', wrap(async (req, res) => {
  const r = await db.query('SELECT * FROM searches WHERE id = $1', [parseInt(req.params.id, 10) || 0]);
  if (!r.rows.length) throw bad('Search not found', 404);
  res.json({ success: true, search: r.rows[0] });
}));

// ---------- leads ----------
const BASE_COLS = `l.id, l.search_id, l.domain, l.company_name, l.website_url, l.country_code, l.country_name, l.email, l.email_mx_ok,
  l.phone, l.local_language, l.description_en, l.email_source, l.status, l.created_at`;

// q.search_id: a search id or "latest" -> only that search's leads (with that search's own score).
// No search_id -> every lead ever found.
async function queryLeads(q) {
  const params = [];
  const where = [`l.status IN ('READY', 'CONTACTED')`];
  let cols; let from;
  if (q.search_id) {
    const sid = q.search_id === 'latest' ? (await db.query('SELECT max(id) AS id FROM searches')).rows[0].id : parseInt(q.search_id, 10);
    if (!sid) return [];
    params.push(sid);
    from = 'search_leads sl JOIN leads l ON l.id = sl.lead_id';
    cols = `${BASE_COLS}, sl.found_via AS found_via, COALESCE(sl.score, l.score) AS score, COALESCE(sl.score_reason, l.score_reason) AS score_reason`;
    where.push(`sl.search_id = $1`);
    if (q.source) { params.push(JSON.stringify([q.source])); where.push(`sl.found_via @> $${params.length}::jsonb`); }
  } else {
    from = 'leads l';
    cols = `${BASE_COLS}, l.found_via, l.score, l.score_reason`;
    if (q.source) { params.push(JSON.stringify([q.source])); where.push(`l.found_via @> $${params.length}::jsonb`); }
  }
  const r = await db.query(`SELECT ${cols} FROM ${from} WHERE ${where.join(' AND ')} ORDER BY score DESC NULLS LAST, l.id DESC LIMIT 500`, params);
  return r.rows;
}

router.get('/leads', wrap(async (req, res) => {
  const rows = await queryLeads(req.query);
  const skip = cfg().skipCountries;
  res.json({ success: true, leads: rows.map((l) => ({ ...l, region_blocked: skip.includes(l.country_code) })) });
}));

router.get('/leads.csv', wrap(async (req, res) => {
  const rows = await queryLeads(req.query);
  const esc = (v) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const header = ['Company', 'Website', 'Country', 'Email', 'Phone', 'Found via', 'Fit score', 'Why', 'What they do'];
  const lines = rows.map((l) => [l.company_name, l.website_url, l.country_name, l.email, l.phone, (l.found_via || []).join(' + '), l.score, l.score_reason, l.description_en].map(esc).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="leads.csv"');
  res.send('\ufeff' + [header.join(','), ...lines].join('\r\n'));
}));

// ---------- drafts ----------
async function loadDraftRows(whereSql = `d.status IN ('PENDING', 'SENDING', 'SENT', 'FAILED')`, params = []) {
  const r = await db.query(
    `SELECT d.*, l.company_name, l.domain, l.country_code, l.country_name, l.score, l.description_en
       FROM drafts d JOIN leads l ON l.id = d.lead_id WHERE ${whereSql} ORDER BY d.id DESC LIMIT 200`, params);
  const c = cfg();
  const used = await sentToday();
  const out = [];
  for (const d of r.rows) {
    const suppressed = await unsub.isSuppressed(d.to_email, d.domain);
    out.push({
      ...d,
      checks: {
        footer_included: true,
        not_suppressed: !suppressed,
        suppressed_reason: suppressed,
        region_allowed: !c.skipCountries.includes(d.country_code),
        quota_left: Math.max(0, c.dailyLimit - used)
      }
    });
  }
  return out;
}

router.get('/drafts', wrap(async (req, res) => {
  res.json({ success: true, drafts: await loadDraftRows() });
}));

router.post('/drafts', wrap(async (req, res) => {
  const ids = (Array.isArray(req.body?.lead_ids) ? req.body.lead_ids : []).map((n) => parseInt(n, 10)).filter(Boolean).slice(0, 25);
  if (!ids.length) throw bad('Select at least one lead.');
  const profile = await getProfile();
  if (!profile.business_name || !profile.offer) throw bad('Fill in "Your business" (name and what you sell) on the Data sources page first.');
  const c = cfg();
  const sid = parseInt(req.body?.search_id, 10) || 0;
  const leads = (await db.query(
    `SELECT l.*, COALESCE(sl.score_reason, l.score_reason) AS score_reason FROM leads l
       LEFT JOIN search_leads sl ON sl.lead_id = l.id AND sl.search_id = $2 WHERE l.id = ANY($1::int[])`, [ids, sid])).rows;
  const search = await db.query('SELECT category FROM searches ORDER BY id DESC LIMIT 1');
  const skipped = [];
  const todo = [];
  for (const l of leads) {
    const open = await db.query(`SELECT 1 FROM drafts WHERE lead_id = $1 AND status IN ('PENDING','SENDING')`, [l.id]);
    let reason = null;
    if (l.status === 'CONTACTED') reason = 'Already contacted';
    else if (!l.email) reason = 'No email address found';
    else if (c.skipCountries.includes(l.country_code)) reason = `Outreach to ${l.country_name} is skipped by the region rule`;
    else if (await unsub.isSuppressed(l.email, l.domain)) reason = 'On the suppression list';
    else if (open.rows.length) reason = 'A draft is already waiting';
    if (reason) skipped.push({ lead_id: l.id, company: l.company_name, reason }); else todo.push(l);
  }
  const created = [];
  let idx = 0;
  const category = (await db.query('SELECT category FROM searches WHERE id = $1', [sid || todo[0]?.search_id || 0])).rows[0]?.category || search.rows[0]?.category || profile.offer;
  await Promise.all(Array.from({ length: Math.min(3, todo.length) }, async () => {
    while (idx < todo.length) {
      const l = todo[idx++];
      const d = await generateDraft({ profile, lead: l, category });
      const ins = await db.query(
        `INSERT INTO drafts (lead_id, to_email, subject_en, body_en, subject_local, body_local, local_language)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id`,
        [l.id, l.email, d.subject_en, d.body_en, d.subject_local, d.body_local, d.local_language]);
      if (ins.rows.length) created.push(ins.rows[0].id); else skipped.push({ lead_id: l.id, company: l.company_name, reason: 'A draft is already waiting' });
    }
  }));
  res.json({ success: true, created: created.length, skipped });
}));

router.put('/drafts/:id', wrap(async (req, res) => {
  const b = req.body || {};
  const r = await db.query(
    `UPDATE drafts SET subject_en = COALESCE($2, subject_en), body_en = COALESCE($3, body_en),
       subject_local = COALESCE($4, subject_local), body_local = COALESCE($5, body_local)
     WHERE id = $1 AND status = 'PENDING' RETURNING id`,
    [parseInt(req.params.id, 10) || 0, b.subject_en ?? null, b.body_en ?? null, b.subject_local ?? null, b.body_local ?? null]);
  if (!r.rows.length) throw bad('Draft not found or already handled', 404);
  res.json({ success: true });
}));

router.post('/drafts/:id/skip', wrap(async (req, res) => {
  const r = await db.query(`UPDATE drafts SET status = 'SKIPPED' WHERE id = $1 AND status = 'PENDING' RETURNING id`, [parseInt(req.params.id, 10) || 0]);
  if (!r.rows.length) throw bad('Draft not found or already handled', 404);
  res.json({ success: true });
}));

const escHtml = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

router.post('/drafts/:id/send', wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  const language = req.body?.language === 'local' ? 'local' : 'en';
  const c = cfg();
  // Claim the draft so a double click cannot send twice
  const claim = await db.query(`UPDATE drafts SET status = 'SENDING', error = NULL WHERE id = $1 AND status = 'PENDING' RETURNING *`, [id]);
  if (!claim.rows.length) throw bad('This draft was already handled.', 409);
  const d = claim.rows[0];
  const release = async (message) => {
    await db.query(`UPDATE drafts SET status = 'PENDING', error = $2 WHERE id = $1`, [id, message]);
    throw bad(message);
  };
  try {
    const lead = (await db.query('SELECT * FROM leads WHERE id = $1', [d.lead_id])).rows[0];
    const profile = await getProfile();
    if (language === 'local' && !d.body_local) return await release('There is no local-language version of this draft.');
    if (c.skipCountries.includes(lead.country_code)) return await release(`Outreach to ${lead.country_name} is skipped by the region rule.`);
    const sup = await unsub.isSuppressed(d.to_email, lead.domain);
    if (sup) return await release(`Blocked: recipient is on the suppression list (${sup}).`);
    if ((await sentToday()) >= c.dailyLimit) return await release(`Daily limit of ${c.dailyLimit} emails reached.`);
    if (c.sendMode === 'live') {
      const missing = liveBlockers(profile);
      if (missing.length) return await release('Live sending is not ready: ' + missing.join('; ') + '.');
    }

    const subject = language === 'local' ? d.subject_local : d.subject_en;
    const body = language === 'local' ? d.body_local : d.body_en;
    const comp = await unsub.compliance(d.to_email, c.smtpUser, profile);
    const text = body + comp.text;
    const html = '<p>' + escHtml(body).replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br/>') + '</p>' + comp.html;

    let simulated = c.sendMode !== 'live';
    if (!simulated) {
      try {
        await mailer.sendMail({ to: d.to_email, subject, text, html, headers: comp.headers, fromName: profile.sender_name || profile.business_name });
      } catch (err) {
        return await release('The mail server refused the email: ' + err.message.slice(0, 160));
      }
    }
    await db.query(`UPDATE drafts SET status = 'SENT', sent_at = now(), sent_language = $2, simulated = $3 WHERE id = $1`, [id, language, simulated]);
    if (!simulated) await db.query(`UPDATE leads SET status = 'CONTACTED' WHERE id = $1`, [lead.id]);
    events.emit('draft.sent', { draft_id: id, company: lead.company_name, to: d.to_email, country: lead.country_name, language, simulated });
    res.json({ success: true, simulated });
  } catch (err) {
    if (err.status) throw err;
    await db.query(`UPDATE drafts SET status = 'PENDING', error = $2 WHERE id = $1`, [id, err.message.slice(0, 200)]);
    throw err;
  }
}));

// ---------- shipment data import ----------
router.get('/shipments', wrap(async (req, res) => {
  res.json({ success: true, ...(await shipments.summary()) });
}));

router.post('/shipments/import', wrap(async (req, res) => {
  const csv = String(req.body?.csv || '');
  if (!csv.trim()) throw bad('The file is empty.');
  if (csv.length > 3000000) throw bad('The file is too large (limit about 3 MB).');
  const imported = await shipments.importCsv(csv);
  res.json({ success: true, imported, ...(await shipments.summary()) });
}));

router.delete('/shipments', wrap(async (req, res) => {
  await shipments.clearAll();
  res.json({ success: true });
}));

// ---------- suppression ----------
router.get('/suppression', wrap(async (req, res) => {
  const r = await db.query('SELECT id, email, domain, reason, notes, created_at FROM suppression ORDER BY created_at DESC LIMIT 500');
  res.json({ success: true, records: r.rows });
}));

router.post('/suppression', wrap(async (req, res) => {
  const b = req.body || {};
  const email = unsub.normalizeEmail(b.email);
  let domain = String(b.domain || '').trim().toLowerCase().replace(/^www\./, '');
  const reasons = ['UNSUBSCRIBE', 'MANUAL_EXCLUSION', 'BOUNCE', 'SPAM_COMPLAINT', 'COMPETITOR'];
  const reason = reasons.includes(b.reason) ? b.reason : 'MANUAL_EXCLUSION';
  if (!email && !domain) throw bad('Enter an email address or a domain.');
  if (email && !email.includes('@')) throw bad('That does not look like an email address.');
  if (!domain && email) { const d = email.split('@')[1]; domain = unsub.FREE_MAIL.has(d) ? '' : d; }
  const notes = String(b.notes || 'Added by you').slice(0, 300);
  const r = email
    ? await db.query(`INSERT INTO suppression (email, domain, reason, notes) VALUES ($1,$2,$3,$4)
        ON CONFLICT (email) DO UPDATE SET reason = EXCLUDED.reason, notes = EXCLUDED.notes RETURNING id`, [email, domain || null, reason, notes])
    : await db.query(`INSERT INTO suppression (email, domain, reason, notes) VALUES (NULL,$1,$2,$3) RETURNING id`, [domain, reason, notes]);
  res.json({ success: true, id: r.rows[0].id });
}));

router.delete('/suppression/:id', wrap(async (req, res) => {
  await db.query('DELETE FROM suppression WHERE id = $1', [parseInt(req.params.id, 10) || 0]);
  res.json({ success: true });
}));

module.exports = { router, getProfile };
