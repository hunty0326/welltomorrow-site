// Cart pricing, done on the server from database prices (the browser's prices are never trusted).
export const CURRENCY = "cad";
export const SHIPPING = { flat: 11.88, freeOver: 60 };     // CAD: $11.88, free on orders of $60 or more
export const LIMITS = { lines: 30, qty: 20, pack: 12 };

export const parsePacks = (s) => String(s || "").split("|").map((x) => x.split(":"))
  .filter(([a, b]) => a && b).map(([a, b]) => ({ size: Number(a), price: Number(b) }));

const cents = (n) => Math.round(Number(n) * 100);

// Price of one unit of `pack` for a filters row, or null if that pack isn't sold here.
export function unitPrice(row, pack) {
  const packs = parsePacks(row.packs);
  if (packs.length) return packs.find((p) => p.size === pack)?.price ?? null;
  if (pack !== 1) return null;
  const p = row.sale_price ?? row.price;
  return p == null ? null : Number(p);
}

// Sold on this site: has a price, is in stock, isn't an Amazon listing.
export const sellable = (row) => !!row && !row.product_url && row.in_stock !== false && row.in_stock !== 0;

// items: [{ part, pack, qty }] from the browser; rows: Map(part_number -> filters row)
export function priceCart(items, rows) {
  const errors = [], lines = [], seen = new Map();
  for (const it of (Array.isArray(items) ? items : []).slice(0, LIMITS.lines)) {
    const part = String(it?.part || "").slice(0, 64);
    const pack = Number.parseInt(it?.pack ?? 1, 10);
    const qty = Number.parseInt(it?.qty ?? 1, 10);
    const row = rows.get(part);
    if (!row) { errors.push(`${part || "An item"} is no longer available.`); continue; }
    if (!sellable(row)) { errors.push(`${row.name || part} can't be bought here right now.`); continue; }
    if (!(pack >= 1 && pack <= LIMITS.pack)) { errors.push(`${row.name || part}: choose a pack size.`); continue; }
    if (!(qty >= 1 && qty <= LIMITS.qty)) { errors.push(`${row.name || part}: quantity must be 1 to ${LIMITS.qty}.`); continue; }
    const unit = unitPrice(row, pack);
    if (unit == null) { errors.push(`${row.name || part}: the ${pack} pack isn't available.`); continue; }
    const key = `${part}|${pack}`;
    if (seen.has(key)) { seen.get(key).qty = Math.min(LIMITS.qty, seen.get(key).qty + qty); continue; }
    const line = { part, pack, qty, unitCents: cents(unit), name: row.name || part, image: row.image_url || null, slug: row.slug || null };
    seen.set(key, line); lines.push(line);
  }
  const subtotalCents = lines.reduce((s, l) => s + l.unitCents * l.qty, 0);
  const shippingCents = subtotalCents >= cents(SHIPPING.freeOver) ? 0 : cents(SHIPPING.flat);
  return { lines, errors, subtotalCents, shippingCents };
}
