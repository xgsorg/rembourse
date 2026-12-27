'use strict';
/* REMBOURSÉ — panier + commande (email-only, aucun stockage côté serveur)
   FR/EN toggle, promo bubble, chat. No inline scripts/styles (CSP 'self'). */

// Mirror of the server catalogue for display only.
// The server always recomputes the authoritative total.
const PRODUCTS = {
  'guide-remboursement': { name: 'Guide — Maximiser son remboursement (Québec / fédéral)', nameEn: 'Guide — Maximize Your Refund (Quebec / federal)', price: 58.99 },
  'checklist-feuillets': { name: "Checklist — Feuillets d'impôts", nameEn: 'Checklist — Tax Slips', price: 25.99 },
  'guide-travailleur-autonome': { name: 'Guide — Travailleur autonome : déductions', nameEn: 'Guide — Self-Employed: Deductions', price: 77.99 },
  'guide-revenus-locatifs': { name: 'Guide — Revenus locatifs', nameEn: 'Guide — Rental Income', price: 77.99 },
  'guide-etudiant': { name: 'Guide — Étudiant : crédits et remboursement', nameEn: 'Guide — Student: Credits and Refunds', price: 38.99 },
  'guide-nouvel-arrivant': { name: 'Guide — Nouvel arrivant au Canada', nameEn: 'Guide — Newcomer to Canada', price: 58.99 },
  'guide-famille-enfants': { name: 'Guide — Famille et enfants', nameEn: 'Guide — Family and Children', price: 58.99 },
  'guide-retraite': { name: 'Guide — Retraité : pensions et crédits', nameEn: 'Guide — Retiree: Pensions and Credits', price: 58.99 },
  'guide-crypto-investissements': { name: 'Guide — Crypto et investissements', nameEn: 'Guide — Crypto and Investments', price: 77.99 },
  'guide-deductions-employes': { name: 'Guide — Déductions des employés', nameEn: 'Guide — Employee Deductions', price: 51.99 },
  'guide-dons-charite': { name: 'Guide — Dons et crédits de bienfaisance', nameEn: 'Guide — Donations and Charitable Credits', price: 38.99 },
  'guide-frais-medicaux': { name: 'Guide — Frais médicaux', nameEn: 'Guide — Medical Expenses', price: 38.99 },
  'guide-epargne-reer-celi': { name: 'Guide — REER, CELI et CELIAPP', nameEn: 'Guide — RRSP, TFSA and FHSA', price: 58.99 },
  'guide-premiere-maison': { name: 'Guide — Achat première maison', nameEn: 'Guide — Buying Your First Home', price: 58.99 },
  'guide-separation-divorce': { name: 'Guide — Séparation et divorce', nameEn: 'Guide — Separation and Divorce', price: 58.99 },
  'guide-handicap-ciph': { name: 'Guide — Handicap et CIPH', nameEn: 'Guide — Disability and the DTC', price: 51.99 },
  'guide-acomptes-provisionnels': { name: 'Guide — Acomptes provisionnels', nameEn: 'Guide — Instalment Payments', price: 38.99 },
  'guide-erreurs-redressement': { name: 'Guide — Erreurs et redressement ARC/Revenu Québec', nameEn: 'Guide — Errors and Reassessments (CRA/Revenu Québec)', price: 51.99 },
  'guide-audit-verification': { name: 'Guide — Audit et vérification ARC / Revenu Québec', nameEn: 'Guide — CRA / Revenu Québec Audits and Reviews', price: 103.99 },
  'guide-protection-audit': { name: "Guide — Protection audit lors de la déclaration d'impôt", nameEn: 'Guide — Audit Protection When Filing Your Tax Return', price: 129.99 },
  'guide-flip-immobilier': { name: 'Guide — Flip immobilier : acheter, rénover, revendre', nameEn: 'Guide — Real Estate Flipping: Buy, Renovate, Resell', price: 103.99 },
  'guide-succession-testament': { name: 'Guide — Succession et testament', nameEn: 'Guide — Estates and Wills', price: 77.99 },
  'guide-budget-dettes': { name: 'Guide — Budget et dettes', nameEn: 'Guide — Budget and Debt', price: 51.99 },
  'bundle-complet': { name: 'Bundle complet — Les 23 guides (FR + EN)', nameEn: 'Complete Bundle — All 23 Guides (FR + EN)', price: 599.99 },
  'ebook-argent-quebec': { name: "eBook — L'Argent au Québec : budget, dettes, épargne", nameEn: 'eBook — Money in Quebec: Budget, Debt and Saving', price: 79.99 },
  'ebook-impots-complet': { name: 'eBook — Impôts Québec + fédéral : le livre complet', nameEn: 'eBook — Quebec + Federal Taxes: The Complete Book', price: 89.99 },
  'ebook-travailleur-autonome': { name: 'eBook — Devenir travailleur autonome au Québec', nameEn: 'eBook — Becoming Self-Employed in Quebec', price: 89.99 },
  'ebook-immobilier': { name: 'eBook — Immobilier : locatif, flip et impôts', nameEn: 'eBook — Real Estate: Rentals, Flipping and Taxes', price: 99.99 },
  'ebook-investir': { name: 'eBook — Investir : REER, CELI, bourse et crypto', nameEn: 'eBook — Investing: RRSP, TFSA, Stocks and Crypto', price: 89.99 },
  'ebook-entreprise': { name: 'eBook — Entreprise : incorporation, comptabilité et taxes', nameEn: 'eBook — Business: Incorporation, Accounting and Taxes', price: 99.99 },
  'ebook-retraite-avancee': { name: 'eBook — Retraite avancée : RRQ, PSV, FERR et décaissement optimal', nameEn: 'eBook — Advanced Retirement: QPP, OAS, RRIF and Optimal Drawdown', price: 89.99 },
  'ebook-succession-avancee': { name: 'eBook — Succession avancée : testament, liquidateur, fiducie et impôts au décès', nameEn: 'eBook — Advanced Estates: Wills, Liquidators, Trusts and Tax at Death', price: 99.99 },
  'ebook-flip-avance': { name: 'eBook — Flip immobilier avancé : acheter, rénover, revendre avec profit', nameEn: 'eBook — Advanced Real Estate Flipping: Buy, Renovate, Resell at a Profit', price: 99.99 },
  'ebook-crypto-avance': { name: 'eBook — Crypto avancée : investir, sécuriser et déclarer ses gains', nameEn: 'eBook — Advanced Crypto: Investing, Security and Reporting Your Gains', price: 89.99 },
  'bundle-ebooks': { name: 'Bundle eBooks — Les 10 eBooks premium CAD (EPUB + PDF, FR + EN)', nameEn: 'eBook Bundle — All 10 CAD Premium eBooks (EPUB + PDF, FR + EN)', price: 499.99 },
  'ebook-usa-taxes': { name: 'eBook — USA Taxes: Filing, Deductions and Credits (English only, USD)', nameEn: 'eBook — USA Taxes: Filing, Deductions and Credits (English only, USD)', price: 79.99, currency: 'USD' },
  'ebook-usa-business': { name: 'eBook — USA Business: LLC, 1099, Bookkeeping and Taxes (English only, USD)', nameEn: 'eBook — USA Business: LLC, 1099, Bookkeeping and Taxes (English only, USD)', price: 89.99, currency: 'USD' },
  'bundle-ebooks-usa': { name: 'Bundle eBooks USA — Les 2 eBooks USA (EPUB + PDF, English only, USD)', nameEn: 'USA eBook Bundle — Both USA eBooks (EPUB + PDF, English only, USD)', price: 149.99, currency: 'USD' },
  'cours-argent': { name: "Cours en ligne — L'Argent au Québec (4 vidéos FR/EN)", nameEn: 'Online Course — Money in Quebec (4 Videos FR/EN)', price: 299.99 },
  'cours-impots': { name: 'Cours en ligne — Impôts Québec + fédéral (4 vidéos FR/EN)', nameEn: 'Online Course — Quebec + Federal Taxes (4 Videos FR/EN)', price: 299.99 },
  'cours-business': { name: 'Cours en ligne — Business & travail autonome (4 vidéos FR/EN)', nameEn: 'Online Course — Business & Self-Employment (4 Videos FR/EN)', price: 299.99 },
  'cours-retraite': { name: 'Cours en ligne — Retraite avancée (8 vidéos FR/EN, 30 min et plus par module)', nameEn: 'Online Course — Advanced Retirement (8 Videos FR/EN, 30+ min per module)', price: 449.99 },
  'cours-immobilier': { name: 'Cours en ligne — Immobilier et flip avancé (8 vidéos FR/EN, 30 min et plus par module)', nameEn: 'Online Course — Real Estate and Advanced Flipping (8 Videos FR/EN, 30+ min per module)', price: 499.99 },
  'cours-crypto': { name: 'Cours en ligne — Crypto avancée (8 vidéos FR/EN, 30 min et plus par module)', nameEn: 'Online Course — Advanced Crypto (8 Videos FR/EN, 30+ min per module)', price: 449.99 },
  'bundle-cours': { name: 'Bundle cours — Les 6 cours vidéo CAD (FR/EN)', nameEn: 'Course Bundle — All 6 CAD Video Courses (FR/EN)', price: 1499.99 },
  'cours-usa-taxes': { name: 'Cours en ligne — USA Taxes (8 vidéos, English only, 30+ min per module, USD)', nameEn: 'Online Course — USA Taxes (8 Videos, English only, 30+ min per module, USD)', price: 399.99, currency: 'USD' },
};

/* English translations for every [data-i18n] / [data-i18n-html] element.
   The French originals are captured from the DOM at load and restored. */
const I18N_EN = {
  navAria: 'Main navigation',
  navGuides: 'Guides',
  navEbooks: 'eBooks',
  navCours: 'Courses',
  ebooksTitle: 'Our premium eBooks',
  ebooksSub: 'Complete premium books of 12,000+ words and 60+ PDF pages per language, 15+ chapters, fictional examples and checklists: over an hour of reading each.',
  ebooksLangNote: '📖 Every CAD eBook can be read online in French AND English, and every USA eBook in English only, with no download needed — EPUB + PDF files also included as optional downloads (CAD taxes included; USA eBooks in USD). One currency per order.',
  usdOnly: 'USD, English only',
  bundleEbooksTag: 'Best value — save $429.91',
  bundleEbooksTitle: 'eBook bundle — all 10 CAD premium eBooks (EPUB + PDF, FR + EN)',
  bundleEbooksDesc: 'All 10 CAD eBooks: money in Quebec, complete taxes, self-employment, real estate, investing, business, advanced retirement, advanced estates, advanced flipping and advanced crypto. Each readable online in French and English with no download needed, plus optional EPUB + PDF files. Total value of $929.90 if bought separately.',
  bundleEbooksLi1: 'All 10 complete books to read online (FR/EN, no download needed) + 40 optional EPUB/PDF files',
  bundleEbooksUsaTag: 'USA bundle — save $19.99 USD',
  bundleEbooksUsaTitle: 'USA eBook bundle — both USA eBooks (EPUB + PDF, English only, USD)',
  bundleEbooksUsaDesc: 'Both USA eBooks in English only: USA Taxes and USA Business. Each readable online in English with no download needed, plus optional EPUB + PDF files. Total value of $169.98 USD if bought separately. One currency per order (CAD or USD).',
  bundleEbooksUsaLi1: 'Both complete USA books to read online (English only, no download needed) + 4 optional EPUB/PDF files',
  bundleEbooksUsaLi2: 'USA federal taxes, credits, LLC, 1099, bookkeeping and business taxes',
  bundleEbooksUsaLi3: 'One payment in USD, one email delivery',
  bundleEbooksLi2: 'Money, taxes, business, real estate and investing',
  bundleEbooksLi3: 'One payment, one email delivery',
  coursTitle: 'Our online courses',
  coursSub: 'CAD courses are 4 or 8 narrated video lessons in French and as many in English, at 30+ minutes per module; the USA Taxes course is 8 lessons in English only at 30+ minutes per module. Slides, burned-in subtitles and a written summary per module. eBooks are separate products.',
  coursLangNote: 'Access by signed link for 365 days after your order is released (CAD taxes included; USA Taxes course in USD). One currency per order.',
  bundleCoursTag: 'Best value — save $799.95',
  bundleCoursTitle: 'Course bundle — all 6 CAD video courses (FR/EN)',
  bundleCoursDesc: 'All 6 complete CAD video courses: Money in Quebec, Quebec + Federal Taxes, Business & Self-Employment, Advanced Retirement, Real Estate and Advanced Flipping, and Advanced Crypto. 72 narrated video lessons (36 FR + 36 EN) with written summaries, 30+ minutes per module. Total value of $2,299.94 if bought separately.',
  bundleCoursLi1: 'Written summary and checklist per module',
  bundleCoursLi2: '72 narrated video lessons with slides and subtitles',
  bundleCoursLi3: 'Access by signed link for 365 days',
  faq8q: 'What format are the eBooks in?',
  faq8a: 'Every CAD premium eBook can be read online in French AND English, and every USA eBook in English only, with no download needed: after your payment is received and released (within 24 hours), you get a 📖 Read online link by email to read the whole book in your browser (FR/EN toggle for CAD eBooks). EPUB (e-reader, tablet, phone) and PDF files are also included as optional downloads.',
  faq9q: 'How does access to the video courses work?',
  faq9a: 'All CAD courses are 4 or 8 narrated video lessons in French plus as many in English, at 30+ minutes per module; the USA Taxes course is 8 lessons in English only at 30+ minutes per module. Slides, burned-in subtitles and a written summary per module. After payment is received, you get a signed access link by email, valid for 365 days, to watch the videos. eBooks are separate products.',
  navHow: 'How it works',
  navOrder: 'Order',
  heroEyebrow: 'REMBOURSÉ · Digital tax guides · Quebec & federal',
  heroTitle: 'Pay less tax.<br>Keep more of your money.',
  heroSub: 'Practical guides written by a tax preparer to help you understand your deductions, ' +
    'credits and tax slips — without unnecessary jargon. <strong>Every guide includes both the French and English PDF.</strong> Prices in Canadian dollars, <strong>taxes included</strong>. ' +
    'Delivered by email within 24 hours.',
  heroSeeGuides: 'See the guides',
  heroHow: 'How it works',
  heroPoint1: '✓ Taxes included, no hidden fees',
  heroPoint2: '✓ Pay by Interac e-Transfer',
  heroPoint3: '✓ Delivered by email within 24 hours',
  guidesTitle: 'Our guides',
  guidesSub: 'Choose a guide, or get the complete bundle and save $852.78.',
  guidesLangNote: 'Canada guides in French + English — every guide includes both PDFs (CAD, taxes included).',
  taxesIncluded: 'CAD, taxes included',
  bundleTag: 'Best value — save $852.78',
  bundleTitle: 'Complete bundle — all 23 guides (FR + EN)',
  bundleDesc: 'All 23 guides: refund, checklist, self-employed, rental income, student, newcomer, ' +
    'family, retiree, crypto/investments, employees, donations, medical expenses, RRSP/TFSA/FHSA, ' +
    'first home, separation/divorce, disability/DTC, instalments, errors/reassessments, ' +
    'audits/reviews, audit protection, real estate flipping, estates/wills and budget/debt. Total value of $1,452.77 if bought separately. ' +
    'Every guide includes both the French and English PDF.',
  bundleLi1: 'All 23 complete digital guides, in French and English (46 PDFs)',
  bundleLi2: 'Ideal for the whole family, at every stage of life',
  bundleLi3: 'One payment, one email delivery',
  howTitle: 'How it works',
  step1Title: 'Order',
  step1Text: 'Choose your guides, enter your name and email, and confirm your order in one click. ' +
    'You will receive an order reference (e.g. REMBOURSE-XXXXXX).',
  step2Title: 'Pay by Interac e-Transfer',
  step2Text: 'Send the total (taxes included) by Interac e-Transfer to <strong>ligne15000@outlook.com</strong> ' +
    '— autodeposit is on, no security question needed. Include your order reference and your email ' +
    'in the transfer message.',
  step3Title: 'Receive your guides',
  step3Text: 'Once your payment is received, your guides are sent <strong>manually by email</strong> ' +
    'to the address you provided, within <strong>24 hours</strong>. Check your junk mail folder too.',
  orderTitle: 'Your order',
  orderSub: 'No account to create. No data is stored on this site: your order reaches us by email.',
  cartTitle: 'Cart',
  cartEmpty: 'Your cart is empty. <a href="#guides">Choose a guide above.</a>',
  cartTotalLabel: 'Total (taxes included):',
  nameLabel: 'Full name',
  namePlaceholder: 'E.g. Marie Tremblay',
  emailLabel: 'Delivery email',
  emailPlaceholder: 'you@example.ca',
  emailHint: 'Your guides will be sent to this address once your payment is received.',
  formHint: 'When you confirm, you will receive your order reference and the Interac payment ' +
    'instructions. Nothing is paid on this site.',
  faqTitle: 'Frequently asked questions',
  faq1q: 'How will I receive my guides?',
  faq1a: 'By email, at the address you enter in the form. Guides are sent manually after your ' +
    'Interac e-Transfer is received, within 24 hours. Please check your junk mail folder. ' +
    'Every guide includes both the French and English PDF.',
  faq2q: 'How do I pay?',
  faq2a: 'By Interac e-Transfer to <strong>ligne15000@outlook.com</strong>. Autodeposit is enabled: ' +
    'no security question to create. In the transfer message, you must include your order reference ' +
    '(e.g. REMBOURSE-XXXXXX) and your email, so we can match your payment to your order.',
  faq3q: 'Do prices include taxes?',
  faq3a: 'CAD prices include taxes. USA products are priced in USD, English only. Each order uses one currency (CAD or USD), and your cart total is the exact amount to pay.',
  faq4q: 'What happens after I order?',
  faq4a: 'You receive an order reference. If your order is sent automatically, all that is left is ' +
    'to pay; otherwise, a button lets you email us your order (pre-filled message). Then send your ' +
    'Interac e-Transfer with the reference in the message. Once payment is received, your guides ' +
    'are emailed to you within 24 hours.',
  faq5q: 'What if I have not received anything after 24 hours?',
  faq5a: 'First check your junk mail, then write to us at <strong>ligne15000@outlook.com</strong> ' +
    'with your order reference. We will check that your payment was received and resend your guides.',
  faq6q: 'Can I get a refund?',
  faq6a: 'Since these are digital products delivered by email, sales are final once the guides have ' +
    'been sent. If you paid by mistake or paid twice, write to us with your order reference and ' +
    'we will sort it out.',
  faq7q: 'Do these guides replace personalized tax advice?',
  faq7a: 'No. They are general-information guides to help you understand the rules and prepare your ' +
    'documents. They are not personalized tax advice. For your specific situation, consult a professional.',
  footerTagline: '<strong>REMBOURSÉ</strong> — Digital tax guides, Quebec &amp; federal.',
  footerContact: 'Orders and support: <a href="mailto:ligne15000@outlook.com">ligne15000@outlook.com</a>',
  footerDisclaimer: 'Important notice: the content of these guides is provided for general information ' +
    'only and does not constitute personalized tax, accounting or legal advice. Tax rules change and ' +
    'every situation is different; check the rules in effect with the Canada Revenue Agency and ' +
    'Revenu Québec, or consult a professional for your specific case.',
  footerMuted: 'No order is stored on this site. Payment by Interac e-Transfer, manual email delivery ' +
    'within 24 hours after payment is received.',
  promoBtnAria: 'See the offer',
  closeAria: 'Close',
  promoTitle: '📣 Complete bundle — all 23 guides (FR + EN)',
  promoText: 'All <strong>23 guides</strong> in French and English for <strong>$599.99</strong> CAD, taxes included — ' +
    'instead of $1,452.77. Also: <strong>10 CAD premium eBooks</strong> (EPUB + PDF, FR + EN) bundled at <strong>$499.99</strong>, ' +
    '<strong>2 USA eBooks</strong> (English only) bundled at <strong>$149.99 USD</strong> and <strong>6 CAD online video courses</strong> (FR/EN) bundled at <strong>$1,499.99</strong>, CAD taxes included.',
  promoPoint1: '✓ Pay by Interac e-Transfer',
  promoPoint2: '✓ Delivered by email within 24 hours after payment is received',
  promoPoint3: '✓ Taxes included, no hidden fees',
  promoCta: 'See the bundle',
  chatBtnAria: 'Open chat',
  chatTitle: '💬 Have a question?',
  chatWarning: '⚠ Never share your SIN (Social Insurance Number) or your banking information in this chat.',
  chatPlaceholder: 'Type your question…',
  chatInputAria: 'Your message',
  chatSend: 'Send',
};

/* English product-card contents, keyed by product id. */
const CARDS_EN = {
  'guide-remboursement': {
    tag: 'Most popular', title: 'Maximize Your Refund', subtitle: 'Quebec / federal',
    desc: 'The credits and deductions most people forget — and how to claim every dollar you are entitled to.',
    contents: [
      'Federal and Quebec credits people often forget',
      'Medical expenses, donations, tuition fees, RRSP/FHSA',
      'Solidarity credit, family allowance, GST/QST',
      'Mistakes that shrink or delay a refund',
      'Step-by-step example with real numbers',
    ],
  },
  'checklist-feuillets': {
    tag: 'Essential', title: 'Tax Slip Checklist', subtitle: 'Forget nothing before you file',
    desc: 'The complete list of slips and documents to gather before doing your taxes, federal and Quebec.',
    contents: [
      'T4 / Relevé 1, T4A, T5 / Relevé 3, T3 / Relevé 16',
      'RRSP and FHSA statements, childcare expenses (Relevé 24)',
      'Documents for your situation (student, retiree, renter…)',
      'Where to find a lost slip (CRA / Revenu Québec)',
      'Check-off format, ready to print',
    ],
  },
  'guide-travailleur-autonome': {
    tag: 'Self-employed', title: 'Self-Employed — Deductions', subtitle: 'Eligible expenses and bookkeeping',
    desc: 'Everything you can deduct as a self-employed worker, and how to keep your books so you lose nothing — and no expense gets denied.',
    contents: [
      'Home office, vehicle, phone, internet',
      'Equipment, software, advertising, training',
      'GST/QST: when to register, input tax credits',
      'Deadlines: instalment payments, due dates',
      'Simple income and expense tracking template',
    ],
  },
  'guide-revenus-locatifs': {
    tag: 'Landlords', title: 'Rental Income', subtitle: 'Report and deduct without errors',
    desc: 'How to report your rental income and deduct your eligible expenses, without confusing current expenses and capital expenses.',
    contents: [
      'Income to report and form T776 / TP-128',
      'Mortgage interest, taxes, insurance, maintenance',
      'Current expenses vs. capital expenses',
      'Capital cost allowance (CCA): benefits and resale traps',
      'Short-term rentals (Airbnb) and GST/QST',
    ],
  },
  'guide-etudiant': {
    tag: 'Students', title: 'Student — Credits and Refunds', subtitle: 'Tuition fees, scholarships and your first refund',
    desc: 'File even with no income and never lose a tuition credit.',
    contents: [
      'T2202 / Relevé 8, carrying forward and transferring credits',
      'Scholarships, RESP and financial aid',
      'Part-time jobs, solidarity credit and GST/QST',
      'Moving for your studies',
    ],
  },
  'guide-nouvel-arrivant': {
    tag: 'Newcomers', title: 'Newcomer to Canada', subtitle: 'Your first tax return, stress-free',
    desc: 'Tax residency and your first Quebec and federal returns, step by step.',
    contents: [
      'Arrival date and income before/after',
      'Credits, child benefits and GST/QST',
      'Foreign property and documents to keep',
      'Common first-year mistakes',
    ],
  },
  'guide-famille-enfants': {
    tag: 'Families', title: 'Family and Children', subtitle: 'Benefits, childcare and family credits',
    desc: 'Quebec family allowance, Canada child benefit, childcare expenses and RESPs: everything parents can claim.',
    contents: [
      'Quebec family allowance and federal Canada child benefit',
      'Childcare expenses: Relevé 24 and the credit',
      'RESPs and grants',
      'Birth, separation, single parent',
    ],
  },
  'guide-retraite': {
    tag: 'Retirees', title: 'Retiree — Pensions and Credits', subtitle: 'QPP, OAS, RRIF and pension splitting',
    desc: 'Optimize your retirement income and credits, as a couple or on your own.',
    contents: [
      'QPP/CPP, OAS and employer pensions',
      'RRIF/RRSP: withdrawals and withholding tax',
      'Pension income splitting',
      'Age amount, medical expenses, instalments',
    ],
  },
  'guide-crypto-investissements': {
    tag: 'Investors', title: 'Crypto and Investments', subtitle: 'Capital gains without errors',
    desc: 'Bitcoin, stocks, ETFs: calculate your gains and losses correctly.',
    contents: [
      'Adjusted cost base (average cost)',
      'Selling, trading, staking, mining',
      'Capital losses and the superficial loss rule',
      'TFSA/RRSP: traps to avoid, records to keep',
    ],
  },
  'guide-deductions-employes': {
    tag: 'Employees', title: 'Employee Deductions', subtitle: 'Working from home, vehicle and employment expenses',
    desc: 'What salaried employees can deduct — with the right signed forms.',
    contents: [
      'T2200 / TP-64.3 and working from home',
      'Vehicle and employment mileage',
      'Tools, dues, training',
      'Moving for a job',
    ],
  },
  'guide-dons-charite': {
    tag: 'Donations', title: 'Donations and Charitable Credits', subtitle: 'Give smart, claim the maximum',
    desc: 'Registered charities, official receipts and strategies for your donations.',
    contents: [
      'Federal and Quebec rates, limits and 5-year carry-forward',
      'Gifts in kind and listed securities',
      'Pooling donations between spouses',
      'Mistakes and scams to avoid',
    ],
  },
  'guide-frais-medicaux': {
    tag: 'Health', title: 'Medical Expenses', subtitle: 'Claim every eligible expense',
    desc: 'Medication, dental care, glasses, travel for treatment.',
    contents: [
      'Threshold and choosing your 12-month period',
      'Who claims: spouse, children, dependants',
      'Caregiver credit in Quebec',
      'Receipts to keep',
    ],
  },
  'guide-epargne-reer-celi': {
    tag: 'Savings', title: 'RRSP, TFSA and FHSA', subtitle: 'The right account, at the right time',
    desc: 'Contribution room, deductions and penalty-free withdrawals.',
    contents: [
      'RRSP: deduct now or carry forward',
      'TFSA: withdrawals and getting room back',
      'FHSA, Home Buyers’ Plan and Lifelong Learning Plan',
      'Excess contributions to avoid',
    ],
  },
  'guide-premiere-maison': {
    tag: 'First home', title: 'Buying Your First Home', subtitle: 'FHSA, Home Buyers’ Plan and buyer credits',
    desc: 'Every program that helps you buy your first home.',
    contents: [
      'FHSA + Home Buyers’ Plan + TFSA combined',
      'First-time home buyers’ credit',
      'GST/QST rebate on new homes',
      'Welcome tax and costs to plan for',
    ],
  },
  'guide-separation-divorce': {
    tag: 'Separation', title: 'Separation and Divorce', subtitle: 'Taxes, support payments and benefits',
    desc: 'Marital status, support payments and dividing property.',
    contents: [
      'Child support vs. spousal support',
      'Shared custody, Canada child benefit and family allowance',
      'Single-parent credit, RRSP rollover',
      'Notifying the CRA and Revenu Québec',
    ],
  },
  'guide-handicap-ciph': {
    tag: 'Disability', title: 'Disability and the DTC', subtitle: 'The credit, retroactive claims and the RDSP',
    desc: 'The disability tax credit, step by step.',
    contents: [
      'Form T2201 and eligibility',
      'Retroactive claims up to 10 years',
      'Transferring to a spouse or parent',
      'RDSP, caregiver credit, related expenses',
    ],
  },
  'guide-acomptes-provisionnels': {
    tag: 'Instalments', title: 'Instalment Payments', subtitle: 'Pay in advance without interest',
    desc: 'Who has to pay, how much, and on which dates.',
    contents: [
      'Quarterly federal/Quebec due dates',
      '3 calculation methods',
      'Reducing your instalments: the risks',
      'Self-employed, retirees, landlords',
    ],
  },
  'guide-erreurs-redressement': {
    tag: 'Reassessments', title: 'Errors and Reassessments', subtitle: 'Correct, dispute, defend yourself',
    desc: 'Notices of assessment, adjustments and objections.',
    contents: [
      'T1-ADJ / TP-1.R: adjusting your return',
      'Objections and deadlines',
      'Reviews: documents to provide',
      'Penalties, interest, voluntary disclosure',
    ],
  },
  'guide-audit-verification': {
    tag: 'Audit / review', title: 'CRA / Revenu Québec Audits and Reviews', subtitle: 'Respond, document and defend yourself',
    desc: 'Received a review or audit letter? Understand what is being asked, prepare your proof and respond on time.',
    contents: [
      'Review letters: deadlines and documents requested',
      'Proof to gather: income, expenses, deductions',
      'Notice of assessment, objection and appeal',
      'Penalties, interest and voluntary disclosure',
      'Mistakes to avoid during an audit',
    ],
  },
  'guide-protection-audit': {
    tag: 'Audit protection', title: 'Audit Protection — Your Tax Return', subtitle: 'Reduce the risks before you file',
    desc: 'Prepare a consistent, documented and defensible return before filing, then be ready if the CRA or Revenu Québec asks for proof. No guarantee of avoiding an audit.',
    contents: [
      'Complete income and reconciled slips',
      'Credits, deductions and expenses you can prove',
      'Higher-risk situations: self-employed, rental, crypto, family',
      'Final review, record-keeping and pre-filing checklist',
    ],
  },
  'guide-flip-immobilier': {
    tag: 'New — Premium', title: 'Real Estate Flipping', subtitle: 'Buy, renovate, resell without a reassessment',
    desc: 'Business income or capital gain, GST/QST on resale and deductible expenses: the flip that stays profitable after tax.',
    contents: [
      'Business income vs. capital gain: the factors examined',
      'GST/QST: substantial renovation and taxable resale',
      'The 365-day anti-flipping rule and principal residence',
      'Profit calculation, financing and structure (personal/corporation)',
      'French PDF + English PDF included',
    ],
  },
  'guide-succession-testament': {
    tag: 'New — Premium', title: 'Estates and Wills', subtitle: 'Tax at death, wills and settlement',
    desc: 'Final return, deemed disposition of the RRSP, spousal rollover and notarial wills: protecting your loved ones.',
    contents: [
      'Tax at death: RRSP/RRIF, TFSA, principal residence',
      'Optional returns and rollover elections',
      'Notarial will, protection mandate, common-law partners',
      'Liquidator, inventory and clearance certificate',
      'French PDF + English PDF included',
    ],
  },
  'guide-budget-dettes': {
    tag: 'New', title: 'Budget and Debt', subtitle: 'Regain control of your money',
    desc: 'A realistic budget, an emergency fund and a debt payoff plan, up to a consumer proposal if needed.',
    contents: [
      'Three-block budget and irregular expenses',
      'Avalanche or snowball: paying off debt faster',
      'Consolidation, negotiation and your credit file',
      'Consumer proposals, bankruptcy and traps to avoid',
      'French PDF + English PDF included',
    ],
  },
  'ebook-argent-quebec': {
    tag: 'Premium eBook — EPUB + PDF', title: 'Money in Quebec', subtitle: 'Budget, debt, saving: the complete book',
    desc: '12 chapters to take back control: financial picture, budget, emergency fund, debt payoff, credit, TFSA/RRSP and Quebec benefits.',
    contents: ['A budget that holds, irregular expenses provisioned', 'Avalanche or snowball: paying off debt faster', 'Consumer proposals and bankruptcy explained', '90-day action plan with checklists', '📖 Online reading FR/EN included, no download needed + optional EPUB + PDF'],
  },
  'ebook-impots-complet': {
    tag: 'Premium eBook — EPUB + PDF', title: 'Quebec + Federal Taxes', subtitle: 'The complete book of both returns',
    desc: 'From the first T4 slip to the notice of assessment: income, deductions, credits, benefits, filing and planning.',
    contents: ['Federal slips matched with Quebec relevés', 'Refundable credits and monthly benefits', 'Students, families, retirees, newcomers', 'Reassessments, reviews and objections', '📖 Online reading FR/EN included, no download needed + optional EPUB + PDF'],
  },
  'ebook-travailleur-autonome': {
    tag: 'Premium eBook — EPUB + PDF', title: 'Becoming Self-Employed in Quebec', subtitle: 'Start, invoice, deduct, pay your taxes',
    desc: 'Status, business structure, GST/QST, pricing, bookkeeping, deductible expenses, instalments and insurance.',
    contents: ['Sole proprietorship or incorporation: the math', 'Small-supplier threshold and tax registration', 'Home office, vehicle and equipment deductions', 'Provisioning income tax and QPP from every invoice', '📖 Online reading FR/EN included, no download needed + optional EPUB + PDF'],
  },
  'ebook-immobilier': {
    tag: 'Premium eBook — EPUB + PDF', title: 'Real Estate: Rentals, Flipping and Taxes', subtitle: 'Buy, rent, renovate, resell',
    desc: 'Property analysis, financing, leases and the TAL, rental taxation, CCA, flipping, the anti-flipping rule and GST/QST on resale.',
    contents: ['Net operating income and capitalization rate', 'Current expenses vs. capital expenses', 'Business income or capital gain for a flip', 'Short-term rentals and Quebec rules', '📖 Online reading FR/EN included, no download needed + optional EPUB + PDF'],
  },
  'ebook-investir': {
    tag: 'Premium eBook — EPUB + PDF', title: 'Investing: RRSP, TFSA, Stocks and Crypto', subtitle: 'A simple, tax-efficient portfolio',
    desc: 'Registered accounts, low-fee ETFs, asset allocation, investment taxes, prudent crypto and retirement drawdown.',
    contents: ['TFSA, RRSP, FHSA, RESP: which account first', 'Management fees: the guaranteed negative return', 'Dividends, interest and capital gains taxed', 'Crypto: prudent share, security and taxes', '📖 Online reading FR/EN included, no download needed + optional EPUB + PDF'],
  },
  'ebook-entreprise': {
    tag: 'Premium eBook — EPUB + PDF', title: 'Business: Incorporation, Accounting and Taxes', subtitle: 'Structure and manage without losing control',
    desc: 'Incorporation in Quebec, governance, financial statements, GST/QST, payroll, corporate tax, cash flow and exit.',
    contents: ['When incorporation really pays', 'Salary or dividends: the yearly trade-off', '13-week cash flow and break-even point', 'Selling or transferring: preparing the exit', '📖 Online reading FR/EN included, no download needed + optional EPUB + PDF'],
  },
  'cours-argent': {
    tag: 'Online course — video lessons', title: 'Money in Quebec', subtitle: '4 narrated video lessons FR + 4 EN',
    desc: 'The complete course: budget, debt, credit, emergency fund, TFSA/RRSP and a 90-day plan, in narrated video with slides and subtitles.',
    contents: ['Written summary and checklist per module', '4 video modules in French + 4 in English, 30+ minutes each', 'Slides and burned-in subtitles, narrated lessons', 'Signed-link access for 365 days after release'],
  },
  'cours-impots': {
    tag: 'Online course — video lessons', title: 'Quebec + Federal Taxes', subtitle: '4 narrated video lessons FR + 4 EN',
    desc: 'Both returns explained on video: slips, deductions, credits, benefits, filing and planning.',
    contents: ['Written summary and checklist per module', '4 video modules in French + 4 in English, 30+ minutes each', 'Slides and burned-in subtitles, narrated lessons', 'Signed-link access for 365 days after release'],
  },
  'cours-business': {
    tag: 'Online course — video lessons', title: 'Business & Self-Employment', subtitle: '4 narrated video lessons FR + 4 EN',
    desc: 'Start and run your activity: status, registration, pricing, bookkeeping, GST/QST, income tax, payroll and incorporation.',
    contents: ['Written summary and checklist per module', '4 video modules in French + 4 in English, 30+ minutes each', 'Slides and burned-in subtitles, narrated lessons', 'Signed-link access for 365 days after release'],
  },
  'ebook-retraite-avancee': {
    tag: 'Premium eBook — EPUB + PDF', title: 'Advanced Retirement', subtitle: 'QPP, OAS, RRIF and optimal drawdown',
    desc: 'Time your pensions, melt down your RRSP during low-income years, use the TFSA strategically and coordinate as a couple.',
    contents: ['QPP and OAS timing, GIS and clawback managed', 'Controlled RRSP meltdown and RRIF planning', 'Drawdown order and pension income splitting', 'Health, tax at death and annual plan', '📖 Online reading FR/EN included, no download needed + optional EPUB + PDF'],
  },
  'ebook-succession-avancee': {
    tag: 'Premium eBook — EPUB + PDF', title: 'Advanced Estates', subtitle: 'Wills, liquidators, trusts and tax at death',
    desc: 'Notarial wills, protection mandates, liquidators, spousal rollover, trusts and planned giving in Quebec.',
    contents: ['Common-law spouses protected by will, not by law alone', 'Inventory, clearances and distribution without personal risk', 'Deemed disposition and final tax financed in advance', 'Trusts for minors and vulnerable heirs', '📖 Online reading FR/EN included, no download needed + optional EPUB + PDF'],
  },
  'ebook-flip-avance': {
    tag: 'Premium eBook — EPUB + PDF', title: 'Advanced Real Estate Flipping', subtitle: 'Buy, renovate, resell at a profit',
    desc: 'Find motivated sellers, calculate your maximum price, manage contractors and financing, and sell with flip taxation understood.',
    contents: ['After-repair value and backwards price calculation', 'Line-by-line renovation budget with contingency', 'Business income, 365-day anti-flipping rule, GST/QST', 'Selling, presentation and negotiation', '📖 Online reading FR/EN included, no download needed + optional EPUB + PDF'],
  },
  'ebook-crypto-avance': {
    tag: 'Premium eBook — EPUB + PDF', title: 'Advanced Crypto', subtitle: 'Investing, security and reporting your gains',
    desc: 'Tokens, Canadian exchanges, hardware wallets, position sizing, staking, scams and Canadian crypto taxation.',
    contents: ['Recovery phrase security and hardware wallets', 'Position sizing, periodic purchases and rebalancing', 'Every sale or swap is a taxable disposition', 'Average cost, rewards and complete records', '📖 Online reading FR/EN included, no download needed + optional EPUB + PDF'],
  },
  'ebook-usa-taxes': {
    tag: 'Premium eBook USA — EPUB + PDF, English only', title: 'USA Taxes', subtitle: 'Filing, deductions and credits',
    desc: 'Filing status, W-2 withholding, 1099 income, deductions, credits, capital gains, retirement accounts and IRS notices.',
    contents: ['Credits that pay: children, education, energy, earned income', 'Self-employment tax and quarterly estimates', '401(k), IRA, Roth and health savings accounts', 'State taxes, audits and November tax planning', '📖 Online reading in English included, no download needed + optional EPUB + PDF'],
  },
  'ebook-usa-business': {
    tag: 'Premium eBook USA — EPUB + PDF, English only', title: 'USA Business', subtitle: 'LLC, 1099, bookkeeping and taxes',
    desc: 'Entity choice, registration, banking, bookkeeping, pricing, contractors, sales tax, payroll and exit.',
    contents: ['Sole proprietor, LLC, S corporation or C corporation', 'Contractor classification and 1099-NEC reporting', 'Sales tax nexus and trust-fund discipline', 'Cash flow, financing and building transferable value', '📖 Online reading in English included, no download needed + optional EPUB + PDF'],
  },
  'cours-retraite': {
    tag: 'Online course — video lessons', title: 'Advanced Retirement', subtitle: '8 narrated video lessons FR + 8 EN, 30+ min per module',
    desc: 'Pension timing, RRSP meltdown, strategic TFSA, drawdown order, couple strategies and tax at death, in narrated video.',
    contents: ['Written summary and checklist per module', '8 video modules in French + 8 in English, 30+ minutes each', 'Slides and burned-in subtitles, narrated lessons', 'Signed-link access for 365 days after release'],
  },
  'cours-immobilier': {
    tag: 'Online course — video lessons', title: 'Real Estate and Advanced Flipping', subtitle: '8 narrated video lessons FR + 8 EN, 30+ min per module',
    desc: 'Find and analyze flips, renovate and finance, sell and report, with GST/QST and structure, in narrated video.',
    contents: ['Written summary and checklist per module', '8 video modules in French + 8 in English, 30+ minutes each', 'Slides and burned-in subtitles, narrated lessons', 'Signed-link access for 365 days after release'],
  },
  'cours-crypto': {
    tag: 'Online course — video lessons', title: 'Advanced Crypto', subtitle: '8 narrated video lessons FR + 8 EN, 30+ min per module',
    desc: 'Tokens, exchanges and wallets, disciplined investing, crypto taxation, scams and your one-page plan, in narrated video.',
    contents: ['Written summary and checklist per module', '8 video modules in French + 8 in English, 30+ minutes each', 'Slides and burned-in subtitles, narrated lessons', 'Signed-link access for 365 days after release'],
  },
  'cours-usa-taxes': {
    tag: 'Online course USA — video lessons, English only', title: 'USA Taxes', subtitle: '8 narrated video lessons in English, 30+ min per module',
    desc: 'Federal system, filing status, withholding, self-employment, credits, investments, retirement accounts, state taxes and IRS notices.',
    contents: ['Written summary and checklist per module', '8 video modules in English only, 30+ minutes each', 'Slides and burned-in subtitles, narrated lessons', 'Signed-link access for 365 days after release'],
  },
};

/* Dynamic UI strings (cart, form, order result, chat). */
const STR = {
  fr: {
    pageTitle: 'REMBOURSÉ — Guides fiscaux Québec & fédéral',
    metaDesc: 'REMBOURSÉ — guides fiscaux numériques en français et en anglais : maximiser son remboursement, autonome, locatif, famille, retraité, crypto, flip immobilier, succession, budget et dettes. Prix en CAD, taxes incluses. Paiement par virement Interac, livraison par courriel sous 24 h.',
    addToCart: 'Ajouter au panier',
    addBundle: 'Ajouter le bundle au panier',
    added: '✓ Ajouté au panier',
    remove: 'Retirer',
    qtyMinus: 'Diminuer la quantité',
    qtyPlus: 'Augmenter la quantité',
    submit: 'Confirmer ma commande',
    sending: 'Envoi en cours…',
    errCartEmpty: 'Votre panier est vide. Choisissez au moins un guide ci-dessus.',
    errName: 'Veuillez indiquer votre nom complet.',
    errEmail: 'Veuillez indiquer une adresse courriel valide.',
    errGeneric: 'Une erreur est survenue. Réessayez.',
    resultTitle: '✓ Commande créée — plus que 2 étapes',
    resultSentTitle: '✓ Commande envoyée automatiquement',
    resultSentText: 'Votre commande nous a été envoyée automatiquement par courriel. Il ne reste qu’à payer par virement Interac ci-dessous.',
    refLabel: 'Votre référence de commande :',
    totalLabel: 'Total (taxes incluses) :',
    mailBtn: '✉ 1. Envoyer ma commande par courriel',
    mailHint: 'Ce bouton ouvre votre application courriel avec le message déjà rempli — il ne reste qu’à l’envoyer. Sans application courriel, écrivez à {to} en indiquant la référence {ref}.',
    mailBtnOptional: '✉ (Optionnel) Renvoyer ma commande par courriel',
    mailHintOptional: 'Votre commande est déjà envoyée automatiquement : ce bouton est seulement une copie de secours, au cas où. Sans application courriel, vous pouvez aussi écrire à {to} en indiquant la référence {ref}.',
    interacTitle2: '2. Payez par virement Interac',
    interacTitleNext: 'Étape suivante : payez par virement Interac',
    stripeTitle: 'Ou payez par carte via Stripe',
    stripeBtn: '💳 Payer sur Stripe',
    amountLabel: 'Montant exact : ',
    amountSuffix: ' CAD (taxes incluses)',
    sendToLabel: 'À envoyer à : ',
    autoDepositLabel: 'Dépôt automatique : ',
    autoDepositValue: 'oui — aucune question de sécurité',
    transferMsgLabel: 'Message du virement (obligatoire) : ',
    deliveryLabel: 'Livraison : ',
    deliveryText: 'Vos documents vous seront envoyés par courriel sous 24 h après réception du paiement : 📖 lien de lecture en ligne pour vos eBooks (CAD FR/EN, USA anglais seulement, sans téléchargement), fichiers EPUB/PDF optionnels, guides et accès aux cours vidéo. Vérifiez aussi vos courriels indésirables.',
    chatGreeting: 'Bonjour ! Posez-moi vos questions sur les guides, les eBooks (📖 lecture en ligne CAD FR/EN et USA anglais seulement, sans téléchargement), les cours vidéo, les prix CAD/USD, le paiement Interac ou la livraison. (Ne transmettez jamais votre NAS ici.)',
    chatError: 'Désolé, je n’ai pas pu répondre. Écrivez-nous à ligne15000@outlook.com et nous vous répondrons par courriel.',
  },
  en: {
    pageTitle: 'REMBOURSÉ — Quebec & Federal Tax Guides',
    metaDesc: 'REMBOURSÉ — digital tax guides in French and English: maximize your refund, self-employed, rental income, family, retiree, crypto, real estate flipping, estates, budget and debt. Prices in CAD, taxes included. Pay by Interac e-Transfer, delivered by email within 24 hours.',
    addToCart: 'Add to cart',
    addBundle: 'Add the bundle to cart',
    added: '✓ Added to cart',
    remove: 'Remove',
    qtyMinus: 'Decrease quantity',
    qtyPlus: 'Increase quantity',
    submit: 'Confirm my order',
    sending: 'Sending…',
    errCartEmpty: 'Your cart is empty. Choose at least one guide above.',
    errName: 'Please enter your full name.',
    errEmail: 'Please enter a valid email address.',
    errGeneric: 'Something went wrong. Please try again.',
    resultTitle: '✓ Order created — just 2 steps left',
    resultSentTitle: '✓ Order sent automatically',
    resultSentText: 'Your order was sent to us automatically by email. All that is left is to pay by Interac e-Transfer below.',
    refLabel: 'Your order reference:',
    totalLabel: 'Total (taxes included):',
    mailBtn: '✉ 1. Email my order',
    mailHint: 'This button opens your email app with the message already filled in — just press send. If you have no email app, write to {to} and include reference {ref}.',
    mailBtnOptional: '✉ (Optional) Resend my order by email',
    mailHintOptional: 'Your order has already been sent automatically: this button is only a backup copy, just in case. If you have no email app, you can also write to {to} and include reference {ref}.',
    interacTitle2: '2. Pay by Interac e-Transfer',
    interacTitleNext: 'Next step: pay by Interac e-Transfer',
    stripeTitle: 'Or pay by card via Stripe',
    stripeBtn: '💳 Pay on Stripe',
    amountLabel: 'Exact amount: ',
    amountSuffix: ' CAD (taxes included)',
    sendToLabel: 'Send to: ',
    autoDepositLabel: 'Autodeposit: ',
    autoDepositValue: 'yes — no security question needed',
    transferMsgLabel: 'Transfer message (required): ',
    deliveryLabel: 'Delivery: ',
    deliveryText: 'Your documents will be emailed within 24 hours after your payment is received: 📖 online-reading link for your eBooks (CAD FR/EN, USA English only, no download needed), optional EPUB/PDF files, guides and video course access. Check your junk mail folder too.',
    chatGreeting: 'Hello! Ask me about the guides, eBooks, video courses, CAD/USD prices, Interac payment or delivery. Guides include FR + EN PDFs; CAD eBooks can be read online FR/EN and USA eBooks in English only, with no download needed (EPUB + PDF also included). (Never share your SIN here.)',
    chatError: 'Sorry, I could not reply. Write to us at ligne15000@outlook.com and we will answer by email.',
  },
};

/* ---- Language state ---- */
let lang = 'fr';
try {
  const saved = window.localStorage.getItem('rembourse-lang');
  if (saved === 'en' || saved === 'fr') lang = saved;
} catch (e) { /* storage unavailable: keep in-memory default */ }

const $ = (sel) => document.querySelector(sel);
const t = (key) => STR[lang][key];
const productName = (id) => (lang === 'en' ? PRODUCTS[id].nameEn : PRODUCTS[id].name);
const fmt = (n) => (lang === 'en'
  ? '$' + n.toFixed(2)
  : n.toFixed(2).replace('.', ',') + ' $');
const curOf = (id) => PRODUCTS[id].currency || 'CAD';
const fmtCur = (n, cur) => (cur === 'USD' ? '$' + n.toFixed(2) + ' USD' : fmt(n) + ' CAD');
const cartCurrency = () => { const first = [...cart.keys()][0]; return first ? curOf(first) : 'CAD'; };
/* Server formats amounts French-style ("44,99 $"); adapt for English display. */
const fmtServer = (s) => (lang === 'en'
  ? String(s).replace(/(\d+),(\d{2})\s*\$/, '$$$1.$2')
  : String(s));

/* Capture French originals before any translation is applied. */
const i18nEls = [...document.querySelectorAll('[data-i18n], [data-i18n-html], [data-i18n-placeholder], [data-i18n-aria]')];
for (const el of i18nEls) {
  el._frText = el.textContent;
  el._frHtml = el.innerHTML;
  el._frPlaceholder = el.getAttribute('placeholder');
  el._frAria = el.getAttribute('aria-label');
}

const cardEls = [];
document.querySelectorAll('.add-to-cart').forEach((btn) => {
  const card = btn.closest('article.card');
  if (!card || !CARDS_EN[btn.dataset.id] || !card.querySelector('.card-tag') || !card.querySelector('h3') || !card.querySelector('.card-subtitle') || !card.querySelector('.card-desc')) return;
  const fields = {
    id: btn.dataset.id,
    tag: card.querySelector('.card-tag'),
    title: card.querySelector('h3'),
    subtitle: card.querySelector('.card-subtitle'),
    desc: card.querySelector('.card-desc'),
    items: [...card.querySelectorAll('.card-contents li')],
  };
  fields.fr = {
    tag: fields.tag.textContent,
    title: fields.title.textContent,
    subtitle: fields.subtitle.textContent,
    desc: fields.desc.textContent,
    contents: fields.items.map((li) => li.textContent),
  };
  cardEls.push(fields);
});

const priceEls = [...document.querySelectorAll('.price, .bundle-was s')];
for (const el of priceEls) {
  const node = [...el.childNodes].find((n) => n.nodeType === 3 && /\d/.test(n.textContent));
  if (node) { el._priceNode = node; el._frPrice = node.textContent; }
}

function applyLang(next) {
  lang = next === 'en' ? 'en' : 'fr';
  try { window.localStorage.setItem('rembourse-lang', lang); } catch (e) { /* in-memory only */ }
  document.documentElement.lang = lang === 'en' ? 'en-CA' : 'fr-CA';
  document.title = t('pageTitle');
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute('content', t('metaDesc'));

  for (const el of i18nEls) {
    if (el.dataset.i18n) {
      el.textContent = lang === 'en' && I18N_EN[el.dataset.i18n] ? I18N_EN[el.dataset.i18n] : el._frText;
    }
    if (el.dataset.i18nHtml) {
      el.innerHTML = lang === 'en' && I18N_EN[el.dataset.i18nHtml] ? I18N_EN[el.dataset.i18nHtml] : el._frHtml;
    }
    if (el.dataset.i18nPlaceholder) {
      el.setAttribute('placeholder',
        lang === 'en' && I18N_EN[el.dataset.i18nPlaceholder] ? I18N_EN[el.dataset.i18nPlaceholder] : el._frPlaceholder);
    }
    if (el.dataset.i18nAria) {
      el.setAttribute('aria-label',
        lang === 'en' && I18N_EN[el.dataset.i18nAria] ? I18N_EN[el.dataset.i18nAria] : el._frAria);
    }
  }

  for (const f of cardEls) {
    const src = lang === 'en' ? CARDS_EN[f.id] : f.fr;
    f.tag.textContent = src.tag;
    f.title.textContent = src.title;
    f.subtitle.textContent = src.subtitle;
    f.desc.textContent = src.desc;
    f.items.forEach((li, i) => { if (src.contents[i]) li.textContent = src.contents[i]; });
  }

  for (const el of priceEls) {
    if (!el._priceNode) continue;
    el._priceNode.textContent = lang === 'en'
      ? el._frPrice.replace(/(\d+),(\d{2})\s*\$/, '$$$1.$2 ')
      : el._frPrice;
  }

  document.querySelectorAll('.add-to-cart').forEach((btn) => {
    btn.textContent = btn.dataset.id.startsWith('bundle') ? t('addBundle') : t('addToCart');
  });

  const toggle = $('#lang-toggle');
  if (toggle) toggle.textContent = lang === 'en' ? 'FR' : 'EN';
  if (toggle) toggle.setAttribute('aria-label', lang === 'en' ? 'Passer en français' : 'Switch to English');

  const submitBtn = $('#submit-btn');
  if (submitBtn && !submitBtn.disabled) submitBtn.textContent = t('submit');

  if (chatGreetingEl) chatGreetingEl.textContent = t('chatGreeting');

  renderCart();
}

/* ---- Cart ---- */
const cart = new Map(); // id -> qty

function cartTotal() {
  let total = 0;
  for (const [id, qty] of cart) total += PRODUCTS[id].price * qty;
  return Math.round(total * 100) / 100;
}
function cartCount() {
  let n = 0;
  for (const qty of cart.values()) n += qty;
  return n;
}

function renderCart() {
  const list = $('#cart-items');
  const empty = $('#cart-empty');
  if (!list || !empty) return;
  list.textContent = '';

  for (const [id, qty] of cart) {
    const p = PRODUCTS[id];
    const li = document.createElement('li');

    const left = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'cart-item-name';
    name.textContent = productName(id);
    const price = document.createElement('div');
    price.className = 'cart-item-price';
    price.textContent = fmtCur(p.price, curOf(id)) + ' × ' + qty + ' = ' + fmtCur(p.price * qty, curOf(id));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove-item';
    remove.textContent = t('remove');
    remove.addEventListener('click', () => { cart.delete(id); renderCart(); });
    left.append(name, price, remove);

    const controls = document.createElement('span');
    controls.className = 'qty-controls';
    const minus = document.createElement('button');
    minus.type = 'button'; minus.textContent = '−'; minus.setAttribute('aria-label', t('qtyMinus'));
    minus.addEventListener('click', () => {
      const q = cart.get(id) - 1;
      if (q <= 0) cart.delete(id); else cart.set(id, q);
      renderCart();
    });
    const qtySpan = document.createElement('strong');
    qtySpan.textContent = String(qty);
    const plus = document.createElement('button');
    plus.type = 'button'; plus.textContent = '+'; plus.setAttribute('aria-label', t('qtyPlus'));
    plus.addEventListener('click', () => {
      cart.set(id, Math.min(5, cart.get(id) + 1));
      renderCart();
    });
    controls.append(minus, qtySpan, plus);

    li.append(left, controls);
    list.appendChild(li);
  }

  empty.hidden = cart.size > 0;
  const totalEl = $('#cart-total'); if (totalEl) totalEl.textContent = fmtCur(cartTotal(), cartCurrency());
  const curEl = $('#cart-currency'); if (curEl) curEl.textContent = '';
  const badge = $('#nav-cart-count');
  if (!badge) return;
  badge.hidden = cartCount() === 0;
  badge.textContent = String(cartCount());
}

document.querySelectorAll('.add-to-cart').forEach((btn) => {
  btn.addEventListener('click', () => {
    const id = btn.dataset.id;
    if (!PRODUCTS[id]) return;
    if (cart.size && curOf(id) !== cartCurrency()) {
      alert(lang === 'en'
        ? 'One currency per order (CAD or USD): remove the products in the other currency first.'
        : 'Une seule devise par commande (CAD ou USD) : retirez d’abord les produits dans l’autre devise.');
      return;
    }
    cart.set(id, Math.min(5, (cart.get(id) || 0) + 1));
    renderCart();
    btn.textContent = t('added');
    setTimeout(() => {
      btn.textContent = id.startsWith('bundle') ? t('addBundle') : t('addToCart');
    }, 1400);
    document.querySelector('#commande')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
});

$('#lang-toggle')?.addEventListener('click', () => {
  applyLang(lang === 'en' ? 'fr' : 'en');
});

/* ---- Order ---- */
function showError(msg) {
  const el = $('#form-error');
  el.textContent = msg;
  el.hidden = !msg;
}

function renderResult(data) {
  const box = $('#order-result');
  box.textContent = '';
  box.hidden = false;
  const emailed = data.emailed === true;

  const h = document.createElement('h3');
  h.textContent = emailed ? t('resultSentTitle') : t('resultTitle');

  const parts = [h];

  if (emailed) {
    const sent = document.createElement('p');
    sent.className = 'order-sent-note';
    sent.textContent = t('resultSentText');
    parts.push(sent);
  }

  const refLabel = document.createElement('p');
  refLabel.textContent = t('refLabel');
  const ref = document.createElement('p');
  ref.className = 'reference';
  ref.textContent = data.reference;

  const itemsP = document.createElement('p');
  itemsP.textContent =
    data.items.map((i) => (i.id && PRODUCTS[i.id] ? productName(i.id) : i.name) + ' ×' + i.qty).join(' · ') +
    ' — ' + t('totalLabel') + ' ' + fmtServer(data.totalFormatted) + ' ' + (data.currency || 'CAD');

  const mailBtn = document.createElement('a');
  mailBtn.className = emailed ? 'btn btn-outline btn-large' : 'btn btn-gold btn-large';
  mailBtn.href = data.mailto;
  mailBtn.textContent = emailed ? t('mailBtnOptional') : t('mailBtn');
  const mailHint = document.createElement('p');
  mailHint.className = 'field-hint';
  mailHint.textContent = (emailed ? t('mailHintOptional') : t('mailHint'))
    .replace('{to}', data.payment.to)
    .replace('{ref}', data.reference);

  const interac = document.createElement('div');
  interac.className = 'interac-box';
  const ih = document.createElement('h3');
  ih.textContent = emailed ? t('interacTitleNext') : t('interacTitle2');
  const lines = [
    [t('amountLabel'), fmtServer(data.payment.amountFormatted) + ' ' + (data.currency || 'CAD') + (data.currency === 'USD' ? '' : t('amountSuffix').replace(' CAD',''))],
    [t('sendToLabel'), data.payment.to],
    [t('autoDepositLabel'), t('autoDepositValue')],
    [t('transferMsgLabel'), data.payment.message],
  ];
  interac.appendChild(ih);
  for (const [label, value] of lines) {
    const p = document.createElement('p');
    const strong = document.createElement('strong');
    strong.textContent = label;
    const code = document.createElement('code');
    code.textContent = value;
    p.append(strong, code);
    interac.appendChild(p);
  }

  const stripeBox = document.createElement('div');
  const stripe = data.payment && data.payment.stripe;
  if (stripe && stripe.enabled && stripe.url) {
    stripeBox.className = 'interac-box stripe-box';
    const gh = document.createElement('h3');
    gh.textContent = t('stripeTitle');
    stripeBox.appendChild(gh);
    const gp = document.createElement('p');
    gp.textContent = lang === 'en' ? (stripe.instructionsEn || stripe.instructions) : stripe.instructions;
    stripeBox.appendChild(gp);
    const links = stripe.url ? [{ label: t('stripeBtn') + (stripe.businessName ? ' — ' + stripe.businessName : ''), url: stripe.url }] : [];
    for (const link of links) {
      const a = document.createElement('a');
      a.className = 'btn btn-gold btn-large';
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = link.label;
      const wrap = document.createElement('p');
      wrap.appendChild(a);
      stripeBox.appendChild(wrap);
    }
  }

  const delivery = document.createElement('p');
  const dStrong = document.createElement('strong');
  dStrong.textContent = t('deliveryLabel');
  delivery.append(dStrong, document.createTextNode(
    lang === 'en' ? t('deliveryText') : (data.delivery || t('deliveryText'))));

  parts.push(refLabel, ref, itemsP, mailBtn, mailHint, interac, ...(stripeBox.childNodes.length ? [stripeBox] : []), delivery);
  box.append(...parts);
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('#order-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  showError('');

  const name = $('#name').value.trim();
  const email = $('#email').value.trim();
  if (cart.size === 0) return showError(t('errCartEmpty'));
  if (name.length < 2) return showError(t('errName'));
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return showError(t('errEmail'));

  const btn = $('#submit-btn');
  btn.disabled = true;
  btn.textContent = t('sending');
  try {
    const res = await fetch('/api/order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        email,
        items: [...cart.entries()].map(([id, qty]) => ({ id, qty })),
        website_url: ($('#website_url') ? $('#website_url').value : ''),
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.ok) {
      throw new Error(lang === 'en' ? t('errGeneric') : ((data && data.error) || t('errGeneric')));
    }
    renderResult(data);
  } catch (err) {
    showError(err.message || t('errGeneric'));
  } finally {
    btn.disabled = false;
    btn.textContent = t('submit');
  }
});

/* ---- Promo bubble (bottom-left) ---- */
const promoBtn = $('#promo-btn');
const promoBubble = $('#promo-bubble');
function setPromo(open) {
  if (!promoBubble || !promoBtn) return;
  promoBubble.hidden = !open;
  promoBtn.setAttribute('aria-expanded', String(open));
}
promoBtn?.addEventListener('click', () => setPromo(promoBubble.hidden));
$('#promo-close')?.addEventListener('click', () => setPromo(false));
$('#promo-cta')?.addEventListener('click', () => setPromo(false));

/* ---- Chat (bottom-right) ---- */
const chatBtn = $('#chat-btn');
const chatPanel = $('#chat-panel');
const chatMessages = $('#chat-messages');
const chatInput = $('#chat-input');
const chatSend = $('#chat-send');
let chatGreetingEl = null;
let chatBusy = false;

function addChatMessage(text, who) {
  const div = document.createElement('div');
  div.className = 'chat-msg ' + (who === 'user' ? 'chat-msg-user' : 'chat-msg-bot');
  div.textContent = text; // textContent only: no HTML injection from replies
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return div;
}

function setChat(open) {
  if (!chatPanel || !chatBtn) return;
  chatPanel.hidden = !open;
  chatBtn.setAttribute('aria-expanded', String(open));
  if (open) {
    if (!chatGreetingEl) chatGreetingEl = addChatMessage(t('chatGreeting'), 'bot');
    if (chatInput) chatInput.focus();
  }
}
chatBtn?.addEventListener('click', () => setChat(chatPanel.hidden));
$('#chat-close')?.addEventListener('click', () => setChat(false));

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') { setPromo(false); setChat(false); }
});

$('#chat-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = chatInput.value.trim();
  if (!message || chatBusy) return;
  addChatMessage(message, 'user');
  chatInput.value = '';
  chatBusy = true;
  chatSend.disabled = true;
  const typing = addChatMessage('…', 'bot');
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, lang, website_url: '' }),
    });
    const data = await res.json().catch(() => null);
    typing.textContent = (res.ok && data && data.ok && typeof data.reply === 'string' && data.reply)
      ? data.reply
      : t('chatError');
  } catch (e) {
    typing.textContent = t('chatError');
  } finally {
    chatBusy = false;
    chatSend.disabled = false;
    chatMessages.scrollTop = chatMessages.scrollHeight;
    if (chatInput) chatInput.focus();
  }
});

applyLang(lang);

/* Stripe note: shown only when the server says Stripe is configured. */
fetch('/health').then((r) => r.json()).then((h) => {
  if (!h || !h.stripe_configured) return;
  const el = document.querySelector('#stripe-note');
  if (el) el.hidden = false;
}).catch(() => {});
