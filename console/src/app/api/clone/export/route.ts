import { accordsDe } from "@/lib/accords";
import { origineAdmise } from "@/lib/admin/garde";
import { pret } from "@/lib/base";
import { cloneDe, exporterALaPorte, RefusPorte } from "@/lib/clone";
import { exportPermis } from "@/lib/clone-code";
import { sessionDuCompte } from "@/lib/clone-session";
import { recente } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

// Mes données (lot C1.4c) : tout ce que le clone garde, téléchargé par son titulaire seul (session, même origine), après la
// preuve d'identité de moins de 10 minutes, comme toute modification du compte (lot 4 de l'audit, B4) : la clé d'accès, le
// code de l'application ou un code de secours, ou un code reçu par e-mail pour un compte sans clé ni application
// (api/clone/preuve). Plus de mot de passe : un compte né de Google, Microsoft ou Apple n'en a pas. Sans preuve, 403 avec
// preuve: true (la fenêtre « Confirmez votre identité » s'ouvre, puis l'export repart). 5 exports par heure, comptés à part
// des essais de mot de passe (l'un n'épuise jamais l'autre). La console ne garde rien de ce qu'elle transmet ; elle y ajoute
// les accords qu'elle garde, elle (lib/accords.ts : le texte, sa version, l'heure, le retrait), que la porte ne connaît pas.

const repondre = (statut: number, corps: unknown) => Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });

type Session = { user: { id: string }; session: { preuveLe?: unknown; forteLe?: unknown } };

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = (await sessionDuCompte(requete)) as Session | null;
  const b = await pret();
  const lien = s ? await cloneDe(b, s.user.id) : undefined;
  if (!s || !lien) return refus(401, TC.erreurGenerale);
  if (!recente(s.session.preuveLe) && !recente(s.session.forteLe)) return repondre(403, { erreur: T.preuveAttendue, preuve: true });
  if (!(await exportPermis(b, s.user.id))) return refus(429, TC.erreurTropDeDemandes);
  try {
    const donnees = await exporterALaPorte(lien.titulaire);
    const accords = await accordsDe(b, s.user.id);
    const corps = donnees && typeof donnees === "object" && !Array.isArray(donnees) ? { ...donnees, accords } : donnees;
    return new Response(JSON.stringify(corps, null, 2), {
      headers: { "content-type": "application/json; charset=utf-8", "content-disposition": 'attachment; filename="mon-clone.json"', "cache-control": "no-store" },
    });
  } catch (e) {
    console.error("export du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503, TC.erreurGenerale);
  }
}
