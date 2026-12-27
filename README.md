# REMBOURSÉ

Boutique en ligne de guides fiscaux numériques en français (Québec / fédéral).
Node.js pur, **aucune dépendance npm**, aucune base de données.

## Produits (CAD, taxes incluses)

| Produit | Prix |
|---|---|
| Guide — Maximiser son remboursement (Québec / fédéral) | 58,99 $ |
| Checklist — Feuillets d'impôts | 25,99 $ |
| Guide — Travailleur autonome : déductions | 77,99 $ |
| Guide — Revenus locatifs | 77,99 $ |
| Guide — Étudiant | 38,99 $ |
| Guide — Nouvel arrivant au Canada | 58,99 $ |
| Guide — Famille et enfants | 58,99 $ |
| Guide — Retraité | 58,99 $ |
| Guide — Crypto et investissements | 77,99 $ |
| Guide — Déductions des employés | 51,99 $ |
| Guide — Dons et crédits de bienfaisance | 38,99 $ |
| Guide — Frais médicaux | 38,99 $ |
| Guide — REER, CELI et CELIAPP | 58,99 $ |
| Guide — Achat première maison | 58,99 $ |
| Guide — Séparation et divorce | 58,99 $ |
| Guide — Handicap et CIPH | 51,99 $ |
| Guide — Acomptes provisionnels | 38,99 $ |
| Guide — Erreurs et redressement ARC/Revenu Québec | 51,99 $ |
| Guide — Audit et vérification ARC / Revenu Québec | 103,99 $ |
| Guide — Protection audit lors de la déclaration d'impôt | 129,99 $ |
| Guide — Flip immobilier : acheter, rénover, revendre | 103,99 $ |
| Guide — Succession et testament | 77,99 $ |
| Guide — Budget et dettes | 51,99 $ |
| Bundle complet — les 23 guides (FR + EN) | 599,99 $ (au lieu de 1 452,77 $) |

Chaque guide est livré en **français ET en anglais** (2 PDF par guide, 46 PDF dans le bundle), taxes incluses.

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
`guide-audit-verification`, `guide-protection-audit`, `guide-flip-immobilier`,
`guide-succession-testament`, `guide-budget-dettes`, `bundle-complet`.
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


## Prix (2026-12-23)
- Guides USA retirés de REMBOURSÉ (ils restent dans TEMPRO). Prix Canada haussés d'environ 30 %, taxes incluses. Bundle 20 guides : 519,99 $ (valeur 1 218,80 $, économie 698,81 $).
- `guides.enc` reconstruit : 20 PDF Canada seulement, nouveau `REMBOURSE_SECRET` à mettre dans Railway dans le même déploiement.

## 23 guides FR + EN (2026-12-23)
- 3 nouveaux guides premium : flip immobilier 103,99 $, succession/testament 77,99 $, budget/dettes 51,99 $ (taxes incluses, prix équilibrés alignés sur les paliers existants).
- **Versions anglaises complètes des 23 guides** : chaque produit livre le PDF FR + le PDF EN (liens « (FR) » et « (EN) » dans le courriel de livraison après Release docs; `/download?...&f=<fichier>` validé contre les fichiers du produit). Les 3 nouveaux guides ont une version EN rédigée; les 20 guides existants ont été traduits intégralement (Argos Translate hors-ligne, glossaire fiscal protégé REER→RRSP, CELI→TFSA, ARC→CRA…; scripts dans `~/workspace/produits-digitaux/scripts/`).
- Bundle haussé : 519,99 $ → **599,99 $** pour les 23 guides FR+EN (valeur 1 452,77 $, économie 852,78 $).
- `guides.enc` reconstruit : 46 PDF, **nouveau `REMBOURSE_SECRET`** dans `.release-secret.local` (gitignoré, jamais commité) — à mettre dans Railway dans le même déploiement que ce code + ce `guides.enc`, sinon Release docs/téléchargements échouent.

## eBooks premium + cours en ligne (2026-12-23, historique — remplacé par le catalogue premium 2026-12-24 en fin de fichier)
- **6 eBooks premium** (12 chapitres + annexe, ~4 000-4 600 mots FR, exemples fictifs, listes de contrôle, disclaimer info générale) livrés **EPUB + PDF, FR + EN** (4 fichiers/eBook) : L'Argent au Québec 39,99 $; Impôts Québec + fédéral 49,99 $; Travailleur autonome 49,99 $; Immobilier 59,99 $; Investir 49,99 $; Entreprise 59,99 $ (CAD, taxes incluses). **Bundle eBooks : 199,99 $** (valeur 309,94 $).
- **3 cours en ligne** : L'Argent au Québec 149,99 $; Impôts Québec + fédéral 179,99 $; Business & travail autonome 179,99 $ (CAD, taxes incluses). Chaque cours = eBook correspondant (EPUB + PDF, FR + EN) + **4 leçons vidéo narrées FR + 4 EN** (~5 min chacune, diapositives + sous-titres brûlés, voix Piper TTS locale — leçons narrées honnêtes, aucun avatar humain réaliste). **Bundle cours : 399,99 $** (valeur 509,97 $).
- Bundles à **listes de membres explicites** : `bundle-complet` = 23 guides seulement (jamais les eBooks/cours), `bundle-ebooks` = 6 eBooks, `bundle-cours` = 3 cours.
- `PRODUCT_FILES` généralise la livraison : guides FR/EN PDF; eBooks/cours FR PDF + EN PDF + FR EPUB + EN EPUB, étiquettes dans le courriel de livraison, `Content-Type` PDF vs `application/epub+zip`, seuls les fichiers du produit acheté sont servis (403 sinon / token falsifié).
- **Vidéos chiffrées** : `videos.enc.part001…` (parties < 20 Mo) + `videos-index.json` (noms/offsets/IV/tags seulement). Chaque MP4 est chiffré AES-256-GCM (clé dérivée de `REMBOURSE_SECRET`, label `videos`); aucun MP4 en clair dans le repo. Page cours `/cours?token&c=<cours>` (modules FR/EN + liens eBook) et streaming `/video` avec **Range (206)**, token signé nommant le cours acheté, 403 sinon. Accès cours : token 365 jours (14 jours sans cours).
- Sources : manuscrits `~/workspace/produits-digitaux/ebooks/*.txt` (+ `en/`), scripts vidéo `~/workspace/produits-digitaux/cours/*.txt` (+ `en/`), MP4 en clair seulement dans `~/workspace/produits-digitaux/cours/videos/` (jamais commités).
- Rebuild : `~/workspace/.ebook-tools/venv/bin/python ~/workspace/produits-digitaux/scripts/build_ebooks.py`, puis `.../build_courses.py`, puis `node scripts/build-guides.js` (90 fichiers : 68 PDF + 22 EPUB) et `node scripts/build-videos.js` (80 vidéos).
- ⚠️ **Nouveau `REMBOURSE_SECRET`** dans `.release-secret.local` (gitignoré, chmod 600) : à mettre dans Railway **dans le même déploiement** que ce code + `guides.enc` + `videos.enc.part*` + `videos-index.json`, sinon Release docs/téléchargements/vidéos échouent. Les anciens liens de libération/téléchargement cesseront de fonctionner. Ne pas supprimer `.release-secret.local` avant le transfert confirmé vers Railway.
- **Correction King (2026-12-23) : les cours sont des leçons VIDÉO seulement** — aucun eBook EPUB/PDF inclus dans `cours-argent`/`cours-impots`/`cours-business`/`bundle-cours`, prix inchangés (149,99 $ / 179,99 $ / 179,99 $ / bundle 399,99 $). Les eBooks restent des produits séparés (section + bundle-ebooks). La page cours affiche les vidéos FR/EN + un résumé écrit/liste de contrôle par module; la libération d'un cours donne seulement l'accès vidéo (365 jours), le téléchargement d'eBook exige l'achat séparé de l'eBook.

## Lecture en ligne des eBooks (2026-12-23)
- **📖 Lire en ligne, sans téléchargement** : après Release docs, le courriel de livraison met en premier, pour chaque eBook acheté, un lien principal « 📖 Lire en ligne » vers `GET /lire?token=<token de téléchargement>&p=<ebook-id>&lang=fr|en` (même token signé que les téléchargements/cours; les bundles sont déjà expansés en membres dans `payload.i`). Les téléchargements PDF/EPUB de l'eBook deviennent secondaires (boutons plus bas dans le courriel et au bas de la page de lecture); guides et cours inchangés.
- La page de lecture déchiffre l'EPUB depuis le même `guides.enc` en mémoire, le dézippe avec un parseur minimal intégré (stored + deflate via `zlib.inflateRawSync`, zéro dépendance), suit l'ordre du spine OPF et assainit les chapitres XHTML (scripts/styles/liens/images/formulaires et tous les attributs retirés; titres, paragraphes, listes et tableaux préservés). Table des matières, bascule FR/EN, boutons de téléchargement PDF/EPUB optionnels sous le texte. Cache mémoire seulement (24 rendus max), aucun stockage, CSP stricte sans script.
- Accès strict : `payload.i` doit nommer cet eBook précis — token de libération non payé, token falsifié, autre eBook ou token de cours seul → 403. Validité inchangée (14 jours, 365 jours si un cours est dans la commande). **Aucun changement d'archive ni de secret** : déployer seulement `server.js` + `public/index.html` + `public/app.js` (+ ce README).

## Paiement Stripe (optionnel, Interac toujours disponible)
- Bouton « Payer par carte (Stripe) » dans le résultat de commande, seulement si configuré dans Railway (aucun changement de code) :
  - `STRIPE_SECRET_KEY=sk_live_...` (clé secrète Stripe, environnement seulement — jamais dans le code ni le repo).
  - `STRIPE_BUSINESS_NAME=REMBOURSÉ` (optionnel; défaut REMBOURSÉ).
- Le nom d'entreprise de CE site (REMBOURSÉ) est envoyé à chaque session Stripe Checkout (`branding_settings[display_name]` + suffixe de relevé) : le client voit REMBOURSÉ, pas le nom personnel de King. Chaque site a son propre nom.
- Interac reste toujours affiché en premier et disponible. Le client garde sa référence et utilise le même courriel sur Stripe.
- Livraison inchangée : King confirme le paiement (Interac OU Stripe) puis clique Release docs dans l'email de commande. `GET /health` → `stripe_configured`, `stripe_business_name`.
- ⚠️ Sans `STRIPE_SECRET_KEY`, aucun bouton Stripe ne s'affiche (Interac seulement). Les paiements live exigent le compte Stripe vérifié (identité) par King.

## Admin (King seulement) — visites, paiements, abonnements
- Compteur de visites anonyme sur la page d'accueil : nombre seulement, **aucune IP conservée**.
- Base admin : paiements/commandes et abonnements enregistrés (référence, courriel, items, montant, statut, expiration) — jamais de dossier, NAS, document ou IP.
- Page : `/admin-stats.html` (mot de passe `ADMIN_PASSWORD`, env Railway seulement). API : `POST /api/admin/stats` {password}.
- Persistance permanente : définir `DATABASE_URL` (Postgres/Neon, une base séparée par site) dans Railway. Sans ça : SQLite local (dev) / mémoire, remis à zéro au redéploiement.

## Catalogue premium — mise à jour 2026-12-24 (46 produits)

Cette section remplace les prix/comptes eBooks et cours des sections précédentes.

### eBooks premium (12 000+ mots, 60+ pages PDF par langue, 1 h+ de lecture, EPUB + PDF + lecteur en ligne /lire)
CAD FR+EN : ebook-argent-quebec 79,99 $ · ebook-impots-complet 89,99 $ · ebook-travailleur-autonome 89,99 $ · ebook-immobilier 99,99 $ · ebook-investir 89,99 $ · ebook-entreprise 99,99 $ · ebook-retraite-avancee 89,99 $ · ebook-succession-avancee 99,99 $ · ebook-flip-avance 99,99 $ · ebook-crypto-avance 89,99 $ (total individuel 929,90 $).
Bundle eBooks CAD (les 10) : 499,99 $ (économie 429,91 $).
USA English only USD : ebook-usa-taxes 79,99 $ USD · ebook-usa-business 89,99 $ USD (total 169,98 $ USD).
Bundle eBooks USA (les 2) : 149,99 $ USD (économie 19,99 $ USD).

### Cours vidéo seulement (slides narrées Piper + sous-titres incrustés, résumé écrit par module)
CAD FR+EN, 4 modules par langue, **30 min et plus par module** (régénérés 2026-12-27, règle King : tous les cours ≥30 min/vidéo) : cours-argent 299,99 $ · cours-impots 299,99 $ · cours-business 299,99 $.
CAD FR+EN, 8 modules par langue, 30 min et plus par module : cours-retraite 449,99 $ · cours-immobilier 499,99 $ · cours-crypto 449,99 $.
Bundle cours CAD (les 6 cours CAD, 72 leçons FR+EN) : 1 499,99 $ (valeur individuelle 2 299,94 $, économie 799,95 $). Le cours USA n'est pas inclus.
USA English only USD : cours-usa-taxes 399,99 $ USD (8 modules EN, 30 min et plus par module; une demande FR sert la vidéo EN).

### Règles inchangées
- Une seule devise par commande (CAD + USD rejeté). Interac en premier, Stripe en second si configuré.
- Livraison seulement après le clic Release docs de King dans son email de commande; le client reçoit seulement les produits achetés. Accès non payé/altéré = 403.
- Archives chiffrées : guides.enc (90 fichiers : 68 PDF + 22 EPUB) + videos.enc.partNNN + videos-index.json, chiffrées avec REMBOURSE_SECRET. Le secret de rebuild local vit dans .release-secret.local (gitignoré, jamais commité); la même valeur doit être mise dans Railway REMBOURSE_SECRET dans le même déploiement que les nouvelles archives, sinon les liens ne fonctionneront pas.
- Rebuild : guides via `node scripts/build-guides.js` (lit .release-secret.local), vidéos via `node scripts/build-videos.js` (même secret, parties de 18 Mo).
- Archive vidéo distante : `VIDEOS_ARCHIVE_URLS` = URLs de chunks séparées par des virgules (chaque chunk ≤20 Mo, ex. assets GitHub Release; l'archive = concaténation des chunks, Range inter-chunks, tailles découvertes par HEAD) — prioritaire sur `VIDEOS_ARCHIVE_URL` (archive unique), lui-même prioritaire sur les parties locales `videos.enc.partNNN`.
