// POST /api/stripe-webhook  (Stripe calls this; add the address in Stripe > Developers > Webhooks)
// Events: checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed
// Saves each order (customer, shipping address, items, totals) in dbo.orders / dbo.order_items.
import { getPool, sql, json } from "../lib/db.mjs";
import { stripe } from "../lib/stripe.mjs";

const money = (c) => (c == null ? null : Math.round(c) / 100);

export default async (req) => {
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  const s = stripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!s || !secret) return json({ error: "Not configured" }, 503);

  const raw = await req.text();
  let event;
  try {
    event = await s.webhooks.constructEventAsync(raw, req.headers.get("stripe-signature") || "", secret);
  } catch (err) {
    console.warn("webhook signature", err.message);
    return json({ error: "Bad signature" }, 400);
  }

  try {
    const id = event.data?.object?.id;
    if (event.type === "checkout.session.completed") {
      await saveOrder(s, id);
    } else if (event.type === "checkout.session.async_payment_succeeded") {
      await saveOrder(s, id);
      await setStatus(id, "paid", ["pending"]);
    } else if (event.type === "checkout.session.async_payment_failed") {
      await saveOrder(s, id);
      await setStatus(id, "failed", ["pending"]);
    }
    return json({ received: true });
  } catch (err) {
    console.error("webhook save", event.type, err);
    return json({ error: "Save failed" }, 500); // Stripe retries later
  }
};

async function saveOrder(s, sessionId) {
  const ses = await s.checkout.sessions.retrieve(sessionId, { expand: ["line_items.data.price.product"] });
  const cust = ses.customer_details || {};
  const ship = ses.collected_information?.shipping_details || ses.shipping_details || {};
  const addr = ship.address || cust.address || {};
  const items = (ses.line_items?.data || []).map((li) => {
    const prod = li.price?.product || {};
    const md = prod.metadata || {};
    return { part: md.part || prod.name || "?", name: prod.name || li.description, pack: Number(md.pack) || 1, qty: li.quantity,
      unit: money(li.price?.unit_amount), total: money(li.amount_subtotal) };
  });
  const pool = await getPool();
  const r = pool.request()
    .input("sid", sql.NVarChar(255), ses.id)
    .input("pi", sql.NVarChar(255), typeof ses.payment_intent === "string" ? ses.payment_intent : ses.payment_intent?.id || null)
    .input("st", sql.NVarChar(20), ses.payment_status === "paid" || ses.payment_status === "no_payment_required" ? "paid" : "pending")
    .input("em", sql.NVarChar(255), cust.email || null)
    .input("cn", sql.NVarChar(200), cust.name || null)
    .input("ph", sql.NVarChar(50), cust.phone || null)
    .input("sn", sql.NVarChar(200), ship.name || cust.name || null)
    .input("l1", sql.NVarChar(200), addr.line1 || null)
    .input("l2", sql.NVarChar(200), addr.line2 || null)
    .input("ci", sql.NVarChar(100), addr.city || null)
    .input("pr", sql.NVarChar(50), addr.state || null)
    .input("po", sql.NVarChar(20), addr.postal_code || null)
    .input("co", sql.NVarChar(2), addr.country || null)
    .input("sub", sql.Decimal(10, 2), money(ses.amount_subtotal))
    .input("shp", sql.Decimal(10, 2), money(ses.total_details?.amount_shipping ?? ses.shipping_cost?.amount_subtotal))
    .input("tax", sql.Decimal(10, 2), money(ses.total_details?.amount_tax))
    .input("tot", sql.Decimal(10, 2), money(ses.amount_total))
    .input("cur", sql.NVarChar(3), String(ses.currency || "cad").toUpperCase())
    .input("items", sql.NVarChar(sql.MAX), JSON.stringify(items));
  try {
    await r.query(`SET XACT_ABORT ON;
      BEGIN TRAN;
      IF NOT EXISTS (SELECT 1 FROM dbo.orders WHERE stripe_session_id = @sid)
      BEGIN
        INSERT INTO dbo.orders (stripe_session_id, payment_intent, status, email, customer_name, phone, ship_name, ship_line1, ship_line2,
          ship_city, ship_province, ship_postal, ship_country, subtotal, shipping, tax, total, currency)
        VALUES (@sid, @pi, @st, @em, @cn, @ph, @sn, @l1, @l2, @ci, @pr, @po, @co, @sub, @shp, @tax, @tot, @cur);
        DECLARE @oid INT = SCOPE_IDENTITY();
        INSERT INTO dbo.order_items (order_id, part_number, name, pack_size, quantity, unit_price, line_total)
        SELECT @oid, part, name, pack, qty, unit, total
        FROM OPENJSON(@items) WITH (part NVARCHAR(64), name NVARCHAR(250), pack INT, qty INT, unit DECIMAL(10,2), total DECIMAL(10,2));
      END
      COMMIT;`);
  } catch (err) {
    if (err?.number === 2627 || err?.number === 2601) return; // saved already by a parallel retry
    throw err;
  }
}

async function setStatus(sessionId, status, from) {
  const pool = await getPool();
  const r = pool.request().input("sid", sql.NVarChar(255), sessionId).input("st", sql.NVarChar(20), status);
  from.forEach((f, i) => r.input(`f${i}`, sql.NVarChar(20), f));
  await r.query(`UPDATE dbo.orders SET status = @st WHERE stripe_session_id = @sid AND status IN (${from.map((_, i) => `@f${i}`).join(", ")})`);
}
