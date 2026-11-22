// La configuration d'un clone, lue comme le noyau Python la lit (noyau/config.py, métier clone, version 2).
//
// Les règles viennent du schéma exporté par le noyau (config.schema.json, `python -m noyau.config_clone`) : motifs,
// longueurs, listes, valeurs par défaut, et les règles propres au clone (x-clone). Les mêmes cas (config.cas.json)
// sont vérifiés des deux côtés (test/config.test.ts, tests/test_config_clone.py).

import type { Autonomie, Domaine, Genre, NiveauAutonomie } from "../src/titulaire/autonomie";
import schema from "./config.schema.json";

export interface ReglagesClone {
  point_du_jour: string;
  niveau: "standard" | "strict";
  autonomie: Autonomie;
}

export interface ConfigClone {
  version: number;
  id: string;
  nom_agent: string;
  zone: string;
  langue: string;
  fuseau: string;
  metier: "clone";
  clone: ReglagesClone;
}

type Prop = { default?: unknown; enum?: unknown[]; pattern?: string; minLength?: number; maxLength?: number };
type Objet = { properties: Record<string, Prop> };

const S = schema as unknown as Objet & { $defs: Record<string, Objet>; "x-clone": { version: number; zones: string[]; champs: string[]; interdits: string[] } };
const X = S["x-clone"];
const P = S.properties;
const DEFS = S.$defs;
const INTERDITS = new RegExp(`[${X.interdits.map((h) => `\\u${h}`).join("")}]`, "u");

export class ConfigInvalide extends Error {}

const refus = (message: string): never => {
  throw new ConfigInvalide(message);
};

/** Deux valeurs JSON égales, quel que soit l'ordre des clés. */
function egales(a: unknown, b: unknown): boolean {
  const norme = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(norme) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norme((v as Record<string, unknown>)[k])])) : v;
  return JSON.stringify(norme(a)) === JSON.stringify(norme(b));
}

const estObjet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const a = (o: object, k: string) => Object.hasOwn(o, k);
/** La longueur comme Python la compte : en caractères (points de code), pas en unités UTF-16. */
const longueur = (v: string) => [...v].length;

function texte(nom: string, v: unknown, p: Prop): string {
  if (typeof v !== "string") return refus(`${nom} : un texte`);
  if (p.minLength !== undefined && longueur(v) < p.minLength) refus(`${nom} : trop court`);
  if (p.maxLength !== undefined && longueur(v) > p.maxLength) refus(`${nom} : trop long`);
  if (p.pattern && !new RegExp(p.pattern, "u").test(v)) refus(`${nom} : format non valable`);
  return v;
}

function choix<T extends string>(nom: string, v: unknown, p: Prop): T {
  if (typeof v !== "string" || !(p.enum ?? []).includes(v)) return refus(`${nom} : valeur inconnue`);
  return v as T;
}

/** Les clés d'un sous-objet, avec ses valeurs par défaut ; une clé inconnue est refusée. */
function section(nom: string, v: unknown, def: Objet): Record<string, unknown> {
  const d = v === undefined ? {} : v;
  if (!estObjet(d)) return refus(`${nom} : un objet`);
  for (const k of Object.keys(d)) if (!a(def.properties, k)) refus(`${nom}.${k} : réglage inconnu`);
  return Object.fromEntries(Object.entries(def.properties).map(([k, p]) => [k, a(d, k) ? d[k] : structuredClone(p.default)]));
}

/** Un nom de la base des fuseaux (Europe/Zurich, UTC), comme ZoneInfo le demande : pas de décalage (« +05:00 »). */
export function fuseauConnu(f: string): string {
  const inconnu = () => refus("fuseau inconnu : par exemple Europe/Zurich");
  if (!/^[A-Z][A-Za-z0-9_+-]*(\/[A-Z][A-Za-z0-9_+-]*)*$/.test(f)) return inconnu();
  try {
    new Intl.DateTimeFormat("en", { timeZone: f });
    return f;
  } catch {
    return inconnu();
  }
}

/** Une configuration de clone validée et complétée de ses valeurs par défaut ; ConfigInvalide sinon. */
export function lireConfig(x: unknown): ConfigClone {
  if (!estObjet(x)) return refus("une configuration est un objet");
  for (const [k, v] of Object.entries(x)) {
    if (!a(P, k)) refus(`${k} : réglage inconnu`);
    // Un réglage d'entreprise peut figurer, seulement écrit à sa valeur par défaut exacte.
    if (!X.champs.includes(k) && (!a(P[k], "default") || !egales(v, P[k].default))) refus(`${k} : ne va pas avec le métier clone`);
  }
  if (x.version !== X.version) refus(`version : le métier clone demande la version ${X.version}`);
  if (x.metier !== "clone") refus("metier : clone");
  if (!X.zones.includes(x.zone as string)) refus(`zone : ${X.zones.join(" ou ")}`);
  const nom = texte("nom_agent", x.nom_agent, P.nom_agent);
  if (INTERDITS.test(nom)) refus("nom_agent : pas de tiret long ni de point médian");

  const c = section("clone", x.clone ?? refus("clone : la section du métier clone"), DEFS.Clone);
  const parDomaine = section("autonomie", c.autonomie, DEFS.Autonomie);
  const autonomie = Object.fromEntries(
    Object.entries(parDomaine).map(([domaine, v]) => {
      const g = section(`autonomie.${domaine}`, v, DEFS.AutonomieDomaine);
      return [domaine, Object.fromEntries(Object.entries(g).map(([genre, n]) => [genre, choix<NiveauAutonomie>(`autonomie.${domaine}.${genre}`, n, DEFS.AutonomieDomaine.properties[genre])]))];
    }),
  ) as Record<Domaine, Record<Genre, NiveauAutonomie>>;

  return {
    version: X.version,
    id: texte("id", x.id, P.id),
    nom_agent: nom,
    zone: x.zone as string,
    // Le défaut seulement pour un champ absent : null est refusé, comme dans le noyau.
    langue: texte("langue", x.langue === undefined ? P.langue.default : x.langue, P.langue),
    fuseau: fuseauConnu(texte("fuseau", x.fuseau === undefined ? P.fuseau.default : x.fuseau, {})),
    metier: "clone",
    clone: {
      point_du_jour: texte("point_du_jour", c.point_du_jour, DEFS.Clone.properties.point_du_jour),
      niveau: choix("niveau", c.niveau, DEFS.Clone.properties.niveau),
      autonomie,
    },
  };
}

/** La configuration d'un clone qui naît : le départ prudent, dans sa zone et son fuseau. */
export function configDeDepart(i: { titulaire: string; zone: string; fuseau?: string; pointDuJour?: string; langue?: string }): ConfigClone {
  return lireConfig({
    version: X.version,
    // L'identifiant du titulaire (t_…), au format des identifiants de configuration.
    id: i.titulaire.toLowerCase().replaceAll("_", "-"),
    nom_agent: "Clone",
    zone: i.zone,
    langue: i.langue ?? "fr",
    fuseau: i.fuseau ?? "Europe/Paris",
    metier: "clone",
    clone: i.pointDuJour ? { point_du_jour: i.pointDuJour } : {},
  });
}
