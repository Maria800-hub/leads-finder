'use strict';
const fs = require('fs');
const path = require('path');
const { Pool, Client } = require('pg');
const { cfg } = require('./config');

let pool = null;
function getPool() {
  if (!pool) {
    pool = new Pool({
      connectionString: cfg().databaseUrl,
      max: process.env.VERCEL ? 3 : 10,
      idleTimeoutMillis: 10000
    });
  }
  return pool;
}
const query = (text, params) => getPool().query(text, params);

/** Creates the database if it does not exist, then creates the tables. Safe to run every start. */
async function migrate() {
  const url = new URL(cfg().databaseUrl);
  const dbName = decodeURIComponent(url.pathname.replace(/^\//, ''));
  try {
    await getPool().query('SELECT 1');
  } catch (err) {
    if (err.code !== '3D000') throw err; // 3D000 = database does not exist
    await close();
    const admin = new URL(cfg().databaseUrl);
    admin.pathname = '/postgres';
    const client = new Client({ connectionString: admin.toString() });
    await client.connect();
    try {
      await client.query(`CREATE DATABASE "${dbName.replace(/"/g, '')}"`);
    } finally {
      await client.end();
    }
  }
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await getPool().query(sql);
}

async function getSetting(key, fallback = '') {
  const r = await query('SELECT value FROM settings WHERE key = $1', [key]);
  return r.rows.length ? r.rows[0].value : fallback;
}
async function setSetting(key, value) {
  await query(
    'INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
    [key, String(value ?? '')]
  );
}
async function close() {
  if (pool) { const p = pool; pool = null; await p.end(); }
}

module.exports = { getPool, query, migrate, getSetting, setSetting, close };
