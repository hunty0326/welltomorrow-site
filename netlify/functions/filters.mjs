// GET /api/filters
//   ?q=LT700P        fridge model, filter part number or alias (start-of-number match, ignores dashes/spaces),
//                    or words in the brand / product name ("LG", "water filter")
//   &brand=LG        fridge brand or filter brand (hero dropdown)
//   &type=water      water | air | combo | other
//   &popular=1       only filters flagged popular
//   &part=LT700P     one exact filter (product page)
// Returns up to 100 filters with aliases and the fridge models each fits.
import { getPool, sql, normKey, json } from "../lib/db.mjs";

const TYPES = new Set(["water", "air", "combo", "other"]);
const MODEL_JOIN = "dbo.model_filters mf JOIN dbo.fridge_models m ON m.id = mf.model_id";

export default async (req) => {
  const p = new URL(req.url).searchParams;
  const raw = (p.get("q") || "").slice(0, 40);
  const key = normKey(raw);
  const part = (p.get("part") || "").slice(0, 64);
  const brand = (p.get("brand") || "").trim().slice(0, 64);
  const type = TYPES.has((p.get("type") || "").toLowerCase()) ? p.get("type").toLowerCase() : "";
  const popular = p.get("popular") === "1" ? 1 : 0;

  if (raw && key.length < 2) return json({ error: "Enter at least 2 characters of a model or part number." }, 400);
  // Words for brand / product-name search ("LG", "water filter", "sub-zero air")
  const words = raw.toLowerCase().split(/\s+/).map((w) => w.replace(/[^a-z0-9-]/g, "")).filter((w) => w.length >= 2).slice(0, 5);
  const likeEsc = (w) => w.replace(/[\[%_]/g, (c) => `[${c}]`);
  const textCond = words.length
    ? "(" + words.map((_, i) => `(f.name LIKE '%' + @w${i} + '%' OR f.brand LIKE @w${i} + '%')`).join(" AND ") + ")"
    : "1 = 0";

  try {
    const pool = await getPool();
    const req = pool.request();
    words.forEach((w, i) => req.input(`w${i}`, sql.NVarChar(64), likeEsc(w)));
    const hitsRes = await req
      .input("key", sql.NVarChar(64), key)
      .input("part", sql.NVarChar(64), part)
      .input("brand", sql.NVarChar(64), brand)
      .input("type", sql.NVarChar(16), type)
      .input("popular", sql.Bit, popular)
      .query(`
        SELECT TOP 100 f.id,
          CASE
            WHEN @key = '' THEN NULL
            WHEN f.part_key = @key THEN 'part'
            WHEN EXISTS (SELECT 1 FROM dbo.filter_aliases a WHERE a.filter_id = f.id AND a.alias_key = @key) THEN 'alias'
            WHEN EXISTS (SELECT 1 FROM ${MODEL_JOIN} WHERE mf.filter_id = f.id AND m.model_key = @key) THEN 'model'
            WHEN f.part_key LIKE @key + '%'
              OR EXISTS (SELECT 1 FROM dbo.filter_aliases a WHERE a.filter_id = f.id AND a.alias_key LIKE @key + '%') THEN 'part-partial'
            WHEN EXISTS (SELECT 1 FROM ${MODEL_JOIN} WHERE mf.filter_id = f.id AND m.model_key LIKE @key + '%') THEN 'model-partial'
            ELSE 'text'
          END AS match_kind
        FROM dbo.filters f
        WHERE (@part = '' OR f.part_number = @part)
          AND (@key = ''
               OR f.part_key LIKE @key + '%'
               OR EXISTS (SELECT 1 FROM dbo.filter_aliases a WHERE a.filter_id = f.id AND a.alias_key LIKE @key + '%')
               OR EXISTS (SELECT 1 FROM ${MODEL_JOIN} WHERE mf.filter_id = f.id AND m.model_key LIKE @key + '%')
               OR ${textCond})
          AND (@brand = '' OR f.brand = @brand
               OR EXISTS (SELECT 1 FROM ${MODEL_JOIN} WHERE mf.filter_id = f.id AND m.brand = @brand))
          AND (@type = '' OR f.filter_type = @type)
          AND (@popular = 0 OR f.popular = 1)
        ORDER BY
          CASE WHEN @key <> '' AND f.part_key = @key THEN 0 ELSE 1 END,
          CASE WHEN @key <> '' AND EXISTS (SELECT 1 FROM ${MODEL_JOIN} WHERE mf.filter_id = f.id AND m.model_key = @key) THEN 0 ELSE 1 END,
          CASE WHEN @key <> '' AND (f.part_key LIKE @key + '%' OR EXISTS (SELECT 1 FROM dbo.filter_aliases a WHERE a.filter_id = f.id AND a.alias_key LIKE @key + '%')) THEN 0 ELSE 1 END,
          CASE WHEN f.filter_type = 'other' THEN 1 ELSE 0 END,
          f.sort_order, f.popular DESC, f.part_number`);

    const hits = hitsRes.recordset;
    if (!hits.length) return json({ query: raw, results: [] }, 200, cache());

    const ids = JSON.stringify(hits.map((h) => h.id));
    const rq = () => pool.request().input("ids", sql.NVarChar(sql.MAX), ids);
    const IN = "(SELECT CAST(value AS INT) FROM OPENJSON(@ids))";
    const [filters, aliases, models] = await Promise.all([
      rq().query(`SELECT id, part_number, filter_type, brand, name, price, sale_price, packs, in_stock, popular,
                         sort_order, product_url, image_url, slug, ext_price FROM dbo.filters WHERE id IN ${IN}`),
      rq().query(`SELECT filter_id, alias FROM dbo.filter_aliases WHERE filter_id IN ${IN} ORDER BY alias`),
      rq().query(`SELECT mf.filter_id, m.brand, m.model_number, m.model_key FROM ${MODEL_JOIN}
                  WHERE mf.filter_id IN ${IN} ORDER BY m.brand, m.model_number`),
    ]);

    const byId = new Map(filters.recordset.map((f) => [f.id, f]));
    const results = hits.filter((h) => byId.has(h.id)).map((h) => {
      const f = byId.get(h.id);
      const fm = models.recordset.filter((m) => m.filter_id === f.id);
      return {
        partNumber: f.part_number,
        type: f.filter_type,
        brand: f.brand,
        name: f.name,
        price: num(f.price),
        salePrice: num(f.sale_price),
        packs: parsePacks(f.packs),
        inStock: !!f.in_stock,
        popular: !!f.popular,
        sortOrder: f.sort_order,
        productUrl: f.product_url,
        imageUrl: f.image_url,
        slug: f.slug,
        extPrice: num(f.ext_price),
        matchKind: h.match_kind,
        aliases: aliases.recordset.filter((a) => a.filter_id === f.id).map((a) => a.alias),
        models: fm.map((m) => ({ brand: m.brand, model: m.model_number })),
        matchedModels: key ? fm.filter((m) => m.model_key.startsWith(key)).map((m) => m.model_number) : [],
      };
    });
    return json({ query: raw, results }, 200, cache());
  } catch (err) {
    console.error("filters query failed:", err);
    return json({ error: "Search is temporarily unavailable. Please try again." }, 503);
  }
};

const num = (v) => (v == null ? null : Number(v));
const parsePacks = (s) =>
  String(s || "").split("|").map((x) => x.split(":")).filter(([n, pr]) => n && pr && !isNaN(n) && !isNaN(pr))
    .map(([n, pr]) => ({ size: Number(n), price: Number(pr) }));
const cache = () => ({ "cache-control": "public, max-age=300" });
