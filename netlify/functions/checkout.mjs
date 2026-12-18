// POST /api/checkout  { items: [{ part, pack, qty }] }  ->  { url } of a Stripe Checkout page
// Prices, shipping and tax are worked out here and by Stripe, never taken from the browser.
import { getPool, json } from "../lib/db.mjs";
import { priceCart, CURRENCY, SHIPPING } from "../lib/pricing.mjs";
import { stripe, siteUrl } from "../lib/stripe.mjs";

const TAX_GOODS = "txcd_99999999";     // general tangible goods
const TAX_SHIPPING = "txcd_92010001";  // shipping

export default async (req) => {
  if (req.method !== "POST") return json({ error: "Use POST" }, 405, { allow: "POST" });
  const s = stripe();
  if (!s) return json({ error: "Online checkout isn't switched on yet. Please email us to order." }, 503);

  let body;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const items = Array.isArray(body?.items) ? body.items.slice(0, 30) : [];
  if (!items.length) return json({ error: "Your cart is empty." }, 400);

  const parts = [...new Set(items.map((i) => String(i?.part || "").slice(0, 64)).filter(Boolean))];
  if (!parts.length) return json({ error: "Your cart is empty." }, 400);
  let rows;
  try {
    const pool = await getPool();
    const r = pool.request();
    parts.forEach((p, i) => r.input(`p${i}`, p));
    const { recordset } = await r.query(`SELECT part_number, name, price, sale_price, packs, in_stock, product_url, image_url, slug
      FROM dbo.filters WHERE part_number IN (${parts.map((_, i) => `@p${i}`).join(", ")})`);
    rows = new Map(recordset.map((x) => [x.part_number, x]));
  } catch (err) {
    console.error("checkout db", err);
    return json({ error: "We couldn't reach the store database. Please try again in a minute." }, 502);
  }

  const cart = priceCart(items, rows);
  if (cart.errors.length) return json({ error: cart.errors.join(" "), errors: cart.errors }, 409);
  if (!cart.lines.length) return json({ error: "Your cart is empty." }, 400);

  const site = siteUrl(req);
  const abs = (u) => (u && u.startsWith("/") ? site + u : u);
  const free = cart.shippingCents === 0;
  try {
    const session = await s.checkout.sessions.create({
      mode: "payment",
      currency: CURRENCY,
      locale: "auto",
      line_items: cart.lines.map((l) => ({
        quantity: l.qty,
        price_data: {
          currency: CURRENCY,
          unit_amount: l.unitCents,
          tax_behavior: "exclusive",
          product_data: {
            name: l.pack > 1 ? `${l.name} (${l.pack} pack)` : l.name,
            images: l.image ? [abs(l.image)] : undefined,
            tax_code: TAX_GOODS,
            metadata: { part: l.part, pack: String(l.pack) },
          },
        },
      })),
      shipping_address_collection: { allowed_countries: ["CA"] },
      shipping_options: [{
        shipping_rate_data: {
          type: "fixed_amount",
          display_name: free ? "Free shipping" : "Standard shipping",
          fixed_amount: { amount: cart.shippingCents, currency: CURRENCY },
          tax_behavior: "exclusive",
          tax_code: TAX_SHIPPING,
        },
      }],
      automatic_tax: { enabled: process.env.STRIPE_TAX !== "off" },
      phone_number_collection: { enabled: true },
      // Card statements read "<shortened descriptor>* WELLTOMORROW"
      payment_intent_data: { statement_descriptor_suffix: "WELLTOMORROW", metadata: { source: "shopwelltomorrow" } },
      billing_address_collection: "auto",
      metadata: { source: "shopwelltomorrow", free_shipping_over: String(SHIPPING.freeOver) },
      custom_text: { submit: { message: `Unused filters can be returned within 30 days. [Return policy](${site}/returns.html)` } },
      success_url: `${site}/order.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${site}/cart.html`,
    });
    return json({ url: session.url });
  } catch (err) {
    console.error("checkout stripe", err?.type, err?.code, err?.message);
    return json({ error: "Checkout couldn't start. Please try again, or email us to order." }, 502);
  }
};
