// GET /api/order?session_id=cs_...  ->  summary for the thank-you page
import { getPool, sql, json } from "../lib/db.mjs";
import { stripe } from "../lib/stripe.mjs";

const money = (c) => (c == null ? null : Math.round(c) / 100);

export default async (req) => {
  const id = new URL(req.url).searchParams.get("session_id") || "";
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(id)) return json({ error: "Order not found" }, 404);
  const s = stripe();
  if (!s) return json({ error: "Checkout isn't switched on." }, 503);
  let ses;
  try { ses = await s.checkout.sessions.retrieve(id, { expand: ["line_items"] }); }
  catch { return json({ error: "Order not found" }, 404); }

  let orderNumber = null, status = null;
  try {
    const pool = await getPool();
    const { recordset } = await pool.request().input("sid", sql.NVarChar(255), id)
      .query("SELECT order_number, status FROM dbo.orders WHERE stripe_session_id = @sid");
    if (recordset[0]) ({ order_number: orderNumber, status } = recordset[0]);
  } catch (err) { console.error("order lookup", err); }

  const ship = ses.collected_information?.shipping_details || ses.shipping_details || {};
  return json({
    orderNumber,
    status: status || (ses.payment_status === "paid" ? "paid" : ses.status === "open" ? "unpaid" : "pending"),
    paid: ses.payment_status === "paid",
    email: ses.customer_details?.email || null,
    shipTo: ship.address ? { name: ship.name, city: ship.address.city, province: ship.address.state } : null,
    items: (ses.line_items?.data || []).map((li) => ({ name: li.description, qty: li.quantity, total: money(li.amount_subtotal) })),
    subtotal: money(ses.amount_subtotal), shipping: money(ses.total_details?.amount_shipping), tax: money(ses.total_details?.amount_tax),
    total: money(ses.amount_total), currency: String(ses.currency || "cad").toUpperCase(),
  }, 200, { "cache-control": "no-store" });
};
