import { pret } from "@/lib/base";
import { auClone, RefusPorte } from "@/lib/clone";
import { prendreAccord } from "@/lib/clone-accord";
import { ETAT_ACCORD } from "@/lib/clone-cle";

// Le rappel de WooCommerce (sous-lot 26.8), à l'adresse que le clone donne à la boutique (ACCORD_RAPPEL) : une route publique, appelée par la boutique du titulaire, de serveur à serveur,
// avant qu'elle ne le ramène sur la page de retour. Elle porte la clé créée pour MEGGA ({ key_id, user_id, consumer_key,
// consumer_secret, key_permissions }). user_id est l'état que le clone a mis dans la page d'accord, et doit être celui de
// l'adresse de rappel ; l'état mène au titulaire (lib/clone-accord.ts), une fois, 10 minutes. La clé va au clone, qui la
// vérifie et la chiffre ; ici, rien ne la garde ni ne la journalise. 200 seulement si le clone a connecté : sinon WooCommerce
// supprime la clé.

const SANS_CACHE = { "cache-control": "no-store" };
const non = (statut: number) => Response.json({}, { status: statut, headers: SANS_CACHE });

/** Le corps d'un rappel : un petit JSON, jamais plus de 4 000 caractères. */
async function corps(requete: Request): Promise<Record<string, unknown> | null> {
  const t = await requete.text().catch(() => "");
  if (!t || t.length > 4000) return null;
  try {
    const v = JSON.parse(t) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function POST(requete: Request): Promise<Response> {
  const etat = new URL(requete.url).searchParams.get("etat") ?? "";
  if (!ETAT_ACCORD.test(etat)) return non(400);
  const c = await corps(requete);
  // L'état de la page d'accord, rendu par la boutique, doit être celui de l'adresse de rappel.
  if (!c || (typeof c.user_id !== "string" && typeof c.user_id !== "number") || String(c.user_id) !== etat) return non(400);
  const consumer_key = typeof c.consumer_key === "string" && /^ck_[0-9A-Fa-f]{40}$/.test(c.consumer_key) ? c.consumer_key : null;
  const consumer_secret = typeof c.consumer_secret === "string" && /^cs_[0-9A-Fa-f]{40}$/.test(c.consumer_secret) ? c.consumer_secret : null;
  if (!consumer_key || !consumer_secret) return non(400);
  const titulaire = await prendreAccord(await pret(), etat);
  if (!titulaire) return non(400);
  try {
    await auClone(titulaire, "/applications/accord/retour", { etat, consumer_key, consumer_secret }, process.env, 30_000);
    return Response.json({ ok: true }, { headers: SANS_CACHE });
  } catch (e) {
    // Le statut seul : ni l'état, ni la clé.
    const statut = e instanceof RefusPorte ? e.statut : 503;
    console.error("rappel d'une page d'accord :", statut);
    return non(statut === 400 || statut === 429 ? 400 : 502);
  }
}
