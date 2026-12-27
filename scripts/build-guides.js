'use strict';
// Build guides.enc: AES-256-GCM encrypted archive of every deliverable file:
// 23 Canada guides FR + EN (46 PDFs) + 10 CAD premium eBooks FR + EN
// (20 PDFs + 20 EPUBs) + 2 USA eBooks EN only (2 PDFs + 2 EPUBs) = 90 files.
// Courses are video-only and add no files here.
// Safe to commit to the public repo — unreadable without REMBOURSE_SECRET
// (Railway env var only). Secret source: env REMBOURSE_SECRET or local
// file .release-secret.local (NEVER commit that file; it is gitignored).
// Usage: node scripts/build-guides.js [pdfDir]
//   Guide FR PDFs in [pdfDir] (default ~/workspace/produits-digitaux/pdf),
//   guide EN PDFs in [pdfDir]/../en/pdf,
//   eBook files in [pdfDir]/../ebooks/{pdf,epub} and ../ebooks/en/{pdf,epub}.
const fs = require('fs'); const path = require('path'); const crypto = require('crypto'); const zlib = require('zlib'); const os = require('os');
const root = path.join(__dirname, '..');
let secret = String(process.env.REMBOURSE_SECRET || '').trim();
if (!secret) { try { secret = fs.readFileSync(path.join(root, '.release-secret.local'), 'utf8').trim(); } catch {} }
if (secret.length < 32) { console.error('REMBOURSE_SECRET manquant (32+ caractères)'); process.exit(1); }
const pdfDir = process.argv[2] || path.join(os.homedir(), 'workspace/produits-digitaux/pdf');
const base = path.join(pdfDir, '..');
const searchDirs = [
  pdfDir,
  path.join(base, 'en', 'pdf'),
  path.join(base, 'ebooks', 'pdf'),
  path.join(base, 'ebooks', 'en', 'pdf'),
  path.join(base, 'ebooks', 'epub'),
  path.join(base, 'ebooks', 'en', 'epub'),
  // USA eBook outputs use EN naming in ebooks/en/{pdf,epub} (above);
  // these extra dirs cover USA sources/outputs kept under ebooks/usa/.
  path.join(base, 'ebooks', 'usa', 'pdf'),
  path.join(base, 'ebooks', 'usa', 'epub'),
  path.join(base, 'usa', 'pdf'),
  path.join(base, 'usa', 'epub'),
];
const { PRODUCT_FILES } = require(path.join(root, 'server.js'));
const names = [...new Set(Object.values(PRODUCT_FILES).flat().map((f) => f.file))];
const files = {};
for (const name of names) {
  const candidates = searchDirs.map((d) => path.join(d, name));
  const found = candidates.find((c) => fs.existsSync(c));
  if (!found) { console.error('Fichier introuvable: ' + name + ' (cherché dans ' + candidates.join(', ') + ')'); process.exit(1); }
  const buf = fs.readFileSync(found);
  if (name.endsWith('.pdf') && buf.subarray(0, 4).toString() !== '%PDF') {
    console.error('Pas un PDF: ' + name); process.exit(1);
  }
  if (name.endsWith('.epub') && !(buf[0] === 0x50 && buf[1] === 0x4b)) { // PK zip magic
    console.error('Pas un EPUB (zip PK): ' + name); process.exit(1);
  }
  files[name] = buf.toString('base64');
}
const key = Buffer.from(crypto.hkdfSync('sha256', secret, 'rembourse', 'guides', 32));
const iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
const data = Buffer.concat([cipher.update(zlib.gzipSync(JSON.stringify({ files }))), cipher.final()]);
fs.writeFileSync(path.join(root, 'guides.enc'), Buffer.concat([Buffer.from('RMB1'), iv, cipher.getAuthTag(), data]));
const pdfs = names.filter((n) => n.endsWith('.pdf')).length;
const epubs = names.filter((n) => n.endsWith('.epub')).length;
console.log('guides.enc écrit:', Object.keys(files).length, 'fichiers chiffrés (' + pdfs + ' PDF + ' + epubs + ' EPUB)');
