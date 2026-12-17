// Polaris-Pakete in Stripe: gemeinsame Quelle für stripe-checkout-session
// und stripe-webhook.
//
// Die Preise werden über feste Kennnamen (lookup_key) gefunden, nicht über
// Price-IDs in Secrets. Ein neuer Preis bekommt in Stripe einfach denselben
// Kennnamen (transfer_lookup_key), ohne dass hier oder in Supabase etwas
// geändert werden muss:
//   polaris_<plan>_monat                   Grundpreis je Monat (Menge 1)
//   polaris_<plan>_jahr                    Grundpreis je Jahr (10 Monatspreise)
//   polaris_<plan>_zusatz_baustelle        je weitere Baustelle und Monat
//   polaris_<plan>_zusatz_baustelle_jahr   je weitere Baustelle und Jahr
// Alle Positionen eines Abos müssen dasselbe Intervall haben.
// Die alten Secrets STRIPE_PRICE_* werden nur noch als Rückfall gelesen,
// damit bestehende Abos auf alten Preisen weiter erkannt werden.
import Stripe from "npm:stripe@17.4.0";

export const PLAENE = ["starter", "pro", "bauunternehmen"] as const;
export type Plan = typeof PLAENE[number];

// Muss zu plan_config (supabase-preise-2027.sql) passen.
export const INKLUSIVE_BAUSTELLEN: Record<Plan, number> = { starter: 5, pro: 10, bauunternehmen: 25 };

export type Intervall = "monat" | "jahr";
export const istIntervall = (i: unknown): i is Intervall => i === "monat" || i === "jahr";

export const basisSchluessel  = (p: string, i: Intervall = "monat") => `polaris_${p}_${i}`;
export const zusatzSchluessel = (p: string, i: Intervall = "monat") =>
  i === "jahr" ? `polaris_${p}_zusatz_baustelle_jahr` : `polaris_${p}_zusatz_baustelle`;

const ALT_BASIS_ENV: Record<string, string>  = { starter: "STRIPE_PRICE_STARTER", pro: "STRIPE_PRICE_PRO" };
const ALT_ZUSATZ_ENV: Record<string, string> = { starter: "STRIPE_PRICE_STARTER_OVERAGE", pro: "STRIPE_PRICE_PRO_OVERAGE" };

export const istPlan = (p: unknown): p is Plan => typeof p === "string" && (PLAENE as readonly string[]).includes(p);

// Ordnet einen Preis einem Paket zu: zuerst über den Kennnamen, sonst über die alten Secrets.
export function preisEinordnen(price: Stripe.Price): { plan: Plan; art: "basis" | "zusatz"; intervall: Intervall } | null {
  const intervall: Intervall = price.recurring?.interval === "year" ? "jahr" : "monat";
  const k = price.lookup_key || "";
  const m = /^polaris_([a-z]+)_(monat|jahr|zusatz_baustelle|zusatz_baustelle_jahr)$/.exec(k);
  if (m && istPlan(m[1])) {
    return { plan: m[1], art: m[2] === "monat" || m[2] === "jahr" ? "basis" : "zusatz", intervall };
  }
  for (const p of PLAENE) {
    if (ALT_BASIS_ENV[p] && price.id === Deno.env.get(ALT_BASIS_ENV[p])) return { plan: p, art: "basis", intervall };
    if (ALT_ZUSATZ_ENV[p] && price.id === Deno.env.get(ALT_ZUSATZ_ENV[p])) return { plan: p, art: "zusatz", intervall };
  }
  return null;
}

// Aktuelle Price-ID zu einem Kennnamen (je Aufruf der Function zwischengespeichert)
const cache = new Map<string, string>();
export async function preisId(stripe: Stripe, schluessel: string): Promise<string | null> {
  if (cache.has(schluessel)) return cache.get(schluessel)!;
  const liste = await stripe.prices.list({ lookup_keys: [schluessel], active: true, limit: 1 });
  const id = liste.data[0]?.id ?? null;
  if (id) cache.set(schluessel, id);
  return id;
}
