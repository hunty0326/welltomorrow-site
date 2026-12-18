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
  try {
    const r = await fetch(url, { headers: { accept: "application/json" } });
    const type = r.headers.get("content-type") || "";
    // The API answered (deployed site): show its errors, never swap in the saved copy.
    if (type.includes("json")) {
      const body = await r.json();
      if (!r.ok) throw Object.assign(new Error(body.error || "Something went wrong"), { user: true });
      return body;
    }
    throw new Error("no api " + r.status); // no API at all (local preview): use the saved copy
  } catch (e) {
    if (e.user) throw e;
    return demoApi(path, qs);
  }
}

async function demoApi(path, qs = {}) {
  if (!demoData) {
    demoData = await (await fetch("/demo-data.json")).json();
    demoMode = true;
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
  const now = box?.querySelector(".now");
  if (now) now.textContent = money(Number(chip.dataset.price));
  const s = box?.querySelector(".price s");
  if (s) s.hidden = chip !== group.firstElementChild;
});

setupHeader();
setupFooter();
setupHelp();
