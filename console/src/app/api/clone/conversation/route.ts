import { auClone, RefusPorte } from "@/lib/clone";
import { piecesDe } from "@/lib/clone-pieces";
import { cartesDuFil } from "@/lib/clone-routines";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";

// La conversation du titulaire avec son clone (lot C1.5b) : lue à la porte, au nom du titulaire seul ; la console n'en garde
// rien. ?avant=<id> pour remonter. Les pièces jointes d'un message (lot H) : leur nom, leur taille et leur type, relus
// (lib/clone-pieces.ts) ; jamais leur contenu, que la porte ne rend pas. Les cartes d'une réponse : celles que l'écran montre,
// relues (les applications à connecter, lib/clone-outils.ts ; les routines proposées, lib/clone-routines.ts), aucune autre ;
// un logo d'une autre adresse que /logos/ (gardé avant le sous-lot 26.1, chez le fournisseur de connexions) n'arrive jamais
// au navigateur.

type Echange = { id: number; auteur: "titulaire" | "clone"; canal: string; texte: string; le: string; pieces?: unknown; cartes?: unknown };
const refus = (statut: number) => Response.json({ erreur: TC.erreurGenerale }, { status: statut, headers: { "cache-control": "no-store" } });

/** Un échange tel que la porte le rend, ses pièces et ses cartes relues ; sans pièce ni carte, le champ n'est pas rendu. */
function relu(e: Echange): Echange {
  if (!e || typeof e !== "object" || (e.pieces === undefined && e.cartes === undefined)) return e;
  const { pieces, cartes, ...reste } = e;
  const l = pieces === undefined ? [] : piecesDe(pieces);
  const c = cartes === undefined ? [] : cartesDuFil(cartes);
  return { ...reste, ...(l.length ? { pieces: l } : {}), ...(c.length ? { cartes: c } : {}) };
}

export async function GET(requete: Request): Promise<Response> {
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const avant = Number(new URL(requete.url).searchParams.get("avant"));
  try {
    const lus = await auClone<Echange[]>(t.lien.titulaire, `/conversation${Number.isInteger(avant) && avant > 0 ? `?avant=${avant}` : ""}`);
    const echanges = Array.isArray(lus) ? lus.map(relu) : [];
    return Response.json({ echanges }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("conversation du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}
