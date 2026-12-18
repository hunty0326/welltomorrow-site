import Stripe from "stripe";
let client;
export function stripe() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  return (client ||= new Stripe(key, { maxNetworkRetries: 2, timeout: 15000 }));
}
// The site's own address (Netlify sets URL to the primary domain)
export const siteUrl = (req) => (process.env.URL || new URL(req.url).origin).replace(/\/$/, "");
