// La console de MEGGA côté Clones (lot C1.6) : des totaux et la fiche d'un titulaire, en nombres seulement, à la clé
// d'administration seule ; couper un clone (le titulaire ne peut pas le relancer, il est prévenu), puis le relancer.

import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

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
const inscrire = async (courriel: string, pays = "FR") =>
  (await appel("/inscription", { corps: { courriel, prenom: "Camille", pays, consentements: { traitement: true, comptes: true } } })).corps;

describe("la console de MEGGA côté Clones", () => {
  it("à la clé d'administration seule : ni sans clé, ni avec le jeton de la console des titulaires", async () => {
    for (const jeton of [undefined, "mauvais", "jeton-de-la-console-des-essais-32-caracteres-au-moins"]) {
      expect((await appel("/interne/admin/totaux", { jeton })).statut).toBe(401);
      expect((await appel("/interne/admin/couper", { jeton, corps: { titulaire: "t_x" } })).statut).toBe(401);
    }
  });

  it("les totaux : par zone, pays et offre ; inscrits et actifs du jour ; jamais un identifiant ni un nom", async () => {
    const a = await inscrire("adm1@exemple.fr", "FR");
    await inscrire("adm2@exemple.de", "DE");
    await appel("/moi", { jeton: a.jeton }); // une visite : actif du jour
    const t = (await appel("/interne/admin/totaux", { jeton: ADMIN })).corps;
    expect(t).toMatchObject({ titulaires: 2, inscrits_jour: 2, inscrits_7j: 2, actifs_jour: 1, actifs_7j: 1, coupes: 0, par_zone: { europe: 2 }, par_pays: { FR: 1, DE: 1 }, par_offre: { free: 2 } });
    expect(JSON.stringify(t)).not.toMatch(/t_|Camille|@/);
  });

  it("la fiche : par identifiant opaque, des nombres et l'état ; jamais le portrait ni le journal", async () => {
    const a = await inscrire("adm3@exemple.fr");
    await appel("/messages", { jeton: a.jeton, corps: { texte: "Mon associé s'appelle Marc Dupont." } });
    const f = (await appel(`/interne/admin/titulaire?id=${a.titulaire}`, { jeton: ADMIN })).corps;
    expect(f).toMatchObject({ titulaire: a.titulaire, zone: "europe", pays: "FR", offre: "free", coupe: false });
    expect(f.releve.offre).toBe("free");
    expect(JSON.stringify(f)).not.toMatch(/Marc|Dupont|Camille|@|associé/);
    expect((await appel("/interne/admin/titulaire?id=t_inconnu", { jeton: ADMIN })).statut).toBe(404);
  });

  it("couper : le clone passe en pause, le titulaire est prévenu et ne peut pas le relancer ; MEGGA le relance", async () => {
    const a = await inscrire("adm4@exemple.fr");
    expect((await appel("/interne/admin/couper", { jeton: ADMIN, corps: { titulaire: a.titulaire } })).corps).toEqual({ coupe: true });
    expect((await appel("/moi", { jeton: a.jeton })).corps).toMatchObject({ pause: true, coupe: true });
    const relance = await appel("/pause", { jeton: a.jeton, corps: { pause: false } });
    expect(relance.statut).toBe(400);
    expect((await appel("/moi", { jeton: a.jeton })).corps.pause).toBe(true);
    expect(((await appel("/notifications", { jeton: a.jeton })).corps as unknown as Json[]).map((n) => n.texte)).toContain("MEGGA a mis votre clone en pause.");
    expect((await appel("/interne/admin/totaux", { jeton: ADMIN })).corps.coupes).toBeGreaterThanOrEqual(1);

    expect((await appel("/interne/admin/relancer", { jeton: ADMIN, corps: { titulaire: a.titulaire } })).corps).toEqual({ coupe: false });
    expect((await appel("/moi", { jeton: a.jeton })).corps).toMatchObject({ pause: false, coupe: false });
    expect(((await appel("/notifications", { jeton: a.jeton })).corps as unknown as Json[]).map((n) => n.texte)).toContain("MEGGA a relancé votre clone.");
    expect((await appel("/interne/admin/couper", { jeton: ADMIN, corps: { titulaire: "t_inconnu" } })).statut).toBe(404);
  });
});
