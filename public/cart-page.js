/* Cart page: lists the cart, re-checks prices against the store, and starts Stripe Checkout. */
(() => {
  const { esc, money, placeholderPic, packsOf } = window.WT;
  const SHIP = window.SHIP || { flat: 11.88, freeOver: 60 };
  const root = document.getElementById("cartRoot");
  const fresh = new Map();   // part -> latest product (null = no longer listed)
  let checked = false, busy = false, error = "";

  const keyOf = (i) => `${i.part}|${i.pack}`;
  function problem(i) {
    if (!checked || !fresh.has(i.part)) return "";
    const f = fresh.get(i.part);
    if (!f || f.productUrl) return "No longer sold here. Please remove it.";
    if (!f.inStock) return "Out of stock right now. Please remove it.";
    if (!packsOf(f).some((p) => p.size === i.pack)) return "This pack size isn't available any more.";
    return "";
  }

  async function recheck() {
    const items = Cart.read();
    await Promise.all([...new Set(items.map((i) => i.part))].map(async (part) => {
      try {
        const r = await getFilters({ part });
        fresh.set(part, (r.results || []).find((f) => f.partNumber === part) || null);
      } catch { /* leave unknown; the server checks again at checkout */ }
    }));
    checked = true;
    let changed = false;
    const next = Cart.read().map((i) => {
      const f = fresh.get(i.part);
      const pk = f && packsOf(f).find((p) => p.size === i.pack);
      if (!pk) return i;
      const upd = { ...i, price: pk.price, name: f.name || i.name, image: f.imageUrl || i.image };
      if (upd.price !== i.price || upd.name !== i.name || upd.image !== i.image) changed = true;
      return upd;
    });
    if (changed) Cart.write(next); else render();
  }

  function render() {
    const items = Cart.read();
    if (!items.length) {
      root.innerHTML = `<div class="empty"><h3>Your cart is empty</h3><p>Search your fridge model or filter part number to find the right filter.</p>
        <p><a class="btn" href="/">Find my filter</a></p></div>`;
      return;
    }
    const sub = items.reduce((s, i) => s + Math.round(i.price * 100) * i.qty, 0) / 100;
    const ship = sub >= SHIP.freeOver ? 0 : SHIP.flat;
    const blocked = items.some(problem);
    const need = SHIP.freeOver - sub;
    root.innerHTML = `<div class="cart-grid">
      <section class="cart-list" aria-label="Items in your cart">${items.map((i) => {
        const warn = problem(i);
        return `<div class="cart-line" data-key="${esc(keyOf(i))}">
          <a class="thumb" href="${esc(i.href || "#")}" tabindex="-1" aria-hidden="true">${i.image ? `<img src="${esc(i.image)}" alt="" width="88" height="88">` : placeholderPic("water")}</a>
          <div>
            <h2><a href="${esc(i.href || "#")}">${esc(i.name)}</a></h2>
            <div class="meta">Part # ${esc(i.part)}${i.pack > 1 ? ` · ${i.pack} pack` : ""} · ${money(i.price)} each</div>
            <div class="controls">
              <div class="qty" role="group" aria-label="Quantity for ${esc(i.name)}">
                <button type="button" data-step="-1" aria-label="One fewer">−</button>
                <input type="number" min="1" max="20" value="${i.qty}" inputmode="numeric" aria-label="Quantity" data-part="${esc(i.part)}" data-pack="${i.pack}">
                <button type="button" data-step="1" aria-label="One more">+</button>
              </div>
              <button type="button" class="remove" data-part="${esc(i.part)}" data-pack="${i.pack}">Remove</button>
            </div>
            ${warn ? `<div class="warn">${esc(warn)}</div>` : ""}
          </div>
          <div class="line-total">${money((Math.round(i.price * 100) * i.qty) / 100)}</div>
        </div>`;
      }).join("")}</section>
      <aside class="summary" aria-label="Order summary">
        <h2>Order summary</h2>
        ${need > 0 ? `<div class="freebar">Add <b>${money(need)}</b> more for free shipping
          <div class="track"><div class="fill" style="width:${Math.min(100, (sub / SHIP.freeOver) * 100).toFixed(0)}%"></div></div></div>`
          : `<div class="freebar">🎉 Your order ships free.</div>`}
        <div class="row"><span>Subtotal</span><b>${money(sub)}</b></div>
        <div class="row"><span>Shipping (Canada)</span><b>${ship ? money(ship) : "Free"}</b></div>
        <div class="row"><span>Tax</span><span>Added at checkout</span></div>
        <div class="row total"><span>Total before tax</span><span>${money(sub + ship)}</span></div>
        ${error ? `<div class="alert" role="alert">${esc(error)}</div>` : ""}
        <button class="btn" type="button" id="checkoutBtn"${blocked || busy ? " disabled" : ""}>${busy ? "Opening secure checkout…" : "Check out"}</button>
        <p class="secure"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
          Secure payment by Stripe · Prices in CAD</p>
        <p class="fine">We ship within Canada. <a class="link" href="/shipping.html">Shipping</a> · <a class="link" href="/returns.html">30-day returns</a></p>
      </aside>
    </div>`;
  }

  root.addEventListener("change", (e) => {
    const q = e.target.closest("input[data-part]");
    if (q) Cart.setQty(q.dataset.part, Number(q.dataset.pack), Number.parseInt(q.value, 10) || 1);
  });
  root.addEventListener("click", async (e) => {
    const rm = e.target.closest(".remove");
    if (rm) { Cart.remove(rm.dataset.part, Number(rm.dataset.pack)); return; }
    if (!e.target.closest("#checkoutBtn")) return;
    busy = true; error = ""; render();
    try {
      const r = await fetch("/api/checkout", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ items: Cart.read().map(({ part, pack, qty }) => ({ part, pack, qty })) }) });
      const type = r.headers.get("content-type") || "";
      if (!type.includes("json")) throw new Error("Checkout works on the live site only.");
      const body = await r.json();
      if (!r.ok || !body.url) throw new Error(body.error || "Checkout couldn't start. Please try again.");
      try { window.gtag?.("event", "begin_checkout", { currency: "CAD", value: Cart.read().reduce((t, i) => t + i.price * i.qty, 0) }); } catch {}
      location.href = body.url;
      return;
    } catch (err) {
      error = err.message;
      if (/no longer|can't be bought|isn't available/.test(error)) recheck();
    }
    busy = false; render();
  });
  addEventListener("cart:change", render);
  addEventListener("storage", (e) => { if (e.key === Cart.KEY) render(); });
  addEventListener("pageshow", (e) => { if (e.persisted) { busy = false; render(); } }); // back from Stripe

  render();
  if (Cart.read().length) recheck();
})();
