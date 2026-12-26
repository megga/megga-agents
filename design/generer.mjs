// Le générateur des variables CSS du design système : design/tokens.json → console/src/design/variables.css, et la liste
// des jetons de mouvement par mécanique → console/src/design/mouvement.json.
// Sans dépendance. genererCss est pure ; lancé en ligne de commande (node design/generer.mjs), le fichier écrit le CSS.
// Noms, portée et correspondance avec --ob-* : design/README.md.

import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SOURCE = fileURLToPath(new URL("./tokens.json", import.meta.url));
const CIBLE = fileURLToPath(new URL("../console/src/design/variables.css", import.meta.url));
const CIBLE_MOUVEMENT = fileURLToPath(new URL("../console/src/design/mouvement.json", import.meta.url));
const CIBLE_PROPOSITIONS = fileURLToPath(new URL("../console/src/design/propositions.json", import.meta.url));

// Le préfixe des tailles de chaque groupe de primitives qui n'est pas une couleur. texte/<n> devient --ds-police-<n> :
// --ds-texte-* nommerait une couleur de texte.
const GROUPES = { espace: "espace", texte: "police", icone: "icone", rayon: "rayon", taille: "taille", duree: "duree" };

const ALIAS = /^\{([^{}]+)\}$/;

/** Tous les jetons, en profondeur : { chemin, jeton }. Un nœud qui a $value est un jeton ; les clés en $ ne sont pas des groupes. */
export function jetons(arbre, chemin = []) {
  const liste = [];
  for (const [cle, noeud] of Object.entries(arbre)) {
    if (cle.startsWith("$") || noeud === null || typeof noeud !== "object") continue;
    if ("$value" in noeud) liste.push({ chemin: [...chemin, cle], jeton: noeud });
    else liste.push(...jetons(noeud, [...chemin, cle]));
  }
  return liste;
}

/**
 * Le jeton qu'un alias {primitives.a.b} désigne. Erreur claire si l'alias ne vise pas une primitive, s'il traverse une
 * valeur (un jeton ou sa valeur brute au milieu du chemin), s'il n'a pas de cible ou s'il désigne un groupe.
 */
export function cible(arbre, alias) {
  const m = ALIAS.exec(alias);
  if (!m) throw new Error(`Alias mal formé : ${alias}`);
  const cles = m[1].split(".");
  if (cles[0] !== "primitives") throw new Error(`Alias hors des primitives : ${alias}`);
  let noeud = arbre;
  for (const [k, cle] of cles.entries()) {
    if (noeud === null || typeof noeud !== "object") throw new Error(`Alias sans cible : ${alias}`);
    if (k > 0 && "$value" in noeud) throw new Error(`Alias qui traverse une valeur : ${alias}`);
    if (!Object.hasOwn(noeud, cle)) throw new Error(`Alias sans cible : ${alias}`);
    noeud = noeud[cle];
  }
  if (noeud === null || typeof noeud !== "object") throw new Error(`Alias qui traverse une valeur : ${alias}`);
  if (!("$value" in noeud)) throw new Error(`Alias vers un groupe : ${alias}`);
  return noeud;
}

/** La cible d'un alias, dont le type doit être celui attendu (color pour une couleur, dimension pour une taille…). */
export function cibleTypee(arbre, alias, type) {
  const c = cible(arbre, alias);
  if (type && c.$type !== type) throw new Error(`Alias de type ${c.$type} là où ${type} est attendu : ${alias}`);
  return c;
}

export const estAlias = (v) => typeof v === "string" && ALIAS.test(v);

/** La valeur finale d'un jeton dans un mode (clair ou graphite) : les alias suivis jusqu'à une valeur brute. */
export function resoudre(arbre, jeton, mode = "clair") {
  let v = jeton.$extensions?.["com.megga.modes"]?.[mode] ?? jeton.$value;
  for (let tours = 0; estAlias(v); tours++) {
    if (tours > 16) throw new Error(`Alias en boucle : ${v}`);
    v = cible(arbre, v).$value;
  }
  return v;
}

const minuscule = (s) => s.toLowerCase();
const sansAccent = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Le nom CSS d'un jeton : celui de $extensions.com.megga.css, sinon la règle de son niveau. */
export function nomCss({ chemin, jeton }) {
  const explicite = jeton.$extensions?.["com.megga.css"];
  if (explicite) return explicite;
  const [niveau, ...reste] = chemin;
  if (niveau === "primitives") {
    if (jeton.$type === "color") return minuscule(`--ds-p-${reste.join("-")}`);
    const prefixe = GROUPES[reste[0]];
    if (!prefixe) throw new Error(`Groupe de primitives sans préfixe CSS : ${chemin.join("/")}`);
    return minuscule(`--ds-${prefixe}-${reste.slice(1).join("-")}`);
  }
  if (niveau === "composants") return minuscule(`--ds-${reste.join("-")}`);
  throw new Error(`Jeton sans nom CSS : ${chemin.join("/")}`);
}

/** La classe d'un style de texte : Titre/56 → ds-titre-56, Corps/15 lâche → ds-corps-15-lache. */
export const classeTexte = (chemin) =>
  `ds-${sansAccent(chemin.slice(2).join("-")).toLowerCase().replace(/\s+/g, "-")}`;

/**
 * Un jeton proposé : son statut vaut « proposé » (tous les modes), ou { graphite: "proposé" } quand une seule valeur est à
 * trancher (le clair venant de la pré-production). Sans mode, seul le statut entier compte.
 */
export function propose(jeton, mode) {
  const statut = jeton.$extensions?.["com.megga.statut"];
  if (statut === "proposé") return true;
  return Boolean(mode && statut && typeof statut === "object" && statut[mode] === "proposé");
}

/** Une valeur en CSS : un alias devient var(--…) de sa cible, une valeur brute s'écrit selon son type. */
function valeurCss(arbre, index, v, type) {
  if (estAlias(v)) {
    const nom = index.get(cibleTypee(arbre, v, type));
    if (!nom) throw new Error(`Alias vers un jeton sans nom CSS : ${v}`);
    return `var(${nom})`;
  }
  if (type === "color") {
    if (!/^#[0-9A-Fa-f]{6}$/.test(v)) throw new Error(`Couleur hors format #RRGGBB (aucune transparence) : ${v}`);
    return v.toLowerCase();
  }
  if (type === "cubicBezier") return `cubic-bezier(${v.join(", ")})`;
  return String(v);
}

/**
 * Les notes d'une ligne : « proposé », la variable locale que la mécanique pose (com.megga.variable, ex. --d) et la courbe
 * calculée en script (com.megga.courbe-js), qui n'ont pas de valeur CSS propre.
 */
function notes(jeton, mode) {
  const ext = jeton.$extensions ?? {};
  const liste = [];
  if (propose(jeton, mode)) liste.push("proposé");
  if (ext["com.megga.variable"]) liste.push(`pose ${ext["com.megga.variable"]}`);
  if (ext["com.megga.courbe-js"]) liste.push(`courbe en script : ${ext["com.megga.courbe-js"]}`);
  return liste.length ? ` /* ${liste.join(" ; ")} */` : "";
}

const ligne = (nom, valeur, jeton, mode) => `  ${nom}: ${valeur};${notes(jeton, mode)}`;

/** Le nom de la courbe d'une durée qui porte com.megga.courbe-valeur : le dernier segment devient « courbe ». */
export const nomCourbeValeur = (nom) => nom.replace(/-[^-]+$/, "-courbe");

/** Une courbe linear() n'est écrite que là où le navigateur la comprend ; ailleurs le cubic-bezier reste. */
export const SUPPORTS_LINEAR = "@supports (transition-timing-function: linear(0, 1))";

/** Le CSS des variables, depuis l'arbre DTCG. Pure : même entrée, même sortie. */
export function genererCss(arbre) {
  const tous = jetons(arbre);
  const index = new Map();
  const pris = new Map();
  for (const j of tous) {
    if (j.chemin[0] === "styles" && j.jeton.$type === "typography") continue;
    const nom = nomCss(j);
    if (pris.has(nom)) throw new Error(`Nom CSS en double : ${nom} (${pris.get(nom)} et ${j.chemin.join("/")})`);
    pris.set(nom, j.chemin.join("/"));
    index.set(j.jeton, nom);
  }
  const de = (niveau) => tous.filter((j) => j.chemin[0] === niveau);
  const v = (j, mode) => valeurCss(arbre, index, j.jeton.$extensions?.["com.megga.modes"]?.[mode] ?? j.jeton.$value, j.jeton.$type);

  // Une durée à courbe fixe (com.megga.courbe-valeur, ex. steps(1)) reçoit une variable sœur : son nom ne doit rien écraser.
  for (const j of tous) {
    if (!j.jeton.$extensions?.["com.megga.courbe-valeur"]) continue;
    const nom = nomCourbeValeur(index.get(j.jeton));
    if (pris.has(nom)) throw new Error(`Nom CSS en double : ${nom} (${pris.get(nom)} et ${j.chemin.join("/")})`);
    pris.set(nom, `${j.chemin.join("/")} (courbe)`);
  }

  const lineaires = [];
  const socle = [];
  const ecrire = (j) => {
    const nom = index.get(j.jeton);
    socle.push(ligne(nom, v(j), j.jeton));
    const ext = j.jeton.$extensions ?? {};
    if (ext["com.megga.courbe-valeur"]) socle.push(ligne(nomCourbeValeur(nom), ext["com.megga.courbe-valeur"], j.jeton));
    if (ext["com.megga.linear"]) {
      if (!/^linear\(.+\)$/.test(ext["com.megga.linear"])) throw new Error(`linear() mal formé : ${j.chemin.join("/")}`);
      lineaires.push(ligne(nom, ext["com.megga.linear"], j.jeton).replace(/^ {2}/, "    "));
    }
  };
  socle.push("  /* Primitives. */");
  for (const j of de("primitives")) ecrire(j);
  socle.push("", "  /* Composants. */");
  for (const j of de("composants")) ecrire(j);
  socle.push("", "  /* Dégradés. */");
  for (const j of de("styles").filter((j) => j.jeton.$type === "gradient")) {
    const angle = j.jeton.$extensions?.["com.megga.angle"] ?? "90deg";
    const arrets = j.jeton.$value
      .map((a) => `${valeurCss(arbre, index, a.color, "color")} ${Math.round(a.position * 100)}%`)
      .join(", ");
    socle.push(ligne(index.get(j.jeton), `linear-gradient(${angle}, ${arrets})`, j.jeton));
  }

  const roles = (mode) => {
    const lignes = [];
    for (const j of de("roles")) {
      if (!j.jeton.$extensions?.["com.megga.modes"]?.[mode]) throw new Error(`Rôle sans mode ${mode} : ${j.chemin.join("/")}`);
      lignes.push(ligne(index.get(j.jeton), v(j, mode), j.jeton, mode));
    }
    return lignes;
  };

  const textes = [];
  for (const j of de("styles").filter((j) => j.jeton.$type === "typography")) {
    const t = j.jeton.$value;
    const familles = (Array.isArray(t.fontFamily) ? t.fontFamily : [t.fontFamily]).join(", ");
    textes.push(
      `:where([data-ds]) .${classeTexte(j.chemin)} {`,
      `  font-family: var(--ds-famille, ${familles});`,
      `  font-weight: ${t.fontWeight};`,
      `  font-size: ${valeurCss(arbre, index, t.fontSize, "dimension")};`,
      `  line-height: ${t.lineHeight};`,
      `  letter-spacing: ${t.letterSpacing};`,
      "}",
    );
  }

  return [
    "/*",
    " * Généré par design/generer.mjs depuis design/tokens.json : ne pas modifier à la main.",
    " * Pour le refaire, depuis la racine du dépôt : node design/generer.mjs",
    " * Rien ne s'applique sans attribut : [data-ds] porte les primitives et les composants, [data-ds=\"clair\"] et",
    " * [data-ds=\"graphite\"] les rôles de chaque mode. « proposé » marque une valeur à trancher par Julien, dans le mode où",
    " * elle l'est. Les styles de texte prennent --ds-famille quand la page la pose (la police chargée par next/font).",
    " */",
    "",
    "[data-ds] {",
    ...socle,
    "}",
    "",
    ...(lineaires.length
      ? ["/* Les courbes en linear(), là où le navigateur le comprend ; ailleurs, le cubic-bezier ci-dessus. */",
         `${SUPPORTS_LINEAR} {`, "  [data-ds] {", ...lineaires, "  }", "}", ""]
      : []),
    '[data-ds="clair"] {',
    ...roles("clair"),
    "}",
    "",
    '[data-ds="graphite"] {',
    ...roles("graphite"),
    "}",
    "",
    "/* Styles de texte. */",
    ...textes,
    "",
  ].join("\n");
}

/**
 * La liste du mouvement pour la page de référence, qui ne peut pas lire design/ (hors de la racine de la console) :
 * « profil/mécanique » → les noms CSS de ses jetons, dans l'ordre de tokens.json. Pure, comme genererCss.
 */
export function genererMouvement(arbre) {
  const groupes = {};
  for (const j of jetons(arbre)) {
    if (j.chemin[0] !== "composants" || j.chemin[1] !== "mouvement") continue;
    const cle = j.chemin.slice(2, 4).join("/");
    const nom = nomCss(j);
    (groupes[cle] ??= []).push(nom);
    if (j.jeton.$extensions?.["com.megga.courbe-valeur"]) groupes[cle].push(nomCourbeValeur(nom));
  }
  return `${JSON.stringify(groupes, null, 2)}\n`;
}

/**
 * Les valeurs proposées, pour la page de référence : nom CSS → les modes où le jeton est proposé (clair, graphite), dans
 * l'ordre de tokens.json. Seuls les jetons proposés dans au moins un mode y figurent. Pure, comme genererCss.
 */
export function genererPropositions(arbre) {
  const liste = {};
  for (const j of jetons(arbre)) {
    if (j.chemin[0] === "styles" && j.jeton.$type === "typography") continue;
    const modes = ["clair", "graphite"].filter((m) => propose(j.jeton, m));
    if (modes.length) liste[nomCss(j)] = modes;
  }
  return `${JSON.stringify(liste, null, 2)}\n`;
}

// Lancé en ligne de commande, même par un chemin relatif ou un lien : on compare les chemins réels.
const lance = () => {
  try { return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return false; }
};
if (lance()) {
  const arbre = JSON.parse(readFileSync(SOURCE, "utf8"));
  writeFileSync(CIBLE, genererCss(arbre));
  writeFileSync(CIBLE_MOUVEMENT, genererMouvement(arbre));
  writeFileSync(CIBLE_PROPOSITIONS, genererPropositions(arbre));
  console.log(`Écrit : ${CIBLE}, ${CIBLE_MOUVEMENT}, ${CIBLE_PROPOSITIONS}`);
}
