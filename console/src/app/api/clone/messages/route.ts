import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { cartesConnexion } from "@/lib/clone-outils";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";

// Un message du titulaire à son clone (lot C1.5b) : remis à la porte, au nom du titulaire seul ; seule la réponse revient
// (ni la route ni le détail des actions), avec ses cartes d'applications à connecter, relues (lib/clone-outils.ts). La
// console n'en garde rien. Un tour peut prendre du temps : 2 minutes au plus.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await requete.json().catch(() => null)) as { texte?: unknown } | null;
  const texte = typeof c?.texte === "string" ? c.texte.trim() : "";
  if (!texte || texte.length > 4000) return refus(400, TC.erreurChamps);
  try {
    const r = await auClone<{ reponse?: string; cartes?: unknown; attente?: unknown }>(t.lien.titulaire, "/messages", { texte }, process.env, 120_000);
    const cartes = cartesConnexion(r.cartes).map((c) => ({ genre: "connexion" as const, ...c }));
    // Le clone qui attend (lot 3 de l'audit, 3.5) : l'écran se relit, l'avis de l'argent en tête et sans saisie.
    const attente = typeof r.attente === "string" && /^[a-z]{1,20}$/.test(r.attente) ? { attente: r.attente } : {};
    return Response.json({ reponse: r.reponse ?? "", ...(cartes.length ? { cartes } : {}), ...attente }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    console.error("message au clone :", statut);
    if (statut === 429) return refus(429, TC.erreurTropVite);
    return statut === 400 ? refus(400) : refus(503);
  }
}
