// L'effacement d'une entreprise (plan 26.E, section 6) : quatre étapes, chacune rejouable, aucune sans la précédente.

import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Env } from "../../entreprises/src/env";
import { DUREE_GARDE_MS } from "../../entreprises/src/porte/routage";
import { actesDe, admin, baseAutour, baseCassee, CONFIG, creee, enRoutage, environnement, etatDe, HEURE, instance, instancesAutour, instancesCassees } from "./outils";
import { CLES_OPERATEURS } from "./reglages";

const canal = (id: string) => env.ROUTAGE_ESSAI.prepare("INSERT INTO canaux (canal, identifiant, entreprise, cree_le) VALUES ('instagram', ?, ?, 0)").bind(id, id).run();
const entrees = async (id: string) => [(await enRoutage("SELECT 1 FROM canaux WHERE entreprise = ?", id)).length, (await enRoutage("SELECT 1 FROM cles WHERE entreprise = ?", id)).length];

/** Une entreprise ouverte, avec un canal et une clé ; coupée, si l'essai le demande. */
async function garnie(e: Env, coupee = true) {
  const id = await creee(e, { ouverte: true });
  await canal(id);
  await admin(e, "emettre", { entreprise: id, sens: "recu", portee: "site" });
  if (coupee) await admin(e, "couper", { entreprise: id });
  return id;
}

describe("effacer une entreprise", () => {
  it("sans la couper : refusé, rien ne part, aucun acte", async () => {
    const e = await environnement();
    const [ouverte, essai] = [await garnie(e, false), await creee(e)];
    for (const id of [ouverte, essai]) {
      const avant = [await etatDe(id), await actesDe(id), await entrees(id)];
      expect((await admin(e, "effacer", { entreprise: id, listes_videes: true })).statut).toBe(409);
      expect([await etatDe(id), await actesDe(id), await entrees(id)]).toEqual(avant);
    }
    expect((await admin(e, "effacer", { entreprise: "jamais-creee" })).statut).toBe(404);
    expect((await admin(e, "effacer", { entreprise: ouverte, listes_videes: "oui" })).statut).toBe(400);
  });

  it("étape par étape, chacune rejouée : la garde, l'instance vidée, les listes, puis la confirmation", async () => {
    const e = await environnement();
    const id = await garnie(e);
    const base = await actesDe(id);
    const effacer = (heure: number, plus = {}) => admin(e, "effacer", { entreprise: id, ...plus }, { heure });
    expect((await effacer(HEURE)).corps).toEqual({ entreprise: id, fini: false, etape: "garde", reste_ms: DUREE_GARDE_MS });
    expect(await entrees(id)).toEqual([0, 0]);
    expect((await effacer(HEURE + DUREE_GARDE_MS - 1, { listes_videes: true })).corps).toMatchObject({ etape: "garde", reste_ms: 1 });
    expect(await (await instance(e, id)).etat()).toEqual({ prete: true, coupee: true });
    expect(await actesDe(id)).toEqual([...base, "effacer op-1"]);
    expect((await admin(e, "effacements", undefined, { heure: HEURE + 1 })).corps.effacements).toContainEqual({ entreprise: id, zone: "europe", efface_le: HEURE, etape: "garde", reste_ms: DUREE_GARDE_MS - 1 });

    // Dite dès ce passage, la confirmation ne vaut pas : l'étape des listes n'était pas encore atteinte.
    expect((await effacer(HEURE + DUREE_GARDE_MS, { listes_videes: true })).corps).toEqual({ entreprise: id, fini: false, etape: "listes" });
    expect((await (await instance(e, id)).etat()).prete).toBe(false);
    expect((await effacer(HEURE + DUREE_GARDE_MS)).corps.etape).toBe("listes");
    expect((await admin(e, "empreintes", { entreprise: id })).statut).toBe(200);
    expect((await admin(e, "effacements")).corps.effacements.find((x: { entreprise: string }) => x.entreprise === id)).toEqual({ entreprise: id, zone: "europe", efface_le: HEURE, etape: "listes" });

    for (let n = 0; n < 2; n++)
      expect((await admin(e, "effacer", { entreprise: id, listes_videes: true }, { cle: CLES_OPERATEURS["op-2"], heure: HEURE + 2 * DUREE_GARDE_MS })).corps).toEqual({ entreprise: id, fini: true, etape: null });
    expect(await etatDe(id)).toEqual({ etat: "efface", avant: null, efface_etape: null });
    expect(await actesDe(id)).toEqual([...base, "effacer op-1", "effacer_instance op-1", "empreintes op-1", "effacer_listes op-2"]);
    expect((await admin(e, "effacements")).corps.effacements.map((x: { entreprise: string }) => x.entreprise)).not.toContain(id);
    // Son identifiant ne ressert pas.
    expect((await admin(e, "creer", { entreprise: id, zone: "europe", config: CONFIG })).statut).toBe(409);
  });

  it("cassé à chaque étape, puis rejoué, il finit avec un acte par étape", async () => {
    const e = await environnement();
    const id = await garnie(e);
    const base = await actesDe(id);
    const effacer = async (plus: Partial<Env>, heure: number, listes_videes = false) => (await admin({ ...e, ...plus }, "effacer", { entreprise: id, listes_videes }, { heure })).statut;
    const plusTard = HEURE + DUREE_GARDE_MS;
    expect(await effacer({ ROUTAGE: baseCassee("SET etat = 'efface'") }, HEURE)).toBe(503);
    expect((await etatDe(id)).etat).toBe("coupe");
    expect(await entrees(id)).toEqual([1, 1]);
    expect(await effacer({ ROUTAGE: baseCassee("SET etat = 'efface'", "apres") }, HEURE)).toBe(503);
    expect((await etatDe(id)).efface_etape).toBe("garde");
    expect(await effacer({ ENTREPRISES: instancesCassees("effacer") }, plusTard)).toBe(503);
    expect((await etatDe(id)).efface_etape).toBe("instance");
    expect(await effacer({ ENTREPRISES: instancesCassees("effacer", "apres") }, plusTard)).toBe(503);
    expect(await effacer({ ROUTAGE: baseCassee("SET efface_etape = 'listes'") }, plusTard)).toBe(503);
    expect((await etatDe(id)).efface_etape).toBe("instance");
    expect(await effacer({}, plusTard)).toBe(200);
    expect(await effacer({ ROUTAGE: baseCassee("SET efface_etape = NULL") }, plusTard, true)).toBe(503);
    expect((await etatDe(id)).efface_etape).toBe("listes");
    expect(await effacer({}, plusTard, true)).toBe(200);
    expect(await actesDe(id)).toEqual([...base, "effacer op-1", "effacer_instance op-1", "effacer_listes op-1"]);
  });

  it("une relance croisée l'emporte sur l'effacement : rien ne part", async () => {
    const e = await environnement();
    const id = await garnie(e);
    const croisees = instancesAutour("couper", async (f) => { const r = await f(); await admin(e, "relancer", { entreprise: id }); return r; });
    expect((await admin({ ...e, ENTREPRISES: croisees }, "effacer", { entreprise: id })).statut).toBe(409);
    expect((await etatDe(id)).etat).toBe("ouvert");
    expect(await entrees(id)).toEqual([1, 1]);
    expect((await (await instance(e, id)).etat()).coupee).toBe(false);
    // La relance passée avant la marque de l'effacement : l'instance ne reste pas coupée d'une entreprise ouverte.
    const autre = await garnie(e);
    const avant = instancesAutour("couper", async (f) => (await admin(e, "relancer", { entreprise: autre }), f()));
    expect((await admin({ ...e, ENTREPRISES: avant }, "effacer", { entreprise: autre })).statut).toBe(409);
    expect((await (await instance(e, autre)).etat()).coupee).toBe(false);
  });

  it("une relance ou une création croisée ne laisse jamais active l'instance d'une entreprise effacée", async () => {
    const e = await environnement();
    const a = await garnie(e);
    const pendant = baseAutour("SET etat = avant", async (f) => (await admin(e, "effacer", { entreprise: a }), f()));
    expect(await admin({ ...e, ROUTAGE: pendant }, "relancer", { entreprise: a })).toEqual({ statut: 409, corps: { erreur: "entreprise effacée" } });
    expect((await (await instance(e, a)).etat()).coupee).toBe(true);
    // L'instance naît après la coupure et l'effacement. Pendant la garde, elle reste coupée ; vidée dans une vie d'avant (son
    // vidage est neutralisé : une instance neuve a les mêmes tables vides), elle repart vide, même si la création se casse.
    const autreVie = () => ({ ...e, ENTREPRISES: instancesAutour("effacer", async () => ({ efface: true })) });
    for (const [id, videe, casse] of [["croisee-garde", false, false], ["croisee-vide", true, false], ["croisee-cassee", true, true]] as const) {
      const corps = { entreprise: id, zone: "europe", config: CONFIG };
      const autour = instancesAutour("creer", async (f) => {
        await admin(e, "couper", { entreprise: id });
        await admin(e, "effacer", { entreprise: id });
        if (videe) expect((await admin(autreVie(), "effacer", { entreprise: id }, { heure: HEURE + DUREE_GARDE_MS })).corps.etape).toBe("listes");
        const r = await f();
        expect(r).toEqual({ prete: true });
        if (casse) throw new Error("perdue");
        return r;
      });
      expect((await admin({ ...e, ENTREPRISES: autour }, "creer", corps)).statut).toBe(casse ? 503 : 409);
      expect(await (await instance(e, id)).etat()).toEqual({ prete: id !== "croisee-vide", coupee: true });
      if (casse) {
        expect((await admin(e, "effacer", { entreprise: id, listes_videes: true }, { heure: HEURE + 2 * DUREE_GARDE_MS })).corps.fini).toBe(true);
        expect((await (await instance(e, id)).etat()).prete).toBe(false);
      }
    }
  });

  it("une création jamais finie s'efface aussi, une fois coupée", async () => {
    const e = await environnement();
    const id = "jamais-finie";
    await admin({ ...e, ENTREPRISES: instancesCassees("creer") }, "creer", { entreprise: id, zone: "europe", config: CONFIG });
    await admin(e, "couper", { entreprise: id });
    expect((await admin(e, "effacer", { entreprise: id })).corps.etape).toBe("garde");
    expect((await admin(e, "effacer", { entreprise: id }, { heure: HEURE + DUREE_GARDE_MS })).corps.etape).toBe("listes");
  });
});
