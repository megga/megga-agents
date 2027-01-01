import { auClone, RefusPorte } from "@/lib/clone";
import { piecesDe } from "@/lib/clone-pieces";
import { photosDe } from "@/lib/clone-photos";
import { cartesDuFil } from "@/lib/clone-routines";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// La lecture d'une conversation à la porte, pour le clone (/conversation) comme pour un agent (/agents/:id/conversation,
// docs/clones-et-agents.md, lot 2) : au nom du titulaire seul ; la console n'en garde rien. ?avant=<id> pour remonter. Les
// pièces jointes d'un message (lot H) : leur nom, leur taille et leur type, relus (lib/clone-pieces.ts) ; jamais leur contenu,
// que la porte ne rend pas. Ses photos d'une annonce (lib/clone-photos.ts) : leur identifiant et leurs dimensions. Les cartes d'une réponse : celles que l'écran montre, relues (les tâches confiées à un
// agent, lib/clone-confiee.ts ; les applications à connecter,
// lib/clone-outils.ts ; les routines proposées, lib/clone-routines.ts), aucune autre ; un logo d'une autre adresse que /logos/
// (gardé avant le sous-lot 26.1, chez le fournisseur de connexions) n'arrive jamais au navigateur.

/** `le` devient facultatif après relecture : une date que la console ne sait pas lire n'est pas rendue au navigateur. */
type Echange = { id: number; auteur: "titulaire" | "clone"; canal: string; texte: string; le?: string; pieces?: unknown; photos?: unknown; cartes?: unknown };
const refus = (statut: number) => Response.json({ erreur: TC.erreurGenerale }, { status: statut, headers: { "cache-control": "no-store" } });

/**
 * La date d'un échange, relue : un instant complet, normalisé, ou rien. L'écran s'en sert pour couper le fil par journée
 * (components/clone, `.jour`), dans le fuseau du titulaire. Une date sans heure (« 2026-12-12 ») se lirait à minuit en
 * temps universel, donc la veille pour qui vit à l'ouest : mieux vaut pas d'intitulé qu'un intitulé faux, et l'écran
 * sait laisser un message sans date sous l'intitulé en cours.
 */
function dateRelue(le: unknown): string | undefined {
  if (typeof le !== "string" || !/\dT\d/.test(le)) return undefined;
  const d = new Date(le);
  // Une année hors de 1970 à 9999 n'est pas une date de message, et aux bords de la plage des dates le calcul du jour
  // local rendrait NaN dans l'écran.
  const a = d.getUTCFullYear();
  return Number.isNaN(a) || a < 1970 || a > 9999 ? undefined : d.toISOString();
}

/** Un échange tel que la porte le rend, sa date, ses pièces, ses photos et ses cartes relues ; un champ vide n'est pas rendu. */
function relu(e: Echange): Echange {
  if (!e || typeof e !== "object") return e;
  const { pieces, photos, cartes, le, ...reste } = e;
  const quand = dateRelue(le);
  const l = pieces === undefined ? [] : piecesDe(pieces);
  const p = photosDe(photos);
  const c = cartes === undefined ? [] : cartesDuFil(cartes);
  return { ...reste, ...(quand ? { le: quand } : {}), ...(l.length ? { pieces: l } : {}), ...(p.length ? { photos: p } : {}), ...(c.length ? { cartes: c } : {}) };
}

/**
 * La conversation lue à la porte (`chemin` : /conversation, ou /agents/:id/conversation) et relue. Un agent que la porte ne
 * connaît pas : 404, pour que l'écran le dise au lieu d'une panne.
 */
export async function lireConversation(requete: Request, chemin: string): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const avant = Number(new URL(requete.url).searchParams.get("avant"));
  try {
    const lus = await auClone<Echange[]>(t.lien.titulaire, `${chemin}${Number.isInteger(avant) && avant > 0 ? `?avant=${avant}` : ""}`);
    const echanges = Array.isArray(lus) ? lus.map(relu) : [];
    return Response.json({ echanges }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof RefusPorte && e.statut === 404) return refus(404);
    console.error("conversation du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}
