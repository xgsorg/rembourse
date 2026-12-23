'use strict';
/**
 * REMBOURSÉ — guides fiscaux numériques (Québec / fédéral)
 * Plain Node.js http server, zero external dependencies.
 *
 * Order model: email-only. NO database, NO order storage, NO IP logging.
 * POST /api/order validates, computes the total server-side, generates an
 * order reference, emails the order to the owner via EmailJS when configured
 * (failure never fails the order) and always returns Interac e-Transfer
 * instructions plus a prefilled mailto: fallback link.
 * Delivery is manual, by email, after payment is received (délai 24 h).
 * POST /api/chat is a stateless rule-based robot limited strictly to the
 * REMBOURSÉ shop context (guides, prices, Interac payment, delivery).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const INTERAC_EMAIL = process.env.INTERAC_EMAIL || 'ligne15000@outlook.com';
const OWNER_EMAIL = 'ligne15000@outlook.com'; // order + security-alert recipient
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


// --- EmailJS (server-side, same pattern as LIGNE 15000) -------------------
// Configured via env only: EMAILJS_PUBLIC_KEY / EMAILJS_SERVICE_ID /
// EMAILJS_TEMPLATE_ID (EMAILJS_PRIVATE_KEY optional, sent as accessToken).
// EMAILJS_API_URL overrides the endpoint (local mock tests). The EmailJS
// template must use {{subject}} and body {{{html_message}}} (plain-text
// fallback in {{message}}; To Email = {{to_email}}, Reply-To = {{reply_to}}).
function emailjsConfigured() {
  return !!(process.env.EMAILJS_PUBLIC_KEY && process.env.EMAILJS_SERVICE_ID && process.env.EMAILJS_TEMPLATE_ID);
}
function escapeHtml(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
// Pro HTML email: navy/gold REMBOURSÉ header, then ordered label/value
// tables (sections in the order given). Everything is escaped.
function buildHtmlEmail(subject, sections) {
  const renderRows = (rows) => rows.map((row, i) => {
    const label = row[0], value = row[1], hot = !!row[2];
    const bg = hot ? '#fdf3d7' : (i % 2 ? '#f4f7fb' : '#ffffff');
    const valueStyle = hot
      ? 'color:#7a5b00;font-weight:bold;font-size:16px;'
      : 'color:#1a2733;';
    const safeValue = escapeHtml(value || '—').replace(/\n/g, '<br>');
    if (!label) {
      return '<tr><td colspan="2" style="padding:10px 14px;background:' + bg + ';border-bottom:1px solid #dde5ee;font-size:14px;line-height:1.5;' + valueStyle + '">' + safeValue + '</td></tr>';
    }
    return '<tr><td style="padding:9px 14px;background:' + bg + ';border-bottom:1px solid #dde5ee;width:38%;vertical-align:top;font-size:13px;font-weight:bold;color:#14365e;">' + escapeHtml(label) + '</td>' +
      '<td style="padding:9px 14px;background:' + bg + ';border-bottom:1px solid #dde5ee;vertical-align:top;font-size:14px;line-height:1.5;word-break:break-word;' + valueStyle + '">' + safeValue + '</td></tr>';
  }).join('');
  const body = (sections || []).filter((s) => s.rows && s.rows.length).map((s) =>
    '<h2 style="margin:22px 0 0;padding:9px 14px;background:#0a2342;color:#e8c766;font-size:14px;letter-spacing:.4px;text-transform:uppercase;border-radius:8px 8px 0 0;">' + escapeHtml(s.title) + '</h2>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;border:1px solid #dde5ee;border-top:none;">' + renderRows(s.rows) + '</table>'
  ).join('');
  const when = new Date().toLocaleString('fr-CA', { timeZone: 'America/Toronto', dateStyle: 'full', timeStyle: 'short' });
  return '<div style="margin:0;padding:24px 12px;background:#eef2f7;font-family:Arial,Helvetica,sans-serif;">' +
    '<div style="max-width:680px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #d7e1ec;">' +
    '<div style="background:#0a2342;padding:22px 24px;border-bottom:5px solid #c9a227;">' +
    '<div style="color:#ffffff;font-size:26px;font-weight:bold;letter-spacing:1px;">REMBOURS<span style="color:#e8c766;">É</span></div>' +
    '<div style="color:#cfe2f2;font-size:14px;margin-top:6px;line-height:1.5;">' + escapeHtml(subject) + '</div>' +
    '<div style="color:#8fb4d4;font-size:12px;margin-top:4px;">Reçu le ' + escapeHtml(when) + ' (heure de Toronto)</div></div>' +
    '<div style="padding:4px 20px 22px;">' + body + '</div>' +
    '<div style="padding:14px 24px;background:#f4f7fb;border-top:1px solid #dde5ee;color:#5b7186;font-size:12px;line-height:1.6;">' +
    'Commande transmise par courriel seulement — rien n\'est conservé sur le site. Répondez à ce courriel pour écrire directement au client.' +
    '</div></div></div>';
}
async function sendEmailJS({ name, email, replyTo, subject, message, htmlMessage }) {
  const validReply = replyTo && EMAIL_RE.test(replyTo) ? replyTo : OWNER_EMAIL;
  const params = {
    name: name || 'REMBOURSÉ',
    email: email && EMAIL_RE.test(email) ? email : validReply,
    reply_to: validReply,
    to_email: OWNER_EMAIL,
    time: new Date().toISOString(),
    subject,
    message,
    html_message: htmlMessage,
  };
  const payload = {
    service_id: process.env.EMAILJS_SERVICE_ID,
    template_id: process.env.EMAILJS_TEMPLATE_ID,
    user_id: process.env.EMAILJS_PUBLIC_KEY,
    template_params: params,
  };
  if (process.env.EMAILJS_PRIVATE_KEY) payload.accessToken = process.env.EMAILJS_PRIVATE_KEY;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(process.env.EMAILJS_API_URL || 'https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!r.ok) throw new Error('EmailJS HTTP ' + r.status);
  } finally {
    clearTimeout(timer);
  }
}

// --- Security hardening (same model as LIGNE 15000) ----------------------
// Raw client IPs are NEVER stored, logged or emailed. For rate limiting /
// intrusion detection only, the address is immediately turned into an HMAC
// hash with a random per-process salt; only that hash is kept, in memory,
// for a few minutes, then it expires. Restarting the server wipes it all.
// Intrusion alerts go by EmailJS to the owner when configured, else log
// only (event type + count, no IP, no client data, max 1/hour either way).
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
function alertSecurity(type, count) {
  const now = Date.now();
  if (now - lastSecurityAlertAt < 60 * 60 * 1000) return; // max 1/hour
  lastSecurityAlertAt = now;
  // Type + count ONLY: no IP, no client data, no path, no content.
  const safeType = String(type || 'unknown').replace(/[^a-z_]/gi, '').slice(0, 40) || 'unknown';
  const safeCount = Number.isInteger(count) ? count : 0;
  const logFallback = () => console.warn('REMBOURSE security alert (log-only): type=' + safeType +
    ' count=' + safeCount + ' at=' + new Date(now).toISOString() + ' block=30min');
  if (!emailjsConfigured()) return logFallback();
  const subject = 'Alerte sécurité REMBOURSÉ — ' + safeType;
  const message = [
    'Alerte de sécurité REMBOURSÉ',
    '',
    'Type d\'événement : ' + safeType,
    'Nombre d\'événements suspects : ' + safeCount,
    'Blocage : 30 minutes',
    '',
    'Aucune adresse IP ni donnée client n\'est conservée ou transmise.',
  ].join('\n');
  sendEmailJS({
    name: 'REMBOURSÉ',
    email: OWNER_EMAIL,
    replyTo: OWNER_EMAIL,
    subject,
    message,
    htmlMessage: buildHtmlEmail(subject, [{
      title: 'Alerte de sécurité',
      rows: [
        ['Type d\'événement', safeType],
        ['Nombre d\'événements suspects', String(safeCount)],
        ['Blocage', '30 minutes'],
        ['', 'Aucune adresse IP ni donnée client n\'est conservée ou transmise.'],
      ],
    }]),
  }).catch(logFallback);
}
function recordSuspicious(req, type) {
  const key = clientKey(req), now = Date.now();
  const arr = (suspiciousByKey.get(key) || []).filter((t) => now - t < 10 * 60 * 1000);
  arr.push(now); suspiciousByKey.set(key, arr);
  if (arr.length >= 5) {
    blockedUntil.set(key, now + 30 * 60 * 1000);
    alertSecurity(type, arr.length);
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
    emailed: false, // set true in handleOrder when EmailJS send succeeds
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

function readJsonBody(req, res, onPayload) {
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
    return onPayload(payload);
  });
  req.on('error', () => {
    if (!res.headersSent) sendJson(res, 400, { ok: false, error: 'Requête invalide.' });
  });
}

async function sendOrderEmail(response) {
  const subject = 'Commande ' + response.reference + ' — REMBOURSÉ';
  const itemLines = response.items.map(
    (l) => '- ' + l.name + ' x' + l.qty + ' — ' + formatCAD(Math.round(l.lineTotal * 100))
  );
  const message = [
    'Nouvelle commande REMBOURSÉ',
    '',
    'Référence de commande : ' + response.reference,
    'Nom : ' + response.name,
    'Courriel de livraison : ' + response.email,
    '',
    'Produits commandés :',
    ...itemLines,
    '',
    'Total (taxes incluses) : ' + response.totalFormatted + ' CAD',
    'Paiement : virement Interac de ' + response.totalFormatted + ' à ' + INTERAC_EMAIL + ' (dépôt automatique)',
    'Message du virement : ' + response.payment.message,
    '',
    'Livraison manuelle par courriel après réception du paiement, délai 24 h.',
    'Répondez à ce courriel pour écrire directement au client.',
  ].join('\n');
  const htmlMessage = buildHtmlEmail(subject, [
    {
      title: '👤 Client',
      rows: [
        ['Nom', response.name],
        ['Courriel de livraison', response.email],
        ['Référence de commande', response.reference],
      ],
    },
    {
      title: '📚 Commande',
      rows: [
        ...response.items.map((l) => [l.name + ' x' + l.qty, formatCAD(Math.round(l.lineTotal * 100))]),
        ['Total (taxes incluses)', response.totalFormatted + ' CAD', true],
      ],
    },
    {
      title: '💳 Paiement Interac',
      rows: [
        ['Montant à recevoir', response.totalFormatted + ' CAD', true],
        ['Envoyé à', INTERAC_EMAIL + ' (dépôt automatique)'],
        ['Message du virement', response.payment.message],
      ],
    },
    {
      title: '📧 Livraison',
      rows: [['Délai', 'Manuelle par courriel après réception du paiement, délai 24 h.']],
    },
  ]);
  await sendEmailJS({
    name: response.name,
    email: response.email,
    replyTo: response.email,
    subject,
    message,
    htmlMessage,
  });
}

function handleOrder(req, res) {
  return readJsonBody(req, res, async (payload) => {
    if (honeypotTripped(payload)) { recordSuspicious(req, 'honeypot'); return sendJson(res, 400, SECURITY_GENERIC); }
    if (containsAttack(payload, 0)) { recordSuspicious(req, 'attack_pattern'); return sendJson(res, 400, SECURITY_GENERIC); }
    const result = validateOrder(payload);
    if (result.error) return sendJson(res, 400, { ok: false, error: result.error });
    // Email-only model: nothing is stored or logged here. When EmailJS is
    // configured the order is emailed to the owner (reply-to = client);
    // a send failure NEVER fails the order — emailed:false and the mailto
    // fallback link is always returned either way.
    const response = buildOrderResponse(result);
    if (emailjsConfigured()) {
      try {
        await sendOrderEmail(response);
        response.emailed = true;
        response.nextSteps[0] =
          '1. Votre commande a été envoyée par courriel à ' + OWNER_EMAIL +
          ' (référence ' + response.reference + '). Le lien courriel reste disponible en secours si besoin.';
      } catch {
        response.emailed = false;
      }
    }
    return sendJson(res, 200, response);
  });
}

// --- Chat robot (stateless, REMBOURSÉ context ONLY) ------------------------
// Rule-based replies about the guides/prices (taxes included), the bundle,
// Interac payment, manual 24 h delivery, PDF format and contact. Anything
// else gets a polite refusal + redirect. The visitor's message is never
// echoed back, so SIN-like numbers can never leak into a reply.
const CHAT_PRODUCT_KEYWORDS = [
  ['bundle-complet', ['bundle', 'complet', 'tous les guides', 'all guides', '20 guides', 'ensemble complet']],
  ['guide-protection-audit', ['protection audit', 'protection contre', 'audit protection']],
  ['checklist-feuillets', ['checklist', 'feuillet', 'slip']],
  ['guide-travailleur-autonome', ['autonome', 'self employed', 'self-employed', 'freelance', 'entrepreneur']],
  ['guide-revenus-locatifs', ['locatif', 'location', 'loyer', 'rental', 'landlord', 'proprietaire locatif']],
  ['guide-etudiant', ['etudiant', 'student', 'etudes']],
  ['guide-nouvel-arrivant', ['nouvel arrivant', 'newcomer', 'immigrant', 'arrive au canada', 'new to canada']],
  ['guide-famille-enfants', ['famille', 'enfant', 'family', 'children', 'kids']],
  ['guide-retraite', ['retraite', 'retirement', 'pension', 'retire']],
  ['guide-crypto-investissements', ['crypto', 'bitcoin', 'investissement', 'investment']],
  ['guide-deductions-employes', ['employe', 'employee', 'salarie']],
  ['guide-dons-charite', ['don', 'charite', 'bienfaisance', 'donation', 'charity']],
  ['guide-frais-medicaux', ['medicaux', 'medical', 'frais de sante', 'health expense']],
  ['guide-epargne-reer-celi', ['reer', 'celi', 'celiapp', 'rrsp', 'tfsa', 'fhsa', 'epargne', 'savings']],
  ['guide-premiere-maison', ['premiere maison', 'first home', 'achat maison', 'home buyer', 'maison']],
  ['guide-separation-divorce', ['separation', 'divorce']],
  ['guide-handicap-ciph', ['handicap', 'ciph', 'disability', 'invalidite', 'dtc']],
  ['guide-acomptes-provisionnels', ['acompte', 'instalment', 'installment', 'provisionnel']],
  ['guide-erreurs-redressement', ['erreur', 'redressement', 'amendment', 'modifier ma declaration', 'correction']],
  ['guide-audit-verification', ['audit', 'verification arc', 'verification revenu', 'controle fiscal']],
  ['guide-remboursement', ['maximiser', 'remboursement', 'refund guide', 'bigger refund']],
];
function normalizeChatText(s) {
  return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
function chatGuideList() {
  return Object.values(PRODUCTS)
    .filter((p) => p.id !== 'bundle-complet')
    .map((p) => '• ' + p.name + ' — ' + formatCAD(p.priceCents))
    .join('\n');
}
function chatReply(rawMessage, lang) {
  const en = lang === 'en';
  const t = normalizeChatText(rawMessage);
  const has = (...words) => words.some((w) => t.includes(w));
  const disclaimer = en
    ? 'The guides are general information only, not personalized advice, and they do not guarantee any result or that you will not be audited.'
    : 'Les guides sont de l\'information générale seulement, pas un conseil personnalisé, et ne garantissent aucun résultat ni l\'absence d\'audit.';
  const paymentLine = en
    ? 'Payment: Interac e-Transfer to ' + INTERAC_EMAIL + ' (autodeposit, no security question). In the transfer message, always write your order reference + your email (e.g. REMBOURSE-XXXXXX — you@example.com).'
    : 'Paiement : virement Interac à ' + INTERAC_EMAIL + ' (dépôt automatique, aucune question de sécurité). Dans le message du virement, indiquez toujours votre référence de commande + votre courriel (ex. REMBOURSE-XXXXXX — vous@exemple.com).';
  const deliveryLine = en
    ? 'Delivery is manual by email within 24 hours after payment is received — there is no automatic/instant delivery. The guides are French PDFs.'
    : 'La livraison est manuelle par courriel dans les 24 h suivant la réception du paiement — aucune livraison automatique/instantanée. Les guides sont des PDF en français.';
  const contactLine = en
    ? 'For anything else, write to ' + OWNER_EMAIL + '.'
    : 'Pour toute autre question, écrivez à ' + OWNER_EMAIL + '.';

  // SIN-like number: warn, never echo it (masked placeholder only).
  if (/\b\d{3}[- ]?\d{3}[- ]?\d{3}\b/.test(rawMessage)) {
    return en
      ? 'Please do not send your SIN (***-***-***) or other sensitive numbers in this chat — they are not needed to buy a guide. ' + contactLine
      : 'Ne transmettez pas votre NAS (***-***-***) ni d\'autres numéros sensibles dans ce clavardage — ils ne sont pas nécessaires pour acheter un guide. ' + contactLine;
  }
  // Refund/cancellation policy: not stated here, refer to contact (no invention).
  if (has('politique de remboursement', 'refund policy', 'annuler', 'annulation', 'cancel', 'rembourser mon achat', 'refund my purchase', 'refund my order')) {
    return en
      ? 'For a refund or cancellation request about an order, please write to ' + OWNER_EMAIL + ' with your order reference and we will reply by email.'
      : 'Pour une demande de remboursement ou d\'annulation d\'une commande, écrivez à ' + OWNER_EMAIL + ' avec votre référence de commande et nous répondrons par courriel.';
  }
  // Personalized advice / guarantee requests.
  if (has('garanti', 'guarantee', 'conseil personnalise', 'personalized advice', 'personal advice',
    'ma situation', 'my situation', 'combien je vais recevoir', 'how much will i get',
    'how much will i receive', 'devrais-je', 'should i', 'mon cas', 'my case')) {
    return disclaimer + ' ' + (en
      ? 'I can only help with the REMBOURSÉ guides, prices, Interac payment and delivery. '
      : 'Je peux seulement aider avec les guides REMBOURSÉ, les prix, le paiement Interac et la livraison. ') + contactLine;
  }
  // Specific guide / bundle.
  for (const [id, keywords] of CHAT_PRODUCT_KEYWORDS) {
    if (has(...keywords)) {
      const p = PRODUCTS[id];
      if (id === 'bundle-complet') {
        return en
          ? 'The complete bundle includes all 20 guides for ' + formatCAD(p.priceCents) + ' CAD, taxes included.\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer
          : 'Le bundle complet comprend les 20 guides pour ' + formatCAD(p.priceCents) + ' CAD, taxes incluses.\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer;
      }
      return en
        ? p.name + ' — ' + formatCAD(p.priceCents) + ' CAD, taxes included. (French PDF; all 20 guides together: bundle ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ', taxes included.)\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer
        : p.name + ' — ' + formatCAD(p.priceCents) + ' CAD, taxes incluses. (PDF en français; les 20 guides ensemble : bundle ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ', taxes incluses.)\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer;
    }
  }
  // Catalogue / prices.
  if (has('prix', 'price', 'combien', 'cout', 'cost', 'liste', 'list', 'catalogue', 'catalog',
    'guides', 'produits', 'products', 'quels guides', 'what guides', 'offrez', 'offer')) {
    return en
      ? 'Here are the 20 REMBOURSÉ guides (French PDFs, prices in CAD, taxes included):\n' + chatGuideList() +
        '\n• Bundle complet — Les 20 guides — ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ' (taxes included)\n' +
        paymentLine + '\n' + deliveryLine
      : 'Voici les 20 guides REMBOURSÉ (PDF en français, prix en CAD, taxes incluses) :\n' + chatGuideList() +
        '\n• Bundle complet — Les 20 guides — ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ' (taxes incluses)\n' +
        paymentLine + '\n' + deliveryLine;
  }
  // Payment.
  if (has('interac', 'payer', 'paiement', 'virement', 'pay', 'payment', 'e-transfer', 'etransfer', 'carte de credit', 'credit card')) {
    return paymentLine + '\n' + deliveryLine + '\n' + (en
      ? 'Place your order on this site first to get your reference, then send the exact total shown.'
      : 'Passez d\'abord votre commande sur ce site pour obtenir votre référence, puis envoyez le total exact affiché.');
  }
  // Delivery.
  if (has('livraison', 'delai', 'recevoir', 'quand', 'delivery', 'when', 'receive', '24 h', '24h', 'instant')) {
    return deliveryLine + '\n' + paymentLine;
  }
  // Format / language.
  if (has('pdf', 'format', 'langue', 'language', 'anglais', 'english', 'francais', 'french')) {
    return en
      ? 'All guides are PDF files in French, delivered manually by email within 24 hours after payment is received (no automatic delivery).'
      : 'Tous les guides sont des fichiers PDF en français, livrés manuellement par courriel dans les 24 h suivant la réception du paiement (aucune livraison automatique).';
  }
  // How to order.
  if (has('commander', 'acheter', 'order', 'buy', 'comment ca marche', 'how it works', 'how do i')) {
    return en
      ? 'To order: 1) choose your guide(s) or the 20-guide bundle (' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ', taxes included) on this site and submit the order form to get your reference; 2) send the Interac e-Transfer for the exact total to ' + INTERAC_EMAIL + ' (autodeposit) with your reference + email in the transfer message; 3) ' + deliveryLine
      : 'Pour commander : 1) choisissez votre ou vos guides, ou le bundle des 20 guides (' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ', taxes incluses), sur ce site et envoyez le formulaire pour obtenir votre référence; 2) envoyez le virement Interac du total exact à ' + INTERAC_EMAIL + ' (dépôt automatique) avec votre référence + votre courriel dans le message du virement; 3) ' + deliveryLine;
  }
  // Taxes included.
  if (has('taxe', 'tax', 'tps', 'tvq', 'gst', 'qst', 'incluse', 'included')) {
    return en
      ? 'Yes — every price shown on REMBOURSÉ is in CAD with taxes included. The 20-guide bundle is ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ', taxes included.'
      : 'Oui — tous les prix affichés sur REMBOURSÉ sont en CAD, taxes incluses. Le bundle des 20 guides est ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ', taxes incluses.';
  }
  // Contact.
  if (has('contact', 'courriel', 'email', 'telephone', 'phone', 'joindre', 'reach')) {
    return en
      ? 'You can reach REMBOURSÉ by email at ' + OWNER_EMAIL + '. Guides are delivered to the email you give when ordering, within 24 hours after payment is received.'
      : 'Vous pouvez joindre REMBOURSÉ par courriel à ' + OWNER_EMAIL + '. Les guides sont livrés au courriel indiqué lors de la commande, dans les 24 h suivant la réception du paiement.';
  }
  // Greeting / thanks.
  if (/^\s*(bonjour|salut|bonsoir|hello|hi|hey)\b/.test(t) || has('merci', 'thank')) {
    return en
      ? 'Hello! I can help with the REMBOURSÉ guides and prices (taxes included), the 20-guide bundle, Interac payment and delivery. What would you like to know?'
      : 'Bonjour! Je peux vous aider avec les guides REMBOURSÉ et leurs prix (taxes incluses), le bundle des 20 guides, le paiement Interac et la livraison. Que voulez-vous savoir?';
  }
  // Generic tax topic: point to the guides, no personalized advice.
  if (has('impot', 'tax return', 'declaration', 'deduction', 'credit', 'revenu', 'income', 'arc', 'cra', 'revenu quebec')) {
    return (en
      ? 'REMBOURSÉ sells French PDF guides on topics like refunds, self-employment, rental income, students, families, retirement, crypto, RRSP/TFSA, audits and more — each priced with taxes included, or all 20 in the bundle for ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + '. Tell me a topic and I will give you the matching guide and price. '
      : 'REMBOURSÉ vend des guides PDF en français sur des sujets comme le remboursement, le travail autonome, les revenus locatifs, les étudiants, la famille, la retraite, la crypto, le REER/CELI, les audits et plus — chaque prix taxes incluses, ou les 20 guides en bundle pour ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + '. Dites-moi un sujet et je vous donnerai le guide et le prix correspondants. ') + disclaimer;
  }
  // Off-topic: polite refusal + redirect, never echo the message.
  return en
    ? 'Sorry, I can only answer questions about REMBOURSÉ: the guides and prices (taxes included), the 20-guide bundle (' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + '), Interac payment to ' + INTERAC_EMAIL + ', and manual delivery within 24 hours after payment. ' + contactLine
    : 'Désolé, je peux seulement répondre aux questions sur REMBOURSÉ : les guides et les prix (taxes incluses), le bundle des 20 guides (' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + '), le paiement Interac à ' + INTERAC_EMAIL + ' et la livraison manuelle dans les 24 h suivant le paiement. ' + contactLine;
}

function handleChat(req, res) {
  return readJsonBody(req, res, (payload) => {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return sendJson(res, 400, { ok: false, error: 'Requête invalide.' });
    }
    if (honeypotTripped(payload)) { recordSuspicious(req, 'honeypot'); return sendJson(res, 400, SECURITY_GENERIC); }
    if (containsAttack(payload, 0)) { recordSuspicious(req, 'attack_pattern'); return sendJson(res, 400, SECURITY_GENERIC); }
    const lang = payload.lang === 'en' ? 'en' : 'fr';
    const message = typeof payload.message === 'string' ? payload.message.trim() : '';
    if (!message || message.length > 500) {
      return sendJson(res, 400, {
        ok: false,
        error: lang === 'en' ? 'Message required (500 characters maximum).' : 'Message requis (500 caractères maximum).',
      });
    }
    // Stateless: nothing about the conversation is stored.
    return sendJson(res, 200, { ok: true, reply: chatReply(message, lang) });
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
    return sendJson(res, 200, {
      ok: true, storage: 'email_only', orders_stored: false,
      email_configured: emailjsConfigured(), chat: true,
    });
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
  if (pathname === '/api/chat') {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Méthode non permise.' });
    if (rateLimited(req, res, 'chat', 20, 60 * 1000)) return;
    return handleChat(req, res);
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

module.exports = { server, PRODUCTS, validateOrder, buildOrderResponse, formatCAD, chatReply, emailjsConfigured };
