import { origineAdmise } from "@/lib/admin/garde";
import { auClone, auCloneDepuis } from "@/lib/clone";
import { ID_OUTIL, LIMITES, lirePortrait } from "@/lib/clone-premiers-pas";
import { titulaireDuCompte } from "@/lib/clone-session";
import { connection } from "next/server";
import { refus, refusDeLaPorte, SANS_CACHE } from "./commun";

// Le Portrait de l'onboarding K (écran 7, lot O5b) et la porte : POST lance le calcul (ou rend celui qui est gardé pour ce
// métier et ces outils), GET le relit pendant le calcul et à la reprise. Tout ce qui revient de la porte est relu champ par
// champ (lirePortrait) ; le POST relaie l'adresse du visiteur, signée (auCloneDepuis) : la porte borne les livrables par adresse.

/** Le métier et les outils (2 000 signes, 100 outils au plus) : un envoi plus lourd n'est pas lu. */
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
  if (Number(requete.headers.get("content-length") ?? 0) > POIDS_MAX) return refus(413);
  const brut = await requete.text().catch(() => "");
  if (brut.length > POIDS_MAX) return refus(413);
  let c: Record<string, unknown> | null = null;
  try {
    const v = JSON.parse(brut) as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) c = v as Record<string, unknown>;
  } catch {
    // illisible
  }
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
