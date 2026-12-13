'use strict';
const { createApp } = require('../src/server');
const db = require('../src/db');

let app = null;
let readyPromise = null;

async function ensureReady() {
  if (!readyPromise) {
    readyPromise = db.migrate().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  await readyPromise;
}

module.exports = async (req, res) => {
  await ensureReady();
  if (!app) app = createApp();
  return app(req, res);
};
