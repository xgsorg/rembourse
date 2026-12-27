'use strict';
/**
 * REMBOURSÉ — guides fiscaux numériques (Québec / fédéral)
 * Plain Node.js http server, zero external dependencies.
 *
 * Order model: email-only. NO IP logging. Admin-only database (King): anonymous visit counter +
 * payment/subscription records (reference, email, items, amount, status).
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
const zlib = require('zlib');
const adminDb = require('./admin-db').createAdminDb({ site: 'REMBOURSÉ', dbUrl: process.env.ADMIN_DATABASE_URL || process.env.DATABASE_URL || '' });
adminDb.init();

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const INTERAC_EMAIL = process.env.INTERAC_EMAIL || 'ligne15000@outlook.com';
const OWNER_EMAIL = 'ligne15000@outlook.com'; // order + security-alert recipient

// Stripe Checkout (optional card payment; Interac always stays available).
// Keys come from the environment ONLY — never hard-code a key here.
//   STRIPE_SECRET_KEY=sk_live_... (or rk_live_... / sk_test_... for tests)
//   STRIPE_BUSINESS_NAME=REMBOURSÉ   (optional; default REMBOURSÉ)
// The business name is sent per Checkout Session
// (branding_settings[display_name] + statement_descriptor_suffix), so each
// site shows its own business name, never King's personal name. Buttons
// appear in the order result only when configured; delivery still happens
// only after King confirms payment (Interac OR Stripe) and clicks
// Release docs. A Stripe failure never fails the order (Interac remains).
const STRIPE_DEFAULT_BUSINESS_NAME = 'REMBOURSÉ';
function stripeBusinessName() {
  const name = String(process.env.STRIPE_BUSINESS_NAME || '').trim();
  return (name || STRIPE_DEFAULT_BUSINESS_NAME).slice(0, 80);
}
function stripeConfigured() {
  return /^(sk|rk)_(live|test)_[A-Za-z0-9]+$/.test(String(process.env.STRIPE_SECRET_KEY || '').trim());
}
function stripePayment(order, reference) {
  if (!stripeConfigured()) return { enabled: false, url: null, businessName: stripeBusinessName() };
  return {
    enabled: true,
    url: null, // filled by createStripeCheckoutSession() in handleOrder
    businessName: stripeBusinessName(),
    instructions:
      'Ou payez par carte via Stripe (bouton ci-dessous) — le paiement s’affiche sous le nom « ' +
      stripeBusinessName() + ' ». Gardez votre référence ' + reference +
      ' et utilisez le même courriel (' + order.email + '). ' +
      'Livraison après confirmation du paiement, comme pour Interac.',
    instructionsEn:
      'Or pay by card via Stripe (button below) — the payment shows under the name “' +
      stripeBusinessName() + '”. Keep your reference ' + reference +
      ' and use the same email (' + order.email + '). ' +
      'Delivery after payment is confirmed, same as Interac.',
  };
}
function stripeCheckoutParams(response) {
  const business = stripeBusinessName();
  const descriptor = business.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim().slice(0, 22) || 'REMBOURSE';
  const params = new URLSearchParams();
  params.set('mode', 'payment');
  params.set('success_url', PUBLIC_BASE_URL + '/?paiement=stripe-ok&ref=' + encodeURIComponent(response.reference));
  params.set('cancel_url', PUBLIC_BASE_URL + '/?paiement=stripe-annule&ref=' + encodeURIComponent(response.reference));
  params.set('customer_email', response.email);
  params.set('client_reference_id', response.reference);
  params.set('branding_settings[display_name]', business);
  params.set('payment_intent_data[statement_descriptor_suffix]', descriptor);
  params.set('payment_intent_data[description]', business + ' — commande ' + response.reference);
  params.set('metadata[reference]', response.reference);
  params.set('metadata[site]', business);
  params.set('metadata[email]', response.email);
  response.items.forEach((line, i) => {
    const unitCents = Math.round((line.lineTotal * 100) / line.qty);
    params.set('line_items[' + i + '][quantity]', String(line.qty));
    params.set('line_items[' + i + '][price_data][currency]', String(response.currency || 'CAD').toLowerCase());
    params.set('line_items[' + i + '][price_data][unit_amount]', String(unitCents));
    params.set('line_items[' + i + '][price_data][product_data][name]', business + ' — ' + line.name);
  });
  return params;
}
async function createStripeCheckoutSession(response) {
  if (!stripeConfigured() || !response.payment || !response.payment.stripe) return null;
  const apiBase = String(process.env.STRIPE_API_BASE || 'https://api.stripe.com').replace(/\/+$/, '');
  const res = await fetch(apiBase + '/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + String(process.env.STRIPE_SECRET_KEY).trim(),
      'Content-Type': 'application/x-www-form-urlencoded',
      'Stripe-Version': String(process.env.STRIPE_API_VERSION || '2025-09-30.clover'),
      'Idempotency-Key': 'REMBOURSE-' + response.reference,
    },
    body: stripeCheckoutParams(response).toString(),
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data || typeof data.url !== 'string') {
    throw new Error('Stripe Checkout session failed (HTTP ' + res.status + ')');
  }
  const url = new URL(data.url);
  const apiOverridden = Boolean(process.env.STRIPE_API_BASE);
  if (url.protocol !== 'https:' && !apiOverridden) throw new Error('Stripe Checkout URL invalide');
  if (!apiOverridden && url.hostname !== 'checkout.stripe.com') throw new Error('Stripe Checkout URL invalide');
  response.payment.stripe.url = data.url;
  response.payment.stripe.sessionId = typeof data.id === 'string' ? data.id : null;
  return data.url;
}
const MAX_BODY_BYTES = 16 * 1024; // 16 KB
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || 'https://rembourse-production.up.railway.app').replace(/\/+$/, '');
const GUIDES_ENC_PATH = path.join(__dirname, 'guides.enc');

// Authoritative catalogue. Prices in CAD, taxes included.
// The client never sets prices — totals are always computed here.
const PRODUCTS = {
  'guide-remboursement': {
    id: 'guide-remboursement',
    name: 'Guide — Maximiser son remboursement (Québec / fédéral)',
    priceCents: 5899,
  },
  'checklist-feuillets': {
    id: 'checklist-feuillets',
    name: "Checklist — Feuillets d'impôts",
    priceCents: 2599,
  },
  'guide-travailleur-autonome': {
    id: 'guide-travailleur-autonome',
    name: 'Guide — Travailleur autonome : déductions',
    priceCents: 7799,
  },
  'guide-revenus-locatifs': {
    id: 'guide-revenus-locatifs',
    name: 'Guide — Revenus locatifs',
    priceCents: 7799,
  },
  'guide-etudiant': { id: 'guide-etudiant', name: 'Guide — Étudiant : crédits et remboursement', priceCents: 3899 },
  'guide-nouvel-arrivant': { id: 'guide-nouvel-arrivant', name: 'Guide — Nouvel arrivant au Canada', priceCents: 5899 },
  'guide-famille-enfants': { id: 'guide-famille-enfants', name: 'Guide — Famille et enfants', priceCents: 5899 },
  'guide-retraite': { id: 'guide-retraite', name: 'Guide — Retraité : pensions et crédits', priceCents: 5899 },
  'guide-crypto-investissements': { id: 'guide-crypto-investissements', name: 'Guide — Crypto et investissements', priceCents: 7799 },
  'guide-deductions-employes': { id: 'guide-deductions-employes', name: 'Guide — Déductions des employés', priceCents: 5199 },
  'guide-dons-charite': { id: 'guide-dons-charite', name: 'Guide — Dons et crédits de bienfaisance', priceCents: 3899 },
  'guide-frais-medicaux': { id: 'guide-frais-medicaux', name: 'Guide — Frais médicaux', priceCents: 3899 },
  'guide-epargne-reer-celi': { id: 'guide-epargne-reer-celi', name: 'Guide — REER, CELI et CELIAPP', priceCents: 5899 },
  'guide-premiere-maison': { id: 'guide-premiere-maison', name: 'Guide — Achat première maison', priceCents: 5899 },
  'guide-separation-divorce': { id: 'guide-separation-divorce', name: 'Guide — Séparation et divorce', priceCents: 5899 },
  'guide-handicap-ciph': { id: 'guide-handicap-ciph', name: 'Guide — Handicap et CIPH', priceCents: 5199 },
  'guide-acomptes-provisionnels': { id: 'guide-acomptes-provisionnels', name: 'Guide — Acomptes provisionnels', priceCents: 3899 },
  'guide-erreurs-redressement': { id: 'guide-erreurs-redressement', name: 'Guide — Erreurs et redressement ARC/Revenu Québec', priceCents: 5199 },
  'guide-audit-verification': { id: 'guide-audit-verification', name: 'Guide — Audit et vérification ARC / Revenu Québec', priceCents: 10399 },
  'guide-protection-audit': { id: 'guide-protection-audit', name: "Guide — Protection audit lors de la déclaration d'impôt", priceCents: 12999 },
  'guide-flip-immobilier': { id: 'guide-flip-immobilier', name: 'Guide — Flip immobilier : acheter, rénover, revendre', priceCents: 10399 },
  'guide-succession-testament': { id: 'guide-succession-testament', name: 'Guide — Succession et testament', priceCents: 7799 },
  'guide-budget-dettes': { id: 'guide-budget-dettes', name: 'Guide — Budget et dettes', priceCents: 5199 },
  'bundle-complet': {
    id: 'bundle-complet',
    name: 'Bundle complet — Les 23 guides (FR + EN)',
    priceCents: 59999,
  },
  'ebook-argent-quebec': { id: 'ebook-argent-quebec', name: "eBook — L'Argent au Québec : budget, dettes, épargne", priceCents: 7999 },
  'ebook-impots-complet': { id: 'ebook-impots-complet', name: 'eBook — Impôts Québec + fédéral : le livre complet', priceCents: 8999 },
  'ebook-travailleur-autonome': { id: 'ebook-travailleur-autonome', name: 'eBook — Devenir travailleur autonome au Québec', priceCents: 8999 },
  'ebook-immobilier': { id: 'ebook-immobilier', name: 'eBook — Immobilier : locatif, flip et impôts', priceCents: 9999 },
  'ebook-investir': { id: 'ebook-investir', name: 'eBook — Investir : REER, CELI, bourse et crypto', priceCents: 8999 },
  'ebook-entreprise': { id: 'ebook-entreprise', name: 'eBook — Entreprise : incorporation, comptabilité et taxes', priceCents: 9999 },
  'ebook-retraite-avancee': { id: 'ebook-retraite-avancee', name: 'eBook — Retraite avancée : RRQ, PSV, FERR et décaissement optimal', priceCents: 8999 },
  'ebook-succession-avancee': { id: 'ebook-succession-avancee', name: 'eBook — Succession avancée : testament, liquidateur, fiducie et impôts au décès', priceCents: 9999 },
  'ebook-flip-avance': { id: 'ebook-flip-avance', name: 'eBook — Flip immobilier avancé : acheter, rénover, revendre avec profit', priceCents: 9999 },
  'ebook-crypto-avance': { id: 'ebook-crypto-avance', name: 'eBook — Crypto avancée : investir, sécuriser et déclarer ses gains', priceCents: 8999 },
  'bundle-ebooks': {
    id: 'bundle-ebooks',
    name: 'Bundle eBooks — Les 10 eBooks premium CAD (EPUB + PDF, FR + EN)',
    priceCents: 49999,
  },
  'ebook-usa-taxes': { id: 'ebook-usa-taxes', name: 'eBook — USA Taxes: Filing, Deductions and Credits (English only, USD)', priceCents: 7999, currency: 'USD' },
  'ebook-usa-business': { id: 'ebook-usa-business', name: 'eBook — USA Business: LLC, 1099, Bookkeeping and Taxes (English only, USD)', priceCents: 8999, currency: 'USD' },
  'bundle-ebooks-usa': {
    id: 'bundle-ebooks-usa',
    name: 'Bundle eBooks USA — Les 2 eBooks USA (EPUB + PDF, English only, USD)',
    priceCents: 14999,
    currency: 'USD',
  },
  'cours-argent': { id: 'cours-argent', name: "Cours en ligne — L'Argent au Québec (4 vidéos FR/EN)", priceCents: 29999 },
  'cours-impots': { id: 'cours-impots', name: 'Cours en ligne — Impôts Québec + fédéral (4 vidéos FR/EN)', priceCents: 29999 },
  'cours-business': { id: 'cours-business', name: 'Cours en ligne — Business & travail autonome (4 vidéos FR/EN)', priceCents: 29999 },
  'cours-retraite': { id: 'cours-retraite', name: 'Cours en ligne — Retraite avancée (8 vidéos FR/EN, 30 min et plus par module)', priceCents: 44999 },
  'cours-immobilier': { id: 'cours-immobilier', name: 'Cours en ligne — Immobilier et flip avancé (8 vidéos FR/EN, 30 min et plus par module)', priceCents: 49999 },
  'cours-crypto': { id: 'cours-crypto', name: 'Cours en ligne — Crypto avancée (8 vidéos FR/EN, 30 min et plus par module)', priceCents: 44999 },
  'bundle-cours': {
    id: 'bundle-cours',
    name: 'Bundle cours — Les 6 cours vidéo CAD (FR/EN)',
    priceCents: 149999,
  },
  'cours-usa-taxes': { id: 'cours-usa-taxes', name: 'Cours en ligne — USA Taxes (8 vidéos, English only, 30+ min per module, USD)', priceCents: 39999, currency: 'USD' },
};
const GUIDE_IDS = [
  'guide-remboursement', 'checklist-feuillets', 'guide-travailleur-autonome',
  'guide-revenus-locatifs', 'guide-etudiant', 'guide-nouvel-arrivant',
  'guide-famille-enfants', 'guide-retraite', 'guide-crypto-investissements',
  'guide-deductions-employes', 'guide-dons-charite', 'guide-frais-medicaux',
  'guide-epargne-reer-celi', 'guide-premiere-maison', 'guide-separation-divorce',
  'guide-handicap-ciph', 'guide-acomptes-provisionnels', 'guide-erreurs-redressement',
  'guide-audit-verification', 'guide-protection-audit', 'guide-flip-immobilier',
  'guide-succession-testament', 'guide-budget-dettes',
];
const EBOOK_CAD_IDS = [
  'ebook-argent-quebec', 'ebook-impots-complet', 'ebook-travailleur-autonome',
  'ebook-immobilier', 'ebook-investir', 'ebook-entreprise',
  'ebook-retraite-avancee', 'ebook-succession-avancee',
  'ebook-flip-avance', 'ebook-crypto-avance',
];
const EBOOK_USA_IDS = ['ebook-usa-taxes', 'ebook-usa-business'];
const EBOOK_IDS = [...EBOOK_CAD_IDS, ...EBOOK_USA_IDS];
const COURSE_CAD_IDS = ['cours-argent', 'cours-impots', 'cours-business', 'cours-retraite', 'cours-immobilier', 'cours-crypto'];
const COURSE_USA_IDS = ['cours-usa-taxes'];
const COURSE_IDS = [...COURSE_CAD_IDS, ...COURSE_USA_IDS];
// Bundles expand ONLY to their explicit member list (never to every product).
// CAD bundles never include USA (USD) products and vice versa.
const BUNDLES = {
  'bundle-complet': GUIDE_IDS,
  'bundle-ebooks': EBOOK_CAD_IDS,
  'bundle-ebooks-usa': EBOOK_USA_IDS,
  'bundle-cours': COURSE_CAD_IDS,
};
const ebookLangs = (id) => (EBOOK_USA_IDS.includes(id) ? ['en'] : ['fr', 'en']);
const productCurrency = (prod) => (prod && prod.currency) || 'CAD';

// Product -> deliverable files inside the encrypted guides archive, with labels.
// Guides: FR PDF + EN PDF. CAD eBooks: FR PDF + EN PDF + FR EPUB + EN EPUB.
// USA eBooks: EN PDF + EN EPUB only.
const PRODUCT_PDF = {
  'guide-remboursement': 'guide-maximiser-remboursement.pdf',
  'checklist-feuillets': 'checklist-feuillets-impots.pdf',
  'guide-protection-audit': 'guide-protection-audit-declaration.pdf',
};
for (const id of GUIDE_IDS) {
  if (!PRODUCT_PDF[id]) PRODUCT_PDF[id] = id + '.pdf';
}
const PRODUCT_FILES = {};
for (const id of GUIDE_IDS) {
  PRODUCT_FILES[id] = [
    { file: PRODUCT_PDF[id], label: 'FR PDF' },
    { file: PRODUCT_PDF[id].replace(/\.pdf$/, '-en.pdf'), label: 'EN PDF' },
  ];
}
function ebookFiles(id) {
  return [
    { file: id + '.pdf', label: 'FR PDF' },
    { file: id + '-en.pdf', label: 'EN PDF' },
    { file: id + '.epub', label: 'FR EPUB' },
    { file: id + '-en.epub', label: 'EN EPUB' },
  ];
}
for (const id of EBOOK_CAD_IDS) PRODUCT_FILES[id] = ebookFiles(id);
// USA eBooks are English only: EN PDF + EN EPUB (reader serves EN, FR falls back to EN).
for (const id of EBOOK_USA_IDS) {
  PRODUCT_FILES[id] = [
    { file: id + '-en.pdf', label: 'EN PDF' },
    { file: id + '-en.epub', label: 'EN EPUB' },
  ];
}

// Videos live ONLY in the encrypted videos.enc part files and are streamed
// with a signed token naming the purchased course.
// Online courses are VIDEO LESSONS ONLY (separate from the eBooks, which are
// their own products): CAD courses 4 or 8 narrated modules FR + EN;
// USA Taxes course 8 modules EN only. EVERY module is 30+ minutes
// (King rule 2026-12-27, verified by ffprobe on all 80 videos).
// (slides + burned subtitles, written summary/checklist per module).
// No eBook file is included in a course.
const COURSES = {
  'cours-argent': {
    modules: [
      { id: 'm1', titleFr: "Module 1 — Le portrait de vos finances et le budget qui tient", titleEn: "Module 1 — Your Money Picture and a Budget That Holds",
        pointsFr: ["Portrait complet : dettes, revenus nets, dépenses réelles", "Budget en trois blocs : fixes, variables, épargne automatique", "Dépenses irrégulières provisionnées chaque mois", "Surplus dirigé consciemment, même petit"],
        pointsEn: ["Full picture: debts, net income, real spending", "Three-block budget: fixed, variable, automatic saving", "Irregular expenses provisioned monthly", "Surplus directed on purpose, even if small"] },
      { id: 'm2', titleFr: "Module 2 — Dettes, crédit et remboursement stratégique", titleEn: "Module 2 — Debt, Credit and Strategic Payoff",
        pointsFr: ["Classer les dettes par taux d'intérêt", "Avalanche ou boule de neige : une seule dette à la fois", "Minimums automatisés, paiements libérés roulés sur la suivante", "Proposition de consommateur ou faillite si la mathématique ne fonctionne plus"],
        pointsEn: ["Rank debts by interest rate", "Avalanche or snowball: one debt at a time", "Automated minimums, freed payments rolled to the next debt", "Consumer proposal or bankruptcy if the math no longer works"] },
      { id: 'm3', titleFr: "Module 3 — Fonds d'urgence et épargne automatique", titleEn: "Module 3 — Emergency Fund and Automatic Saving",
        pointsFr: ["Mini-fonds de 500 $ à 1 000 $ avant le remboursement agressif", "Objectif : 3 à 6 mois de dépenses essentielles", "Fonds liquide et séparé, idéalement dans un CELI", "Cotisation de l'employeur toujours prise"],
        pointsEn: ["Starter fund of $500 to $1,000 before aggressive payoff", "Goal: 3 to 6 months of essential expenses", "Liquid and separate, ideally in a TFSA", "Always take the employer match"] },
      { id: 'm4', titleFr: "Module 4 — CELI, REER, aides du Québec et plan 90 jours", titleEn: "Module 4 — TFSA, RRSP, Quebec Benefits and Your 90-Day Plan",
        pointsFr: ["CELI d'abord à revenu modeste, REER à revenu élevé", "Solidarité, allocation famille, ACE et crédit TPS/TVQ vérifiés", "Assurances, testament notarié et protection contre la fraude", "Plan 90 jours : portrait, budget, mini-fonds, bilan"],
        pointsEn: ["TFSA first at modest income, RRSP at high income", "Solidarity, family allowance, CCB and GST/QST credit checked", "Insurance, notarial will and fraud protection", "90-day plan: picture, budget, starter fund, review"] },
    ],
  },
  'cours-impots': {
    modules: [
      { id: 'm1', titleFr: "Module 1 — Deux déclarations : feuillets et documents", titleEn: "Module 1 — Two Returns: Slips and Documents",
        pointsFr: ["Deux déclarations : T1 fédérale et TP-1 québécoise", "Chaque revenu jumelé à son feuillet (T4/Relevé 1, T5/Relevé 3…)", "Documents de crédits rassemblés avant de produire", "Feuillets manquants cherchés en ligne, aucun montant deviné"],
        pointsEn: ["Two returns: federal T1 and Quebec TP-1", "Every income matched to its slip (T4/Relevé 1, T5/Relevé 3…)", "Credit documents gathered before filing", "Missing slips found online, no guessed amounts"] },
      { id: 'm2', titleFr: "Module 2 — Revenus et déductions sans oubli", titleEn: "Module 2 — Income and Deductions Without Missing Anything",
        pointsFr: ["Revenus sans feuillet déclarés quand même", "Déductions permises, prouvées et raisonnables", "REER : cotiser et déduire sont deux décisions", "Dépenses courantes vs dépenses en capital distinguées"],
        pointsEn: ["Income without slips still reported", "Deductions allowed, proven and reasonable", "RRSP: contributing and deducting are two decisions", "Current vs. capital expenses distinguished"] },
      { id: 'm3', titleFr: "Module 3 — Crédits, prestations et situations de vie", titleEn: "Module 3 — Credits, Benefits and Life Situations",
        pointsFr: ["Crédits non remboursables des deux paliers vérifiés", "Dons et frais médicaux optimisés (regroupement, conjoint)", "Prestations : produire chaque année, renseignements à jour", "Étudiants, familles, retraités, nouveaux arrivants"],
        pointsEn: ["Non-refundable credits from both levels checked", "Donations and medical expenses optimized (pooling, spouse)", "Benefits: file every year, information up to date", "Students, families, retirees, newcomers"] },
      { id: 'm4', titleFr: "Module 4 — Produire, vérifier, corriger et planifier", titleEn: "Module 4 — File, Verify, Correct and Plan Ahead",
        pointsFr: ["30 avril : production et paiement (15 juin autonome, solde au 30 avril)", "Résumé des deux déclarations relu avant l'envoi", "Avis de cotisation comparés, erreurs corrigées soi-même", "Planifier avant le 31 décembre : dons, pertes, REER"],
        pointsEn: ["April 30: filing and payment (June 15 self-employed, balance April 30)", "Both return summaries reviewed before sending", "Notices of assessment compared, errors self-corrected", "Plan before December 31: donations, losses, RRSP"] },
    ],
  },
  'cours-business': {
    modules: [
      { id: 'm1', titleFr: "Module 1 — Statut, forme d'entreprise et enregistrements", titleEn: "Module 1 — Status, Business Structure and Registration",
        pointsFr: ["Statut réel : contrôle, outils, risque, clientèle", "Entreprise individuelle pour démarrer, société quand les chiffres le commandent", "Immatriculation, NEQ et permis vérifiés", "Inscription TPS/TVQ au-delà du seuil de petit fournisseur"],
        pointsEn: ["Real status: control, tools, risk, clientele", "Sole proprietorship to start, corporation when the numbers call for it", "Registration, NEQ and permits checked", "GST/QST registration beyond the small-supplier threshold"] },
      { id: 'm2', titleFr: "Module 2 — Prix, facturation et tenue de livres", titleEn: "Module 2 — Pricing, Invoicing and Bookkeeping",
        pointsFr: ["Prix calculé sur les heures facturables réelles, charges incluses", "Factures complètes : numéros de taxes, échéance, conditions", "Compte d'entreprise séparé, reçus numérisés", "Réconciliation mensuelle, registres conservés six ans"],
        pointsEn: ["Price based on real billable hours, charges included", "Complete invoices: tax numbers, due date, terms", "Separate business account, digitized receipts", "Monthly reconciliation, records kept six years"] },
      { id: 'm3', titleFr: "Module 3 — Dépenses déductibles, TPS/TVQ et impôts", titleEn: "Module 3 — Deductible Expenses, GST/QST and Income Tax",
        pointsFr: ["Portion d'affaires seulement, méthode documentée", "Bureau à domicile au prorata, registre de kilométrage", "Taxes perçues séparées, remises à temps", "Provisionner impôts et RRQ dès chaque encaissement"],
        pointsEn: ["Business portion only, documented method", "Home office pro-rated, mileage log kept", "Taxes collected kept separate, remitted on time", "Provision income tax and QPP from every payment"] },
      { id: 'm4', titleFr: "Module 4 — Croissance, paie et incorporation", titleEn: "Module 4 — Growth, Payroll and Incorporation",
        pointsFr: ["Assurance invalidité et responsabilité adaptées", "Sous-traitants réellement autonomes, coût complet d'un employé", "Incorporation sur bénéfices durables, pas sur l'image", "Comptable consulté avant la fin d'année"],
        pointsEn: ["Disability and liability insurance in place", "Truly independent subcontractors, full cost of an employee", "Incorporate on lasting profits, not image", "Accountant consulted before year-end"] },
    ],
  },
  'cours-retraite': {
    modules: [
      { id: 'm1', titleFr: "Module 1 — Portrait complet et RRQ : quand commencer votre rente", titleEn: "Module 1 — Complete Picture and QPP: When to Start Your Pension",
        pointsFr: ["Portrait complet des sources de revenu", "RRQ hâtif ou reporté, après impôt", "Rente bonifiée et indexée si reportée", "Coordonner les rentes du couple"],
        pointsEn: ["Complete picture of income sources", "QPP early or deferred, after tax", "Enhanced indexed pension if deferred", "Coordinate both spouses pensions"] },
      { id: 'm2', titleFr: "Module 2 — PSV, SRG, récupération et régimes d'employeur", titleEn: "Module 2 — OAS, GIS, Clawback and Employer Plans",
        pointsFr: ["PSV reportée ou non, SRG et récupération", "Rente d'employeur ou valeur de transfert", "Fonds immobilisés et déblocage encadré", "Options au conjoint survivant"],
        pointsEn: ["OAS timing, GIS and clawback", "Employer pension or transfer value", "Locked-in funds and unlocking rules", "Survivor options examined"] },
      { id: 'm3', titleFr: "Module 3 — Fonte du REER, FERR et CELI stratégique", titleEn: "Module 3 — RRSP Meltdown, RRIF and Strategic TFSA",
        pointsFr: ["Fonte du REER pendant les années creuses", "Conversion en FERR à 71 ans", "CELI alimenté chaque année", "Retraits CELI invisibles au revenu net"],
        pointsEn: ["RRSP meltdown in low-income years", "RRIF conversion at 71", "TFSA funded every year", "TFSA withdrawals invisible to net income"] },
      { id: 'm4', titleFr: "Module 4 — Ordre de décaissement et stratégies de couple", titleEn: "Module 4 — Drawdown Order and Couple Strategies",
        pointsFr: ["Ordre de décaissement annuel", "Fractionnement du revenu de pension", "Localisation d'actifs", "Plan testé avec un seul revenu"],
        pointsEn: ["Annual drawdown order", "Pension income splitting", "Asset location", "Plan tested on one income"] },
      { id: 'm5', titleFr: "Module 5 — Maison, immeubles, santé et longévité", titleEn: "Module 5 — Home, Properties, Health and Longevity",
        pointsFr: ["Résidence principale et immeubles locatifs", "Année de vente choisie délibérément", "Réserve pour soins et maintien à domicile", "Rentes viagères comme assurance longévité"],
        pointsEn: ["Principal residence and rental properties", "Sale year chosen deliberately", "Reserve for care and home support", "Life annuities as longevity insurance"] },
      { id: 'm6', titleFr: "Module 6 — Impôt au décès et plan annuel de décaissement", titleEn: "Module 6 — Tax at Death and Annual Drawdown Plan",
        pointsFr: ["Disposition réputée au décès", "FERR inclus au revenu sauf roulement", "CELI transmis sans impôt", "Plan d'une page revu chaque automne"],
        pointsEn: ["Deemed disposition at death", "RRIF taxed unless rolled over", "TFSA transferred tax-free", "One-page plan reviewed every fall"] },
      { id: 'm7', titleFr: "Module 7 — Approfondissement : crédits, frais médicaux et cas pratiques", titleEn: "Module 7 — Deep Dive: Credits, Medical Expenses and Case Studies",
        pointsFr: ["Crédits d'aînés et frais médicaux regroupés", "Solidarité, PSV et prestations vérifiées", "Études de cas complètes chiffrées", "Erreurs fréquentes évitées"],
        pointsEn: ["Seniors credits and pooled medical expenses", "Solidarity, OAS and benefits checked", "Complete case studies with numbers", "Frequent mistakes avoided"] },
      { id: 'm8', titleFr: "Module 8 — Atelier avancé : douze points de contrôle et révision annuelle", titleEn: "Module 8 — Advanced Workshop: Twelve Checkpoints and Annual Review",
        pointsFr: ["Douze points de contrôle un par un", "Trois priorités datées en 90 jours", "Révision annuelle avant le 31 décembre", "Documents et bénéficiaires à jour"],
        pointsEn: ["Twelve checkpoints one by one", "Three dated priorities in 90 days", "Annual review before December 31", "Documents and beneficiaries up to date"] },
    ],
  },
  'cours-immobilier': {
    modules: [
      { id: 'm1', titleFr: "Module 1 — Le flip comme entreprise et trouver les aubaines", titleEn: "Module 1 — Flipping as a Business and Finding Deals",
        pointsFr: ["Flip comme entreprise, pas placement passif", "Vendeurs motivés et problèmes solvables", "Profit sécurisé à l'achat", "Canaux d'approvisionnement construits"],
        pointsEn: ["Flipping as a business, not passive investing", "Motivated sellers and solvable problems", "Profit secured at purchase", "Deal channels built systematically"] },
      { id: 'm2', titleFr: "Module 2 — Analyser le deal et diligence : prix maximum d'achat", titleEn: "Module 2 — Analyzing the Deal and Diligence: Maximum Purchase Price",
        pointsFr: ["Valeur après rénovation prudente", "Prix maximum calculé à rebours", "Inspection structure, eau, toiture", "Zonage, condo et locataires vérifiés"],
        pointsEn: ["Conservative after-repair value", "Maximum price calculated backwards", "Structure, water and roof inspected", "Zoning, condo and tenants checked"] },
      { id: 'm3', titleFr: "Module 3 — Estimer les rénovations et gérer entrepreneurs et chantier", titleEn: "Module 3 — Estimating Renovations and Managing Contractors and Site",
        pointsFr: ["Budget poste par poste avec réserve", "Finition calibrée sur le quartier", "Entrepreneurs licenciés et assurés", "Permis et échéancier hebdomadaire"],
        pointsEn: ["Line-by-line budget with contingency", "Finish level calibrated to the area", "Licensed and insured contractors", "Permits and weekly schedule"] },
      { id: 'm4', titleFr: "Module 4 — Financement, assurance et risques du chantier", titleEn: "Module 4 — Financing, Insurance and Job-Site Risks",
        pointsFr: ["Coût complet du capital calculé", "Prêteur privé seulement si projet rapide", "Assurance chantier et vacance", "Liquidité personnelle jamais tout engagée"],
        pointsEn: ["Full cost of capital calculated", "Private lender only if project is fast", "Construction and vacancy insurance", "Personal liquidity never fully committed"] },
      { id: 'm5', titleFr: "Module 5 — Vendre : prix, présentation, négociation et fiscalité", titleEn: "Module 5 — Selling: Price, Presentation, Negotiation and Taxation",
        pointsFr: ["Prix d'affichage calibré", "Présentation impeccable et déclaration complète", "Revenu d'entreprise ou gain en capital", "Règle anti-flip de 365 jours"],
        pointsEn: ["Calibrated list price", "Impeccable presentation, complete declaration", "Business income or capital gain", "365-day anti-flipping rule"] },
      { id: 'm6', titleFr: "Module 6 — TPS/TVQ, structure et croissance sans se brûler", titleEn: "Module 6 — GST/QST, Structure and Growing Without Burning Out",
        pointsFr: ["Rénovation majeure et TPS/TVQ", "Crédits de taxe sur les intrants", "Structure choisie avant l'achat", "Systèmes et partenaires écrits"],
        pointsEn: ["Substantial renovation and GST/QST", "Input tax credits managed", "Structure chosen before buying", "Systems and written partnerships"] },
      { id: 'm7', titleFr: "Module 7 — Approfondissement : locatif, première maison et cas pratiques", titleEn: "Module 7 — Deep Dive: Rentals, First Home and Case Studies",
        pointsFr: ["Revenu locatif et sortie de secours", "Première maison et programmes d'aide", "Études de cas complètes chiffrées", "Erreurs fréquentes évitées"],
        pointsEn: ["Rental income and backup exit", "First home and assistance programs", "Complete case studies with numbers", "Frequent mistakes avoided"] },
      { id: 'm8', titleFr: "Module 8 — Atelier avancé : journal de projet et révision annuelle", titleEn: "Module 8 — Advanced Workshop: Project Journal and Annual Review",
        pointsFr: ["Journal de projet prévu contre réel", "Douze points de contrôle un par un", "Liquidités pour traverser les cycles", "Refuser les projets médiocres"],
        pointsEn: ["Project journal: planned versus actual", "Twelve checkpoints one by one", "Liquidity to survive cycles", "Refusing mediocre deals"] },
    ],
  },
  'cours-crypto': {
    modules: [
      { id: 'm1', titleFr: "Module 1 — Ce que vous achetez et plateformes d'échange au Canada", titleEn: "Module 1 — What You Are Buying and Canadian Exchanges",
        pointsFr: ["Un jeton n'est pas une action", "Familles de cryptoactifs distinguées", "Plateformes canadiennes vérifiées", "Frais complets et retraits comparés"],
        pointsEn: ["A token is not a stock", "Cryptoasset families distinguished", "Canadian exchanges verified", "Full fees and withdrawals compared"] },
      { id: 'm2', titleFr: "Module 2 — Portefeuilles, clés et acheter avec méthode", titleEn: "Module 2 — Wallets, Keys and Buying with Method",
        pointsFr: ["Phrase de récupération hors ligne", "Portefeuille matériel pour grosses sommes", "Taille de position survivant à une chute", "Achats périodiques et rééquilibrage"],
        pointsEn: ["Recovery phrase offline", "Hardware wallet for large amounts", "Position size surviving a crash", "Periodic purchases and rebalancing"] },
      { id: 'm3', titleFr: "Module 3 — Comptes enregistrés, jalonnement et finance décentralisée", titleEn: "Module 3 — Registered Accounts, Staking and Decentralized Finance",
        pointsFr: ["Produits cotés admissibles en REER/CELI", "Jalonnement : récompenses imposables", "Finance décentralisée et ses risques", "Source du rendement comprise"],
        pointsEn: ["Eligible listed products in RRSP/TFSA", "Staking rewards taxable on receipt", "Decentralized finance and its risks", "Source of yield understood"] },
      { id: 'm4', titleFr: "Module 4 — Fiscalité canadienne : dispositions et coût moyen", titleEn: "Module 4 — Canadian Taxation: Dispositions and Average Cost",
        pointsFr: ["Chaque échange est une disposition", "Coût moyen pondéré calculé", "Perte apparente évitée", "Registre complet conservé"],
        pointsEn: ["Every swap is a disposition", "Weighted average cost calculated", "Superficial loss avoided", "Complete records kept"] },
      { id: 'm5', titleFr: "Module 5 — Arnaques, jetons stables et usages réels", titleEn: "Module 5 — Scams, Stablecoins and Real Uses",
        pointsFr: ["Arnaques : rendement garanti et pression", "Autorisations de contrats révoquées", "Jetons stables pas assurés", "Payer en crypto est une disposition"],
        pointsEn: ["Scams: guaranteed returns and pressure", "Contract approvals revoked", "Stablecoins are not insured deposits", "Paying in crypto is a disposition"] },
      { id: 'm6', titleFr: "Module 6 — NFT, spéculation et plan crypto en une page", titleEn: "Module 6 — NFTs, Speculation and Your One-Page Crypto Plan",
        pointsFr: ["NFT illiquides, droits limités", "Budget de divertissement perdable", "Distribution et déblocages examinés", "Plan crypto en une page"],
        pointsEn: ["Illiquid NFTs, limited rights", "Losable entertainment budget", "Distribution and unlocks examined", "One-page crypto plan"] },
      { id: 'm7', titleFr: "Module 7 — Approfondissement : investissements, audit et cas pratiques", titleEn: "Module 7 — Deep Dive: Investing, Audit and Case Studies",
        pointsFr: ["Investir simple et fiscalement efficace", "Audit et vérification : registres prêts", "Études de cas complètes chiffrées", "Erreurs fréquentes évitées"],
        pointsEn: ["Simple tax-efficient investing", "Audit ready records", "Complete case studies with numbers", "Frequent mistakes avoided"] },
      { id: 'm8', titleFr: "Module 8 — Atelier avancé : sécurité, registres et révision annuelle", titleEn: "Module 8 — Advanced Workshop: Security, Records and Annual Review",
        pointsFr: ["Sécurité et restauration testées", "Douze points de contrôle un par un", "Gains et pertes planifiés avant le 31 décembre", "Transmission aux héritiers documentée"],
        pointsEn: ["Security and recovery tested", "Twelve checkpoints one by one", "Gains and losses planned before December 31", "Inheritance transfer documented"] },
    ],
  },
  'cours-usa-taxes': {
    langs: ['en'],
    modules: [
      { id: 'm1', titleFr: "Module 1 — How the Federal System Works and Filing Status", titleEn: "Module 1 — How the Federal System Works and Filing Status",
        pointsFr: ["Income, deductions, credits and payments in order", "Filing status sets brackets and eligibility", "Dependents drive major benefits", "Marginal rate on the next dollar"],
        pointsEn: ["Income, deductions, credits and payments in order", "Filing status sets brackets and eligibility", "Dependents drive major benefits", "Marginal rate on the next dollar"] },
      { id: 'm2', titleFr: "Module 2 — Wages, Withholding and Self-Employment Income", titleEn: "Module 2 — Wages, Withholding and Self-Employment Income",
        pointsFr: ["W-2 boxes matched to pay stubs", "W-4 withholding matched to liability", "Self-employment tax from first payment", "Quarterly estimates in safe harbor"],
        pointsEn: ["W-2 boxes matched to pay stubs", "W-4 withholding matched to liability", "Self-employment tax from first payment", "Quarterly estimates in safe harbor"] },
      { id: 'm3', titleFr: "Module 3 — Standard Deduction, Itemizing and Credits That Pay", titleEn: "Module 3 — Standard Deduction, Itemizing and Credits That Pay",
        pointsFr: ["Standard deduction or itemizing computed yearly", "Bunching deductions into alternating years", "Child and dependent credits documented", "Education, energy and earned income credits"],
        pointsEn: ["Standard deduction or itemizing computed yearly", "Bunching deductions into alternating years", "Child and dependent credits documented", "Education, energy and earned income credits"] },
      { id: 'm4', titleFr: "Module 4 — Capital Gains, Dividends and Investment Taxes", titleEn: "Module 4 — Capital Gains, Dividends and Investment Taxes",
        pointsFr: ["Long-term gains at preferential rates", "Losses offset gains, excess carried forward", "Wash sale window respected", "Asset location compared after tax"],
        pointsEn: ["Long-term gains at preferential rates", "Losses offset gains, excess carried forward", "Wash sale window respected", "Asset location compared after tax"] },
      { id: 'm5', titleFr: "Module 5 — Retirement Accounts and Real Estate Taxes", titleEn: "Module 5 — Retirement Accounts and Real Estate Taxes",
        pointsFr: ["Employer match captured in full", "Pre-tax versus Roth by bracket", "Health savings account triple advantage", "Main home exclusion and rental depreciation"],
        pointsEn: ["Employer match captured in full", "Pre-tax versus Roth by bracket", "Health savings account triple advantage", "Main home exclusion and rental depreciation"] },
      { id: 'm6', titleFr: "Module 6 — State Taxes, IRS Notices and Fixing Mistakes", titleEn: "Module 6 — State Taxes, IRS Notices and Fixing Mistakes",
        pointsFr: ["Multi-state filing obligations identified", "Domicile change made real and documented", "IRS notices answered by deadline", "Errors amended within allowed period"],
        pointsEn: ["Multi-state filing obligations identified", "Domicile change made real and documented", "IRS notices answered by deadline", "Errors amended within allowed period"] },
      { id: 'm7', titleFr: "Module 7 — Deep Dive: Refunds, Deductions and Case Studies", titleEn: "Module 7 — Deep Dive: Refunds, Deductions and Case Studies",
        pointsFr: ["Refund mechanics and W-4 correction", "Deductions and credits deep dive", "Complete case studies with numbers", "Frequent mistakes avoided"],
        pointsEn: ["Refund mechanics and W-4 correction", "Deductions and credits deep dive", "Complete case studies with numbers", "Frequent mistakes avoided"] },
      { id: 'm8', titleFr: "Module 8 — Advanced Workshop: Records, Routines and Annual Tax Plan", titleEn: "Module 8 — Advanced Workshop: Records, Routines and Annual Tax Plan",
        pointsFr: ["Records folder and identity protection", "November projection before year-end", "Contributions, harvesting and bunching timed", "Lifetime tax minimized accurately"],
        pointsEn: ["Records folder and identity protection", "November projection before year-end", "Contributions, harvesting and bunching timed", "Lifetime tax minimized accurately"] },
    ],
  },
};
for (const id of COURSE_IDS) PRODUCT_FILES[id] = []; // video lessons only, no downloadable file
const courseLangs = (courseId) => (COURSES[courseId] && COURSES[courseId].langs) || ['fr', 'en'];
function courseVideoFile(courseId, moduleId, lang) {
  // EN-only courses (USA) always serve the English video, even if FR is requested.
  const effective = courseLangs(courseId).includes(lang) ? lang : courseLangs(courseId)[0];
  return courseId + '-' + moduleId + '-' + effective + '.mp4';
}
// Backward-compatible filename lists (guides FR/EN PDFs, eBooks 4 files).
const PRODUCT_PDFS = {};
for (const id of Object.keys(PRODUCT_FILES)) {
  PRODUCT_PDFS[id] = PRODUCT_FILES[id].map((f) => f.file);
}
function expandProductIds(ids) {
  const out = [];
  for (const id of ids || []) {
    if (BUNDLES[id]) out.push(...BUNDLES[id]);
    else if (PRODUCTS[id]) out.push(id);
  }
  return [...new Set(out)];
}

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
  const body = (sections || []).filter((s) => (s.rows && s.rows.length) || s.raw).map((s) =>
    '<h2 style="margin:22px 0 0;padding:9px 14px;background:#0a2342;color:#e8c766;font-size:14px;letter-spacing:.4px;text-transform:uppercase;border-radius:8px 8px 0 0;">' + escapeHtml(s.title) + '</h2>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;border:1px solid #dde5ee;border-top:none;">' + renderRows(s.rows || []) + '</table>' + (s.raw || '')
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
async function sendEmailJS({ name, email, replyTo, subject, message, htmlMessage, toEmail }) {
  const validReply = replyTo && EMAIL_RE.test(replyTo) ? replyTo : OWNER_EMAIL;
  const params = {
    name: name || 'REMBOURSÉ', from_name: 'REMBOURSÉ', brand: 'REMBOURSÉ',
    email: email && EMAIL_RE.test(email) ? email : validReply,
    reply_to: validReply,
    to_email: toEmail && EMAIL_RE.test(toEmail) ? toEmail : OWNER_EMAIL,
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
function formatMoney(cents, currency) {
  return currency === 'USD' ? '$' + (cents / 100).toFixed(2) : formatCAD(cents);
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
  if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 40) {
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

  const currencies = new Set([...merged.keys()].map((id) => productCurrency(PRODUCTS[id])));
  if (currencies.size > 1) {
    return { error: 'Une seule devise par commande (CAD ou USD) : retirez les produits dans l\'autre devise. / One currency per order (CAD or USD): remove the products in the other currency.' };
  }
  const currency = [...currencies][0] || 'CAD';
  const lines = [...merged.entries()].map(([id, qty]) => {
    const p = PRODUCTS[id];
    return {
      id,
      name: p.name,
      qty,
      currency,
      unitPrice: p.priceCents / 100,
      lineTotal: (p.priceCents * qty) / 100,
    };
  });
  const totalCents = lines.reduce((sum, l) => sum + PRODUCTS[l.id].priceCents * l.qty, 0);
  return { name, email, lines, totalCents, currency };
}

function buildOrderResponse(order) {
  const reference = makeReference();
  const total = order.totalCents / 100;
  const currency = order.currency || 'CAD';
  const usd = currency === 'USD';
  const fmt = (c) => formatMoney(c, currency);
  const interacMessage = reference + ' — ' + order.email;
  const stripe = stripePayment(order, reference);
  const payNote = usd
    ? 'Prices are in USD. Payment is by Interac e-Transfer (Canada) to ' + INTERAC_EMAIL +
      ': send the CAD equivalent of ' + fmt(order.totalCents) + ' USD and write the reference in the transfer message. ' +
      'If you cannot send an Interac e-Transfer, email ' + INTERAC_EMAIL + ' with your reference before paying.'
    : 'Paiement : virement Interac de ' + fmt(order.totalCents) + ' à ' + INTERAC_EMAIL;

  const mailLines = [
    usd ? 'Hello,' : 'Bonjour,',
    '',
    usd ? 'I am placing an order on REMBOURSÉ (USA products, English only).' : 'Je passe une commande sur REMBOURSÉ.',
    '',
    (usd ? 'Order reference: ' : 'Référence de commande : ') + reference,
    (usd ? 'Name: ' : 'Nom : ') + order.name,
    (usd ? 'Delivery email: ' : 'Courriel de livraison : ') + order.email,
    '',
    usd ? 'Products ordered:' : 'Produits commandés :',
    ...order.lines.map(
      (l) => '- ' + l.name + ' x' + l.qty + ' — ' + fmt(Math.round(l.lineTotal * 100)) + ' ' + currency
    ),
    '',
    (usd ? 'Total: ' : 'Total (taxes incluses) : ') + fmt(order.totalCents) + ' ' + currency,
    '',
    payNote,
    (usd ? 'Transfer message: ' : 'Message du virement : ') + interacMessage,
    ...(stripe.enabled ? [usd
      ? 'Or pay by card via Stripe (button shown after ordering on the site, display name: ' + stripeBusinessName() + '), same email, reference ' + reference + '. Interac remains available first.'
      : 'Ou paiement par carte via Stripe (bouton affiché après la commande sur le site, nom affiché : ' + stripeBusinessName() + '), même courriel, référence ' + reference + '.'] : []),
    '',
    usd ? 'Please email my products and access links after payment is received (within 24 hours).'
        : 'Merci de m’envoyer mes documents par courriel après réception du paiement (délai 24 h).',
  ];
  const mailto =
    'mailto:' + INTERAC_EMAIL +
    '?subject=' + encodeURIComponent('Commande ' + reference + ' — REMBOURSÉ') +
    '&body=' + encodeURIComponent(mailLines.join('\n'));

  return {
    ok: true,
    emailed: false,
    reference,
    name: order.name,
    email: order.email,
    items: order.lines,
    total,
    totalFormatted: fmt(order.totalCents),
    currency,
    taxesIncluded: !usd,
    payment: {
      method: 'Interac e-Transfer',
      to: INTERAC_EMAIL,
      amount: total,
      amountFormatted: fmt(order.totalCents),
      currency,
      autodeposit: true,
      message: interacMessage,
      stripe,
      instructions: usd
        ? payNote + ' Transfer message: ' + interacMessage
        : 'Envoyez un virement Interac de ' + fmt(order.totalCents) + ' CAD à ' + INTERAC_EMAIL +
          ' (dépôt automatique activé, aucune question de sécurité). Dans le message du virement, ' +
          'indiquez obligatoirement : ' + interacMessage,
    },
    delivery: usd
      ? 'Delivery by email to ' + order.email + ' after payment is received, within 24 hours.'
      : 'Livraison manuelle par courriel à ' + order.email +
        ' après réception du paiement, dans un délai de 24 h.',
    mailto,
    nextSteps: usd ? [
      '1. Send your order by email (button below) or write to ' + INTERAC_EMAIL + ' with reference ' + reference + '.',
      '2. ' + payNote + ' Transfer message: ' + interacMessage,
      '3. You will receive your products and access links by email within 24 hours after payment is received.',
    ] : [
      '1. Cliquez sur le bouton pour envoyer votre commande par courriel (ou écrivez à ' + INTERAC_EMAIL + ' avec la référence ' + reference + ').',
      '2. Envoyez le virement Interac de ' + fmt(order.totalCents) + ' à ' + INTERAC_EMAIL + ' avec le message : ' + interacMessage,
      '3. Vous recevrez vos documents (guides, eBooks et accès aux cours) par courriel dans les 24 h suivant la réception du paiement.',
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
  const cur = response.currency || 'CAD';
  const fmt = (c) => formatMoney(c, cur);
  const itemLines = response.items.map(
    (l) => '- ' + l.name + ' x' + l.qty + ' — ' + fmt(Math.round(l.lineTotal * 100)) + ' ' + cur
  );
  let releaseSection = null, releaseLines = [];
  if (releaseConfigured()) {
    const token = signToken({
      t: 'release', r: response.reference, e: response.email, n: response.name,
      i: expandProductIds(response.items.map((l) => l.id)),
      tot: Math.round(response.total * 100), cur, exp: Date.now() + 30 * 24 * 3600 * 1000,
    });
    const url = PUBLIC_BASE_URL + '/release?token=' + encodeURIComponent(token);
    releaseLines = ['', 'RELEASE DOCS (après réception du paiement Interac ou Stripe seulement) :', url];
    releaseSection = {
      title: '🚀 Release docs',
      rows: [['', 'Quand le paiement (Interac ou Stripe) est reçu/confirmé, cliquez le bouton : le client recevra ses documents par courriel automatiquement (📖 lecture en ligne des eBooks sans téléchargement, PDF/EPUB optionnels, et accès aux cours vidéo). Lien valide 30 jours, ne le partagez pas.']],
      raw: '<div style="padding:16px 14px;"><a href="' + escapeHtml(url) + '" style="display:inline-block;background:#0a2342;color:#e8c766;' +
        'padding:15px 22px;border-radius:10px;text-decoration:none;font-weight:bold;font-size:16px;">✅ Paiement reçu — Release docs</a></div>',
    };
  }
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
    'Total : ' + response.totalFormatted + ' ' + cur + (cur === 'USD' ? ' (USD — recevoir l\'équivalent CAD par Interac)' : ' (taxes incluses)'),
    'Paiement : virement Interac de ' + response.totalFormatted + ' ' + cur + ' à ' + INTERAC_EMAIL + ' (dépôt automatique)',
    'Message du virement : ' + response.payment.message,
    '',
    'Après réception du paiement : cliquez Release docs, le client reçoit ses liens de téléchargement et d\'accès aux cours par courriel.',
    ...releaseLines,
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
        ...response.items.map((l) => [l.name + ' x' + l.qty, fmt(Math.round(l.lineTotal * 100)) + ' ' + cur]),
        ['Total', response.totalFormatted + ' ' + cur, true],
      ],
    },
    {
      title: '💳 Paiement Interac',
      rows: [
        ['Montant à recevoir', response.totalFormatted + ' ' + cur, true],
        ['Envoyé à', INTERAC_EMAIL + ' (dépôt automatique)'],
        ['Message du virement', response.payment.message],
      ],
    },
    {
      title: '📧 Livraison',
      rows: [['Délai', 'Après réception du paiement : cliquez Release docs ci-dessous, le client reçoit ses liens de téléchargement et d\'accès aux cours par courriel.']],
    },
    ...(releaseSection ? [releaseSection] : []),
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


// --- Release docs (King confirms payment, client gets download links) ----
// PDFs live ONLY as guides.enc: AES-256-GCM encrypted archive committed to
// the (public) repo — unreadable without REMBOURSE_SECRET, which exists
// only as a Railway env var. Order email to the owner carries a signed
// release link (HMAC, 30 days, no password). King clicks it ONLY after
// seeing the Interac payment, confirms on the page, and the server emails
// the client signed download links (14 days). Downloads decrypt in memory
// and serve the PDF only with a valid token naming that product.
// Nothing is stored: released refs are remembered in memory only to stop
// an accidental double-click (reset on redeploy; re-release just re-emails).
function masterSecret() {
  const v = String(process.env.REMBOURSE_SECRET || '').trim();
  return v.length >= 32 ? v : null;
}
function deriveKey(label) {
  return Buffer.from(crypto.hkdfSync('sha256', masterSecret(), 'rembourse', label, 32));
}
function releaseConfigured() {
  return !!masterSecret() && fs.existsSync(GUIDES_ENC_PATH);
}
function b64url(buf) { return Buffer.from(buf).toString('base64url'); }
function signToken(payload) {
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', deriveKey('token')).update(body).digest();
  return body + '.' + b64url(sig);
}
function verifyToken(token, type) {
  if (!masterSecret() || typeof token !== 'string' || token.length > 4000) return null;
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra) return null;
  const expected = crypto.createHmac('sha256', deriveKey('token')).update(body).digest();
  let given; try { given = Buffer.from(sig, 'base64url'); } catch { return null; }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  let payload; try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
  if (!payload || payload.t !== type) return null;
  if (!Number.isFinite(payload.exp) || Date.now() > payload.exp) return null;
  if (!EMAIL_RE.test(String(payload.e || ''))) return null;
  if (!Array.isArray(payload.i) || !payload.i.length || payload.i.length > 40) return null;
  if (!payload.i.every((id) => PRODUCTS[id] && !BUNDLES[id])) return null;
  if (typeof payload.r !== 'string' || !/^REMBOURSE-[A-Z0-9]{6}$/.test(payload.r)) return null;
  return payload;
}
let guidesCache = null;
function loadGuides() {
  if (guidesCache) return guidesCache;
  const raw = fs.readFileSync(GUIDES_ENC_PATH);
  if (raw.subarray(0, 4).toString() !== 'RMB1') throw new Error('archive invalide');
  const iv = raw.subarray(4, 16), tag = raw.subarray(16, 32), data = raw.subarray(32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey('guides'), iv);
  decipher.setAuthTag(tag);
  const plain = zlib.gunzipSync(Buffer.concat([decipher.update(data), decipher.final()]));
  guidesCache = JSON.parse(plain.toString('utf8')).files;
  return guidesCache;
}
const releasedRefs = new Set();
function releasePage(title, inner, status) {
  return {
    status: status || 200,
    html: '<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + escapeHtml(title) + ' — REMBOURSÉ</title>' +
      '<style>body{font-family:Arial,sans-serif;background:#eef2f7;margin:0;padding:24px 12px;color:#1a2733}' +
      '.card{max-width:620px;margin:0 auto;background:#fff;border-radius:12px;padding:28px;border:1px solid #d7e1ec}' +
      'h1{color:#0a2342;font-size:24px}.warn{background:#fdf3d7;border:1px solid #c9a227;padding:14px;border-radius:8px;line-height:1.5}' +
      '.ok{background:#e6f6ec;border:1px solid #2e9e5b;padding:14px;border-radius:8px;line-height:1.5}' +
      'button{background:#0a2342;color:#e8c766;border:0;padding:16px 22px;font-size:18px;font-weight:bold;border-radius:10px;cursor:pointer;width:100%}' +
      'li{margin:6px 0;line-height:1.5}</style><div class="card">' + inner + '</div></html>',
  };
}
function sendReleasePage(res, page) {
  const headers = { ...securityHeaders(), 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
  headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
  res.writeHead(page.status, headers);
  res.end(page.html);
}
function handleReleaseGet(req, res, url) {
  const payload = verifyToken(url.searchParams.get('token') || '', 'release');
  if (!payload) return sendReleasePage(res, releasePage('Lien invalide',
    '<h1>Lien invalide ou expiré</h1><p>Ce lien de libération n\'est plus valide (30 jours). Vérifiez le courriel de commande le plus récent.</p>', 403));
  const items = payload.i.map((id) => '<li>' + escapeHtml(PRODUCTS[id].name) + '</li>').join('');
  const already = releasedRefs.has(payload.r);
  return sendReleasePage(res, releasePage('Release docs',
    '<h1>Release docs — ' + escapeHtml(payload.r) + '</h1>' +
    '<p><strong>Client :</strong> ' + escapeHtml(payload.n || '') + ' (' + escapeHtml(payload.e) + ')<br>' +
    '<strong>Total commandé :</strong> ' + formatMoney(payload.tot || 0, payload.cur || 'CAD') + ' ' + escapeHtml(payload.cur || 'CAD') + '</p><ul>' + items + '</ul>' +
    (already
      ? '<p class="ok">✅ Déjà libéré : le client a reçu ses liens (lecture en ligne, téléchargement, cours) par courriel.</p>'
      : '<p class="warn">⚠️ Cliquez seulement si vous avez <strong>reçu le virement Interac</strong> de ' + formatMoney(payload.tot || 0, payload.cur || 'CAD') + ' ' + escapeHtml(payload.cur || 'CAD') +
        ' avec la référence ' + escapeHtml(payload.r) + '. Le client recevra immédiatement ses liens de téléchargement par courriel.</p>' +
        '<form method="POST" action="/release/confirm"><input type="hidden" name="token" value="' +
        escapeHtml(url.searchParams.get('token')) + '"><button type="submit">✅ Paiement reçu — Release docs</button></form>')));
}
function handleReleaseConfirm(req, res) {
  let size = 0; const chunks = [];
  req.on('data', (c) => { size += c.length; if (size <= MAX_BODY_BYTES) chunks.push(c); });
  req.on('end', async () => {
    const token = new URLSearchParams(Buffer.concat(chunks).toString('utf8')).get('token') || '';
    const payload = verifyToken(token, 'release');
    if (!payload) return sendReleasePage(res, releasePage('Lien invalide', '<h1>Lien invalide ou expiré</h1>', 403));
    if (releasedRefs.has(payload.r)) {
      return sendReleasePage(res, releasePage('Déjà libéré', '<h1>✅ Déjà libéré</h1><p>Le client a déjà reçu ses liens.</p>'));
    }
    if (!emailjsConfigured() || !releaseConfigured()) {
      return sendReleasePage(res, releasePage('Non configuré',
        '<h1>Envoi non configuré</h1><p>Le courriel automatique n\'est pas configuré sur le serveur. Envoyez les documents manuellement à ' + escapeHtml(payload.e) + '.</p>', 503));
    }
    const hasCourse = payload.i.some((id) => COURSES[id]);
    const hasEbook = payload.i.some((id) => EBOOK_IDS.includes(id));
    const validDays = hasCourse ? 365 : 14;
    const downloadToken = signToken({
      t: 'download', r: payload.r, e: payload.e, n: payload.n, i: payload.i,
      exp: Date.now() + validDays * 24 * 3600 * 1000,
    });
    // eBooks: the online reader is the PRIMARY link (no download needed,
    // FR/EN toggle on the page); PDF/EPUB downloads stay secondary below.
    // Guides and courses keep their exact existing links and labels.
    const readerLinks = payload.i.filter((id) => EBOOK_IDS.includes(id)).map((id) => {
      const usa = EBOOK_USA_IDS.includes(id);
      return {
        kind: 'reader',
        name: '📖 Lire en ligne / Read online : ' + PRODUCTS[id].name +
          (usa ? ' (English only — no download needed)' : ' (FR/EN — aucun téléchargement nécessaire)'),
        url: PUBLIC_BASE_URL + '/lire?token=' + encodeURIComponent(downloadToken) +
          '&p=' + encodeURIComponent(id) + '&lang=' + (usa ? 'en' : 'fr'),
      };
    });
    const links = payload.i.flatMap((id) => PRODUCT_FILES[id].map((f) => ({
      kind: EBOOK_IDS.includes(id) ? 'download-ebook' : 'download',
      name: PRODUCTS[id].name + ' (' + f.label + ')',
      url: PUBLIC_BASE_URL + '/download?token=' + encodeURIComponent(downloadToken) +
        '&p=' + encodeURIComponent(id) + '&f=' + encodeURIComponent(f.file),
    })));
    const courseLinks = payload.i.filter((id) => COURSES[id]).map((id) => ({
      kind: 'course',
      name: PRODUCTS[id].name + ' — accès aux vidéos / video access',
      url: PUBLIC_BASE_URL + '/cours?token=' + encodeURIComponent(downloadToken) +
        '&c=' + encodeURIComponent(id),
    }));
    const allLinks = [...readerLinks, ...courseLinks, ...links];
    const subject = 'Vos documents REMBOURSÉ — ' + payload.r;
    const message = [
      'Bonjour ' + (payload.n || '') + ',',
      '',
      'Merci pour votre commande ' + payload.r + '. Voici vos documents en français (FR) et en anglais (EN)' +
        (hasCourse ? ', avec accès à vos cours vidéo (leçons narrées avec diapositives et sous-titres, FR + EN)' : '') +
        ' — liens valides ' + validDays + ' jours' +
        (hasEbook ? ' :' : ', téléchargez vos fichiers et gardez-les :'),
      ...(hasEbook ? [
        '',
        '📖 Vos eBooks se lisent en ligne avec le lien « Lire en ligne » ci-dessous (FR/EN; eBooks USA en anglais seulement) — aucun téléchargement nécessaire. Les fichiers PDF/EPUB restent disponibles en téléchargement optionnel, plus bas.',
      ] : []),
      '',
      ...allLinks.map((l) => '- ' + l.name + '\n  ' + l.url),
      '',
      'Le contenu est de l\'information générale seulement, pas un avis fiscal personnalisé.',
      'Une question? Répondez à ce courriel ou écrivez à ' + OWNER_EMAIL + '.',
    ].join('\n');
    const raw = '<div style="padding:16px 14px;">' + allLinks.map((l) => {
      if (l.kind === 'reader') {
        return '<p style="margin:0 0 14px;"><a href="' + escapeHtml(l.url) + '" style="display:inline-block;background:#c9a227;color:#0a2342;' +
          'padding:16px 22px;border-radius:10px;text-decoration:none;font-weight:bold;font-size:17px;">' + escapeHtml(l.name) + '</a></p>';
      }
      if (l.kind === 'download-ebook') {
        return '<p style="margin:0 0 10px;"><a href="' + escapeHtml(l.url) + '" style="display:inline-block;background:#ffffff;color:#14365e;' +
          'border:2px solid #14365e;padding:10px 16px;border-radius:9px;text-decoration:none;font-weight:bold;font-size:14px;">⬇ Télécharger : ' + escapeHtml(l.name) + '</a></p>';
      }
      return '<p style="margin:0 0 12px;"><a href="' + escapeHtml(l.url) + '" style="display:inline-block;background:#0a2342;color:#e8c766;' +
        'padding:13px 18px;border-radius:9px;text-decoration:none;font-weight:bold;">⬇ Télécharger : ' + escapeHtml(l.name) + '</a></p>';
    }).join('') +
      '<p style="color:#5b7186;font-size:13px;line-height:1.6;">Liens valides ' + validDays + ' jours. ' +
      (hasEbook
        ? 'Lisez vos eBooks en ligne sans rien télécharger; téléchargez les PDF/EPUB seulement si vous voulez garder les fichiers. '
        : 'Téléchargez vos fichiers (PDF/EPUB) et gardez-les. ') +
      'Information générale seulement, pas un avis fiscal personnalisé.</p></div>';
    try {
      await sendEmailJS({
        name: 'REMBOURSÉ', email: OWNER_EMAIL, replyTo: OWNER_EMAIL, toEmail: payload.e,
        subject, message,
        htmlMessage: buildHtmlEmail(subject, [{ title: '📚 Vos documents', rows: [['Commande', payload.r]], raw }]),
      });
    } catch {
      return sendReleasePage(res, releasePage('Échec d\'envoi',
        '<h1>Échec d\'envoi</h1><p>Le courriel n\'a pas pu être envoyé. Réessayez, ou envoyez les PDF manuellement à ' + escapeHtml(payload.e) + '.</p>', 502));
    }
    releasedRefs.add(payload.r);
    await adminDb.recordPayment({ reference: payload.r, email: payload.e, name: payload.n, items: (payload.i || []).join(', '), totalCents: payload.tot || 0, currency: payload.cur || 'CAD', status: 'released' });
    return sendReleasePage(res, releasePage('Docs libérés',
      '<h1>✅ Docs libérés</h1><p class="ok">Les liens (📖 lecture en ligne des eBooks, téléchargements et accès aux cours) ont été envoyés à <strong>' + escapeHtml(payload.e) +
      '</strong> pour la commande ' + escapeHtml(payload.r) + '. Rien d\'autre à faire.</p>'));
  });
}
function handleDownload(req, res, url) {
  const payload = verifyToken(url.searchParams.get('token') || '', 'download');
  const id = url.searchParams.get('p') || '';
  const files = PRODUCT_FILES[id] || [];
  const file = url.searchParams.get('f') || (files[0] && files[0].file) || '';
  if (!payload || !payload.i.includes(id) || !files.some((f) => f.file === file)) {
    return sendReleasePage(res, releasePage('Lien invalide',
      '<h1>Lien invalide ou expiré</h1><p>Ce lien de téléchargement n\'est plus valide. Écrivez à ' + OWNER_EMAIL + ' avec votre référence de commande.</p>', 403));
  }
  let data;
  try {
    const b64 = loadGuides()[file];
    if (!b64) throw new Error('absent');
    data = Buffer.from(b64, 'base64');
  } catch {
    return sendReleasePage(res, releasePage('Indisponible',
      '<h1>Document indisponible</h1><p>Écrivez à ' + OWNER_EMAIL + ' avec votre référence ' + escapeHtml(payload.r) + '.</p>', 503));
  }
  const type = file.endsWith('.epub') ? 'application/epub+zip' : 'application/pdf';
  res.writeHead(200, {
    ...securityHeaders(), 'Content-Type': type, 'Content-Length': data.length,
    'Content-Disposition': 'attachment; filename="' + file + '"', 'Cache-Control': 'no-store',
  });
  return res.end(req.method === 'HEAD' ? undefined : data);
}

// --- Online eBook reader (/lire, same signed download token) -------------
// Like the course page, an eBook can be read online with no download:
// GET /lire?token=<download token>&p=<ebook-id>&lang=fr|en
// The token's payload.i must name that exact eBook (bundles are already
// expanded at order time, so a bundle token names each member eBook; a
// course-only token names no eBook and gets 403, as do unpaid release
// tokens, tampered tokens and other eBooks). The EPUB is decrypted from
// the same guides.enc archive in memory, unzipped with the minimal parser
// below (stored + deflate via zlib.inflateRawSync, zero dependencies),
// and its spine XHTML chapters are sanitized to a clean readable page:
// scripts/styles/links/images/forms and every attribute are stripped,
// headings/paragraphs/lists/tables are preserved. PDF/EPUB downloads stay
// available as optional buttons below the text. Nothing new is stored:
// rendered chapters are cached in memory only (max 24 = 10 CAD eBooks x FR/EN + 2 USA eBooks EN),
// and the token check runs on every request before anything is served.
function unzipEntries(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
    throw new Error('epub invalide');
  }
  // Find the End Of Central Directory record (scan the tail, honouring the
  // optional archive comment length so a signature inside a comment or in
  // file data is not mistaken for the real record).
  let eocd = -1;
  const scanFrom = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= scanFrom; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50 && i + 22 + buf.readUInt16LE(i + 20) === buf.length) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('epub invalide');
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count > 200 || cdOffset + cdSize > eocd) throw new Error('epub invalide');
  const entries = new Map();
  let pos = cdOffset;
  for (let n = 0; n < count; n++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) throw new Error('epub invalide');
    const flags = buf.readUInt16LE(pos + 8);
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const plainSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const nameStart = pos + 46;
    if (nameStart + nameLen + extraLen + commentLen > buf.length) throw new Error('epub invalide');
    const name = buf.subarray(nameStart, nameStart + nameLen).toString('utf8').replace(/\\/g, '/');
    pos = nameStart + nameLen + extraLen + commentLen;
    // No zip64, no encryption, no absolute/traversal names, sane sizes.
    if ((flags & 1) || compSize === 0xffffffff || plainSize === 0xffffffff ||
        plainSize > 4 * 1024 * 1024 || !name || name.startsWith('/') ||
        name.split('/').includes('..')) throw new Error('epub invalide');
    if (!entries.has(name)) entries.set(name, { method, compSize, plainSize, localOffset });
  }
  return {
    has: (name) => entries.has(name),
    names: () => [...entries.keys()],
    read(name) {
      const entry = entries.get(name);
      if (!entry) throw new Error('epub: fichier absent');
      const at = entry.localOffset;
      if (at + 30 > buf.length || buf.readUInt32LE(at) !== 0x04034b50) throw new Error('epub invalide');
      const dataStart = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
      const dataEnd = dataStart + entry.compSize;
      if (dataEnd > buf.length) throw new Error('epub invalide');
      const data = buf.subarray(dataStart, dataEnd);
      let plain;
      if (entry.method === 0) plain = Buffer.from(data);
      else if (entry.method === 8) {
        plain = zlib.inflateRawSync(data, { maxOutputLength: Math.max(entry.plainSize, 1) });
      } else throw new Error('epub: compression non prise en charge');
      if (plain.length !== entry.plainSize) throw new Error('epub invalide');
      return plain;
    },
  };
}
const XML_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»',
  copy: '©', reg: '®', trade: '™', deg: '°', middot: '·', bull: '•',
  eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â',
  ccedil: 'ç', icirc: 'î', ocirc: 'ô', ucirc: 'û', ugrave: 'ù',
  Eacute: 'É', Egrave: 'È', Agrave: 'À', Ccedil: 'Ç',
};
function decodeXmlEntities(text) {
  return String(text).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X'
        ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return Object.prototype.hasOwnProperty.call(XML_ENTITIES, body) ? XML_ENTITIES[body] : whole;
  });
}
function xmlAttr(tag, name) {
  const m = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i').exec(tag);
  return m ? decodeXmlEntities(m[1] !== undefined ? m[1] : m[2]) : '';
}
function resolveEpubPath(baseDir, href) {
  let clean = String(href || '').split('#')[0].split('?')[0];
  try { clean = decodeURIComponent(clean); } catch { /* keep raw */ }
  clean = clean.replace(/\\/g, '/').replace(/^\/+/, '');
  const joined = path.posix.normalize(path.posix.join(baseDir || '.', clean));
  return joined.startsWith('../') || joined === '..' ? '' : joined;
}
// Sanitize one XHTML chapter body to clean reader HTML. Allowlisted
// structural tags only, no attributes (except numeric table spans), links
// unwrapped to their text, script/style/form/media dropped with content.
const READER_ALLOWED_TAGS = new Set([
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
  'div', 'section', 'article', 'header', 'footer', 'main', 'nav', 'aside',
  'blockquote', 'strong', 'b', 'em', 'i', 'u', 's', 'small', 'sup', 'sub',
  'span', 'pre', 'code', 'figure', 'figcaption', 'br', 'hr',
]);
const READER_DROP_CONTENT_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'form', 'button', 'select',
  'textarea', 'svg', 'math', 'template', 'noscript', 'head', 'title',
  'video', 'audio', 'canvas', 'map', 'frameset', 'frame',
]);
function sanitizeEpubChapter(xhtml) {
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body\s*>/i.exec(xhtml);
  const source = bodyMatch ? bodyMatch[1] : xhtml.replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, '');
  const out = [];
  const stack = [];
  let heading = '';
  let capturingHeading = null;
  const pushText = (raw) => {
    const text = decodeXmlEntities(raw);
    if (capturingHeading !== null) capturingHeading += text;
    out.push(escapeHtml(text));
  };
  let i = 0;
  while (i < source.length) {
    const lt = source.indexOf('<', i);
    if (lt === -1) { pushText(source.slice(i)); break; }
    if (lt > i) pushText(source.slice(i, lt));
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      i = end === -1 ? source.length : end + 3;
      continue;
    }
    if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9);
      pushText(end === -1 ? source.slice(lt + 9) : source.slice(lt + 9, end));
      i = end === -1 ? source.length : end + 3;
      continue;
    }
    const tagMatch = /^<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/.exec(source.slice(lt));
    if (!tagMatch) { pushText('<'); i = lt + 1; continue; }
    const [whole, closingSlash, rawName, attrs, selfSlash] = tagMatch;
    const name = rawName.toLowerCase().split(':').pop();
    i = lt + whole.length;
    if (READER_DROP_CONTENT_TAGS.has(name)) {
      if (!closingSlash && !selfSlash) {
        // Skip to the matching close tag, honouring same-tag nesting.
        const re = new RegExp('<(/?)' + name + '\\b(?:[^>"\']|"[^"]*"|\'[^\']*\')*?(/?)>', 'gi');
        re.lastIndex = i;
        let depth = 1, m;
        while ((m = re.exec(source))) {
          if (m[1]) { depth--; if (!depth) break; }
          else if (!m[2]) depth++;
        }
        i = m ? re.lastIndex : source.length;
      }
      continue;
    }
    if (!READER_ALLOWED_TAGS.has(name)) continue; // unwrap: keep inner text
    if (name === 'br' || name === 'hr') {
      if (!closingSlash) out.push('<' + name + '>');
      continue;
    }
    if (closingSlash) {
      const at = stack.lastIndexOf(name);
      if (at === -1) continue; // stray close tag
      while (stack.length > at) {
        const open = stack.pop();
        out.push('</' + open + '>');
        if ((open === 'h1' || open === 'h2') && capturingHeading !== null) {
          if (!heading) heading = capturingHeading.replace(/\s+/g, ' ').trim();
          capturingHeading = null;
        }
      }
      continue;
    }
    let safeAttrs = '';
    if (name === 'td' || name === 'th') {
      for (const spanName of ['colspan', 'rowspan']) {
        const span = xmlAttr(attrs, spanName);
        if (/^[1-9]\d?$/.test(span)) safeAttrs += ' ' + spanName + '="' + span + '"';
      }
    }
    out.push('<' + name + safeAttrs + '>');
    if (selfSlash) {
      out.push('</' + name + '>');
    } else {
      stack.push(name);
      if ((name === 'h1' || name === 'h2') && !heading && capturingHeading === null) capturingHeading = '';
    }
  }
  while (stack.length) out.push('</' + stack.pop() + '>');
  return { html: out.join(''), heading };
}
function renderEpubHtml(epubBuffer, fallbackTitle) {
  const zip = unzipEntries(epubBuffer);
  let opfPath = '';
  if (zip.has('META-INF/container.xml')) {
    const container = zip.read('META-INF/container.xml').toString('utf8');
    const rootfile = /<rootfile\b[^>]*>/i.exec(container);
    if (rootfile) opfPath = resolveEpubPath('', xmlAttr(rootfile[0], 'full-path'));
  }
  if (!opfPath || !zip.has(opfPath)) opfPath = zip.names().find((n) => n.toLowerCase().endsWith('.opf')) || '';
  if (!opfPath) throw new Error('epub: OPF absent');
  const opf = zip.read(opfPath).toString('utf8');
  const opfDir = path.posix.dirname(opfPath) === '.' ? '' : path.posix.dirname(opfPath);
  const titleMatch = /<dc:title\b[^>]*>([\s\S]*?)<\/dc:title\s*>/i.exec(opf);
  const title = titleMatch
    ? decodeXmlEntities(titleMatch[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
    : '';
  const manifest = new Map();
  for (const m of opf.matchAll(/<item\b[^>]*>/gi)) {
    const id = xmlAttr(m[0], 'id');
    if (id) manifest.set(id, { href: xmlAttr(m[0], 'href'), type: xmlAttr(m[0], 'media-type') });
  }
  let docPaths = [];
  for (const m of opf.matchAll(/<itemref\b[^>]*>/gi)) {
    if (xmlAttr(m[0], 'linear').toLowerCase() === 'no') continue;
    const item = manifest.get(xmlAttr(m[0], 'idref'));
    if (!item) continue;
    if (item.type && !/xhtml|html/.test(item.type)) continue;
    const resolved = resolveEpubPath(opfDir, item.href);
    if (resolved && zip.has(resolved)) docPaths.push(resolved);
  }
  if (!docPaths.length) {
    docPaths = zip.names()
      .filter((n) => /\.(xhtml|html)$/i.test(n) && !/(^|\/)nav\.(xhtml|html)$/i.test(n))
      .sort();
  }
  if (!docPaths.length || docPaths.length > 100) throw new Error('epub: chapitres absents');
  let totalBytes = 0;
  const chapters = docPaths.map((docPath) => {
    const raw = zip.read(docPath);
    totalBytes += raw.length;
    if (totalBytes > 8 * 1024 * 1024) throw new Error('epub trop volumineux');
    return sanitizeEpubChapter(raw.toString('utf8'));
  }).filter((c) => c.html.replace(/<[^>]+>/g, '').trim());
  if (!chapters.length) throw new Error('epub: chapitres vides');
  return { title: title || fallbackTitle || '', chapters };
}
const readerCache = new Map(); // epub filename -> rendered { title, chapters }
function loadEbookReader(id, lang) {
  const file = id + (lang === 'en' ? '-en' : '') + '.epub';
  if (!PRODUCT_FILES[id] || !PRODUCT_FILES[id].some((f) => f.file === file)) throw new Error('ebook absent');
  if (readerCache.has(file)) return readerCache.get(file);
  const b64 = loadGuides()[file];
  if (!b64) throw new Error('ebook absent');
  const rendered = renderEpubHtml(Buffer.from(b64, 'base64'), PRODUCTS[id].name);
  readerCache.set(file, rendered);
  while (readerCache.size > 24) readerCache.delete(readerCache.keys().next().value);
  return rendered;
}
function handleEbookReader(req, res, url) {
  const token = url.searchParams.get('token') || '';
  const payload = verifyToken(token, 'download');
  const id = url.searchParams.get('p') || '';
  // USA eBooks are English only: a FR request falls back to EN gracefully.
  const usaEbook = EBOOK_USA_IDS.includes(id);
  const lang = usaEbook ? 'en' : (url.searchParams.get('lang') === 'en' ? 'en' : 'fr');
  const en = lang === 'en';
  if (!payload || !EBOOK_IDS.includes(id) || !payload.i.includes(id)) {
    return sendReleasePage(res, releasePage('Lien invalide',
      '<h1>Lien invalide ou expiré</h1><p>Ce lien de lecture n\'est plus valide. Écrivez à ' + OWNER_EMAIL + ' avec votre référence de commande.</p>', 403));
  }
  let book;
  try {
    book = loadEbookReader(id, lang);
  } catch {
    return sendReleasePage(res, releasePage('Indisponible',
      '<h1>Livre indisponible</h1><p>Écrivez à ' + OWNER_EMAIL + ' avec votre référence ' + escapeHtml(payload.r) + '.</p>', 503));
  }
  const readerUrl = (l) => '/lire?token=' + encodeURIComponent(token) +
    '&p=' + encodeURIComponent(id) + '&lang=' + l;
  const downloadUrl = (file) => '/download?token=' + encodeURIComponent(token) +
    '&p=' + encodeURIComponent(id) + '&f=' + encodeURIComponent(file);
  const suffix = en ? '-en' : '';
  const until = new Date(payload.exp).toLocaleDateString(en ? 'en-CA' : 'fr-CA',
    { timeZone: 'America/Toronto', dateStyle: 'long' });
  const toc = book.chapters.map((c, idx) =>
    '<li><a href="#chapitre-' + (idx + 1) + '">' +
    escapeHtml(c.heading || ((en ? 'Chapter ' : 'Chapitre ') + (idx + 1))) + '</a></li>').join('');
  const chaptersHtml = book.chapters.map((c, idx) =>
    '<section class="chapter" id="chapitre-' + (idx + 1) + '">' + c.html + '</section>').join('');
  const html = '<!doctype html><html lang="' + (en ? 'en' : 'fr') + '"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="robots" content="noindex,nofollow">' +
    '<title>📖 ' + escapeHtml(book.title) + ' — REMBOURSÉ</title>' +
    '<style>body{font-family:Georgia,serif;background:#f7f3ea;margin:0;color:#222;line-height:1.75;font-size:18px}' +
    '.top{background:#0a2342;color:#fff;padding:18px 16px;border-bottom:5px solid #c9a227}' +
    '.top .wrap{max-width:760px;margin:0 auto}.brand{font-family:Arial,sans-serif;font-weight:bold;letter-spacing:1px}' +
    '.brand span{color:#e8c766}.top h1{font-size:28px;line-height:1.3;margin:12px 0 6px}' +
    '.top p{font-family:Arial,sans-serif;font-size:14px;color:#cfe2f2;margin:4px 0;line-height:1.5}' +
    '.langs{font-family:Arial,sans-serif;margin-top:12px}.langs a{display:inline-block;padding:8px 16px;border-radius:999px;' +
    'border:1px solid #e8c766;color:#e8c766;text-decoration:none;font-weight:bold;margin-right:8px}' +
    '.langs a.on{background:#e8c766;color:#0a2342}' +
    'main{max-width:760px;margin:0 auto;padding:8px 20px 40px}' +
    '.toc{font-family:Arial,sans-serif;font-size:15px;background:#fff;border:1px solid #e2d9c4;border-radius:12px;padding:16px 22px;margin:24px 0}' +
    '.toc h2{font-size:16px;color:#0a2342;margin:0 0 8px}.toc ol{margin:0;padding-left:22px}.toc li{margin:4px 0}' +
    '.toc a{color:#14365e}' +
    '.chapter{border-top:2px solid #e2d9c4;padding:18px 0 8px}' +
    'h1{font-size:30px;line-height:1.3;color:#0a2342}h2{font-size:24px;line-height:1.35;color:#0a2342;margin:26px 0 10px}' +
    'h3{font-size:20px;color:#14365e}p{margin:12px 0}ul,ol{margin:12px 0;padding-left:26px}li{margin:6px 0}' +
    'table{border-collapse:collapse;width:100%;margin:16px 0;font-family:Arial,sans-serif;font-size:15px}' +
    'th,td{border:1px solid #cfc4a6;padding:8px 10px;text-align:left;vertical-align:top}th{background:#fdf3d7}' +
    'blockquote{background:#fff;border-left:4px solid #c9a227;margin:16px 0;padding:10px 16px}' +
    '.downloads{font-family:Arial,sans-serif;background:#fff;border:1px solid #e2d9c4;border-radius:12px;padding:20px 22px;margin:28px 0}' +
    '.downloads h2{margin-top:0}.downloads p{font-size:14px;color:#5b7186}' +
    '.dl{display:inline-block;border:2px solid #0a2342;color:#0a2342;padding:11px 18px;border-radius:9px;' +
    'text-decoration:none;font-weight:bold;margin:0 8px 10px 0}' +
    '.fine{font-family:Arial,sans-serif;font-size:13px;color:#5b7186;line-height:1.6}</style></head><body>' +
    '<div class="top"><div class="wrap"><div class="brand">REMBOURS<span>É</span></div>' +
    '<h1>📖 ' + escapeHtml(book.title) + '</h1>' +
    '<p>' + (en
      ? 'Online reading — no download needed. Access with this link until ' + escapeHtml(until) + '.'
      : 'Lecture en ligne — aucun téléchargement nécessaire. Accès avec ce lien jusqu\'au ' + escapeHtml(until) + '.') + '</p>' +
    (usaEbook
      ? '<div class="langs"><a href="' + escapeHtml(readerUrl('en')) + '" class="on">🇬🇧 English only</a></div>'
      : '<div class="langs"><a href="' + escapeHtml(readerUrl('fr')) + '"' + (en ? '' : ' class="on"') + '>🇫🇷 Français</a>' +
        '<a href="' + escapeHtml(readerUrl('en')) + '"' + (en ? ' class="on"' : '') + '>🇬🇧 English</a></div>') +
    '</div></div><main>' +
    '<nav class="toc"><h2>' + (en ? 'Table of contents' : 'Table des matières') + '</h2><ol>' + toc + '</ol></nav>' +
    chaptersHtml +
    '<div class="downloads"><h2>' + (en ? 'Optional downloads' : 'Téléchargements optionnels') + '</h2>' +
    '<p>' + (en
      ? 'You can read the whole book above. If you also want the files for your e-reader, tablet or phone:'
      : 'Vous pouvez lire tout le livre ci-dessus. Si vous voulez aussi les fichiers pour votre liseuse, tablette ou téléphone :') + '</p>' +
    '<a class="dl" href="' + escapeHtml(downloadUrl(id + suffix + '.pdf')) + '">⬇ PDF (' + (en ? 'EN' : 'FR') + ')</a>' +
    '<a class="dl" href="' + escapeHtml(downloadUrl(id + suffix + '.epub')) + '">⬇ EPUB (' + (en ? 'EN' : 'FR') + ')</a></div>' +
    '<p class="fine">' + (en
      ? 'General information only, not personalized advice. A question? Write to ' + OWNER_EMAIL + ' with your order reference ' + escapeHtml(payload.r) + '.'
      : 'Information générale seulement, pas un avis personnalisé. Une question? Écrivez à ' + OWNER_EMAIL + ' avec votre référence de commande ' + escapeHtml(payload.r) + '.') +
    '</p></main></body></html>';
  const headers = { ...securityHeaders(), 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
  headers['Content-Security-Policy'] =
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'";
  res.writeHead(200, headers);
  return res.end(html);
}

// --- Encrypted course videos (videos.enc part files, AES-256-GCM) --------
// Each MP4 is encrypted individually (key derived from REMBOURSE_SECRET,
// label 'videos'); ciphertexts are concatenated and split into part files
// videos.enc.part001, part002, ... (<20 MB each, safe to commit). The plain
// videos-index.json holds only filenames, offsets, IVs and tags — no content.
// Streaming decrypts in memory (small LRU cache) and honours Range requests.
// A valid signed download token naming the purchased course is required;
// anything else gets 403. Plain MP4s never exist in the repo.
const VIDEOS_INDEX_PATH = path.join(__dirname, 'videos-index.json');
let videosIndexCache = null;
const videoPlainCache = new Map(); // file -> Buffer, max 2 entries
function loadVideosIndex() {
  if (videosIndexCache) return videosIndexCache;
  videosIndexCache = JSON.parse(fs.readFileSync(VIDEOS_INDEX_PATH, 'utf8'));
  return videosIndexCache;
}
// Remote archive modes, in priority order:
//  1. VIDEOS_ARCHIVE_URLS: comma-separated chunk URLs (each chunk <=20 MB,
//     e.g. GitHub Release assets). The encrypted archive is the concatenation
//     of the chunks in order; a video entry may span chunk boundaries, so
//     its bytes are fetched with one Range request per overlapped chunk.
//     Chunk sizes are discovered once (HEAD, fallback Range bytes=0-0) and
//     cached. A host ignoring Range returns a whole chunk: it is sliced.
//  2. VIDEOS_ARCHIVE_URL: single archive URL (Range fetch).
//  3. Local videos.enc.partNNN files listed in videos-index.json.
const VIDEOS_ARCHIVE_URL = (process.env.VIDEOS_ARCHIVE_URL || '').trim();
const VIDEOS_ARCHIVE_URLS = String(process.env.VIDEOS_ARCHIVE_URLS || '')
  .split(',').map((u) => u.trim()).filter(Boolean);
function archiveUrlOk(u) {
  return /^https:\/\//.test(u) || /^http:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(u);
}
function videosConfigured() {
  try {
    const idx = loadVideosIndex();
    if (!masterSecret() || !idx.files || !Object.keys(idx.files).length) return false;
    if (VIDEOS_ARCHIVE_URLS.length) return VIDEOS_ARCHIVE_URLS.every(archiveUrlOk);
    if (VIDEOS_ARCHIVE_URL) return archiveUrlOk(VIDEOS_ARCHIVE_URL);
    return idx.parts.every((part) => fs.existsSync(path.join(__dirname, part)));
  } catch { return false; }
}
async function fetchRangeSlice(url, start, endInclusive) {
  const res = await fetch(url, {
    headers: { Range: 'bytes=' + start + '-' + endInclusive },
    signal: AbortSignal.timeout(60000),
  });
  if (res.status !== 206 && res.status !== 200) throw new Error('archive vidéo distante HTTP ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  const want = endInclusive - start + 1;
  if (buf.length === want) return buf;
  // A host ignoring Range returns the whole file: slice the range out.
  if (buf.length > endInclusive) return buf.subarray(start, endInclusive + 1);
  throw new Error('archive vidéo distante tronquée');
}
let chunkSizesPromise = null;
function chunkSizes() {
  if (!chunkSizesPromise) {
    chunkSizesPromise = (async () => {
      const sizes = [];
      for (const url of VIDEOS_ARCHIVE_URLS) {
        let size = NaN;
        try {
          const head = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(30000) });
          if (head.ok) size = Number(head.headers.get('content-length'));
        } catch { /* fall through to the Range probe */ }
        if (!Number.isFinite(size) || size <= 0) {
          const probe = await fetch(url, {
            headers: { Range: 'bytes=0-0' }, signal: AbortSignal.timeout(30000),
          });
          const m = /\/(\d+)\s*$/.exec(String(probe.headers.get('content-range') || ''));
          if (probe.status === 206 && m) size = Number(m[1]);
          else if (probe.status === 200) size = Number(probe.headers.get('content-length'));
          try { await probe.arrayBuffer(); } catch { /* ignore */ }
        }
        if (!Number.isFinite(size) || size <= 0) throw new Error('taille de chunk vidéo inconnue');
        sizes.push(size);
      }
      return sizes;
    })().catch((err) => { chunkSizesPromise = null; throw err; });
  }
  return chunkSizesPromise;
}
async function readVideoCipherChunks(entry) {
  const sizes = await chunkSizes();
  const chunks = [];
  let pos = entry.offset;
  let remaining = entry.length;
  let chunkStart = 0;
  for (let i = 0; i < sizes.length && remaining > 0; i++) {
    const chunkEnd = chunkStart + sizes[i]; // exclusive
    if (pos < chunkEnd) {
      const within = pos - chunkStart;
      const take = Math.min(remaining, sizes[i] - within);
      chunks.push(await fetchRangeSlice(VIDEOS_ARCHIVE_URLS[i], within, within + take - 1));
      pos += take;
      remaining -= take;
    }
    chunkStart = chunkEnd;
  }
  if (remaining > 0) throw new Error('archive vidéo distante incomplète');
  return Buffer.concat(chunks);
}
async function readVideoCipherRemote(entry) {
  if (VIDEOS_ARCHIVE_URLS.length) return readVideoCipherChunks(entry);
  return fetchRangeSlice(VIDEOS_ARCHIVE_URL, entry.offset, entry.offset + entry.length - 1);
}
function readVideoCipher(entry) {
  const idx = loadVideosIndex();
  const chunks = [];
  let pos = entry.offset;
  let remaining = entry.length;
  let partIdx = 0;
  let partStart = 0;
  while (remaining > 0 && partIdx < idx.parts.length) {
    const partPath = path.join(__dirname, idx.parts[partIdx]);
    const partSize = fs.statSync(partPath).size;
    if (pos < partStart + partSize) {
      const within = pos - partStart;
      const take = Math.min(remaining, partSize - within);
      const fd = fs.openSync(partPath, 'r');
      const buf = Buffer.alloc(take);
      fs.readSync(fd, buf, 0, take, within);
      fs.closeSync(fd);
      chunks.push(buf);
      pos += take;
      remaining -= take;
    }
    partStart += partSize;
    partIdx++;
  }
  if (remaining > 0) throw new Error('archive vidéo incomplète');
  return Buffer.concat(chunks);
}
async function loadVideoPlain(file) {
  if (videoPlainCache.has(file)) {
    const buf = videoPlainCache.get(file);
    videoPlainCache.delete(file);
    videoPlainCache.set(file, buf);
    return buf;
  }
  const entry = loadVideosIndex().files[file];
  if (!entry) throw new Error('vidéo absente');
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey('videos'),
    Buffer.from(entry.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(entry.tag, 'base64'));
  const plain = Buffer.concat([decipher.update((VIDEOS_ARCHIVE_URLS.length || VIDEOS_ARCHIVE_URL) ? await readVideoCipherRemote(entry) : readVideoCipher(entry)), decipher.final()]);
  if (plain.length !== entry.plainLength) throw new Error('vidéo corrompue');
  videoPlainCache.set(file, plain);
  while (videoPlainCache.size > 2) videoPlainCache.delete(videoPlainCache.keys().next().value);
  return plain;
}
function handleCoursePage(req, res, url) {
  const token = url.searchParams.get('token') || '';
  const payload = verifyToken(token, 'download');
  const courseId = url.searchParams.get('c') || '';
  if (!payload || !COURSES[courseId] || !payload.i.includes(courseId)) {
    return sendReleasePage(res, releasePage('Lien invalide',
      '<h1>Lien invalide ou expiré</h1><p>Ce lien d\'accès au cours n\'est plus valide. Écrivez à ' + OWNER_EMAIL + ' avec votre référence de commande.</p>', 403));
  }
  const course = COURSES[courseId];
  const moduleHtml = (lang) => course.modules.map((m) =>
    '<h2>' + escapeHtml(lang === 'en' ? m.titleEn : m.titleFr) + '</h2>' +
    '<video controls preload="metadata" style="width:100%;max-width:860px;background:#000;border-radius:10px" src="/video?token=' +
    encodeURIComponent(token) + '&c=' + encodeURIComponent(courseId) + '&m=' + encodeURIComponent(m.id) +
    '&lang=' + lang + '"></video><p><a href="/video?token=' + encodeURIComponent(token) + '&c=' + encodeURIComponent(courseId) + '&m=' + encodeURIComponent(m.id) + '&lang=' + lang + '&download=1" download>⬇ Télécharger MP4 (tous lecteurs) / Download MP4 (any player)</a></p>' +
    '<p><strong>' + (lang === 'en' ? 'Written summary / checklist:' : 'Résumé écrit / liste de contrôle :') + '</strong></p><ul>' +
    (lang === 'en' ? m.pointsEn : m.pointsFr).map((pt) => '<li>☐ ' + escapeHtml(pt) + '</li>').join('') + '</ul>').join('');
  const langs = courseLangs(courseId);
  const enOnly = langs.length === 1 && langs[0] === 'en';
  const page = releasePage(PRODUCTS[courseId].name,
    '<h1>' + escapeHtml(PRODUCTS[courseId].name) + '</h1>' +
    (enOnly
      ? '<p>Narrated video lessons with slides and burned-in subtitles (English only), with a written summary and checklist per module. ' +
        'General information only, not personalized advice.</p>' +
        '<h2>🎬 Videos in English</h2>' + moduleHtml('en')
      : '<p>Leçons vidéo narrées avec diapositives et sous-titres intégrés (français et anglais), avec résumé écrit et liste de contrôle par module. ' +
        'Narrated video lessons with slides and burned-in subtitles (French and English), with a written summary and checklist per module. ' +
        'Information générale seulement, pas un avis personnalisé. / General information only, not personalized advice.</p>' +
        '<h2>🎬 Vidéos en français</h2>' + moduleHtml('fr') +
        '<h2>🎬 Videos in English</h2>' + moduleHtml('en')));
  const headers = { ...securityHeaders(), 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
  headers['Content-Security-Policy'] =
    "default-src 'none'; style-src 'unsafe-inline'; media-src 'self'; base-uri 'none'; frame-ancestors 'none'";
  res.writeHead(page.status, headers);
  return res.end(page.html);
}
async function handleVideo(req, res, url) {
  const payload = verifyToken(url.searchParams.get('token') || '', 'download');
  const courseId = url.searchParams.get('c') || '';
  const moduleId = url.searchParams.get('m') || '';
  const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'fr';
  const course = COURSES[courseId];
  if (!payload || !course || !payload.i.includes(courseId) ||
      !course.modules.some((m) => m.id === moduleId)) {
    return sendReleasePage(res, releasePage('Lien invalide',
      '<h1>Lien invalide ou expiré</h1><p>Écrivez à ' + OWNER_EMAIL + ' avec votre référence de commande.</p>', 403));
  }
  let plain;
  try {
    plain = await loadVideoPlain(courseVideoFile(courseId, moduleId, lang));
  } catch {
    return sendReleasePage(res, releasePage('Indisponible',
      '<h1>Vidéo indisponible</h1><p>Écrivez à ' + OWNER_EMAIL + ' avec votre référence ' + escapeHtml(payload.r) + '.</p>', 503));
  }
  const total = plain.length;
  const disposition = url.searchParams.get('download') === '1' ? { 'Content-Disposition': 'attachment; filename="' + courseId + '-' + moduleId + '-' + lang + '.mp4"' } : {};
  const range = String(req.headers.range || '');
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (m && (m[1] !== '' || m[2] !== '')) {
    let start, end;
    if (m[1] === '') { // suffix range
      const suffix = Number(m[2]);
      start = Math.max(0, total - suffix);
      end = total - 1;
    } else {
      start = Number(m[1]);
      end = m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1);
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
      res.writeHead(416, { ...securityHeaders(), 'Content-Range': 'bytes */' + total, 'Cache-Control': 'no-store' });
      return res.end();
    }
    const chunk = plain.subarray(start, end + 1);
    res.writeHead(206, {
      ...securityHeaders(), 'Content-Type': 'video/mp4', 'Content-Length': chunk.length,
      'Content-Range': 'bytes ' + start + '-' + end + '/' + total,
      'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', ...disposition,
    });
    return res.end(req.method === 'HEAD' ? undefined : chunk);
  }
  res.writeHead(200, {
    ...securityHeaders(), 'Content-Type': 'video/mp4', 'Content-Length': total,
    'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', ...disposition,
  });
  return res.end(req.method === 'HEAD' ? undefined : plain);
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
    await adminDb.recordPayment({ reference: response.reference, email: response.email, name: response.name, items: response.items.map((l) => l.name + ' x' + l.qty), totalCents: Math.round(response.total * 100), currency: response.currency || 'CAD', status: 'pending' });
    try { await createStripeCheckoutSession(response); }
    catch { if (response.payment && response.payment.stripe) { response.payment.stripe.enabled = false; response.payment.stripe.url = null; } }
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
  ['bundle-ebooks-usa', ['bundle ebook usa', 'bundle ebooks usa', 'usa ebook bundle', 'les 2 ebooks usa', '2 usa ebooks', 'bundle usa']],
  ['bundle-ebooks', ['bundle ebook', 'bundle ebooks', 'les 10 ebooks', '10 ebooks', 'les 6 ebooks', '6 ebooks', 'tous les ebooks', 'all ebooks', 'all the ebooks']],
  ['bundle-cours', ['bundle cours', 'les 6 cours', '6 cours', 'les 3 cours', '3 cours', 'tous les cours', 'all courses', 'all the courses', 'bundle courses']],
  ['cours-usa-taxes', ['cours usa', 'usa tax course', 'us tax course', 'cours taxes usa', 'usa taxes course']],
  ['cours-retraite', ['cours retraite', 'retirement course', 'cours rrq', 'cours ferr']],
  ['cours-immobilier', ['cours immobilier', 'cours flip', 'real estate course', 'flipping course']],
  ['cours-crypto', ['cours crypto', 'crypto course']],
  ['ebook-usa-taxes', ['ebook usa tax', 'usa taxes ebook', 'us taxes ebook', 'ebook taxes usa', 'usa tax ebook']],
  ['ebook-usa-business', ['ebook usa business', 'usa business ebook', 'ebook llc', 'llc ebook', '1099 ebook']],
  ['ebook-retraite-avancee', ['ebook retraite', 'livre retraite', 'retirement ebook', 'ebook rrq', 'ebook ferr']],
  ['ebook-succession-avancee', ['ebook succession', 'livre succession', 'estate ebook', 'ebook testament']],
  ['ebook-flip-avance', ['ebook flip', 'livre flip', 'flipping ebook', 'ebook flip avance']],
  ['ebook-crypto-avance', ['ebook crypto', 'livre crypto', 'crypto ebook']],
  ['cours-argent', ['cours argent', 'cours budget', 'cours finances', 'money course', 'budget course']],
  ['cours-impots', ['cours impot', 'cours impots', 'cours fiscal', 'tax course', 'cours declaration']],
  ['cours-business', ['cours business', 'cours autonome', 'cours entreprise', 'business course', 'self-employed course', 'self employed course']],
  ['ebook-argent-quebec', ['ebook argent', 'livre argent', 'ebook budget', 'money ebook', 'ebook finances']],
  ['ebook-impots-complet', ['ebook impot', 'ebook impots', 'livre impot', 'livre impots', 'tax ebook', 'ebook fiscal']],
  ['ebook-travailleur-autonome', ['ebook autonome', 'livre autonome', 'self-employed ebook', 'self employed ebook']],
  ['ebook-immobilier', ['ebook immobilier', 'livre immobilier', 'real estate ebook', 'ebook locatif', 'ebook flip']],
  ['ebook-investir', ['ebook investir', 'livre investir', 'investing ebook', 'ebook bourse', 'ebook reer', 'ebook celi']],
  ['ebook-entreprise', ['ebook entreprise', 'livre entreprise', 'business ebook', 'ebook incorporation', 'ebook comptabilite']],
  ['bundle-complet', ['bundle', 'complet', 'tous les guides', 'all guides', '23 guides', '20 guides', 'ensemble complet']],
  ['guide-flip-immobilier', ['flip', 'flipping', 'renover revendre', 'house flipping']],
  ['guide-succession-testament', ['succession', 'testament', 'heritage', 'estate', 'my will', 'a will', 'wills', 'deces', 'liquidateur']],
  ['guide-budget-dettes', ['budget', 'dette', 'debt', 'faillite', 'bankruptcy', 'proposition de consommateur', 'consumer proposal', 'credit card debt']],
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
function chatProductList(ids) {
  return ids.map((id) => PRODUCTS[id])
    .map((p) => '• ' + p.name + ' — ' + formatMoney(p.priceCents, productCurrency(p)) + ' ' + productCurrency(p))
    .join('\n');
}
function chatGuideList() { return chatProductList(GUIDE_IDS); }
function chatEbookList() { return chatProductList(EBOOK_IDS); }
function chatCourseList() { return chatProductList(COURSE_IDS); }
function chatReply(rawMessage, lang) {
  const en = lang === 'en';
  const t = normalizeChatText(rawMessage);
  const has = (...words) => words.some((w) => t.includes(w));
  const disclaimer = en
    ? 'The guides are general information only, not personalized advice, and they do not guarantee any result or that you will not be audited.'
    : 'Les guides sont de l\'information générale seulement, pas un conseil personnalisé, et ne garantissent aucun résultat ni l\'absence d\'audit.';
  const paymentLineBase = en
    ? 'Payment: Interac e-Transfer to ' + INTERAC_EMAIL + ' (autodeposit, no security question). In the transfer message, always write your order reference + your email (e.g. REMBOURSE-XXXXXX — you@example.com).'
    : 'Paiement : virement Interac à ' + INTERAC_EMAIL + ' (dépôt automatique, aucune question de sécurité). Dans le message du virement, indiquez toujours votre référence de commande + votre courriel (ex. REMBOURSE-XXXXXX — vous@exemple.com).';
  const paymentLine = paymentLineBase + (stripeConfigured() ? (en ? ' Or pay by card via Stripe: the Stripe button appears after you submit your order on this site (same email, keep your reference).' : ' Ou payez par carte via Stripe : le bouton Stripe apparaît après l’envoi de votre commande sur ce site (même courriel, gardez votre référence).') : '');
  const deliveryLine = en
    ? 'Delivery is by email within 24 hours after payment is received — there is no automatic/instant delivery. Each guide includes both the French and English PDF; each CAD eBook can be read online in French and English with no download needed (EPUB + PDF files also included as optional downloads) and each USA eBook in English only; CAD online courses are 4 or 8 narrated video lessons in French and as many in English at 30+ minutes per module, and the USA Taxes course is 8 lessons in English only at 30+ minutes per module (slides with burned-in subtitles, written summary per module); eBooks are separate products. One currency per order (CAD or USD).'
    : 'La livraison se fait par courriel dans les 24 h suivant la réception du paiement — aucune livraison automatique/instantanée. Chaque guide inclut le PDF en français ET en anglais; chaque eBook CAD se lit en ligne en français et en anglais, sans téléchargement nécessaire (fichiers EPUB + PDF aussi inclus en téléchargement optionnel) et chaque eBook USA en anglais seulement; les cours CAD comprennent 4 ou 8 leçons vidéo narrées en français et autant en anglais de 30 minutes et plus par module, et le cours USA Taxes 8 leçons en anglais seulement de 30 minutes et plus par module (diapositives avec sous-titres intégrés, résumé écrit par module); les eBooks sont des produits séparés. Une seule devise par commande (CAD ou USD).';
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
  // Online eBook reading (no download needed).
  if (has('lire en ligne', 'lecture en ligne', 'read online', 'online reading',
    'sans telecharger', 'without downloading', 'no download', 'liseuse en ligne')) {
    return en
      ? 'Yes — every CAD premium eBook can be read online in French AND English, and every USA eBook in English only, with no download needed. After your Interac payment is received and released (within 24 hours), you get a 📖 Read online link by email: open it and read the whole book in your browser, with a FR/EN toggle. EPUB + PDF files are also included as optional downloads if you want to keep them.\n' + paymentLine + '\n' + disclaimer
      : 'Oui — chaque eBook premium CAD se lit en ligne en français ET en anglais, et chaque eBook USA en anglais seulement, sans téléchargement nécessaire. Après réception et libération de votre paiement Interac (dans les 24 h), vous recevez un lien 📖 Lire en ligne par courriel : ouvrez-le et lisez tout le livre dans votre navigateur, avec bascule FR/EN. Les fichiers EPUB + PDF sont aussi inclus en téléchargement optionnel si vous voulez les garder.\n' + paymentLine + '\n' + disclaimer;
  }
  // Specific guide / bundle.
  for (const [id, keywords] of CHAT_PRODUCT_KEYWORDS) {
    if (has(...keywords)) {
      const p = PRODUCTS[id];
      if (BUNDLES[id]) {
        const count = BUNDLES[id].length;
        const cur = productCurrency(p);
        const fmtB = (c) => formatMoney(c, cur) + ' ' + cur;
        const what = id === 'bundle-ebooks'
          ? (en ? count + ' CAD premium eBooks (online reading FR/EN, no download needed, plus EPUB + PDF), value ' + fmtB(92990) : count + ' eBooks premium CAD (lecture en ligne FR/EN sans téléchargement, plus EPUB + PDF), valeur ' + fmtB(92990))
          : id === 'bundle-ebooks-usa'
            ? (en ? count + ' USA premium eBooks (online reading in English only, no download needed, plus EPUB + PDF), value ' + fmtB(16998) : count + ' eBooks premium USA (lecture en ligne en anglais seulement, sans téléchargement, plus EPUB + PDF), valeur ' + fmtB(16998))
          : id === 'bundle-cours'
            ? (en ? count + ' CAD online video courses (narrated lessons FR/EN), value ' + fmtB(229994) : count + ' cours vidéo CAD en ligne (leçons narrées FR/EN), valeur ' + fmtB(229994))
            : (en ? 'all 23 guides (FR + EN PDFs)' : 'les 23 guides (PDF FR + EN)');
        const taxNote = cur === 'USD' ? (en ? 'USD, English only' : 'USD, anglais seulement') : (en ? 'CAD, taxes included' : 'CAD, taxes incluses');
        return en
          ? p.name + ' — ' + formatMoney(p.priceCents, cur) + ' ' + taxNote + '. Includes ' + what + '.\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer
          : p.name + ' — ' + formatMoney(p.priceCents, cur) + ' ' + taxNote + '. Comprend ' + what + '.\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer;
      }
      if (EBOOK_IDS.includes(id)) {
        if (EBOOK_USA_IDS.includes(id)) {
          return en
            ? p.name + ' — ' + formatMoney(p.priceCents, 'USD') + ' USD, English only. Premium eBook of 12,000+ words and 60+ PDF pages you can read online in English with no download needed (EPUB + PDF files also included as optional downloads). Both USA eBooks together: bundle ' + formatMoney(PRODUCTS['bundle-ebooks-usa'].priceCents, 'USD') + ' USD. One currency per order (CAD or USD).\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer
            : p.name + ' — ' + formatMoney(p.priceCents, 'USD') + ' USD, anglais seulement. eBook premium de plus de 12 000 mots et 60 pages PDF et plus, à lire en ligne en anglais, sans téléchargement nécessaire (fichiers EPUB + PDF aussi inclus en téléchargement optionnel). Les 2 eBooks USA ensemble : bundle ' + formatMoney(PRODUCTS['bundle-ebooks-usa'].priceCents, 'USD') + ' USD. Une seule devise par commande (CAD ou USD).\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer;
        }
        return en
          ? p.name + ' — ' + formatCAD(p.priceCents) + ' CAD, taxes included. Premium eBook of 12,000+ words and 60+ PDF pages per language you can read online in French AND English with no download needed (EPUB + PDF files also included as optional downloads). All 10 CAD eBooks together: bundle ' + formatCAD(PRODUCTS['bundle-ebooks'].priceCents) + ', taxes included.\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer
          : p.name + ' — ' + formatCAD(p.priceCents) + ' CAD, taxes incluses. eBook premium de plus de 12 000 mots et 60 pages PDF et plus par langue, à lire en ligne en français ET en anglais, sans téléchargement nécessaire (fichiers EPUB + PDF aussi inclus en téléchargement optionnel). Les 10 eBooks CAD ensemble : bundle ' + formatCAD(PRODUCTS['bundle-ebooks'].priceCents) + ', taxes incluses.\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer;
      }
      if (COURSE_IDS.includes(id)) {
        if (COURSE_USA_IDS.includes(id)) {
          return en
            ? p.name + ' — ' + formatMoney(p.priceCents, 'USD') + ' USD, English only. Video lessons only: 8 narrated lessons in English, 30+ minutes per module (slides with burned-in subtitles, written summary per module, access by signed link for 365 days after release). The eBook is a separate product. One currency per order (CAD or USD).\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer
            : p.name + ' — ' + formatMoney(p.priceCents, 'USD') + ' USD, anglais seulement. Leçons vidéo seulement : 8 leçons narrées en anglais, 30 minutes et plus par module (diapositives avec sous-titres intégrés, résumé écrit par module, accès par lien signé pendant 365 jours après libération). L\'eBook est un produit séparé. Une seule devise par commande (CAD ou USD).\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer;
        }
        const longCourse = ['cours-retraite', 'cours-immobilier', 'cours-crypto'].includes(id);
        const lessonNoteEn = longCourse ? '8 narrated lessons in French and 8 in English, 30+ minutes per module' : '4 narrated lessons in French and 4 in English';
        const lessonNoteFr = longCourse ? '8 leçons narrées en français et 8 en anglais, 30 minutes et plus par module' : '4 leçons narrées en français et 4 en anglais';
        return en
          ? p.name + ' — ' + formatCAD(p.priceCents) + ' CAD, taxes included. Video lessons only: ' + lessonNoteEn + ' (slides with burned-in subtitles, written summary per module, access by signed link for 365 days after release). The eBook is a separate product. All 6 CAD courses: bundle ' + formatCAD(PRODUCTS['bundle-cours'].priceCents) + ', taxes included.\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer
          : p.name + ' — ' + formatCAD(p.priceCents) + ' CAD, taxes incluses. Leçons vidéo seulement : ' + lessonNoteFr + ' (diapositives avec sous-titres intégrés, résumé écrit par module, accès par lien signé pendant 365 jours après libération). L\'eBook est un produit séparé. Les 6 cours CAD : bundle ' + formatCAD(PRODUCTS['bundle-cours'].priceCents) + ', taxes incluses.\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer;
      }
      return en
        ? p.name + ' — ' + formatCAD(p.priceCents) + ' CAD, taxes included. (French + English PDFs; all 23 guides together: bundle ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ', taxes included.)\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer
        : p.name + ' — ' + formatCAD(p.priceCents) + ' CAD, taxes incluses. (PDF FR + EN; les 23 guides ensemble : bundle ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ', taxes incluses.)\n' + paymentLine + '\n' + deliveryLine + '\n' + disclaimer;
    }
  }
  // Generic eBooks / courses question.
  if (has('ebook', 'e-book', 'livre numerique', 'livres')) {
    return en
      ? 'REMBOURSÉ premium eBooks (10 CAD eBooks with online reading in French AND English, taxes included, plus 2 USA eBooks in English only priced in USD; no download needed, EPUB + PDF files included):\n' + chatEbookList() +
        '\n• Bundle eBooks — all 10 CAD eBooks — ' + formatCAD(PRODUCTS['bundle-ebooks'].priceCents) + ' CAD (taxes included, value ' + formatCAD(92990) + ')' +
        '\n• Bundle eBooks USA — both USA eBooks — ' + formatMoney(PRODUCTS['bundle-ebooks-usa'].priceCents, 'USD') + ' USD (English only, value ' + formatMoney(16998, 'USD') + ' USD)\n' +
        paymentLine + '\n' + deliveryLine + '\n' + disclaimer
      : 'Les eBooks premium REMBOURSÉ (10 eBooks CAD à lire en ligne en français ET en anglais, taxes incluses, plus 2 eBooks USA en anglais seulement en USD; sans téléchargement nécessaire, fichiers EPUB + PDF inclus) :\n' + chatEbookList() +
        '\n• Bundle eBooks — les 10 eBooks CAD — ' + formatCAD(PRODUCTS['bundle-ebooks'].priceCents) + ' CAD (taxes incluses, valeur ' + formatCAD(92990) + ')' +
        '\n• Bundle eBooks USA — les 2 eBooks USA — ' + formatMoney(PRODUCTS['bundle-ebooks-usa'].priceCents, 'USD') + ' USD (anglais seulement, valeur ' + formatMoney(16998, 'USD') + ' USD)\n' +
        paymentLine + '\n' + deliveryLine + '\n' + disclaimer;
  }
  if (has('cours', 'course', 'video', 'formation en ligne', 'online course')) {
    return en
      ? 'REMBOURSÉ online courses — video lessons only (6 CAD courses (4 or 8 narrated lessons in French and as many in English, 30+ minutes per module), taxes included, plus the USA Taxes course with 8 lessons in English only at 30+ minutes per module priced in USD; slides with burned-in subtitles, written summary per module; eBooks are separate products):\n' + chatCourseList() +
        '\n• Bundle cours — all 6 CAD courses — ' + formatCAD(PRODUCTS['bundle-cours'].priceCents) + ' CAD (taxes included, value ' + formatCAD(229994) + ')\n' +
        paymentLine + '\n' + deliveryLine + '\n' + disclaimer
      : 'Les cours en ligne REMBOURSÉ — leçons vidéo seulement (6 cours CAD (4 ou 8 leçons narrées en français et autant en anglais, 30 minutes et plus par module), taxes incluses, plus le cours USA Taxes avec 8 leçons en anglais seulement de 30 minutes et plus par module en USD; diapositives avec sous-titres intégrés, résumé écrit par module; les eBooks sont des produits séparés) :\n' + chatCourseList() +
        '\n• Bundle cours — les 6 cours CAD — ' + formatCAD(PRODUCTS['bundle-cours'].priceCents) + ' CAD (taxes incluses, valeur ' + formatCAD(229994) + ')\n' +
        paymentLine + '\n' + deliveryLine + '\n' + disclaimer;
  }
  // Catalogue / prices.
  if (has('prix', 'price', 'combien', 'cout', 'cost', 'liste', 'list', 'catalogue', 'catalog',
    'guides', 'produits', 'products', 'quels guides', 'what guides', 'offrez', 'offer')) {
    return en
      ? 'Here are the REMBOURSÉ guides (23 Canada guides (French + English PDFs) in CAD taxes included):\n' + chatGuideList() +
        '\n• Bundle complet — all 23 guides — ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ' CAD (taxes included)' +
        '\nPremium eBooks (10 CAD online reading FR/EN + 2 USA English only in USD, no download needed, plus EPUB + PDF):\n' + chatEbookList() +
        '\n• Bundle eBooks — all 10 CAD eBooks — ' + formatCAD(PRODUCTS['bundle-ebooks'].priceCents) + ' CAD (taxes included)' +
        '\n• Bundle eBooks USA — both USA eBooks — ' + formatMoney(PRODUCTS['bundle-ebooks-usa'].priceCents, 'USD') + ' USD (English only)' +
        '\nOnline courses (video lessons only, 6 CAD FR/EN + USA Taxes English only in USD):\n' + chatCourseList() +
        '\n• Bundle cours — all 6 CAD courses — ' + formatCAD(PRODUCTS['bundle-cours'].priceCents) + ' CAD (taxes included)\n' +
        paymentLine + '\n' + deliveryLine
      : 'Voici les guides REMBOURSÉ (23 guides Canada en français et en anglais, CAD taxes incluses) :\n' + chatGuideList() +
        '\n• Bundle complet — les 23 guides — ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ' CAD (taxes incluses)' +
        '\neBooks premium (10 CAD lecture en ligne FR/EN + 2 USA anglais seulement en USD, sans téléchargement, plus EPUB + PDF) :\n' + chatEbookList() +
        '\n• Bundle eBooks — les 10 eBooks CAD — ' + formatCAD(PRODUCTS['bundle-ebooks'].priceCents) + ' CAD (taxes incluses)' +
        '\n• Bundle eBooks USA — les 2 eBooks USA — ' + formatMoney(PRODUCTS['bundle-ebooks-usa'].priceCents, 'USD') + ' USD (anglais seulement)' +
        '\nCours en ligne (leçons vidéo seulement, 6 CAD FR/EN + USA Taxes anglais seulement en USD) :\n' + chatCourseList() +
        '\n• Bundle cours — les 6 cours CAD — ' + formatCAD(PRODUCTS['bundle-cours'].priceCents) + ' CAD (taxes incluses)\n' +
        paymentLine + '\n' + deliveryLine;
  }
  // Payment.
  if (has('stripe', 'interac', 'payer', 'paiement', 'virement', 'pay', 'payment', 'e-transfer', 'etransfer', 'carte de credit', 'credit card')) {
    return paymentLine + '\n' + deliveryLine + '\n' + (en
      ? 'Place your order on this site first to get your reference, then send the exact total shown.'
      : 'Passez d\'abord votre commande sur ce site pour obtenir votre référence, puis envoyez le total exact affiché.');
  }
  // Delivery.
  if (has('livraison', 'delai', 'recevoir', 'quand', 'delivery', 'when', 'receive', '24 h', '24h', 'instant')) {
    return deliveryLine + '\n' + paymentLine;
  }
  // Format / language.
  if (has('pdf', 'epub', 'format', 'langue', 'language', 'anglais', 'english', 'francais', 'french')) {
    return en
      ? 'Guides are PDF files in French AND English (both included). CAD premium eBooks can be read online in French AND English and USA eBooks in English only, with no download needed (after payment is released, you get a 📖 Read online link by email), and EPUB + PDF files are also included as optional downloads. Online courses are video lessons only: CAD courses have 4 or 8 narrated lessons in French and as many in English at 30+ minutes per module, and the USA Taxes course has 8 lessons in English only at 30+ minutes per module (slides with burned-in subtitles), accessed by signed link; eBooks are separate products. One currency per order (CAD or USD). Delivery is by email within 24 hours after payment is received (no automatic delivery).'
      : 'Les guides sont des fichiers PDF en français ET en anglais (les deux inclus). Les eBooks premium CAD se lisent en ligne en français ET en anglais et les eBooks USA en anglais seulement, sans téléchargement nécessaire (après libération du paiement, vous recevez un lien 📖 Lire en ligne par courriel), et les fichiers EPUB + PDF sont aussi inclus en téléchargement optionnel. Les cours en ligne sont des leçons vidéo seulement : les cours CAD existants ont 4 leçons narrées en français et 4 en anglais, les nouveaux cours CAD longs ont 8 et 8 de 30 minutes et plus par module, et le cours USA Taxes a 8 leçons en anglais seulement de 30 minutes et plus par module (diapositives avec sous-titres intégrés), accessibles par lien signé; les eBooks sont des produits séparés. Une seule devise par commande (CAD ou USD). Livraison par courriel dans les 24 h suivant la réception du paiement (aucune livraison automatique).';
  }
  // How to order.
  if (has('commander', 'acheter', 'order', 'buy', 'comment ca marche', 'how it works', 'how do i')) {
    return en
      ? 'To order: 1) choose your guide(s) or the 23-guide bundle (' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ', taxes included) on this site and submit the order form to get your reference; 2) send the Interac e-Transfer for the exact total to ' + INTERAC_EMAIL + ' (autodeposit) with your reference + email in the transfer message; 3) ' + deliveryLine
      : 'Pour commander : 1) choisissez votre ou vos guides, ou le bundle des 23 guides (' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ', taxes incluses), sur ce site et envoyez le formulaire pour obtenir votre référence; 2) envoyez le virement Interac du total exact à ' + INTERAC_EMAIL + ' (dépôt automatique) avec votre référence + votre courriel dans le message du virement; 3) ' + deliveryLine;
  }
  // Taxes included.
  if (has('taxe', 'tax', 'tps', 'tvq', 'gst', 'qst', 'incluse', 'included')) {
    return en
      ? 'Yes — CAD prices shown on REMBOURSÉ include taxes; USA products are priced in USD, English only, and each order uses one currency (CAD or USD). The 23-guide bundle is ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ', taxes included.'
      : 'Oui — les prix CAD affichés sur REMBOURSÉ incluent les taxes; les produits USA sont en USD, anglais seulement, et chaque commande utilise une seule devise (CAD ou USD). Le bundle des 23 guides est ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + ', taxes incluses.';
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
      ? 'Hello! I can help with the REMBOURSÉ guides and prices (taxes included), the 23-guide bundle, Interac payment and delivery. What would you like to know?'
      : 'Bonjour! Je peux vous aider avec les guides REMBOURSÉ et leurs prix (taxes incluses), le bundle des 23 guides, le paiement Interac et la livraison. Que voulez-vous savoir?';
  }
  // Generic tax topic: point to the guides, no personalized advice.
  if (has('impot', 'tax return', 'declaration', 'deduction', 'credit', 'revenu', 'income', 'arc', 'cra', 'revenu quebec')) {
    return (en
      ? 'REMBOURSÉ sells French + English PDF guides on topics like refunds, self-employment, rental income, students, families, retirement, crypto, RRSP/TFSA, audits and more — each priced with taxes included, or all 23 in the bundle for ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + '. Tell me a topic and I will give you the matching guide and price. '
      : 'REMBOURSÉ vend des guides PDF en français et en anglais sur des sujets comme le remboursement, le travail autonome, les revenus locatifs, les étudiants, la famille, la retraite, la crypto, le REER/CELI, les audits et plus — chaque prix taxes incluses, ou les 23 guides en bundle pour ' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + '. Dites-moi un sujet et je vous donnerai le guide et le prix correspondants. ') + disclaimer;
  }
  // Off-topic: polite refusal + redirect, never echo the message.
  return en
    ? 'Sorry, I can only answer questions about REMBOURSÉ: the guides and prices (taxes included), the 23-guide bundle (' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + '), Interac payment to ' + INTERAC_EMAIL + ', and manual delivery within 24 hours after payment. ' + contactLine
    : 'Désolé, je peux seulement répondre aux questions sur REMBOURSÉ : les guides et les prix (taxes incluses), le bundle des 23 guides (' + formatCAD(PRODUCTS['bundle-complet'].priceCents) + '), le paiement Interac à ' + INTERAC_EMAIL + ' et la livraison manuelle dans les 24 h suivant le paiement. ' + contactLine;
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
      'Cache-Control': 'no-cache',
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

  if (req.method === 'GET' && pathname === '/') adminDb.incVisit(req.headers['x-forwarded-for']||req.socket.remoteAddress,pathname);
  if (pathname === '/admin' || pathname === '/admin-stats') {
    req.url = '/admin-stats.html'; return serveStatic(req, res, '/admin-stats.html');
  }
  if (pathname === '/api/admin/stats') {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Méthode non permise.' });
    if (rateLimited(req, res, 'admin', 20, 15 * 60 * 1000)) return;
    return readJsonBody(req, res, async (payload) => {
      if (!process.env.ADMIN_PASSWORD) return sendJson(res, 503, { ok: false, error: 'ADMIN_PASSWORD non configuré' });
      if (!adminDb.checkPassword(payload && payload.password)) return sendJson(res, 401, { ok: false, error: 'Mot de passe admin invalide' });
      return sendJson(res, 200, await adminDb.stats());
    });
  }
  if (pathname === '/health') {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Méthode non permise.' });
    return sendJson(res, 200, {
      ok: true, storage: 'email_only', orders_stored: false, admin_db: adminDb.mode, visits_counter: true,
      email_configured: emailjsConfigured(), chat: true, release_configured: releaseConfigured(), stripe_configured: stripeConfigured(), stripe_business_name: stripeBusinessName(), videos_configured: videosConfigured(),
    });
  }
  if (pathname === '/api/products') {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Méthode non permise.' });
    return sendJson(res, 200, {
      ok: true,
      currency: 'CAD',
      taxesIncluded: true,
      products: Object.values(PRODUCTS).map((p) => ({
        id: p.id, name: p.name, price: p.priceCents / 100,
        currency: productCurrency(p),
        priceFormatted: formatMoney(p.priceCents, productCurrency(p)),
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
  if (pathname === '/release') {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Méthode non permise.' });
    if (rateLimited(req, res, 'release', 30, 15 * 60 * 1000)) return;
    return handleReleaseGet(req, res, url);
  }
  if (pathname === '/release/confirm') {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Méthode non permise.' });
    if (rateLimited(req, res, 'release', 30, 15 * 60 * 1000)) return;
    return handleReleaseConfirm(req, res);
  }
  if (pathname === '/download') {
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false, error: 'Méthode non permise.' });
    if (rateLimited(req, res, 'download', 120, 15 * 60 * 1000)) return;
    return handleDownload(req, res, url);
  }
  if (pathname === '/lire') {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Méthode non permise.' });
    if (rateLimited(req, res, 'lire', 60, 15 * 60 * 1000)) return;
    return handleEbookReader(req, res, url);
  }
  if (pathname === '/cours') {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Méthode non permise.' });
    if (rateLimited(req, res, 'cours', 60, 15 * 60 * 1000)) return;
    return handleCoursePage(req, res, url);
  }
  if (pathname === '/video') {
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false, error: 'Méthode non permise.' });
    if (rateLimited(req, res, 'video', 600, 15 * 60 * 1000)) return;
    return handleVideo(req, res, url);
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

module.exports = { server, PRODUCTS, PRODUCT_PDF, PRODUCT_PDFS, PRODUCT_FILES, BUNDLES, GUIDE_IDS, EBOOK_IDS, EBOOK_CAD_IDS, EBOOK_USA_IDS, COURSE_IDS, COURSE_CAD_IDS, COURSE_USA_IDS, COURSES, courseVideoFile, courseLangs, ebookLangs, expandProductIds, validateOrder, buildOrderResponse, formatCAD, formatMoney, chatReply, emailjsConfigured, stripeConfigured, stripeBusinessName, stripeCheckoutParams, createStripeCheckoutSession, signToken, verifyToken, releaseConfigured, videosConfigured, renderEpubHtml, sanitizeEpubChapter };
