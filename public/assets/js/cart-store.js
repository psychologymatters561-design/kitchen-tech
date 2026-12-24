// The visitor's box, kept in this browser between the home page and checkout. Prices are never stored here:
// they are always recomputed from site.json (and re-checked by the server before payment).
const KEY = 'kt_cart';
export function readCart() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null') || {};
  } catch {
    return {};
  }
}
export function saveCart(c) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ kit: c.kit, qty: c.qty, addons: c.addons || [] }));
  } catch {}
}
