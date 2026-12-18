// Store owner's order list.  Needs the ADMIN_KEY environment variable (set it in Netlify, mark it secret).
//   GET  /api/admin-orders?status=paid&q=smith      header  x-admin-key: <ADMIN_KEY>
//   POST /api/admin-orders  { id, status, carrier, tracking, notes }
import crypto from "node:crypto";
import { getPool, sql, json } from "../lib/db.mjs";

const STATUSES = ["pending", "paid", "shipped", "cancelled", "refunded", "failed"];
const NO_STORE = { "cache-control": "no-store" };

function authorized(req) {
  const want = process.env.ADMIN_KEY || "";
  const got = req.headers.get("x-admin-key") || "";
  if (want.length < 12) return false;
  const a = crypto.createHash("sha256").update(want).digest(), b = crypto.createHash("sha256").update(got).digest();
  return crypto.timingSafeEqual(a, b);
}

export default async (req) => {
  if (!process.env.ADMIN_KEY) return json({ error: "Set ADMIN_KEY in Netlify to use the order page." }, 503, NO_STORE);
  if (!authorized(req)) { await new Promise((r) => setTimeout(r, 600)); return json({ error: "Wrong admin key" }, 401, NO_STORE); }
  const pool = await getPool();

  if (req.method === "POST") {
    let b;
    try { b = await req.json(); } catch { return json({ error: "Bad request" }, 400, NO_STORE); }
    const id = Number.parseInt(b?.id, 10);
    if (!(id > 0)) return json({ error: "Missing order id" }, 400, NO_STORE);
    if (b.status != null && !STATUSES.includes(b.status)) return json({ error: "Unknown status" }, 400, NO_STORE);
    const str = (v, n) => (v == null ? null : String(v).trim().slice(0, n) || null);
    await pool.request()
      .input("id", sql.Int, id)
      .input("st", sql.NVarChar(20), b.status ?? null)
      .input("ca", sql.NVarChar(50), str(b.carrier, 50))
      .input("tr", sql.NVarChar(100), str(b.tracking, 100))
      .input("no", sql.NVarChar(1000), str(b.notes, 1000))
      .query(`UPDATE dbo.orders SET
          status = COALESCE(@st, status),
          carrier = @ca, tracking = @tr, notes = @no,
          shipped_at = CASE WHEN @st = 'shipped' AND shipped_at IS NULL THEN SYSUTCDATETIME() ELSE shipped_at END
        WHERE id = @id`);
    return json({ ok: true }, 200, NO_STORE);
  }

  const p = new URL(req.url).searchParams;
  const status = STATUSES.includes(p.get("status")) ? p.get("status") : "";
  const q = (p.get("q") || "").trim().slice(0, 80);
  const r = pool.request().input("st", sql.NVarChar(20), status).input("q", sql.NVarChar(80), q);
  const { recordset } = await r.query(`SELECT TOP 300 o.id, o.order_number, o.status, o.email, o.customer_name, o.phone,
      o.ship_name, o.ship_line1, o.ship_line2, o.ship_city, o.ship_province, o.ship_postal, o.ship_country,
      o.subtotal, o.shipping, o.tax, o.total, o.currency, o.carrier, o.tracking, o.notes, o.payment_intent, o.created_at, o.shipped_at,
      (SELECT i.part_number AS part, i.name, i.pack_size AS pack, i.quantity AS qty, i.unit_price AS unit, i.line_total AS total
         FROM dbo.order_items i WHERE i.order_id = o.id FOR JSON PATH) AS items
    FROM dbo.orders o
    WHERE (@st = '' OR o.status = @st)
      AND (@q = '' OR o.order_number = @q OR o.email LIKE '%' + @q + '%' OR o.customer_name LIKE '%' + @q + '%' OR o.ship_name LIKE '%' + @q + '%')
    ORDER BY o.created_at DESC`);
  const orders = recordset.map((o) => ({ ...o, items: o.items ? JSON.parse(o.items) : [] }));
  const counts = (await pool.request().query("SELECT status, COUNT(*) AS n FROM dbo.orders GROUP BY status")).recordset;
  return json({ orders, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) }, 200, NO_STORE);
};
