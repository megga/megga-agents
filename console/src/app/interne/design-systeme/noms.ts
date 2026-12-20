// Les listes d'où la page construit ses noms de variables (--ds-…). Un module sans JSX : l'essai de la page les relit
// pour vérifier que chaque nom existe dans src/design/variables.css.

/** Les rôles de couleur, dans l'ordre de tokens.json ; [rôle, mesures de contraste « fond:libellé »]. */
export const ROLES: [string, string[]][] = [
  ["fond", []], ["carte", []], ["champ", []], ["survol", []], ["place", []], ["eteint", []], ["choisi", []],
  ["bouton", []], ["bouton-survol", []], ["entete-fond", []], ["coche", []], ["voile", []],
  ["encre", ["carte", "fond", "champ", "choisi"]],
  ["texte-2", ["carte", "champ", "survol"]],
  ["texte-eteint", ["eteint", "entete-fond"]],
  ["sur-bouton", ["bouton", "bouton-survol"]],
  ["sur-coche", ["coche"]],
  ["bouton-texte", ["carte", "champ"]],
  ["rouge-texte", ["carte"]],
  ["sur-degrade", []],
  ["separateur", []], ["trait", []],
  ["trait-case", ["carte"]],
  ["trait-choisi", ["carte"]],
  ["focus", ["carte"]],
  ["trait-erreur", []],
  ["pouce", []],
];
export const AGENTS = ["bleu", "violet", "vert", "orange", "turquoise", "rose"];
export const AGENT_ROLES = ["bulle", "tuile", "place", "nom"];
export const DEGRADES = ["rose", "eau", "lilas"];
export const ESPACES = [2, 3, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 60];
export const RAYONS = ["6", "8", "9", "10", "12", "14", "plein"];
export const ICONES = [10, 11, 12, 13, 14, 15];
/** Les tailles des logos posés à côté des icônes. */
export const ICONES_LOGOS = [18, 26];

export const role = (r: string) => `--ds-${r}`;
export const agent = (a: string, r: string) => `--ds-agent-${a}-${r}`;
export const espace = (e: number) => `--ds-espace-${e}`;
export const rayon = (r: string) => `--ds-rayon-${r}`;
export const icone = (t: number) => `--ds-icone-${t}`;

/** Les barres de la dictée (PP l.433) : hauteurs [début, fin] ; la durée de la barre k est son jeton. */
export const BARRES = [[0.5, 1], [1, 0.45], [0.7, 0.95], [0.35, 0.75]] as const;
export const barreDuree = (k: number) => `--ds-mouvement-onboarding-egaliseur-barre-${k + 1}`;

/** Tous les noms que la page construit depuis ces listes. */
export function nomsConstruits() {
  return [
    ...ROLES.flatMap(([r, fonds]) => [role(r), ...fonds.map(role)]),
    ...AGENTS.flatMap((a) => AGENT_ROLES.map((r) => agent(a, r))),
    ...DEGRADES.map(role),
    ...ESPACES.map(espace),
    ...RAYONS.map(rayon),
    ...[...ICONES, ...ICONES_LOGOS].map(icone),
    ...BARRES.map((_, k) => barreDuree(k)),
  ];
}
