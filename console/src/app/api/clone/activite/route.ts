import { lireMotsDePasse, refusMotDePasse } from "@/lib/admin/compte";
import { origineAdmise } from "@/lib/admin/garde";
import { Refus } from "@/lib/agents";
import { auth, sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe, revoquerClone } from "@/lib/clone";
import { noterActivite } from "@/lib/clone-activite";
import { essaiPermis } from "@/lib/clone-code";
import { navigateurDe } from "@/lib/navigateur";
import { TC } from "@/lib/textes-clone";

// « Ce n'était pas moi » (docs/clone-agent/24, étape 3), depuis Activité et appareils :
// - « pas-moi » : un autre appareil du compte est déconnecté tout de suite, et toutes les sessions de la porte avec lui. Sans
//   preuve d'identité : c'est le geste d'urgence de la personne, il ne donne rien à un voleur qu'il n'ait déjà.
// - « mot-de-passe » : puis le changement de mot de passe, l'actuel à l'appui ; toutes les autres sessions se ferment.
// L'un et l'autre s'écrivent à l'activité du clone (le mot de passe par Better Auth, lib/auth.ts).

const repondre = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = await sessionDe(requete);
  const b = await pret();
  if (!s || !(await cloneDe(b, s.user.id))) return refus(401, TC.erreurGenerale);
  const c = (await requete.json().catch(() => null)) as { geste?: unknown; session?: unknown; actuel?: unknown; nouveau?: unknown } | null;

  if (c?.geste === "pas-moi") {
    const id = typeof c.session === "string" ? c.session : "";
    const autre = await b.un<{ token: string; userAgent: string | null; ville: string | null }>(
      'SELECT token, "userAgent", ville FROM session WHERE id = ? AND "userId" = ?',
      id,
      s.user.id,
    );
    // Seulement un autre appareil de ce compte : celui-ci se déconnecte par le menu.
    if (!autre || id === s.session.id) return refus(404, TC.erreurGenerale);
    await (await auth().$context).internalAdapter.deleteSession(autre.token);
    await revoquerClone(b, s.user.id);
    await noterActivite(b, s.user.id, "pas_moi", { appareil: navigateurDe(autre.userAgent), ...(autre.ville ? { ville: autre.ville } : {}) });
    return repondre(204);
  }

  if (c?.geste === "mot-de-passe") {
    // 5 essais de mot de passe par heure, comme l'effacement.
    if (!(await essaiPermis(b, s.user.id))) return refus(429, TC.erreurTropDeDemandes);
    let entetes: Headers;
    try {
      const { actuel, nouveau } = lireMotsDePasse(c);
      ({ headers: entetes } = await auth()
        .api.changePassword({ body: { currentPassword: actuel, newPassword: nouveau, revokeOtherSessions: true }, headers: requete.headers, returnHeaders: true })
        .catch(refusMotDePasse));
    } catch (e) {
      if (e instanceof Refus) return refus(e.statut, e.message);
      console.error("mot de passe du clone :", e instanceof Error ? e.message : "panne");
      return refus(503, TC.erreurGenerale);
    }
    // Better Auth remplace aussi la session de ce navigateur : son nouveau cookie repart avec la réponse.
    const r = repondre(204);
    for (const cookie of entetes.getSetCookie()) r.headers.append("set-cookie", cookie);
    return r;
  }

  return refus(400, TC.erreurChamps);
}
