'use strict';
/* REMBOURSÉ — panier + commande (email-only, aucun stockage côté serveur) */

// Mirror of the server catalogue for display only.
// The server always recomputes the authoritative total.
const PRODUCTS = {
  'guide-remboursement': { name: 'Guide — Maximiser son remboursement (Québec / fédéral)', price: 44.99 },
  'checklist-feuillets': { name: "Checklist — Feuillets d'impôts", price: 19.99 },
  'guide-travailleur-autonome': { name: 'Guide — Travailleur autonome : déductions', price: 59.99 },
  'guide-revenus-locatifs': { name: 'Guide — Revenus locatifs', price: 59.99 },
  'guide-etudiant': { name: 'Guide — Étudiant : crédits et remboursement', price: 29.99 },
  'guide-nouvel-arrivant': { name: 'Guide — Nouvel arrivant au Canada', price: 44.99 },
  'guide-famille-enfants': { name: 'Guide — Famille et enfants', price: 44.99 },
  'guide-retraite': { name: 'Guide — Retraité : pensions et crédits', price: 44.99 },
  'guide-crypto-investissements': { name: 'Guide — Crypto et investissements', price: 59.99 },
  'guide-deductions-employes': { name: 'Guide — Déductions des employés', price: 39.99 },
  'guide-dons-charite': { name: 'Guide — Dons et crédits de bienfaisance', price: 29.99 },
  'guide-frais-medicaux': { name: 'Guide — Frais médicaux', price: 29.99 },
  'guide-epargne-reer-celi': { name: 'Guide — REER, CELI et CELIAPP', price: 44.99 },
  'guide-premiere-maison': { name: 'Guide — Achat première maison', price: 44.99 },
  'guide-separation-divorce': { name: 'Guide — Séparation et divorce', price: 44.99 },
  'guide-handicap-ciph': { name: 'Guide — Handicap et CIPH', price: 39.99 },
  'guide-acomptes-provisionnels': { name: 'Guide — Acomptes provisionnels', price: 29.99 },
  'guide-erreurs-redressement': { name: 'Guide — Erreurs et redressement ARC/Revenu Québec', price: 39.99 },
  'guide-audit-verification': { name: 'Guide — Audit et vérification ARC / Revenu Québec', price: 79.99 },
  'guide-protection-audit': { name: "Guide — Protection audit lors de la déclaration d'impôt", price: 99.99 },
  'bundle-complet': { name: 'Bundle complet — Les 20 guides', price: 399.99 },
};

const cart = new Map(); // id -> qty

const $ = (sel) => document.querySelector(sel);
const fmt = (n) => n.toFixed(2).replace('.', ',') + ' $';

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
  list.textContent = '';

  for (const [id, qty] of cart) {
    const p = PRODUCTS[id];
    const li = document.createElement('li');

    const left = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'cart-item-name';
    name.textContent = p.name;
    const price = document.createElement('div');
    price.className = 'cart-item-price';
    price.textContent = fmt(p.price) + ' × ' + qty + ' = ' + fmt(p.price * qty);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove-item';
    remove.textContent = 'Retirer';
    remove.addEventListener('click', () => { cart.delete(id); renderCart(); });
    left.append(name, price, remove);

    const controls = document.createElement('span');
    controls.className = 'qty-controls';
    const minus = document.createElement('button');
    minus.type = 'button'; minus.textContent = '−'; minus.setAttribute('aria-label', 'Diminuer la quantité');
    minus.addEventListener('click', () => {
      const q = cart.get(id) - 1;
      if (q <= 0) cart.delete(id); else cart.set(id, q);
      renderCart();
    });
    const qtySpan = document.createElement('strong');
    qtySpan.textContent = String(qty);
    const plus = document.createElement('button');
    plus.type = 'button'; plus.textContent = '+'; plus.setAttribute('aria-label', 'Augmenter la quantité');
    plus.addEventListener('click', () => {
      cart.set(id, Math.min(5, cart.get(id) + 1));
      renderCart();
    });
    controls.append(minus, qtySpan, plus);

    li.append(left, controls);
    list.appendChild(li);
  }

  empty.hidden = cart.size > 0;
  $('#cart-total').textContent = fmt(cartTotal());
  const badge = $('#nav-cart-count');
  badge.hidden = cartCount() === 0;
  badge.textContent = String(cartCount());
}

document.querySelectorAll('.add-to-cart').forEach((btn) => {
  btn.addEventListener('click', () => {
    const id = btn.dataset.id;
    if (!PRODUCTS[id]) return;
    cart.set(id, Math.min(5, (cart.get(id) || 0) + 1));
    renderCart();
    const original = btn.textContent;
    btn.textContent = '✓ Ajouté au panier';
    setTimeout(() => { btn.textContent = original; }, 1400);
    document.querySelector('#commande').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
});

function showError(msg) {
  const el = $('#form-error');
  el.textContent = msg;
  el.hidden = !msg;
}

function renderResult(data) {
  const box = $('#order-result');
  box.textContent = '';
  box.hidden = false;

  const h = document.createElement('h3');
  h.textContent = '✓ Commande créée — plus que 2 étapes';

  const refLabel = document.createElement('p');
  refLabel.textContent = 'Votre référence de commande :';
  const ref = document.createElement('p');
  ref.className = 'reference';
  ref.textContent = data.reference;

  const itemsP = document.createElement('p');
  itemsP.textContent =
    data.items.map((i) => i.name + ' ×' + i.qty).join(' · ') +
    ' — Total (taxes incluses) : ' + data.totalFormatted + ' CAD';

  const mailBtn = document.createElement('a');
  mailBtn.className = 'btn btn-gold btn-large';
  mailBtn.href = data.mailto;
  mailBtn.textContent = '✉ 1. Envoyer ma commande par courriel';
  const mailHint = document.createElement('p');
  mailHint.className = 'field-hint';
  mailHint.textContent =
    'Ce bouton ouvre votre application courriel avec le message déjà rempli — il ne reste qu’à l’envoyer. ' +
    'Sans application courriel, écrivez à ' + data.payment.to + ' en indiquant la référence ' + data.reference + '.';

  const interac = document.createElement('div');
  interac.className = 'interac-box';
  const ih = document.createElement('h3');
  ih.textContent = '2. Payez par virement Interac';
  const lines = [
    ['Montant exact : ', data.payment.amountFormatted + ' CAD (taxes incluses)'],
    ['À envoyer à : ', data.payment.to],
    ['Dépôt automatique : ', 'oui — aucune question de sécurité'],
    ['Message du virement (obligatoire) : ', data.payment.message],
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
  dStrong.textContent = 'Livraison : ';
  delivery.append(dStrong, document.createTextNode(data.delivery));

  box.append(h, refLabel, ref, itemsP, mailBtn, mailHint, interac, delivery);
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('#order-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  showError('');

  const name = $('#name').value.trim();
  const email = $('#email').value.trim();
  if (cart.size === 0) return showError('Votre panier est vide. Choisissez au moins un guide ci-dessus.');
  if (name.length < 2) return showError('Veuillez indiquer votre nom complet.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return showError('Veuillez indiquer une adresse courriel valide.');

  const btn = $('#submit-btn');
  btn.disabled = true;
  btn.textContent = 'Envoi en cours…';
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
      throw new Error((data && data.error) || 'Une erreur est survenue. Réessayez.');
    }
    renderResult(data);
  } catch (err) {
    showError(err.message || 'Une erreur est survenue. Réessayez.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Confirmer ma commande';
  }
});

renderCart();
