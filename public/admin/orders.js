/* Store owner's order page. The admin key is kept only in this browser tab (sessionStorage). */
(() => {
  const { esc, money } = window.WT;
  const root = document.getElementById("admRoot");
  const KEY = "wt-admin-key";
  const STATUSES = ["paid", "shipped", "pending", "cancelled", "refunded", "failed"];
  let state = { status: "paid", q: "", orders: [], counts: {}, msg: "" };
  const key = () => sessionStorage.getItem(KEY) || "";
  const when = (d) => (d ? new Date(d).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" }) : "");

  async function call(method, body) {
    const qs = method === "GET" ? `?${new URLSearchParams({ status: state.status, q: state.q })}` : "";
    const r = await fetch(`/api/admin-orders${qs}`, { method, cache: "no-store",
      headers: { "x-admin-key": key(), accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    if (!(r.headers.get("content-type") || "").includes("json")) throw new Error("The order page works on the live site only.");
    const j = await r.json();
    if (r.status === 401) { sessionStorage.removeItem(KEY); throw Object.assign(new Error("That admin key didn't work."), { login: true }); }
    if (!r.ok) throw new Error(j.error || "Something went wrong");
    return j;
  }

  function login(msg = "") {
    root.innerHTML = `<form class="prose" id="loginForm" style="max-width:460px">
      <h2>Sign in to see orders</h2>
      <p>Enter the admin key you saved in Netlify as <code>ADMIN_KEY</code>.</p>
      ${msg ? `<div class="alert" role="alert">${esc(msg)}</div>` : ""}
      <p><input class="field" type="password" id="admKey" autocomplete="current-password" aria-label="Admin key" required></p>
      <button class="btn navy" type="submit">Show orders</button></form>`;
    document.getElementById("loginForm").addEventListener("submit", (e) => {
      e.preventDefault();
      sessionStorage.setItem(KEY, document.getElementById("admKey").value.trim());
      load();
    });
  }

  async function load() {
    if (!key()) return login();
    root.innerHTML = `<p>Loading orders…</p>`;
    try { Object.assign(state, await call("GET")); render(); }
    catch (e) { e.login ? login(e.message) : (root.innerHTML = `<div class="alert">${esc(e.message)}</div>`); }
  }

  function render() {
    const total = Object.values(state.counts).reduce((a, b) => a + b, 0);
    root.innerHTML = `<div class="adm-bar">
        <div class="tabs" role="group" aria-label="Order status">
          ${[["", "All", total], ...STATUSES.map((s) => [s, s[0].toUpperCase() + s.slice(1), state.counts[s] || 0])]
            .map(([v, l, n]) => `<button type="button" data-status="${v}" aria-pressed="${state.status === v}">${l} (${n})</button>`).join("")}
        </div>
        <form id="findForm" style="display:flex;gap:8px"><input class="field" id="find" placeholder="Order #, name or email" value="${esc(state.q)}" aria-label="Search orders">
          <button class="btn ghost small" type="submit">Search</button></form>
        <button class="btn ghost small" type="button" id="refresh">Refresh</button>
        <button class="btn ghost small" type="button" id="logout">Sign out</button>
      </div>
      ${state.msg ? `<div class="alert" role="status" style="background:#d9f2e3;color:#0d5c33;margin-bottom:12px">${esc(state.msg)}</div>` : ""}
      ${state.orders.length ? state.orders.map(orderHTML).join("") : `<div class="empty">No ${state.status ? state.status + " " : ""}orders${state.q ? " match that search" : " yet"}.</div>`}`;
    state.msg = "";
  }

  function orderHTML(o) {
    const addr = [o.ship_name, o.ship_line1, o.ship_line2, [o.ship_city, o.ship_province, o.ship_postal].filter(Boolean).join(" "), o.ship_country].filter(Boolean);
    return `<article class="order" data-id="${o.id}">
      <header><h2>${esc(o.order_number)} <span class="pill ${esc(o.status)}">${esc(o.status)}</span></h2>
        <span class="stock">${when(o.created_at)}${o.shipped_at ? ` · shipped ${when(o.shipped_at)}` : ""}</span></header>
      <div class="cols">
        <div><h3>Ship to</h3>${addr.map(esc).join("<br>")}</div>
        <div><h3>Customer</h3>${esc(o.customer_name || "")}<br>${o.email ? `<a class="link" href="mailto:${esc(o.email)}">${esc(o.email)}</a>` : ""}<br>${esc(o.phone || "")}</div>
        <div><h3>Payment</h3>Subtotal ${money(o.subtotal)}<br>Shipping ${money(o.shipping)}<br>Tax ${money(o.tax)}<br><b>Total ${money(o.total)} ${esc(o.currency)}</b></div>
      </div>
      <table>${o.items.map((i) => `<tr><td>${esc(i.part)}</td><td>${esc(i.name)}</td><td class="n">${i.pack > 1 ? `${i.pack} pack × ` : "× "}${i.qty}</td><td class="n">${money(i.total)}</td></tr>`).join("")}</table>
      <form data-id="${o.id}">
        <label>Status<select class="field" name="status">${STATUSES.map((s) => `<option${s === o.status ? " selected" : ""}>${s}</option>`).join("")}</select></label>
        <label>Carrier<input class="field" name="carrier" value="${esc(o.carrier || "")}" placeholder="Canada Post"></label>
        <label>Tracking #<input class="field" name="tracking" value="${esc(o.tracking || "")}"></label>
        <label>Notes<input class="field" name="notes" value="${esc(o.notes || "")}"></label>
        <button class="btn navy small" type="submit">Save</button>
        <button class="btn ghost small" type="button" data-print>Print</button>
      </form>
    </article>`;
  }

  root.addEventListener("click", (e) => {
    const t = e.target.closest("[data-status]");
    if (t) { state.status = t.dataset.status; load(); return; }
    if (e.target.closest("#refresh")) return load();
    if (e.target.closest("#logout")) { sessionStorage.removeItem(KEY); return login(); }
    const pr = e.target.closest("[data-print]");
    if (pr) {
      const card = pr.closest(".order");
      card.classList.add("printing"); print(); card.classList.remove("printing");
    }
  });
  root.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (e.target.id === "findForm") { state.q = document.getElementById("find").value.trim(); return load(); }
    const f = e.target.closest("form[data-id]");
    if (!f) return;
    const d = Object.fromEntries(new FormData(f));
    const btn = f.querySelector("[type=submit]");
    btn.disabled = true; btn.textContent = "Saving…";
    try {
      await call("POST", { id: Number(f.dataset.id), ...d });
      state.msg = "Saved.";
      await load();
    } catch (err) {
      btn.disabled = false; btn.textContent = "Save";
      f.insertAdjacentHTML("afterend", `<div class="alert" role="alert">${esc(err.message)}</div>`);
    }
  });
  load();
})();
