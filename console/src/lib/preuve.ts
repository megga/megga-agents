// Quatre marques de session (décisions de Thomas du 26.11.2026, docs/clone-agent/05 et 24 ; de Julien du 29.11.2026, Q6 de
// l'audit), gardées dans la session de la console (lib/auth.ts) :
// - forteLe, l'authentification forte : une clé d'accès, ou le code de l'application. La console la dit à la porte du clone
//   (forte_le) quand elle demande une session pour valider une proposition : la porte exige qu'elle ait moins de 10 minutes
//   pour un engagement au plancher. Un code de secours ne la pose jamais : il sert à qui a perdu son téléphone, pas à payer.
// - courrielLe, le code reçu par e-mail d'un compte de clone sans clé ni application (api/clone/preuve) : pour un tel compte,
//   c'est elle que la console dit à la porte au plancher (lib/clone-session.ts, preuvePlancher).
// - preuveLe, la preuve d'identité : la clé, le code de l'application, un code de secours, le code par e-mail, l'inscription.
//   Elle ouvre les gestes sur les facteurs (poser une clé, retirer la double authentification...) pendant 10 minutes, jamais
//   le plancher.
// - facteurLe, un facteur du compte donné dans cette session : la clé, le code de l'application, un code de secours, ou une clé
//   qui vient d'être posée ; jamais le code par e-mail ni l'inscription. Elle vaut autant que la session, et ouvre un clone né
//   dans le compte d'une entreprise (lib/clone-facteur.ts).
// Sans dépendance au serveur : les essais et les écrans s'en servent aussi.

/** Au-delà, la console ne dit plus l'heure à la porte (la porte l'ignorerait aussi). */
export const FORTE_MAX_MS = 12 * 3600_000;

/**
 * La fenêtre d'une preuve : au plancher (la porte : la forte, ou le code reçu par e-mail d'un compte sans clé ni application),
 * ou d'identité pour changer une clé ou la double authentification (ici).
 */
export const PREUVE_MS = 10 * 60_000;

/** Une date lue de la session (Date, texte ISO, ou millisecondes), en millisecondes ; sinon undefined. */
export function enMs(v: unknown): number | undefined {
  if (v === null || v === undefined || v === "") return undefined;
  const t = v instanceof Date ? v.getTime() : typeof v === "number" ? v : typeof v === "string" ? (/^\d+$/.test(v) ? Number(v) : Date.parse(v)) : NaN;
  return Number.isFinite(t) ? t : undefined;
}

/**
 * forte_le : l'heure d'une marque de la session (forteLe, ou courrielLe pour un compte sans clé ni application), seulement si
 * elle a moins de 12 heures et n'est pas dans le futur.
 */
export function forteLe(v: unknown, maintenant = Date.now()): number | undefined {
  const t = enMs(v);
  return t !== undefined && t <= maintenant && maintenant - t < FORTE_MAX_MS ? t : undefined;
}

/** Une preuve de moins de 10 minutes, jamais dans le futur. */
export function recente(v: unknown, maintenant = Date.now()): boolean {
  const t = enMs(v);
  return t !== undefined && t <= maintenant && maintenant - t < PREUVE_MS;
}

/** Le refus de la porte qui demande une preuve récente, au plancher (clone/src/titulaire/instance.ts). */
export const estRefusSansPreuve = (message: string) => /preuve d'identité attendue/.test(message);

/** Le code d'erreur de Better Auth quand un geste sur les facteurs forts attend une preuve récente (lib/auth.ts). */
export const PREUVE_ATTENDUE = "PREUVE_ATTENDUE";

/** Le code d'erreur de Better Auth quand le clone du compte exige un facteur et que ce geste retirerait le dernier (lib/auth.ts). */
export const DERNIER_FACTEUR = "DERNIER_FACTEUR";

/**
 * Le code d'erreur de Better Auth quand l'onglet dit un autre compte que celui de la session (lib/auth.ts, CHEMINS_DU_COMPTE) :
 * le logiciel du clone le dit comme une session expirée (lib/auth-client.ts).
 */
export const AUTRE_COMPTE = "AUTRE_COMPTE";

/**
 * L'adresse masquée de la fenêtre de la preuve (la toile, `masque`) : la première lettre, des points, la dernière (au-delà de
 * deux), puis le domaine : « c•••••e@exemple.ch ».
 */
export function masquerAdresse(courriel: string): string {
  const i = courriel.indexOf("@");
  if (i < 1) return courriel;
  const nom = courriel.slice(0, i);
  return `${nom.charAt(0)}•••••${nom.length > 2 ? nom.slice(-1) : ""}${courriel.slice(i)}`;
}

/**
 * La session fermée sous une fenêtre de preuve (expirée, ou close après cinq mauvais codes) : la fenêtre le dit, et le logiciel
 * du clone l'annonce par-dessus (components/clone/etats.tsx, SessionExpiree), comme pour ses propres appels.
 */
export const EVENEMENT_SESSION_EXPIREE = "megga:session-expiree";

/**
 * Un 401 d'une route du clone reçu hors de fetch (l'envoi des pièces jointes passe par XHR pour sa progression) : la même
 * fenêtre « Session expirée » que pour fetch, par l'événement. Rien hors du navigateur, rien pour un autre statut.
 */
export function direSessionExpiree(statut: number): void {
  if (statut === 401 && typeof window !== "undefined") window.dispatchEvent(new Event(EVENEMENT_SESSION_EXPIREE, { cancelable: true }));
}

/**
 * Un code de secours tel que Better Auth le garde et le compare à l'identique (dix signes : cinq, un tiret, cinq) : sans
 * espaces, le tiret remis s'il manque. Partout où il se tape : la fenêtre de la preuve, la connexion du clone et de l'équipe.
 */
export function codeSecours(saisi: string): string {
  const v = saisi.replace(/\s/g, "");
  return /^[A-Za-z0-9]{10}$/.test(v) ? `${v.slice(0, 5)}-${v.slice(5)}` : v;
}

/**
 * Ce qu'un compte peut donner comme preuve : une clé d'accès, le code de sa double authentification. `secours` : il a des codes
 * de secours sans l'application (un clone ouvert depuis le compte d'une entreprise, lib/clone-secours.ts) ; avec elle, `code`
 * suffit à le dire.
 */
export type Facteurs = { cle: boolean; code: boolean; secours?: true };

/** Les méthodes de la fenêtre de la preuve, dans l'ordre. `secoursPermis` : faux au plancher. */
export const methodesDe = (f: Facteurs, secoursPermis: boolean): ("cle" | "appli" | "secours")[] => [
  ...(f.cle ? (["cle"] as const) : []),
  ...(f.code ? (["appli"] as const) : []),
  ...((f.code || f.secours) && secoursPermis ? (["secours"] as const) : []),
];

/** La route du code par e-mail de l'équipe (api/admin/compte/preuve), au contrat de celle du clone. */
export const ROUTE_PREUVE_EQUIPE = "/api/admin/compte/preuve";
