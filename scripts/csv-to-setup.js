// One-shot setup script for the Azure Query editor: creates the tables (if missing) and loads the
// whole catalog from one JSON block. Safe to re-run: it updates existing rows and adds new ones.
// Usage: node scripts/csv-to-setup.js db/catalog.csv > db/setup-all.sql
const fs = require("fs");
const path = require("path");
const { loadCatalog } = require("./csv");
const { filters, models, links } = loadCatalog(process.argv[2] || "db/catalog.csv");
const n = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));
const data = [...filters.values()].map((f) => ({
  p: f.part, t: f.type, b: f.brand || null, n: f.name || null, pr: n(f.price), sp: n(f.sale), pk: f.packs || null,
  st: f.inStock ? 1 : 0, po: f.popular ? 1 : 0, so: f.sort, u: f.url || null, i: f.image || null, a: [...f.aliases].join("|"),
  s: f.slug || null, x: n(f.extPrice),
}));
const mdata = [...models].map(([m, b]) => ({ m, b: b || null }));
const ldata = links.map(([m, p]) => ({ m, p }));
const q = (o) => "N'" + JSON.stringify(o).replace(/'/g, "''") + "'";
let schema = fs.readFileSync(path.join(__dirname, "..", "db", "schema.sql"), "utf8")
  .split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
// make table creation idempotent
schema = schema.replace(/CREATE TABLE (dbo\.\w+) \(/g, (m, t) => `IF OBJECT_ID('${t}') IS NULL CREATE TABLE ${t} (`)
  .replace(/CREATE INDEX (\w+) ON (dbo\.\w+)\(([^)]+)\);/g, (m, ix, t, c) =>
    `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '${ix}') EXEC('CREATE INDEX ${ix} ON ${t}(${c})');`);
const upgrade = `IF COL_LENGTH('dbo.filters', 'slug') IS NULL ALTER TABLE dbo.filters ADD slug NVARCHAR(120) NULL;
IF COL_LENGTH('dbo.filters', 'ext_price') IS NULL ALTER TABLE dbo.filters ADD ext_price DECIMAL(10,2) NULL;
IF DATABASE_PRINCIPAL_ID('filter_site_reader') IS NOT NULL
BEGIN
  GRANT INSERT, UPDATE ON dbo.orders TO filter_site_reader;
  GRANT INSERT ON dbo.order_items TO filter_site_reader;
END`;
const out = `-- WellTomorrow filter finder: tables + catalog (${data.length} products). Generated from catalog.csv.
-- Part 1 creates or upgrades the tables. Part 2 loads the catalog. Safe to re-run.
SET NOCOUNT ON;
${schema.trim()}
${upgrade}
GO
-- Part 2
SET NOCOUNT ON;

DECLARE @f NVARCHAR(MAX) = ${q(data)};
DECLARE @m NVARCHAR(MAX) = ${q(mdata)};
DECLARE @l NVARCHAR(MAX) = ${q(ldata)};

MERGE dbo.filters AS t
USING (SELECT * FROM OPENJSON(@f) WITH (p NVARCHAR(64), t NVARCHAR(16), b NVARCHAR(64), n NVARCHAR(200), pr DECIMAL(10,2),
  sp DECIMAL(10,2), pk NVARCHAR(200), st BIT, po BIT, so INT, u NVARCHAR(500), i NVARCHAR(500), s NVARCHAR(120), x DECIMAL(10,2))) AS s
ON t.part_number = s.p
WHEN MATCHED THEN UPDATE SET filter_type=s.t, brand=s.b, name=s.n, price=s.pr, sale_price=s.sp, packs=s.pk,
  in_stock=s.st, popular=s.po, sort_order=s.so, product_url=s.u, image_url=s.i, slug=s.s, ext_price=s.x
WHEN NOT MATCHED THEN INSERT (part_number, filter_type, brand, name, price, sale_price, packs, in_stock, popular, sort_order, product_url, image_url, slug, ext_price)
  VALUES (s.p, s.t, s.b, s.n, s.pr, s.sp, s.pk, s.st, s.po, s.so, s.u, s.i, s.s, s.x);

INSERT INTO dbo.filter_aliases (filter_id, alias)
SELECT DISTINCT f.id, LTRIM(RTRIM(x.value))
FROM OPENJSON(@f) WITH (p NVARCHAR(64), a NVARCHAR(1000)) j
JOIN dbo.filters f ON f.part_number = j.p
CROSS APPLY STRING_SPLIT(j.a, '|') x
WHERE LTRIM(RTRIM(x.value)) <> ''
  AND NOT EXISTS (SELECT 1 FROM dbo.filter_aliases z WHERE z.filter_id = f.id AND z.alias = LTRIM(RTRIM(x.value)));

INSERT INTO dbo.fridge_models (brand, model_number)
SELECT j.b, j.m FROM OPENJSON(@m) WITH (m NVARCHAR(64), b NVARCHAR(64)) j
WHERE NOT EXISTS (SELECT 1 FROM dbo.fridge_models z WHERE z.model_number = j.m);

INSERT INTO dbo.model_filters (model_id, filter_id)
SELECT DISTINCT mo.id, f.id FROM OPENJSON(@l) WITH (m NVARCHAR(64), p NVARCHAR(64)) j
JOIN dbo.fridge_models mo ON mo.model_number = j.m JOIN dbo.filters f ON f.part_number = j.p
WHERE NOT EXISTS (SELECT 1 FROM dbo.model_filters z WHERE z.model_id = mo.id AND z.filter_id = f.id);

SELECT (SELECT COUNT(*) FROM dbo.filters) AS filters, (SELECT COUNT(*) FROM dbo.filter_aliases) AS aliases,
       (SELECT COUNT(*) FROM dbo.fridge_models) AS fridge_models;
`;
process.stdout.write(out);
