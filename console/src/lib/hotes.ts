import "server-only";
import { headers } from "next/headers";

// Les deux adresses de la console (décision de Julien du 22.11.2026, docs/clone-agent/11) : console.megga.ai est réservée à
// MEGGA (l'admin), et toute la partie client, l'espace des entreprises comme celui des clones, est sur app.megga.ai. C'est
// la même app derrière les deux : le Worker d'hébergement (hebergement/src/index.js) aiguille déjà les chemins, et ces
// fonctions envoient chacun vers la bonne adresse après la connexion. Sans APP_URL (en local, dans les essais), une seule
// adresse : rien ne change.

type Env = Record<string, string | undefined>;

function origine(url: string | undefined): string | null {
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
}

/** L'origine de l'admin (BETTER_AUTH_URL) et celle de l'espace client (APP_URL), quand elles sont posées. */
export function origines(env: Env = process.env): { console: string | null; app: string | null } {
  return { console: origine(env.BETTER_AUTH_URL), app: origine(env.APP_URL) };
}

/** L'origine de l'espace client, pour un lien à partager (le parrainage) : APP_URL, sinon BETTER_AUTH_URL ; null sans elles. */
export function origineEspace(env: Env = process.env): string | null {
  const o = origines(env);
  return o.app ?? o.console;
}

/** L'hôte de la requête, tel que le Worker d'hébergement l'a vu (x-forwarded-host). */
export function hoteDe(h: Headers): string | null {
  return h.get("x-forwarded-host") ?? h.get("host");
}

/** La requête arrive-t-elle sur l'espace client (app.megga.ai) ? Jamais vrai sans APP_URL. */
export function surApp(h: Headers, env: Env = process.env): boolean {
  const app = origines(env).app;
  return !!app && hoteDe(h) === new URL(app).host;
}

/** Une adresse de l'espace client : absolue vers app.megga.ai depuis une autre adresse, relative sinon. */
export function versApp(chemin: string, h: Headers, env: Env = process.env): string {
  const app = origines(env).app;
  return app && !surApp(h, env) ? `${app}${chemin}` : chemin;
}

/** Une adresse de l'admin : absolue vers console.megga.ai depuis app.megga.ai, relative sinon. */
export function versConsole(chemin: string, h: Headers, env: Env = process.env): string {
  const console = origines(env).console;
  return console && surApp(h, env) ? `${console}${chemin}` : chemin;
}

/** Les en-têtes de la requête en cours ; hors d'une requête (un essai qui appelle une page), aucun : une seule adresse. */
export async function entetes(): Promise<Headers> {
  try {
    return new Headers(await headers());
  } catch {
    return new Headers();
  }
}
