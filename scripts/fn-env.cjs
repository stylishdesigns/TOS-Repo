#!/usr/bin/env node
// Batch 186: writes functions/.env from the Netlify build environment for the
// gated Cloud Functions deploy. Only names in the whitelist are copied, and
// the service account is never included (Cloud Functions uses Application
// Default Credentials instead).
const fs = require('fs');
const KEYS = ['APP_URL','CAPTCHA_SECRET','CLOUDINARY_API_KEY','CLOUDINARY_API_SECRET','CLOUDINARY_CLOUD_NAME','CLOUDINARY_UPLOAD_PRESET','EMAIL_FROM','EXCELLENT_API_KEY','FIREBASE_RTDB_REGION','FIREBASE_RTDB_URL','FO_DB_PROXY_KEY_SHA256','INTERNAL_API_SECRET','MOCK_PAPER_SECRET','RESEND_API_KEY','SUPER_ADMIN_EMAILS','TOS_ADMIN_EMAILS','TOS_BOOTSTRAP_EMAILS','WEB_PUSH_CONTACT','WEB_PUSH_PRIVATE_KEY','ZEPTOMAIL_AGENT_ALIAS','ZEPTOMAIL_API','ZEPTOMAIL_BOUNCE','ZEPTOMAIL_FEE_REMINDER_TEMPLATE_KEY','ZEPTOMAIL_HOST','ZEPTOMAIL_TEST_TRIGGER'];
const lines = [];
for (const k of KEYS) {
  const v = process.env[k];
  if (v !== undefined && v !== '') lines.push(k + '=' + v);
}
if (!lines.some((l) => l.startsWith('APP_URL='))) lines.push('APP_URL=https://tutorialos.com');
fs.writeFileSync('functions/.env', lines.join('\n') + '\n');
const missing = KEYS.filter((k) => process.env[k] === undefined || process.env[k] === '');
console.log('[fn-env] wrote ' + lines.length + ' vars; missing from build env: ' + (missing.join(', ') || 'none'));
