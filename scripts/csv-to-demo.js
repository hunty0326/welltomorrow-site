// Build public/demo-data.json from a catalog CSV. The site uses this file only when the
// database API can't be reached (e.g. previewing before Azure is set up), and shows a
// "demo data" notice when it does.
// Usage: node scripts/csv-to-demo.js db/sample-catalog.csv > public/demo-data.json
const { loadCatalog } = require("./csv");
// (descriptions, bullets and galleries live on the generated product pages, not here)

const { filters, models, links } = loadCatalog(process.argv[2] || "db/sample-catalog.csv");
const n = (v) => (v === "" || isNaN(Number(v)) ? null : Number(v));
const out = [...filters.values()].map((f) => ({
  partNumber: f.part, type: f.type, brand: f.brand, name: f.name,
  price: n(f.price), salePrice: n(f.sale),
  packs: f.packs.split("|").map((x) => x.split(":")).filter(([a, b]) => a && b).map(([a, b]) => ({ size: +a, price: +b })),
  inStock: f.inStock, popular: f.popular, sortOrder: f.sort,
  productUrl: f.url || null, imageUrl: f.image || null, slug: f.slug || null, extPrice: n(f.extPrice),
  aliases: [...f.aliases],
  models: links.filter(([, p]) => p === f.part).map(([m]) => ({ brand: models.get(m), model: m })),
}));
console.log(JSON.stringify(out, null, 1));
