import { lireMotsDePasse, refusMotDePasse } from "@/lib/admin/compte";
import { origineAdmise } from "@/lib/admin/garde";
import { Refus } from "@/lib/agents";
import { auth, exigerPreuve } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe, revoquerClone } from "@/lib/clone";
import { contexteDe, noterActivite } from "@/lib/clone-activite";
import { essaiPermis } from "@/lib/clone-code";
import { sessionDuCompte } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { confirme } from "@/lib/donnees/recopie";
import { aUnMotDePasse } from "@/lib/fournisseurs";
import { PREUVE_ATTENDUE } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

// Changer le mot de passe d'un clone (docs/clone-agent/24, étape 1, et « Ce n'était pas moi ») : la preuve d'identité de
// moins de 10 minutes (Better Auth la demande, lib/auth.ts : 403 avec preuve: true), puis le mot de passe actuel et le
// nouveau. « Déconnecter les autres appareils » (autres) ferme toutes les autres sessions ; celles de la porte se révoquent
// toujours. L'activité du clone le note, et un courriel prévient (lib/auth.ts). Créer le premier mot de passe d'un compte né
// d'un fournisseur ferme aussi les autres appareils, coché d'abord (après « Ce n'était pas moi », lot 4 de l'audit).

const repondre = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });

const codeDe = (e: unknown) => ((e as { body?: { code?: unknown } } | null)?.body?.code as string | undefined) ?? undefined;

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = await sessionDuCompte(requete);
  const b = await pret();
  if (!s || !(await cloneDe(b, s.user.id))) return refus(401, TC.erreurGenerale);
  const c = (await jsonBorne(requete)) as { actuel?: unknown; nouveau?: unknown; autres?: unknown; creer?: unknown } | null;
  // 5 essais de mot de passe par heure, comme l'effacement.
  if (!(await essaiPermis(b, s.user.id))) return refus(429, TC.erreurTropDeDemandes);
  // Un compte né de Google, Microsoft ou Apple crée son premier mot de passe : la preuve d'identité de moins de 10 minutes
  // (setPassword n'est appelé que d'ici : Better Auth ne la demande pas), sans mot de passe actuel ; l'activité du clone le
  // note, et un e-mail prévient.
  if (c?.creer === true) {
    if (await aUnMotDePasse(b, s.user.id)) return refus(409, TC.erreurGenerale);
    const nouveau = typeof c.nouveau === "string" ? c.nouveau : "";
    if (nouveau.length < 8 || nouveau.length > 128) return refus(400, TC.erreurMotDePasseCourt);
    try {
      await exigerPreuve(b, s as Parameters<typeof exigerPreuve>[1], "/set-password", Date.now(), "clone");
      await auth().api.setPassword({ body: { newPassword: nouveau }, headers: requete.headers });
    } catch (e) {
      if (codeDe(e) === PREUVE_ATTENDUE) return repondre(403, { erreur: T.preuveAttendue, preuve: true });
      console.error("mot de passe créé :", codeDe(e) ?? "panne");
      return refus(503, TC.erreurGenerale);
    }
    await noterActivite(b, s.user.id, "mot_de_passe_cree", contexteDe(requete.headers));
    if (c.autres !== false) {
      const contexte = await auth().$context;
      for (const l of await b.tous<{ id: string; token: string }>('SELECT id, token FROM session WHERE "userId" = ?', s.user.id))
        if (l.id !== s.session.id) await contexte.internalAdapter.deleteSession(l.token);
      await revoquerClone(b, s.user.id);
    }
    // D3 (phase 6 de la base, lot 4) : le mot de passe créé et les sessions fermées ne sont acquittés que recopiés.
    if (!(await confirme())) return refus(503, TC.erreurGenerale);
    return repondre(204);
  }
  let entetes: Headers;
  try {
    const { actuel, nouveau } = lireMotsDePasse(c);
    ({ headers: entetes } = await auth()
      .api.changePassword({ body: { currentPassword: actuel, newPassword: nouveau, revokeOtherSessions: c?.autres !== false }, headers: requete.headers, returnHeaders: true })
      .catch(refusMotDePasse));
  } catch (e) {
    if (e instanceof Refus) return refus(e.statut, e.message);
    if (codeDe(e) === PREUVE_ATTENDUE) return repondre(403, { erreur: T.preuveAttendue, preuve: true });
    console.error("mot de passe du clone :", e instanceof Error ? e.message : "panne");
    return refus(503, TC.erreurGenerale);
  }
  // Avec les autres appareils déconnectés, Better Auth remplace aussi la session de ce navigateur : son nouveau cookie repart
  // avec la réponse.
  const r = repondre(204);
  for (const cookie of entetes.getSetCookie()) r.headers.append("set-cookie", cookie);
  return r;
}
