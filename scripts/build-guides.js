'use strict';
// Build guides.enc: AES-256-GCM encrypted archive of the 20 guide PDFs.
// Safe to commit to the public repo — unreadable without REMBOURSE_SECRET
// (Railway env var only). Secret source: env REMBOURSE_SECRET or local
// file .release-secret.local (NEVER commit that file).
// Usage: node scripts/build-guides.js [pdfDir]  (default ~/workspace/produits-digitaux/pdf)
const fs = require('fs'); const path = require('path'); const crypto = require('crypto'); const zlib = require('zlib'); const os = require('os');
const root = path.join(__dirname, '..');
let secret = String(process.env.REMBOURSE_SECRET || '').trim();
if (!secret) { try { secret = fs.readFileSync(path.join(root, '.release-secret.local'), 'utf8').trim(); } catch {} }
if (secret.length < 32) { console.error('REMBOURSE_SECRET manquant (32+ caractères)'); process.exit(1); }
const pdfDir = process.argv[2] || path.join(os.homedir(), 'workspace/produits-digitaux/pdf');
const { PRODUCT_PDF } = require(path.join(root, 'server.js'));
const files = {};
for (const name of [...new Set(Object.values(PRODUCT_PDF))]) {
  const buf = fs.readFileSync(path.join(pdfDir, name));
  if (buf.subarray(0, 4).toString() !== '%PDF') { console.error('Pas un PDF: ' + name); process.exit(1); }
  files[name] = buf.toString('base64');
}
const key = Buffer.from(crypto.hkdfSync('sha256', secret, 'rembourse', 'guides', 32));
const iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
const data = Buffer.concat([cipher.update(zlib.gzipSync(JSON.stringify({ files }))), cipher.final()]);
fs.writeFileSync(path.join(root, 'guides.enc'), Buffer.concat([Buffer.from('RMB1'), iv, cipher.getAuthTag(), data]));
console.log('guides.enc écrit:', Object.keys(files).length, 'PDF chiffrés');
