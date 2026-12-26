import { origineAdmise } from "@/lib/admin/garde";
import { noter } from "@/lib/admin/journal";
import { TA } from "@/lib/admin/textes";
import { auth, codeMailAttendu, sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cleDeCode, demandePermise, nouveauCode, sujetDeDemande, verifierCode } from "@/lib/clone-code";
import { jsonBorne } from "@/lib/corps-borne";
import { envoyerCourriel } from "@/lib/courriel-modele";
import { TC } from "@/lib/textes-clone";
import { adresseAProuver, adresseProuvee } from "@/lib/admin/membres";

// Le code reçu par e-mail d'un membre de l'équipe entré par son mot de passe seul (décision de Julien du 29.11.2026) : sa
// session attend ce code (codeAttendu, lib/auth.ts) et l'admin ne s'ouvre pas avant (lib/admin/garde.ts).
// - « envoyer » : le code part à l'adresse du compte. 5 demandes par heure et par adresse IP, et par compte.
// - « verifier » : le bon code ouvre la session ; la connexion se note alors au journal, un code faux aussi. Il ne vaut jamais
//   preuve d'identité : la preuve de la connexion ne compte pas (décision de Julien du 26.11.2026) ; un compte sans clé
//   d'accès ni application la donne ensuite par api/admin/compte/preuve.
// Hors de /api/admin : la garde de l'admin refuse justement une session qui attend ce code.

const repondre = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = await sessionDe(requete);
  if (!s) return refus(401, TA.connectezVous);
  const b = await pret();
  // La session attend le code, ou le membre n'a pas encore prouvé son adresse (même si cette session-ci ne porte pas la marque).
  if (!codeMailAttendu(s) && !(await adresseAProuver(b, s.user.id))) return refus(409, TC.erreurGenerale);
  const c = (await jsonBorne(requete)) as { geste?: unknown; code?: unknown } | null;
  const courriel = s.user.email.toLowerCase();
  const cle = cleDeCode("connexion", s.user.id, courriel);
  const ville = (s.session as { ville?: unknown }).ville;
  const lieu = typeof ville === "string" && ville ? { ville } : {};

  if (c?.geste === "envoyer") {
    const ip = requete.headers.get("x-forwarded-for")?.split(",")[0].trim() || "inconnue";
    if (!(await demandePermise(b, ip, sujetDeDemande("connexion", s.user.id), null))) return refus(429, TC.erreurTropDeDemandes);
    const code = await nouveauCode(b, cle);
    try {
      // « Connexion à la console » (c-equipe), en clair.
      await envoyerCourriel(courriel, { id: "c-equipe", code });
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
    await (await auth().$context).internalAdapter.updateSession(s.session.token, { codeAttendu: false });
    // Un membre qui vient de rejoindre a prouvé son adresse : ses prochaines entrées par un facteur fort n'attendent plus ce code.
    await adresseProuvee(b, s.user.id);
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
