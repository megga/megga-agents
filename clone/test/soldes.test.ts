// Le solde estimé de Google : Google n'en rend aucun, il se calcule. L'historique de la dépense par jour de la trésorerie
// (400 jours au plus), les recharges saisies par l'équipe, et les deux routes d'administration de la porte. La trésorerie
// protège la facture : une partie de ces essais prouve que la réservation, le règlement et le plafond se comportent comme
// avant l'historique.
//
// Les caisses de la passerelle vivent dans un autre Worker, hors de portée des aides des essais : pour jouer plusieurs jours,
// la classe réelle est montée dans l'état d'une instance neuve, avec une horloge simulée. Les routes, elles, passent par la
// porte, la liaison de service et la vraie caisse de Google.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Tresorerie } from "../passerelle/src/tresorerie";
import { estimer, estUnJour, lireHistorique, lireRecharges, MONTANT_MAX, noterJour, RECHARGES_MAX, verifierRecharge } from "../passerelle/src/soldes";
import travail from "../src/index";
import { instanceDe } from "../src/porte/instances";

type Json = Record<string, any>;

const MICRO = 1_000_000;
const JOUR_MS = 86_400_000;
/** Tant que `actif`, l'écriture de la clé « historique » échoue (l'essai de la panne d'écriture). */
const pannePut = { actif: true };
const MIDI = Date.UTC(2026, 11, 13, 12); // le 13 décembre 2026, midi UTC : « aujourd'hui » des essais de la caisse
const jourDe = (decalage: number) => new Date(MIDI + decalage * JOUR_MS).toISOString().slice(0, 10);

type Caisse = {
  t: Tresorerie;
  ctx: DurableObjectState;
  /** Fixe l'heure : `decalage` jours avant (négatif) ou après le 13 décembre 2026, à `heure` heures UTC. */
  heure(decalage: number, heure?: number, minute?: number): void;
  historique(): Promise<unknown>;
};

/** La vraie classe de la trésorerie dans l'état d'une instance neuve (ses clés n'y croisent rien), l'horloge à la main. */
async function dansUneCaisse<T>(nom: string, f: (c: Caisse) => Promise<T>, fabrique: (ctx: DurableObjectState) => Tresorerie = (ctx) => new Tresorerie(ctx, env as never)): Promise<T> {
  const stub = await instanceDe(env, `t_soldes_${nom}`, "europe");
  return runInDurableObject(stub, async (_o, ctx) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const c: Caisse = {
        t: fabrique(ctx),
        ctx,
        heure: (decalage, h = 10, m = 0) => vi.setSystemTime(new Date(Date.UTC(2026, 11, 13) + decalage * JOUR_MS + (h * 60 + m) * 60_000)),
        historique: () => ctx.storage.get("historique"),
      };
      c.heure(0);
      return await f(c);
    } finally {
      vi.useRealTimers();
    }
  });
}

describe("l'historique de la dépense par jour", () => {
  it("chaque règlement note le total du jour ; la veille y reste, le jour neuf repart de zéro", async () => {
    await dansUneCaisse("jours", async (c) => {
      c.heure(-3);
      await c.t.regler(null, 1_000_000);
      await c.t.regler(null, 500_000);
      expect(await c.historique()).toEqual({ [jourDe(-3)]: 1_500_000 });

      // Le passage de jour : la caisse du jour repart de zéro, l'historique garde la veille, et la dépense de la veille
      // ne pèse en rien sur le plafond du jour neuf.
      c.heure(-2);
      expect(await c.t.etat()).toEqual({ depense: 0, reserve: 0 });
      expect(await c.historique()).toEqual({ [jourDe(-3)]: 1_500_000 });
      const id = await c.t.reserver(900_000, 1_000_000);
      expect(id).toBeTruthy();
      await c.t.regler(id, 400_000);
      expect(await c.t.etat()).toEqual({ depense: 400_000, reserve: 0 });
      expect(await c.historique()).toEqual({ [jourDe(-3)]: 1_500_000, [jourDe(-2)]: 400_000 });

      // Un jour sans dépense n'écrit rien ; le jour suivant, deux règlements dans la journée se cumulent.
      c.heure(-1);
      expect(await c.t.etat()).toEqual({ depense: 0, reserve: 0 });
      c.heure(0, 9);
      await c.t.regler(null, 250_000);
      c.heure(0, 18);
      await c.t.regler(null, 250_000);
      expect(await c.historique()).toEqual({ [jourDe(-3)]: 1_500_000, [jourDe(-2)]: 400_000, [jourDe(0)]: 500_000 });
    });
  });

  it("un coût non fini, négatif ou nul compte zéro : rien n'est noté, la dépense ne bouge pas", async () => {
    await dansUneCaisse("zero", async (c) => {
      for (const reel of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -5, 0]) expect(await c.t.regler(null, reel)).toBe(0);
      expect(await c.historique()).toBeUndefined();
      expect(await c.t.regler(null, 1.6)).toBe(2);
      expect(await c.historique()).toEqual({ [jourDe(0)]: 2 });
      expect(await c.t.regler(null, Number.NaN)).toBe(2);
      expect(await c.historique()).toEqual({ [jourDe(0)]: 2 });
    });
  });

  it("quatre cents jours au plus : le quatre cent unième fait partir le premier, le reste est intact", async () => {
    await dansUneCaisse("quatre-cents", async (c) => {
      for (let i = 0; i < 400; i++) {
        c.heure(-404 + i);
        await c.t.regler(null, 1_000 + i);
      }
      let h = (await c.historique()) as Record<string, number>;
      expect(Object.keys(h)).toHaveLength(400);
      expect(h[jourDe(-404)]).toBe(1_000);

      c.heure(-4);
      await c.t.regler(null, 1_400);
      h = (await c.historique()) as Record<string, number>;
      expect(Object.keys(h)).toHaveLength(400);
      expect(h[jourDe(-404)]).toBeUndefined();
      expect(h[jourDe(-403)]).toBe(2_001); // 1 001 de ce jour, plus les 1 000 du jour parti, reportés
      expect(h[jourDe(-4)]).toBe(1_400);

      for (let i = 1; i <= 4; i++) {
        c.heure(-4 + i);
        await c.t.regler(null, 2_000 + i);
      }
      h = (await c.historique()) as Record<string, number>;
      const jours = Object.keys(h).sort();
      expect(jours).toHaveLength(400);
      expect(jours[0]).toBe(jourDe(-399));
      expect(jours.at(-1)).toBe(jourDe(0));
      expect(h[jourDe(0)]).toBe(2_004);
      expect(h[jourDe(-399)]).toBe(6_015); // tout ce qui l'a précédé s'y est reporté, jour après jour
    });
  });

  it("un historique abîmé ne bloque aucun règlement, et se reconstruit", async () => {
    const cas: [string, unknown, Record<string, number>][] = [
      ["texte", "n'importe quoi", {}],
      ["liste", [1, 2, 3], {}],
      ["entrées illisibles", { "pas-un-jour": 5, "2026-12-01": -7, "2026-12-02": "12", "2026-12-03": Number.NaN, "2026-12-04": 9 }, { "2026-12-04": 9 }],
    ];
    for (const [nom, abime, garde] of cas) {
      await dansUneCaisse(`abime-${nom}`, async (c) => {
        await c.ctx.storage.put("historique", abime);
        expect(await c.t.regler(null, 700)).toBe(700);
        expect(await c.t.etat()).toEqual({ depense: 700, reserve: 0 });
        // Seul ce qui est un jour avec un nombre fini et positif survit, et le total du jour y est.
        expect(await c.historique()).toEqual({ ...garde, [jourDe(0)]: 700 });
      });
    }
  });

  it("une panne d'écriture de l'historique ne bloque aucun règlement ; le suivant la rattrape", async () => {
    await dansUneCaisse(
      "panne",
      async (c) => {
        expect(await c.t.regler(null, 300)).toBe(300);
        // La dépense est bien rangée, l'historique est resté en arrière.
        expect(await c.ctx.storage.get("compte")).toMatchObject({ jour: jourDe(0), depense: 300 });
        expect(await c.historique()).toBeUndefined();
        expect(await c.t.reserver(10, 1_000)).toBeTruthy();
        pannePut.actif = false;
        expect(await c.t.regler(null, 200)).toBe(500);
        expect(await c.historique()).toEqual({ [jourDe(0)]: 500 });
      },
      (ctx) => {
        // La même caisse, mais son stockage refuse d'écrire la clé « historique » tant que `pannePut` le veut.
        const t = new Tresorerie(ctx, env as never);
        const stockage = new Proxy(ctx.storage, {
          get: (o, k) => {
            if (k === "put") return (cle: unknown, valeur: unknown) => (pannePut.actif && cle === "historique" ? Promise.reject(new Error("panne")) : o.put(cle as string, valeur));
            const v = Reflect.get(o, k, o);
            return typeof v === "function" ? v.bind(o) : v;
          },
        });
        Object.defineProperty(t, "ctx", { value: new Proxy(ctx, { get: (o, k) => (k === "storage" ? stockage : Reflect.get(o, k, o)) }) });
        return t;
      },
    );
  });
});

describe("le plafond, les réservations et le règlement : comme avant l'historique", () => {
  it("le même scénario, valeur par valeur, qu'avec la trésorerie d'avant", async () => {
    await dansUneCaisse("comme-avant", async (c) => {
      const t = c.t;
      const P = 1_000_000;
      const ids = [await t.reserver(300_000, P), await t.reserver(300_000, P), await t.reserver(300_000, P)];
      expect(ids.every(Boolean)).toBe(true);
      expect(await t.reserver(300_000, P)).toBeNull();
      expect(await t.etat()).toEqual({ depense: 0, reserve: 900_000 });

      expect(await t.regler(ids[0], 100_000)).toBe(100_000);
      expect(await t.etat()).toEqual({ depense: 100_000, reserve: 600_000 });
      const id4 = await t.reserver(300_000, P);
      expect(id4).toBeTruthy();
      expect(await t.reserver(1, P)).toBeNull();

      expect(await t.regler(id4, 250_000)).toBe(350_000);
      expect(await t.etat()).toEqual({ depense: 350_000, reserve: 600_000 });
      expect(await t.reserver(50_000, P)).toBeTruthy();
      expect(await t.reserver(1, P)).toBeNull();

      // Un règlement sans réservation, ou d'une réservation inconnue, ajoute à la dépense sans toucher aux réservations.
      expect(await t.regler("inconnue", 10)).toBe(350_010);
      expect(await t.regler(null, 1.6)).toBe(350_012);
      expect(await t.etat()).toEqual({ depense: 350_012, reserve: 650_000 });
      // Un coût illisible compte zéro ; une estimation illisible ne réserve rien.
      expect(await t.regler(null, Number.NaN)).toBe(350_012);
      expect(await t.regler(null, -5)).toBe(350_012);
      expect(await t.reserver(Number.NaN, P)).toBeNull();
      expect(await t.reserver(-1, P)).toBeNull();
      expect(await t.reserver(1, Number.NaN)).toBeNull();

      // Une réservation oubliée expire au bout de vingt minutes ; la dépense reste.
      c.heure(0, 10, 19);
      expect((await t.etat()).reserve).toBe(650_000);
      c.heure(0, 10, 21);
      expect(await t.etat()).toEqual({ depense: 350_012, reserve: 0 });
      // Le jour neuf : la caisse repart de zéro.
      c.heure(1);
      expect(await t.etat()).toEqual({ depense: 0, reserve: 0 });
    });
  });

  it("l'historique ne compte jamais pour le plafond du jour : de lourdes journées passées ne ferment rien", async () => {
    await dansUneCaisse("plafond-histoire", async (c) => {
      await c.ctx.storage.put("historique", { [jourDe(-1)]: 9_000_000_000_000, [jourDe(-2)]: 9_000_000_000_000 });
      expect(await c.t.reserver(900_000, 1_000_000)).toBeTruthy();
      expect(await c.t.reserver(200_000, 1_000_000)).toBeNull();
    });
  });

  it("des règlements simultanés dans la vraie caisse : rien ne se perd, la réservation et le plafond tiennent", async () => {
    const caisse = env.TRESORERIE_ESSAI.get(env.TRESORERIE_ESSAI.idFromName("soldes-simultanes"));
    const ids = await Promise.all(Array.from({ length: 10 }, () => caisse.reserver(300_000, 1_000_000)));
    expect(ids.filter(Boolean)).toHaveLength(3);
    await Promise.all([...ids.filter(Boolean).map((id) => caisse.regler(id, 100_000)), ...Array.from({ length: 7 }, () => caisse.regler(null, 50_000))]);
    expect(await caisse.etat()).toEqual({ depense: 650_000, reserve: 0 });
    expect(await caisse.reserver(350_000, 1_000_000)).toBeTruthy();
    expect(await caisse.reserver(1, 1_000_000)).toBeNull();
  });
});

describe("le solde estimé", () => {
  it("sans recharge : rien à estimer", async () => {
    await dansUneCaisse("solde-zero", async (c) => {
      await c.t.regler(null, 5 * MICRO);
      expect(await c.t.solde()).toEqual({ id: "google", unite: "USD", restant: null, reference: null, estime: true, releve_le: new Date(MIDI - 2 * 3600_000).toISOString(), recharges: 0 });
    });
  });

  it("une recharge : son montant moins la dépense depuis son jour, le jour courant compris", async () => {
    await dansUneCaisse("solde-une", async (c) => {
      const r = await c.t.recharger({ montant: 100, date: jourDe(0) });
      expect(r).toMatchObject({ ok: true, solde: { restant: 100, reference: 100, recharges: 1, estime: true } });
      await c.t.regler(null, 2_500_000);
      expect(await c.t.solde()).toMatchObject({ restant: 97.5, reference: 100, recharges: 1 });
      c.heure(1);
      await c.t.regler(null, 1_250_000);
      expect(await c.t.solde()).toMatchObject({ restant: 96.25, reference: 100 });
    });
  });

  it("deux recharges : la dépense compte depuis la première ; la référence est le restant juste après la dernière", async () => {
    await dansUneCaisse("solde-deux", async (c) => {
      // Avant la première recharge : ne compte pas. Puis 4 $, 6 $ avant la seconde recharge, 3 $ le jour même et ensuite.
      for (const [decalage, dollars] of [[-12, 40], [-10, 4], [-5, 6], [0, 3]] as const) {
        c.heure(decalage);
        await c.t.regler(null, dollars * MICRO);
      }
      c.heure(0);
      expect(await c.t.recharger({ montant: 50, date: jourDe(0) })).toMatchObject({ ok: true, solde: { recharges: 1 } });
      const s = await c.t.recharger({ montant: 100, date: jourDe(-10) });
      expect(s).toMatchObject({ ok: true, solde: { recharges: 2 } });
      // 150 $ de recharges, 4 + 6 + 3 = 13 $ dépensés depuis le 3 décembre : 137 $ ; juste après la seconde : 150 - 10 = 140 $.
      expect(s.ok && s.solde).toMatchObject({ restant: 137, reference: 140 });
      expect(await c.t.solde()).toMatchObject({ restant: 137, reference: 140, recharges: 2 });
    });
  });

  it("une recharge saisie avec une date passée : la dépense des jours déjà écoulés se déduit", async () => {
    await dansUneCaisse("solde-passee", async (c) => {
      for (const [decalage, dollars] of [[-4, 9], [-3, 1], [-2, 2], [-1, 3], [0, 0.5]] as const) {
        c.heure(decalage);
        await c.t.regler(null, dollars * MICRO);
      }
      c.heure(0);
      expect(await c.t.solde()).toMatchObject({ restant: null, reference: null, recharges: 0 });
      // 80 $ rechargés le 10 décembre : 1 + 2 + 3 + 0,5 = 6,5 $ dépensés depuis, les 9 $ du 9 décembre ne comptent pas.
      const r = await c.t.recharger({ montant: 80, date: jourDe(-3) });
      expect(r).toMatchObject({ ok: true, solde: { restant: 73.5, reference: 80, recharges: 1 } });
    });
  });

  it("le restant ne passe jamais sous zéro ; la référence reste au moins égale au restant", async () => {
    await dansUneCaisse("solde-zero-fond", async (c) => {
      c.heure(-1);
      await c.t.recharger({ montant: 5, date: jourDe(-1) });
      await c.t.regler(null, 4 * MICRO);
      c.heure(0);
      await c.t.regler(null, 10 * MICRO);
      expect(await c.t.solde()).toMatchObject({ restant: 0, reference: 5 });
    });
  });

  it("le restant ne remonte pas quand la dépense ancienne sort des quatre cents jours", () => {
    const debut = Date.UTC(2026, 11, 14);
    const jourDu = (n: number) => new Date(debut + n * JOUR_MS).toISOString().slice(0, 10);
    const recharge = { montant: 100, date: jourDu(0), saisi_le: "t" };
    // 30 $ le premier jour, puis un millionième de dollar par jour pendant 420 jours : le premier jour sort de l'historique.
    let h: Record<string, number> = {};
    for (let n = 0; n <= 420; n++) h = noterJour(h, jourDu(n), n === 0 ? 30 * MICRO : 1) ?? h;
    expect(h[jourDu(0)]).toBeUndefined();
    expect(Object.keys(h)).toHaveLength(400);
    expect(estimer([recharge], h, "t")).toMatchObject({ restant: 69.99958, reference: 100 });
    // Chaque jour parti laisse sa dépense sur le premier jour gardé : la somme des jours gardés vaut celle de tous les jours notés.
    const notes = 30 * MICRO + 420;
    expect(Object.values(h).reduce((s, m) => s + m, 0)).toBe(notes);
  });

  it("les recharges se rangent comme on les saisit : l'ordre de saisie ne change pas le calcul", () => {
    const h = { [jourDe(-10)]: 4 * MICRO, [jourDe(-5)]: 6 * MICRO, [jourDe(0)]: 3 * MICRO };
    const a = { montant: 100, date: jourDe(-10), saisi_le: "x" };
    const b = { montant: 50, date: jourDe(0), saisi_le: "y" };
    const un = estimer([a, b], h, "t");
    const deux = estimer([b, a], h, "t");
    expect(un).toEqual(deux);
    expect(un).toMatchObject({ restant: 137, reference: 140 });
    // Au millionième près, sans reste de virgule flottante.
    expect(estimer([{ montant: 0.1, date: jourDe(0), saisi_le: "z" }], { [jourDe(0)]: 100_001 }, "t")).toMatchObject({ restant: 0, reference: 0.1 });
    expect(estimer([{ montant: 0.3, date: jourDe(0), saisi_le: "z" }], { [jourDe(0)]: 100_001 }, "t").restant).toBe(0.199999);
  });
});

describe("les recharges refusées", () => {
  const hier = jourDe(-1);
  const jour = jourDe(0);
  it("le montant : un nombre fini supérieur à zéro, de taille raisonnable", () => {
    for (const montant of [0, -1, -0.01, Number.NaN, Number.POSITIVE_INFINITY, "12", null, undefined, true, [], {}])
      expect(verifierRecharge({ montant, date: hier }, 0, jour, "t")).toEqual({ ok: false, erreur: "montant : un nombre supérieur à 0" });
    for (const montant of [0.009, 1e-7]) expect(verifierRecharge({ montant, date: hier }, 0, jour, "t")).toEqual({ ok: false, erreur: "montant : 0,01 au moins" });
    expect(verifierRecharge({ montant: MONTANT_MAX + 1, date: hier }, 0, jour, "t")).toEqual({ ok: false, erreur: "montant trop grand" });
    expect(verifierRecharge({ montant: MONTANT_MAX, date: hier }, 0, jour, "t")).toMatchObject({ ok: true });
    expect(verifierRecharge({ montant: 0.01, date: hier }, 0, jour, "t")).toMatchObject({ ok: true });
  });

  it("la date : un vrai jour AAAA-MM-JJ, pas dans le futur", () => {
    for (const date of ["demain", "2026-13-01", "2026-02-30", "2026/12/01", "26-12-01", "2026-1-5", "2026-12-13T10:00:00Z", " 2026-12-01", 20261201, null, undefined, {}])
      expect(verifierRecharge({ montant: 10, date }, 0, jour, "t")).toEqual({ ok: false, erreur: "date : AAAA-MM-JJ attendu" });
    expect(verifierRecharge({ montant: 10, date: jourDe(1) }, 0, jour, "t")).toEqual({ ok: false, erreur: "date : pas dans le futur" });
    expect(verifierRecharge({ montant: 10, date: "2099-01-01" }, 0, jour, "t")).toEqual({ ok: false, erreur: "date : pas dans le futur" });
    // Aujourd'hui et le passé jusqu'à quatre cents jours (comme la console), pas au-delà : « 0000-01-01 » n'est pas une date de recharge.
    for (const date of [jour, hier, jourDe(-400)]) expect(verifierRecharge({ montant: 10, date }, 0, jour, "t")).toMatchObject({ ok: true });
    for (const date of [jourDe(-401), "2020-01-01", "0000-01-01"]) expect(verifierRecharge({ montant: 10, date }, 0, jour, "t")).toEqual({ ok: false, erreur: "date : 400 jours au plus" });
    // Un 29 février d'année bissextile est un jour, celui d'une année qui ne l'est pas non.
    expect(estUnJour("2024-02-29")).toBe(true);
    expect(verifierRecharge({ montant: 10, date: "2026-02-29" }, 0, jour, "t")).toMatchObject({ ok: false });
  });

  it("jamais plus de 200 recharges", async () => {
    expect(verifierRecharge({ montant: 10, date: hier }, RECHARGES_MAX - 1, jour, "t")).toMatchObject({ ok: true });
    expect(verifierRecharge({ montant: 10, date: hier }, RECHARGES_MAX, jour, "t")).toEqual({ ok: false, erreur: "plus de 200 recharges" });
    await dansUneCaisse("deux-cents", async (c) => {
      for (let i = 0; i < RECHARGES_MAX; i++) expect(await c.t.recharger({ montant: 1 + i, date: hier })).toMatchObject({ ok: true, solde: { recharges: i + 1 } });
      expect(await c.t.recharger({ montant: 5, date: hier })).toEqual({ ok: false, erreur: "plus de 200 recharges" });
      expect(await c.t.solde()).toMatchObject({ recharges: RECHARGES_MAX });
    });
  });

  it("un refus n'écrit rien et ne change aucun nombre", async () => {
    await dansUneCaisse("refus-sans-trace", async (c) => {
      await c.t.recharger({ montant: 20, date: jourDe(-2) });
      const avant = await c.t.solde();
      for (const saisie of [{ montant: 0, date: jour }, { montant: 5, date: jourDe(1) }, { montant: 5, date: "hier" }, { montant: "5", date: jour }, { montant: 5, date: null }])
        expect(await c.t.recharger(saisie)).toMatchObject({ ok: false });
      expect(await c.t.solde()).toEqual(avant);
      expect(await c.ctx.storage.get("recharges")).toHaveLength(1);
    });
  });

  it("les recharges rangées abîmées ne cassent pas le solde : l'entrée illisible est écartée", () => {
    expect(lireRecharges("x")).toEqual([]);
    expect(lireRecharges([{ montant: 5, date: "2026-12-01", saisi_le: "a" }, { montant: -1, date: "2026-12-01", saisi_le: "a" }, { montant: 5, date: "demain", saisi_le: "a" }, null, 3])).toEqual([{ montant: 5, date: "2026-12-01", saisi_le: "a" }]);
    expect(lireHistorique(null)).toEqual({});
    expect(noterJour({ "2026-12-01": 10 }, "2026-12-01", 8)).toBeNull();
    expect(noterJour({ "2026-12-01": 10 }, "2026-12-01", 10)).toBeNull();
    expect(noterJour({ "2026-12-01": 10 }, "2026-12-01", 12)).toEqual({ "2026-12-01": 12 });
  });
});

// Les routes de la porte : la passerelle de ces essais est la vraie, et la caisse de Google celle de la passerelle.
const ADMIN = "admin-essai";
const CONSOLE = "jeton-de-la-console-des-essais-32-caracteres-au-moins";
async function appel(methode: "GET" | "POST", jeton: string | undefined, corps?: string) {
  const r = await SELF.fetch("https://clone.megga.ai/interne/admin/soldes/google" + (methode === "POST" ? "/recharges" : ""), {
    method: methode,
    headers: { ...(corps !== undefined ? { "content-type": "application/json" } : {}), ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps,
  });
  return { statut: r.status, corps: (await r.json()) as Json };
}
const lire = () => appel("GET", ADMIN);
const saisir = (c: unknown) => appel("POST", ADMIN, JSON.stringify(c));
const caisseGoogle = () => env.TRESORERIE_ESSAI.get(env.TRESORERIE_ESSAI.idFromName("google"));
const sorties = async () => [...((await (await env.FAUX.fetch("https://x/__journal")).json()) as unknown[]), ...((await (await env.GARDE.fetch("https://x/__journal")).json()) as unknown[])];

describe("les routes d'administration du solde de Google", () => {
  beforeEach(async () => {
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await env.GARDE.fetch("https://x/__journal", { method: "DELETE" });
  });

  it("à la clé d'administration seule : ni sans clé, ni avec une mauvaise, ni avec le jeton de la console des titulaires", async () => {
    for (const jeton of [undefined, "mauvais", CONSOLE]) {
      expect(await appel("GET", jeton)).toMatchObject({ statut: 401 });
      expect(await appel("POST", jeton, JSON.stringify({ montant: 10, date: jourDe(-1) }))).toMatchObject({ statut: 401 });
    }
    // Rien n'a été saisi par ces essais refusés.
    expect((await lire()).corps.recharges).toBe(0);
  });

  it("sans recharge : « pas encore estimable », le corps exact, l'heure du relevé en UTC", async () => {
    const r = await lire();
    expect(r.statut).toBe(200);
    expect(Object.keys(r.corps).sort()).toEqual(["estime", "id", "recharges", "reference", "releve_le", "restant", "unite"]);
    expect(r.corps).toMatchObject({ id: "google", unite: "USD", restant: null, reference: null, estime: true, recharges: 0 });
    expect(r.corps.releve_le).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(Math.abs(Date.parse(r.corps.releve_le) - Date.now())).toBeLessThan(60_000);
  });

  it("saisir une recharge : 201 avec le solde, et la lecture suivante le montre", async () => {
    const depenseDuJour = (await caisseGoogle().etat()).depense;
    const r = await saisir({ montant: 100, date: new Date().toISOString().slice(0, 10) });
    expect(r.statut).toBe(201);
    expect(Object.keys(r.corps).sort()).toEqual(["estime", "id", "recharges", "reference", "releve_le", "restant", "unite"]);
    expect(r.corps).toMatchObject({ id: "google", unite: "USD", reference: 100, estime: true, recharges: 1 });
    // Aujourd'hui : 100 $ moins ce que la caisse de Google a compté aujourd'hui (rien ne s'y ajoute pendant cet essai).
    expect(r.corps.restant).toBeCloseTo(100 - depenseDuJour / MICRO, 6);
    const lu = await lire();
    expect(lu.statut).toBe(200);
    expect({ ...lu.corps, releve_le: 0 }).toEqual({ ...r.corps, releve_le: 0 });
  });

  it("une dépense de Google, comptée par la passerelle, baisse le restant et laisse la référence", async () => {
    const avant = (await lire()).corps;
    await caisseGoogle().regler(null, 1_250_000);
    const apres = (await lire()).corps;
    expect(apres.restant).toBeCloseTo(avant.restant - 1.25, 6);
    expect(apres.reference).toBe(avant.reference);
  });

  it("une saisie refusée : un 400 lisible, rien n'est gardé", async () => {
    const jour = new Date().toISOString().slice(0, 10);
    const demain = new Date(Date.now() + JOUR_MS).toISOString().slice(0, 10);
    const avant = (await lire()).corps.recharges;
    const refus: [unknown, string][] = [
      [{ montant: 0, date: jour }, "montant : un nombre supérieur à 0"],
      [{ montant: -5, date: jour }, "montant : un nombre supérieur à 0"],
      [{ montant: "10", date: jour }, "montant : un nombre supérieur à 0"],
      [{ date: jour }, "montant : un nombre supérieur à 0"],
      [{}, "montant : un nombre supérieur à 0"],
      [{ montant: 10, date: demain }, "date : pas dans le futur"],
      [{ montant: 10, date: "hier" }, "date : AAAA-MM-JJ attendu"],
      [{ montant: 10, date: "2026-02-30" }, "date : AAAA-MM-JJ attendu"],
      [{ montant: 10 }, "date : AAAA-MM-JJ attendu"],
    ];
    for (const [saisie, message] of refus) expect(await saisir(saisie), JSON.stringify(saisie)).toEqual({ statut: 400, corps: { erreur: message } });
    // Hors d'un nombre fini (1e999 est lu comme l'infini), d'un JSON illisible, d'un corps qui n'est pas un objet.
    expect(await appel("POST", ADMIN, '{"montant":1e999,"date":"2026-01-01"}')).toEqual({ statut: 400, corps: { erreur: "montant : un nombre supérieur à 0" } });
    expect(await appel("POST", ADMIN, "{pas du json")).toEqual({ statut: 400, corps: { erreur: "JSON attendu" } });
    expect(await appel("POST", ADMIN, "[1,2]")).toEqual({ statut: 400, corps: { erreur: "JSON attendu" } });
    expect(await appel("POST", ADMIN, "")).toEqual({ statut: 400, corps: { erreur: "montant : un nombre supérieur à 0" } });
    expect((await lire()).corps.recharges).toBe(avant);
  });

  it("une passerelle qui ne l'a pas encore, ou qui ne répond pas : 503, sans détail", async () => {
    const avecPasserelle = (passerelle: unknown) => new Proxy(env, { get: (o, k) => (k === "PASSERELLE" ? passerelle : (o as unknown as Record<string | symbol, unknown>)[k]) }) as never;
    const demande = (methode: string, chemin: string, corps?: unknown) =>
      new Request(`https://clone.megga.ai${chemin}`, { method: methode, headers: { authorization: `Bearer ${ADMIN}` }, body: corps === undefined ? undefined : JSON.stringify(corps) });
    const absente = avecPasserelle({});
    const injoignable = avecPasserelle({ soldeGoogle: () => Promise.reject(new Error("secret interne")), rechargerGoogle: () => Promise.reject(new Error("secret interne")) });
    for (const e of [absente, injoignable]) {
      for (const r of [demande("GET", "/interne/admin/soldes/google"), demande("POST", "/interne/admin/soldes/google/recharges", { montant: 5, date: "2026-12-01" })]) {
        const rep = await travail.fetch(r, e);
        expect(rep.status).toBe(503);
        expect(await rep.json()).toEqual({ erreur: "indisponible" });
      }
    }
  });

  it("aucune clé n'est lue ni aucun appel parti : ni chez Google, ni ailleurs", async () => {
    await lire();
    await saisir({ montant: 7, date: new Date().toISOString().slice(0, 10) });
    await saisir({ montant: 0, date: "x" });
    await lire();
    expect(await sorties()).toEqual([]);
  });

  it("le sas de la route : 200 recharges au plus, la 201e est refusée", async () => {
    const jour = new Date().toISOString().slice(0, 10);
    let n = (await lire()).corps.recharges as number;
    // Par la liaison de service, plus vite que la route ; la dernière, par la route.
    for (; n < RECHARGES_MAX; n++) expect(await env.PASSERELLE.rechargerGoogle!({ montant: 1, date: jour })).toMatchObject({ ok: true, solde: { recharges: n + 1 } });
    expect(await saisir({ montant: 1, date: jour })).toEqual({ statut: 400, corps: { erreur: "plus de 200 recharges" } });
    expect((await lire()).corps.recharges).toBe(RECHARGES_MAX);
  });
});
