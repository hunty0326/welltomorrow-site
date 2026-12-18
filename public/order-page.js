/* Thank-you page after Stripe Checkout: /order.html?session_id=cs_... */
(() => {
  const { esc, money, STORE } = window.WT;
  const root = document.getElementById("orderRoot");
  const id = new URLSearchParams(location.search).get("session_id") || "";
  let tries = 0;

  async function load() {
    if (!id) return fail("We couldn't find that order.");
    let o;
    try {
      const r = await fetch(`/api/order?session_id=${encodeURIComponent(id)}`, { headers: { accept: "application/json" }, cache: "no-store" });
      if (!(r.headers.get("content-type") || "").includes("json")) return fail("Order details show on the live site only.");
      o = await r.json();
      if (!r.ok) return fail(o.error || "We couldn't find that order.");
    } catch { return fail("We couldn't load your order. Please refresh the page."); }

    if (!o.paid) {
      root.innerHTML = `<h1>Payment not finished</h1><p>Your payment hasn't gone through yet, so nothing has been charged.</p>
        <p><a class="btn" href="/cart.html">Back to cart</a></p>`;
      return;
    }
    Cart.clear();
    try {
      if (window.gtag && !sessionStorage.getItem("wt-conv-" + id)) {
        const ev = { transaction_id: o.orderNumber || id, value: o.subtotal, currency: o.currency, tax: o.tax, shipping: o.shipping };
        gtag("event", "purchase", ev);
        if (window.WT_ADS?.purchase) gtag("event", "conversion", { send_to: WT_ADS.purchase, ...ev });
        sessionStorage.setItem("wt-conv-" + id, "1");
      }
    } catch {}
    root.innerHTML = `<div class="check" aria-hidden="true">✓</div>
      <h1>Thanks for your order!</h1>
      <p>${o.orderNumber ? `Your order number is <b>${esc(o.orderNumber)}</b>.` : `Your payment went through. <span class="stock">Getting your order number…</span>`}
        ${o.email ? ` Your receipt will be emailed to <b>${esc(o.email)}</b>.` : ""}</p>
      ${o.shipTo ? `<p>Shipping to ${esc(o.shipTo.name || "")}, ${esc(o.shipTo.city || "")} ${esc(o.shipTo.province || "")}.</p>` : ""}
      <table class="done-lines">
        ${o.items.map((i) => `<tr><td>${esc(i.name)} × ${i.qty}</td><td>${money(i.total)}</td></tr>`).join("")}
        <tr class="sum"><td>Subtotal</td><td>${money(o.subtotal)}</td></tr>
        <tr class="sum"><td>Shipping</td><td>${o.shipping ? money(o.shipping) : "Free"}</td></tr>
        <tr class="sum"><td>Tax</td><td>${money(o.tax || 0)}</td></tr>
        <tr class="grand"><td>Total</td><td>${money(o.total)}</td></tr>
      </table>
      <p>Questions? Email <a class="link" href="mailto:${esc(STORE.email)}">${esc(STORE.email)}</a>${o.orderNumber ? " with your order number" : ""}.</p>
      <p><a class="btn" href="/">Keep shopping</a></p>`;
    if (!o.orderNumber && tries++ < 5) setTimeout(load, 2500);
  }
  function fail(msg) {
    root.innerHTML = `<h1>Order</h1><p>${esc(msg)}</p><p>If you were charged, email <a class="link" href="mailto:${esc(STORE.email)}">${esc(STORE.email)}</a> and we'll sort it out.</p>`;
  }
  load();
})();
