import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quoteCart, kitOf, normaliseCart, cartText } from '../public/assets/js/lib/cart.js';

const site = (prices = {}) => ({
  product: { slug: 'aanch', fullName: 'Aanch Infrared Cooktop', price: prices.aanch ?? null, maxQtyPerOrder: 9 },
  offer: {
    defaultKit: 'chai',
    kits: [
      { id: 'solo', name: 'Aanch', items: [{ ref: 'aanch' }], price: null },
      { id: 'chai', name: 'Aanch + Kettle', items: [{ ref: 'aanch' }, { ref: 'kettle' }], price: prices.chai ?? null },
    ],
    addons: [{ id: 'kettle', name: 'Kettle', price: prices.kettle ?? null }, { id: 'griller', name: 'Griller', price: prices.griller ?? null }],
  },
});

test('nothing priced yet: lines exist, total is null, never a made-up number', () => {
  const q = quoteCart(site(), { kit: 'solo', addons: ['griller'] });
  assert.equal(q.priced, false);
  assert.equal(q.subtotal, null);
  assert.equal(q.lines.length, 2);
});

test('kit price falls back to the sum of its parts; saving only when the kit is really cheaper', () => {
  assert.equal(kitOf(site({ aanch: 2999, kettle: 899 }), 'chai').price, 3898);
  assert.equal(kitOf(site({ aanch: 2999, kettle: 899 }), 'chai').savings, 0);
  const k = kitOf(site({ aanch: 2999, kettle: 899, chai: 3599 }), 'chai');
  assert.equal(k.price, 3599);
  assert.equal(k.savings, 299);
});

test('qty multiplies the kit, add-ons are one each, totals add up', () => {
  const q = quoteCart(site({ aanch: 2999, griller: 1299 }), { kit: 'solo', qty: 2, addons: ['griller'] });
  assert.equal(q.subtotal, 2999 * 2 + 1299);
  assert.equal(q.count, 3);
});

test('normalise: unknown kit -> default, add-on already in the kit is dropped, qty clamped', () => {
  const c = normaliseCart(site(), { kit: 'nope', qty: 99, addons: ['kettle', 'kettle', 'x'] });
  assert.deepEqual(c, { kit: 'chai', qty: 9, addons: [] });
  assert.match(cartText(quoteCart(site(), { kit: 'chai' })), /Aanch \+ Kettle/);
});
