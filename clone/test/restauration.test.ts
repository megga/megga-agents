// Le retour d'une instance à un instant donné (plan F2, src/porte/restauration.ts) : fermé par défaut, à la clé
// d'administration, sur un titulaire de la liste d'essai déjà coupé ; l'instant dans la fenêtre et après la naissance.
// Le moteur local des Workers n'a pas de retour à un instant donné : ici, la route le dit (501) et rien n'est armé.
// Le retour lui-même se joue sur un clone d'essai en ligne (e2e/restauration.mjs, docs/clone-agent/28-restauration.md).

import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { FENETRE_MS, permise, RECENT_MS, restaurer } from "../src/porte/restauration";

const ADMIN = "admin-essai";
type Json = Record<string, any>;

async function appel(chemin: string, o: { jeton?: string; corps?: unknown } = {}) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: o.corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(o.jeton ? { authorization: `Bearer ${o.jeton}` } : {}) },
    body: o.corps === undefined ? undefined : JSON.stringify(o.corps),
  });
  return { statut: r.status, corps: (await r.json()) as Json };
}
const inscrire = async (courriel: string) =>
  (await appel("/inscription", { corps: { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } } })).corps;

/** L'environnement de la porte, la restauration en essai pour ces titulaires. */
const essai = (...ids: string[]) => ({ ...(env as unknown as Env), RESTAURATION: "essai", RESTAURATION_TITULAIRES: ids.join(", ") }) as Env;
/** Un titulaire né il y a une heure (l'annuaire seul : l'instant de naissance que lit la route). */
async function neIlYaUneHeure(courriel: string) {
  const a = await inscrire(courriel);
  await (env as unknown as Env).ANNUAIRE.prepare("UPDATE titulaires SET cree_le = cree_le - 3600000 WHERE id = ?").bind(a.titulaire).run();
  return a;
}
const SIGNET = "0000000a-0000000b-00000000-0123456789abcdef0123456789abcdef";

describe("le retour à un instant donné", () => {
  it("à la clé d'administration seule ; fermé par défaut, la route n'existe pas", async () => {
    const a = await inscrire("rest1@exemple.fr");
    for (const jeton of [undefined, "mauvais", "jeton-de-la-console-des-essais-32-caracteres-au-moins"])
      expect((await appel("/interne/admin/restaurer", { jeton, corps: { titulaire: a.titulaire, quand: Date.now() - 3600_000 } })).statut).toBe(401);
    const r = await appel("/interne/admin/restaurer", { jeton: ADMIN, corps: { titulaire: a.titulaire, quand: Date.now() - 3600_000 } });
    expect(r).toEqual({ statut: 404, corps: { erreur: "introuvable" } });
  });

  it("permise : en « essai » seulement, et pour les seuls titulaires de la liste", () => {
    const e = env as unknown as Env;
    expect(permise({ ...e, RESTAURATION: "fermee", RESTAURATION_TITULAIRES: "t_a" }, "t_a")).toBe(false);
    expect(permise({ ...e, RESTAURATION: "ouverte", RESTAURATION_TITULAIRES: "t_a" }, "t_a")).toBe(false);
    expect(permise({ ...e, RESTAURATION: "essai", RESTAURATION_TITULAIRES: "" }, "t_a")).toBe(false);
    expect(permise({ ...e, RESTAURATION: "essai", RESTAURATION_TITULAIRES: "t_ab" }, "t_a")).toBe(false);
    expect(permise({ ...e, RESTAURATION: "essai", RESTAURATION_TITULAIRES: "t_b , t_a" }, "t_a")).toBe(true);
  });

  it("refuse un instant hors de la fenêtre, avant la naissance, un signet mal formé, l'un et l'autre ou aucun", async () => {
    const a = await neIlYaUneHeure("rest2@exemple.fr");
    const e = essai(a.titulaire);
    const maintenant = Date.now();
    const cas: [Record<string, unknown>, number][] = [
      [{}, 400],
      [{ quand: maintenant - 600_000, signet: SIGNET }, 400],
      [{ quand: String(maintenant - 600_000) }, 400],
      [{ quand: maintenant - 600_000.5 }, 400],
      [{ quand: maintenant + 600_000 }, 400],
      [{ quand: maintenant - RECENT_MS + 1000 }, 400],
      [{ quand: maintenant - FENETRE_MS - 1000 }, 400],
      [{ quand: maintenant - 2 * 3600_000 }, 400],
      [{ signet: "pas-un-signet" }, 400],
      [{ signet: SIGNET.toUpperCase() }, 400],
      [{ signet: `${SIGNET}\n` }, 400],
    ];
    for (const [c, statut] of cas) expect((await restaurer(e, { titulaire: a.titulaire, ...c }, maintenant)).statut, JSON.stringify(c)).toBe(statut);
    expect((await restaurer(e, { titulaire: a.titulaire, quand: maintenant - 2 * 3600_000 }, maintenant)).corps.erreur).toBe("quand : avant la naissance du titulaire");
  });

  it("un titulaire de la liste mais inconnu ou effacé : introuvable ; un clone pas encore coupé : refusé", async () => {
    expect((await restaurer(essai("t_inconnu"), { titulaire: "t_inconnu", quand: Date.now() - 600_000 })).statut).toBe(404);
    const a = await neIlYaUneHeure("rest3@exemple.fr");
    const r = await restaurer(essai(a.titulaire), { titulaire: a.titulaire, quand: Date.now() - 600_000 });
    expect(r).toEqual({ statut: 409, corps: { erreur: "couper le clone d'abord (/interne/admin/couper)" } });
  });

  it("sur le moteur local : 501, rien n'est armé, le clone reste coupé et ses données intactes", async () => {
    const a = await neIlYaUneHeure("rest4@exemple.fr");
    await appel("/messages", { jeton: a.jeton, corps: { texte: "Mon associé s'appelle Marc Dupont." } });
    const avant = (await appel("/conversation?avant=9999999999999", { jeton: a.jeton })).corps;
    expect((await appel("/interne/admin/couper", { jeton: ADMIN, corps: { titulaire: a.titulaire } })).corps).toEqual({ coupe: true });
    const e = essai(a.titulaire);
    for (const c of [{ quand: Date.now() - 600_000 }, { signet: SIGNET }]) {
      const r = await restaurer(e, { titulaire: a.titulaire, ...c });
      expect(r).toEqual({ statut: 501, corps: { erreur: "retour à un instant donné indisponible sur ce moteur" } });
    }
    expect((await appel("/moi", { jeton: a.jeton })).corps).toMatchObject({ pause: true, coupe: true });
    expect((await appel("/conversation?avant=9999999999999", { jeton: a.jeton })).corps).toEqual(avant);
  });
});
