import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { suivreEnvois } from "@/app/clone/(logiciel)/a-valider/suivi";
import { EVENEMENT_SESSION_EXPIREE } from "@/lib/preuve";

// Le suivi de l'envoi des photos : son rythme, ce qui l'espace, ce qui l'arrête. La console et le temps sont simulés.

const enRoute = (faites: number) => () => Response.json({ envoi: { etat: "en_route", faites, total: 3 } });
const refus = (status: number) => () => Response.json({}, { status });
let reponses: (() => Response)[] = [];
let lues: number[] = [];
let page: { hidden: boolean };
beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  reponses = [];
  lues = [];
  page = { hidden: false };
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("fetch", async () => {
    lues.push(Date.now());
    const r = reponses.length > 1 ? reponses.shift()! : reponses[0];
    return r();
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const suivre = () => {
  const avance = vi.fn();
  const fini = vi.fn(async () => {});
  return { avance, fini, arreter: suivreEnvois([7], { avance, fini }) };
};

describe("le suivi de l'envoi des photos", () => {
  it("lit toutes les trois secondes tant que l'envoi avance", async () => {
    reponses = [enRoute(1), enRoute(2)];
    const s = suivre();
    await vi.advanceTimersByTimeAsync(9000);
    expect(lues).toEqual([3000, 6000, 9000]);
    expect(s.avance.mock.calls.map(([, e]) => e.faites)).toEqual([1, 2, 2]);
    s.arreter();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lues).toHaveLength(3);
  });

  it("s'espace après chaque échec, trente secondes au plus, et reprend son rythme au premier succès", async () => {
    reponses = [refus(503), refus(429), refus(503), refus(503), refus(503), enRoute(1)];
    suivre();
    await vi.advanceTimersByTimeAsync(108_000);
    expect(lues).toEqual([3000, 9000, 21_000, 45_000, 75_000, 105_000, 108_000]);
  });

  it("s'arrête pour de bon sur une session expirée, et le dit", async () => {
    const dit = vi.fn();
    window.addEventListener(EVENEMENT_SESSION_EXPIREE, dit);
    reponses = [refus(401)];
    suivre();
    await vi.advanceTimersByTimeAsync(300_000);
    expect([lues, dit.mock.calls.length]).toEqual([[3000], 1]);
  });

  it("un envoi terminé, ou une carte partie, se dit ; rien n'est lu dans un onglet caché", async () => {
    page.hidden = true;
    reponses = [() => Response.json({ envoi: { etat: "ajoutees", faites: 3, total: 3 } }), refus(404)];
    const s = suivre();
    await vi.advanceTimersByTimeAsync(9000);
    expect(lues).toEqual([]);
    page.hidden = false;
    await vi.advanceTimersByTimeAsync(9000);
    expect(s.fini.mock.calls).toEqual([[7, { etat: "ajoutees", faites: 3, total: 3 }], [7, null]]);
  });
});
