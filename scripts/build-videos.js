'use strict';
// Build the encrypted course-video archive: each MP4 (3 existing CAD courses
// x 4 modules x FR/EN + 3 new long CAD courses x 8 modules x FR/EN + 1 USA
// course x 8 modules EN only = 80 videos) is
// AES-256-GCM encrypted individually with a key
// derived from REMBOURSE_SECRET (HKDF label 'videos'); ciphertexts are
// concatenated and split into videos.enc.part001, part002, ... (<20 MB each,
// safe to commit). videos-index.json holds only filenames, offsets, IVs and
// tags — no content. Plain MP4s live in ~/workspace/produits-digitaux/cours/videos
// and are NEVER committed.
// Secret source: env REMBOURSE_SECRET or .release-secret.local (gitignored).
// Usage: node scripts/build-videos.js [videoDir]
const fs = require('fs'); const path = require('path'); const crypto = require('crypto'); const os = require('os');
const root = path.join(__dirname, '..');
let secret = String(process.env.REMBOURSE_SECRET || '').trim();
if (!secret) { try { secret = fs.readFileSync(path.join(root, '.release-secret.local'), 'utf8').trim(); } catch {} }
if (secret.length < 32) { console.error('REMBOURSE_SECRET manquant (32+ caractères)'); process.exit(1); }
const videoDir = process.argv[2] || path.join(os.homedir(), 'workspace/produits-digitaux/cours/videos');
const { COURSE_IDS, COURSES, courseVideoFile, courseLangs } = require(path.join(root, 'server.js'));
const key = Buffer.from(crypto.hkdfSync('sha256', secret, 'rembourse', 'videos', 32));
const PART_MAX = 18 * 1024 * 1024; // < 20 MB per part file
const files = {};
const blobs = [];
let offset = 0;
for (const courseId of COURSE_IDS) {
  for (const mod of COURSES[courseId].modules) {
    for (const lang of courseLangs(courseId)) {
      const name = courseVideoFile(courseId, mod.id, lang);
      const filePath = path.join(videoDir, name);
      if (!fs.existsSync(filePath)) { console.error('Vidéo introuvable: ' + filePath); process.exit(1); }
      const plain = fs.readFileSync(filePath);
      // MP4 magic: 'ftyp' box at offset 4
      if (plain.subarray(4, 8).toString() !== 'ftyp') { console.error('Pas un MP4: ' + name); process.exit(1); }
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const data = Buffer.concat([cipher.update(plain), cipher.final()]);
      files[name] = {
        offset, length: data.length, plainLength: plain.length,
        iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'),
      };
      blobs.push(data);
      offset += data.length;
    }
  }
}
const blob = Buffer.concat(blobs);
// Remove stale parts from a previous build.
for (const f of fs.readdirSync(root)) {
  if (/^videos\.enc\.part\d+$/.test(f)) fs.unlinkSync(path.join(root, f));
}
const parts = [];
for (let start = 0, i = 1; start < blob.length; start += PART_MAX, i++) {
  const partName = 'videos.enc.part' + String(i).padStart(3, '0');
  fs.writeFileSync(path.join(root, partName), blob.subarray(start, Math.min(start + PART_MAX, blob.length)));
  parts.push(partName);
}
fs.writeFileSync(path.join(root, 'videos-index.json'),
  JSON.stringify({ version: 1, parts, files }, null, 2) + '\n');
console.log('videos.enc écrit:', Object.keys(files).length, 'vidéos chiffrées,',
  parts.length, 'parties,', (blob.length / 1048576).toFixed(1), 'Mo au total');
