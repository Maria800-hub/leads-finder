'use strict';
/**
 * Fetch for crawling arbitrary websites safely:
 * only http/https, public addresses only (no localhost or private networks), redirects re-checked,
 * time limit and size limit.
 */
const dns = require('dns').promises;
const net = require('net');
const { cfg } = require('../config');

const UA = 'LeadsGenBot/1.0 (business research; polite crawler)';

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v === '::1' || v === '::' || /^(?:0+:){7}0*[01]$/.test(v)) return true;
  if (v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb')) return true;
  const mapped = v.match(/^(?:::|(?:0+:)+):?ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIp(mapped[1]);
  const hexMapped = v.match(/^(?:::|(?:0+:)+):?ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMapped) {
    const hi = parseInt(hexMapped[1], 16);
    const lo = parseInt(hexMapped[2], 16);
    return isPrivateIp(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`);
  }
  return false;
}

async function assertPublicHost(hostname) {
  if (cfg().allowPrivateFetch) return;
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Blocked: private address');
    return;
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) throw new Error('Blocked: local hostname');
  const addrs = await dns.lookup(host, { all: true });
  if (!addrs.length) throw new Error('DNS lookup failed');
  for (const a of addrs) if (isPrivateIp(a.address)) throw new Error('Blocked: resolves to a private address');
}

async function readLimited(res, maxBytes) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    chunks.push(value);
    if (total >= maxBytes) { await reader.cancel().catch(() => {}); break; }
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(Buffer.concat(chunks.map((c) => Buffer.from(c))));
}

async function safeFetch(url, { timeoutMs = 10000, maxBytes = 1500000, maxRedirects = 3, headers = {} } = {}) {
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const u = new URL(current);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Unsupported protocol');
    await assertPublicHost(u.hostname);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(current, {
        redirect: 'manual',
        signal: ctl.signal,
        headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5', ...headers }
      });
      if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.get('location')) {
        current = new URL(res.headers.get('location'), current).toString();
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const contentType = res.headers.get('content-type') || '';
      const text = /text\/|xml|json/i.test(contentType) || !contentType ? await readLimited(res, maxBytes) : '';
      return { ok: res.status >= 200 && res.status < 300, status: res.status, url: current, contentType, text };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Too many redirects');
}

module.exports = { safeFetch, isPrivateIp, UA };
