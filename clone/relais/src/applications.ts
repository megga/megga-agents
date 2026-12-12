// Les applications à clé (sous-lot 26.4, docs/clone-agent/27-applications-a-cle.md) : le relais passe la clé du titulaire
// au Worker d'applications de sa famille, pour un seul appel. Il ne la garde pas et ne l'écrit dans aucun journal : son
// journal ne dit que l'application, le genre d'appel et l'issue.

import { applicationCle, cleValide, type ApplicationsRpc, type Cle, type FamilleApplications } from "../../commun/applications";
import type { OutilTiers, ReponseTiers } from "../../commun/tiers";
import { ARGUMENTS_MAX } from "../../commun/ecritures";
import { reponseBornee } from "./borne";

export interface EnvApplications {
  /** Un Worker d'applications par famille (applications/<famille>.jsonc). Sans lui, ses applications sont fermées. */
  APPLICATIONS_A?: ApplicationsRpc;
  APPLICATIONS_B?: ApplicationsRpc;
}

const NOM_ACTION = /^[A-Za-z0-9_-]{1,100}$/;

function workerDe(env: EnvApplications, application: string) {
  const a = applicationCle(application);
  if (!a) throw new Error("application inconnue");
  const liaisons: Record<FamilleApplications, ApplicationsRpc | undefined> = { a: env.APPLICATIONS_A, b: env.APPLICATIONS_B };
  const w = liaisons[a.famille];
  if (!w) throw new Error("application : fermée");
  return { a, w };
}

const noter = (application: string, appel: string, issue: string) => console.log(JSON.stringify({ relais: "application", application, appel, issue }));

export async function outilsApplication(env: EnvApplications, d: { application: string }): Promise<{ outils: OutilTiers[] }> {
  const { w } = workerDe(env, d.application);
  const r = await w.outils({ application: d.application });
  noter(d.application, "outils", String(r.outils.length));
  return { outils: r.outils };
}

/** Les messages d'un Worker d'applications qui traversent le relais : jamais un texte libre venu d'ailleurs. */
const CONNUS = ["application : connexion à refaire", "application : accès refusé", "application : injoignable", "outil tiers inconnu"];
const connu = (m: string) => m.startsWith("incertain") || CONNUS.includes(m);

export async function verifierCle(env: EnvApplications, d: { application: string; cle: Cle }): Promise<boolean> {
  const { a, w } = workerDe(env, d.application);
  if (!cleValide(a, d.cle)) return false;
  let valide: boolean;
  try {
    valide = (await w.verifier({ application: d.application, cle: d.cle })).valide === true;
  } catch (x) {
    const m = (x as Error).message;
    noter(d.application, "verifier", m === "application : injoignable" ? "injoignable" : "echec");
    // Une panne chez l'éditeur n'est pas un refus de la clé : l'instance ne la compte pas comme un essai manqué.
    if (connu(m)) throw new Error(m);
    throw new Error("application : échec de la vérification");
  }
  noter(d.application, "verifier", valide ? "acceptee" : "refusee");
  return valide;
}

export async function appelerApplication(env: EnvApplications, d: { application: string; action: string; cle: Cle; arguments: Record<string, unknown> }): Promise<ReponseTiers> {
  const { a, w } = workerDe(env, d.application);
  if (!NOM_ACTION.test(d.action) || !cleValide(a, d.cle) || !d.arguments || typeof d.arguments !== "object" || Array.isArray(d.arguments)) throw new Error("demande invalide");
  if (JSON.stringify(d.arguments).length > ARGUMENTS_MAX) throw new Error("demande invalide");
  try {
    const r = await w.executer({ application: d.application, action: d.action, cle: d.cle, arguments: d.arguments });
    noter(d.application, "executer", r.erreur ? "erreur" : "ok");
    // Les secrets cherchés sur le texte rendu entier (le Worker ne coupe jamais, et refuse au-delà d'un million d'octets), puis
    // la borne, dite par un drapeau (borne.ts). Un Worker d'avant, encore en place pendant un déploiement, coupait et le
    // disait : sa coupe est dite de même, jamais tue.
    const b = reponseBornee(String(r.texte), r.erreur === true);
    return r.tronque === true && b.secret !== true ? { ...b, tronque: true } : b;
  } catch (x) {
    const m = (x as Error).message;
    noter(d.application, "executer", m.startsWith("incertain") ? "incertain" : m.startsWith("application : ") ? m.slice(14) : "echec");
    // Seuls les messages connus traversent : jamais un texte libre venu d'ailleurs.
    if (connu(m)) throw new Error(m);
    throw new Error("application : échec de l'appel");
  }
}
