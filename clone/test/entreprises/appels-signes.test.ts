// Les appels signés par l'entreprise (plan 26.E, E3), prêts pour les routes d'E4 : vérifiés avec les secrets de leur portée, admis une
// seule fois, oubliés quand plus aucune enveloppe ne pourrait les rejouer.

import { describe, expect, it } from "vitest";
import { type Enveloppe, FENETRE_MS, signer } from "../../commun/enveloppe";
import { GARDE_VUS_MS } from "../../entreprises/src/entreprise/enveloppe";
import { admin, MINUTE } from "./outils";
import { DEBUT, type Servie, servie } from "./tours";

const octets = (t: string) => new TextEncoder().encode(t);
let suivant = 0;
async function avecCle(portee = "equipe") {
  const s = await servie();
  const { corps } = await admin(s.e, "emettre", { entreprise: s.id, sens: "recu", portee });
  return { s, secret: corps.secret as string, version: corps.version as number };
}
/** Un appel de l'entreprise, tel que la porte le remettrait. */
async function appel(s: Servie, secret: string, plus: Partial<Enveloppe> = {}, corps = "{}") {
  const e: Enveloppe = { v: 1, methode: "POST", chemin: "/v1/essai", cle: 1, destinataire: s.id, id: `appel-${String(++suivant).padStart(12, "0")}`, heure: DEBUT, portee: "equipe", canal: "", personne: "", ...plus };
  return { portee: "equipe", ...(await signer(e, octets(corps), secret)), corps: octets(corps), methode: "POST", chemin: "/v1/essai" };
}
const issue = async (s: Servie, a: Awaited<ReturnType<typeof appel>>, maintenant = DEBUT) => {
  const r = await s.i.essaiRecevoir(a, maintenant);
  return "refus" in r ? r.refus : "admis";
};

describe("un appel reçu", () => {
  it("passe une fois ; rejoué, il est refusé", async () => {
    const { s, secret } = await avecCle();
    const a = await appel(s, secret);
    expect([await issue(s, a), await issue(s, a), await issue(s, a, DEBUT + FENETRE_MS)]).toEqual(["admis", "deja_vu", "deja_vu"]);
    expect(await issue(s, await appel(s, secret))).toBe("admis");
  });

  it("rejoué deux fois ensemble, un seul passe", async () => {
    const { s, secret } = await avecCle();
    const a = await appel(s, secret);
    expect((await Promise.all([issue(s, a), issue(s, a)])).sort()).toEqual(["admis", "deja_vu"]);
  });

  it("suit une horloge en retard ou en avance jusqu'à la fenêtre, pas au-delà ; un refus ne se note pas", async () => {
    const { s, secret } = await avecCle();
    for (const [ecart, attendu] of [[-FENETRE_MS, "admis"], [FENETRE_MS, "admis"], [-FENETRE_MS - 1, "heure"], [FENETRE_MS + 1, "heure"]] as const) expect(await issue(s, await appel(s, secret, { heure: DEBUT + ecart })), String(ecart)).toBe(attendu);
    expect(await s.sql("SELECT COUNT(*) AS n FROM appels_vus")).toEqual([{ n: 2 }]);
  });

  it("refuse l'enveloppe d'une autre entreprise, d'une autre portée, d'une autre route, d'un autre corps", async () => {
    const { s, secret } = await avecCle();
    const autre = await avecCle();
    const a = await appel(s, secret);
    expect(await issue(s, await appel(autre.s, autre.secret))).toBe("signature");
    expect(await issue(s, await appel(s, secret, { destinataire: autre.s.id }))).toBe("destinataire");
    expect(await issue(s, await appel(s, secret, { portee: "site" }))).toBe("portee");
    expect(await issue(s, { ...a, portee: "site" })).toBe("cle");
    expect(await issue(s, { ...a, chemin: "/v1/autre" })).toBe("route");
    expect(await issue(s, { ...a, corps: octets('{"a":1}') })).toBe("signature");
    expect(await issue(s, a)).toBe("admis");
  });

  it("vaut sous les deux versions pendant une rotation, plus sous celle qui est retirée", async () => {
    const { s, secret } = await avecCle();
    const { corps } = await admin(s.e, "emettre", { entreprise: s.id, sens: "recu", portee: "equipe" });
    expect([await issue(s, await appel(s, secret)), await issue(s, await appel(s, corps.secret, { cle: 2 }))]).toEqual(["admis", "admis"]);
    await admin(s.e, "retirer", { entreprise: s.id, sens: "recu", portee: "equipe", version: 1 });
    expect([await issue(s, await appel(s, secret)), await issue(s, await appel(s, corps.secret, { cle: 2 }))]).toEqual(["cle", "admis"]);
  });
});

describe("la purge des appels vus", () => {
  it("un appel reçu en emporte un lot aussi, sans attendre l'alarme ; ce qui serait encore admis reste", async () => {
    const { s, secret } = await avecCle();
    const garde = DEBUT - GARDE_VUS_MS;
    await s.sql(`WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < 700) INSERT INTO appels_vus (id, le) SELECT 'ancien-appel-' || printf('%05d', i), ${garde - 1} FROM s`);
    await s.sql("INSERT INTO appels_vus (id, le) VALUES ('appel-tout-juste-garde', ?)", garde);
    const combien = async () => (await s.sql("SELECT COUNT(*) AS n FROM appels_vus"))[0].n;
    const a = await appel(s, secret);
    expect([await issue(s, a), await combien()]).toEqual(["admis", 202]);
    expect([await issue(s, await appel(s, secret)), await combien(), await issue(s, a)]).toEqual(["admis", 3, "deja_vu"]);
    expect((await s.sql("SELECT id FROM appels_vus WHERE id = 'appel-tout-juste-garde'")).length).toBe(1);
  });

  it("passe à chaque alarme, et n'oublie pas un appel daté en avance tant qu'il serait admis", async () => {
    const { s, secret } = await avecCle();
    const enAvance = await appel(s, secret, { heure: DEBUT + FENETRE_MS });
    const vieux = await appel(s, secret, { heure: DEBUT - FENETRE_MS });
    expect([await issue(s, enAvance), await issue(s, vieux)]).toEqual(["admis", "admis"]);
    // Le vieux ne serait plus admis ; celui en avance, si : dix minutes après son arrivée, il est encore là.
    await s.passer(2 * FENETRE_MS);
    expect([await s.sql("SELECT le FROM appels_vus"), await issue(s, enAvance, s.heure)]).toEqual([[{ le: DEBUT + FENETRE_MS }], "deja_vu"]);
    await s.passer(MINUTE + 1);
    expect(await s.sql("SELECT le FROM appels_vus")).toEqual([]);
    expect([GARDE_VUS_MS > FENETRE_MS, await issue(s, enAvance, s.heure)]).toEqual([true, "heure"]);
  });
});
