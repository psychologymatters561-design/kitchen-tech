// Cart maths. One file, used by the browser AND the server (isomorphic ES module), like cost-engine.js.
// Every price comes from site.json (product + offer). The browser's numbers are never trusted by the server.
// A price of null means "not set yet": the cart still works, but it books on WhatsApp instead of taking payment.

const isPrice = (v) => Number.isFinite(v) && v > 0;

/** One sellable thing: the cooktop itself ('aanch') or an add-on from offer.addons. */
export function itemOf(site, ref) {
  if (ref === 'aanch' || ref === site.product?.slug) {
    return { id: 'aanch', name: site.product.fullName || 'Aanch Infrared Cooktop', price: isPrice(site.product.price) ? site.product.price : null, mrp: isPrice(site.product.mrp) ? site.product.mrp : null, img: site.product.images?.primary };
  }
  const a = (site.offer?.addons || []).find((x) => x.id === ref);
  return a ? { id: a.id, name: a.name, price: isPrice(a.price) ? a.price : null, mrp: isPrice(a.mrp) ? a.mrp : null, img: a.img, line: a.line } : null;
}

/** A kit's price: its own price if set, else the sum of its parts when every part has a price. */
export function kitOf(site, id) {
  const kits = site.offer?.kits || [];
  const k = kits.find((x) => x.id === id) || kits.find((x) => x.id === site.offer?.defaultKit) || kits[0];
  if (!k) return null;
  const parts = k.items.map((it) => ({ name: it.ref, price: null, ...itemOf(site, it.ref), qty: it.qty || 1 })); // an unknown part has no price, so the kit can't be charged
  const partsKnown = parts.every((p) => p.price !== null);
  const partsSum = partsKnown ? parts.reduce((s, p) => s + p.price * p.qty, 0) : null;
  const price = isPrice(k.price) ? k.price : partsSum;
  const savings = partsSum !== null && price !== null && partsSum > price ? partsSum - price : 0;
  return { ...k, parts, price, partsSum, savings };
}

export function normaliseCart(site, cart = {}) {
  const max = site.product?.maxQtyPerOrder || 9;
  const kit = kitOf(site, cart.kit);
  const qty = Math.min(max, Math.max(1, parseInt(cart.qty, 10) || 1));
  const inKit = new Set(kit ? kit.items.map((i) => i.ref) : []);
  const valid = new Set((site.offer?.addons || []).map((a) => a.id));
  const addons = [...new Set(Array.isArray(cart.addons) ? cart.addons : [])].filter((id) => valid.has(id) && !inKit.has(id)).slice(0, 8);
  return { kit: kit?.id, qty, addons };
}

/**
 * Prices a cart. Returns every line; total is null until every line has a price.
 * @returns {{kit, qty, addons, lines, subtotal, savings, priced, count}}
 */
export function quoteCart(site, cart = {}) {
  const c = normaliseCart(site, cart);
  const kit = kitOf(site, c.kit);
  const lines = [];
  if (kit) lines.push({ id: 'kit:' + kit.id, name: kit.name, detail: kit.parts.map((p) => (p.qty > 1 ? `${p.qty} × ` : '') + p.name).join(' + '), qty: c.qty, unit: kit.price, total: kit.price === null ? null : kit.price * c.qty, savings: kit.savings * c.qty });
  for (const id of c.addons) {
    const a = itemOf(site, id);
    lines.push({ id, name: a.name, detail: a.line || '', qty: 1, unit: a.price, total: a.price, savings: a.mrp && a.price && a.mrp > a.price ? a.mrp - a.price : 0 });
  }
  const priced = lines.length > 0 && lines.every((l) => l.total !== null);
  const subtotal = priced ? lines.reduce((s, l) => s + l.total, 0) : null;
  const savings = lines.reduce((s, l) => s + (l.savings || 0), 0);
  const count = (kit ? kit.parts.reduce((s, p) => s + p.qty, 0) * c.qty : 0) + c.addons.length;
  return { ...c, lines, subtotal, savings, priced, count };
}

/** Plain-text cart for WhatsApp booking and notifications. */
export function cartText(q, fmt = (n) => '₹' + n) {
  return q.lines.map((l) => `${l.qty > 1 ? l.qty + ' × ' : ''}${l.name}${l.detail && l.detail !== l.name ? ` (${l.detail})` : ''}${l.total !== null ? ' ' + fmt(l.total) : ''}`).join('; ');
}
