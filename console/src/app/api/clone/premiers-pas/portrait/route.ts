import { origineAdmise } from "@/lib/admin/garde";
import { auClone, auCloneDepuis } from "@/lib/clone";
import { ID_OUTIL, LIMITES, lirePortrait } from "@/lib/clone-premiers-pas";
import { titulaireDuCompte } from "@/lib/clone-session";
import { lireJson } from "@/lib/corps-borne";
import { connection } from "next/server";
import { refus, refusDeLaPorte, SANS_CACHE } from "./commun";

// Le Portrait de l'onboarding K (écran 7, lot O5b) et la porte : POST lance le calcul (ou rend celui qui est gardé pour ce
// métier et ces outils), GET le relit pendant le calcul et à la reprise. Tout ce qui revient de la porte est relu champ par
// champ (lirePortrait) ; le POST relaie l'adresse du visiteur, signée (auCloneDepuis) : la porte borne les livrables par adresse.

/** Le métier et les outils (2 000 signes, 100 outils au plus), en octets : au-delà, la lecture s'arrête. */
const POIDS_MAX = 20_000;

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDuCompte(requete);
  if (!t) return refus(401);
  try {
    const p = lirePortrait(await auClone<unknown>(t.lien.titulaire, "/accueil/portrait"));
    return p ? Response.json(p, { headers: SANS_CACHE }) : refus(502);
  } catch (e) {
    return refusDeLaPorte(e, "portrait du clone");
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  // Jamais pour un autre compte que celui de l'onglet.
  const t = await titulaireDuCompte(requete, true);
  if (!t) return refus(401);
  const lu = await lireJson(requete, POIDS_MAX);
  if (lu === "trop") return refus(413);
  const c = lu?.corps as Record<string, unknown> | null | undefined;
  if (!c || typeof c.travail !== "string" || !Array.isArray(c.outils)) return refus(400);
  const travail = c.travail.trim().slice(0, LIMITES.travail);
  const outils = [...new Set(c.outils.filter((x): x is string => typeof x === "string" && ID_OUTIL.test(x)))].slice(0, LIMITES.outils);
  try {
    const p = lirePortrait(await auCloneDepuis<unknown>(t.lien.titulaire, "/accueil/portrait", { travail, outils }, requete.headers));
    return p ? Response.json(p, { headers: SANS_CACHE }) : refus(502);
  } catch (e) {
    return refusDeLaPorte(e, "calcul du portrait");
  }
}
