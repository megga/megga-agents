// L'adaptateur d'une clé (lot A6 du plan 29, choix de Julien du 15.12.2026) : une intégration publiée telle quelle, dont la
// clé n'a pas la forme que la voie à clé sait recevoir. Workable : la piece (@activepieces/piece-workable 0.3.5) prend un
// jeton seul (SECRET_TEXT), et tire l'hôte de chaque action d'un champ d'action, `account_subdomain`, ou du premier compte
// que le jeton voit. Une clé SECRET_TEXT n'a qu'un champ (commun/applications.ts, tableCle) : l'adresse du compte n'y tient
// pas, et sans elle le filtre de sortie ne connaît pas l'hôte de l'appel. La clé est donc donnée en CUSTOM_AUTH, à deux
// champs, l'adresse entière (« https://acme.workable.com », hoteDe, comme Freshservice) et le jeton, et rendue ici à la piece
// comme elle l'attend : le jeton seul, et le sous-domaine de l'adresse posé dans `account_subdomain`, champ exclu de toutes
// les actions offertes (champsExclus) : le modèle ne choisit jamais le compte.

import type { Integration } from "./moteur";
import { compteWorkable } from "./sondes";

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
