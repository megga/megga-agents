// Les adaptateurs d'une clé (lot A6 du plan 29, choix de Julien du 15.12.2026) : une intégration publiée telle quelle, dont la
// clé n'a pas la forme que la voie à clé sait recevoir. Workable : la piece (@activepieces/piece-workable 0.3.5) prend un
// jeton seul (SECRET_TEXT), et tire l'hôte de chaque action d'un champ d'action, `account_subdomain`, ou du premier compte
// que le jeton voit. Une clé SECRET_TEXT n'a qu'un champ (commun/applications.ts, tableCle) : l'adresse du compte n'y tient
// pas, et sans elle le filtre de sortie ne connaît pas l'hôte de l'appel. La clé est donc donnée en CUSTOM_AUTH, à deux
// champs, l'adresse entière (« https://acme.workable.com », hoteDe, comme Freshservice) et le jeton, et rendue ici à la piece
// comme elle l'attend : le jeton seul, et le sous-domaine de l'adresse posé dans `account_subdomain`, champ exclu de toutes
// les actions offertes (champsExclus) : le modèle ne choisit jamais le compte.

import { adresseSure } from "../../commun/applications";
import type { Integration } from "./moteur";
import { compteWorkable, jetonGhost } from "./sondes";

type Contexte = { auth?: unknown; propsValue?: Record<string, unknown> } & Record<string, unknown>;

/** Les champs de la clé telle que le moteur la passe (src/moteur.ts, valeurAuth : { type: "CUSTOM_AUTH", props }). */
const champsDe = (auth: unknown): Record<string, unknown> => {
  const p = auth && typeof auth === "object" ? (auth as { props?: unknown }).props : undefined;
  return p && typeof p === "object" && !Array.isArray(p) ? (p as Record<string, unknown>) : {};
};

/**
 * Workable, sa clé en CUSTOM_AUTH (account_url, access_token) : chaque action reçoit le jeton en SECRET_TEXT et
 * `account_subdomain` tiré de l'adresse, à la place de toute valeur reçue. Une adresse hors de « <sous-domaine>.workable.com »
 * fait échouer l'action avant tout appel. La vérification est la nôtre (src/sondes.ts, sondeWorkable), posée par avecSonde
 * sur la connexion CUSTOM_AUTH rendue ici ; celle de la piece, qui ne lit pas le compte de l'adresse, n'est plus offerte.
 */
export function cleWorkable(i: Integration): Integration {
  const rendre = (ctx: Contexte): Contexte => {
    const c = champsDe(ctx.auth);
    const compte = compteWorkable(c.account_url);
    if (compte === undefined) throw new Error("Workable account address refused");
    const jeton = typeof c.access_token === "string" ? c.access_token : "";
    return { ...ctx, auth: { type: "SECRET_TEXT", secret_text: jeton }, propsValue: { ...(ctx.propsValue ?? {}), account_subdomain: compte } };
  };
  return {
    actions: () =>
      Object.fromEntries(Object.entries(i.actions()).map(([k, a]) => [k, { ...a, run: (ctx: unknown) => a.run(rendre((ctx ?? {}) as Contexte)) }])),
    auth: [{ type: "CUSTOM_AUTH" }],
  };
}

/**
 * Ghost (lot A7 du plan 29), sa clé en CUSTOM_AUTH à trois champs (site_url, admin_key_id, admin_key_secret) : la piece
 * (@activepieces/piece-ghostcms 0.4.5) prend l'adresse et la clé d'administration en un seul champ, « identifiant:secret »,
 * que les formes des clés refusent (le « : »). Chaque action reçoit les deux recollés, et l'adresse sûre (adresseSure). Une
 * adresse qui n'est pas sûre, ou un identifiant ou un secret hors de leur forme, font échouer l'action avant tout appel. La
 * vérification est la nôtre (src/sondes.ts, sondeGhost), posée par avecSonde sur la connexion CUSTOM_AUTH rendue ici.
 * Le jeton signé de chaque requête (cinq minutes) n'est pas une valeur de la clé, que le masque du moteur cherche : un
 * éditeur qui recopie l'en-tête reçu dans son erreur le rendrait tel quel. L'erreur d'une action en sort sans aucun jeton
 * de la forme d'un JWT (sansJeton).
 */
export function cleGhost(i: Integration): Integration {
  const rendre = (ctx: Contexte): Contexte => {
    const c = champsDe(ctx.auth);
    const base = adresseSure(c.site_url);
    const id = typeof c.admin_key_id === "string" ? c.admin_key_id : "";
    const secret = typeof c.admin_key_secret === "string" ? c.admin_key_secret : "";
    if (base === null || jetonGhost(id, secret) === null) throw new Error("Ghost key refused");
    return { ...ctx, auth: { type: "CUSTOM_AUTH", props: { baseUrl: base, apiKey: `${id}:${secret}` } } };
  };
  return {
    actions: () =>
      Object.fromEntries(
        Object.entries(i.actions()).map(([k, a]) => [
          k,
          {
            ...a,
            run: async (ctx: unknown) => {
              try {
                return await a.run(rendre((ctx ?? {}) as Contexte));
              } catch (e) {
                if (e instanceof Error) e.message = sansJeton(e.message);
                throw e;
              }
            },
          },
        ]),
      ),
    auth: [{ type: "CUSTOM_AUTH" }],
  };
}

/** Un jeton de la forme d'un JWT : un en-tête JSON en base64url (« eyJ »), un contenu et une signature. */
const JETON = /eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
/** Un texte sans aucun jeton de la forme d'un JWT : chacun devient « [clé] ». */
export const sansJeton = (t: string): string => t.replace(JETON, "[clé]");
