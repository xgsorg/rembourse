# REMBOURSÉ

Boutique en ligne de guides fiscaux numériques en français (Québec / fédéral).
Node.js pur, **aucune dépendance npm**, aucune base de données.

## Produits (CAD, taxes incluses)

| Produit | Prix |
|---|---|
| Guide — Maximiser son remboursement (Québec / fédéral) | 44,99 $ |
| Checklist — Feuillets d'impôts | 19,99 $ |
| Guide — Travailleur autonome : déductions | 59,99 $ |
| Guide — Revenus locatifs | 59,99 $ |
| Guide — Étudiant | 29,99 $ |
| Guide — Nouvel arrivant au Canada | 44,99 $ |
| Guide — Famille et enfants | 44,99 $ |
| Guide — Retraité | 44,99 $ |
| Guide — Crypto et investissements | 59,99 $ |
| Guide — Déductions des employés | 39,99 $ |
| Guide — Dons et crédits de bienfaisance | 29,99 $ |
| Guide — Frais médicaux | 29,99 $ |
| Guide — REER, CELI et CELIAPP | 44,99 $ |
| Guide — Achat première maison | 44,99 $ |
| Guide — Séparation et divorce | 44,99 $ |
| Guide — Handicap et CIPH | 39,99 $ |
| Guide — Acomptes provisionnels | 29,99 $ |
| Guide — Erreurs et redressement ARC/Revenu Québec | 39,99 $ |
| Guide — Audit et vérification ARC / Revenu Québec | 79,99 $ |
| Guide — Protection audit lors de la déclaration d'impôt | 99,99 $ |
| Bundle complet — les 20 guides | 399,99 $ (au lieu de 934,80 $) |

## Comment ça marche (modèle email-only)

1. Le client choisit ses guides (panier), entre son nom et son courriel, et confirme.
2. `POST /api/order` valide la commande, calcule le total **côté serveur** (le client ne fixe jamais les prix),
   génère une référence (ex. `REMBOURSE-K7M3PX`) et retourne :
   - les instructions de paiement **Interac e-Transfer** vers `ligne15000@outlook.com`
     (dépôt automatique ; le message du virement doit contenir la référence + le courriel du client) ;
   - un lien `mailto:` prérempli vers `ligne15000@outlook.com` avec tous les détails de la commande,
     pour que le client envoie sa commande par courriel en un clic.
3. **Aucune commande n'est stockée** : pas de base de données, pas de fichier, pas de journal d'IP.
   La commande existe uniquement dans le courriel du client et dans le virement Interac.
4. Livraison **manuelle par courriel** après réception du paiement, délai **24 h**.

> SMTP optionnel : aucun envoi automatique n'est requis ni configuré. Si un jour un envoi
> automatique est souhaité, il faudra l'ajouter dans `handleOrder` (server.js) — le flux
> mailto ci-dessus reste le mécanisme principal et ne dépend d'aucun service externe.

## Lancer en local

Prérequis : Node.js ≥ 18. Rien à installer (`npm install` inutile, zéro dépendance).

```bash
cd ~/workspace/boutique-digitale
npm start
# ou : node server.js
# ou sur un autre port : PORT=8080 node server.js
```

Puis ouvrir http://localhost:3000

## Tester

```bash
# Page d'accueil
curl -i http://localhost:3000/

# Santé / mode de stockage
curl http://localhost:3000/health
# {"ok":true,"storage":"email_only","orders_stored":false}

# Catalogue
curl http://localhost:3000/api/products

# Commande valide (bundle)
curl -X POST http://localhost:3000/api/order \
  -H 'Content-Type: application/json' \
  -d '{"name":"Marie Tremblay","email":"marie@exemple.ca","items":[{"id":"bundle-complet","qty":1}]}'

# Commande valide (produit unique, forme courte)
curl -X POST http://localhost:3000/api/order \
  -H 'Content-Type: application/json' \
  -d '{"name":"Marie Tremblay","email":"marie@exemple.ca","productId":"checklist-feuillets"}'

# Commande invalide (courriel manquant / produit inconnu) → 400
curl -X POST http://localhost:3000/api/order \
  -H 'Content-Type: application/json' \
  -d '{"name":"Marie","email":"pas-un-courriel","items":[{"id":"inconnu","qty":1}]}'
```

Identifiants produits : `guide-remboursement`, `checklist-feuillets`,
`guide-travailleur-autonome`, `guide-revenus-locatifs`, `guide-etudiant`, `guide-nouvel-arrivant`,
`guide-famille-enfants`, `guide-retraite`, `guide-crypto-investissements`,
`guide-deductions-employes`, `guide-dons-charite`, `guide-frais-medicaux`,
`guide-epargne-reer-celi`, `guide-premiere-maison`, `guide-separation-divorce`,
`guide-handicap-ciph`, `guide-acomptes-provisionnels`, `guide-erreurs-redressement`,
`guide-audit-verification`, `guide-protection-audit`, `bundle-complet`.
Quantité : 1 à 5 par produit.

## Déployer sur Railway

1. Pousser ce dossier dans un dépôt Git (ou utiliser `railway up` depuis ce dossier).
2. Sur Railway : **New Project → Deploy from GitHub repo** (ou service vide + `railway up`).
3. Railway détecte Node.js et lance `npm start`. Aucune commande de build requise,
   aucune dépendance à installer.
4. Variables d'environnement : aucune obligatoire. Railway fournit `PORT` automatiquement.
   Optionnel : `INTERAC_EMAIL` pour changer l'adresse de réception des virements/commandes
   (défaut : `ligne15000@outlook.com`). Voir `.env.example`.
5. **Settings → Networking → Generate Domain** pour obtenir l'URL publique.
6. Vérifier après déploiement : `GET /` (200), `GET /health`, et une commande test
   `POST /api/order` comme ci-dessus.

Aucune base de données à provisionner : ne pas ajouter de `DATABASE_URL`.

## Structure

```
boutique-digitale/
├── server.js          # serveur HTTP Node pur + API /api/order, /api/products, /health
├── package.json       # script start, zéro dépendance
├── .env.example       # variables optionnelles
├── README.md
└── public/
    ├── index.html     # page de vente (FR) : hero, guides, bundle, étapes, commande, FAQ
    ├── styles.css
    └── app.js         # panier + envoi de la commande + affichage référence/Interac
```

## Sécurité

- Validation stricte des entrées (nom, courriel, produits connus, quantités 1–5) ;
  les prix et le total sont toujours recalculés côté serveur.
- Limite de taille du corps de requête : 16 Ko (413 au-delà).
- En-têtes de sécurité (modèle LIGNE 15000) : CSP stricte (`object-src 'none'`),
  HSTS 1 an, `X-Content-Type-Options`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, `Permissions-Policy` (caméra/micro/géo/paiement/USB
  désactivés), COOP/CORP `same-origin`, `X-Permitted-Cross-Domain-Policies: none`,
  `Cache-Control: no-store` sur l'API.
- Rate limiting en mémoire : API 600/10 min, commandes 10/15 min (429 + `Retry-After`).
  L'adresse IP n'est jamais stockée/journalisée/envoyée : elle est immédiatement
  transformée en hash HMAC avec sel aléatoire par processus, gardé quelques minutes.
- Honeypot invisible (`website_url`) sur le formulaire de commande.
- Blocage des motifs d'attaque (XSS, SQLi, traversal, shell, PHP, `__proto__`, nul)
  et des chemins sondés (`.env`, `.git`, `wp-admin`, `*.php`…) → erreurs génériques.
- Détecteur d'intrusion : 5 événements suspects/10 min → blocage temporaire 30 min
  de la clé hashée + alerte **log seulement** (type + compte, aucune IP/donnée client,
  max 1/h) — aucun fournisseur courriel n'est configuré pour cette boutique, donc
  aucune alerte n'est envoyée à `ligne15000@outlook.com` pour l'instant.
- Timeouts serveur (headers 10 s, requête 30 s), extensions statiques en liste blanche.
- Protection contre le path traversal pour les fichiers statiques.
- Affichage côté client via `textContent` (pas d'injection HTML des données saisies).
- Aucune journalisation d'adresse IP, aucune donnée de commande conservée.
  (L'hébergeur peut avoir ses propres journaux techniques transitoires, hors du site.)

## Avis

Le contenu des guides est de l'information générale, pas un avis fiscal personnalisé —
l'avis est affiché dans le pied de page du site et dans la FAQ.

## Email serveur, chat, FR/EN, promo (2026-12-22)
- Commande envoyée automatiquement par EmailJS si EMAILJS_PUBLIC_KEY/SERVICE_ID/TEMPLATE_ID (+EMAILJS_PRIVATE_KEY) définis dans Railway (mêmes valeurs que LIGNE 15000; template {{subject}} / {{{html_message}}} / To {{to_email}} / Reply-To {{reply_to}}). Sinon/échec: mailto fallback, commande jamais bloquée. Alerte intrusion par email (type+count, aucune IP), max 1/h.
- POST /api/chat robot strict contexte REMBOURSÉ, FR/EN, sans état.
- Toggle FR/EN (guides en français, dit en EN), promo 📣 bas-gauche, chat 💬 bas-droite.
- PDF finaux des 20 guides: ~/workspace/produits-digitaux/pdf/ — livraison manuelle 24h après réception Interac, aucune livraison auto sans confirmation paiement.

## Release docs (2026-12-22)
- `guides.enc` (racine, commité) = les 20 PDF chiffrés AES-256-GCM, illisibles sans `REMBOURSE_SECRET` (variable Railway seulement, jamais dans le repo). Rebuild: `node scripts/build-guides.js`.
- Email de commande à King: bouton « Paiement reçu — Release docs » (lien signé HMAC, 30 jours, aucun mot de passe). King clique après avoir vu le virement Interac, confirme, le serveur envoie au client ses liens de téléchargement PDF signés (14 jours). `/download` sert le PDF seulement avec token valide nommant ce produit.
- Sans `REMBOURSE_SECRET`: pas de bouton, livraison manuelle comme avant. `GET /health` → `release_configured`.
- Double-clic protégé en mémoire (reset au redéploiement; re-libérer renvoie juste les liens).

## USA Premium Guides (English PDFs, USD)

General educational information only — not tax/legal advice, no guarantee.
One currency per order (CAD Canada / USD USA). Payment by Interac
e-Transfer: USA orders pay the CAD equivalent of the USD total.

| Product | Price |
|---|---|
| Maximize Your U.S. Refund: W-2 Edition | $49.99 USD |
| 1099 & Self-Employed Taxes | $69.99 USD |
| Deductions & Credits Premium | $59.99 USD |
| Small Business & LLC Taxes | $79.99 USD |
| IRS Audit & Notices | $99.99 USD |
| Audit Protection When Filing (no guarantee) | $129.99 USD |
| **USA Premium Bundle — all 6** | **$299.99 USD** (value $489.94) |

All 26 PDFs (20 Canada premium edition + 6 USA premium) are in
`guides.enc` (AES-256-GCM). Rebuild: `node scripts/build-guides.js`
with `REMBOURSE_SECRET` set — the Railway value MUST match the secret
used to build the archive, otherwise Release docs downloads fail.
