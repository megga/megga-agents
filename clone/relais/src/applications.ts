// Les applications à clé (sous-lot 26.4, docs/clone-agent/27-applications-a-cle.md) : le relais passe la clé du titulaire
// au Worker d'applications de sa famille, pour un seul appel. Il ne la garde pas et ne l'écrit dans aucun journal : son
// journal ne dit que l'application, le genre d'appel et l'issue.

import { adressesJumelles, adresseSure, applicationCle, cleValide, depotPermis, IDENTIFIANT_FICHIER, IDENTIFIANT_OUI, liaisonApplications, type ApplicationsRpc, type Cle, type DepotFichier, type IssueDepot, type LiaisonApplications, type RefusDepot } from "../../commun/applications";
import type { OutilTiers, ReponseTiers } from "../../commun/tiers";
import { ARGUMENTS_MAX } from "../../commun/ecritures";
import { budgetEnVol } from "../../commun/en-vol";
import { reponseBornee, valeurJson } from "./borne";
import { controlerEmpreinte } from "./coupe";
import { coupeReponseCle, couperReponse, textesLus } from "../../commun/coupes";
import { enForme } from "../../commun/formes-unicode";
import { contientSecretEnLigne } from "../../commun/secrets";
import { type LieuNonConfigure, nonConfigure } from "./journal";

/**
 * Un Worker d'applications par famille de FAMILLES (applications/<famille>.jsonc), lié sous APPLICATIONS_<FAMILLE>. Sans
 * lui, ses applications sont fermées.
 */
type LiaisonsApplications = { [L in LiaisonApplications]?: ApplicationsRpc };

export interface EnvApplications extends LiaisonsApplications {
  /**
   * La page de la console où l'éditeur ramène le titulaire après sa page d'accord (26.8), et la route de la console où
   * WooCommerce envoie la clé, de serveur à serveur. Sans elles, la page d'accord est fermée.
   */
  ACCORD_RETOUR?: string;
  ACCORD_RAPPEL?: string;
}

const NOM_ACTION = /^[A-Za-z0-9_-]{1,100}$/;

function workerDe(env: EnvApplications, application: string, lieu: LieuNonConfigure) {
  const a = applicationCle(application);
  if (!a) throw new Error("application inconnue");
  const w = env[liaisonApplications(a.famille)];
  // Une liaison absente du relais : une panne de MEGGA, jamais un refus (plan 29, lot S9, commun/mesures.ts).
  if (!w) throw nonConfigure(lieu);
  return { a, w };
}

const noter = (application: string, appel: string, issue: string) => console.log(JSON.stringify({ relais: "application", application, appel, issue }));

export async function outilsApplication(env: EnvApplications, d: { application: string }): Promise<{ outils: OutilTiers[] }> {
  const { w } = workerDe(env, d.application, "outilsApplication");
  const r = await w.outils({ application: d.application });
  noter(d.application, "outils", String(r.outils.length));
  return { outils: r.outils };
}

/** Les messages d'un Worker d'applications qui traversent le relais : jamais un texte libre venu d'ailleurs. */
const CONNUS = ["application : connexion à refaire", "application : accès refusé", "application : injoignable", "outil tiers inconnu"];
const connu = (m: string) => m.startsWith("incertain") || CONNUS.includes(m);

/**
 * La clé est-elle acceptée ? `adresse` : l'adresse du site adoptée par le Worker d'applications après une redirection à
 * « www. » près (26.8), seulement pour une application à page d'accord, et seulement jumelle de celle de la clé
 * (adressesJumelles) : rien d'autre ne passe.
 */
export async function verifierCle(env: EnvApplications, d: { application: string; cle: Cle }): Promise<{ valide: boolean; adresse?: string }> {
  const { a, w } = workerDe(env, d.application, "verifierCle");
  if (!cleValide(a, d.cle)) return { valide: false };
  let valide: boolean;
  let adresse: string | undefined;
  try {
    const r = await w.verifier({ application: d.application, cle: d.cle });
    valide = r.valide === true;
    if (valide && r.adresse !== undefined) {
      if (!a.accord || !a.hoteDe || !adressesJumelles(d.cle[a.hoteDe], r.adresse)) throw new Error("adresse adoptée refusée");
      adresse = r.adresse;
    }
  } catch (x) {
    const m = (x as Error).message;
    noter(d.application, "verifier", m === "application : injoignable" ? "injoignable" : "echec");
    // Une panne chez l'éditeur n'est pas un refus de la clé : l'instance ne la compte pas comme un essai manqué.
    if (connu(m)) throw new Error(m);
    throw new Error("application : échec de la vérification");
  }
  noter(d.application, "verifier", valide ? (adresse ? "acceptee_www" : "acceptee") : "refusee");
  return adresse ? { valide, adresse } : { valide };
}

export async function appelerApplication(env: EnvApplications, d: { application: string; action: string; cle: Cle; arguments: Record<string, unknown>; coupeReponse?: string; empreinteCoupe?: string; oui?: string }): Promise<ReponseTiers> {
  const { a, w } = workerDe(env, d.application, "appelerApplication");
  if (!NOM_ACTION.test(d.action) || !cleValide(a, d.cle) || !d.arguments || typeof d.arguments !== "object" || Array.isArray(d.arguments)) throw new Error("demande invalide");
  if (JSON.stringify(d.arguments).length > ARGUMENTS_MAX) throw new Error("demande invalide");
  // L'identifiant du « oui » (ApplicationCle.exigeOui) : à sa forme, et pour une application qui le demande. Jamais au journal.
  if (d.oui !== undefined && (!a.exigeOui || !IDENTIFIANT_OUI.test(d.oui))) throw new Error("demande invalide");
  // La coupe fermée de la réponse (lot N1 du plan 29) : une coupe d'application à clé, écrite pour exactement cette application
  // et cette action, contrôlée avant tout appel, après son empreinte (S2d, coupe.ts).
  await controlerEmpreinte(d);
  if (d.coupeReponse !== undefined && !coupeReponseCle(d.coupeReponse, a.id, d.action)) throw new Error("demande invalide");
  // Une lecture réservée aux workflows (ApplicationCle.actionsDesWorkflows, choix de Julien du 16.12.2026) : jamais sans la coupe
  // de sa réponse, contrôlée juste au-dessus pour exactement cette action. Rien ne part.
  if (d.coupeReponse === undefined && (a.actionsDesWorkflows ?? []).includes(d.action)) throw new Error("demande invalide");
  let r: ReponseTiers;
  try {
    r = await w.executer({ application: d.application, action: d.action, cle: d.cle, arguments: d.arguments, ...(d.oui !== undefined ? { oui: d.oui } : {}) });
    noter(d.application, "executer", r.erreur ? "erreur" : "ok");
  } catch (x) {
    const m = (x as Error).message;
    noter(d.application, "executer", m.startsWith("incertain") ? "incertain" : m.startsWith("application : ") ? m.slice(14) : "echec");
    // Seuls les messages connus traversent : jamais un texte libre venu d'ailleurs.
    if (connu(m)) throw new Error(m);
    throw new Error("application : échec de l'appel");
  }
  // Les secrets cherchés sur le texte rendu entier (le Worker ne coupe jamais, et refuse au-delà d'un million d'octets), puis
  // la borne, dite par un drapeau (borne.ts). Un Worker d'avant, encore en place pendant un déploiement, coupait et le
  // disait : sa coupe est dite de même, jamais tue. Une erreur n'est jamais coupée : l'instance en masque le texte.
  if (d.coupeReponse === undefined || r.erreur === true) {
    const b = reponseBornee(String(r.texte), r.erreur === true);
    return r.tronque === true && b.secret !== true ? { ...b, tronque: true } : b;
  }
  // La coupe (sur le modèle de la voie du fournisseur de connexions) : une valeur neuve, faite des seuls chemins
  // gardés. Un texte illisible ou coupé par un Worker d'avant, ou une réponse hors de sa forme, fait échouer l'appel ; le journal
  // ne dit que le nom de la coupe. Odoo : les champs secrets sont déjà retirés par le Worker (commun/odoo.ts), avant la coupe.
  const lue = r.tronque === true ? undefined : valeurJson(String(r.texte));
  const coupee = lue === undefined ? null : couperReponse(lue, d.coupeReponse);
  if (coupee === null) {
    console.log(JSON.stringify({ relais: "coupe", nom: d.coupeReponse, resultat: "hors_forme" }));
    throw new Error("application : réponse hors de sa forme");
  }
  // Les secrets cherchés sur les textes tels que le modèle les lit (textesLus), chacun comme une ligne d'un texte plus long, tel
  // quel puis ramené à ses formes simples ; puis la borne, sur la réponse coupée en JSON et sur sa valeur. Un secret trouvé vide
  // la réponse coupée.
  if (textesLus(coupee, d.coupeReponse).some((t) => contientSecretEnLigne(t) || contientSecretEnLigne(enForme(t, "NFKC")))) return { texte: "", erreur: false, secret: true, coupeReponse: d.coupeReponse };
  return { ...reponseBornee(JSON.stringify(coupee), false, [coupee]), coupeReponse: d.coupeReponse };
}

const REFUS_DEPOT: readonly RefusDepot[] = ["illisible", "type", "poids"];

/** Les fichiers que cet isolat du relais passe en même temps. */
const reserverEnVol = budgetEnVol();

/**
 * Un fichier vers l'application qui déclare ce dépôt, sur l'hôte de sa clé. Au journal, l'application et l'issue seulement. Trop
 * de fichiers à la fois dans cet isolat : injoignable, rien n'est parti et l'envoi le reprend plus tard.
 */
export async function deposerFichier(env: EnvApplications, d: DepotFichier): Promise<IssueDepot> {
  const { a, w } = workerDe(env, d.application, "deposerFichier");
  if (!cleValide(a, d.cle) || !depotPermis(a, d)) throw new Error("demande invalide");
  const rendre = reserverEnVol(d.octets.length);
  if (!rendre) {
    noter(d.application, "deposer", "occupe");
    throw new Error("application : injoignable");
  }
  let r: IssueDepot;
  try {
    r = await w.deposer({ application: d.application, action: d.action, cle: d.cle, type: d.type, octets: d.octets });
  } catch (x) {
    const m = (x as Error).message;
    noter(d.application, "deposer", m.startsWith("application : ") && connu(m) ? m.slice(14) : "echec");
    if (connu(m)) throw new Error(m);
    throw new Error("application : échec de l'appel");
  } finally {
    rendre();
  }
  if ("fichier" in r && typeof r.fichier === "string" && IDENTIFIANT_FICHIER.test(r.fichier)) {
    noter(d.application, "deposer", "ok");
    return { fichier: r.fichier };
  }
  if ("refus" in r && REFUS_DEPOT.includes(r.refus)) {
    noter(d.application, "deposer", "refuse");
    return { refus: r.refus };
  }
  noter(d.application, "deposer", "echec");
  throw new Error("application : échec de l'appel");
}

/** L'identifiant de MEGGA auprès de WordPress (app_id, un UUID fixe) : WordPress le garde avec le mot de passe qu'il crée. */
export const APP_ID_WORDPRESS = "53151d52-6ae4-4f52-a75d-ee62382bfe51";
/** L'état d'un essai d'accord, tel que l'instance le tire (auHasard). */
const ETAT = /^[A-Za-z0-9_-]{32,128}$/;

/**
 * L'adresse de la page d'accord de l'éditeur (26.8) : la page lue sur le site par le Worker d'applications, puis ses
 * paramètres, avec l'état et les adresses de la console. WordPress ramène le titulaire à ACCORD_RETOUR, avec le mot de passe
 * créé ou, avant WordPress 7.3, « success=false » au refus. WooCommerce envoie la clé à ACCORD_RAPPEL, puis ramène le
 * titulaire à ACCORD_RETOUR avec « success=1 » ou « success=0 » ; l'état y est aussi le user_id que WooCommerce rend.
 */
export async function accordApplication(env: EnvApplications, d: { application: string; adresse: string; etat: string }): Promise<{ url: string; adresse?: string }> {
  const { a, w } = workerDe(env, d.application, "accordApplication");
  if (!a.accord || adresseSure(d.adresse) !== d.adresse || !ETAT.test(d.etat)) throw new Error("demande invalide");
  if (!env.ACCORD_RETOUR || !env.ACCORD_RAPPEL) throw nonConfigure("accordApplication");
  let point: string | null;
  // Le site : l'adresse demandée, ou celle que le Worker a adoptée après une redirection à « www. » près, jumelle de la
  // demandée (adressesJumelles) ; rien d'autre.
  let site = d.adresse;
  try {
    const r = await w.accord({ application: d.application, adresse: d.adresse });
    point = r.point;
    if (r.adresse !== undefined) {
      if (!adressesJumelles(d.adresse, r.adresse)) point = null;
      else site = r.adresse;
    }
  } catch (x) {
    const m = (x as Error).message;
    noter(d.application, "accord", m === "application : injoignable" ? "injoignable" : "echec");
    if (connu(m)) throw new Error(m);
    throw new Error("application : échec de la vérification");
  }
  // Deuxième contrôle : la page sur l'hôte du site (l'adopté, s'il l'a été), en https.
  let u: URL | null = null;
  try {
    if (point) u = new URL(point);
  } catch {
    u = null;
  }
  if (!u || u.protocol !== "https:" || u.hostname !== new URL(site).hostname) {
    noter(d.application, "accord", "absent");
    throw new Error("accord indisponible");
  }
  noter(d.application, "accord", "offert");
  const retour = `${env.ACCORD_RETOUR}?${new URLSearchParams({ etat: d.etat })}`;
  u.search = String(
    a.id === "wordpress"
      ? new URLSearchParams({ app_name: "MEGGA", app_id: APP_ID_WORDPRESS, success_url: retour, reject_url: `${retour}&success=false` })
      : new URLSearchParams({ app_name: "MEGGA", scope: "read_write", user_id: d.etat, return_url: retour, callback_url: `${env.ACCORD_RAPPEL}?${new URLSearchParams({ etat: d.etat })}` }),
  );
  return site === d.adresse ? { url: u.toString() } : { url: u.toString(), adresse: site };
}
