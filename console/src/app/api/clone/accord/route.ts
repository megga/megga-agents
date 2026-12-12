import { pret } from "@/lib/base";
import { auClone, RefusPorte } from "@/lib/clone";
import { prendreAccord } from "@/lib/clone-accord";
import { ETAT_ACCORD } from "@/lib/clone-cle";

// Le rappel de WooCommerce (sous-lot 26.8), à l'adresse que le clone donne à la boutique (ACCORD_RAPPEL) : une route publique, appelée par la boutique du titulaire, de serveur à serveur,
// avant qu'elle ne le ramène sur la page de retour. Elle porte la clé créée pour MEGGA ({ key_id, user_id, consumer_key,
// consumer_secret, key_permissions }). user_id est l'état que le clone a mis dans la page d'accord, et doit être celui de
// l'adresse de rappel ; l'état mène au titulaire (lib/clone-accord.ts), une fois, 10 minutes. La clé va au clone, qui la garde
// chiffrée en attente, sans la vérifier ni consommer l'état (contrat révisé, A) : seul le retour dans le navigateur du
// titulaire, sous sa session, la confirme. Ici, rien ne la garde ni ne la journalise. 200 seulement si le clone l'a gardée :
// sinon WooCommerce supprime la clé.

const SANS_CACHE = { "cache-control": "no-store" };
const non = (statut: number) => Response.json({}, { status: statut, headers: SANS_CACHE });

/** Le plus long corps de rappel admis, en octets : un petit JSON. */
const RAPPEL_MAX = 4000;

/**
 * Le corps d'un rappel : annoncé (content-length, RAPPEL_MAX octets au plus) et lu en flux jusqu'à l'annonce, jamais au-delà,
 * même si elle ment. null sans longueur annoncée, au-delà, ou s'il n'est pas un objet JSON.
 */
async function corps(requete: Request): Promise<Record<string, unknown> | null> {
  const annonce = requete.headers.get("content-length");
  const n = annonce !== null && /^\d{1,6}$/.test(annonce) ? Number(annonce) : -1;
  if (n <= 0 || n > RAPPEL_MAX || !requete.body) return null;
  const lecteur = requete.body.getReader();
  const morceaux: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      total += value.byteLength;
      // Jamais plus que l'annonce, jamais plus que RAPPEL_MAX.
      if (total > n) {
        await lecteur.cancel().catch(() => undefined);
        return null;
      }
      morceaux.push(value);
    }
  } catch {
    return null;
  }
  const octets = new Uint8Array(total);
  let i = 0;
  for (const m of morceaux) {
    octets.set(m, i);
    i += m.byteLength;
  }
  try {
    const v = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(octets)) as unknown;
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
    const r = await auClone<{ attente?: unknown }>(titulaire, "/applications/accord/retour", { etat, consumer_key, consumer_secret }, process.env, 30_000);
    // La clé gardée en attente de la confirmation du titulaire : la boutique peut le ramener sur la page de retour.
    if (r?.attente !== true) {
      console.error("rappel d'une page d'accord : réponse inattendue");
      return non(502);
    }
    return Response.json({}, { headers: SANS_CACHE });
  } catch (e) {
    // Un second rappel : le clone garde la première clé reçue, la boutique n'a rien à refaire.
    if (e instanceof RefusPorte && e.statut === 400 && /clé déjà reçue/.test(e.message)) return Response.json({}, { headers: SANS_CACHE });
    // Le statut seul : ni l'état, ni la clé.
    const statut = e instanceof RefusPorte ? e.statut : 503;
    console.error("rappel d'une page d'accord :", statut);
    return non(statut === 400 || statut === 429 ? 400 : 502);
  }
}
