// Load (or update) your catalog in Azure SQL straight from a CSV. Safe to re-run: existing
// rows are updated, new ones added, nothing is deleted.
// Usage:  node scripts/import-csv.js my-catalog.csv
// Needs a .env (or environment) with AZURE_SQL_SERVER, AZURE_SQL_DATABASE and a login that can write:
// AZURE_SQL_WRITE_USER / AZURE_SQL_WRITE_PASSWORD. Your computer's IP must be allowed in the Azure SQL firewall.
const fs = require("fs");
const path = require("path");
const sql = require("mssql");
const { loadCatalog } = require("./csv");
const money = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));

// minimal .env loader
const envFile = path.join(__dirname, "..", ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

(async () => {
  const file = process.argv[2];
  if (!file) { console.error("Usage: node scripts/import-csv.js catalog.csv"); process.exit(1); }
  const { filters, models, links, problems, rowCount } = loadCatalog(file);
  problems.forEach((p) => console.warn("warning:", p));
  console.log(`${rowCount} rows -> ${filters.size} filters, ${models.size} fridge models, ${links.length} links`);

  const pool = await sql.connect({
    server: process.env.AZURE_SQL_SERVER,
    database: process.env.AZURE_SQL_DATABASE,
    user: process.env.AZURE_SQL_WRITE_USER || process.env.AZURE_SQL_USER,
    password: process.env.AZURE_SQL_WRITE_PASSWORD || process.env.AZURE_SQL_PASSWORD,
    options: { encrypt: true },
    requestTimeout: 60000,
  });
  const tx = new sql.Transaction(pool);
  await tx.begin();
  const r = () => new sql.Request(tx);
  const N = sql.NVarChar;
  try {
    const filterIds = new Map();
    for (const f of filters.values()) {
      const res = await r()
        .input("p", N(64), f.part).input("t", N(16), f.type).input("b", N(64), f.brand || null)
        .input("n", N(200), f.name || null).input("u", N(500), f.url || null).input("i", N(500), f.image || null)
        .input("pr", sql.Decimal(10, 2), money(f.price)).input("sp", sql.Decimal(10, 2), money(f.sale))
        .input("pk", N(200), f.packs || null).input("st", sql.Bit, f.inStock ? 1 : 0)
        .input("po", sql.Bit, f.popular ? 1 : 0).input("so", sql.Int, f.sort)
        .query(`MERGE dbo.filters AS t USING (SELECT @p AS part_number) s ON t.part_number = s.part_number
                WHEN MATCHED THEN UPDATE SET filter_type=@t, brand=@b, name=@n, price=@pr, sale_price=@sp, packs=@pk,
                  in_stock=@st, popular=@po, sort_order=@so, product_url=@u, image_url=@i
                WHEN NOT MATCHED THEN INSERT (part_number, filter_type, brand, name, price, sale_price, packs, in_stock,
                  popular, sort_order, product_url, image_url)
                  VALUES (@p, @t, @b, @n, @pr, @sp, @pk, @st, @po, @so, @u, @i)
                OUTPUT inserted.id;`);
      const id = res.recordset[0].id;
      filterIds.set(f.part, id);
      for (const a of f.aliases) {
        await r().input("f", sql.Int, id).input("a", N(64), a).query(
          `IF NOT EXISTS (SELECT 1 FROM dbo.filter_aliases WHERE filter_id=@f AND alias=@a)
             INSERT INTO dbo.filter_aliases (filter_id, alias) VALUES (@f, @a);`);
      }
    }
    const modelIds = new Map();
    for (const [m, b] of models) {
      const res = await r().input("m", N(64), m).input("b", N(64), b || null).query(
        `MERGE dbo.fridge_models AS t USING (SELECT @m AS model_number) s ON t.model_number = s.model_number
         WHEN MATCHED THEN UPDATE SET brand = COALESCE(@b, t.brand)
         WHEN NOT MATCHED THEN INSERT (brand, model_number) VALUES (@b, @m)
         OUTPUT inserted.id;`);
      modelIds.set(m, res.recordset[0].id);
    }
    for (const [m, p] of links) {
      await r().input("m", sql.Int, modelIds.get(m)).input("f", sql.Int, filterIds.get(p)).query(
        `IF NOT EXISTS (SELECT 1 FROM dbo.model_filters WHERE model_id=@m AND filter_id=@f)
           INSERT INTO dbo.model_filters (model_id, filter_id) VALUES (@m, @f);`);
    }
    await tx.commit();
    console.log("Import complete.");
  } catch (e) {
    await tx.rollback();
    console.error("Import failed, nothing was changed:", e.message);
    process.exitCode = 1;
  } finally {
    await pool.close();
  }
})();
