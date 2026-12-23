import { noterAccords } from "@/lib/accords";
import { origineAdmise } from "@/lib/admin/garde";
import { pret } from "@/lib/base";
import { auClone, RefusPorte } from "@/lib/clone";
import { fournisseurDe, SERVICES, type Service } from "@/lib/clone-accueil";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";

// Le lien de consentement pour brancher un compte (Google au lot C2.3, Microsoft au lot C4.5 du clone) : le titulaire branche
// lui-même, sans MEGGA. Seule une adresse de l'écran de consentement du fournisseur repart vers le navigateur. Une boîte mail
// (Gmail, Outlook) demande d'abord l'accord exprès pour les données sensibles (lot 1 de l'audit ; politique, § 3), gardé avec
// sa version et son heure (lib/accords.ts), aussi pour l'autorisation d'agir (la boîte est rouverte) ; l'agenda n'en demande
// pas. L'accord n'est noté qu'une fois l'adresse du fournisseur reçue et vérifiée, avant de la rendre au navigateur.

/** L'écran de consentement de chaque fournisseur (dans le parcours de bout en bout, le faux fournisseur). */
const ECRANS = {
  google: () => process.env.GOOGLE_COMPTES_URL || "https://accounts.google.com",
  microsoft: () => process.env.MICROSOFT_COMPTES_URL || "https://login.microsoftonline.com",
};

const origineDe = (u: string): string | null => {
  try {
    return new URL(u).origin;
  } catch {
    return null;
  }
};

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { service?: unknown; ecriture?: unknown; accord?: unknown } | null;
  if (!SERVICES.includes(c?.service as Service)) return refus(400, TC.erreurChamps);
  const boite = c!.service === "gmail" || c!.service === "outlook";
  if (boite && c!.accord !== true) return refus(400, TC.erreurChamps);
  try {
    // ecriture (lot C4.2) : l'autorisation d'agir, en plus de la lecture, demandée par le titulaire lui-même.
    const { url } = await auClone<{ url?: string }>(t.lien.titulaire, "/comptes/lien", { service: c!.service, ...(c!.ecriture === true ? { ecriture: true } : {}) });
    // L'écran de consentement du fournisseur de ce service, et rien d'autre : la même origine exacte. Une comparaison de
    // début de texte laisserait passer « accounts.google.com.ailleurs.fr ».
    const f = fournisseurDe(c!.service as Service);
    if (typeof url !== "string" || origineDe(url) !== origineDe(ECRANS[f]())) return refus(503);
    if (boite) await noterAccords(await pret(), t.utilisateur, ["boite"]);
    return Response.json({ url }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    return statut === 400 ? refus(400, TC.erreurBranchement) : refus(503);
  }
}
