import "server-only";
import { auth, ECHECS_PREUVE_MAX, echecPreuve } from "./auth";
import { cleDeCode, codeVivant, demandePermise, nouveauCode, oublierCode, verifierCode } from "./clone-code";
import type { ThemeCourriel } from "./clone-theme";
import { envoyerCourriel } from "./courriel-modele";
import type { Base } from "./donnees/base";
import { confirme } from "./donnees/recopie";
import { TC } from "./textes-clone";

// La preuve d'identité par un code reçu à l'adresse du compte, pour un compte sans clé d'accès ni application : celle d'un
// clone (api/clone/preuve) et celle d'un membre de l'équipe (api/admin/compte/preuve), au même contrat, que lit la fenêtre
// de la preuve (components/compte/preuve.tsx).
// - « envoyer » : le code part (c-preuve). Un code qui vaut encore n'est pas renvoyé : 200 { courriel, deja: true }, rien ne
//   part ; « renvoyer » en envoie toujours un neuf, qui remplace l'autre : 200 { courriel }. 5 envois par heure et par adresse
//   IP, et par adresse e-mail (429). Un e-mail qui ne part pas emporte son code (503).
// - « verifier » : le bon code marque la session (marques), 204. Un mauvais code : 400 { erreur }, avec mort: true quand plus
//   aucun code ne vaut (expiré, ou ses 5 essais passés). 5 mauvais codes d'affilée dans la session la ferment (fermer, puis
//   401 { erreur } ; 503 si la recopie ne confirme pas la fermeture).
// - un autre geste : 400 { erreur }.
// Qui a droit à ce code (la session, le compte, ses facteurs) se vérifie avant, dans la route.

/** Une réponse jamais gardée en cache, vide (204) ou en JSON. */
export const reponsePreuve = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
export const refusPreuve = (statut: number, erreur: string) => reponsePreuve(statut, { erreur });

export type OptionsPreuveCourriel = {
  b: Base;
  requete: Request;
  session: { user: { id: string; email: string }; session: { token: string } };
  corps: unknown;
  /** Le thème de l'e-mail du code. */
  theme: () => Promise<ThemeCourriel>;
  /** Les marques que pose un bon code, à cette heure-là. */
  marques: (maintenant: Date) => Record<string, unknown>;
  /** Après la fermeture de la session au cinquième mauvais code : ce que le compte ferme ou note en plus, une seule fois. */
  fermer: () => Promise<void>;
};

export async function preuveParCourriel(o: OptionsPreuveCourriel): Promise<Response> {
  const { b, requete, session: s } = o;
  const c = (o.corps && typeof o.corps === "object" ? o.corps : null) as { geste?: unknown; code?: unknown; renvoyer?: unknown } | null;
  const courriel = s.user.email.toLowerCase();
  const cle = cleDeCode("preuve", s.user.id, courriel);

  if (c?.geste === "envoyer") {
    if (c.renvoyer !== true && (await codeVivant(b, cle))) return reponsePreuve(200, { courriel, deja: true });
    const ip = requete.headers.get("x-forwarded-for")?.split(",")[0].trim() || "inconnue";
    if (!(await demandePermise(b, ip, courriel))) return refusPreuve(429, TC.erreurTropDeDemandes);
    const code = await nouveauCode(b, cle);
    try {
      // « Confirmer votre identité » (c-preuve).
      await envoyerCourriel(courriel, { id: "c-preuve", code }, await o.theme());
    } catch (e) {
      console.error("courriel de la preuve :", e instanceof Error ? e.message : "panne");
      await oublierCode(b, cle, code);
      return refusPreuve(503, TC.erreurGenerale);
    }
    return reponsePreuve(200, { courriel });
  }

  if (c?.geste === "verifier") {
    const adaptateur = (await auth().$context).internalAdapter;
    if (await verifierCode(b, cle, typeof c.code === "string" ? c.code : "")) {
      await adaptateur.updateSession(s.session.token, { ...o.marques(new Date()), echecsPreuve: 0 });
      return reponsePreuve(204);
    }
    // Compté par la base (echecPreuve) : des mauvais codes donnés ensemble comptent chacun.
    const echecs = await echecPreuve(b, s.session.token);
    if (echecs === null || echecs >= ECHECS_PREUVE_MAX) {
      // Trop de mauvais codes (ou la session déjà fermée par un mauvais code donné en même temps) : la session se ferme (comme
      // lib/auth.ts), fermer passe une fois, au cinquième. Puis la fermeture confirmée par la recopie (D3 ;
      // docs/base-cloudflare/phase-6-lot-4.md, section 7, point 7) : sinon 503, jamais le 401 que la fenêtre lit « session fermée ».
      await adaptateur.deleteSession(s.session.token);
      if (echecs === ECHECS_PREUVE_MAX) await o.fermer();
      if (!(await confirme())) return refusPreuve(503, TC.erreurGenerale);
      return refusPreuve(401, TC.erreurCode);
    }
    return reponsePreuve(400, { erreur: TC.erreurCode, ...((await codeVivant(b, cle)) ? {} : { mort: true }) });
  }

  return refusPreuve(400, TC.erreurChamps);
}
