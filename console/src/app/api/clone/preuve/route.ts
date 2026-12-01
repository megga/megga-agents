import { origineAdmise } from "@/lib/admin/garde";
import { auth, ECHECS_PREUVE_MAX, facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe, revoquerClone } from "@/lib/clone";
import { contexteDe, noterActivite } from "@/lib/clone-activite";
import { cleDeCode, codeVivant, demandePermise, nouveauCode, oublierCode, verifierCode } from "@/lib/clone-code";
import { sessionDuCompte } from "@/lib/clone-session";
import { envoyer } from "@/lib/courriel";
import { confirme } from "@/lib/donnees/recopie";
import { TC } from "@/lib/textes-clone";

// La preuve d'identité d'un compte de clone sans clé d'accès ni application (docs/clone-agent/24, décision de Julien du
// 26.11.2026) : un code reçu à l'adresse du compte.
// - GET : ce que le compte peut donner comme preuve, lu à l'instant (une clé posée ou retirée dans un autre onglet compte) ;
//   la fenêtre de la preuve s'ouvre sur eux.
// - « envoyer » : le code part. Un code qui vaut encore (la fenêtre rouverte, un autre onglet) n'est pas renvoyé : la
//   réponse le dit (deja) et rien ne part ; « renvoyer » en envoie toujours un neuf, qui remplace l'autre. 5 envois par
//   heure et par adresse IP, et par courriel. Un courriel qui ne part pas emporte son code : le prochain envoi en crée un.
// - « verifier » : le bon code marque la session prouvée (preuveLe), pour 10 minutes : les modifications du compte s'ouvrent ;
//   et prouvée par courriel (courrielLe), la seule marque que le plancher accepte d'un tel compte. Un mauvais code le dit ;
//   expiré, ou après ses 5 essais, la réponse le dit aussi (mort) : la fenêtre en demande un neuf. Comme pour le code de
//   l'application (lib/auth.ts), 5 mauvais codes d'affilée dans la session la ferment, avec les sessions de la porte.
// Dès qu'un compte a une clé ou l'application, c'est elle qui prouve : ce code n'est plus proposé. Il ne pose jamais
// l'authentification forte (forteLe) ; au plancher, faute d'autre preuve, il vaut pour supprimer le compte (décision de
// Julien du 27.11.2026, api/clone/effacer) et pour valider un engagement (décision du 29.11.2026, Q6 de l'audit ;
// lib/clone-session.ts, preuvePlancher), par sa marque à lui (courrielLe), jamais par preuveLe.

const repondre = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });

export async function GET(requete: Request): Promise<Response> {
  const s = await sessionDuCompte(requete);
  const b = await pret();
  if (!s || !(await cloneDe(b, s.user.id))) return refus(401, TC.erreurGenerale);
  return repondre(200, { facteurs: await facteursDe(b, s.user.id) });
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = await sessionDuCompte(requete);
  const b = await pret();
  if (!s || !(await cloneDe(b, s.user.id))) return refus(401, TC.erreurGenerale);
  const f = await facteursDe(b, s.user.id);
  if (f.cle || f.code) return refus(409, TC.erreurGenerale);
  const c = (await requete.json().catch(() => null)) as { geste?: unknown; code?: unknown; renvoyer?: unknown } | null;
  const courriel = s.user.email.toLowerCase();
  const cle = cleDeCode("preuve", s.user.id, courriel);

  if (c?.geste === "envoyer") {
    if (c.renvoyer !== true && (await codeVivant(b, cle))) return repondre(200, { courriel, deja: true });
    const ip = requete.headers.get("x-forwarded-for")?.split(",")[0].trim() || "inconnue";
    if (!(await demandePermise(b, ip, courriel))) return refus(429, TC.erreurTropDeDemandes);
    const code = await nouveauCode(b, cle);
    try {
      await envoyer({
        a: courriel,
        sujet: TC.codeCourrielSujet,
        texte: TC.preuveCourrielTexte(code),
        html: `<p style="font:16px/1.5 system-ui,sans-serif">${TC.preuveCourrielTexte(`<strong style="font-size:22px;letter-spacing:2px">${code}</strong>`)}</p>`,
      });
    } catch (e) {
      console.error("courriel de la preuve :", e instanceof Error ? e.message : "panne");
      await oublierCode(b, cle, code);
      return refus(503, TC.erreurGenerale);
    }
    return repondre(200, { courriel });
  }

  if (c?.geste === "verifier") {
    const adaptateur = (await auth().$context).internalAdapter;
    if (await verifierCode(b, cle, typeof c.code === "string" ? c.code : "")) {
      const maintenant = new Date();
      await adaptateur.updateSession(s.session.token, { preuveLe: maintenant, courrielLe: maintenant, echecsPreuve: 0 });
      return repondre(204);
    }
    const echecs = (Number((s.session as { echecsPreuve?: unknown }).echecsPreuve) || 0) + 1;
    if (echecs >= ECHECS_PREUVE_MAX) {
      // Trop de mauvais codes : la session se ferme, et celles de la porte du clone avec elle (comme lib/auth.ts). Puis la
      // fermeture confirmée par la recopie (D3 ; docs/base-cloudflare/phase-6-lot-4.md, section 7, point 7) : sinon 503,
      // jamais le 401 que la fenêtre lit « session fermée ».
      await adaptateur.deleteSession(s.session.token);
      await revoquerClone(b, s.user.id);
      await noterActivite(b, s.user.id, "codes_faux", contexteDe(requete.headers));
      if (!(await confirme())) return refus(503, TC.erreurGenerale);
      return refus(401, TC.erreurCode);
    }
    await adaptateur.updateSession(s.session.token, { echecsPreuve: echecs });
    return repondre(400, { erreur: TC.erreurCode, ...((await codeVivant(b, cle)) ? {} : { mort: true }) });
  }

  return refus(400, TC.erreurChamps);
}
