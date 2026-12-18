/* Shared markup used in the browser (window.WT) and by scripts/build-site.js (require).
   Keep this file free of DOM access so the page builder can run it in Node. */
(function (root) {
  // ---- Store settings: change these to your own ----
  const STORE = {
    name: "WellTomorrow",
    logo: "/img/logo.png",
    cartUrl: "/cart.html",
    email: "FilterWorldInfo@gmail.com",   // shown under Contact
    phone: "403-615-9488",
    currency: "CAD",
    shippingFlat: 11.88,                    // must match netlify/lib/pricing.mjs
    freeShippingOver: 60,
    tagline: "Replacement refrigerator water and air filters",
  };

  const TYPES = {
    water: { name: "Refrigerator Water Filters", short: "Water filters", slug: "refrigerator-water-filters",
      intro: "Cleaner-tasting water and ice from your refrigerator dispenser." },
    air: { name: "Refrigerator Air Filters", short: "Air filters", slug: "refrigerator-air-filters",
      intro: "Help keep food odors from spreading inside the fresh food compartment." },
    combo: { name: "Combo Kits", short: "Combo kits", slug: "combo-kits",
      intro: "A water filter and an air filter together, so you can change both at once." },
    other: { name: "More Products", short: "More products", slug: "more-products",
      intro: "Air purifier HEPA filters, faucet water filters and car air filters." },
  };

  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const normKey = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const slugify = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const money = (n, cur = STORE.currency) => (n == null ? "" :
    new Intl.NumberFormat(cur === "CAD" ? "en-CA" : "en-US", { style: "currency", currency: cur }).format(n).replace(/^CA\$/, "CA$"));
  const onSale = (f) => f.salePrice != null && f.price != null && f.salePrice < f.price;
  const isAmazon = (f) => /\/\/(www\.)?amazon\./.test(f.productUrl || "");
  // Bought on this site (not an Amazon listing) and has a price
  const packsOf = (f) => (f.packs?.length ? f.packs : f.price != null ? [{ size: 1, price: onSale(f) ? f.salePrice : f.price }] : []);
  const sellable = (f) => !f.productUrl && packsOf(f).length > 0;
  const productHref = (f) => (f.slug ? `/p/${f.slug}.html` : `/filters.html?q=${encodeURIComponent(f.partNumber)}`);
  const brandHref = (b) => `/brand/${slugify(b)}.html`;
  const typeHref = (t) => `/c/${TYPES[t]?.slug || "refrigerator-water-filters"}.html`;

  const ICON = {
    user: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
    bag: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 8h14l-1 13H6L5 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
  };

  function headerHTML({ q = "", current = "" } = {}) {
    const cur = (t) => (current === t ? ' aria-current="page"' : "");
    return `
    <div class="promo">Free shipping in Canada on orders over ${money(STORE.freeShippingOver).replace(/\.00$/, "")} · Prices in CAD</div>
    <div class="wrap head-row">
      <a class="logo" href="/"><img src="${STORE.logo}" alt="${esc(STORE.name)}" width="188" height="40"></a>
      <form class="head-search" role="search" action="/filters.html">
        <label class="sr" for="hq">Search by fridge model or filter part number</label>
        <input id="hq" name="q" autocomplete="off" placeholder="Search by fridge model or filter part number" value="${esc(q)}">
        <button type="submit">Search</button>
      </form>
      <div class="head-icons">
        <a class="icon-btn cart-btn" href="${esc(STORE.cartUrl)}" aria-label="Cart">${ICON.bag}<span class="cart-count" hidden>0</span></a>
      </div>
    </div>
    <nav class="nav" aria-label="Main">
      <ul class="wrap">
        <li><a href="${typeHref("water")}"${cur("water")}>Refrigerator Water Filters</a></li>
        <li><a href="${typeHref("air")}"${cur("air")}>Refrigerator Air Filters</a></li>
        <li><a href="${typeHref("combo")}"${cur("combo")}>Combo Kits</a></li>
        <li><button class="navlink" id="brandBtn" type="button" aria-expanded="false" aria-controls="brandMenu">Shop by Brand ▾</button></li>
        <li><a href="${typeHref("other")}"${cur("other")}>More Products</a></li>
        <li><a href="#contact">Contact</a></li>
        <li><a class="sale" href="/c/sale.html"${cur("sale")}>Sale</a></li>
      </ul>
    </nav>
    <div class="brand-menu" id="brandMenu" hidden></div>`;
  }

  function footerHTML(brands = []) {
    return `
    <div class="wrap">
      <div><img src="${STORE.logo}" alt="${esc(STORE.name)}" width="160" height="34" class="foot-logo">
        <p class="foot-tag">${esc(STORE.tagline)}. Search any fridge model or filter part number to find the one that fits.</p></div>
      <div><h3>Shop</h3><ul>
        ${Object.keys(TYPES).map((t) => `<li><a href="${typeHref(t)}">${TYPES[t].short}</a></li>`).join("")}
        <li><a href="/c/sale.html">Sale</a></li>
        <li><a href="/c/best-sellers.html">Best sellers</a></li></ul></div>
      ${brands.length ? `<div><h3>Brands</h3><ul>${brands.map((b) => `<li><a href="${brandHref(b)}">${esc(b)} filters</a></li>`).join("")}</ul></div>` : ""}
      <div><h3>Help</h3><ul>
        <li><a href="#" data-help>Where do I find my part number?</a></li>
        <li><a href="/shipping.html">Shipping &amp; privacy</a></li>
        <li><a href="/returns.html">Return policy</a></li>
        <li><a href="/cart.html">Your cart</a></li>
        <li><a href="/filters.html">Search all filters</a></li></ul>
        <h3 style="margin-top:16px">Contact</h3><ul>
        <li><a href="mailto:${esc(STORE.email)}">${esc(STORE.email)}</a></li>
        <li>${esc(STORE.phone)}</li></ul></div>
      <p class="fine">© ${new Date().getFullYear()} ${esc(STORE.name)}. Brand names and part numbers are used only to show compatibility. Compatible filters are not made by the refrigerator brand.</p>
    </div>`;
  }

  // Plain drawn stand-ins for products without a photo
  function placeholderPic(type) {
    const water = `<g><rect x="70" y="40" width="60" height="150" rx="14" fill="#fff" stroke="#9fb0be" stroke-width="3"/>
      <rect x="84" y="22" width="32" height="24" rx="5" fill="#cfdbe4" stroke="#9fb0be" stroke-width="3"/>
      <rect x="70" y="90" width="60" height="44" fill="#1fb3d5" opacity=".85"/><path d="M100 100c-6 9-9 14-9 18a9 9 0 0 0 18 0c0-4-3-9-9-18z" fill="#fff"/></g>`;
    const air = `<g><rect x="45" y="55" width="110" height="110" rx="8" fill="#fff" stroke="#9fb0be" stroke-width="3"/>
      ${Array.from({ length: 5 }, (_, i) => `<line x1="${62 + i * 19}" y1="70" x2="${62 + i * 19}" y2="150" stroke="#9fb0be" stroke-width="2"/>`).join("")}
      ${Array.from({ length: 4 }, (_, i) => `<line x1="60" y1="${82 + i * 19}" x2="140" y2="${82 + i * 19}" stroke="#9fb0be" stroke-width="2"/>`).join("")}</g>`;
    const box = `<g><rect x="50" y="60" width="100" height="110" rx="8" fill="#fff" stroke="#9fb0be" stroke-width="3"/><path d="M50 92h100M100 60v32" stroke="#9fb0be" stroke-width="3"/></g>`;
    const body = type === "other" ? box : type === "air" ? air
      : type === "combo" ? `<g transform="translate(-38 0) scale(.9)">${water}</g><g transform="translate(62 30) scale(.62)">${air}</g>` : water;
    return `<svg viewBox="0 0 200 210" width="200" height="210" role="img" aria-label="${type} filter">${body}</svg>`;
  }

  function priceHTML(f, firstPack) {
    if (firstPack) {
      return `<b class="now${onSale(f) ? " sale" : ""}">${money(firstPack.price)}</b>${onSale(f) && firstPack.size === 1 ? `<s>${money(f.price)}</s>` : ""}`;
    }
    if (isAmazon(f)) return f.extPrice != null
      ? `<b class="now">${money(f.extPrice)}</b><span class="where">on Amazon.ca</span>`
      : '<span class="stock">Sold on Amazon.ca</span>';
    return "";
  }

  // Add-to-cart button (site products) or a link (Amazon listings); app.js handles the click
  function buyButton(f, packs = packsOf(f), label = "Add to cart") {
    if (!sellable(f)) return `<a class="btn" href="${productHref(f)}">${isAmazon(f) ? "View details" : "View filter"}</a>`;
    if (!f.inStock) return `<button class="btn" type="button" disabled>Out of stock</button>`;
    return `<button class="btn add" type="button" data-add="${esc(f.partNumber)}" data-name="${esc(f.name || f.partNumber)}"
      data-image="${esc(f.imageUrl || "")}" data-href="${productHref(f)}" data-pack="${packs[0].size}" data-price="${packs[0].price}">${label}</button>`;
  }

  function cardHTML(f) {
    const packs = packsOf(f);
    const first = packs[0];
    const alt = `${f.name || f.partNumber}`;
    const matched = f.matchedModels?.length && /model/.test(f.matchKind || "")
      ? `<div class="fits">Fits ${esc(f.matchedModels.slice(0, 2).join(", "))}${f.matchedModels.length > 2 ? ` +${f.matchedModels.length - 2} more` : ""}</div>` : "";
    return `<article class="card" data-part="${esc(f.partNumber)}">
      <a class="pic" href="${productHref(f)}" tabindex="-1" aria-hidden="true">
        ${f.imageUrl ? `<img src="${esc(f.imageUrl)}" alt="${esc(alt)}" loading="lazy" width="300" height="300">` : placeholderPic(f.type)}
        ${onSale(f) ? '<span class="badge">Sale</span>' : ""}
        ${f.type === "combo" ? '<span class="badge left">Kit</span>' : ""}
      </a>
      <div class="body">
        <h3><a href="${productHref(f)}">${esc(f.name || f.partNumber)}</a></h3>
        <div class="part">Part # ${esc(f.partNumber)}${f.aliases?.length ? ` · also ${esc(f.aliases.slice(0, 2).join(", "))}` : ""}</div>
        ${matched}
        ${packs.length > 1 ? `<div class="chips" role="group" aria-label="Pack size">${packs.map((p, i) =>
          `<button type="button" class="chip" data-pack="${p.size}" data-price="${p.price}" aria-pressed="${i === 0}">${p.size} Pack</button>`).join("")}</div>` : ""}
        <div class="price">${priceHTML(f, first)}</div>
        <div class="stock${f.inStock ? "" : " out"}">${f.inStock ? "In stock" : "Out of stock"}</div>
        ${buyButton(f, packs)}
      </div>
    </article>`;
  }

  const WT = { STORE, TYPES, esc, normKey, slugify, money, onSale, isAmazon, packsOf, sellable, productHref, brandHref, typeHref,
    headerHTML, footerHTML, placeholderPic, priceHTML, buyButton, cardHTML };
  if (typeof module !== "undefined" && module.exports) module.exports = WT;
  else root.WT = WT;
})(typeof window !== "undefined" ? window : globalThis);
