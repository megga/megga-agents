import { noterAccords } from "@/lib/accords";
import { origineAdmise } from "@/lib/admin/garde";
import { codeMailAttendu, facteursDe, sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { adresseDuClient, changerPrenomALaPorte, cloneBranche, cloneDe, effacerALaPorte, inscriptionFermee, type Lien, lier, naitre, RefusPorte } from "@/lib/clone";
import { contexteDe, noterActivite } from "@/lib/clone-activite";
import { cleDeCode, rendreCode, verifierCode } from "@/lib/clone-code";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { jsonBorne } from "@/lib/corps-borne";
import { ouvertureDe } from "@/lib/deux-espaces";
import type { Base } from "@/lib/donnees/base";
import { confirme } from "@/lib/donnees/recopie";
import { refusAccords, refusNaissance } from "@/lib/inscription-refus";
import { codeValable, normaliserCode } from "@/lib/parrainage";
import { estPays } from "@/lib/pays-clone";
import { recente } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { unParUn } from "@/lib/un-par-un";

// Le client d'une entreprise ouvre son clone depuis son compte connecté (docs/clones-et-agents.md, règle 7 : un compte, deux
// espaces). Le compte existe et sert dans l'entreprise : rien ici ne l'efface, ni ne change son nom, son mot de passe ou sa
// place. S'ajoutent le lien au clone, avec le prénom choisi (gardé à part du nom du compte), et les deux accords ; l'adresse
// est marquée vérifiée, la session prouvée, et les autres sessions du compte se ferment.
// Le code de l'inscription (api/clone/code), reçu à l'adresse du compte, est toujours demandé : il prouve l'adresse et
// l'identité. Un compte qui a une clé d'accès ou l'application donne en plus l'une des deux, depuis moins de 10 minutes. Celui
// qui n'en a pas en pose une avant d'entrer dans son clone (lib/clone-facteur.ts). Un e-mail et l'activité notent l'ouverture.
// POST { prenom, pays, majeur, accordConditions, accordConfidentialite, code, parrain? }, l'en-tête ENTETE_COMPTE exigé :
// - 201 { suite } : le clone est né et lié ; 200 { suite: "/clone" } : le compte avait déjà le sien ;
// - 403 { erreur, preuve: true } : la clé d'accès ou l'application d'abord (un code de secours ne suffit pas) ; le code reçu
//   n'est pas dépensé ;
// - 400 (champs, code), 401 (session, autre compte), 403 (origine, inscriptions fermées), 409 (ce compte ne peut pas ouvrir de
//   clone, son adresse a changé en chemin, ou elle a déjà un clone ailleurs), 429, 500, 503 : { erreur }.
// Les ouvertures d'un même compte passent l'une après l'autre (lib/un-par-un.ts) : la seconde trouve le clone de la première,
// sans dépenser de code ni défaire ce que l'autre vient de lier.

const repondre = (statut: number, corps: unknown) => Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });
const dejaOuvert = () => repondre(200, { suite: "/clone" });

type Issue = { issue: "deja" | "autre" | "adresse" } | { issue: "lie"; fermees: number };

/**
 * Le lien, les accords et l'état du compte, ensemble ou pas du tout. « autre » : le titulaire est celui d'un autre compte ;
 * « deja » : ce compte a un clone depuis ; « adresse » : le compte n'a plus l'adresse donnée à la porte. Rien n'est alors écrit.
 * Lié : l'adresse est vérifiée et la session de l'appel prouvée par le code, les autres sessions du compte se ferment dans la
 * même transaction (aucune n'atteint le clone) ; `fermees` les compte.
 */
function lierEtNoter(b: Base, utilisateur: string, courriel: string, jeton: string, lien: Lien, prenom: string, maintenant = new Date()): Promise<Issue> {
  return b.transaction(async (tx) => {
    if (await cloneDe(tx, utilisateur)) return { issue: "deja" };
    if (await tx.un("SELECT 1 AS n FROM clone_compte WHERE titulaire = ?", lien.titulaire)) return { issue: "autre" };
    const compte = await tx.un<{ email: string }>('SELECT email FROM "user" WHERE id = ?', utilisateur);
    // Le compte supprimé pendant la naissance : pas de lien vers personne.
    if (!compte) throw new Error("compte absent");
    if (compte.email.toLowerCase() !== courriel) return { issue: "adresse" };
    await lier(tx, utilisateur, lien, prenom, true);
    await noterAccords(tx, utilisateur, ["conditions", "confidentialite", "majeur"], maintenant);
    const quand = maintenant.toISOString();
    await tx.ecrire('UPDATE "user" SET "emailVerified" = ?, "updatedAt" = ? WHERE id = ?', true, quand, utilisateur);
    await tx.ecrire('UPDATE session SET "preuveLe" = ? WHERE token = ? AND "userId" = ?', quand, jeton, utilisateur);
    const { changements } = await tx.ecrire('DELETE FROM session WHERE "userId" = ? AND token <> ?', utilisateur, jeton);
    return { issue: "lie", fermees: changements };
  });
}

/** Effacer à la porte le titulaire né de cet appel, seulement s'il n'est lié à aucun compte ; dans le doute, il reste. */
async function defaire(b: Base, lien: Lien & { deja: boolean }): Promise<void> {
  if (lien.deja) return;
  try {
    if (await b.un("SELECT 1 AS n FROM clone_compte WHERE titulaire = ?", lien.titulaire)) return;
    await effacerALaPorte(lien.titulaire);
  } catch {
    console.error("titulaire à effacer :", lien.titulaire);
  }
}

type Session = { token: string; forteLe?: unknown };

async function ouvrir(b: Base, utilisateur: string, session: Session, corps: unknown, entetes: Headers): Promise<Response> {
  if (await cloneDe(b, utilisateur)) return dejaOuvert();
  // La règle et l'adresse, relues dans la base à chaque appel.
  const compte = await b.un<{ id: string; email: string; name: string }>('SELECT id, email, name FROM "user" WHERE id = ?', utilisateur);
  const ouverture = compte ? await ouvertureDe(b, compte) : null;
  if (!ouverture) return refus(409, TC.erreurGenerale);

  if (!corps || typeof corps !== "object") return refus(400, TC.erreurChamps);
  const c = corps as Record<string, unknown>;
  const prenom = typeof c.prenom === "string" ? c.prenom.trim() : "";
  // Le code de parrainage (docs/parrainage.md), facultatif, comme aux autres inscriptions.
  const parrainDonne = typeof c.parrain === "string" && c.parrain.trim() !== "";
  const parrain = normaliserCode(c.parrain);
  if (!/^[\p{L}][\p{L}' -]{0,39}$/u.test(prenom) || !estPays(c.pays)) return refus(400, TC.erreurChamps);
  const manque = refusAccords(c);
  if (manque) return refus(400, manque);
  // La clé d'accès ou l'application du compte avant le code : un refus ici ne le dépense pas.
  const facteurs = await facteursDe(b, utilisateur);
  if ((facteurs.cle || facteurs.code) && !recente(session.forteLe)) return repondre(403, { erreur: T.preuveAttendue, preuve: true });

  // Le code demandé sous cette session (api/clone/code), rangé sous le compte : celui d'une demande sans session ne vaut pas ici.
  const consomme = await verifierCode(b, cleDeCode("ouverture", utilisateur, ouverture.courriel), typeof c.code === "string" ? c.code : "");
  if (!consomme) return refus(400, TC.erreurCode);

  let lien;
  try {
    // accordUe : pour un résident suisse, ses données dans l'UE, ce que les conditions acceptées et la politique (§ 7) disent.
    lien = await naitre({ courriel: ouverture.courriel, prenom, pays: c.pays, accordUe: true, adresse: adresseDuClient(entetes), ...(codeValable(parrain) ? { parrain } : {}) });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    console.error("naissance du clone :", statut, e instanceof RefusPorte ? e.message : "");
    if (statut === 409) return refus(409, TC.erreurDejaInscrit);
    // Un pays fermé ou les places du mois prises : le code n'est pas rendu, comme aux autres inscriptions.
    if (inscriptionFermee(e)) return refus(403, TC.inscriptionFermee);
    await rendreCode(b, consomme); // la porte n'a pas répondu : le même code vaut encore
    return refus(...refusNaissance(statut));
  }

  // Un titulaire déjà là garde son prénom d'avant : le nouveau part à la porte avant le lien, et jamais sur le clone d'un autre
  // compte. La porte refuse ou se tait : rien n'est lié, le même code vaut encore, et le prochain essai le renvoie.
  if (lien.deja && !(await b.un("SELECT 1 AS n FROM clone_compte WHERE titulaire = ?", lien.titulaire))) {
    try {
      await changerPrenomALaPorte(lien.titulaire, prenom);
    } catch (e) {
      console.error("prénom à la porte :", e instanceof RefusPorte ? e.statut : "panne");
      await rendreCode(b, consomme);
      return refus(503, TC.erreurGenerale);
    }
  }

  let r: Issue;
  try {
    r = await lierEtNoter(b, utilisateur, ouverture.courriel, session.token, lien, prenom);
  } catch (e) {
    console.error("lien du clone :", e instanceof Error ? e.name : "panne");
    await defaire(b, lien);
    await rendreCode(b, consomme).catch(() => undefined);
    return refus(500, TC.erreurGenerale);
  }
  if (r.issue === "autre") return refus(409, TC.erreurDejaInscrit);
  if (r.issue !== "lie") {
    await defaire(b, lien);
    return r.issue === "deja" ? dejaOuvert() : refus(409, TC.erreurGenerale);
  }
  // Le clone est ouvert quoi qu'il arrive ici : une recopie en retard se dit au journal, elle ne refuse plus rien.
  if (r.fermees) await confirme().catch(() => console.error("sessions fermées : recopie en panne"));
  // Un seul e-mail par ouverture, avec ou sans autre session fermée : « Clone ouvert ».
  await noterActivite(b, utilisateur, "clone_ouvert", contexteDe(entetes));
  const ignore = parrainDonne && (!codeValable(parrain) || lien.parrainage === "ignore");
  return repondre(201, { suite: ignore ? "/clone/securite/premiere?parrainage=ignore" : "/clone/securite/premiere" });
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  if (!cloneBranche()) return refus(503, TC.erreurIndisponible);
  const s = await sessionDe(requete);
  // L'onglet du compte de la session seulement ; une session qui attend son code par e-mail n'agit pas.
  if (!s || requete.headers.get(ENTETE_COMPTE) !== s.user.id || codeMailAttendu(s)) return refus(401, TC.erreurGenerale);
  const b = await pret();
  const corps = await jsonBorne(requete);
  return unParUn(s.user.id, () => ouvrir(b, s.user.id, s.session as Session, corps, requete.headers));
}
