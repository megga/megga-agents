// Les valeurs d'une écriture d'Odoo (odoo_create_record, odoo_update_records), relues par le Worker d'applications avant
// tout appel d'écriture (choix de Julien du 13.12.2026, ApplicationCle.relus, « valeurs »). Chaque clé est un champ connu du
// modèle visé, lu chez l'éditeur ; un champ relationnel ne vise qu'un modèle permis en écriture (modelePermis) ; un many2one
// ne prend qu'un identifiant ; un one2many ou un many2many, que des commandes d'Odoo, et les valeurs des lignes créées ou
// modifiées se relisent de même, avec les champs du modèle lié. Dans le doute, refuser.

import { modelePermis, type ApplicationCle } from "../../commun/applications";

/** Un champ d'un modèle tel que l'éditeur le décrit : son type, et le modèle lié d'un champ relationnel. */
export type ChampModele = Readonly<{ type: string; relation: string | null }>;
export type ChampsModele = ReadonlyMap<string, ChampModele>;

/** La profondeur la plus grande des lignes dans les lignes ; au-delà, refusé. */
export const PROFONDEUR_VALEURS = 8;

const RELATIONNELS = new Set(["many2one", "one2many", "many2many"]);
/**
 * Les types dont la valeur part telle quelle. Les autres sont refusés, quelle que soit la valeur : `reference`, `properties`,
 * `properties_definition`, et tout type que l'éditeur ajouterait.
 */
const SIMPLES = new Set(["binary", "boolean", "char", "date", "datetime", "float", "html", "integer", "json", "many2one_reference", "monetary", "selection", "text"]);

/** Un identifiant d'enregistrement : un entier sûr, positif. */
const id = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
/** La place vide d'une commande : 0, false ou null. */
const zero = (v: unknown) => v === 0 || v === false || v === null;
const objet = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Un refus : la raison, rendue au modèle (en anglais, courte). */
type Refus = string;

/**
 * Les champs d'un modèle, lus chez l'éditeur ; une erreur, un délai ou une réponse illisible lèvent : l'appel est refusé,
 * rien ne part.
 */
export type LireChamps = (modele: string) => Promise<ChampsModele>;

/**
 * Les champs tels que l'action de l'intégration les rend (`{ fields: [{ name, type, relation }] }`), ou une erreur : une
 * réponse d'une autre forme n'est pas lue.
 */
export function champsLus(r: unknown): ChampsModele {
  const fields = objet(r) ? r.fields : undefined;
  if (!Array.isArray(fields)) throw new Error("champs illisibles");
  const m = new Map<string, ChampModele>();
  for (const f of fields) {
    if (!objet(f) || typeof f.name !== "string" || typeof f.type !== "string" || !(f.relation === null || f.relation === undefined || typeof f.relation === "string"))
      throw new Error("champs illisibles");
    m.set(f.name, { type: f.type, relation: typeof f.relation === "string" ? f.relation : null });
  }
  return m;
}

/**
 * Les valeurs d'une écriture sur `modele` : la raison du premier refus, ou undefined. Les champs de chaque modèle ne sont
 * lus qu'une fois (lire tient la mémoire de l'appel) ; une lecture qui échoue lève.
 */
export async function valeursRefusees(app: ApplicationCle, modele: string, valeurs: unknown, lire: LireChamps): Promise<Refus | undefined> {
  if (!objet(valeurs)) return "a JSON object is expected";
  return relire(app, modele, valeurs, "", 0, lire);
}

async function relire(app: ApplicationCle, modele: string, valeurs: Record<string, unknown>, chemin: string, profondeur: number, lire: LireChamps): Promise<Refus | undefined> {
  if (profondeur > PROFONDEUR_VALEURS) return "lines too deep";
  const champs = await lire(modele);
  for (const [k, v] of Object.entries(valeurs)) {
    const ici = chemin ? `${chemin}.${k}` : k;
    const c = champs.get(k);
    if (!c) return `unknown field ${ici}`;
    if (!RELATIONNELS.has(c.type)) {
      if (!SIMPLES.has(c.type)) return `field ${ici} not allowed`;
      continue;
    }
    // Un champ relationnel vers un modèle refusé, ou en lecture seule : refusé, quelle que soit sa valeur.
    if (c.relation === null || !modelePermis(app, c.relation, false)) return `field ${ici} not allowed`;
    if (c.type === "many2one") {
      if (!(v === false || v === null || id(v))) return `field ${ici} takes a record ID`;
      continue;
    }
    if (v === false || v === null) continue;
    if (!Array.isArray(v)) return `field ${ici} takes Odoo commands`;
    for (const [i, x] of v.entries()) {
      const r = await commande(app, c.relation, x, `${ici}[${i}]`, profondeur, lire);
      if (r !== undefined) return r;
    }
  }
  return undefined;
}

/**
 * Une commande d'Odoo sur un one2many ou un many2many : [0, _, valeurs] (créer), [1, id, valeurs] (modifier), [2, id],
 * [3, id], [4, id] (supprimer, détacher, lier), [5] (vider), [6, _, ids] (remplacer). `_` : 0, false, null ou un
 * identifiant ; une troisième place vide, permise à 2, 3, 4 et 5. Les valeurs d'une ligne se relisent avec les champs du
 * modèle lié. Toute autre forme est refusée.
 */
async function commande(app: ApplicationCle, relation: string, x: unknown, ici: string, profondeur: number, lire: LireChamps): Promise<Refus | undefined> {
  const mal = `field ${ici} is not an Odoo command`;
  if (!Array.isArray(x) || x.length < 1 || x.length > 3) return mal;
  const [genre, a, b] = x;
  switch (genre) {
    case 0:
    case 1:
      if (x.length !== 3 || !objet(b) || !(genre === 0 ? zero(a) || id(a) : id(a))) return mal;
      return relire(app, relation, b, ici, profondeur + 1, lire);
    case 2:
    case 3:
    case 4:
      return x.length >= 2 && id(a) && (x.length === 2 || zero(b)) ? undefined : mal;
    case 5:
      return x.length === 1 || (x.length === 3 && zero(a) && zero(b)) ? undefined : mal;
    case 6:
      return x.length === 3 && (zero(a) || id(a)) && Array.isArray(b) && b.every(id) ? undefined : mal;
    default:
      return mal;
  }
}
