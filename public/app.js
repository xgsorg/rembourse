'use strict';
/* REMBOURSÉ — panier + commande (email-only, aucun stockage côté serveur)
   FR/EN toggle, promo bubble, chat. No inline scripts/styles (CSP 'self'). */

// Mirror of the server catalogue for display only.
// The server always recomputes the authoritative total.
const PRODUCTS = {
  'guide-remboursement': { name: 'Guide — Maximiser son remboursement (Québec / fédéral)', nameEn: 'Guide — Maximize Your Refund (Quebec / federal)', price: 44.99 },
  'checklist-feuillets': { name: "Checklist — Feuillets d'impôts", nameEn: 'Checklist — Tax Slips', price: 19.99 },
  'guide-travailleur-autonome': { name: 'Guide — Travailleur autonome : déductions', nameEn: 'Guide — Self-Employed: Deductions', price: 59.99 },
  'guide-revenus-locatifs': { name: 'Guide — Revenus locatifs', nameEn: 'Guide — Rental Income', price: 59.99 },
  'guide-etudiant': { name: 'Guide — Étudiant : crédits et remboursement', nameEn: 'Guide — Student: Credits and Refunds', price: 29.99 },
  'guide-nouvel-arrivant': { name: 'Guide — Nouvel arrivant au Canada', nameEn: 'Guide — Newcomer to Canada', price: 44.99 },
  'guide-famille-enfants': { name: 'Guide — Famille et enfants', nameEn: 'Guide — Family and Children', price: 44.99 },
  'guide-retraite': { name: 'Guide — Retraité : pensions et crédits', nameEn: 'Guide — Retiree: Pensions and Credits', price: 44.99 },
  'guide-crypto-investissements': { name: 'Guide — Crypto et investissements', nameEn: 'Guide — Crypto and Investments', price: 59.99 },
  'guide-deductions-employes': { name: 'Guide — Déductions des employés', nameEn: 'Guide — Employee Deductions', price: 39.99 },
  'guide-dons-charite': { name: 'Guide — Dons et crédits de bienfaisance', nameEn: 'Guide — Donations and Charitable Credits', price: 29.99 },
  'guide-frais-medicaux': { name: 'Guide — Frais médicaux', nameEn: 'Guide — Medical Expenses', price: 29.99 },
  'guide-epargne-reer-celi': { name: 'Guide — REER, CELI et CELIAPP', nameEn: 'Guide — RRSP, TFSA and FHSA', price: 44.99 },
  'guide-premiere-maison': { name: 'Guide — Achat première maison', nameEn: 'Guide — Buying Your First Home', price: 44.99 },
  'guide-separation-divorce': { name: 'Guide — Séparation et divorce', nameEn: 'Guide — Separation and Divorce', price: 44.99 },
  'guide-handicap-ciph': { name: 'Guide — Handicap et CIPH', nameEn: 'Guide — Disability and the DTC', price: 39.99 },
  'guide-acomptes-provisionnels': { name: 'Guide — Acomptes provisionnels', nameEn: 'Guide — Instalment Payments', price: 29.99 },
  'guide-erreurs-redressement': { name: 'Guide — Erreurs et redressement ARC/Revenu Québec', nameEn: 'Guide — Errors and Reassessments (CRA/Revenu Québec)', price: 39.99 },
  'guide-audit-verification': { name: 'Guide — Audit et vérification ARC / Revenu Québec', nameEn: 'Guide — CRA / Revenu Québec Audits and Reviews', price: 79.99 },
  'guide-protection-audit': { name: "Guide — Protection audit lors de la déclaration d'impôt", nameEn: 'Guide — Audit Protection When Filing Your Tax Return', price: 99.99 },
  'bundle-complet': { name: 'Bundle complet — Les 20 guides', nameEn: 'Complete Bundle — All 20 Guides', price: 399.99 },
  'usa-maximize-refund-w2': { name: 'USA — Maximize Your U.S. Refund: W-2 Edition', nameEn: 'USA — Maximize Your U.S. Refund: W-2 Edition', price: 49.99, currency: 'USD' },
  'usa-1099-self-employed': { name: 'USA — 1099 & Self-Employed Taxes', nameEn: 'USA — 1099 & Self-Employed Taxes', price: 69.99, currency: 'USD' },
  'usa-deductions-credits': { name: 'USA — Deductions & Credits Premium', nameEn: 'USA — Deductions & Credits Premium', price: 59.99, currency: 'USD' },
  'usa-small-business-llc': { name: 'USA — Small Business & LLC Taxes', nameEn: 'USA — Small Business & LLC Taxes', price: 79.99, currency: 'USD' },
  'usa-irs-audit-notices': { name: 'USA — IRS Audit & Notices', nameEn: 'USA — IRS Audit & Notices', price: 99.99, currency: 'USD' },
  'usa-audit-protection-filing': { name: 'USA — Audit Protection When Filing', nameEn: 'USA — Audit Protection When Filing', price: 129.99, currency: 'USD' },
  'bundle-usa': { name: 'USA Premium Bundle — All 6 U.S. Guides', nameEn: 'USA Premium Bundle — All 6 U.S. Guides', price: 299.99, currency: 'USD' },
};

/* English translations for every [data-i18n] / [data-i18n-html] element.
   The French originals are captured from the DOM at load and restored. */
const I18N_EN = {
  navAria: 'Main navigation',
  navGuides: 'Guides',
  navHow: 'How it works',
  navOrder: 'Order',
  heroEyebrow: 'REMBOURSÉ · Digital tax guides · Quebec & federal',
  heroTitle: 'Pay less tax.<br>Keep more of your money.',
  heroSub: 'Practical guides written by a tax preparer to help you understand your deductions, ' +
    'credits and tax slips — without unnecessary jargon. <strong>Please note: the guides themselves ' +
    'are written in French.</strong> Prices in Canadian dollars, <strong>taxes included</strong>. ' +
    'Delivered by email within 24 hours.',
  heroSeeGuides: 'See the guides',
  heroHow: 'How it works',
  heroPoint1: '✓ Taxes included, no hidden fees',
  heroPoint2: '✓ Pay by Interac e-Transfer',
  heroPoint3: '✓ Delivered by email within 24 hours',
  guidesTitle: 'Our guides',
  guidesSub: 'Choose a guide, or get the complete bundle and save $534.81.',
  guidesLangNote: 'Please note: all of our guides are written in French.',
  taxesIncluded: 'CAD, taxes included',
  bundleTag: 'Best value — save $534.81',
  bundleTitle: 'Complete bundle — all 20 guides',
  bundleDesc: 'All 20 guides: refund, checklist, self-employed, rental income, student, newcomer, ' +
    'family, retiree, crypto/investments, employees, donations, medical expenses, RRSP/TFSA/FHSA, ' +
    'first home, separation/divorce, disability/DTC, instalments, errors/reassessments, ' +
    'audits/reviews and audit protection. Total value of $934.80 if bought separately. ' +
    'The guides themselves are written in French.',
  bundleLi1: 'All 20 complete digital guides (in French)',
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
    'Note that the guides themselves are written in French.',
  faq2q: 'How do I pay?',
  faq2a: 'By Interac e-Transfer to <strong>ligne15000@outlook.com</strong>. Autodeposit is enabled: ' +
    'no security question to create. In the transfer message, you must include your order reference ' +
    '(e.g. REMBOURSE-XXXXXX) and your email, so we can match your payment to your order.',
  faq3q: 'Do prices include taxes?',
  faq3a: 'Yes. All prices shown are in Canadian dollars, taxes included. Your cart total is the ' +
    'exact amount to send by Interac e-Transfer.',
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
  promoTitle: '📣 Complete bundle — all 20 guides',
  promoText: 'All <strong>20 guides</strong> for <strong>$399.99</strong> CAD, taxes included — ' +
    'instead of $934.80 if bought separately. You save $534.81. The guides themselves are written in French.',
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
  },  'usa-maximize-refund-w2': { tag: 'USA · Premium', title: 'Maximize Your U.S. Refund', subtitle: 'W-2 edition — federal + state', desc: 'Filing status, W-2 boxes, withholding, standard vs itemized deduction and the credits employees miss. General information only, not tax advice.', contents: ['Filing status and standard deduction','W-2 box by box, W-4 withholding','Credits overview and state return','E-file, direct deposit, common errors'] },
  'usa-1099-self-employed': { tag: 'USA · Premium', title: '1099 & Self-Employed Taxes', subtitle: 'Gig, freelance, Schedule C', desc: '1099-NEC/MISC/K, self-employment tax, quarterly estimates, home office, mileage and records that hold up. General information only.', contents: ['1099 forms explained','Schedule C and SE tax','Quarterly estimated taxes','Deductions and recordkeeping'] },
  'usa-deductions-credits': { tag: 'USA · Premium', title: 'Deductions & Credits Premium', subtitle: 'Pay less, legally', desc: 'Above-the-line vs itemized, SALT, mortgage, charity, education, child credits, retirement and HSA — with state differences. Verify current limits at irs.gov.', contents: ['Itemized vs standard deduction','Child, education and saver credits','IRA, HSA and retirement moves','State-by-state differences'] },
  'usa-small-business-llc': { tag: 'USA · Premium', title: 'Small Business & LLC Taxes', subtitle: 'Entities, payroll, sales tax', desc: 'LLC vs S-corp vs sole proprietor, EIN, payroll basics, sales-tax nexus, bookkeeping and when to hire a pro. General information only.', contents: ['Choosing an entity type','EIN, payroll and contractors','Sales tax and nexus basics','Bookkeeping and estimated taxes'] },
  'usa-irs-audit-notices': { tag: 'USA · Premium', title: 'IRS Audit & Notices', subtitle: 'Letters, deadlines, appeals', desc: 'Decode IRS notices, respond on time, keep the right records, appeal, set up payment plans and spot scams. No outcome is guaranteed.', contents: ['CP notices decoded','Correspondence vs field audits','Records retention and deadlines','Appeals and payment plans'] },
  'usa-audit-protection-filing': { tag: 'USA · Premium', title: 'Audit Protection When Filing', subtitle: 'Reduce risk before you file', desc: 'Pre-filing review, income matching, substantiation and red flags — so your return is coherent and documented. No guide can guarantee no audit.', contents: ['W-2/1099 income matching','Substantiation for credits','Red flags to avoid','Amended returns and corrections'] },
};

/* Dynamic UI strings (cart, form, order result, chat). */
const STR = {
  fr: {
    pageTitle: 'REMBOURSÉ — Guides fiscaux Québec & fédéral',
    metaDesc: 'REMBOURSÉ — guides fiscaux numériques en français : maximiser son remboursement, checklist, autonome, locatif, étudiant, nouvel arrivant, famille, retraité, crypto/investissements, employés. Prix en CAD, taxes incluses. Paiement par virement Interac, livraison par courriel sous 24 h.',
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
    amountLabel: 'Montant exact : ',
    amountSuffix: ' CAD (taxes incluses)',
    sendToLabel: 'À envoyer à : ',
    autoDepositLabel: 'Dépôt automatique : ',
    autoDepositValue: 'oui — aucune question de sécurité',
    transferMsgLabel: 'Message du virement (obligatoire) : ',
    deliveryLabel: 'Livraison : ',
    deliveryText: 'Vos guides vous seront envoyés manuellement par courriel sous 24 h après réception du paiement. Vérifiez aussi vos courriels indésirables.',
    chatGreeting: 'Bonjour ! Posez-moi vos questions sur les guides, les prix, le paiement Interac ou la livraison. (Ne transmettez jamais votre NAS ici.)',
    chatError: 'Désolé, je n’ai pas pu répondre. Écrivez-nous à ligne15000@outlook.com et nous vous répondrons par courriel.',
  },
  en: {
    pageTitle: 'REMBOURSÉ — Quebec & Federal Tax Guides',
    metaDesc: 'REMBOURSÉ — digital tax guides in French: maximize your refund, checklist, self-employed, rental income, student, newcomer, family, retiree, crypto/investments, employees. Prices in CAD, taxes included. Pay by Interac e-Transfer, delivered by email within 24 hours.',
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
    amountLabel: 'Exact amount: ',
    amountSuffix: ' CAD (taxes included)',
    sendToLabel: 'Send to: ',
    autoDepositLabel: 'Autodeposit: ',
    autoDepositValue: 'yes — no security question needed',
    transferMsgLabel: 'Transfer message (required): ',
    deliveryLabel: 'Delivery: ',
    deliveryText: 'Your guides will be sent manually by email within 24 hours after your payment is received. Check your junk mail folder too.',
    chatGreeting: 'Hello! Ask me about the guides, prices, Interac payment or delivery. Please note the guides themselves are written in French. (Never share your SIN here.)',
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
        ? 'One currency per order: Canada guides are CAD and USA guides are USD. Please finish this order first, then place a separate order.'
        : 'Une seule devise par commande : guides Canada en CAD, guides USA en USD. Terminez cette commande, puis passez une commande séparée.');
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
    [t('amountLabel'), fmtServer(data.payment.amountFormatted) + ' ' + (data.currency || 'CAD') + (data.currency === 'USD' ? ' (pay CAD equivalent by Interac)' : t('amountSuffix').replace(' CAD',''))],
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

  const delivery = document.createElement('p');
  const dStrong = document.createElement('strong');
  dStrong.textContent = t('deliveryLabel');
  delivery.append(dStrong, document.createTextNode(
    lang === 'en' ? t('deliveryText') : (data.delivery || t('deliveryText'))));

  parts.push(refLabel, ref, itemsP, mailBtn, mailHint, interac, delivery);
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
