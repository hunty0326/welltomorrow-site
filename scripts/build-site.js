// Builds the search-engine-friendly static pages from db/catalog.csv:
//   /p/<slug>.html            one page per product (title, description, photos, JSON-LD Product)
//   /c/<category>.html        water, air, combo, more products, sale, best sellers
//   /brand/<brand>.html       one page per brand
//   sitemap.xml, robots.txt, demo-data.json, and the static header/footer/SEO tags in index.html + filters.html
// Netlify runs this on every deploy (see netlify.toml). Run locally with: node scripts/build-site.js
const fs = require("fs");
const path = require("path");
const { loadCatalog } = require("./csv");
const WT = require("../public/layout.js");
const { STORE, TYPES, esc, slugify, money, onSale, isAmazon, sellable, productHref, brandHref, typeHref, cardHTML, placeholderPic } = WT;

const ROOT = path.join(__dirname, "..");
const PUB = path.join(ROOT, "public");
const SITE = (process.env.SITE_URL || process.env.URL || "https://welltomorrow.netlify.app").replace(/\/$/, "");
const TODAY = new Date().toISOString().slice(0, 10);

// ---------- Load catalog ----------
const { filters, models, links } = loadCatalog(path.join(ROOT, "db", "catalog.csv"));
const n = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));
const items = [...filters.values()].map((f) => ({
  partNumber: f.part, type: f.type, brand: f.brand, name: f.name || f.part,
  price: n(f.price), salePrice: n(f.sale),
  packs: f.packs.split("|").map((x) => x.split(":")).filter(([a, b]) => a && b).map(([a, b]) => ({ size: +a, price: +b })),
  inStock: f.inStock, popular: f.popular, sortOrder: f.sort, productUrl: f.url || null, imageUrl: f.image || null,
  slug: f.slug || slugify(f.name || f.part), description: f.description, bullets: f.bullets, gallery: f.gallery.length ? f.gallery : f.image ? [f.image] : [],
  upc: f.upc, extPrice: n(f.extPrice), aliases: [...f.aliases],
  models: links.filter(([, p]) => p === f.part).map(([m]) => ({ brand: models.get(m), model: m })),
}));
const byFeatured = (a, b) => a.sortOrder - b.sortOrder || b.popular - a.popular || a.name.localeCompare(b.name);
const brands = [...new Set(items.filter((f) => f.type !== "other" && f.brand).map((f) => f.brand))].sort();

// ---------- Shared page pieces ----------
const abs = (u) => (u && u.startsWith("/") && !u.startsWith("//") ? SITE + u : u);
const clip = (s, len = 155) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length <= len ? s : s.slice(0, s.lastIndexOf(" ", len - 1)) + "…"; };
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;
const FONTS = `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&family=Poppins:wght@600;700;800&display=swap" rel="stylesheet">`;

// Google tag: Analytics G-LXFJCXX4VE always on; Ads and Search Console, switched on by Netlify environment variables:
//   GOOGLE_TAG_ID              e.g. AW-123456789 or G-ABC123 (more than one: comma separated)
//   GOOGLE_ADS_PURCHASE        e.g. AW-123456789/AbCdEfGh  (the purchase conversion's "send to")
//   GOOGLE_SITE_VERIFICATION   Search Console HTML-tag code (not needed if verified by DNS)
const GTAG_IDS = [...new Set([process.env.GOOGLE_TAG_ID, "G-LXFJCXX4VE"].filter(Boolean).join(",").split(",").map((x) => x.trim()).filter((x) => /^(AW|G|GT)-[A-Z0-9-]+$/i.test(x)))];
const ADS_PURCHASE = /^AW-\d+\/[\w-]+$/.test(process.env.GOOGLE_ADS_PURCHASE || "") ? process.env.GOOGLE_ADS_PURCHASE : "";
const SITE_VERIFY = /^[\w-]{10,100}$/.test(process.env.GOOGLE_SITE_VERIFICATION || "") ? process.env.GOOGLE_SITE_VERIFICATION : "";
const GTAG = (GTAG_IDS.length ? `
<script async src="https://www.googletagmanager.com/gtag/js?id=${GTAG_IDS[0]}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag("js",new Date());${GTAG_IDS.map((id) => `gtag("config",${JSON.stringify(id)});`).join("")}window.WT_ADS=${JSON.stringify({ purchase: ADS_PURCHASE })};</script>` : "")
  + (SITE_VERIFY ? `\n<meta name="google-site-verification" content="${SITE_VERIFY}">` : "");

// Shipping and returns for Google merchant listings (must match /shipping.html and /returns.html)
const SHIPPING_LD = (rate) => ({ "@type": "OfferShippingDetails",
  shippingRate: { "@type": "MonetaryAmount", value: rate.toFixed(2), currency: STORE.currency },
  shippingDestination: { "@type": "DefinedRegion", addressCountry: "CA" },
  deliveryTime: { "@type": "ShippingDeliveryTime",
    handlingTime: { "@type": "QuantitativeValue", minValue: 0, maxValue: 1, unitCode: "DAY" },
    transitTime: { "@type": "QuantitativeValue", minValue: 2, maxValue: 5, unitCode: "DAY" } } });
const RETURN_LD = { "@type": "MerchantReturnPolicy", applicableCountry: "CA",
  returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow", merchantReturnDays: 30,
  returnMethod: "https://schema.org/ReturnByMail", returnFees: "https://schema.org/ReturnFeesCustomerResponsibility",
  restockingFee: 20, merchantReturnLink: SITE + "/returns.html" };

function seoTags({ title, description, url, image, type = "website", robots }) {
  return `${GTAG}<link rel="canonical" href="${esc(SITE + url)}">
<meta property="og:site_name" content="${esc(STORE.name)}">
<meta property="og:type" content="${type}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(SITE + url)}">
<meta property="og:image" content="${esc(abs(image || "/img/og.png"))}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(abs(image || "/img/og.png"))}">${robots ? `\n<meta name="robots" content="${robots}">` : ""}`;
}

function page({ title, description, url, image, type, head = "", current = "", body, scripts = "", robots }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${seoTags({ title, description, url, image, type, robots })}
${FONTS}
<link rel="icon" href="/img/favicon.png">
<link rel="stylesheet" href="/styles.css">
${head}
</head>
<body>
<header id="site-head" class="site-head">${WT.headerHTML({ current })}</header>
${body}
<footer id="site-foot" class="site-foot">${WT.footerHTML(brands)}</footer>
<script src="/layout.js"></script>
<script src="/app.js"></script>
${scripts}
</body>
</html>
`;
}

const crumbs = (trail) => `<nav class="crumbs" aria-label="Breadcrumb">${trail.map(([label, href], i) =>
  i === trail.length - 1 ? `<span class="here">${esc(label)}</span>` : `<a href="${href}">${esc(label)}</a><span>/</span>`).join("")}</nav>`;
const crumbsLD = (trail) => ({ "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: trail.map(([name, href], i) => ({ "@type": "ListItem", position: i + 1, name, item: SITE + href })) });

// ---------- Product pages ----------
const PRODUCT_CSS = `<style>
  .prod { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 32px; margin-top: 18px; align-items: start; }
  .gallery .main { background: #fff; border: 1px solid var(--line); border-radius: var(--radius); aspect-ratio: 1; display: grid; place-items: center; padding: 28px; position: relative; }
  .gallery .main img, .gallery .main svg { max-height: 100%; width: auto; max-width: 100%; }
  .thumbs { display: flex; gap: 8px; margin-top: 10px; overflow-x: auto; padding-bottom: 4px; }
  .thumbs button { flex: 0 0 68px; height: 68px; border: 2px solid var(--line); border-radius: 8px; background: #fff; padding: 4px; cursor: pointer; }
  .thumbs button[aria-current="true"] { border-color: var(--teal); }
  .thumbs img { width: 100%; height: 100%; object-fit: contain; }
  .buy { display: grid; gap: 14px; }
  .buy h1 { font-size: clamp(24px, 3vw, 32px); line-height: 1.2; }
  .buy .meta { color: var(--muted); }
  .buy .price b { font-size: 30px; }
  .buy .chips .chip { min-height: 42px; padding: 0 18px; font-size: 15px; }
  .buy .btn { min-height: 52px; font-size: 17px; }
  .buy .lead { margin: 0; color: #2a3b4b; }
  .tags { display: flex; flex-wrap: wrap; gap: 6px; }
  .tag { background: var(--tile); border-radius: 6px; padding: 4px 10px; font-size: 14px; }
  .info { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 24px; margin-top: 32px; align-items: start; }
  .box { background: #fff; border: 1px solid var(--line); border-radius: var(--radius); padding: 24px; }
  .box h2 { font-size: 22px; margin-bottom: 12px; }
  .box ul.bul { margin: 0; padding-left: 20px; display: grid; gap: 8px; }
  .box p { margin: 0 0 10px; }
  .specs { width: 100%; border-collapse: collapse; font-size: 15px; }
  .specs th, .specs td { text-align: left; padding: 8px 4px; border-bottom: 1px solid var(--line); vertical-align: top; }
  .specs th { color: var(--muted); font-weight: 600; width: 40%; }
  .fit-head { display: flex; justify-content: space-between; gap: 16px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
  .models { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 170px), 1fr)); gap: 0 18px; margin: 0; padding: 0; list-style: none; }
  .models li { padding: 9px 2px; border-bottom: 1px solid var(--line); display: flex; justify-content: space-between; gap: 8px; }
  .models li span { color: var(--muted); font-size: 14px; }
  .models li.hit { background: #e3f6fb; font-weight: 600; padding-left: 8px; border-radius: 4px; }
  .related h2 { font-size: 24px; margin: 40px 0 16px; }
  @media (max-width: 860px) { .prod, .info { grid-template-columns: 1fr; } }
</style>`;

function productPage(f) {
  const typeInfo = TYPES[f.type] || TYPES.water;
  const url = productHref(f);
  const trail = [["Home", "/"], [typeInfo.name, typeHref(f.type)], [f.partNumber, url]];
  const packs = f.packs.length ? f.packs : f.price != null ? [{ size: 1, price: onSale(f) ? f.salePrice : f.price }] : [];
  const first = packs[0];
  const amazon = isAmazon(f);
  const fitsBrand = f.type === "other" ? "" : f.brand ? ` · for ${esc(f.brand)} refrigerators` : "";
  const desc = clip(`${f.name}. ${f.description}`, 158);
  const title = clip(`${f.name}`, 62).replace(/…$/, "").replace(/[\s,–\-(/]+$/, "") + ` | ${STORE.name}`;
  const gallery = f.gallery.length ? f.gallery : [];
  const sameAs = items.filter((x) => x !== f && (x.brand === f.brand || x.type === f.type) && x.type === f.type).sort(byFeatured)
    .sort((a, b) => (b.brand === f.brand) - (a.brand === f.brand)).slice(0, 4);

  // JSON-LD Product
  const offerPrice = first ? first.price : amazon ? f.extPrice : null;
  const shipRate = offerPrice != null && offerPrice >= STORE.freeShippingOver ? 0 : STORE.shippingFlat;
  const product = {
    "@context": "https://schema.org", "@type": "Product", name: f.name, sku: f.partNumber, mpn: f.partNumber,
    description: clip(f.description || f.name, 500), image: gallery.slice(0, 6).map(abs),
    brand: { "@type": "Brand", name: amazon || /compatible/i.test(f.name) ? STORE.name : f.brand || STORE.name },
    ...(f.upc ? { gtin12: f.upc.replace(/^0(?=\d{12}$)/, "") } : {}),
    ...(offerPrice != null ? { offers: {
      "@type": "Offer", url: amazon ? f.productUrl : SITE + url, priceCurrency: STORE.currency,
      ...(amazon ? {} : { shippingDetails: SHIPPING_LD(shipRate), hasMerchantReturnPolicy: RETURN_LD }),
      price: offerPrice.toFixed(2), availability: f.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition", seller: { "@type": "Organization", name: amazon ? "Amazon.ca" : STORE.name } } } : {}),
  };

  const specs = [
    ["Part number", f.partNumber], ["Type", typeInfo.short.replace(/s$/, "")], f.brand && ["For", f.type === "other" ? f.brand : `${f.brand} refrigerators`],
    f.aliases.length && ["Also replaces", f.aliases.join(", ")], packs.length > 1 && ["Pack options", packs.map((p) => `${p.size} pack`).join(", ")],
    f.upc && ["UPC", f.upc], amazon ? ["Sold on", "Amazon.ca"] : ["Sold by", STORE.name], !amazon && ["Ships to", "Canada"],
  ].filter(Boolean);

  const body = `<main class="wrap">
  ${crumbs(trail)}
  <div class="prod">
    <div class="gallery">
      <div class="main">${gallery[0] ? `<img id="mainImg" src="${esc(gallery[0])}" alt="${esc(f.name)}" width="600" height="600">` : placeholderPic(f.type)}
        ${onSale(f) ? '<span class="badge">Sale</span>' : ""}</div>
      ${gallery.length > 1 ? `<div class="thumbs" role="group" aria-label="Product photos">${gallery.map((g, i) =>
        `<button type="button" data-src="${esc(g)}" aria-label="Photo ${i + 1}" aria-current="${i === 0}"><img src="${esc(g)}" alt="" loading="lazy" width="68" height="68"></button>`).join("")}</div>` : ""}
    </div>
    <div class="buy">
      <h1>${esc(f.name)}</h1>
      <div class="meta">Part # <b>${esc(f.partNumber)}</b>${fitsBrand}</div>
      <div class="price">${WT.priceHTML(f, first)}</div>
      ${packs.length > 1 ? `<div class="chips" role="group" aria-label="Pack size">${packs.map((p, i) =>
        `<button type="button" class="chip" data-pack="${p.size}" data-price="${p.price}" aria-pressed="${i === 0}">${p.size} Pack</button>`).join("")}</div>` : ""}
      <div class="stock${f.inStock ? "" : " out"}">${f.inStock ? "In stock, ready to ship" : "Out of stock"}</div>
      ${amazon ? `<a class="btn" href="${esc(f.productUrl)}" rel="nofollow noopener">Buy on Amazon.ca</a>`
        : sellable(f) ? `<div class="buy-row">${f.inStock ? `<div class="qty" role="group" aria-label="Quantity">
            <button type="button" data-step="-1" aria-label="One fewer">−</button><input type="number" min="1" max="20" value="1" inputmode="numeric" aria-label="Quantity">
            <button type="button" data-step="1" aria-label="One more">+</button></div>` : ""}${WT.buyButton(f, packs)}</div>
          <p class="ship-note"><span>Ships within Canada</span><span>Free shipping over ${money(STORE.freeShippingOver).replace(/\.00$/, "")}</span><span>Secure checkout</span></p>`
        : `<a class="btn" href="#contact">Contact us to order</a>`}
      ${f.description ? `<p class="lead">${esc(clip(f.description, 320))}</p>` : ""}
      ${f.aliases.length ? `<div><h2 style="font-family:var(--body);font-size:15px;margin-bottom:8px">Also replaces</h2>
        <div class="tags">${f.aliases.map((a) => `<span class="tag">${esc(a)}</span>`).join("")}</div></div>` : ""}
      <p class="stock">Not sure it fits? <a class="link" href="#" data-help>Find your model or part number</a>.</p>
    </div>
  </div>

  <div class="info">
    <section class="box" aria-labelledby="aboutTitle">
      <h2 id="aboutTitle">About this ${esc(typeInfo.short.replace(/s$/, "").toLowerCase())}</h2>
      ${f.bullets.length ? `<ul class="bul">${f.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}
      ${f.description ? `<p style="margin-top:${f.bullets.length ? 14 : 0}px">${esc(f.description)}</p>` : ""}
    </section>
    <section class="box" aria-labelledby="specTitle">
      <h2 id="specTitle">Details</h2>
      <table class="specs">${specs.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>
    </section>
  </div>

  ${f.models.length ? `<section class="box" style="margin-top:24px" aria-labelledby="fitTitle">
    <div class="fit-head"><h2 id="fitTitle">Fits these models</h2>
      <input class="field" id="mq" placeholder="Check your model number" autocomplete="off" aria-label="Check your model number" style="max-width:300px"></div>
    <p class="stock" id="mMsg" aria-live="polite">${f.models.length} compatible model${f.models.length === 1 ? "" : "s"}</p>
    <ul class="models" id="models">${f.models.map((m) => `<li data-k="${esc(WT.normKey(m.model))}">${esc(m.model)}<span>${esc(m.brand || "")}</span></li>`).join("")}</ul>
  </section>` : ""}

  ${sameAs.length ? `<section class="related"><h2>You might also need</h2><div class="grid">${sameAs.map(cardHTML).join("")}</div></section>` : ""}
</main>`;

  const scripts = `<script>
{
  const main = document.getElementById("mainImg");
  document.querySelectorAll(".thumbs button").forEach((b) => b.addEventListener("click", () => {
    if (main) main.src = b.dataset.src;
    document.querySelectorAll(".thumbs button").forEach((x) => x.setAttribute("aria-current", String(x === b)));
  }));
  const mq = document.getElementById("mq");
  if (mq) mq.addEventListener("input", () => {
    const k = WT.normKey(mq.value), lis = [...document.querySelectorAll("#models li")];
    let shown = 0, exact = false;
    lis.forEach((li) => { const ok = !k || li.dataset.k.startsWith(k); li.hidden = !ok; shown += ok; const ex = k && li.dataset.k === k; li.classList.toggle("hit", !!ex); exact ||= ex; });
    document.getElementById("mMsg").textContent = !k ? lis.length + " compatible models" : exact ? "Good news: this filter fits that model."
      : shown ? shown + " models start with that" : "That model isn't on our list for this filter. Search it at the top to see what fits.";
  });
}
</script>`;
  return page({ title, description: desc, url, image: gallery[0], type: "product", current: f.type,
    head: PRODUCT_CSS + "\n" + (product.offers ? ld(product) + "\n" : "") + ld(crumbsLD(trail)), body, scripts });
}

// ---------- Listing pages (category / brand) ----------
const LIST_CSS = `<style>
  .page-title { font-size: clamp(30px, 4vw, 40px); margin-top: 14px; }
  .intro { color: var(--muted); max-width: 70ch; margin: 12px 0 0; }
  .list-bar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin: 22px 0 14px; }
  .list-bar .count { color: var(--muted); }
  .pills { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 18px; }
  .pills a { border: 1.5px solid var(--line); border-radius: 999px; padding: 7px 14px; text-decoration: none; font-size: 14px; background: #fff; }
  .pills a:hover { border-color: var(--teal); }
  .seo-text { margin-top: 40px; max-width: 80ch; color: #2a3b4b; }
  .seo-text h2 { font-size: 22px; margin-bottom: 8px; }
</style>`;

function listPage({ url, h1, intro, list, current = "", trail, about = "", pills = "", searchLink }) {
  const title = `${h1} | ${STORE.name}`;
  const itemList = { "@context": "https://schema.org", "@type": "ItemList", name: h1,
    itemListElement: list.map((f, i) => ({ "@type": "ListItem", position: i + 1, url: SITE + productHref(f), name: f.name })) };
  const body = `<main class="wrap">
  ${crumbs(trail)}
  <h1 class="page-title">${esc(h1)}</h1>
  <p class="intro">${esc(intro)}</p>
  ${pills}
  <div class="list-bar"><span class="count">${list.length} product${list.length === 1 ? "" : "s"}</span>
    ${searchLink ? `<a class="link" href="${searchLink}">Filter and sort these results</a>` : ""}</div>
  <div class="grid">${list.map(cardHTML).join("") || '<div class="empty">Nothing here right now.</div>'}</div>
  ${about ? `<section class="seo-text">${about}</section>` : ""}
</main>`;
  return page({ title, description: clip(`${intro} ${list.length} products from ${STORE.name}.`), url,
    image: list.find((f) => f.imageUrl)?.imageUrl, current, head: LIST_CSS + "\n" + ld(itemList) + "\n" + ld(crumbsLD(trail)), body });
}

const brandPills = (list) => {
  const bs = [...new Set(list.map((f) => f.brand).filter(Boolean))].sort();
  return bs.length > 1 ? `<div class="pills">${bs.map((b) => `<a href="${brandHref(b)}">${esc(b)}</a>`).join("")}</div>` : "";
};

// ---------- Write everything ----------
function write(rel, html) {
  const p = path.join(PUB, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, html);
}
for (const dir of ["p", "c", "brand"]) fs.rmSync(path.join(PUB, dir), { recursive: true, force: true });

const urls = [["/", "1.0"]];
for (const f of items) { write(productHref(f).slice(1), productPage(f)); urls.push([productHref(f), "0.8"]); }

for (const [t, info] of Object.entries(TYPES)) {
  const list = items.filter((f) => f.type === t).sort(byFeatured);
  const url = typeHref(t);
  write(url.slice(1), listPage({ url, h1: info.name, intro: info.intro, list, current: t, trail: [["Home", "/"], [info.name, url]],
    pills: brandPills(list), searchLink: `/filters.html?type=${t}`,
    about: t === "water" ? `<h2>How often should you change a refrigerator water filter?</h2><p>Most refrigerator water filters are rated for about six months or a set number of gallons, whichever comes first. Change it sooner if the water flow slows down or the water starts to taste or smell off. Search your fridge model or the number printed on your old filter to find the right replacement.</p>`
      : t === "air" ? `<h2>Why replace your refrigerator air filter?</h2><p>A refrigerator air filter uses activated carbon to absorb food odors so smells don't spread between foods. Most are changed every six months, often at the same time as the water filter.</p>` : "" }));
  urls.push([url, "0.9"]);
}
const saleList = items.filter(onSale).sort((a, b) => (1 - b.salePrice / b.price) - (1 - a.salePrice / a.price));
write("c/sale.html", listPage({ url: "/c/sale.html", h1: "Refrigerator Filters on Sale", intro: "Water and air filters that are on sale right now.",
  list: saleList, current: "sale", trail: [["Home", "/"], ["Sale", "/c/sale.html"]], pills: brandPills(saleList), searchLink: "/filters.html?sale=1" }));
const best = items.filter((f) => f.popular).sort(byFeatured);
write("c/best-sellers.html", listPage({ url: "/c/best-sellers.html", h1: "Best-Selling Refrigerator Filters", intro: "The replacement filters our customers reorder most.",
  list: best, trail: [["Home", "/"], ["Best sellers", "/c/best-sellers.html"]], searchLink: "/filters.html?popular=1" }));
urls.push(["/c/sale.html", "0.8"], ["/c/best-sellers.html", "0.8"]);

for (const b of brands) {
  const list = items.filter((f) => f.type !== "other" && (f.brand === b || f.models.some((m) => m.brand === b))).sort(byFeatured);
  const url = brandHref(b);
  write(url.slice(1), listPage({ url, h1: `${b} Refrigerator Filters`, intro: `Replacement water and air filters for ${b} refrigerators. Search your ${b} model number or the part number on your old filter to find the exact match.`,
    list, trail: [["Home", "/"], [`${b} filters`, url]], searchLink: `/filters.html?brand=${encodeURIComponent(b)}`,
    about: `<h2>Finding the right ${esc(b)} filter</h2><p>Your ${esc(b)} model number is on a sticker inside the fresh food compartment, usually on the upper side wall or ceiling. The filter part number is printed on the old filter. Either number works in the search box at the top of this page.</p>` }));
  urls.push([url, "0.7"]);
}

// ---------- Shop pages: cart, thank-you, shipping info, admin orders (not indexed) ----------
const freeOver = money(STORE.freeShippingOver).replace(/\.00$/, "");
write("cart.html", page({ title: `Your cart | ${STORE.name}`, description: "Your shopping cart.", url: "/cart.html", robots: "noindex, follow",
  body: `<main class="wrap shop-page">
  ${crumbs([["Home", "/"], ["Cart", "/cart.html"]])}
  <h1>Your cart</h1>
  <div id="cartRoot"><div class="empty">Loading your cart…</div></div>
</main>`,
  scripts: `<script>window.SHIP = ${JSON.stringify({ flat: STORE.shippingFlat, freeOver: STORE.freeShippingOver })};</script>
<script src="/cart-page.js"></script>` }));

write("order.html", page({ title: `Order confirmed | ${STORE.name}`, description: "Thanks for your order.", url: "/order.html", robots: "noindex, nofollow",
  body: `<main class="wrap shop-page">
  <div id="orderRoot" class="prose done-box" aria-live="polite"><p>Loading your order…</p></div>
</main>`, scripts: `<script src="/order-page.js"></script>` }));

write("admin/orders.html", page({ title: `Orders | ${STORE.name}`, description: "Store orders.", url: "/admin/orders.html", robots: "noindex, nofollow",
  body: `<main class="wrap shop-page">
  <h1>Orders</h1>
  <div id="admRoot"></div>
</main>`, scripts: `<script src="/admin/orders.js"></script>` }));

write("shipping.html", page({ title: `Shipping, returns and privacy | ${STORE.name}`, url: "/shipping.html",
  description: `${STORE.name} ships refrigerator filters across Canada. Flat ${money(STORE.shippingFlat)} shipping, free on orders over ${freeOver}. Prices in Canadian dollars.`,
  body: `<main class="wrap shop-page">
  ${crumbs([["Home", "/"], ["Shipping, returns & privacy", "/shipping.html"]])}
  <h1>Shipping, returns &amp; privacy</h1>
  <div class="prose">
    <h2>Where we ship</h2>
    <p>We ship to addresses in Canada.</p>
    <h2>Shipping cost</h2>
    <p>Shipping is a flat ${money(STORE.shippingFlat)} per order. Orders of ${freeOver} or more (before tax) ship free.</p>
    <h2>Delivery time</h2>
    <p>Orders ship the same or next business day. Delivery within Canada usually takes 2 to 5 business days after that.</p>
    <h2>Prices and tax</h2>
    <p>All prices are in Canadian dollars. GST, HST or PST for your province is worked out and added at checkout.</p>
    <h2>Payment</h2>
    <p>Payments are handled by Stripe. Your card number goes straight to Stripe and is never seen or stored by ${STORE.name}.</p>
    <h2>Returns</h2>
    <p>Unused filters in their original packaging can be returned within 30 days of delivery. See our full <a class="link" href="/returns.html">return policy</a>.</p>
    <h2>Privacy</h2>
    <p>When you order, we keep your name, email, phone number and shipping address so we can ship your order and contact you about it. We don't sell your information. Email us to ask what we hold about you or to have it removed.</p>
    <p>This site uses Google advertising and analytics cookies to measure visits and the results of our ads. You can turn off ad personalization at <a class="link" href="https://adssettings.google.com" rel="noopener">adssettings.google.com</a> or block cookies in your browser.</p>
    <h2>Contact</h2>
    <p><a class="link" href="mailto:${esc(STORE.email)}">${esc(STORE.email)}</a> · ${esc(STORE.phone)}</p>
  </div>
</main>` }));
urls.push(["/shipping.html", "0.3"]);

const mail = `<a class="link" href="mailto:${esc(STORE.email)}">${esc(STORE.email)}</a>`;
write("returns.html", page({ title: `Return and refund policy | ${STORE.name}`, url: "/returns.html",
  description: `${STORE.name} accepts returns of unused filters in original packaging within 30 days of delivery. Wrong or defective items are replaced or refunded in full.`,
  body: `<main class="wrap shop-page">
  ${crumbs([["Home", "/"], ["Return policy", "/returns.html"]])}
  <h1>Return and refund policy</h1>
  <div class="prose">
    <h2>30 days to return</h2>
    <p>You can return a filter bought on this site within 30 days of the day it was delivered.</p>
    <h2>What can be returned</h2>
    <p>Filters must be new and unused, in their original packaging. Because filters touch your drinking water, we can't take back a filter that has been installed or had its seal or packaging opened, unless it arrived defective.</p>
    <h2>Restocking fee</h2>
    <p>A 20% restocking fee is taken off the refund for returns of items that weren't wrong or defective (for example, if you ordered the wrong part or changed your mind).</p>
    <h2>Return shipping</h2>
    <p>You pay the cost of sending a return back to us. If we sent the wrong item, or it arrived damaged or defective, we cover return shipping and there is no restocking fee.</p>
    <h2>Wrong, damaged or defective items</h2>
    <p>Email ${mail} with your order number and a photo of the item and its label. We'll send you a return authorization and then replace the item or refund it in full.</p>
    <h2>Leaks and water damage</h2>
    <p>${STORE.name} does not cover damage caused by leaks. This includes water damage to your refrigerator, floors, cabinets or other property, whether the leak comes from installation, the filter housing, a seal or the filter itself. Please install filters following your refrigerator's manual and check for leaks after installing. If a filter is defective, our responsibility is limited to replacing it or refunding what you paid for it.</p>
    <h2>How to start a return</h2>
    <ol>
      <li>Email ${mail} with your order number (it starts with WT) and the item you want to return. Please don't send anything back before we reply.</li>
      <li>We'll reply with a return authorization number and the return address.</li>
      <li>Pack the item securely, write the authorization number on the package, and ship it. We suggest a trackable service.</li>
    </ol>
    <h2>Refunds</h2>
    <p>Once your return arrives and is checked, we process the refund within 2 to 5 business days. It goes back to the card or payment method you used. Your bank may take a few more days to show it.</p>
    <h2>Items bought on Amazon</h2>
    <p>Products you bought on Amazon.ca are returned through your Amazon account under Amazon's return policy.</p>
    <h2>Questions</h2>
    <p>${mail} · ${esc(STORE.phone)}</p>
  </div>
</main>` }));
urls.push(["/returns.html", "0.3"]);

// ---------- Google Merchant Center feed (Shopping ads + free listings): /google-feed.xml ----------
{
  const x = (v) => esc(String(v ?? "")).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  const cad = (n) => `${Number(n).toFixed(2)} CAD`;
  const typeName = { water: "Refrigerator Water Filters", air: "Refrigerator Air Filters", combo: "Refrigerator Filter Combo Kits" };
  const entries = items.filter((f) => sellable(f)).map((f) => {
    const packs = WT.packsOf(f);
    const first = packs[0];
    const regular = f.packs?.length ? (f.price != null && first.size === 1 ? f.price : null) : f.price;
    const compatible = /compatible|replacement for/i.test(f.name) && !/genuine/i.test(f.name);
    const brand = compatible ? STORE.name : f.brand || STORE.name;
    const gtin = /^\d{12,14}$/.test(String(f.upc || "")) ? f.upc : "";
    const title = first.size > 1 ? `${f.name} (${first.size} Pack)` : f.name;
    const imgs = [...new Set([f.imageUrl, ...(f.gallery || [])].filter(Boolean).map(abs))];
    const onSaleNow = regular != null && first.price < regular;
    return `  <item>
    <g:id>${x(f.partNumber)}</g:id>
    <g:title>${x(clip(title, 150))}</g:title>
    <g:description>${x(clip(f.description || (f.bullets || []).join(" ") || f.name, 4900))}</g:description>
    <g:link>${x(SITE + productHref(f))}</g:link>
    ${imgs[0] ? `<g:image_link>${x(imgs[0])}</g:image_link>` : ""}${imgs.slice(1, 10).map((u) => `\n    <g:additional_image_link>${x(u)}</g:additional_image_link>`).join("")}
    <g:availability>${f.inStock ? "in_stock" : "out_of_stock"}</g:availability>
    <g:price>${cad(onSaleNow ? regular : first.price)}</g:price>${onSaleNow ? `\n    <g:sale_price>${cad(first.price)}</g:sale_price>` : ""}
    <g:condition>new</g:condition>
    <g:brand>${x(brand)}</g:brand>
    <g:mpn>${x(f.partNumber)}</g:mpn>${gtin ? `\n    <g:gtin>${gtin}</g:gtin>` : compatible ? "\n    <g:identifier_exists>no</g:identifier_exists>" : ""}${first.size > 1 ? `\n    <g:multipack>${first.size}</g:multipack>` : ""}
    <g:google_product_category>Home &amp; Garden &gt; Household Appliance Accessories &gt; Refrigerator Accessories</g:google_product_category>
    <g:product_type>${x(typeName[f.type] || "Filters")} &gt; ${x(f.brand || "")}</g:product_type>
    <g:shipping><g:country>CA</g:country><g:service>Standard</g:service><g:price>${cad(first.price >= STORE.freeShippingOver ? 0 : STORE.shippingFlat)}</g:price><g:min_handling_time>0</g:min_handling_time><g:max_handling_time>1</g:max_handling_time><g:min_transit_time>2</g:min_transit_time><g:max_transit_time>5</g:max_transit_time></g:shipping>
  </item>`;
  });
  write("google-feed.xml", `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
  <title>${x(STORE.name)}</title>
  <link>${x(SITE)}/</link>
  <description>${x(STORE.name)} refrigerator filters, shipped in Canada</description>
${entries.join("\n")}
</channel>
</rss>
`);
  console.log(`Google feed: ${entries.length} products`);
}

// Sitemap + robots
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([u, pr]) => `  <url><loc>${esc(SITE + u)}</loc><lastmod>${TODAY}</lastmod><priority>${pr}</priority></url>`).join("\n")}
</urlset>
`);
write("robots.txt", `User-agent: *
Allow: /
Disallow: /api/
Disallow: /filters.html
Disallow: /cart.html
Disallow: /order.html
Disallow: /admin/

Sitemap: ${SITE}/sitemap.xml
`);

// Home + search page: static header/footer and SEO tags between markers
const inject = (html, name, content) => html.replace(new RegExp(`<!--${name}:start-->[\\s\\S]*?<!--${name}:end-->`), `<!--${name}:start-->${content}<!--${name}:end-->`);
const homeDesc = "Find the right refrigerator water or air filter in seconds. Search by fridge model or filter part number for LG, Samsung, GE, Frigidaire, Kenmore, Bosch, Sub-Zero and more.";
let home = fs.readFileSync(path.join(PUB, "index.html"), "utf8");
home = inject(home, "SEO", "\n" + seoTags({ title: `${STORE.name} | Replacement Refrigerator Filters`, description: homeDesc, url: "/" }) + "\n" +
  ld({ "@context": "https://schema.org", "@type": "Organization", name: STORE.name, url: SITE + "/", logo: SITE + STORE.logo }) + "\n" +
  ld({ "@context": "https://schema.org", "@type": "WebSite", name: STORE.name, url: SITE + "/",
    potentialAction: { "@type": "SearchAction", target: `${SITE}/filters.html?q={search_term_string}`, "query-input": "required name=search_term_string" } }) + "\n");
home = inject(home, "HEADER", WT.headerHTML());
home = inject(home, "FOOTER", WT.footerHTML(brands));
// crawlable product links for browsers without JS
home = inject(home, "LINKS", `<nav aria-label="All products" class="all-links"><h2>All filters</h2><ul>${[...items].sort((a, b) => a.name.localeCompare(b.name))
  .map((f) => `<li><a href="${productHref(f)}">${esc(f.name)}</a></li>`).join("")}</ul></nav>`);
home = home.replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(homeDesc)}">`);
fs.writeFileSync(path.join(PUB, "index.html"), home);

let search = fs.readFileSync(path.join(PUB, "filters.html"), "utf8");
search = inject(search, "SEO", "\n" + seoTags({ title: `Search filters | ${STORE.name}`, description: "Search refrigerator water and air filters by fridge model or filter part number.", url: "/filters.html", robots: "noindex, follow" }).replace(/\n<meta name="robots"[^>]*>/, "") + "\n");
search = inject(search, "HEADER", WT.headerHTML());
search = inject(search, "FOOTER", WT.footerHTML(brands));
fs.writeFileSync(path.join(PUB, "filters.html"), search);

// Saved copy for local preview
execDemo();
function execDemo() {
  const demo = items.map(({ description, bullets, gallery, upc, ...rest }) => rest);
  fs.writeFileSync(path.join(PUB, "demo-data.json"), JSON.stringify(demo, null, 1));
}

console.log(`Built ${items.length} product pages, ${Object.keys(TYPES).length + 2} category pages, ${brands.length} brand pages, sitemap (${urls.length} URLs) for ${SITE}`);
