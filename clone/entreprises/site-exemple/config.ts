// Les réglages du serveur d'un site (contrat : docs/clone-agent/34-contrat-site.md), lus une fois. Un réglage absent ou mal formé arrête
// tout : un secret vide laisserait chacun écrire son cookie, et un refus sans moyen de joindre l'entreprise laisserait quelqu'un sans suite.

export const MINUTE = 60_000;

export interface Plateforme {
  adresse: string;
  /** L'identifiant de l'entreprise, que MEGGA donne avec la clé. */
  entreprise: string;
  /** La clé de portée `site` et son secret : ce serveur n'en tient aucune autre. */
  cle: string;
  secret: string;
  version: number;
}

export interface Config {
  /** L'origine du site, telle que le navigateur l'écrit : « https://www.agence.exemple ». */
  origine: string;
  /** Comment joindre l'entreprise autrement : chaque refus le porte. */
  contact: string;
  plateforme: Plateforme;
  /** Les secrets qui signent le cookie, par version. La plus haute signe ; les autres valent encore, le temps d'une rotation. */
  secretsVisiteur: ReadonlyMap<number, string>;
  /** Le secret sous lequel les adresses et les visiteurs se comptent. */
  secretComptes: string;
}

/**
 * Ce qui passe par minute pleine. Des valeurs de départ, à revoir à l'usage.
 *
 * La plateforme en laisse passer, pour toute l'entreprise, 600 appels, 120 messages et 30 visiteurs neufs ; pour un visiteur, 60 lectures,
 * 60 écritures et 10 messages. Une page ouverte fait de 3 à 12 lectures par minute.
 */
export const LIMITES = {
  /** Une adresse : une dizaine de personnes d'un même bureau. Elle n'a jamais plus du tiers de l'ensemble. */
  adresse: { appels: 120, messages: 30, ouvertures: 6, visiteurs: 6 },
  /** Un visiteur, quelle que soit son adresse : sans elle, un seul cookie porté par mille adresses prendrait la part de tous. */
  visiteur: { appels: 40, messages: 10 },
  /** Tout le site. */
  ensemble: { appels: 540, messages: 110, visiteurs: 25 },
  /** Dans l'ensemble, la part des visiteurs récents. Le reste attend ceux qui écrivaient déjà. */
  recents: { appels: 400, messages: 80 },
} as const;
/** Un visiteur cesse d'être récent ce temps après son premier message. */
export const RECENT_MS = 10 * MINUTE;

/** Les variables et les secrets du Worker. SECRETS_VISITEUR : {"2":"…","1":"…"}. */
export const REGLAGES = ["ORIGINE", "CONTACT", "PLATEFORME", "ENTREPRISE", "CLE_SITE", "SECRET_SITE", "VERSION_SITE", "SECRETS_VISITEUR", "SECRET_COMPTES"] as const;
export type Reglages = Partial<Record<(typeof REGLAGES)[number], string>>;

const SECRET_MIN = 32;

/** L'erreur nomme le réglage, jamais sa valeur. */
export function lireConfig(r: Reglages): Config {
  const exiger = (nom: keyof Reglages, bon: (v: string) => boolean = (v) => !!v.trim()): string => {
    const v = r[nom];
    if (typeof v !== "string" || !bon(v)) throw new Error(`réglage absent ou mal formé : ${nom}`);
    return v;
  };
  const origine = (v: string) => URL.canParse(v) && new URL(v).origin === v && v.startsWith("https://");
  const versions = (v: string): [number, string][] => {
    try {
      return Object.entries(JSON.parse(v) as Record<string, string>).map(([n, s]) => [/^[1-9]\d{0,8}$/.test(n) ? Number(n) : NaN, s]);
    } catch {
      return [];
    }
  };
  const secrets = versions(exiger("SECRETS_VISITEUR", (v) => versions(v).length > 0 && versions(v).every(([n, s]) => n > 0 && typeof s === "string" && s.length >= SECRET_MIN)));
  return {
    origine: exiger("ORIGINE", origine),
    contact: exiger("CONTACT"),
    plateforme: {
      adresse: exiger("PLATEFORME", origine),
      entreprise: exiger("ENTREPRISE"),
      cle: exiger("CLE_SITE"),
      secret: exiger("SECRET_SITE"),
      version: Number(exiger("VERSION_SITE", (v) => /^[1-9]\d{0,8}$/.test(v))),
    },
    secretsVisiteur: new Map(secrets),
    secretComptes: exiger("SECRET_COMPTES", (v) => v.length >= SECRET_MIN),
  };
}
