'use strict';
/**
 * REMBOURSÉ — guides fiscaux numériques (Québec / fédéral)
 * Plain Node.js http server, zero external dependencies.
 *
 * Order model: email-only. NO database, NO order storage, NO IP logging.
 * POST /api/order validates, computes the total server-side, generates an
 * order reference and returns Interac e-Transfer instructions plus a
 * prefilled mailto: link so the customer sends the order by email.
 * Delivery is manual, by email, after payment is received (délai 24 h).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const INTERAC_EMAIL = process.env.INTERAC_EMAIL || 'ligne15000@outlook.com';
const MAX_BODY_BYTES = 16 * 1024; // 16 KB

// Authoritative catalogue. Prices in CAD, taxes included.
// The client never sets prices — totals are always computed here.
const PRODUCTS = {
  'guide-remboursement': {
    id: 'guide-remboursement',
    name: 'Guide — Maximiser son remboursement (Québec / fédéral)',
    priceCents: 4499,
  },
  'checklist-feuillets': {
    id: 'checklist-feuillets',
    name: "Checklist — Feuillets d'impôts",
    priceCents: 1999,
  },
  'guide-travailleur-autonome': {
    id: 'guide-travailleur-autonome',
    name: 'Guide — Travailleur autonome : déductions',
    priceCents: 5999,
  },
  'guide-revenus-locatifs': {
    id: 'guide-revenus-locatifs',
    name: 'Guide — Revenus locatifs',
    priceCents: 5999,
  },
  'guide-etudiant': { id: 'guide-etudiant', name: 'Guide — Étudiant : crédits et remboursement', priceCents: 2999 },
  'guide-nouvel-arrivant': { id: 'guide-nouvel-arrivant', name: 'Guide — Nouvel arrivant au Canada', priceCents: 4499 },
  'guide-famille-enfants': { id: 'guide-famille-enfants', name: 'Guide — Famille et enfants', priceCents: 4499 },
  'guide-retraite': { id: 'guide-retraite', name: 'Guide — Retraité : pensions et crédits', priceCents: 4499 },
  'guide-crypto-investissements': { id: 'guide-crypto-investissements', name: 'Guide — Crypto et investissements', priceCents: 5999 },
  'guide-deductions-employes': { id: 'guide-deductions-employes', name: 'Guide — Déductions des employés', priceCents: 3999 },
  'guide-dons-charite': { id: 'guide-dons-charite', name: 'Guide — Dons et crédits de bienfaisance', priceCents: 2999 },
  'guide-frais-medicaux': { id: 'guide-frais-medicaux', name: 'Guide — Frais médicaux', priceCents: 2999 },
  'guide-epargne-reer-celi': { id: 'guide-epargne-reer-celi', name: 'Guide — REER, CELI et CELIAPP', priceCents: 4499 },
  'guide-premiere-maison': { id: 'guide-premiere-maison', name: 'Guide — Achat première maison', priceCents: 4499 },
  'guide-separation-divorce': { id: 'guide-separation-divorce', name: 'Guide — Séparation et divorce', priceCents: 4499 },
  'guide-handicap-ciph': { id: 'guide-handicap-ciph', name: 'Guide — Handicap et CIPH', priceCents: 3999 },
  'guide-acomptes-provisionnels': { id: 'guide-acomptes-provisionnels', name: 'Guide — Acomptes provisionnels', priceCents: 2999 },
  'guide-erreurs-redressement': { id: 'guide-erreurs-redressement', name: 'Guide — Erreurs et redressement ARC/Revenu Québec', priceCents: 3999 },
  'guide-audit-verification': { id: 'guide-audit-verification', name: 'Guide — Audit et vérification ARC / Revenu Québec', priceCents: 7999 },
  'guide-protection-audit': { id: 'guide-protection-audit', name: "Guide — Protection audit lors de la déclaration d'impôt", priceCents: 9999 },
  'bundle-complet': {
    id: 'bundle-complet',
    name: 'Bundle complet — Les 20 guides',
    priceCents: 39999,
  },
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

function securityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
      "font-src 'self'; connect-src 'self'; form-action 'self' mailto:; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; worker-src 'none'",
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Permitted-Cross-Domain-Policies': 'none',
  };
}


// --- Security hardening (same model as LIGNE 15000) ----------------------
// Raw client IPs are NEVER stored, logged or emailed. For rate limiting /
// intrusion detection only, the address is immediately turned into an HMAC
// hash with a random per-process salt; only that hash is kept, in memory,
// for a few minutes, then it expires. Restarting the server wipes it all.
// No email provider is configured for this boutique, so intrusion alerts
// are log-only (event type + count, no IP, no client data, max 1/hour).
const RATE_SALT = crypto.randomBytes(32);
function clientKey(req) {
  // Rightmost X-Forwarded-For entry is appended by the hosting proxy
  // (leftmost can be spoofed). Raw value lives only long enough to hash.
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((v) => v.trim()).filter(Boolean);
  const raw = xff.length ? xff[xff.length - 1] : (req.socket && req.socket.remoteAddress) || 'unknown';
  return crypto.createHmac('sha256', RATE_SALT).update(raw).digest('hex');
}
const rateBuckets = new Map(), suspiciousByKey = new Map(), blockedUntil = new Map();
let lastSecurityAlertAt = 0;
const SECURITY_GENERIC = { ok: false, error: 'Requête refusée pour des raisons de sécurité.' };
function pruneSecurityMaps() {
  const now = Date.now();
  for (const [k, v] of rateBuckets) if (now > v.resetAt) rateBuckets.delete(k);
  for (const [k, arr] of suspiciousByKey) {
    const kept = arr.filter((t) => now - t < 10 * 60 * 1000);
    if (kept.length) suspiciousByKey.set(k, kept); else suspiciousByKey.delete(k);
  }
  for (const [k, until] of blockedUntil) if (now > until) blockedUntil.delete(k);
}
setInterval(pruneSecurityMaps, 60 * 1000).unref();
function alertSecurityLogOnly(type, count) {
  const now = Date.now();
  if (now - lastSecurityAlertAt < 60 * 60 * 1000) return;
  lastSecurityAlertAt = now;
  // Intended recipient ligne15000@outlook.com, but no email provider is
  // configured here: log only, no IP / no client data / no path / no content.
  console.warn('REMBOURSE security alert (log-only, no email provider): type=' + type +
    ' count=' + count + ' at=' + new Date(now).toISOString() + ' block=30min');
}
function recordSuspicious(req, type) {
  const key = clientKey(req), now = Date.now();
  const arr = (suspiciousByKey.get(key) || []).filter((t) => now - t < 10 * 60 * 1000);
  arr.push(now); suspiciousByKey.set(key, arr);
  if (arr.length >= 5) {
    blockedUntil.set(key, now + 30 * 60 * 1000);
    alertSecurityLogOnly(type, arr.length);
  }
  return arr.length;
}
function isBlocked(req) {
  const until = blockedUntil.get(clientKey(req));
  return !!(until && Date.now() < until);
}
function rateLimited(req, res, bucket, max, windowMs) {
  const key = bucket + ':' + clientKey(req), now = Date.now();
  let b = rateBuckets.get(key);
  if (!b || now > b.resetAt) { b = { count: 0, resetAt: now + windowMs }; rateBuckets.set(key, b); }
  b.count++;
  if (b.count > max) {
    recordSuspicious(req, 'rate_limit');
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil((b.resetAt - now) / 1000))));
    sendJson(res, 429, { ok: false, error: 'Trop de requêtes. Attendez un moment puis réessayez.' });
    return true;
  }
  return false;
}
const ATTACK_PATTERNS = [
  /<\s*(script|iframe|object|embed|svg|math|form|base|meta|link)\b/i,
  /<[^>]+\bon\w+\s*=/i,
  /\b(javascript|vbscript)\s*:/i,
  /data\s*:\s*text\/html/i,
  /\bunion\s+(all\s+)?select\b/i,
  /\bselect\b[^;]{0,200}\bfrom\b/i,
  /\b(insert\s+into|drop\s+table|delete\s+from|truncate\s+table|alter\s+table)\b/i,
  /\bupdate\b[^;]{0,120}\bset\b/i,
  /('\s*or\s*'?\d+'?\s*=\s*'?\d+|'\s*or\s*'[^']*'\s*=\s*')/i,
  /;\s*(drop|delete|insert|update|select)\b/i,
  /\b(xp_cmdshell|information_schema|pg_sleep|benchmark\s*\(|sleep\s*\(\s*\d)/i,
  /(\.\.[\/\\]|%2e%2e|\/etc\/passwd|boot\.ini)/i,
  /;\s*(rm|curl|wget|bash|sh|powershell|cmd)\b/i,
  /\|\s*(bash|sh|powershell)\b/i,
  /<\?php/i,
];
function containsAttack(value, depth) {
  if (depth > 8) return true;
  if (typeof value === 'string') {
    if (value.includes('\0')) return true;
    let decoded = value; try { decoded = decodeURIComponent(value); } catch {}
    return ATTACK_PATTERNS.some((re) => re.test(value) || re.test(decoded));
  }
  if (Array.isArray(value)) return value.some((v) => containsAttack(v, depth + 1));
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') return true;
      if (containsAttack(k, depth + 1) || containsAttack(v, depth + 1)) return true;
    }
  }
  return false;
}
function honeypotTripped(payload) {
  const v = payload && (payload.website_url || payload.website || payload.company_website);
  return !!(v && String(v).trim());
}
function isProbePath(pathname) {
  let p = pathname; try { p = decodeURIComponent(p); } catch {}
  return /(^|\/)(\.env|\.git|\.aws|wp-admin|wp-login|phpmyadmin|xmlrpc\.php|config\.php|etc\/passwd)/i.test(p) ||
    /\.(php|asp|aspx|jsp|cgi|sh)$/i.test(p) || /(^|\/)\.[^/]+/.test(p);
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    ...securityHeaders(),
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function formatCAD(cents) {
  return (cents / 100).toFixed(2).replace('.', ',') + ' $';
}

function makeReference() {
  // Unambiguous alphabet (no 0/O, 1/I/L) — e.g. REMBOURSE-K7M3PX
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (const b of bytes) code += alphabet[b % alphabet.length];
  return 'REMBOURSE-' + code;
}

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

function cleanText(value, maxLen) {
  if (typeof value !== 'string') return null;
  // Strip control characters, collapse whitespace, cap length.
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length > maxLen) return null;
  return cleaned;
}

/**
 * Validate an order payload. Accepts either:
 *   { name, email, items: [{ id, qty }, ...] }
 *   { name, email, productId: 'bundle-complet' }   (single product)
 * Returns { error } or { name, email, lines, totalCents }.
 */
function validateOrder(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { error: 'Requête invalide.' };
  }
  const name = cleanText(payload.name, 100);
  if (!name || name.length < 2) return { error: 'Veuillez indiquer votre nom (2 caractères minimum).' };

  const email = cleanText(payload.email, 254);
  if (!email || !EMAIL_RE.test(email)) return { error: 'Veuillez indiquer une adresse courriel valide.' };

  let rawItems = payload.items;
  if (!rawItems && typeof payload.productId === 'string') {
    rawItems = [{ id: payload.productId, qty: 1 }];
  }
  if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 21) {
    return { error: 'Veuillez choisir au moins un produit.' };
  }

  const merged = new Map();
  for (const item of rawItems) {
    if (!item || typeof item !== 'object') return { error: 'Produit invalide.' };
    const product = PRODUCTS[item.id];
    if (!product) return { error: 'Produit inconnu.' };
    const qty = item.qty === undefined ? 1 : item.qty;
    if (!Number.isInteger(qty) || qty < 1 || qty > 5) {
      return { error: 'Quantité invalide (1 à 5 par produit).' };
    }
    merged.set(product.id, (merged.get(product.id) || 0) + qty);
    if (merged.get(product.id) > 5) return { error: 'Quantité invalide (1 à 5 par produit).' };
  }

  const lines = [...merged.entries()].map(([id, qty]) => {
    const p = PRODUCTS[id];
    return {
      id,
      name: p.name,
      qty,
      unitPrice: p.priceCents / 100,
      lineTotal: (p.priceCents * qty) / 100,
    };
  });
  const totalCents = lines.reduce((sum, l) => sum + PRODUCTS[l.id].priceCents * l.qty, 0);
  return { name, email, lines, totalCents };
}

function buildOrderResponse(order) {
  const reference = makeReference();
  const total = order.totalCents / 100;
  const interacMessage = reference + ' — ' + order.email;

  const mailLines = [
    'Bonjour,',
    '',
    'Je passe une commande sur REMBOURSÉ.',
    '',
    'Référence de commande : ' + reference,
    'Nom : ' + order.name,
    'Courriel de livraison : ' + order.email,
    '',
    'Produits commandés :',
    ...order.lines.map(
      (l) => '- ' + l.name + ' x' + l.qty + ' — ' + formatCAD(Math.round(l.lineTotal * 100))
    ),
    '',
    'Total (taxes incluses) : ' + formatCAD(order.totalCents) + ' CAD',
    '',
    'Paiement : virement Interac de ' + formatCAD(order.totalCents) + ' à ' + INTERAC_EMAIL,
    'Message du virement : ' + interacMessage,
    '',
    'Merci de m’envoyer mes guides par courriel après réception du paiement (délai 24 h).',
  ];
  const mailto =
    'mailto:' + INTERAC_EMAIL +
    '?subject=' + encodeURIComponent('Commande ' + reference + ' — REMBOURSÉ') +
    '&body=' + encodeURIComponent(mailLines.join('\n'));

  return {
    ok: true,
    reference,
    name: order.name,
    email: order.email,
    items: order.lines,
    total,
    totalFormatted: formatCAD(order.totalCents),
    currency: 'CAD',
    taxesIncluded: true,
    payment: {
      method: 'Interac e-Transfer',
      to: INTERAC_EMAIL,
      amount: total,
      amountFormatted: formatCAD(order.totalCents),
      autodeposit: true,
      message: interacMessage,
      instructions:
        'Envoyez un virement Interac de ' + formatCAD(order.totalCents) + ' CAD à ' + INTERAC_EMAIL +
        ' (dépôt automatique activé, aucune question de sécurité). Dans le message du virement, ' +
        'indiquez obligatoirement : ' + interacMessage,
    },
    delivery:
      'Livraison manuelle par courriel à ' + order.email +
      ' après réception du paiement, dans un délai de 24 h.',
    mailto,
    nextSteps: [
      '1. Cliquez sur le bouton pour envoyer votre commande par courriel (ou écrivez à ' + INTERAC_EMAIL + ' avec la référence ' + reference + ').',
      '2. Envoyez le virement Interac de ' + formatCAD(order.totalCents) + ' à ' + INTERAC_EMAIL + ' avec le message : ' + interacMessage,
      '3. Vous recevrez vos guides par courriel dans les 24 h suivant la réception du paiement.',
    ],
  };
}

function handleOrder(req, res) {
  const contentType = String(req.headers['content-type'] || '');
  if (!contentType.includes('application/json')) {
    return sendJson(res, 415, { ok: false, error: 'Content-Type application/json requis.' });
  }
  let size = 0;
  const chunks = [];
  let tooLarge = false;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      tooLarge = true;
      chunks.length = 0;
      return; // keep draining, discard data
    }
    chunks.push(chunk);
  });
  req.on('end', () => {
    if (tooLarge) return sendJson(res, 413, { ok: false, error: 'Requête trop volumineuse.' });
    let payload;
    try {
      payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return sendJson(res, 400, { ok: false, error: 'JSON invalide.' });
    }
    if (honeypotTripped(payload)) { recordSuspicious(req, 'honeypot'); return sendJson(res, 400, SECURITY_GENERIC); }
    if (containsAttack(payload, 0)) { recordSuspicious(req, 'attack_pattern'); return sendJson(res, 400, SECURITY_GENERIC); }
    const result = validateOrder(payload);
    if (result.error) return sendJson(res, 400, { ok: false, error: result.error });
    // Email-only model: nothing is stored or logged here.
    // (Optional SMTP sending is intentionally not required — the customer
    // sends the order via the prefilled mailto link returned below.)
    return sendJson(res, 200, buildOrderResponse(result));
  });
  req.on('error', () => {
    if (!res.headersSent) sendJson(res, 400, { ok: false, error: 'Requête invalide.' });
  });
}

function serveStatic(req, res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  let decoded;
  try {
    decoded = decodeURIComponent(rel);
  } catch {
    res.writeHead(400, securityHeaders());
    return res.end('Bad request');
  }
  const filePath = path.normalize(path.join(PUBLIC_DIR, decoded));
  // Path-traversal guard: resolved path must stay inside public/
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, securityHeaders());
    return res.end('Forbidden');
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { ...securityHeaders(), 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Page introuvable</title><p>Page introuvable. <a href="/">Retour à REMBOURSÉ</a></p>');
    }
    const type = MIME[path.extname(filePath).toLowerCase()];
    if (!type) { res.writeHead(404, securityHeaders()); return res.end('Not found'); }
    res.writeHead(200, {
      ...securityHeaders(),
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': type.startsWith('text/html') ? 'no-cache' : 'public, max-age=3600',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    res.writeHead(400, securityHeaders());
    return res.end('Bad request');
  }
  const pathname = url.pathname;
  if (isProbePath(pathname)) {
    recordSuspicious(req, 'path_probe');
    return sendJson(res, 404, { ok: false, error: 'Introuvable.' });
  }
  if (pathname.startsWith('/api/') && isBlocked(req)) {
    return sendJson(res, 429, { ok: false, error: 'Trop de requêtes suspectes. Réessayez plus tard.' });
  }
  if (pathname.startsWith('/api/') && rateLimited(req, res, 'api', 600, 10 * 60 * 1000)) return;

  if (pathname === '/health') {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Méthode non permise.' });
    return sendJson(res, 200, { ok: true, storage: 'email_only', orders_stored: false });
  }
  if (pathname === '/api/products') {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Méthode non permise.' });
    return sendJson(res, 200, {
      ok: true,
      currency: 'CAD',
      taxesIncluded: true,
      products: Object.values(PRODUCTS).map((p) => ({
        id: p.id, name: p.name, price: p.priceCents / 100, priceFormatted: formatCAD(p.priceCents),
      })),
    });
  }
  if (pathname === '/api/order') {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Méthode non permise.' });
    if (rateLimited(req, res, 'order', 10, 15 * 60 * 1000)) return;
    return handleOrder(req, res);
  }
  if (pathname.startsWith('/api/')) {
    return sendJson(res, 404, { ok: false, error: 'Route introuvable.' });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, securityHeaders());
    return res.end('Method not allowed');
  }
  return serveStatic(req, res, pathname);
});

server.headersTimeout = 10000;
server.requestTimeout = 30000;
server.keepAliveTimeout = 5000;
server.maxHeadersCount = 100;

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log('REMBOURSÉ en écoute sur http://' + HOST + ':' + PORT);
  });
}

module.exports = { server, PRODUCTS, validateOrder, buildOrderResponse, formatCAD };
