// La configuration d'une entreprise (plan 26.E, E1), posée par MEGGA à la création, puis remplacée en entier : son métier, ses consignes, ses rôles et leurs
// gestes, ce qu'elle déclare d'elle, ses mots, ses textes, ses plafonds, ses durées.
//
// Lue comme la définition des spécialistes (commun/specialistes.ts) : un champ inconnu est refusé, rien n'est converti, tout est
// borné. Un message d'erreur nomme le champ, jamais sa valeur. Les garde-fous viennent du métier, donc du catalogue : écrits ici,
// ils sont un champ inconnu. Aucun texte n'a de valeur par défaut : ils sont à l'entreprise.

import { definition, specialiste } from "../../../commun/specialistes";

/**
 * Une configuration gardée n'est plus jugée ni complétée à la lecture : un champ ajouté demande une version, et sa conversion. Les
 * textes `main` et `identite` (E2), puis les plafonds `reponses_heure`, `alerte_lectures_jour`, `messages_site_jour` et `alertes_site_jour` (E6), sont entrés
 * sans monter la version : aucune entreprise n'existait encore, et ils sont facultatifs.
 */
export const VERSION_CONFIG = 1;
/**
 * Les textes fixes que l'entreprise peut donner. Ceux d'un tour (E2) : `mention` part avant le premier message automatique ;
 * `alerte` répond à un mot d'alerte ; `panne`, à une panne ou à un plafond ; `main`, quand le contrôle retient la réponse ;
 * `identite`, quand la passerelle a remplacé une réponse qui nommait sa technique.
 */
export const TEXTES = ["mention", "alerte", "panne", "main", "identite", "sans_texte", "gestes", "repli"] as const;
/** Combien de jours une conversation close se garde. */
export const CONVERSATIONS_JOURS = [30, 90, 180, 365, 730] as const;
/** Après combien de jours sans message une conversation se ferme, et d'heures une main prise revient à l'agent (E4). */
export const FERMETURE_JOURS = [7, 14, 30, 60, 90] as const;
export const REPRISE_HEURES = [1, 4, 12, 24, 48, 72] as const;

export interface ConfigEntreprise {
  version: 1;
  metier: string;
  consignes: string;
  /** Par rôle, les gestes que l'agent peut faire pour une personne de ce rôle. */
  roles: Record<string, string[]>;
  coordonnees: { sites: string[]; adresses: string[]; telephones: string[]; courriels: string[]; ibans: string[] };
  noms: { entreprise: string; enseignes: string[]; praticiens: string[]; equipe: string[] };
  mots: { alerte: string[]; interdits: string[] };
  textes: Partial<Record<(typeof TEXTES)[number], string>>;
  /**
   * Par jour ; `argent_jour` en millionièmes de dollar. `reponses_heure` : les réponses de l'équipe, par heure pleine.
   * `messages_site_jour` : les messages des visiteurs du site que l'instance garde.
   * `alertes_site_jour` : ceux qui, au-delà, passent encore pour leur mot d'alerte (arrivee.ts).
   * `alerte_lectures_jour` n'arrête rien : MEGGA est avertie (appels.ts).
   */
  plafonds: { tours_personne_jour?: number; tours_jour?: number; argent_jour?: number; envois_jour?: number; reponses_heure?: number; alerte_lectures_jour?: number; messages_site_jour?: number; alertes_site_jour?: number };
  durees: { conversations_jours: number; fermeture_jours: number; reprise_heures: number; repli_heures: number };
}

/** Ce qu'un tour exige de la configuration : sans l'un de ces champs, aucun modèle n'est appelé (tour.ts). */
const TEXTES_DU_TOUR = ["mention", "alerte", "panne", "main", "identite"] as const;
const PLAFONDS_DU_TOUR = ["tours_personne_jour", "tours_jour", "argent_jour"] as const;
/** Les champs qui manquent pour servir un tour, nommés comme dans la configuration. */
export const manques = (c: ConfigEntreprise): string[] => [
  ...TEXTES_DU_TOUR.filter((k) => !c.textes[k]).map((k) => `textes.${k}`),
  // Un serveur en pause ou au repos clôt le tour par ce texte : dès qu'un rôle a des gestes, il est dû.
  ...(!c.textes.gestes && Object.values(c.roles).some((g) => g.length) ? ["textes.gestes"] : []),
  ...PLAFONDS_DU_TOUR.filter((k) => c.plafonds[k] === undefined).map((k) => `plafonds.${k}`),
];

const BORNES = { consignes: 20_000, texte: 2_000, nom: 120, mot: 80, adresse: 300, site: 300, roles: 20, gestes: 100, coordonnees: 100, noms: 300, mots: 2_000 };
/** Une configuration entière, en octets : elle tient dans une ligne de la base et dans le corps d'une route d'administration. */
export const TAILLE_MAX = 256 * 1024;
const PLAFONDS = { tours_personne_jour: 10_000, tours_jour: 1_000_000, argent_jour: 10_000_000_000, envois_jour: 1_000_000, reponses_heure: 100_000, alerte_lectures_jour: 1_000_000, messages_site_jour: 1_000_000, alertes_site_jour: 1_000_000 };
/** Les plafonds que la configuration peut taire, avec leur valeur à l'usage : ils n'y entrent pas d'eux-mêmes. */
export const PLAFONDS_TUS = { reponses_heure: 120, alerte_lectures_jour: 3_000, messages_site_jour: 5_000, alertes_site_jour: 500 } as const;
/** L'alerte se donne à chaque multiple : zéro n'en a pas. */
const PLANCHER = (k: keyof typeof PLAFONDS) => (k === "alerte_lectures_jour" ? 1 : 0);
/** Le repli d'une main que personne ne prend, en heures : le plus petit, le plus grand. */
const REPLI_HEURES = [1, 168] as const;
/** Les durées que la configuration peut taire, avec leur valeur. */
const DUREES = { fermeture_jours: 30, reprise_heures: 24, repli_heures: 2 };

const TELEPHONE = /^\+[1-9]\d{6,14}$/;
const COURRIEL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
/** La forme d'un rôle et d'un geste, celle de `serveur_outils` : le nom d'un outil ne se lit que d'une façon et n'est jamais coupé. */
export const ROLE = /^[a-z]{1,40}$/;
const GESTE = /^[A-Za-z0-9_-]{1,64}$/;
const ROLE_ET_GESTE = 60;
/** Un signe de commande, hors tabulation et retour à la ligne. */
const COMMANDE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export class ConfigInvalide extends Error {}

const refus = (message: string): never => {
  throw new ConfigInvalide(message);
};

/** Un objet, ses clés prises dans `admises`, celles de `requises` présentes. */
function objet(nom: string, v: unknown, admises: readonly string[], requises: readonly string[] = admises): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return refus(`${nom} : un objet`);
  const o = v as Record<string, unknown>;
  // Une clé qui n'a pas la forme d'un nom de champ est peut-être une valeur mal rangée : elle n'est pas répétée.
  for (const k of Object.keys(o)) if (!admises.includes(k)) refus(`${nom}${/^[a-z_]{1,40}$/.test(k) ? `.${k}` : ""} : champ inconnu`);
  for (const k of requises) if (!Object.hasOwn(o, k)) refus(`${nom}.${k} : attendu`);
  return o;
}

function texte(nom: string, v: unknown, maximum: number): string {
  if (typeof v !== "string" || !v.trim()) return refus(`${nom} : un texte`);
  if ([...v].length > maximum) refus(`${nom} : trop long`);
  if (COMMANDE.test(v) || !v.isWellFormed()) refus(`${nom} : signe non admis`);
  return v;
}

function liste(nom: string, v: unknown, maximum: number, lire: (nom: string, x: unknown) => string): string[] {
  if (!Array.isArray(v)) return refus(`${nom} : une liste`);
  if (v.length > maximum) refus(`${nom} : trop long`);
  const lus = v.map((x, i) => lire(`${nom}.${i}`, x));
  if (new Set(lus).size !== lus.length) refus(`${nom} : un doublon`);
  return lus;
}

function entier(nom: string, v: unknown, minimum: number, maximum: number): number {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < minimum || v > maximum) return refus(`${nom} : un entier de ${minimum} à ${maximum}`);
  return v;
}

/** Une valeur d'une liste fermée. */
function parmi(nom: string, v: unknown, admises: readonly number[]): number {
  return typeof v === "number" && admises.includes(v) ? v : refus(`${nom} : ${admises.join(", ")}`);
}

const deForme = (forme: RegExp) => (nom: string, v: unknown) => (typeof v === "string" && forme.test(v) ? v : refus(`${nom} : forme non valable`));
const deTexte = (maximum: number) => (nom: string, v: unknown) => texte(nom, v, maximum);

function site(nom: string, v: unknown): string {
  const t = texte(nom, v, BORNES.site);
  const u = URL.canParse(t) ? new URL(t) : null;
  if (!t.startsWith("https://") || /\s/.test(t) || !u || u.username || u.password) refus(`${nom} : une adresse en https`);
  return t;
}

/** Un IBAN, sans espaces, et sa clé de contrôle : une faute de frappe enverrait un paiement ailleurs. */
function iban(nom: string, v: unknown): string {
  if (typeof v !== "string" || !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(v)) return refus(`${nom} : forme non valable`);
  let reste = 0;
  for (const c of v.slice(4) + v.slice(0, 4)) for (const chiffre of String(parseInt(c, 36))) reste = (reste * 10 + Number(chiffre)) % 97;
  if (reste !== 1) refus(`${nom} : clé de contrôle fausse`);
  return v;
}

function metier(v: unknown, zone: string): string {
  const d = definition();
  const s = specialiste(d, v);
  if (!s) return refus("metier : absent du catalogue");
  const sante = [...s.garde_fous, ...s.metiers.flatMap((m) => d.metiers[m].garde_fous)].includes("sante");
  // La règle de l'atelier (atelier/gabarits, PAS_AUX_ETATS_UNIS) : aucun métier de santé dans la zone États-Unis.
  if (sante && zone === "etats-unis") refus("metier : la santé n'est pas servie dans cette zone");
  return s.id;
}

function roles(v: unknown): Record<string, string[]> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return refus("roles : un objet");
  const lus = Object.entries(v);
  if (lus.length > BORNES.roles) refus("roles : trop long");
  return Object.fromEntries(
    lus
      .map(([role, gestes]): [string, string[]] => {
        // « bloque » est un état que la plateforme pose sur une personne, pas un rôle que l'entreprise sert.
        if (!ROLE.test(role) || role === "bloque") refus("roles : nom de rôle non valable");
        return [
          role,
          liste(`roles.${role}`, gestes, BORNES.gestes, (nom, x) => {
            const geste = deForme(GESTE)(nom, x);
            if (role.length + geste.length > ROLE_ET_GESTE) refus(`${nom} : trop long avec son rôle`);
            return geste;
          }),
        ];
      })
      // L'ordre des rôles ne dit rien : deux configurations qui ne diffèrent que par lui sont la même.
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
}

/** Une configuration validée, ses champs dans un ordre fixe, les durées complétées ; ConfigInvalide sinon. */
export function lireConfig(brut: unknown, zone: string): ConfigEntreprise {
  const c = objet("config", brut, ["version", "metier", "consignes", "roles", "coordonnees", "noms", "mots", "textes", "plafonds", "durees"]);
  if (c.version !== VERSION_CONFIG) refus(`version : ${VERSION_CONFIG}`);
  const coordonnees = objet("coordonnees", c.coordonnees, ["sites", "adresses", "telephones", "courriels", "ibans"]);
  const noms = objet("noms", c.noms, ["entreprise", "enseignes", "praticiens", "equipe"]);
  const mots = objet("mots", c.mots, ["alerte", "interdits"]);
  const textes = objet("textes", c.textes, TEXTES, []);
  const plafonds = objet("plafonds", c.plafonds, Object.keys(PLAFONDS), []);
  const durees = objet("durees", c.durees, ["conversations_jours", ...Object.keys(DUREES)], ["conversations_jours"]);
  const duree: Record<string, unknown> = { ...DUREES, ...durees };
  const nommes = (k: string) => liste(`noms.${k}`, noms[k], BORNES.noms, deTexte(BORNES.nom));
  const listeDeMots = (k: string) => liste(`mots.${k}`, mots[k], BORNES.mots, deTexte(BORNES.mot));
  const declarees = (k: string, lire: (nom: string, x: unknown) => string) => liste(`coordonnees.${k}`, coordonnees[k], BORNES.coordonnees, lire);
  const lue: ConfigEntreprise = {
    version: VERSION_CONFIG,
    metier: metier(c.metier, zone),
    consignes: texte("consignes", c.consignes, BORNES.consignes),
    roles: roles(c.roles),
    coordonnees: {
      sites: declarees("sites", site),
      adresses: declarees("adresses", deTexte(BORNES.adresse)),
      telephones: declarees("telephones", deForme(TELEPHONE)),
      courriels: declarees("courriels", deForme(COURRIEL)),
      ibans: declarees("ibans", iban),
    },
    noms: { entreprise: texte("noms.entreprise", noms.entreprise, BORNES.nom), enseignes: nommes("enseignes"), praticiens: nommes("praticiens"), equipe: nommes("equipe") },
    mots: { alerte: listeDeMots("alerte"), interdits: listeDeMots("interdits") },
    textes: Object.fromEntries(TEXTES.filter((k) => Object.hasOwn(textes, k)).map((k) => [k, texte(`textes.${k}`, textes[k], BORNES.texte)])),
    plafonds: Object.fromEntries(
      (Object.keys(PLAFONDS) as (keyof typeof PLAFONDS)[]).filter((k) => Object.hasOwn(plafonds, k)).map((k) => [k, entier(`plafonds.${k}`, plafonds[k], PLANCHER(k), PLAFONDS[k])]),
    ),
    durees: {
      conversations_jours: parmi("durees.conversations_jours", duree.conversations_jours, CONVERSATIONS_JOURS),
      fermeture_jours: parmi("durees.fermeture_jours", duree.fermeture_jours, FERMETURE_JOURS),
      reprise_heures: parmi("durees.reprise_heures", duree.reprise_heures, REPRISE_HEURES),
      repli_heures: entier("durees.repli_heures", duree.repli_heures, ...REPLI_HEURES),
    },
  };
  if (new TextEncoder().encode(JSON.stringify(lue)).byteLength > TAILLE_MAX) refus("config : trop longue");
  return lue;
}
