// Les gabarits du catalogue dans les consignes d'un agent (src/titulaire/agents.ts, roleCatalogue) : un texte fixe de
// MEGGA, sans rien du titulaire, encadré par <role> et </role>. Reconnu à l'identique par son empreinte, il passe le sas
// tel quel : ses titres (« ## Your Core Mission ») ne sont pas des noms, et l'agent reçoit son rôle entier. Tout le reste
// des consignes, et un gabarit qui ne correspond à aucune empreinte, passe par le sas comme avant.
// Les empreintes : outils/empreintes-catalogue.mjs, comparées au catalogue par un essai (test/sas-agents.test.ts).

import empreintes from "./catalogue.json";
import roles from "./catalogue-roles.json";

const CONNUES = new Set<string>(empreintes);
/** Les empreintes d'un nom de spécialiste suivi de son gabarit (« nom\ngabarit ») : un nom du catalogue, lié à son rôle. */
const ROLES = new Set<string>(roles);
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

/** Les consignes en morceaux : `fixe` pour un gabarit du catalogue reconnu, et le nom de son spécialiste, à laisser tels quels. */
export async function morceaux(systeme: string): Promise<{ texte: string; fixe: boolean }[]> {
  const sortie: { texte: string; fixe: boolean }[] = [];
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
