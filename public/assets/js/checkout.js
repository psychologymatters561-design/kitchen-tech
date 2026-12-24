import { boot, KT, track, waLink, esc, getUtm } from './core.js';
import { fmtINR } from './lib/cost-engine.js';
import { quoteCart, itemOf, cartText } from './lib/cart.js';
import { readCart, saveCart } from './cart-store.js';

const $ = (s, r = document) => r.querySelector(s);
const site = await boot();
const form = $('#order-form');
const online = Boolean(site.payments?.online);
const q0 = new URLSearchParams(location.search);
// old links (checkout.html?qty=2) still work: they mean "the cooktop on its own"
let cart = readCart();
if (!cart.kit && q0.get('qty')) cart = { kit: 'solo', qty: +q0.get('qty') || 1, addons: [] };
let q = quoteCart(site, cart);

const bumpId = site.offer?.bump;
const bump = bumpId ? itemOf(site, bumpId) : null;
const bumpInKit = () => (site.offer?.kits || []).find((k) => k.id === q.kit)?.items.some((i) => i.ref === bumpId);

if (!online || !q.priced) {
  const note = $('#price-note');
  note.hidden = false;
  note.innerHTML = q.priced
    ? 'Online payment is being switched on. Fill in your details and we will send your order to our WhatsApp, and share a secure payment link there.'
    : 'Our launch prices go live soon. Fill in your details and your box is booked on WhatsApp, with the price confirmed there before you pay anything.';
  $('#place').textContent = 'Book on WhatsApp';
}

function summary() {
  q = quoteCart(site, cart);
  saveCart(q);
  $('#co-lines').innerHTML = q.lines.map((l) => `<li><span><strong>${l.qty > 1 ? `${l.qty} × ` : ''}${esc(l.name)}</strong>${l.detail && l.detail !== l.name ? `<small>${esc(l.detail)}</small>` : ''}</span><span>${l.total !== null ? fmtINR(l.total) : '<span class="tbc">price coming</span>'}</span></li>`).join('');
  const showBump = bump && !bumpInKit();
  $('#bump').hidden = !showBump;
  if (showBump) {
    $('#bump-in').checked = q.addons.includes(bumpId);
    $('#bump-name').textContent = `Add the ${bump.name}`;
    $('#bump-line').textContent = (site.offer.addons.find((a) => a.id === bumpId) || {}).line || '';
    $('#bump-price').innerHTML = bump.price ? `+${fmtINR(bump.price)}` : '<span class="tbc">price coming</span>';
  }
  $('#s-save-row').hidden = !q.savings;
  $('#s-save').textContent = '-' + fmtINR(q.savings);
  $('#s-total').innerHTML = q.priced ? fmtINR(q.subtotal) : '<span class="tbc">launch price soon</span>';
}
$('#bump-in')?.addEventListener('change', (e) => {
  const set = new Set(cart.addons || []);
  e.target.checked ? set.add(bumpId) : set.delete(bumpId);
  cart = { ...q, addons: [...set] };
  if (e.target.checked) track('AddToCart', { content_name: bump.name, currency: 'INR' });
  summary();
});
summary();
track('InitiateCheckout', { currency: 'INR', value: q.subtotal || undefined, num_items: q.count });

/* PIN code -> city and state (India Post public API). Best effort, never blocks the form. */
$('#o-pin').addEventListener('input', async (e) => {
  const v = e.target.value.replace(/\D/g, '');
  e.target.value = v;
  if (v.length !== 6) return;
  try {
    const r = await fetch(`https://api.postalpincode.in/pincode/${v}`, { signal: AbortSignal.timeout(4000) });
    const [d] = await r.json();
    const po = d?.PostOffice?.[0];
    if (po) {
      if (!$('#o-city').value) $('#o-city').value = po.District;
      if (!$('#o-state').value) $('#o-state').value = po.State;
    }
  } catch {}
});

function showErrors(fields) {
  for (const [k, msg] of Object.entries(fields || {})) {
    const f = form.querySelector(`[name="${k}"]`)?.closest('.field');
    if (f) { f.classList.add('err'); const em = f.querySelector('.error'); if (em) em.textContent = msg; }
  }
  form.querySelector('.field.err')?.scrollIntoView({ behavior: KT.reduce ? 'auto' : 'smooth', block: 'center' });
}
function done(o) {
  $('#co').classList.add('done');
  $('#done-id').textContent = o.id;
  $('#done-wa').href = o.whatsapp || waLink(`Hi, I placed order ${o.id}. Please confirm.`);
  $('#done-msg').textContent = 'Payment received. We will WhatsApp you the dispatch details.';
  $('#done').focus();
  scrollTo({ top: 0, behavior: KT.reduce ? 'auto' : 'smooth' });
  track('Purchase', { currency: 'INR', value: o.total, num_items: q.count, eventID: o.id });
  saveCart({});
}
function loadRazorpay() {
  return new Promise((res, rej) => {
    if (window.Razorpay) return res();
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = res;
    s.onerror = () => rej(new Error('Could not load the payment window. Check your connection and try again.'));
    document.head.append(s);
  });
}
const bookingText = (d) => `Hi, I want to order: ${cartText(q, fmtINR)}. Name: ${d.name}. Phone: ${d.phone}. Address: ${d.address}, ${d.city} ${d.pincode}.`;

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  form.querySelectorAll('.field.err').forEach((f) => f.classList.remove('err'));
  const d = Object.fromEntries(new FormData(form));
  if (!online || !q.priced) {
    open(waLink(bookingText(d)), '_blank');
    return;
  }
  const btn = $('#place');
  const label = btn.textContent;
  btn.setAttribute('aria-disabled', 'true');
  btn.textContent = 'Opening secure payment…';
  const body = { ...d, paymentMethod: 'online', kit: q.kit, qty: q.qty, addons: q.addons, utm: getUtm() };
  try {
    const r = await fetch('api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const o = await r.json().catch(() => ({}));
    if (r.status === 422) return showErrors(o.fields);
    if (!r.ok) throw new Error(o.error || 'Could not place the order.');
    await loadRazorpay();
    const rz = new window.Razorpay({
      ...o.razorpay,
      handler: async (resp) => {
        const c = await fetch('api/orders/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(resp) });
        const cj = await c.json().catch(() => ({}));
        if (!c.ok) return alert(cj.error || 'We could not verify the payment. WhatsApp us your order ID: ' + o.id);
        done({ ...o, ...cj });
      },
      modal: { ondismiss: () => alert(`Payment not completed. Your order ${o.id} is saved. Tap "Place order" to try again, or WhatsApp us.`) },
    });
    rz.open();
  } catch (err) {
    const box = $('#price-note');
    box.hidden = false;
    box.innerHTML = `${esc(err.message)} <div class="btn-row" style="margin-top:10px"><a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${waLink(bookingText(d))}">Order on WhatsApp instead</a></div>`;
    box.scrollIntoView({ block: 'center' });
  } finally {
    btn.removeAttribute('aria-disabled');
    btn.textContent = label;
  }
});

$('#track-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target));
  const out = $('#track-out');
  try {
    const r = await fetch(`api/orders/track?id=${encodeURIComponent(d.id)}&phone=${encodeURIComponent(d.phone)}`);
    const o = await r.json();
    if (!r.ok) throw new Error(o.error);
    const label = { new: 'Received', awaiting_payment: 'Waiting for payment', paid: 'Paid', confirmed: 'Confirmed', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled', refunded: 'Refunded' }[o.status] || o.status;
    out.innerHTML = `<strong>${esc(o.id)}</strong>: ${esc(label)} · ${fmtINR(o.total)}`;
  } catch (err) {
    out.textContent = err.message || 'Could not check right now. WhatsApp us your order ID.';
  }
});
