import { origineAdmise } from "@/lib/admin/garde";
import { noter } from "@/lib/admin/journal";
import { TA } from "@/lib/admin/textes";
import { auth, codeMailAttendu, facteursDe, sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cleDeCode, demandePermise, nouveauCode, verifierCode } from "@/lib/clone-code";
import { envoyer } from "@/lib/courriel";
import { TC } from "@/lib/textes-clone";

// Le code reçu par e-mail d'un membre de l'équipe entré par son mot de passe seul (décision de Julien du 29.11.2026) : sa
// session attend ce code (codeAttendu, lib/auth.ts) et l'admin ne s'ouvre pas avant (lib/admin/garde.ts).
// - « envoyer » : le code part à l'adresse du compte. 5 demandes par heure et par adresse IP, et par adresse e-mail.
// - « verifier » : le bon code ouvre la session ; la connexion se note alors au journal, un code faux aussi. Un compte sans
//   clé d'accès ni application en tire aussi sa preuve d'identité (10 minutes), comme un clone (api/clone/preuve).
// Hors de /api/admin : la garde de l'admin refuse justement une session qui attend ce code.

const repondre = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = await sessionDe(requete);
  if (!s) return refus(401, TA.connectezVous);
  if (!codeMailAttendu(s)) return refus(409, TC.erreurGenerale);
  const b = await pret();
  const c = (await requete.json().catch(() => null)) as { geste?: unknown; code?: unknown } | null;
  const courriel = s.user.email.toLowerCase();
  const cle = cleDeCode("connexion", s.user.id, courriel);
  const ville = (s.session as { ville?: unknown }).ville;
  const lieu = typeof ville === "string" && ville ? { ville } : {};

  if (c?.geste === "envoyer") {
    const ip = requete.headers.get("x-forwarded-for")?.split(",")[0].trim() || "inconnue";
    if (!(await demandePermise(b, ip, courriel))) return refus(429, TC.erreurTropDeDemandes);
    const code = await nouveauCode(b, cle);
    try {
      await envoyer({
        a: courriel,
        sujet: TA.codeMailSujet,
        texte: TA.codeMailTexte(code),
        html: `<p style="font:16px/1.5 system-ui,sans-serif">${TA.codeMailTexte(`<strong style="font-size:22px;letter-spacing:2px">${code}</strong>`)}</p>`,
      });
    } catch (e) {
      console.error("courriel du code de connexion :", e instanceof Error ? e.message : "panne");
      return refus(503, TC.erreurGenerale);
    }
    return repondre(204);
  }

  if (c?.geste === "verifier") {
    if (!(await verifierCode(b, cle, typeof c.code === "string" ? c.code : ""))) {
      await noterSansBloquer(() => noter(b, { qui: s.user.id, courriel: s.user.email, action: "compte.connexionRefusee", cible: null, resultat: "refuse code", detail: lieu }));
      return refus(400, TC.erreurCode);
    }
    const f = await facteursDe(b, s.user.id);
    const preuve = f.cle || f.code ? {} : { preuveLe: new Date() };
    await (await auth().$context).internalAdapter.updateSession(s.session.token, { codeAttendu: false, ...preuve });
    await noterSansBloquer(() =>
      noter(b, { qui: s.user.id, courriel: s.user.email, action: "compte.connexion", cible: null, resultat: "ok", detail: { moyen: TA.moyensConnexion.codeMail, ...lieu } }),
    );
    return repondre(204);
  }

  return refus(400, TC.erreurChamps);
}

/** Une panne du journal part à console.error et ne change jamais la réponse. */
async function noterSansBloquer(f: () => Promise<void>): Promise<void> {
  try {
    await f();
  } catch (e) {
    console.error("journal de l'admin :", e);
  }
}
