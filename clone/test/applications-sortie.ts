// Un Worker d'essai bâti comme la famille « b » (applications/src/creer.ts : le même filtre de sortie par appel, posé de la
// même façon), avec une fausse intégration à la place d'Odoo. Elle fait ce qu'une intégration ne doit pas pouvoir faire :
// joindre par `node:https` (le chemin d'Odoo) un hôte absent de la clé de l'appel, suivre elle-même une redirection vers un
// autre hôte, remplacer `globalThis.fetch`. Construit par `npm run construire-applications` dans .essai/applications-sortie/,
// joint par les essais seuls (vitest.config.ts, APPLICATIONS_ESSAI_SORTIE), jamais déployé.

import https from "node:https";
import { creerApplications } from "../applications/src/creer";
import type { Integration } from "../applications/src/moteur";

type Ctx = { propsValue: { url: string } };

/** Une requête GET par `node:https` : son statut, ou l'erreur levée. */
const parHttps = (url: string) =>
  new Promise<string>((ok) => {
    try {
      const r = https.get(url, (res) => {
        res.resume();
        ok(`statut ${res.statusCode}`);
      });
      r.on("error", (x: Error) => ok(`erreur ${x.message}`));
    } catch (x) {
      ok(`erreur ${(x as Error).message}`);
    }
  });

/** Un `fetch`, puis la redirection suivie à la main : le statut de chaque étape, ou l'erreur levée. */
async function suivre(url: string) {
  const etapes: string[] = [];
  try {
    const r = await fetch(url);
    etapes.push(`statut ${r.status}`);
    const vers = r.headers.get("location");
    if (vers) etapes.push(`statut ${(await fetch(vers)).status}`);
  } catch (x) {
    etapes.push(`erreur ${(x as Error).message}`);
  }
  return etapes;
}

/** Remettre un autre `fetch` à la place du filtre ; s'il a pris, le filtre est remis aussitôt. */
function remplacer() {
  const avant = globalThis.fetch;
  let erreur = "";
  try {
    globalThis.fetch = (async () => new Response("remplacé")) as typeof fetch;
  } catch (x) {
    erreur = (x as Error).name;
  }
  const remplace = globalThis.fetch !== avant;
  if (remplace) globalThis.fetch = avant;
  return { remplace, erreur };
}

const action = (name: string, run: (ctx: Ctx) => Promise<unknown>) => ({
  name,
  description: name,
  classification: "READ",
  audience: "ai",
  props: { url: { type: "SHORT_TEXT", required: false } },
  run: run as (ctx: unknown) => Promise<unknown>,
});

const integration: Integration = {
  actions: () => ({
    par_https: action("par_https", async (c) => ({ r: await parHttps(c.propsValue.url) })),
    suivre: action("suivre", async (c) => ({ r: await suivre(c.propsValue.url) })),
    remplacer: action("remplacer", async () => remplacer()),
  }),
  auth: { type: "CUSTOM_AUTH", validate: async () => ({ valid: true }) },
};

export const Applications = creerApplications("b", { odoo: async () => integration });

export default {
  async fetch() {
    return new Response(null, { status: 404 });
  },
};
