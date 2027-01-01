// Les sorties bornées, pour un titulaire : ce qui lit son magasin. La recherche des liens d'un texte et leur comparaison, qui
// ne lisent aucune base, vivent dans commun/bornes.ts ; ce fichier les rend sous leur ancien chemin, par une liste nommée.
//
// Le contexte du titulaire : ses mots pour cette tâche, ses faits confirmés, ses règles, ses missions acceptées, et les
// domaines de ses propres adresses (son site). Jamais un contenu lu, jamais ce qu'un modèle a tiré d'un mail.
//
// Les deux autres bornes de 05 n'ont pas encore d'objet : le clone n'envoie aucune pièce jointe, et aucune mission ne tourne
// seule (la liste des destinataires permis par mission viendra avec elles).

import { hoteDe, lecture } from "../../commun/bornes";
import type { Magasin } from "./magasin";

export { EXTENSIONS, formeLien, hoteEcrit, liens, liensNonEcrits } from "../../commun/bornes";

/** Les domaines des adresses du titulaire, sauf les grandes messageries (gmail.com n'est pas son site). */
const MESSAGERIES = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "outlook.fr", "hotmail.com", "hotmail.fr", "hotmail.co.uk", "live.com", "live.fr", "msn.com",
  "icloud.com", "me.com", "mac.com", "yahoo.com", "yahoo.fr", "yahoo.co.uk", "aol.com", "orange.fr", "free.fr", "sfr.fr", "neuf.fr", "bbox.fr",
  "laposte.net", "wanadoo.fr", "proton.me", "protonmail.com", "pm.me", "gmx.fr", "gmx.de", "gmx.com", "gmx.net", "web.de", "bluewin.ch", "hispeed.ch",
]);

/** Le contexte du titulaire : les liens qu'il a donnés et les domaines qui sont les siens. */
async function contexte(m: Magasin, demande: string): Promise<{ liens: Set<string>; domaines: Set<string> }> {
  const textes = [demande];
  for (const f of m.sql<{ valeur_c: string }>("SELECT valeur_c FROM faits WHERE confirme = 1 AND sensible = 0")) textes.push(await m.d(f.valeur_c, "faits:valeur"));
  for (const r of m.sql<{ texte_c: string }>("SELECT texte_c FROM regles WHERE active = 1")) textes.push(await m.d(r.texte_c, "regles:texte"));
  for (const x of m.sql<{ description_c: string }>("SELECT description_c FROM missions WHERE etat = 'acceptee'")) textes.push(await m.d(x.description_c, "missions:description"));
  const domaines = new Set<string>();
  for (const a of [await m.courriel()]) {
    const d = a.split("@")[1]?.toLowerCase().trim();
    if (d && !MESSAGERIES.has(d)) domaines.add(d.replace(/^www\./, ""));
  }
  return { liens: new Set(textes.flatMap((t) => lecture(t, true, false).liens)), domaines };
}

/**
 * Les liens d'une action que le titulaire n'a jamais donnés : ni dans sa demande, ni dans son portrait, ni sur un domaine
 * qui est le sien. Un lien donné vaut aussi pour ce qu'il contient plus loin (« exemple.fr/devis » couvre
 * « exemple.fr/devis/12 »), jamais pour d'autres paramètres. Une destination prise dans un lien donné tel quel l'a été avec
 * lui (« [x](https://cal.com/camille/a,www.b.fr) » quand « https://cal.com/camille/a,www.b.fr » a été donné).
 */
export async function liensInconnus(m: Magasin, texte: string, demande: string): Promise<string[]> {
  const { liens: l, dans } = lecture(texte, true, true);
  if (!l.length) return [];
  const c = await contexte(m, demande);
  const connu = (x: string) => {
    const h = hoteDe(x);
    if ([...c.domaines].some((d) => h === d || h.endsWith(`.${d}`))) return true;
    if (c.liens.has(x)) return true;
    const entiers = dans.get(x);
    if (entiers?.every((e) => e !== null && c.liens.has(e))) return true;
    // Ce que contient plus loin un lien donné avec un chemin (« cal.com/camille » couvre « cal.com/camille/30min ») ; jamais
    // tout un site donné sans chemin, jamais d'autres paramètres ni un autre fragment.
    if (/[?#]/.test(x)) return false;
    return [...c.liens].some((y) => y.includes("/") && !/[?#]/.test(y) && x.startsWith(`${y}/`));
  };
  return l.filter((x) => !connu(x));
}
