import { origineAdmise } from "@/lib/admin/garde";
import { auCloneDepuis, RefusPorte } from "@/lib/clone";
import { lireSession, refusDe, type ReponseDictee } from "@/lib/clone-dictee";
import { titulaireDuCompte } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";

// La dictée de l'écran 3 (lot O4) : un jeton de la transcription en direct pour une tranche de 30 s (POST /dictee/jeton
// de la porte, clone/src/porte/dictee.ts), demandé avec l'adresse du visiteur (auCloneDepuis), jamais avec celle du serveur.
// Le navigateur ne reçoit que l'adresse de la session, relue, et ses secondes ; ou le genre du refus. Aucun corps n'est lu :
// la durée d'une tranche est fixée ici.

const SANS_CACHE = { "cache-control": "no-store" };
/**
 * Chaque jeton réserve sa durée entière : 30 s à la fois, une autre si la personne parle encore. Des démarrages courts
 * entament moins les plafonds du compte et de l'adresse (relecture du 20.12.2026).
 */
const SECONDES = 30;

const rendre = (corps: ReponseDictee, statut: number) => Response.json(corps, { status: statut, headers: SANS_CACHE });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return Response.json({ erreur: TC.erreurGenerale }, { status: 403, headers: SANS_CACHE });
  const t = await titulaireDuCompte(requete, true);
  if (!t) return Response.json({ erreur: TC.erreurGenerale }, { status: 401, headers: SANS_CACHE });
  try {
    const session = lireSession(await auCloneDepuis<unknown>(t.lien.titulaire, "/dictee/jeton", { secondes: SECONDES }, requete.headers));
    if (!session) {
      console.error("dictée : réponse inattendue de la porte");
      return rendre({ refus: "indisponible" }, 503);
    }
    return rendre(session, 200);
  } catch (e) {
    const { refus } = e instanceof RefusPorte ? refusDe(e.statut, e.code, e.epuise) : refusDe(0, undefined, undefined);
    // Un plafond est un refus attendu ; le reste, une panne à voir (jamais le corps de la porte).
    if (refus === "indisponible") console.error("dictée :", e instanceof RefusPorte ? `${e.statut} ${e.code ?? ""}`.trim() : "panne");
    return rendre({ refus }, refus === "indisponible" ? 503 : 429);
  }
}
