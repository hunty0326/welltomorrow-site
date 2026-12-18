// GET /api/brands -> ["Frigidaire","GE","KitchenAid","LG",...] for the brand dropdown
import { getPool, json } from "../lib/db.mjs";

export default async () => {
  try {
    const pool = await getPool();
    const r = await pool.request().query(
      `SELECT m.brand FROM dbo.fridge_models m JOIN dbo.model_filters mf ON mf.model_id = m.id
         JOIN dbo.filters f ON f.id = mf.filter_id AND f.filter_type <> 'other'
       WHERE m.brand IS NOT NULL AND m.brand <> ''
       UNION SELECT brand FROM dbo.filters WHERE filter_type <> 'other' AND brand IS NOT NULL AND brand <> ''
       ORDER BY 1`
    );
    return json(r.recordset.map((x) => x.brand), 200, { "cache-control": "public, max-age=3600" });
  } catch (err) {
    console.error("brands failed:", err);
    return json({ error: "unavailable" }, 503);
  }
};
