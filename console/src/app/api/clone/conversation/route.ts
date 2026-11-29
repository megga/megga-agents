import { auClone, RefusPorte } from "@/lib/clone";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";

// La conversation du titulaire avec son clone (lot C1.5b) : lue à la porte, au nom du titulaire seul ; la console n'en garde
// rien. ?avant=<id> pour remonter.

type Echange = { id: number; auteur: "titulaire" | "clone"; canal: string; texte: string; le: string };
const refus = (statut: number) => Response.json({ erreur: TC.erreurGenerale }, { status: statut, headers: { "cache-control": "no-store" } });

export async function GET(requete: Request): Promise<Response> {
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const avant = Number(new URL(requete.url).searchParams.get("avant"));
  try {
    const echanges = await auClone<Echange[]>(t.lien.titulaire, `/conversation${Number.isInteger(avant) && avant > 0 ? `?avant=${avant}` : ""}`);
    return Response.json({ echanges }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("conversation du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}
