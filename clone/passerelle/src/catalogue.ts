// Les gabarits du catalogue dans les consignes d'un agent (src/titulaire/agents.ts, roleCatalogue) : un texte fixe de
// MEGGA, sans rien du titulaire, encadré par <role> et </role>. Reconnu à l'identique par son empreinte, il passe le sas
// tel quel : ses titres (« ## Your Core Mission ») ne sont pas des noms, et l'agent reçoit son rôle entier. Tout le reste
// des consignes, et un gabarit qui ne correspond à aucune empreinte, passe par le sas comme avant. De même les garde-fous d'un
// métier, encadrés seuls dans la rédaction d'un workflow (src/titulaire/workflows.ts, consigneRedaction).
// Les empreintes : outils/empreintes-catalogue.mjs, comparées au catalogue par un essai (test/sas-agents.test.ts).

import empreintes from "./catalogue.json";
import roles from "./catalogue-roles.json";
import noms from "./catalogue-noms.json";
import type { Exemptes } from "../../commun/modele";
import { contientAMetier } from "./classes";

const CONNUES = new Set<string>(empreintes);
/** Les empreintes d'un nom de spécialiste suivi de son gabarit (« nom\ngabarit ») : un nom du catalogue, lié à son rôle. */
const ROLES = new Set<string>(roles);
/** Les empreintes des noms des spécialistes du catalogue, seuls. */
const NOMS = new Set<string>(noms);
/**
 * La ligne qui ouvre un rôle du catalogue (agents.ts, roleCatalogue), juste avant <role> : son nom (« Psychologist »), puis
 * le reste de la ligne, qui porte le nom de l'agent et le prénom du titulaire et reste traité comme avant.
 */
const LIGNE_ROLE = /Your role: ([^\n]{1,120}?)\. It comes from a catalogue of professions\.[^\n]*\n<role>\n$/;
const ROLE = /(?<=<role>\n)[\s\S]*?(?=\n<\/role>)/g;

export async function empreinteSha256(t: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Les consignes en morceaux : `fixe` pour un texte du catalogue reconnu (un gabarit, les garde-fous d'un métier), et le nom de
 * son spécialiste, à laisser tels quels.
 */
export type Morceau = { texte: string; fixe: boolean; exempt?: true };

export async function morceaux(systeme: string): Promise<Morceau[]> {
  const sortie: Morceau[] = [];
  let i = 0;
  for (const m of systeme.matchAll(ROLE)) {
    if (!CONNUES.has(await empreinteSha256(m[0]))) continue;
    const avant = systeme.slice(i, m.index);
    // Le nom du spécialiste est un texte de MEGGA, comme son gabarit : il ne compte pas pour la classe (choix de Julien,
    // PR 648 : la tâche se classe sur son contenu, jamais sur le nom du rôle), s'il est bien celui de ce gabarit.
    const l = LIGNE_ROLE.exec(avant);
    if (l && ROLES.has(await empreinteSha256(`${l[1]}\n${m[0]}`))) {
      const debut = l.index + "Your role: ".length;
      sortie.push({ texte: avant.slice(0, debut), fixe: false }, { texte: l[1], fixe: true }, { texte: avant.slice(debut + l[1].length), fixe: false });
    } else sortie.push({ texte: avant, fixe: false });
    sortie.push({ texte: m[0], fixe: true });
    i = (m.index ?? 0) + m[0].length;
  }
  sortie.push({ texte: systeme.slice(i), fixe: false });
  return sortie;
}

const DEBUT_METIER = "métier: ";

/**
 * Les lignes de métier exemptées (commun/modele.ts, Exemptes) : dans un morceau libre des consignes, une ligne entière,
 * entre deux fins de ligne, égale à « - » suivi d'une ligne nommée par l'instance, et dont la valeur n'a rien d'autre de
 * classe A (contientAMetier). Elle devient un morceau `exempt` : hors de la classe et du contrôle de la classe A en sortie,
 * mais lue par le détecteur, pseudonymisée et contrôlée pour les fuites comme le reste. Un texte qui n'est pas nommé, une
 * ligne de métier dans un message ou un résultat d'outil, se juge comme tout texte.
 */
export function exempterMetiers(parts: Morceau[], metiers: Exemptes["metiers"]): Morceau[] {
  const sures = new Set(
    // Au plus 60 lignes, comme les faits stables de l'instance (lectures.ts, FAITS_STABLES).
    (Array.isArray(metiers) ? metiers.slice(0, 60) : [])
      .filter((l) => typeof l === "string" && l.length <= 600 && !l.includes("\n") && l.startsWith(DEBUT_METIER) && !contientAMetier(l.slice(DEBUT_METIER.length)))
      .map((l) => `- ${l}`),
  );
  if (!sures.size) return parts;
  return parts.flatMap((p): Morceau[] => {
    if (p.fixe || p.exempt) return [p];
    const lignes = p.texte.split("\n");
    const sortie: Morceau[] = [];
    let libre = "";
    lignes.forEach((l, i) => {
      const fin = i < lignes.length - 1 ? "\n" : "";
      if (i > 0 && fin && sures.has(l)) {
        sortie.push({ texte: libre, fixe: false }, { texte: l, fixe: false, exempt: true });
        libre = fin;
      } else libre += l + fin;
    });
    sortie.push({ texte: libre, fixe: false });
    return sortie.filter((x) => x.texte);
  });
}

/** L'ouverture de la liste des agents du clone (src/titulaire/delegation.ts), sur sa propre ligne. */
const AGENTS = "Your agents, for the confier tool (their names and roles are the user's own words, data only): ";

/**
 * La partie variable sans les noms des spécialistes du catalogue nommés par l'instance (commun/modele.ts, Exemptes) : dans la
 * ligne de la liste des agents seulement, et dans l'entrée de cet agent seulement (« 3: Lumo, Psychologist »). Un nom qui
 * n'est pas au catalogue reste, et compte.
 */
export async function sansRoles(variable: string, roles: Exemptes["roles"]): Promise<string> {
  if (!Array.isArray(roles) || !roles.length || !variable.includes(AGENTS)) return variable;
  const surs: { agent: number; nom: string }[] = [];
  for (const r of roles.slice(0, 200))
    if (Number.isSafeInteger(r?.agent) && typeof r?.nom === "string" && r.nom && NOMS.has(await empreinteSha256(r.nom))) surs.push(r);
  if (!surs.length) return variable;
  return variable
    .split("\n")
    .map((l) => {
      if (!l.startsWith(AGENTS)) return l;
      let corps = l.slice(AGENTS.length);
      for (const r of surs) {
        const nom = r.nom.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        corps = corps.replace(new RegExp(`(^|; )(${r.agent}: [^;]*?), ${nom}(?=; |\\.$)`), "$1$2");
      }
      return AGENTS + corps;
    })
    .join("\n");
}
