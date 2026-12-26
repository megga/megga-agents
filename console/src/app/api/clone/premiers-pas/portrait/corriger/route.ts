import { origineAdmise } from "@/lib/admin/garde";
import { auCloneDepuis } from "@/lib/clone";
import { BORNES_PORTRAIT, lirePortrait } from "@/lib/clone-premiers-pas";
import { titulaireDuCompte } from "@/lib/clone-session";
import { lireJson } from "@/lib/corps-borne";
import { refus, refusDeLaPorte, SANS_CACHE } from "../commun";

// « Corriger » du livrable au Portrait (lot O5b) : la correction du client (500 signes au plus) part à la porte, qui ne refait
// que le livrable, la dernière génération du compte (POST /accueil/portrait/corriger, l'adresse relayée et signée).

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDuCompte(requete, true);
  if (!t) return refus(401);
  const lu = await lireJson(requete, 4_000);
  if (lu === "trop") return refus(413);
  const c = lu?.corps as { correction?: unknown } | null | undefined;
  const correction = typeof c?.correction === "string" ? c.correction.trim() : "";
  if (!correction || correction.length > BORNES_PORTRAIT.correction) return refus(400);
  try {
    const p = lirePortrait(await auCloneDepuis<unknown>(t.lien.titulaire, "/accueil/portrait/corriger", { correction }, requete.headers));
    return p ? Response.json(p, { headers: SANS_CACHE }) : refus(502);
  } catch (e) {
    return refusDeLaPorte(e, "correction du livrable");
  }
}
