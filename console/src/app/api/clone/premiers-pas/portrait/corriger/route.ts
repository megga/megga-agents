import { origineAdmise } from "@/lib/admin/garde";
import { auCloneDepuis } from "@/lib/clone";
import { BORNES_PORTRAIT, lirePortrait } from "@/lib/clone-premiers-pas";
import { titulaireDuCompte } from "@/lib/clone-session";
import { refus, refusDeLaPorte, SANS_CACHE } from "../commun";

// « Corriger » du livrable au Portrait (lot O5b) : la correction du client (500 signes au plus) part à la porte, qui ne refait
// que le livrable, la dernière génération du compte (POST /accueil/portrait/corriger, l'adresse relayée et signée).

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDuCompte(requete, true);
  if (!t) return refus(401);
  if (Number(requete.headers.get("content-length") ?? 0) > 4_000) return refus(413);
  const brut = await requete.text().catch(() => "");
  if (brut.length > 4_000) return refus(413);
  let correction = "";
  try {
    const v = JSON.parse(brut) as { correction?: unknown } | null;
    if (v && typeof v.correction === "string") correction = v.correction.trim();
  } catch {
    // illisible
  }
  if (!correction || correction.length > BORNES_PORTRAIT.correction) return refus(400);
  try {
    const p = lirePortrait(await auCloneDepuis<unknown>(t.lien.titulaire, "/accueil/portrait/corriger", { correction }, requete.headers));
    return p ? Response.json(p, { headers: SANS_CACHE }) : refus(502);
  } catch (e) {
    return refusDeLaPorte(e, "correction du livrable");
  }
}
