// Les loyers de référence des communes françaises où les loyers sont encadrés, et ce que l'outil loyer_reference en rend
// (src/titulaire/loyers.ts). La passerelle refait le même calcul pour reconnaître un résultat (passerelle/src/fiches.ts) : une
// seule écriture, ici. Aucune date du jour : c'est la date du bail qui dit si l'arrêté vaut.
//
// Un résultat ne recopie aucun mot de l'entrée, ni commune, ni code postal, ni quartier. Il en dit pourtant quelque chose : le
// territoire et les secteurs possibles laissent déduire la ville et, à Paris, l'arrondissement (rendu avec un quartier), que le sas
// avait pu masquer. C'est voulu : on ne peut ni citer l'arrêté ni demander le bon quartier sans eux.

import exporte from "./loyers.json";

interface Territoire {
  nom: string;
  departement: string;
  /** Les noms du département et de la région. */
  environs: string[];
  arrete: string;
  source: { titre: string; adresse: string; version: string };
  /** Les dates de bail qui ont un montant (AAAA-MM-JJ) ; `au` : null, l'arrêté n'écrit pas de fin, un nouveau est attendu à `relire`. */
  du: string;
  au: string | null;
  lue: string;
  relire: string;
  /** L'adresse officielle qui donne le secteur d'un logement. */
  carte: string;
  /** `apres` : la fin écrite par l'arrêté lu, avant `au` ; au-delà, le montant sort avec `texte`. */
  reserve: { apres: string; texte: string } | null;
  /** `homonymes` : les noms de la commune, entier ou court, qu'une commune d'un autre département porte aussi. */
  communes: { nom: string; secteurs: string[]; en_partie: boolean; codes_postaux: string[]; autres_noms: string[]; homonymes: string[]; note: string | null }[];
  epoques: string[];
  pieces: string[];
  /** Par secteur et par type : une ligne par nombre de pièces puis par époque ; vide puis meublé, référence, majoré, minoré, en centimes. */
  montants: Record<string, Record<string, number[][]>>;
}

/** Où est le logement : les secteurs possibles de sa commune ou de son arrondissement, ou celui de son quartier à Paris. */
interface Lieu {
  t: Territoire;
  secteurs: string[];
  enPartie: boolean;
  note: string | null;
  codes: string[];
  /** À Paris, s'il est connu ; `parQuartier` : le quartier l'a donné, avec le secteur. */
  arrondissement?: number;
  parQuartier?: boolean;
}
/** Un lieu qui manque, qui ne se lit pas ou qui se contredit : le fait à demander, et pourquoi. */
const A_PRECISER = {
  absente: { commune: "the commune where the home is, by its official name, with its own postal code if you have it" },
  plusieurs: { commune: "what was given may name two places: ask which commune the home is in, then pass it alone with its postal code" },
  arrondissements: { commune: "two arrondissements were given, or one that does not exist: ask which one the home is in, then pass the commune with that one only" },
  arrondissement: { commune: "Paris needs its arrondissement: ask the person for it, then pass the commune with its number. Never work it out from a quarter, whose name is often used beyond its limits" },
  homonyme: { code_postal: "the postal code or the department: several communes have this name" },
  illisible: { code_postal: "the one given cannot be read: ask for its five digits, or for the department" },
  autre: { code_postal: "the one given is not a postal code of this commune: ask for the right one, and check the commune" },
};
type SansLieu = keyof typeof A_PRECISER;
interface Quartier {
  nom: string;
  arrondissement: number;
  secteur: string;
}

const { territoires, quartiers } = exporte as unknown as { territoires: Territoire[]; quartiers: Quartier[] };

/** Un texte sans accents ni majuscules, ses signes gardés. */
const plat = (v: unknown): string =>
  typeof v === "string" || typeof v === "number" ? String(v).toLowerCase().replaceAll("œ", "oe").normalize("NFKD").replace(/\p{M}/gu, "").trim() : "";
/** Ses mots, sans aucun signe, « st » en toutes lettres. */
const mots = (v: unknown): string => plat(v).replace(/[^a-z0-9]+/g, " ").trim().replace(/\bst(e?)\b/g, "saint$1");
const colle = (m: string): string => m.replaceAll(" ", "");
/** Ce qui fait reconnaître un nom, avec et sans son article (le même calcul que noyau/loyers.py, qui refuse deux noms confondus). */
const cles = (m: string): string[] => [colle(m), colle(m.replace(/^(?:les?|la|l) (?=.)/, ""))];
const trouver = <T>(table: Map<string, T>, m: string): T | undefined => {
  const [entier, sansArticle] = cles(m);
  return table.get(entier) ?? table.get(sansArticle);
};

const COMMUNES = new Map(
  territoires.flatMap((t) =>
    t.communes.flatMap((c) => {
      const lieu: Lieu = { t, secteurs: c.secteurs, enPartie: c.en_partie, note: c.note, codes: c.codes_postaux };
      return [c.nom, ...c.autres_noms, ...c.homonymes].flatMap((nom) => cles(mots(nom)).map((k): [string, { lieu: Lieu; homonyme: boolean }] => [k, { lieu, homonyme: c.homonymes.includes(nom) }]));
    }),
  ),
);
const QUARTIERS = new Map(quartiers.flatMap((q) => cles(mots(q.nom)).map((k): [string, Quartier] => [k, q])));
const [PARIS, LYON] = ["paris", "lyon"].map((k) => COMMUNES.get(k)!.lieu);
const quartiersDe = (arrondissement: number) => quartiers.filter((q) => q.arrondissement === arrondissement);
const arrondissementDe = (arrondissement: number): Lieu => ({ ...PARIS, arrondissement, secteurs: PARIS.secteurs.filter((s) => quartiersDe(arrondissement).some((q) => q.secteur === s)) });
const quartierDe = (q: Quartier): Lieu => ({ ...PARIS, arrondissement: q.arrondissement, parQuartier: true, secteurs: [q.secteur] });

/** Les résultats entiers pour une commune sans arrêté : ils ne répètent aucun fait. */
const INCONNUE = JSON.stringify({
  no_amount:
    "No commune of this name is in the nine French territories where rents are capped. Pass the commune alone, by its official name, and check its spelling with the person before you say that rents are not capped there.",
});
const AILLEURS = JSON.stringify({
  no_amount: "The postal code or department given is not the one of the commune of this name where rents are capped: these orders do not cover the other one. Check the address with the person.",
});
const A_DEMANDER = "Facts are missing or unreadable. Ask for them: never guess one, never pick a sector yourself, and give no amount until you have them.";
const PORTEE =
  "This is the general rule. The homes it leaves out and the rent supplement (complément de loyer) are in the rule encadrement-loyers. You may point out that a base rent is above the majoré, and by how much, with the order number and the date it was read; never conclude that a rent is legal or not.";
const EN_PARTIE = "Only part of this commune is covered: the official map must place the address in the sector.";

const ROMAINS = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv", "xvi", "xvii", "xviii", "xix", "xx"];

/** Un numéro seul, ou après ou avant une commune : « 93 », « Montreuil 93 », « Paris VIIe », « 7e arrondissement de Paris ». */
const NUMERO = /^(?:(.+?) )?(?:(\d{1,3}|2[ab])|([ivx]+)) ?(er|e?re|i?eme|e)?( arr(?:ondissement)?)?(?: (?:de )?(.+))?$/;

/**
 * Ce qu'une adresse dit du lieu. Le sas masque souvent le code postal et la ville ensemble, et la passerelle rend l'adresse
 * entière à l'appel. Le texte se coupe aux virgules, aux parenthèses et autour de chaque code postal ; un morceau est un code, un
 * numéro, une rue (elle commence par le sien) ou un nom. Tout nom compte : lieuDe redemande s'il en reste un de trop.
 */
function lireAdresse(texte: string) {
  const lu = { noms: [] as string[], codes: [] as string[], numeros: [] as string[], arrondissements: [] as number[] };
  const net = texte
    .replace(/(?<!\d)(\d\d)\s(\d{3})(?!\d)/g, "$1$2")
    // « 12, rue X », et les numéros qui ne sont pas des codes postaux : « Lot 12345 », « BP 10203 ».
    .replace(/^(\d{1,4}(?: ?(?:bis|ter))?),/, "$1")
    .replace(/\b(?:lot|bp|cs|tsa|bat(?:iment)?|app(?:t|artement)?|escalier|porte)\W*(?:n\W+)?\d+/g, " ");
  for (const brut of net.split(/[,;/()\n]|(?<!\d)(\d{5})(?!\d)/)) {
    const m = mots(brut).replace(/(?:^| )cedex.*$|(?<!\bde)(?:^| )france$/, "").replace(/^(?:ville|commune) (?:des?|du|d) /, "");
    if (!m) continue;
    const [, avant, chiffres, romains, rang, arr, apres] = NUMERO.exec(m) ?? [];
    const noms = [avant, apres].filter(Boolean);
    if (/^\d{5}$/.test(m)) lu.codes.push(m);
    else if ((chiffres || romains) && noms.every((n) => trouver(COMMUNES, n))) {
      lu.noms.push(...noms);
      if (romains || rang || arr) lu.arrondissements.push(Number(chiffres) || ROMAINS.indexOf(romains) + 1);
      else lu.numeros.push(chiffres.toUpperCase());
    } else if (!/^\d{1,4}[a-z]* \w+ \w/.test(m)) lu.noms.push(m);
  }
  return lu;
}

/** Un fait est-il donné, lisible ou non ? */
const donne = (v: unknown): boolean => v !== undefined && v !== null && v !== "";

/** Le lieu d'une entrée, ou ce qu'il faut préciser pour le trouver, ou INCONNUE, ou AILLEURS. Un doute se redemande. */
function lieuDe(e: Record<string, unknown>): Lieu | string {
  const code = lireAdresse(plat(e.code_postal));
  if (donne(e.code_postal) && ![...code.codes, ...code.numeros, ...code.arrondissements].length) return "illisible";
  const lu = lireAdresse(`${plat(e.commune)}, ${plat(e.code_postal)}`);
  const connues = lu.noms.flatMap((n) => trouver(COMMUNES, n) ?? []);
  if (!connues.length) return lu.noms.length ? INCONNUE : "absente";
  const { lieu } = connues[0];
  const environs = [...lieu.t.environs, lieu.t.nom].map(mots);
  // Paris et Lyon ont des arrondissements : un petit numéro y en est un, ailleurs c'est un département.
  const dernier = lieu === PARIS ? 20 : lieu === LYON ? 9 : 0;
  const petit = (n: string) => Number(n) >= 1 && Number(n) <= dernier;
  if (connues.some((c) => c.lieu !== lieu) || lu.noms.some((n) => !trouver(COMMUNES, n) && !environs.includes(n)) || (lu.arrondissements.length && !dernier)) return "plusieurs";
  const departements = [...lu.numeros.filter((n) => !petit(n)), ...lu.codes.map((c) => c.slice(0, /^9[78]/.test(c) ? 3 : 2))];
  if (departements.some((d) => d !== lieu.t.departement)) return AILLEURS;
  if (lu.codes.some((c) => !lieu.codes.includes(c))) return "autre";
  if (connues.every((c) => c.homonyme) && !departements.length && !lu.noms.includes(environs[0])) return "homonyme";
  if (!dernier) return lieu;
  // Les deux derniers chiffres du code postal (75116 est au 16e).
  const [arrondissement, ...autres] = new Set([...lu.arrondissements, ...lu.numeros.filter(petit).map(Number), ...lu.codes.map((c) => Number(c.slice(3)))]);
  if (autres.length || (arrondissement !== undefined && !petit(String(arrondissement)))) return "arrondissements";
  if (lieu !== PARIS) return lieu;
  // « Belleville » se dit aussi d'adresses du 19e : un quartier seul ne suffit pas. Un secteur connu, si.
  if (!arrondissement && !donne(e.secteur)) return "arrondissement";
  const q = trouver(QUARTIERS, mots(e.quartier).replace(/^quartier (?:(?:des?|du|d) )?/, ""));
  if (q && (!arrondissement || q.arrondissement === arrondissement)) return quartierDe(q);
  return arrondissement ? arrondissementDe(arrondissement) : PARIS;
}

/** Un secteur écrit seul (« 5 », « secteur 5 », « Zone 05 ») ; « ? », jamais recopié, si le texte dit autre chose. */
const secteurDe = (v: unknown): string => /^(?:(?:secteur|zone)\s*)?0*([1-9]\d{0,2}|[a-z])$/.exec(plat(v))?.[1].toUpperCase() ?? "?";

/**
 * Une année ou une tranche, écrite comme dans les arrêtés (« avant 1946 », « 1946-1970 », « après 1990 »), en première et dernières
 * années, de 1500 à 2049. Rien d'autre : l'année ressort telle que reçue, et le contrôle de sortie y retrouve une valeur masquée.
 */
function periode(v: unknown): [number, number] | null {
  const [, borne, de, a] = /^(?:(avant|apr[eè]s) )?(1[5-9]\d\d|20[0-4]\d)(?:-(1[5-9]\d\d|20[0-4]\d))?$/i.exec(typeof v === "string" || typeof v === "number" ? String(v) : "") ?? [];
  if (!de || (a && (borne || +de >= +a))) return null;
  return a ? [+de, +a] : !borne ? [+de, +de] : /^avant$/i.test(borne) ? [0, +de - 1] : [+de + 1, 9999];
}
const enMots = ([a, b]: [number, number]) => (a === b ? `${a}` : !a ? `avant ${b + 1}` : b === 9999 ? `après ${a - 1}` : `${a}-${b}`);

function jour(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v) ? v : null;
}

/** Un nombre, avec deux décimales au plus si `decimales` ; null sinon, ou à zéro. Jamais un texte : le sas y remet une valeur masquée. */
const nombre = (v: unknown, decimales: boolean): number | null =>
  typeof v === "number" && v > 0 && (decimales ? /^\d{1,4}(?:\.\d{1,2})?$/ : /^\d{1,2}$/).test(String(v)) ? v : null;

function rendre(ou: Lieu | SansLieu, e: Record<string, unknown>): string {
  const lieu = typeof ou === "string" ? null : ou;
  const location = /^meublee?$/.test(plat(e.location)) ? "meublé" : plat(e.location) === "vide" ? "vide" : null;
  const type = plat(e.type) === "appartement" ? "appartement" : plat(e.type) === "maison" ? "maison" : null;
  const pieces = nombre(e.pieces, false);
  const annees = periode(e.construction);
  const dateBail = jour(e.date_bail);
  const surface = nombre(e.surface, true);
  const t = lieu?.t;
  // Un secteur donné que ce lieu ne peut pas avoir, un quartier donné mais inconnu ou d'un autre arrondissement : « ? », jamais
  // recopié, et à redemander.
  const secteur = !lieu ? null : donne(e.secteur) ? (lieu.secteurs.includes(secteurDe(e.secteur)) ? secteurDe(e.secteur) : "?") : lieu.secteurs.length === 1 && !lieu.enPartie ? lieu.secteurs[0] : null;
  const quartierFaux = t === PARIS.t && !lieu!.parQuartier && donne(e.quartier);
  const situe = secteur !== null && secteur !== "?";
  const epoque = t && annees ? t.epoques.findIndex((x) => periode(x)![0] <= annees[0] && annees[1] <= periode(x)![1]) : -1;

  const facts = {
    // L'arrondissement du quartier retenu : la personne voit si ce n'était pas le sien.
    ...(lieu?.parQuartier ? { arrondissement: lieu.arrondissement } : {}),
    ...(quartierFaux ? { quartier: "?" } : {}),
    ...(secteur ? { secteur } : {}),
    ...(location ? { location } : {}),
    ...(type ? { type } : {}),
    ...(pieces ? { pieces } : {}),
    ...(annees ? { construction: enMots(annees) } : {}),
    ...(dateBail ? { date_bail: dateBail } : {}),
    ...(surface ? { surface } : {}),
  };
  const order = t && { number: t.arrete, title: t.source.titre, url: t.source.adresse, version: t.source.version, applies_from: t.du, ...(t.au ? { applies_until: t.reserve?.apres ?? t.au } : {}), read_on: t.lue };
  const caveat = t?.reserve && dateBail && dateBail > t.reserve.apres ? { caveat: t.reserve.texte } : {};
  const json = (o: object) => JSON.stringify({ ...(t ? { territory: t.nom } : {}), facts, ...o });

  if (t && dateBail) {
    const hors =
      dateBail < t.du
        ? `This order applies to leases signed from ${t.du}. An earlier lease follows an earlier order, which is not here: ask the team.`
        : t.au && dateBail > t.au
          ? `${t.reserve ? `This order ends on ${t.reserve.apres}, its extension on ${t.au}` : `The amounts here stop at leases signed on ${t.au}`}. A later lease follows a new order, which is not here: ask the team.`
          : !t.au && dateBail >= t.relire
            ? `This order writes no end date, but a new one is expected from ${t.relire}, and it is not here: ask the team.`
            : null;
    if (hors) return json({ no_amount: hors, order, ...caveat });
  }
  // La dernière ligne de l'arrêté : « 4 et plus », ou « 4 » seulement.
  if (t && pieces && pieces > t.pieces.length && !t.pieces.at(-1)!.endsWith("et plus"))
    return json({ no_amount: `This order stops at ${t.pieces.length} main rooms and does not say what applies above: ask the team.`, order });

  // À Paris, le quartier donne le secteur : c'est lui qu'on demande, sauf si le secteur donné est faux.
  const parQuartier = quartierFaux || (t === PARIS.t && secteur === null);
  const noms = lieu?.arrondissement ? `one of the four administrative quarters of this arrondissement: ${quartiersDe(lieu.arrondissement).map((q) => q.nom).join(", ")}` : "one of the 80 administrative quarters of Paris, by its official name";
  const separe = !!lieu && (situe ? [secteur] : lieu.secteurs).some((s) => !("tous" in lieu.t.montants[s]));
  const missing = {
    ...(typeof ou === "string" ? A_PRECISER[ou] : {}),
    ...(parQuartier ? { quartier: quartierFaux ? `the one given is not ${noms}. Leave it out if the sector is known` : noms } : {}),
    ...(lieu && !situe && !(parQuartier && secteur === null) ? { secteur: "what the official map or simulator gives for the address" } : {}),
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
    ...caveat,
    ...(lieu!.enPartie ? { limit: EN_PARTIE } : {}),
    scope: PORTEE,
  });
}

/** Ce que l'outil rend pour une entrée du modèle, quelle qu'elle soit. */
export function contenuLoyer(entree: unknown): string {
  const e = (entree && typeof entree === "object" ? entree : {}) as Record<string, unknown>;
  const lieu = lieuDe(e);
  return lieu === INCONNUE || lieu === AILLEURS ? lieu : rendre(lieu as Lieu | SansLieu, e);
}

/** Les lieux qu'un résultat peut avoir : aucun, chaque commune, et à Paris chaque arrondissement et chaque quartier. */
const LIEUX: (Lieu | SansLieu)[] = [
  ...(Object.keys(A_PRECISER) as SansLieu[]),
  ...territoires.flatMap((t) => t.communes.map((c) => trouver(COMMUNES, mots(c.nom))!.lieu)),
  ...ROMAINS.map((_, i) => arrondissementDe(i + 1)),
  ...quartiers.map(quartierDe),
];
/** Plus long qu'aucun résultat (clone/test/loyers.test.ts) : au-delà, rien n'est relu. */
const RESULTAT_MAX = 2_000;

/** Un texte est-il un résultat de l'outil ? Refait à partir des faits qu'il répète, et comparé au caractère près. */
export function estLoyer(contenu: string): boolean {
  if (contenu === INCONNUE || contenu === AILLEURS) return true;
  if (contenu.length > RESULTAT_MAX || !contenu.startsWith('{"')) return false;
  let r: { territory?: unknown; facts?: unknown };
  try {
    r = JSON.parse(contenu);
  } catch {
    return false;
  }
  if (!r.facts || typeof r.facts !== "object") return false;
  const faits = r.facts as Record<string, unknown>;
  return LIEUX.some((l) => (typeof l === "string" ? undefined : l.t.nom) === r.territory && rendre(l, faits) === contenu);
}
