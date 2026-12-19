// Le délai d'un appel de modèle : les voies maison et extérieure de la passerelle ont une échéance (par essai, et pour tout
// l'appel), comme la voie du second fournisseur extérieur ; côté moteur, un tour qui ne revient pas finit par le chemin de
// la panne de modèle : la tâche est close, le crédit rendu, la file repart.

import { afterEach, describe, expect, it, vi } from "vitest";
import { appelerExterieur } from "../passerelle/src/exterieur";
import { appelerMaison } from "../passerelle/src/maison";
import { DELAI_TOUR } from "../src/titulaire/moteur";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { appel, dans, inscrire } from "./c3-outils";

type Json = Record<string, any>;

const MAISON = { MAISON_MODELE_PETIT: "petit", MAISON_MODELE_GRAND: "grand" };
const EXTERIEUR = { ANTHROPIC_API_KEY: "cle-d-essai", ANTHROPIC_BASE_URL: "https://modeles.example", MODELE_LEGER: "leger", MODELE_STANDARD: "standard", MODELE_DIFFICILE: "difficile" };
const fil = [{ role: "titulaire" as const, blocs: [{ type: "texte" as const, texte: "Bonjour." }] }];
/** Un réseau qui ne répond jamais : la requête ne finit que si son signal l'abandonne. Rend le nombre de requêtes parties. */
function reseauMuet() {
  const parties = { n: 0, sansSignal: 0 };
  vi.spyOn(globalThis, "fetch").mockImplementation(
    (_x: unknown, init?: RequestInit) =>
      new Promise((_, refuser) => {
        parties.n++;
        const s = init?.signal;
        if (!s) parties.sansSignal++;
        else if (s.aborted) refuser(s.reason);
        else s.addEventListener("abort", () => refuser(s.reason));
      }),
  );
  return parties;
}
/** Le résultat de p, ou « sans fin » s'il n'est pas rendu après ms. */
const borne = <T>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<"sans fin">((r) => setTimeout(() => r("sans fin"), ms))]);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("la passerelle borne ses appels de modèle", () => {
  it("voie maison, par la liaison : un modèle qui ne répond pas rend une erreur à l'échéance", async () => {
    const env = { ...MAISON, AI: { run: () => new Promise<unknown>(() => {}) } };
    const debut = Date.now();
    expect(await borne(appelerMaison(env, "simple", "s", fil, [], 60), 3000)).toMatchObject({ arret: "erreur", blocs: [] });
    expect(Date.now() - debut).toBeLessThan(2000);
  });

  it("voie maison, par son adresse : la requête porte un signal, et rend une erreur à l'échéance", async () => {
    const parties = reseauMuet();
    expect(await borne(appelerMaison({ ...MAISON, MAISON_URL: "https://maison.example/v1" }, "simple", "s", fil, [], 60), 3000)).toMatchObject({ arret: "erreur", blocs: [] });
    expect(parties).toEqual({ n: 1, sansSignal: 0 });
  });

  it("voie maison : une réponse arrivée avant l'échéance passe comme avant", async () => {
    const env = { ...MAISON, AI: { run: async () => ({ choices: [{ message: { content: "Bonjour." }, finish_reason: "stop" }] }) } };
    expect(await appelerMaison(env, "simple", "s", fil, [], 60)).toMatchObject({ arret: "fin", blocs: [{ type: "texte", texte: "Bonjour." }] });
  });

  it("voie extérieure : un fournisseur qui ne répond pas rend une erreur avant la fin du délai total, facturation incertaine", async () => {
    const parties = reseauMuet();
    const debut = Date.now();
    const s = await borne(appelerExterieur(EXTERIEUR, "leger", { stable: "s", variable: "" }, [{ role: "user", content: "Bonjour." }], [], "moyen", { essai: 60, total: 150 }), 5000);
    expect(s).toMatchObject({ arret: "erreur", blocs: [], facturationIncertaine: true });
    expect(Date.now() - debut).toBeLessThan(2000);
    // Chaque essai est parti avec un signal ; jamais plus d'essais que le client n'en fait (un appel, deux reprises).
    expect(parties.sansSignal).toBe(0);
    expect(parties.n).toBeGreaterThanOrEqual(1);
    expect(parties.n).toBeLessThanOrEqual(3);
  });
});

describe("le moteur borne un tour de modèle", () => {
  it("une passerelle qui ne répond pas : la tâche finit en échec, le crédit est rendu, la demande suivante passe", async () => {
    const { jeton, titulaire } = await inscrire("delai-tour@exemple.fr");
    const vrai = <T>(f: (m: VraiMagasin) => Promise<T>) => dans(titulaire, async (m) => f(m as unknown as VraiMagasin));
    const delai = DELAI_TOUR.ms;
    // La passerelle de l'instance, muette le temps de la première demande.
    const env = await vrai(async (m) => {
      const e = m.env;
      (m as unknown as { env: unknown }).env = new Proxy(e, { get: (o, k) => (k === "PASSERELLE" ? { generer: () => new Promise(() => {}) } : (o as unknown as Record<string | symbol, unknown>)[k]) });
      return e;
    });
    DELAI_TOUR.ms = 80;
    let r: { statut: number; corps: Json } | "sans fin";
    try {
      r = await borne(appel("/messages", jeton, { texte: "Bonjour." }), 5000);
    } finally {
      DELAI_TOUR.ms = delai;
      await vrai(async (m) => void ((m as unknown as { env: unknown }).env = env));
    }
    expect(r).not.toBe("sans fin");
    expect((r as { corps: Json }).corps.reponse).toBe("Je n'ai pas pu terminer pour le moment.");
    const etat = await vrai(async (m) => ({
      taches: m.sql("SELECT etat, credits FROM taches"),
      utilises: Number(m.sql<{ valeur: string }>("SELECT valeur FROM reglages WHERE cle = 'credits_utilises'")[0]?.valeur ?? 0),
      delais: m.sql<{ valeur: number }>("SELECT valeur FROM compteurs WHERE nom = 'passerelle_delais'")[0]?.valeur ?? 0,
      enCours: m.enCours ?? null,
    }));
    expect(etat).toEqual({ taches: [{ etat: "finie", credits: 0 }], utilises: 0, delais: 1, enCours: null });
    // La file repart : la demande suivante est servie.
    const suivante = await borne(appel("/messages", jeton, { texte: "Bonjour." }), 20000);
    expect(suivante).toMatchObject({ statut: 200 });
    expect((suivante as { corps: Json }).corps.reponse).not.toBe("Je n'ai pas pu terminer pour le moment.");
  });
});
