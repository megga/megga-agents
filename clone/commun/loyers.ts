// Les loyers de référence des communes françaises où les loyers sont encadrés, et ce que l'outil loyer_reference en rend
// (src/titulaire/loyers.ts). La passerelle refait le même calcul pour reconnaître un résultat (passerelle/src/fiches.ts) : une
// seule écriture, ici. Aucune date du jour : c'est la date du bail qui dit si l'arrêté vaut.
//
// Un résultat ne répète que des faits remis en forme : jamais un mot de l'entrée, ni la commune, ni le quartier, qui viennent du
// titulaire et que le sas masque souvent. Il nomme le territoire et le secteur.

import exporte from "./loyers.json";

interface Territoire {
  nom: string;
  arrete: string;
  source: { titre: string; adresse: string; version: string };
  /** Les dates de bail où l'arrêté vaut (AAAA-MM-JJ) ; `au` : null, il n'écrit pas de fin et un nouveau est attendu à `relire`. */
  du: string;
  au: string | null;
  lue: string;
  relire: string;
  /** L'adresse officielle qui donne le secteur d'un logement. */
  carte: string;
  reserve: { apres: string; texte: string } | null;
  communes: { nom: string; secteurs: string[]; en_partie: boolean; note: string | null }[];
  epoques: string[];
  pieces: string[];
  /** Par secteur et par type : une ligne par nombre de pièces puis par époque ; vide puis meublé, référence, majoré, minoré, en centimes. */
  montants: Record<string, Record<string, number[][]>>;
}

/** Où est le logement : les secteurs possibles de sa commune, ou celui de son quartier à Paris. */
interface Lieu {
  t: Territoire;
  secteurs: string[];
  enPartie: boolean;
  note: string | null;
}

const { territoires, quartiers } = exporte as unknown as { territoires: Territoire[]; quartiers: { nom: string; arrondissement: number; secteur: string }[] };

/** Un nom sans accents, tirets, apostrophes ni majuscules (le même calcul que noyau/loyers.py, qui refuse deux noms confondus). */
const cle = (v: unknown): string =>
  typeof v === "string" || typeof v === "number" ? String(v).toLowerCase().replaceAll("œ", "oe").normalize("NFKD").replace(/[^a-z0-9]/g, "") : "";

const COMMUNES = new Map(territoires.flatMap((t) => t.communes.map((c): [string, Lieu] => [cle(c.nom), { t, secteurs: c.secteurs, enPartie: c.en_partie, note: c.note }])));
const QUARTIERS = new Map(quartiers.map((q) => [cle(q.nom), q]));

/** Le résultat entier pour un nom qui n'est dans aucun territoire : il ne répète aucun fait. */
const INCONNUE = JSON.stringify({
  no_amount: "No commune of this name is in the nine French territories where rents are capped. Check its official spelling with the person before you say that rents are not capped there.",
});
const A_DEMANDER = "Facts are missing or unreadable. Ask for them: never guess one, never pick a sector yourself, and give no amount until you have them.";
const PORTEE =
  "This is the general rule. The homes it leaves out and the rent supplement (complément de loyer) are in the rule encadrement-loyers. Never say whether a rent is legal.";
const EN_PARTIE = "Only part of this commune is covered: the official map must place the address in the sector.";

/** Le lieu d'une entrée ; null sans commune, undefined si son nom n'est dans aucun territoire. */
function lieuDe(e: Record<string, unknown>): Lieu | null | undefined {
  const nom = cle(e.commune);
  if (!nom) return null;
  // « Paris 1er », « Lyon 3e arrondissement ».
  const [, ville, numero] = /^(paris|lyon)(\d{1,2})(?:er|e|eme)?(?:arrondissement)?$/.exec(nom) ?? [];
  const arrondissement = Number(numero ?? 0);
  if (ville && (arrondissement < 1 || arrondissement > (ville === "paris" ? 20 : 9))) return undefined;
  const l = COMMUNES.get(ville ?? nom);
  if (l?.t.nom !== "Paris") return l;
  const q = QUARTIERS.get(cle(e.quartier));
  return q && (!arrondissement || q.arrondissement === arrondissement) ? { ...l, secteurs: [q.secteur] } : l;
}

/** Une année ou une tranche (« avant 1946 », « 1946-1970 », « après 1990 »), en première et dernière années. */
function periode(v: unknown): [number, number] | null {
  const [, borne, a, b] = /^(avant|apres)?([12]\d{3})(?:a?([12]\d{3}))?$/.exec(cle(v)) ?? [];
  if (!a || (borne && b) || (b && b <= a)) return null;
  return borne === "avant" ? [0, +a - 1] : borne ? [+a + 1, 9999] : [+a, +(b ?? a)];
}
const enMots = ([a, b]: [number, number]) => (a === b ? `${a}` : !a ? `avant ${b + 1}` : b === 9999 ? `après ${a - 1}` : `${a}-${b}`);

function jour(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v) ? v : null;
}

/** Un nombre écrit en chiffres, avec deux décimales au plus si `decimales` ; null sinon, ou à zéro. */
function nombre(v: unknown, decimales: boolean): number | null {
  const s = typeof v === "number" || typeof v === "string" ? String(v).trim().replace(",", ".") : "";
  return (decimales ? /^\d{1,4}(?:\.\d{1,2})?$/ : /^\d{1,2}$/).test(s) && Number(s) > 0 ? Number(s) : null;
}

function rendre(lieu: Lieu | null, e: Record<string, unknown>): string {
  const location = /^meublee?$/.test(cle(e.location)) ? "meublé" : cle(e.location) === "vide" ? "vide" : null;
  const type = cle(e.type) === "appartement" ? "appartement" : cle(e.type) === "maison" ? "maison" : null;
  const pieces = nombre(e.pieces, false);
  const annees = periode(e.construction);
  const dateBail = jour(e.date_bail);
  const surface = nombre(e.surface, true);
  const t = lieu?.t;
  // Un secteur donné que cette commune ne peut pas avoir : « ? », jamais recopié, et à redemander.
  const donne = e.secteur === undefined || e.secteur === null || e.secteur === "" ? null : cle(e.secteur).replace(/^(?:secteur|zone)/, "").toUpperCase();
  const secteur = !lieu ? null : donne !== null ? (lieu.secteurs.includes(donne) ? donne : "?") : lieu.secteurs.length === 1 && !lieu.enPartie ? lieu.secteurs[0] : null;
  const situe = secteur !== null && secteur !== "?";
  const epoque = t && annees ? t.epoques.findIndex((x) => periode(x)![0] <= annees[0] && annees[1] <= periode(x)![1]) : -1;

  const facts = {
    ...(secteur ? { secteur } : {}),
    ...(location ? { location } : {}),
    ...(type ? { type } : {}),
    ...(pieces ? { pieces } : {}),
    ...(annees ? { construction: enMots(annees) } : {}),
    ...(dateBail ? { date_bail: dateBail } : {}),
    ...(surface ? { surface } : {}),
  };
  const order = t && { number: t.arrete, title: t.source.titre, url: t.source.adresse, version: t.source.version, applies_from: t.du, ...(t.au ? { applies_until: t.au } : {}), read_on: t.lue };
  const json = (o: object) => JSON.stringify({ ...(t ? { territory: t.nom } : {}), facts, ...o });

  if (t && dateBail) {
    const hors =
      dateBail < t.du
        ? `This order applies to leases signed from ${t.du}. An earlier lease follows an earlier order, which is not here: ask the team.`
        : t.au && dateBail > t.au
          ? `This order ended on ${t.au}. A lease signed later follows a new order, which is not here: ask the team.`
          : !t.au && dateBail >= t.relire
            ? `This order writes no end date, but a new one is expected from ${t.relire}, and it is not here: ask the team.`
            : null;
    if (hors) return json({ no_amount: hors, order });
  }
  // La dernière ligne de l'arrêté : « 4 et plus », ou « 4 » seulement.
  if (t && pieces && pieces > t.pieces.length && !t.pieces.at(-1)!.endsWith("et plus"))
    return json({ no_amount: `This order stops at ${t.pieces.length} main rooms and does not say what applies above: ask the team.`, order });

  const parQuartier = t?.nom === "Paris" && lieu!.secteurs.length > 1;
  const separe = !!lieu && (situe ? [secteur] : lieu.secteurs).some((s) => !("tous" in lieu.t.montants[s]));
  const missing = {
    ...(!lieu ? { commune: "the commune where the home is, by its official name" } : {}),
    ...(lieu && !situe
      ? parQuartier && secteur === null
        ? { quartier: "one of the 80 administrative quarters of Paris, by its official name" }
        : { secteur: "what the official map or simulator gives for the address" }
      : {}),
    ...(!location ? { location: "vide or meublé" } : {}),
    ...(separe && !type ? { type: "appartement or maison" } : {}),
    ...(!pieces ? { pieces: "the number of main rooms" } : {}),
    ...((t ? epoque < 0 : !annees) ? { construction: `the year the building was built${t ? `, or one of these periods: ${t.epoques.join(", ")}` : ""}` } : {}),
    ...(!dateBail ? { date_bail: "the day the lease is signed, YYYY-MM-DD" } : {}),
  };
  if (Object.keys(missing).length)
    return json({
      no_amount: A_DEMANDER,
      missing,
      ...("secteur" in missing
        ? { sector: { possible: lieu!.secteurs, official_map: t!.carte, ...(lieu!.note ? { note: lieu!.note } : {}), ...(lieu!.enPartie ? { limit: EN_PARTIE } : {}) } }
        : {}),
    });

  const types = t!.montants[secteur!];
  const ligne = "tous" in types ? "tous" : type!;
  const rang = Math.min(pieces!, t!.pieces.length) - 1;
  const [reference, majore, minore] = types[ligne][rang * t!.epoques.length + epoque].slice(location === "meublé" ? 3 : 0);
  return json({
    euros_per_m2: { loyer_de_reference: reference / 100, majore: majore / 100, minore: minore / 100 },
    // Des centimes par des centièmes de m² : des entiers, arrondis au centime inférieur.
    max_base_rent_euros_per_month: surface ? Math.floor((majore * Math.round(surface * 100)) / 100) / 100 : "not computed: it needs the living area (surface, in m², two decimals at most)",
    row: { type: ligne, pieces: t!.pieces[rang], construction: t!.epoques[epoque] },
    order,
    ...(t!.reserve && dateBail! > t!.reserve.apres ? { caveat: t!.reserve.texte } : {}),
    ...(lieu!.enPartie ? { limit: EN_PARTIE } : {}),
    scope: PORTEE,
  });
}

/** Ce que l'outil rend pour une entrée du modèle, quelle qu'elle soit. */
export function contenuLoyer(entree: unknown): string {
  const e = (entree && typeof entree === "object" ? entree : {}) as Record<string, unknown>;
  const lieu = lieuDe(e);
  return lieu === undefined ? INCONNUE : rendre(lieu, e);
}

/** Les lieux qu'un résultat peut avoir : sans commune, chaque commune, chaque secteur de Paris par un quartier. */
const LIEUX: (Lieu | null)[] = [null, ...COMMUNES.values(), ...COMMUNES.get("paris")!.secteurs.map((s) => ({ ...COMMUNES.get("paris")!, secteurs: [s] }))];
/** Plus long qu'aucun résultat (clone/test/loyers.test.ts) : au-delà, rien n'est relu. */
const RESULTAT_MAX = 2_000;

/** Un texte est-il un résultat de l'outil ? Refait à partir des faits qu'il répète, et comparé au caractère près. */
export function estLoyer(contenu: string): boolean {
  if (contenu === INCONNUE) return true;
  if (contenu.length > RESULTAT_MAX || !contenu.startsWith('{"')) return false;
  let r: { territory?: unknown; facts?: unknown };
  try {
    r = JSON.parse(contenu);
  } catch {
    return false;
  }
  if (!r.facts || typeof r.facts !== "object") return false;
  const faits = r.facts as Record<string, unknown>;
  return LIEUX.some((l) => l?.t.nom === r.territory && rendre(l, faits) === contenu);
}
