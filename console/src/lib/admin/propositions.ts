import { estObjet, type ChampErreur } from "./champs";
import { TA } from "./textes";

// Les voix et les applications que MEGGA propose à tous les clients (atelier/propositions.py) : leurs formes, la liste entière
// que l'atelier attend à chaque changement, et ses refus champ par champ en mots de la console. Un module neutre : l'écran des
// Réglages et sa route le partagent.

export type VoixProposee = { id: string; nom: string; description: string };

/**
 * Une application du réglage. Le client n'en lit que le titre et la description ; auth_config (la configuration où il connecte
 * son compte), boite (le service, pour savoir s'il est connecté) et outils (les actions que l'agent reçoit) restent à MEGGA.
 */
export type ApplicationProposee = { id: string; titre: string; description: string; auth_config: string; boite: string; outils: string[] };

/** empreinte : celle de la lecture d'où part un changement ; l'atelier le refuse (409) si les listes ont changé depuis. */
export type ReglagePropositions = { voix: VoixProposee[]; outils: ApplicationProposee[]; empreinte?: string };

/** GET et PUT /propositions : ce que voit un client, et pour MEGGA le réglage complet et son empreinte. */
export type Propositions = { voix: VoixProposee[]; outils: Pick<ApplicationProposee, "id" | "titre" | "description">[]; reglage?: ReglagePropositions; empreinte?: string };

export const VOIX_MAX = 8;
export const APPLICATIONS_MAX = 12;

/** L'identifiant d'une application neuve, tiré de son titre (2 à 31 signes, atelier/propositions.py) et libre dans la liste. */
export function identifiantApplication(titre: string, pris: readonly string[]): string {
  const mots = titre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 27).replace(/-+$/, "");
  const racine = mots.length > 1 ? mots : "application";
  let id = racine;
  for (let i = 2; pris.includes(id); i++) id = `${racine}-${i}`;
  return id;
}

/** Les actions tapées dans la fenêtre, une par ligne (ou séparées par une virgule), en majuscules, chacune une fois. */
export function actionsDe(texte: string): string[] {
  return [...new Set(texte.split(/[\s,;]+/).filter(Boolean).map((x) => x.toUpperCase()))];
}

/** La voix de la fenêtre dans la liste : à la place de celle qu'on a ouverte, ou à la fin. */
export function avecVoix(r: ReglagePropositions, ouverte: string | null, voix: VoixProposee): ReglagePropositions {
  return { ...r, voix: ouverte === null ? [...r.voix, voix] : r.voix.map((x) => (x.id === ouverte ? voix : x)) };
}

/** L'application de la fenêtre : la neuve reçoit son identifiant ; l'ouverte garde le sien, que l'accueil des clients retient. */
export function avecApplication(r: ReglagePropositions, ouverte: string | null, a: Omit<ApplicationProposee, "id">): ReglagePropositions {
  if (ouverte !== null) return { ...r, outils: r.outils.map((x) => (x.id === ouverte ? { ...a, id: ouverte } : x)) };
  return { ...r, outils: [...r.outils, { ...a, id: identifiantApplication(a.titre, r.outils.map((x) => x.id)) }] };
}

export const sansVoix = (r: ReglagePropositions, id: string): ReglagePropositions => ({ ...r, voix: r.voix.filter((x) => x.id !== id) });
export const sansApplication = (r: ReglagePropositions, id: string): ReglagePropositions => ({ ...r, outils: r.outils.filter((x) => x.id !== id) });

/** Un champ de l'atelier (« outils.2.auth_config ») en mots de la console : son nom à l'écran, et la règle qu'il n'a pas suivie. */
function champClair({ champ, message }: ChampErreur): ChampErreur {
  const [liste, , nom] = champ.split(".");
  const P = TA.champsPropositions;
  if (nom === undefined) {
    const double = /double/i.test(message);
    if (liste === "voix") return double ? { champ: P.identifiantVoix, message: TA.voixEnDouble } : { champ: P.lesVoix, message: TA.voixNombre(VOIX_MAX) };
    if (liste === "outils") return { champ: P.lesApplications, message: double ? TA.applicationEnDouble : TA.applicationsNombre(APPLICATIONS_MAX) };
    return { champ: P.lesPropositions, message: TA.regleGenerale };
  }
  if (liste === "voix") {
    if (nom === "id") return { champ: P.identifiantVoix, message: TA.regleIdentifiantVoix };
    if (nom === "description") return { champ: P.description, message: TA.regleTexte(120) };
    return { champ: P.nom, message: TA.regleTexte(40) };
  }
  if (nom === "auth_config") return { champ: P.connexion, message: TA.regleConnexion };
  if (nom === "boite") return { champ: P.service, message: TA.regleService };
  if (nom === "outils") return { champ: P.actions, message: TA.regleActions };
  if (nom === "description") return { champ: P.description, message: TA.regleTexte(160) };
  return { champ: P.nom, message: TA.regleTexte(40) };
}

/** Les refus de l'atelier pour l'écran : ses phrases nomment les services derrière MEGGA, elles ne passent pas ; un doublon une fois. */
export function champsClairs(champs: readonly ChampErreur[]): ChampErreur[] {
  const vus = new Map<string, ChampErreur>();
  for (const c of champs.map(champClair)) vus.set(`${c.champ} ${c.message}`, c);
  return [...vus.values()];
}

const ID_APPLICATION = /^[a-z0-9][a-z0-9-]{1,30}$/;

/** Ce que le journal garde d'un réglage : combien de voix, et les applications par leur identifiant ; aucune configuration. */
export function resumePropositions(corps: unknown): { voix: number; applications: (string | null)[] } | null {
  if (!estObjet(corps)) return null;
  const { voix, outils } = corps;
  return {
    voix: Array.isArray(voix) ? voix.length : 0,
    applications: (Array.isArray(outils) ? outils.slice(0, APPLICATIONS_MAX) : []).map((o) => (estObjet(o) && typeof o.id === "string" && ID_APPLICATION.test(o.id) ? o.id : null)),
  };
}
