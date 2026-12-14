// Les valeurs d'une écriture d'Odoo (odoo_create_record, odoo_update_records), relues par le Worker d'applications avant
// tout appel d'écriture (choix de Julien du 13.12.2026, ApplicationCle.relus, « valeurs »). Chaque clé est un champ connu du
// modèle visé, lu chez l'éditeur, hors des champs secrets ; un champ relationnel ne vise qu'un modèle qu'une valeur peut lier
// (modeleLiable) ; un many2one ne prend qu'un identifiant ; un one2many ou un many2many, que des commandes d'Odoo, et les
// valeurs des lignes créées ou modifiées se relisent de même, avec les champs du modèle lié. Vers un modèle jamais écrit
// (ApplicationCle.modeles.jamaisEcrits), un many2one se lie, un many2many ne prend que les commandes 3, 4, 5 et 6, un
// one2many est refusé. Un champ lié (`related`, dont les champs hérités d'un modèle parent) se suit jusqu'au champ qu'il
// écrit, chaque modèle traversé permis en écriture. Une écriture ne touche un modèle au plancher (commun/odoo.ts,
// modeleAuPlancherOdoo) que si elle vise elle-même un modèle au plancher : depuis un autre modèle, un one2many ou un
// many2many vers un modèle au plancher est refusé, quelle que soit sa valeur, comme un champ lié dont le chemin passe par un
// modèle au plancher ou y arrive ; un many2one vers lui se lie. Les abonnés d'un enregistrement (message_partner_ids) ne
// s'écrivent jamais, sur aucun modèle, quelle que soit la valeur (choix de Julien du 14.12.2026). Les champs qui font partir
// des e-mails vers des tiers (commun/odoo.ts, champAuPlancherOdoo : les participants d'un événement, l'étape d'une tâche ou
// d'un ticket) ne s'écrivent que dans une écriture qui les vise elle-même (ecritureGardeeOdoo) ; ailleurs, refusés dans une
// ligne comme au bout d'un champ lié, et un one2many ou un many2many vers un modèle dont tout champ est au plancher l'est
// quelle que soit sa valeur (choix de Julien du 14.12.2026).
// Une écriture que la liste fermée dit sans preuve (commun/odoo.ts, ecritureLibreOdoo, la fonction de l'instance ; choix de
// Julien du 14.12.2026) se relit en plus avec elle : chaque champ écrit, au bout d'un champ lié compris, est un champ de la
// liste pour son modèle et l'opération (création, ou mise à jour ; une ligne créée ou modifiée la sienne), du type et vers la
// relation que la liste dit, et ses lignes ne prennent que les commandes 0, 1, 3, 4 et 6. Un écart avec Odoo : refusé, rien ne
// part. Une écriture au plancher, dont l'instance a demandé la preuve, n'a que les contrôles plus haut. Dans le doute, refuser.

import { modeleLiable, modelePermis, type ApplicationCle } from "../../commun/applications";
import {
  champAuPlancherOdoo, champLibreOdoo, champSecret, ecritureGardeeOdoo, ecritureLibreOdoo, many2manyAuPlancherOdoo, modeleAuPlancherOdoo, reglageLiableOdoo, toutChampAuPlancherOdoo,
  type ChampLibre, type OperationOdoo,
} from "../../commun/odoo";

/**
 * Un champ d'un modèle tel que l'éditeur le décrit : son type, le modèle lié d'un champ relationnel, et le chemin d'un champ
 * lié (« partner_id.name »).
 */
export type ChampModele = Readonly<{ type: string; relation: string | null; lie: string | null }>;
export type ChampsModele = ReadonlyMap<string, ChampModele>;

/** La profondeur la plus grande des lignes dans les lignes ; au-delà, refusé. */
export const PROFONDEUR_VALEURS = 8;
/** Les champs liés suivis l'un après l'autre jusqu'au champ écrit, au plus ; au-delà, refusé. */
export const SAUTS_LIES = 8;

const RELATIONNELS = new Set(["many2one", "one2many", "many2many"]);
/**
 * Les types dont la valeur part telle quelle. Les autres sont refusés, quelle que soit la valeur : `reference`, `properties`,
 * `properties_definition`, et tout type que l'éditeur ajouterait.
 */
const SIMPLES = new Set(["binary", "boolean", "char", "date", "datetime", "float", "html", "integer", "json", "many2one_reference", "monetary", "selection", "text"]);

/** Les champs jamais écrits, sur tout modèle et dans tout chemin lié : les abonnés d'un enregistrement. */
const JAMAIS_ECRITS = new Set(["message_partner_ids"]);

/** Un identifiant d'enregistrement : un entier sûr, positif. */
const id = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
/** La place vide d'une commande : 0, false ou null. */
const zero = (v: unknown) => v === 0 || v === false || v === null;
const objet = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Un refus : la raison, rendue au modèle (en anglais, courte). */
type Refus = string;
/** Le refus d'un champ qui toucherait le modèle au plancher `m` : l'écriture se fait sur lui directement. */
const surLeModele = (ici: string, m: string): Refus => `field ${ici} not allowed: write on ${m} directly`;

/**
 * Les gardes d'une écriture, dites par le modèle de départ et ses valeurs. `modeles` : l'écriture ne vise pas un modèle au
 * plancher ; elle ne touche alors un modèle au plancher que par un many2one. `champs` : elle ne vise pas un modèle ou un
 * champ gardé (ecritureGardeeOdoo) ; elle n'écrit alors aucun champ gardé (champAuPlancherOdoo). `libre` : la liste fermée
 * la dit sans preuve (ecritureLibreOdoo) ; chaque champ écrit s'y relit alors (champLibreOdoo).
 */
type Gardes = Readonly<{ modeles: boolean; champs: boolean; libre: boolean }>;

/**
 * Les champs d'un modèle, lus chez l'éditeur ; une erreur, un délai ou une réponse illisible lèvent : l'appel est refusé,
 * rien ne part.
 */
export type LireChamps = (modele: string) => Promise<ChampsModele>;

/**
 * Les champs d'un modèle, lus par la méthode fields_get d'Odoo, lancée par l'action de l'intégration nommée dans
 * ApplicationCle.modeles.champsDe (odoo_call_method) : tous les champs, avec leur type, leur relation et leur chemin lié.
 */
export const lectureDesChamps = (modele: string) => ({ model: modele, method: "fields_get", kwargs: { attributes: ["type", "relation", "related"] } });

/**
 * Les champs tels que l'action les rend (`{ returned_none: false, result: { nom: { type, relation, related } } }`), ou une
 * erreur : une réponse d'une autre forme n'est pas lue. `related` : un texte non vide est un chemin ; faux, absent, null ou
 * vide, le champ est ordinaire ; d'une autre forme, la réponse n'est pas lue.
 */
export function champsLus(r: unknown): ChampsModele {
  const result = objet(r) && r.returned_none === false ? r.result : undefined;
  if (!objet(result)) throw new Error("champs illisibles");
  const m = new Map<string, ChampModele>();
  const absent = (v: unknown) => v === null || v === undefined || v === false;
  for (const [nom, f] of Object.entries(result)) {
    if (!objet(f) || typeof f.type !== "string" || !(absent(f.relation) || typeof f.relation === "string") || !(absent(f.related) || typeof f.related === "string"))
      throw new Error("champs illisibles");
    m.set(nom, {
      type: f.type,
      relation: typeof f.relation === "string" ? f.relation : null,
      lie: typeof f.related === "string" && f.related !== "" ? f.related : null,
    });
  }
  return m;
}

/** Le champ qu'une valeur écrit vraiment : son modèle, son nom et sa description. */
type Ecrit = Readonly<{ modele: string; nom: string; champ: ChampModele }>;

/**
 * Le champ que la valeur écrit vraiment : `nom` sur `modele`, ou, pour un champ lié, le dernier champ de son chemin sur le
 * modèle d'arrivée, suivi de même s'il est lié à son tour. Chaque champ du chemin avant le dernier est relationnel et vise
 * un modèle permis en écriture ; `gardes.modeles`, aucun n'est au plancher. `gardes.champs`, le champ écrit n'est pas au
 * plancher sur son modèle. Un champ inconnu, un chemin illisible, un champ du chemin inconnu, non relationnel, au nom
 * secret ou jamais écrit (JAMAIS_ECRITS) : la raison du refus.
 */
async function champEcrit(app: ApplicationCle, modele: string, nom: string, ici: string, gardes: Gardes, lire: LireChamps): Promise<Ecrit | Refus> {
  let m = modele;
  let n = nom;
  let c = (await lire(m)).get(n);
  if (!c) return `unknown field ${ici}`;
  for (let sauts = 0; c.lie !== null; sauts++) {
    if (sauts >= SAUTS_LIES) return `field ${ici} not allowed`;
    const chemin = c.lie.split(".");
    if (chemin.some((x) => champSecret(x) || JAMAIS_ECRITS.has(x))) return `field ${ici} not allowed`;
    for (const segment of chemin.slice(0, -1)) {
      const d = (await lire(m)).get(segment);
      if (!d || !RELATIONNELS.has(d.type) || d.relation === null || !modelePermis(app, d.relation, false)) return `field ${ici} not allowed`;
      if (gardes.modeles && modeleAuPlancherOdoo(d.relation)) return surLeModele(ici, d.relation);
      m = d.relation;
    }
    n = chemin[chemin.length - 1];
    c = (await lire(m)).get(n);
    if (!c) return `field ${ici} not allowed`;
  }
  if (gardes.champs && champAuPlancherOdoo(m, n)) return surLeModele(ici, m);
  return { modele: m, nom: n, champ: c };
}

/** Le champ décrit par Odoo est-il celui que la liste fermée attend : son type, et sa relation pour un champ relationnel ? */
function conforme(attendu: ChampLibre, c: ChampModele): boolean {
  if (attendu.genre === "simple") return SIMPLES.has(c.type);
  return c.type === attendu.genre && c.relation === attendu.vers;
}

/**
 * Les valeurs d'une écriture sur `modele` : la raison du premier refus, ou undefined. Les champs de chaque modèle ne sont
 * lus qu'une fois (lire tient la mémoire de l'appel) ; une lecture qui échoue lève. Le modèle de départ dit, pour toutes
 * les lignes, si l'écriture peut toucher un modèle au plancher : seulement s'il l'est lui-même.
 */
export async function valeursRefusees(app: ApplicationCle, modele: string, valeurs: unknown, lire: LireChamps, operation?: OperationOdoo): Promise<Refus | undefined> {
  if (!objet(valeurs)) return "a JSON object is expected";
  const libre = operation !== undefined && ecritureLibreOdoo(modele, valeurs, operation);
  return relire(app, modele, valeurs, "", 0, { modeles: !modeleAuPlancherOdoo(modele), champs: !ecritureGardeeOdoo(modele, valeurs), libre }, operation ?? "creation", lire);
}

/** `operation` : celle des valeurs relues, que la liste fermée lit quand l'écriture est libre (gardes.libre). */
async function relire(app: ApplicationCle, modele: string, valeurs: Record<string, unknown>, chemin: string, profondeur: number, gardes: Gardes, operation: OperationOdoo, lire: LireChamps): Promise<Refus | undefined> {
  const garde = gardes.modeles;
  if (profondeur > PROFONDEUR_VALEURS) return "lines too deep";
  // Les champs du modèle se lisent d'abord : un modèle illisible fait refuser l'écriture, même sans valeur.
  await lire(modele);
  for (const [k, v] of Object.entries(valeurs)) {
    const ici = chemin ? `${chemin}.${k}` : k;
    if (champSecret(k) || JAMAIS_ECRITS.has(k)) return `field ${ici} not allowed`;
    const e = await champEcrit(app, modele, k, ici, gardes, lire);
    if (typeof e === "string") return e;
    const c = e.champ;
    // Sans preuve : le champ écrit est celui que la liste fermée attend, sur son modèle d'arrivée.
    if (gardes.libre) {
      const attendu = champLibreOdoo(e.modele, e.nom, operation);
      if (attendu === undefined || !conforme(attendu, c)) return `field ${ici} not allowed`;
    }
    if (!RELATIONNELS.has(c.type)) {
      if (!SIMPLES.has(c.type)) return `field ${ici} not allowed`;
      continue;
    }
    // Un champ relationnel vers un modèle refusé, ou en lecture seule : refusé, quelle que soit sa valeur.
    if (c.relation === null || !modeleLiable(app, c.relation)) return `field ${ici} not allowed`;
    // Hors du plancher, un one2many ou un many2many vers un modèle au plancher : refusé, quelle que soit sa valeur ; vers un
    // réglage comptable (reglageLiableOdoo), un many2many ne fait que lier, détacher, vider ou remplacer : 3, 4, 5, 6.
    const reglage = garde && c.type === "many2many" && reglageLiableOdoo(c.relation);
    if (garde && c.type !== "many2one" && !reglage && modeleAuPlancherOdoo(c.relation)) return surLeModele(ici, c.relation);
    // Hors d'une écriture au plancher, un one2many ou un many2many vers un modèle dont tout champ est au plancher : refusé,
    // quelle que soit sa valeur.
    if (gardes.champs && c.type !== "many2one" && toutChampAuPlancherOdoo(c.relation)) return surLeModele(ici, c.relation);
    // De même, un many2many vers un événement d'agenda (many2manyAuPlancherOdoo) : il en ferait un participant.
    if (gardes.champs && c.type === "many2many" && many2manyAuPlancherOdoo(c.relation)) return surLeModele(ici, c.relation);
    // Vers un modèle jamais écrit : un one2many écrirait ses lignes, refusé quelle que soit sa valeur.
    const ecrit = modelePermis(app, c.relation, false);
    if (!ecrit && c.type === "one2many") return `field ${ici} not allowed`;
    if (c.type === "many2one") {
      if (!(v === false || v === null || id(v))) return `field ${ici} takes a record ID`;
      continue;
    }
    if (v === false || v === null) continue;
    if (!Array.isArray(v)) return `field ${ici} takes Odoo commands`;
    for (const [i, x] of v.entries()) {
      // Vers un modèle jamais écrit, un many2many ne fait que lier, détacher, vider ou remplacer : 3, 4, 5, 6.
      if (!ecrit && !(Array.isArray(x) && [3, 4, 5, 6].includes(x[0]))) return `field ${ici}[${i}] not allowed`;
      if (reglage && !(Array.isArray(x) && [3, 4, 5, 6].includes(x[0]))) return surLeModele(`${ici}[${i}]`, c.relation);
      // Sans preuve : ni supprimer (2) ni vider (5).
      if (gardes.libre && !(Array.isArray(x) && [0, 1, 3, 4, 6].includes(x[0]))) return `field ${ici}[${i}] not allowed`;
      const r = await commande(app, c.relation, x, `${ici}[${i}]`, profondeur, gardes, lire);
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
async function commande(app: ApplicationCle, relation: string, x: unknown, ici: string, profondeur: number, gardes: Gardes, lire: LireChamps): Promise<Refus | undefined> {
  const mal = `field ${ici} is not an Odoo command`;
  if (!Array.isArray(x) || x.length < 1 || x.length > 3) return mal;
  const [genre, a, b] = x;
  switch (genre) {
    case 0:
    case 1:
      if (x.length !== 3 || !objet(b) || !(genre === 0 ? zero(a) || id(a) : id(a))) return mal;
      return relire(app, relation, b, ici, profondeur + 1, gardes, genre === 0 ? "creation" : "miseAJour", lire);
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
