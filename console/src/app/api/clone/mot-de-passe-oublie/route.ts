import { randomBytes } from "node:crypto";
import { after } from "next/server";
import { MOT_DE_PASSE_MAX, MOT_DE_PASSE_MIN } from "@/lib/admin/compte";
import { origineAdmise } from "@/lib/admin/garde";
import { noter } from "@/lib/admin/journal";
import { accesDe, membreEnCours } from "@/lib/admin/membres";
import { TA } from "@/lib/admin/textes";
import { auth } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneBranche, cloneDe, themeCourrielDuCompte } from "@/lib/clone";
import { contexteDe, noterActivite } from "@/lib/clone-activite";
import { cleDeCode, demandePermise, nouveauCode, rendreCode, sujetDeDemande, verificationPermise, verifierCode } from "@/lib/clone-code";
import { jsonBorne } from "@/lib/corps-borne";
import { envoyerCourriel, momentCourriel } from "@/lib/courriel-modele";
import type { Base } from "@/lib/donnees/base";
import { CODE_RECOPIE } from "@/lib/recopie-confirmee";
import { TC } from "@/lib/textes-clone";

// Le mot de passe oublié de l'espace client (docs/clone-agent/24, étape 4), sans session, pour qui s'y connecte (parIci) :
// - « demander » : un code part au courriel, s'il est celui d'un titulaire ou d'un client d'entreprise. La réponse est la même
//   dans tous les cas, et tout ce qui dépend du compte se fait après elle : rien ne dit ici si une adresse est inscrite.
//   5 demandes par heure et par adresse IP, et par courriel, comptées à part de celles de l'inscription et des comptes connectés.
// - « changer » : le code, puis le nouveau mot de passe. Better Auth le pose (/reset-password, appelé ici seulement, avec un
//   jeton d'une minute créé après le bon code) et ferme toutes les sessions ; la porte révoque les siennes (lib/auth.ts).
//   L'activité du clone, s'il y en a un, et le journal de l'admin, pour un client d'entreprise, le notent ; un courriel
//   prévient l'adresse du compte. La double authentification et les clés d'accès ne changent pas : la connexion suivante
//   demande toujours le code de l'application, et un clone ouvert depuis une entreprise, son facteur. Une clé d'accès seule ne
//   se demande pas ailleurs : qui l'a perdue entre par son mot de passe (Julien, 24.12.2026).
// Les codes suivent les règles de celui de l'inscription (lib/clone-code.ts), liés au compte et à son adresse.

const COURRIEL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const JETON_MS = 60_000;

const repondre = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });

type Compte = { id: string; email: string; name: string };
/** Une adresse sans compte : les mêmes lectures, qui ne trouvent rien. */
const PERSONNE: Compte = { id: "", email: "", name: "" };

/**
 * À qui sert ce chemin : un titulaire, la porte de son clone branchée ; un client d'entreprise (externe) dont la place est en
 * cours, avec ou sans clone. Jamais un membre de l'équipe de MEGGA, même s'il a aussi un clone (Julien, 23.12.2026) ; sa place
 * finie, il est un titulaire comme un autre (Julien, 24.12.2026).
 */
async function parIci(b: Base, u: Compte): Promise<boolean> {
  const clone = await cloneDe(b, u.id);
  const acces = await accesDe(b, u);
  const place = await membreEnCours(b, u.id);
  const equipe = !!place && !place.externe;
  return !equipe && ((!!clone && cloneBranche()) || !!acces?.externe);
}

/** Au journal de l'admin, comme le changement depuis « Mon compte », pour qui a une place. Une panne ne défait rien. */
async function noterAuJournal(b: Base, u: Compte, ville?: string): Promise<void> {
  try {
    if (!(await accesDe(b, u))) return;
    await noter(b, { qui: u.id, courriel: u.email, action: "compte.motDePasse", cible: null, resultat: "ok", detail: { moyen: TA.codeMailTitre, ...(ville ? { ville } : {}) } });
  } catch (e) {
    console.error("journal du mot de passe oublié :", e instanceof Error ? e.message : "panne");
  }
}

/** Le mot de passe a changé : l'activité du clone, le journal de l'admin et l'e-mail à l'adresse du compte le disent. */
async function dire(b: Base, u: Compte, entetes: Headers): Promise<void> {
  const lieu = contexteDe(entetes);
  await noterActivite(b, u.id, "mot_de_passe_oublie", lieu);
  await noterAuJournal(b, u, lieu.ville);
  // « Votre mot de passe a changé » (s-mdp), dans le thème du compte ; « Contacter le support » mène au support du gabarit.
  const quand = momentCourriel();
  void themeCourrielDuCompte(b, u.id)
    .then((theme) => envoyerCourriel(u.email, { id: "s-mdp", ...quand }, theme))
    .catch((e) => console.error("alerte du mot de passe oublié :", e instanceof Error ? e.message : "panne"));
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const c = (await jsonBorne(requete)) as { geste?: unknown; courriel?: unknown; code?: unknown; nouveau?: unknown } | null;
  const courriel = typeof c?.courriel === "string" ? c.courriel.trim().toLowerCase() : "";
  if (!COURRIEL.test(courriel)) return refus(400, TC.erreurChamps);
  const b = await pret();
  const contexte = await auth().$context;
  const chercher = async (): Promise<Compte> => (await contexte.internalAdapter.findUserByEmail(courriel).catch(() => null))?.user ?? PERSONNE;

  if (c?.geste === "demander") {
    // L'adresse vue par le Worker d'hébergement (x-forwarded-for, écrite par lui seul).
    const ip = requete.headers.get("x-forwarded-for")?.split(",")[0].trim() || "inconnue";
    if (!(await demandePermise(b, ip, sujetDeDemande("oubli", courriel), courriel))) return refus(429, TC.erreurTropDeDemandes);
    // « Changer de mot de passe » (c-oubli), dans le thème du compte.
    after(async () => {
      try {
        const compte = await chercher();
        if (!(await parIci(b, compte))) return;
        const code = await nouveauCode(b, cleDeCode("oubli", compte.id, courriel));
        await envoyerCourriel(courriel, { id: "c-oubli", code }, await themeCourrielDuCompte(b, compte.id));
      } catch (e) {
        console.error("courriel du mot de passe oublié :", e instanceof Error ? e.message : "panne");
      }
    });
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
    const compte = await chercher();
    const admis = await parIci(b, compte);
    // Sans compte, ou pour qui ne passe pas par ici, le même refus qu'un mauvais code, après la même vérification.
    const consomme = await verifierCode(b, cleDeCode("oubli", compte.id, courriel), code);
    if (!admis || !consomme) return refus(400, TC.erreurCode);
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
      // La recopie n'a pas confirmé (lib/recopie-confirmee.ts) : le mot de passe, lui, a déjà changé. Cela se dit quand même.
      if ((e as { body?: { code?: unknown } } | null)?.body?.code === CODE_RECOPIE) await dire(b, compte, requete.headers);
      return refus(503, TC.erreurGenerale);
    }
    await dire(b, compte, requete.headers);
    return repondre(204);
  }

  return refus(400, TC.erreurChamps);
}
