import { randomBytes } from "node:crypto";
import { MOT_DE_PASSE_MAX, MOT_DE_PASSE_MIN } from "@/lib/admin/compte";
import { origineAdmise } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { auth } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneBranche, cloneDe, themeCourrielDuCompte } from "@/lib/clone";
import { contexteDe, noterActivite } from "@/lib/clone-activite";
import { cleDeCode, demandePermise, nouveauCode, rendreCode, sujetDeDemande, verificationPermise, verifierCode } from "@/lib/clone-code";
import { envoyerCourriel, momentCourriel } from "@/lib/courriel-modele";
import { TC } from "@/lib/textes-clone";
import { CORPS_ANONYME_MAX, lireJsonBorne } from "@/lib/corps";

// Le mot de passe oublié d'un clone (docs/clone-agent/24, étape 4), sans session :
// - « demander » : un code part au courriel, s'il est celui d'un compte de clone. La réponse est la même dans tous les cas,
//   et l'envoi ne la retarde pas : rien ne dit ici si une adresse est inscrite. 5 demandes par heure et par adresse IP, et
//   par courriel, comme à l'inscription.
// - « changer » : le code, puis le nouveau mot de passe. Better Auth le pose (/reset-password, appelé ici seulement, avec un
//   jeton d'une minute créé après le bon code) et ferme toutes les sessions ; la porte révoque les siennes (lib/auth.ts).
//   L'activité du clone le note, et un courriel prévient l'adresse du compte. La double authentification et les clés d'accès
//   ne changent pas : la connexion suivante les demande toujours.
// Les codes suivent les règles de celui de l'inscription (lib/clone-code.ts), liés au compte et à son adresse.

const COURRIEL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const JETON_MS = 60_000;

const repondre = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  if (!cloneBranche()) return refus(503, TC.erreurIndisponible);
  const lu = await lireJsonBorne(requete, CORPS_ANONYME_MAX);
  if (lu.tropGrand) return refus(413, TC.erreurChamps);
  const c = lu.corps as { geste?: unknown; courriel?: unknown; code?: unknown; nouveau?: unknown } | null;
  const courriel = typeof c?.courriel === "string" ? c.courriel.trim().toLowerCase() : "";
  if (!COURRIEL.test(courriel)) return refus(400, TC.erreurChamps);
  const b = await pret();
  const contexte = await auth().$context;
  const trouve = await contexte.internalAdapter.findUserByEmail(courriel).catch(() => null);
  const compte = trouve && (await cloneDe(b, trouve.user.id)) ? trouve.user : null;

  if (c?.geste === "demander") {
    // L'adresse vue par le Worker d'hébergement (x-forwarded-for, écrite par lui seul).
    const ip = requete.headers.get("x-forwarded-for")?.split(",")[0].trim() || "inconnue";
    if (!(await demandePermise(b, ip, sujetDeDemande("oubli", courriel), courriel))) return refus(429, TC.erreurTropDeDemandes);
    if (compte) {
      const code = await nouveauCode(b, cleDeCode("oubli", compte.id, courriel));
      // « Changer de mot de passe » (c-oubli), dans le thème du compte, sans retarder la réponse.
      void themeCourrielDuCompte(b, compte.id)
        .then((theme) => envoyerCourriel(courriel, { id: "c-oubli", code }, theme))
        .catch((e) => console.error("courriel du mot de passe oublié :", e instanceof Error ? e.message : "panne"));
    }
    return repondre(204);
  }

  if (c?.geste === "changer") {
    const nouveau = typeof c.nouveau === "string" ? c.nouveau : "";
    // Le mot de passe d'abord : un mot de passe refusé ne consomme pas le code.
    if (nouveau.length < MOT_DE_PASSE_MIN) return refus(400, TA.motDePasseCourt);
    if (nouveau.length > MOT_DE_PASSE_MAX) return refus(400, TA.motDePasseLong);
    const code = typeof c.code === "string" ? c.code : "";
    // Sans session, chaque code faux prend un essai au code en cours du compte visé : vingt vérifications par heure et par
    // adresse IP au plus.
    const ip = requete.headers.get("x-forwarded-for")?.split(",")[0].trim() || "inconnue";
    if (!(await verificationPermise(b, ip))) return refus(429, TC.erreurTropDeDemandes);
    // Sans compte, le même refus qu'un mauvais code.
    const consomme = compte ? await verifierCode(b, cleDeCode("oubli", compte.id, courriel), code) : null;
    if (!compte || !consomme) return refus(400, TC.erreurCode);
    const jeton = randomBytes(32).toString("base64url");
    const identifiant = `reset-password:${jeton}`;
    try {
      await contexte.internalAdapter.createVerificationValue({ identifier: identifiant, value: compte.id, expiresAt: new Date(Date.now() + JETON_MS) });
      await auth().api.resetPassword({ body: { newPassword: nouveau, token: jeton }, headers: requete.headers });
    } catch (e) {
      // Le code vaut encore : la personne réessaie sans en redemander.
      await contexte.internalAdapter.deleteVerificationByIdentifier(identifiant).catch(() => undefined);
      await rendreCode(b, consomme);
      console.error("mot de passe oublié :", e instanceof Error ? e.message : "panne");
      return refus(503, TC.erreurGenerale);
    }
    await noterActivite(b, compte.id, "mot_de_passe_oublie", contexteDe(requete.headers));
    // « Votre mot de passe a changé » (s-mdp), dans le thème du compte ; « Contacter le support » mène au support du gabarit.
    const quand = momentCourriel();
    void themeCourrielDuCompte(b, compte.id)
      .then((theme) => envoyerCourriel(courriel, { id: "s-mdp", ...quand }, theme))
      .catch((e) => console.error("alerte du mot de passe oublié :", e instanceof Error ? e.message : "panne"));
    return repondre(204);
  }

  return refus(400, TC.erreurChamps);
}
