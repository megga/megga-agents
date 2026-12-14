// Les gabarits du catalogue dans les consignes d'un agent (src/titulaire/agents.ts, roleCatalogue) : un texte fixe de
// MEGGA, sans rien du titulaire, encadré par <role> et </role>. Reconnu à l'identique par son empreinte, il passe le sas
// tel quel : ses titres (« ## Your Core Mission ») ne sont pas des noms, et l'agent reçoit son rôle entier. Tout le reste
// des consignes, et un gabarit qui ne correspond à aucune empreinte, passe par le sas comme avant.
// Les empreintes : outils/empreintes-catalogue.mjs, comparées au catalogue par un essai (test/sas-agents.test.ts).

import empreintes from "./catalogue.json";

const CONNUES = new Set<string>(empreintes);
const ROLE = /(?<=<role>\n)[\s\S]*?(?=\n<\/role>)/g;

export async function empreinteSha256(t: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Les consignes en morceaux : `fixe` pour un gabarit du catalogue reconnu, à laisser tel quel. */
export async function morceaux(systeme: string): Promise<{ texte: string; fixe: boolean }[]> {
  const sortie: { texte: string; fixe: boolean }[] = [];
  let i = 0;
  for (const m of systeme.matchAll(ROLE)) {
    if (!CONNUES.has(await empreinteSha256(m[0]))) continue;
    sortie.push({ texte: systeme.slice(i, m.index), fixe: false }, { texte: m[0], fixe: true });
    i = (m.index ?? 0) + m[0].length;
  }
  sortie.push({ texte: systeme.slice(i), fixe: false });
  return sortie;
}
