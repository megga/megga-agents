// Les genres des formes (lots S2b et S2e du plan 29, docs/clone-agent/29-plan-80-workflows.md) : l'expression d'un genre
// paramétré, bâtie par le code, toujours ancrée, bornée par des quantificateurs explicites, ses littéraux échappés, sans
// drapeau. Deux usages : les identifiants tapés des correspondances (« identifiants », commun/identifiants.ts), et les formes
// des clés d'une application à clé (« cle », commun/applications.ts ; choix de Julien du 14.12.2026). Les paramètres de plus
// ne valent que pour les clés : la classe « hexadecimal », la longueur totale (préfixe compris), les morceaux séparés par un
// signe, les tirets obligatoires et les suffixes d'un UUID ; et la règle du point s'y lève quand le premier signe est d'une
// classe, donc jamais un point. Les identifiants gardent leurs règles et leurs bornes d'avant (256).
//
// Un module sans import : la console en garde une copie conforme (console/src/lib/clone-formes.ts), qu'un essai compare à
// celui-ci sur les mêmes sondes. La structure (clés exactes, types, bornes) est lue par commun/tables-applications.ts ; ici,
// une classe ou un signe hors de sa liste, une longueur à l'envers, une valeur refusée hors du corps, un séparateur dans
// l'alphabet font appeler `refus`, avec les clés du lieu.

type Liste = readonly string[];
type Bornes = readonly [number, number];

/** La déclaration d'une forme d'un genre paramétré. `tirets`, `suffixes`, `total` et `morceaux` : pour une clé seulement. */
export type DeclarationForme =
  | Readonly<{ genre: "uuid"; tirets?: true; suffixes?: Liste }>
  | Readonly<{
      genre: "signes";
      alphabet: Liste;
      longueur: Bornes;
      signes?: Liste;
      prefixes?: Liste;
      debut?: Liste;
      refuses?: Liste;
      total?: Bornes;
      morceaux?: Readonly<{ separateur: string; nombre: Bornes }>;
    }>;

/** Les classes d'un alphabet (« alphabet », « debut ») : leur contenu dans une classe d'expression. */
export const CLASSES = Object.freeze({ minuscules: "a-z", majuscules: "A-Z", chiffres: "0-9", hexadecimal_minuscule: "0-9a-f", chiffres_sans_zero: "1-9" });
/** Les classes d'une forme de clé : celles des identifiants, et l'hexadécimal des deux casses. */
export const CLASSES_CLE = Object.freeze({ ...CLASSES, hexadecimal: "0-9A-Fa-f" });
/** Les signes qu'un alphabet peut ajouter (« signes »), ou qui séparent des morceaux : chacun écrit pour une expression. */
export const SIGNES = Object.freeze({ "-": "\\-", _: "_", ".": "\\.", "~": "~" });

/**
 * L'identifiant reçu pour une forme du genre « uuid » sans paramètre (W6, choix de Julien du 11.12.2026) : un UUID écrit avec
 * ses tirets (8-4-4-4-12) ou ses 32 chiffres hexadécimaux sans tiret ; rien d'autre.
 */
export const UUID = /^(?:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}|[0-9a-fA-F]{32})$/;
const UUID_TIRETS = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";

/** Un littéral dans une expression : chaque signe qui y dit autre chose, échappé. */
export const echappe = (t: string): string => t.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&");

/** Le refus d'une déclaration : son motif et les clés de son lieu, sous la déclaration. Ne rend jamais. */
export type Refus = (motif: string, ...cles: string[]) => never;

/**
 * L'expression d'une déclaration d'un genre paramétré ; `cle` : une forme de clé, avec ses paramètres de plus. Toute faute
 * appelle `refus`.
 */
export function batirForme(d: DeclarationForme, cle: boolean, refus: Refus): RegExp {
  if (d.genre === "uuid") {
    if (!d.tirets && !d.suffixes) return UUID;
    if (!cle) return refus("paramètre réservé aux clés");
    const suffixes = d.suffixes ? `(?:${d.suffixes.map(echappe).join("|")})?` : "";
    return new RegExp(`^${d.tirets ? UUID_TIRETS : `(?:${UUID_TIRETS}|[0-9a-fA-F]{32})`}${suffixes}$`);
  }
  if (!cle && (d.total || d.morceaux)) return refus("paramètre réservé aux clés");
  const classes: Readonly<Record<string, string>> = cle ? CLASSES_CLE : CLASSES;
  const classe = (noms: Liste, k: string): string =>
    noms.map((c, i) => (Object.hasOwn(classes, c) ? classes[c] : refus(`classe « ${c} » inconnue`, k, String(i)))).join("");
  const signes = (d.signes ?? []).map((x, i) => (Object.hasOwn(SIGNES, x) ? SIGNES[x as keyof typeof SIGNES] : refus(`signe « ${x} » inconnu`, "signes", String(i)))).join("");
  const alphabet = `[${classe(d.alphabet, "alphabet")}${signes}]`;
  const [min, max] = d.longueur;
  if (min > max) refus("longueur à l'envers", "longueur");
  let corps: string;
  if (d.morceaux) {
    const { separateur, nombre } = d.morceaux;
    if (!Object.hasOwn(SIGNES, separateur)) refus(`signe « ${separateur} » inconnu`, "morceaux", "separateur");
    // Un séparateur hors de l'alphabet : chaque morceau s'arrête au premier, sans retour en arrière.
    if (d.signes?.includes(separateur)) refus("séparateur dans l'alphabet", "morceaux", "separateur");
    if (d.debut) refus("un premier signe et des morceaux ensemble", "debut");
    if (nombre[0] > nombre[1]) refus("nombre de morceaux à l'envers", "morceaux", "nombre");
    const morceau = `${alphabet}{${min},${max}}`;
    corps = `${morceau}(?:${SIGNES[separateur as keyof typeof SIGNES]}${morceau}){${nombre[0] - 1},${nombre[1] - 1}}`;
  } else corps = d.debut ? `[${classe(d.debut, "debut")}]${alphabet}{${min - 1},${max - 1}}` : `${alphabet}{${min},${max}}`;
  // Chaque valeur refusée est une valeur que le corps prendrait : son premier signe compris, dans l'alphabet, dans la longueur.
  const dansLeCorps = new RegExp(`^${corps}$`);
  (d.refuses ?? []).forEach((r, i) => {
    if (!dansLeCorps.test(r)) refus(`valeur « ${r} » hors de l'alphabet ou de la longueur`, "refuses", String(i));
  });
  // Un alphabet qui a le point refuse toujours « . » et « .. » (relecture de S2b, 13.12.2026) : une valeur qui part dans le
  // chemin de l'adresse de l'appel n'y remonte jamais. Le fichier l'écrit ; il n'est jamais ajouté en silence. Pour une clé,
  // un premier signe d'une classe (« debut ») n'est jamais un point : la règle n'a alors rien à refuser (choix de Julien du
  // 14.12.2026, le nom d'une base Odoo).
  if (d.signes?.includes(".") && !(cle && d.debut) && !(d.refuses?.includes(".") && d.refuses.includes("..")))
    refus("un alphabet avec « . » refuse « . » et « .. »", "refuses");
  if (d.total && d.total[0] > d.total[1]) refus("longueur totale à l'envers", "total");
  const total = d.total ? `(?=.{${d.total[0]},${d.total[1]}}$)` : "";
  const prefixe = d.prefixes ? `(?:${d.prefixes.map(echappe).join("|")})` : "";
  const refuses = d.refuses ? `(?!(?:${d.refuses.map(echappe).join("|")})$)` : "";
  return new RegExp(`^${total}${prefixe}${refuses}${corps}$`);
}
