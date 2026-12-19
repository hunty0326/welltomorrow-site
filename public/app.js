/* Browser behaviour for every page: header menu, data access, help dialog, pack chips.
   Markup comes from layout.js (window.WT), which the page builder also uses. */
const { STORE, TYPES, esc, normKey, money, onSale, isAmazon, productHref, brandHref, typeHref, placeholderPic, cardHTML } = window.WT;
const $ = (s, el = document) => el.querySelector(s);
const params = () => new URLSearchParams(location.search);

/* ---------------- Data: Azure SQL via Netlify Function, demo file as fallback ---------------- */
let demoMode = false;
let demoData;

async function api(path, qs) {
  const url = `/api/${path}${qs ? "?" + new URLSearchParams(qs) : ""}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(url, { headers: { accept: "application/json" } });
      const type = r.headers.get("content-type") || "";
      const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
      if (!type.includes("json") && local) return demoApi(path, qs, true); // no API at all (local preview)
      if (!type.includes("json")) throw new Error("bad gateway " + r.status);
      const body = await r.json();
      if (r.ok) return body;
      // A bad search is the shopper's to fix; show it.
      if (r.status < 500) throw Object.assign(new Error(body.error || "Something went wrong"), { user: true });
    } catch (e) {
      if (e.user) throw e;
    }
    // The database may be waking up after being idle: wait a moment and try once more.
    if (attempt === 0) await new Promise((res) => setTimeout(res, 1500));
  }
  // Still no answer: search the copy of the catalog published with the site (same products and prices).
  return demoApi(path, qs, false);
}

async function demoApi(path, qs = {}, preview = true) {
  if (preview) demoMode = true;
  if (!demoData) {
    demoData = await (await fetch("/demo-data.json")).json();
    showDemoNote();
  }
  if (path === "brands") {
    return [...new Set(demoData.filter((f) => f.type !== "other").flatMap((f) => [f.brand, ...f.models.map((m) => m.brand)]).filter(Boolean))].sort();
  }
  const key = normKey(qs.q);
  if (qs.q && key.length < 2) throw Object.assign(new Error("Enter at least 2 characters of a model or part number."), { user: true });
  const starts = (v) => normKey(v).startsWith(key);
  const words = String(qs.q || "").toLowerCase().split(/\s+/).map((w) => w.replace(/[^a-z0-9-]/g, "")).filter((w) => w.length >= 2).slice(0, 5);
  const results = demoData
    .filter((f) => !qs.part || f.partNumber === qs.part)
    .filter((f) => !qs.type || f.type === qs.type)
    .filter((f) => qs.popular !== "1" || f.popular)
    .filter((f) => !qs.brand || f.brand === qs.brand || f.models.some((m) => m.brand === qs.brand))
    .filter((f) => !key || starts(f.partNumber) || f.aliases.some(starts) || f.models.some((m) => starts(m.model)) || textHit(f, words))
    .map((f) => {
      let matchKind = null;
      if (key) {
        matchKind = normKey(f.partNumber) === key ? "part"
          : f.aliases.some((a) => normKey(a) === key) ? "alias"
          : f.models.some((m) => normKey(m.model) === key) ? "model"
          : starts(f.partNumber) || f.aliases.some(starts) ? "part-partial"
          : f.models.some((m) => starts(m.model)) ? "model-partial" : "text";
      }
      return { ...f, matchKind, matchedModels: key ? f.models.filter((m) => starts(m.model)).map((m) => m.model) : [] };
    })
    .sort((a, b) => rank(a) - rank(b) || a.sortOrder - b.sortOrder || b.popular - a.popular || a.partNumber.localeCompare(b.partNumber));
  return { query: qs.q || "", results };
}
const rank = (f) => ({ part: 0, model: 1, alias: 2, "part-partial": 3, "model-partial": 3 }[f.matchKind] ?? 4) + (f.type === "other" ? 1 : 0);
const textHit = (f, words) => words.length > 0 && words.every((w) => (f.name || "").toLowerCase().includes(w) || (f.brand || "").toLowerCase().startsWith(w));

function showDemoNote() {
  if ($(".demo-note")) return;
  const d = document.createElement("div");
  d.className = "demo-note";
  d.textContent = "Preview mode: showing a saved copy of the catalog, not the live database.";
  $(".site-head")?.prepend(d);
}

let brandsPromise;
const getBrands = () => (brandsPromise ||= api("brands").catch(() => []));
const getFilters = (qs) => api("filters", Object.fromEntries(Object.entries(qs).filter(([, v]) => v)));

/* ---------------- Header / footer ---------------- */
function setupHeader() {
  const head = $("#site-head");
  if (!head) return;
  head.classList.add("site-head");
  if (!head.querySelector(".head-row")) head.innerHTML = WT.headerHTML({ q: params().get("q") || "" });
  const hq = $("#hq");
  if (hq && params().get("q") && !hq.value) hq.value = params().get("q");

  const btn = $("#brandBtn"), menu = $("#brandMenu");
  if (!btn || !menu) return;
  let loaded = false;
  btn.addEventListener("click", async (e) => {
    e.stopPropagation();
    const open = menu.hidden;
    menu.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    if (!open) return;
    const r = btn.getBoundingClientRect();
    menu.style.top = r.bottom + 4 + "px";
    menu.style.left = Math.max(8, Math.min(r.left, innerWidth - 316)) + "px";
    if (loaded) return;
    loaded = true;
    menu.innerHTML = '<span style="padding:10px">Loading…</span>';
    const brands = await getBrands();
    menu.innerHTML = brands.map((b) => `<a href="${brandHref(b)}">${esc(b)}</a>`).join("") + '<a href="/filters.html"><b>All filters</b></a>';
  });
  document.addEventListener("click", (e) => { if (!menu.contains(e.target)) { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); } });
  addEventListener("scroll", () => { menu.hidden = true; }, { passive: true });
  if (demoMode) showDemoNote();
}

function setupFooter() {
  const foot = $("#site-foot");
  if (!foot) return;
  foot.classList.add("site-foot");
  foot.id = "contact";
  if (!foot.querySelector(".wrap")) foot.innerHTML = WT.footerHTML();
}

/* "Where do I find my part number?" dialog */
function setupHelp() {
  const dlg = document.createElement("dialog");
  dlg.className = "help";
  dlg.innerHTML = `<div class="in">
    <h2>Where do I find my numbers?</h2>
    <p><b>Fridge model number:</b> on a sticker inside the fresh food compartment. Look on the upper side wall, the ceiling, or behind the crisper drawers. Some are on the door frame.</p>
    <p><b>Filter part number:</b> printed on the label of the filter you're replacing.</p>
    <ol><li>Water filters sit in the upper right corner, the base grille, or the back of the fridge.</li>
      <li>Turn it a quarter turn (or press the release button) and pull it out.</li>
      <li>Type the number from the label into the search box. Dashes and spaces don't matter.</li></ol>
    <button class="btn close" type="button">Got it</button></div>`;
  document.body.append(dlg);
  $(".close", dlg).addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-help]");
    if (t) { e.preventDefault(); dlg.showModal(); }
  });
}

// Pack chips swap the price (one listener for the whole page)
document.addEventListener("click", (e) => {
  const chip = e.target.closest(".chip[data-price]");
  if (!chip) return;
  const group = chip.parentElement;
  group.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c === chip)));
  const box = chip.closest(".card, .buy");
  const add = box?.querySelector("[data-add]");
  if (add) { add.dataset.pack = chip.dataset.pack || "1"; add.dataset.price = chip.dataset.price; }
  const now = box?.querySelector(".now");
  if (now) now.textContent = money(Number(chip.dataset.price));
  const s = box?.querySelector(".price s");
  if (s) s.hidden = chip !== group.firstElementChild;
});

/* ---------------- Cart (kept in this browser; prices are re-checked by the server at checkout) ---------------- */
const Cart = {
  KEY: "wt-cart",
  read() { try { const v = JSON.parse(localStorage.getItem(this.KEY)); return Array.isArray(v) ? v : []; } catch { return []; } },
  write(items) {
    try { localStorage.setItem(this.KEY, JSON.stringify(items)); } catch {}
    updateCartBadge();
    dispatchEvent(new CustomEvent("cart:change"));
  },
  count() { return this.read().reduce((n, i) => n + (i.qty || 0), 0); },
  add(item) {
    const items = this.read();
    const hit = items.find((i) => i.part === item.part && i.pack === item.pack);
    if (hit) Object.assign(hit, { ...item, qty: Math.min(20, hit.qty + item.qty) });
    else items.push({ ...item, qty: Math.min(20, item.qty) });
    this.write(items);
  },
  setQty(part, pack, qty) {
    const items = this.read().map((i) => (i.part === part && i.pack === pack ? { ...i, qty: Math.max(1, Math.min(20, qty)) } : i));
    this.write(items);
  },
  remove(part, pack) { this.write(this.read().filter((i) => !(i.part === part && i.pack === pack))); },
  clear() { this.write([]); },
};
window.Cart = Cart;

function updateCartBadge() {
  const n = Cart.count();
  document.querySelectorAll(".cart-count").forEach((b) => { b.textContent = n > 99 ? "99+" : String(n); b.hidden = n === 0; });
  document.querySelectorAll(".cart-btn").forEach((a) => a.setAttribute("aria-label", n ? `Cart, ${n} item${n === 1 ? "" : "s"}` : "Cart"));
}
addEventListener("storage", (e) => { if (e.key === Cart.KEY) updateCartBadge(); });

let toastTimer;
function toast(html) {
  let t = $(".toast");
  if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); document.body.append(t); }
  t.innerHTML = html;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 5000);
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-add]");
  if (!b) return;
  const qtyEl = b.closest(".buy")?.querySelector(".qty input");
  const qty = Math.max(1, Math.min(20, Number.parseInt(qtyEl?.value, 10) || 1));
  const pack = Number(b.dataset.pack) || 1;
  Cart.add({ part: b.dataset.add, pack, qty, price: Number(b.dataset.price), name: b.dataset.name, image: b.dataset.image || "", href: b.dataset.href });
  try { window.gtag?.("event", "add_to_cart", { currency: "CAD", value: Number(b.dataset.price) * qty, items: [{ item_id: b.dataset.add, item_name: b.dataset.name, price: Number(b.dataset.price), quantity: qty }] }); } catch {}
  b.classList.add("added");
  const label = b.textContent;
  b.textContent = "Added ✓";
  setTimeout(() => { b.textContent = label; b.classList.remove("added"); }, 1400);
  toast(`<span><b>Added to cart:</b> ${esc(b.dataset.name)}${pack > 1 ? ` (${pack} pack)` : ""}${qty > 1 ? ` × ${qty}` : ""}</span>
    <a class="btn small" href="/cart.html">View cart</a>`);
});

// Quantity steppers ( − 1 + )
document.addEventListener("click", (e) => {
  const s = e.target.closest(".qty [data-step]");
  if (!s) return;
  const input = s.closest(".qty").querySelector("input");
  input.value = Math.max(1, Math.min(20, (Number.parseInt(input.value, 10) || 1) + Number(s.dataset.step)));
  input.dispatchEvent(new Event("change", { bubbles: true }));
});

setupHeader();
setupFooter();
setupHelp();
updateCartBadge();
