import "server-only";
import type { ThemeCourriel } from "./clone-theme";
import { envoyer } from "./courriel";
import { dateFr, type DonneesCourriel, heureFr, rendreCourriel } from "./courriels-gabarit";
import { origineEspace } from "./hotes";

// Les e-mails de la console, rendus par le gabarit commun (courriels-gabarit.ts, copie à l'octet près de
// clone/commun/courriels.ts, d'après la toile) dans le thème du compte. Les textes sont ceux du gabarit ; ici, les valeurs, les
// liens et le moment.

type Env = Record<string, string | undefined>;

/** Le fuseau des dates de la console, celui de l'écran Activité et appareils (TA.instant). */
const FUSEAU = "Europe/Zurich";

/** Le moment d'un e-mail de sécurité, comme la toile : « 1er décembre 2026 » et « 22:41 », à l'heure de Zurich. */
export function momentCourriel(d: Date = new Date()): { date: string; heure: string } {
  return { date: dateFr(d, FUSEAU), heure: heureFr(d, FUSEAU) };
}

/** Une page de l'espace client (APP_URL, sinon BETTER_AUTH_URL ; app.megga.ai sans elles), pour un bouton d'e-mail. */
export function lienEspace(chemin: string, env: Env = process.env): string {
  return `${origineEspace(env) ?? "https://app.megga.ai"}${chemin}`;
}

/** Activité et appareils, dans Sécurité (l'adresse des alertes d'avant). */
export const lienActivite = (env: Env = process.env) => lienEspace("/clone/securite/activite", env);

/** Rendre l'e-mail et le remettre à l'envoi (lib/courriel.ts) ; lève comme lui. */
export async function envoyerCourriel(a: string, donnees: DonneesCourriel, theme: ThemeCourriel = "clair", env: Env = process.env): Promise<void> {
  const r = rendreCourriel(donnees, { theme, destinataire: a });
  await envoyer({ a, sujet: r.sujet, texte: r.texte, html: r.html }, env);
}
