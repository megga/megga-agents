import { origineAdmise } from "@/lib/admin/garde";
import { auth } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe, revoquerClone } from "@/lib/clone";
import { contexteDe, noterActivite } from "@/lib/clone-activite";
import { confirme } from "@/lib/donnees/recopie";
import { sessionDuCompte } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { navigateurDe } from "@/lib/navigateur";
import { TC } from "@/lib/textes-clone";

// Les appareils connectés d'un clone (docs/clone-agent/24, étapes 1 et 3), depuis Activité et appareils :
// - « pas-moi » : un autre appareil du compte est déconnecté tout de suite, et toutes les sessions de la porte avec lui ; puis
//   l'écran ouvre le changement de mot de passe (api/clone/mot-de-passe).
// - « deconnecter » : un autre appareil, sans plus ; « deconnecter-autres » : tous les autres.
// Sans preuve d'identité : ce sont les gestes d'urgence de la personne, ils ne donnent rien à un voleur qu'il n'ait déjà.
// Chacun s'écrit à l'activité du clone, et un courriel prévient (lib/clone-activite.ts).

const repondre = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = await sessionDuCompte(requete);
  const b = await pret();
  if (!s || !(await cloneDe(b, s.user.id))) return refus(401, TC.erreurGenerale);
  const c = (await jsonBorne(requete)) as { geste?: unknown; session?: unknown } | null;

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
    // D3 (phase 6 de la base, lot 4) : une session fermée n'est acquittée que recopiée (sous l'option B ; sinon, 503).
    if (!(await confirme())) return refus(503, TC.erreurGenerale);
    return repondre(204);
  }

  if (c?.geste === "deconnecter") {
    const id = typeof c.session === "string" ? c.session : "";
    const autre = await b.un<{ token: string }>('SELECT token FROM session WHERE id = ? AND "userId" = ?', id, s.user.id);
    if (!autre || id === s.session.id) return refus(404, TC.erreurGenerale);
    await (await auth().$context).internalAdapter.deleteSession(autre.token);
    await revoquerClone(b, s.user.id);
    await noterActivite(b, s.user.id, "appareil_deconnecte", contexteDe(requete.headers));
    // D3 (phase 6 de la base, lot 4) : une session fermée n'est acquittée que recopiée (sous l'option B ; sinon, 503).
    if (!(await confirme())) return refus(503, TC.erreurGenerale);
    return repondre(204);
  }

  if (c?.geste === "deconnecter-autres") {
    const contexte = await auth().$context;
    for (const l of await b.tous<{ id: string; token: string }>('SELECT id, token FROM session WHERE "userId" = ?', s.user.id))
      if (l.id !== s.session.id) await contexte.internalAdapter.deleteSession(l.token);
    await revoquerClone(b, s.user.id);
    await noterActivite(b, s.user.id, "sessions_fermees", contexteDe(requete.headers));
    // D3 (phase 6 de la base, lot 4) : une session fermée n'est acquittée que recopiée (sous l'option B ; sinon, 503).
    if (!(await confirme())) return refus(503, TC.erreurGenerale);
    return repondre(204);
  }

  return refus(400, TC.erreurChamps);
}
