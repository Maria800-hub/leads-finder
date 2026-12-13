'use strict';
const nodemailer = require('nodemailer');
const { cfg } = require('../config');

const smtpConfigured = () => Boolean(cfg().smtpUser && cfg().smtpPass);

const cleanHeader = (v) => String(v || '').replace(/[\r\n]+/g, ' ').trim();

async function sendMail({ to, subject, text, html, headers, fromName }) {
  const c = cfg();
  const transport = nodemailer.createTransport({
    host: c.smtpHost, port: c.smtpPort, secure: c.smtpPort === 465,
    auth: { user: c.smtpUser, pass: c.smtpPass },
    disableFileAccess: true,
    disableUrlAccess: true
  });
  const info = await transport.sendMail({
    from: { name: cleanHeader(fromName || c.fromName || c.smtpUser), address: c.smtpUser },
    to: cleanHeader(to),
    subject: cleanHeader(subject),
    text,
    html,
    headers,
    disableFileAccess: true,
    disableUrlAccess: true
  });
  return { messageId: info.messageId };
}

module.exports = { sendMail, smtpConfigured };
