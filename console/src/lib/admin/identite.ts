import { DEVISES, deviseDe, deviseProposee, type Devise } from "./argent-devises";
import { estObjet } from "./champs";
import type { FicheEntreprise } from "./fiche";
import { TE } from "./textes-entreprises";

// L'onglet Identité d'une entreprise et la fenêtre Nouvelle entreprise (toile Console MEGGA, Entreprises.dc.html, kid et
// ken-nv) : les mêmes champs, les mêmes listes. Ce qui est de la fiche (atelier/fiche.py : numéros, responsable, adresse,
// devise) s'enregistre tout de suite, sans version ; le pays a sa route ; ce qui est de l'agent (entreprise, prénom, zone,
// langue, fuseau, WhatsApp) prépare une nouvelle version. Fonctions pures, pour le formulaire et les essais.

export { DEVISES, deviseProposee, type Devise };

/** Les langues de la toile : le code de l'agent (^[a-z]{2}$) et son nom court. */
export const LANGUES: readonly { valeur: string; nom: string }[] = [
  { valeur: "fr", nom: "FR" },
  { valeur: "de", nom: "AL" },
  { valeur: "it", nom: "IT" },
  { valeur: "en", nom: "AN" },
  { valeur: "es", nom: "ES" },
  { valeur: "pt", nom: "PO" },
  { valeur: "nl", nom: "NL" },
];

/** Les fuseaux de la toile, dans son ordre : la zone IANA que l'agent reçoit, et son nom. */
export const FUSEAUX: readonly { valeur: string; nom: string }[] = [
  { valeur: "Europe/Zurich", nom: "Europe, Zurich" },
  { valeur: "Europe/Paris", nom: "Europe, Paris" },
  { valeur: "Europe/Brussels", nom: "Europe, Bruxelles" },
  { valeur: "Europe/Luxembourg", nom: "Europe, Luxembourg" },
  { valeur: "Europe/Berlin", nom: "Europe, Berlin" },
  { valeur: "Europe/Rome", nom: "Europe, Rome" },
  { valeur: "Europe/Madrid", nom: "Europe, Madrid" },
  { valeur: "Europe/Lisbon", nom: "Europe, Lisbonne" },
  { valeur: "Europe/Amsterdam", nom: "Europe, Amsterdam" },
  { valeur: "Europe/London", nom: "Europe, Londres" },
  { valeur: "Africa/Casablanca", nom: "Afrique, Casablanca" },
  { valeur: "Africa/Tunis", nom: "Afrique, Tunis" },
  { valeur: "Africa/Algiers", nom: "Afrique, Alger" },
  { valeur: "America/Toronto", nom: "Amérique, Montréal" },
  { valeur: "America/New_York", nom: "Amérique, New York" },
  { valeur: "America/Los_Angeles", nom: "Amérique, Los Angeles" },
  { valeur: "America/Sao_Paulo", nom: "Amérique, São Paulo" },
  { valeur: "Asia/Dubai", nom: "Asie, Dubaï" },
  { valeur: "Asia/Singapore", nom: "Asie, Singapour" },
  { valeur: "Asia/Tokyo", nom: "Asie, Tokyo" },
  { valeur: "Australia/Sydney", nom: "Océanie, Sydney" },
];

/** Les fuseaux à choisir : ceux de la toile, plus celui de la configuration s'il n'y est pas (dit tel quel). */
export function fuseauxAvec(actuel: string): { valeur: string; nom: string }[] {
  return actuel && !FUSEAUX.some((f) => f.valeur === actuel) ? [...FUSEAUX, { valeur: actuel, nom: actuel }] : [...FUSEAUX];
}

const PAYS_LANGUE: Record<string, string> = { CH: "fr", FR: "fr", BE: "fr", LU: "fr", DE: "de", AT: "de", IT: "it", ES: "es", PT: "pt", NL: "nl", GB: "en", US: "en", CA: "fr", IE: "en", AU: "en", BR: "pt", MA: "fr", TN: "fr", DZ: "fr" };
const PAYS_FUSEAU: Record<string, string> = {
  CH: "Europe/Zurich", FR: "Europe/Paris", BE: "Europe/Brussels", LU: "Europe/Luxembourg", DE: "Europe/Berlin", AT: "Europe/Berlin",
  IT: "Europe/Rome", ES: "Europe/Madrid", PT: "Europe/Lisbon", NL: "Europe/Amsterdam", GB: "Europe/London", US: "America/New_York",
  CA: "America/Toronto", IE: "Europe/London", AU: "Australia/Sydney", BR: "America/Sao_Paulo", MA: "Africa/Casablanca",
  TN: "Africa/Tunis", DZ: "Africa/Algiers", AE: "Asia/Dubai", SG: "Asia/Singapore", JP: "Asia/Tokyo",
};

/** Le nom du numéro d'entreprise selon le pays (IDE, SIREN, BCE, RCS), sinon « Numéro d'entreprise ». */
export function nomNumeroEntreprise(pays: string): string {
  return Object.hasOwn(TE.numerosEntreprise, pays) ? TE.numerosEntreprise[pays] : TE.numeroEntreprise;
}

/** Les valeurs du formulaire, toutes en texte ; pays : un code ISO ou "" ; numero : l'identifiant Meta, en chiffres. */
export type ValeursIdentite = {
  entreprise: string;
  id: string;
  numero_entreprise: string;
  tva: string;
  parrain: string;
  responsable_nom: string;
  responsable_email: string;
  responsable_telephone: string;
  site: string;
  adresse: string;
  code_postal: string;
  ville: string;
  pays: string;
  devise: Devise;
  zone: string;
  fuseau: string;
  prenom: string;
  numero: string;
  langue: string;
};
export type CleIdentite = keyof ValeursIdentite;

/** Les champs texte de la fiche que le formulaire montre (tous ceux de l'atelier, la devise à part). */
export const CHAMPS_FICHE_FORM = [
  "numero_entreprise", "tva", "responsable_nom", "responsable_email", "responsable_telephone", "site", "adresse", "code_postal", "ville",
] as const;
/** Les champs de l'agent : ils vont dans une nouvelle version. */
const CHAMPS_AGENT: readonly CleIdentite[] = ["entreprise", "prenom", "zone", "langue", "fuseau", "numero"];

const txt = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/**
 * Les valeurs d'une entreprise : sa fiche, son pays, et la configuration de sa dernière version. La devise : celle de sa
 * fiche, sinon celle que l'atelier lit pour elle (GET /clients/{id}, devise : le catalogue d'avant, sinon le pays), sinon
 * celle de son pays (argent-devises.ts, deviseDe).
 */
export function valeursDe(
  id: string,
  config: Record<string, unknown> | null,
  fiche: Partial<FicheEntreprise> | null | undefined,
  pays: string | null | undefined,
  deviseLue?: string | null,
): ValeursIdentite {
  const c = config ?? {};
  const wa = estObjet(c.whatsapp) ? c.whatsapp : {};
  const f = fiche ?? {};
  const p = pays ?? "";
  return {
    entreprise: txt(c.entreprise),
    id,
    numero_entreprise: txt(f.numero_entreprise),
    tva: txt(f.tva),
    parrain: "",
    responsable_nom: txt(f.responsable_nom),
    responsable_email: txt(f.responsable_email),
    responsable_telephone: txt(f.responsable_telephone),
    site: txt(f.site),
    adresse: txt(f.adresse),
    code_postal: txt(f.code_postal),
    ville: txt(f.ville),
    pays: p,
    devise: deviseDe(f.devise, p, deviseLue),
    zone: txt(c.zone),
    fuseau: txt(c.fuseau),
    prenom: txt(c.nom_agent),
    numero: txt(wa.numero_id),
    langue: txt(c.langue),
  };
}

/** Les valeurs de départ de Nouvelle entreprise : Europe, français, Zurich, CHF ; la zone si le catalogue l'a. */
export function valeursNouvelles(zones: readonly string[]): ValeursIdentite {
  return {
    ...valeursDe("", null, null, null),
    zone: zones.includes("europe") ? "europe" : (zones[0] ?? ""),
    langue: "fr",
    fuseau: "Europe/Zurich",
  };
}

/**
 * Un nouveau pays : la langue et le fuseau suivent, sauf ceux que le membre a déjà changés. La devise ne suit qu'à la création
 * (proposerDevise) : celle d'une entreprise qui existe déjà, réglée ou payée, ne change jamais d'office.
 */
export function avecPays(v: ValeursIdentite, pays: string, touches: ReadonlySet<CleIdentite>, proposerDevise = true): ValeursIdentite {
  return {
    ...v,
    pays,
    devise: !proposerDevise || touches.has("devise") ? v.devise : deviseProposee(pays),
    langue: touches.has("langue") || !PAYS_LANGUE[pays] ? v.langue : PAYS_LANGUE[pays],
    fuseau: touches.has("fuseau") || !PAYS_FUSEAU[pays] ? v.fuseau : PAYS_FUSEAU[pays],
  };
}

/** Le numéro WhatsApp n'est qu'un identifiant Meta : des chiffres, sans indicatif ni drapeau. */
export const chiffres = (t: string) => t.replace(/\D/g, "").slice(0, 30);

/** Le site tel qu'il part : https:// devant une adresse tapée sans http(s)://, que l'atelier refuserait (422). */
export function siteComplet(site: string): string {
  const s = site.trim();
  return s && !/^https?:\/\//i.test(s) ? `https://${s}` : s;
}

/** Ce qui ne va pas (le champ prend la classe « faux ») : l'entreprise vide, l'identifiant, l'e-mail ou le site mal formés. */
export function validite(v: ValeursIdentite): Record<"entreprise" | "id" | "responsable_email" | "site", boolean> {
  const mail = v.responsable_email.trim();
  const site = v.site.trim();
  return {
    entreprise: v.entreprise.trim() !== "",
    id: /^[a-z0-9][a-z0-9-]{0,62}$/.test(v.id.trim()),
    responsable_email: !mail || /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(mail),
    // Comme l'atelier (atelier/fiche.py) : http ou https, un hôte sans identifiants ; une adresse sans http(s):// part en https://.
    site: !site || (siteComplet(site).length <= 300 && /^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(:[0-9]{1,5})?([/?#][^\s]*)?$/i.test(siteComplet(site))),
  };
}
export const estValide = (v: ValeursIdentite) => Object.values(validite(v)).every(Boolean);

/** Les champs changés par rapport aux valeurs enregistrées (espaces en bord ignorés). */
export function modifies(v: ValeursIdentite, v0: ValeursIdentite): CleIdentite[] {
  return (Object.keys(v) as CleIdentite[]).filter((k) => v[k].trim() !== v0[k].trim());
}

/** Un champ de la fiche tel qu'il part : "" devenu null, le site complété de https://. */
const champFiche = (k: (typeof CHAMPS_FICHE_FORM)[number], x: string) => (k === "site" ? siteComplet(x) : x.trim()) || null;

/**
 * Le corps de PATCH /fiche : les seuls champs changés de la fiche, "" devenu null. La devise ne part que si elle change, ou si
 * la fiche n'en a pas encore (reglee faux) : elle y reçoit alors sa devise effective, au premier enregistrement. Rien : null.
 */
export function corpsFiche(v: ValeursIdentite, v0: ValeursIdentite, reglee = true): Record<string, string | null> | null {
  const c: Record<string, string | null> = {};
  for (const k of CHAMPS_FICHE_FORM) if (v[k].trim() !== v0[k].trim()) c[k] = champFiche(k, v[k]);
  if (v.devise !== v0.devise || !reglee) c.devise = v.devise;
  return Object.keys(c).length ? c : null;
}

/** Les changements de la configuration de l'agent (une nouvelle version) ; un WhatsApp vidé retire le canal. Rien : null. */
export function changementsAgent(v: ValeursIdentite, v0: ValeursIdentite): Record<string, unknown> | null {
  const c: Record<string, unknown> = {};
  const change = (k: CleIdentite) => v[k].trim() !== v0[k].trim();
  if (change("entreprise")) c.entreprise = v.entreprise.trim();
  if (change("prenom")) c.nom_agent = v.prenom.trim();
  if (change("zone")) c.zone = v.zone;
  if (change("langue")) c.langue = v.langue;
  if (change("fuseau")) c.fuseau = v.fuseau;
  if (change("numero")) c.whatsapp = v.numero.trim() ? { numero_id: chiffres(v.numero) } : null;
  return Object.keys(c).length ? c : null;
}

/** Un changement de l'agent : il passe par une version, et demande le droit de la préparer. */
export const toucheAgent = (cles: readonly CleIdentite[]) => cles.some((k) => CHAMPS_AGENT.includes(k));

/** La fiche d'une nouvelle entreprise : les champs remplis, et toujours la devise (proposée d'après le pays, ou choisie). */
export function ficheNouvelle(v: ValeursIdentite): Record<string, string> {
  const f: Record<string, string> = {};
  for (const k of CHAMPS_FICHE_FORM) if (v[k].trim()) f[k] = champFiche(k, v[k])!;
  f.devise = v.devise;
  return f;
}

/**
 * Le corps de POST /clients : d'après un modèle (le client, le prénom), ou la configuration collée, que les champs remplis
 * complètent ; le pays, la fiche et le parrain partent avec, et l'atelier les vérifie tous avant de rien créer.
 */
export function corpsCreation(v: ValeursIdentite, mode: "modele" | "config", gabarit: string, collee: Record<string, unknown> | null): Record<string, unknown> | null {
  const fiche = ficheNouvelle(v);
  const suite = {
    ...(Object.keys(fiche).length ? { fiche } : {}),
    ...(v.pays ? { pays: v.pays } : {}),
    ...(v.parrain.trim() ? { parrain: v.parrain.trim() } : {}),
  };
  const numero = chiffres(v.numero);
  if (mode === "modele") {
    const client = {
      id: v.id.trim(),
      entreprise: v.entreprise.trim(),
      zone: v.zone,
      ...(numero ? { numero_id: numero } : {}),
      ...(v.langue ? { langue: v.langue } : {}),
      ...(v.fuseau ? { fuseau: v.fuseau } : {}),
    };
    return { gabarit, client, nom_agent: v.prenom.trim(), ...suite };
  }
  if (!collee) return null;
  const config: Record<string, unknown> = { ...collee };
  if (v.id.trim()) config.id = v.id.trim();
  if (v.entreprise.trim()) config.entreprise = v.entreprise.trim();
  if (v.prenom.trim()) config.nom_agent = v.prenom.trim();
  if (numero) config.whatsapp = { ...(estObjet(collee.whatsapp) ? collee.whatsapp : {}), numero_id: numero };
  return { config, ...suite };
}
