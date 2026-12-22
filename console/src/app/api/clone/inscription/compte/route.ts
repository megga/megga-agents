import { noterAccords } from "@/lib/accords";
import { origineAdmise } from "@/lib/admin/garde";
import { codeMailAttendu, sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneBranche, cloneDe, effacerALaPorte, inscriptionFermee, type Lien, lier, naitre, RefusPorte } from "@/lib/clone";
import { rendreCode, verifierCode } from "@/lib/clone-code";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { ouvertureDe } from "@/lib/deux-espaces";
import type { Base } from "@/lib/donnees/base";
import { codeValable, normaliserCode } from "@/lib/parrainage";
import { estPays } from "@/lib/pays-clone";
import { recente } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

// Le client d'une entreprise ouvre son clone depuis son compte connecté (docs/clones-et-agents.md, règle 7 : un compte, deux
// espaces). Le compte existe et sert dans l'entreprise : rien ici ne l'efface ni ne le change, ni son nom, ni son mot de passe,
// ni sa place. Seuls s'ajoutent le lien au clone, avec le prénom choisi (gardé à part du nom du compte), et les deux accords.
// POST { prenom, pays, accordConditions, accordConfidentialite, code?, parrain? }, l'en-tête ENTETE_COMPTE exigé :
// - 201 { suite } : le clone est né et lié ; 200 { suite: "/clone" } : le compte avait déjà le sien ;
// - 403 { erreur, preuve: true } : la preuve d'identité de moins de 10 minutes d'abord (un membre sans clone la donne par
//   api/admin/compte/preuve, sa clé d'accès ou son code) ;
// - 400 (champs, code), 401 (session, autre compte), 403 (origine, inscriptions fermées), 409 (ce compte ne peut pas ouvrir de
//   clone, ou l'adresse a déjà le sien ailleurs), 429, 500, 503 : { erreur }.
// Une adresse pas encore prouvée demande le code de l'inscription (api/clone/code), vérifié sur l'adresse du compte.

const repondre = (statut: number, corps: unknown) => Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });
const dejaOuvert = () => repondre(200, { suite: "/clone" });

/**
 * Les ouvertures d'un même compte, l'une après l'autre (la console tient dans un seul processus, hebergement/) : la seconde
 * trouve le clone de la première, sans dépenser de code ni défaire ce que l'autre vient de lier.
 */
const enCours = new Map<string, Promise<unknown>>();
function unParUn<T>(utilisateur: string, f: () => Promise<T>): Promise<T> {
  const r = (enCours.get(utilisateur) ?? Promise.resolve()).then(f);
  const fin = r.catch(() => undefined).finally(() => {
    if (enCours.get(utilisateur) === fin) enCours.delete(utilisateur);
  });
  enCours.set(utilisateur, fin);
  return r;
}

/**
 * Le lien et les accords, ensemble ou pas du tout. « autre » : le titulaire est celui d'un autre compte ; « deja » : ce compte
 * a un clone depuis. Rien n'est alors écrit.
 */
function lierEtNoter(b: Base, utilisateur: string, lien: Lien, prenom: string): Promise<"lie" | "deja" | "autre"> {
  return b.transaction(async (tx) => {
    if (await cloneDe(tx, utilisateur)) return "deja";
    if (await tx.un("SELECT 1 AS n FROM clone_compte WHERE titulaire = ?", lien.titulaire)) return "autre";
    // Le compte supprimé pendant la naissance : pas de lien vers personne.
    if (!(await tx.un('SELECT 1 AS n FROM "user" WHERE id = ?', utilisateur))) throw new Error("compte absent");
    await lier(tx, utilisateur, lien, prenom);
    await noterAccords(tx, utilisateur, ["conditions", "confidentialite"]);
    return "lie";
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

type Marques = { preuveLe?: unknown; forteLe?: unknown };

async function ouvrir(b: Base, utilisateur: string, marques: Marques, corps: unknown): Promise<Response> {
  if (await cloneDe(b, utilisateur)) return dejaOuvert();
  // La règle et l'adresse, relues dans la base à chaque appel.
  const compte = await b.un<{ id: string; email: string; name: string; emailVerified: unknown }>('SELECT id, email, name, "emailVerified" FROM "user" WHERE id = ?', utilisateur);
  const ouverture = compte ? await ouvertureDe(b, compte) : null;
  if (!ouverture) return refus(409, TC.erreurGenerale);

  if (!corps || typeof corps !== "object") return refus(400, TC.erreurChamps);
  const c = corps as Record<string, unknown>;
  const prenom = typeof c.prenom === "string" ? c.prenom.trim() : "";
  // Le code de parrainage (docs/parrainage.md), facultatif, comme aux autres inscriptions.
  const parrainDonne = typeof c.parrain === "string" && c.parrain.trim() !== "";
  const parrain = normaliserCode(c.parrain);
  if (!/^[\p{L}][\p{L}' -]{0,39}$/u.test(prenom) || !estPays(c.pays)) return refus(400, TC.erreurChamps);
  if (c.accordConditions !== true || c.accordConfidentialite !== true) return refus(400, TC.erreurChamps);
  // La preuve avant le code : un refus ici ne le dépense pas.
  if (!recente(marques.preuveLe) && !recente(marques.forteLe)) return repondre(403, { erreur: T.preuveAttendue, preuve: true });

  const consomme = ouverture.garantie ? null : await verifierCode(b, ouverture.courriel, typeof c.code === "string" ? c.code : "");
  if (!ouverture.garantie && !consomme) return refus(400, TC.erreurCode);

  let lien;
  try {
    // accordUe : pour un résident suisse, ses données dans l'UE, ce que les conditions acceptées et la politique (§ 7) disent.
    lien = await naitre({ courriel: ouverture.courriel, prenom, pays: c.pays, accordUe: true, ...(codeValable(parrain) ? { parrain } : {}) });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    console.error("naissance du clone :", statut, e instanceof RefusPorte ? e.message : "");
    if (statut === 409) return refus(409, TC.erreurDejaInscrit);
    // Un pays fermé ou les places du mois prises : le code n'est pas rendu, comme aux autres inscriptions.
    if (inscriptionFermee(e)) return refus(403, TC.inscriptionFermee);
    if (consomme) await rendreCode(b, consomme); // la porte n'a pas répondu : le même code vaut encore
    return refus(statut === 429 ? 429 : 503, TC.erreurGenerale);
  }

  let issue;
  try {
    issue = await lierEtNoter(b, utilisateur, lien, prenom);
  } catch (e) {
    console.error("lien du clone :", e instanceof Error ? e.name : "panne");
    await defaire(b, lien);
    return refus(500, TC.erreurGenerale);
  }
  if (issue === "autre") return refus(409, TC.erreurDejaInscrit);
  if (issue === "deja") {
    await defaire(b, lien);
    return dejaOuvert();
  }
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
  const corps: unknown = await requete.json().catch(() => null);
  return unParUn(s.user.id, () => ouvrir(b, s.user.id, s.session as Marques, corps));
}
