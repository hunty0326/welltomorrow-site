// Tiny CSV reader (handles quoted fields, commas and newlines inside quotes).
// Required columns: filter_part_number, fridge_brand, fridge_model
// Optional: slug, description, bullets ("a||b"), gallery ("url|url"), upc, ext_price (Amazon CAD price),
//           filter_type (water|air|combo), filter_brand, filter_name, aliases ("A|B|C"), price, sale_price,
//           packs ("1:44.99|2:84.99"), in_stock (1/0), popular (1/0), sort_order, product_url, image_url
// One row per fridge-model / filter pair. aliases are separated by "|".
const fs = require("fs");

function parseCsv(text) {
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  const head = rows.shift().map((h) => h.trim().toLowerCase().replace(/^\ufeff/, ""));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || "").trim()])));
}

// Group the flat rows into { filters: Map(part -> {...}), models: Map(model -> brand), links: [[model, part]] }
function loadCatalog(file) {
  const rows = parseCsv(fs.readFileSync(file, "utf8"));
  const filters = new Map(), models = new Map(), links = new Set();
  const problems = [];
  rows.forEach((r, i) => {
    const part = r.filter_part_number;
    if (!part) { problems.push(`row ${i + 2}: missing filter_part_number`); return; }
    const type = (r.filter_type || "water").toLowerCase();
    if (!["water", "air", "combo", "other"].includes(type)) problems.push(`row ${i + 2}: filter_type "${type}" should be water, air, combo or other`);
    const f = filters.get(part) || { part, type, brand: "", name: "", price: "", sale: "", packs: "", inStock: true,
      popular: false, sort: 100, url: "", image: "", aliases: new Set(),
      slug: "", description: "", bullets: [], gallery: [], upc: "", extPrice: "" };
    if (!filters.has(part)) {
      f.inStock = !/^(0|no|false|n)$/i.test(r.in_stock || "1");
      f.popular = /^(1|yes|true|y)$/i.test(r.popular || "0");
      f.sort = Number.isFinite(Number(r.sort_order)) && r.sort_order !== undefined && r.sort_order !== "" ? Number(r.sort_order) : 100;
    }
    f.brand ||= r.filter_brand || ""; f.name ||= r.filter_name || "";
    f.price ||= r.price || ""; f.sale ||= r.sale_price || ""; f.packs ||= r.packs || "";
    f.url ||= r.product_url || ""; f.image ||= r.image_url || "";
    f.slug ||= r.slug || ""; f.description ||= r.description || ""; f.upc ||= r.upc || ""; f.extPrice ||= r.ext_price || "";
    if (!f.bullets.length && r.bullets) f.bullets = r.bullets.split("||").map((b) => b.trim()).filter(Boolean);
    if (!f.gallery.length && r.gallery) f.gallery = r.gallery.split("|").map((g) => g.trim()).filter(Boolean);
    (r.aliases || "").split("|").map((a) => a.trim()).filter((a) => a && a !== part).forEach((a) => f.aliases.add(a));
    filters.set(part, f);
    if (r.fridge_model) {
      if (!models.has(r.fridge_model)) models.set(r.fridge_model, r.fridge_brand || "");
      links.add(r.fridge_model + "\u0000" + part);
    }
  });
  return { filters, models, links: [...links].map((s) => s.split("\u0000")), problems, rowCount: rows.length };
}

module.exports = { parseCsv, loadCatalog };
