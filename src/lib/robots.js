'use strict';
const { safeFetch } = require('./safeFetch');

const cache = new Map(); // origin -> { allow: [], disallow: [] }

function parse(text) {
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([a-zA-Z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const field = m[1].toLowerCase();
    const value = m[2].trim();
    if (field === 'user-agent') {
      if (!current || !lastWasAgent) { current = { agents: [], allow: [], disallow: [] }; groups.push(current); }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (current && (field === 'allow' || field === 'disallow')) {
      if (value) current[field].push(value);
      lastWasAgent = false;
    } else {
      lastWasAgent = false;
    }
  }
  const mine = groups.find((g) => g.agents.includes('leadsgenbot')) || groups.find((g) => g.agents.includes('*'));
  return mine ? { allow: mine.allow, disallow: mine.disallow } : { allow: [], disallow: [] };
}

function toRegex(pattern) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp('^' + (escaped.endsWith('\\$') ? escaped.slice(0, -2) + '$' : escaped));
}

function pathAllowed(rules, path) {
  let best = { len: -1, allow: true };
  for (const p of rules.disallow) if (toRegex(p).test(path) && p.length > best.len) best = { len: p.length, allow: false };
  for (const p of rules.allow) if (toRegex(p).test(path) && p.length >= best.len) best = { len: p.length, allow: true };
  return best.allow;
}

async function isAllowed(url) {
  const u = new URL(url);
  const origin = u.origin;
  if (!cache.has(origin)) {
    let rules = { allow: [], disallow: [] };
    try {
      const r = await safeFetch(origin + '/robots.txt', { timeoutMs: 6000, maxBytes: 200000 });
      if (r.ok) rules = parse(r.text);
    } catch (_) { /* no robots.txt reachable: allowed */ }
    cache.set(origin, rules);
  }
  return pathAllowed(cache.get(origin), u.pathname + u.search);
}

module.exports = { isAllowed, parse, pathAllowed };
