// Le catalogue des erreurs (lot 2 de solidité, commun/erreurs.ts) : la reprise de la passerelle suit ses statuts et son
// nombre de reprises ; les textes du titulaire restent ceux d'avant ; le statut d'une délégation se lit au même endroit.
// Puis les écarts relevés entre les deux voies extérieures, gardés tels quels et à trancher : ils ne changent qu'avec une
// décision, ce test le dira.

import { afterEach, describe, expect, it, vi } from "vitest";
import { ERREURS, REPRISES_MAX, STATUTS_DELEGATION, STATUTS_REJOUABLES, statutDelegation } from "../commun/erreurs";
import { appelerExterieur } from "../passerelle/src/exterieur";
import { appelerGoogle } from "../passerelle/src/google";

const EXTERIEUR = { ANTHROPIC_API_KEY: "cle-d-essai", ANTHROPIC_BASE_URL: "https://modeles.example", MODELE_LEGER: "leger", MODELE_STANDARD: "standard", MODELE_DIFFICILE: "difficile" };
const SECOND = { GOOGLE_API_KEY: "cle-d-essai", GOOGLE_BASE_URL: "https://second.example", MODELE_GOOGLE_LEGER: "leger", MODELE_GOOGLE_STANDARD: "standard", MODELE_GOOGLE_DIFFICILE: "difficile" };

/** Chaque requête reçoit `reponse()` (ou sa panne) : rend le nombre de requêtes parties. */
function reseau(reponse: () => Response | Error) {
  const parties = { n: 0 };
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    parties.n++;
    const r = reponse();
    if (r instanceof Error) throw r;
    return r;
  });
  return parties;
}
// Une attente demandée de zéro : la reprise part tout de suite (Retry-After pour la seconde voie, son équivalent en
// millisecondes pour le client de la première).
const statut = (s: number) => () => Response.json({ error: { message: "essai" } }, { status: s, headers: { "retry-after": "0", "retry-after-ms": "0" } });
const exterieur = () => appelerExterieur(EXTERIEUR, "leger", { stable: "s", variable: "" }, [{ role: "user", content: "Bonjour." }], [], "moyen", { essai: 5_000, total: 10_000 });
const second = () => appelerGoogle(SECOND, "leger", { stable: "s", variable: "" }, [{ role: "user", parts: [{ text: "Bonjour." }] }], []);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("le catalogue", () => {
  it("la seconde voie extérieure réessaie ses statuts, REPRISES_MAX fois, et aucun autre", async () => {
    expect([...STATUTS_REJOUABLES].sort()).toEqual([408, 429, 500, 502, 503, 504]);
    for (const s of [429, 408]) {
      const p = reseau(statut(s));
      expect(await second(), String(s)).toMatchObject({ arret: "erreur", facturationIncertaine: false });
      expect(p.n, String(s)).toBe(1 + REPRISES_MAX);
      vi.restoreAllMocks();
    }
    for (const s of [400, 401, 403, 404, 501]) {
      const p = reseau(statut(s));
      expect(await second(), String(s)).toMatchObject({ arret: "erreur" });
      expect(p.n, String(s)).toBe(1);
      vi.restoreAllMocks();
    }
  });

  it("la première voie extérieure : REPRISES_MAX reprises au plus sur un statut passager, aucune sur un refus", async () => {
    let p = reseau(statut(429));
    expect(await exterieur()).toMatchObject({ arret: "erreur" });
    expect(p.n).toBe(1 + REPRISES_MAX);
    vi.restoreAllMocks();
    p = reseau(statut(400));
    expect(await exterieur()).toMatchObject({ arret: "erreur" });
    expect(p.n).toBe(1);
  });

  it("les textes du titulaire sont ceux d'avant ; aucune erreur du moteur n'est réessayée, toutes sont remboursées", () => {
    expect(Object.fromEntries(Object.entries(ERREURS).filter(([, e]) => e.domaine === "moteur").map(([k, e]) => [k, e.titulaire]))).toEqual({
      tour_erreur: "Je n'ai pas pu terminer pour le moment.",
      tour_refus: "Je ne peux pas faire cela.",
      passerelle_panne: "Je n'ai pas pu terminer pour le moment.",
      tour_sans_fin: "Je n'ai pas pu terminer pour le moment.",
      plafond_jour: "J'ai atteint ma limite du jour.",
      coupe_megga: "Votre clone est en pause.",
    });
    for (const [k, e] of Object.entries(ERREURS)) {
      expect(e.rembourse, k).toBe(true);
      expect(e.rejouable, k).toBe(k === "statut_passager");
    }
    expect(ERREURS.tour_sans_fin.compteurs).toEqual(["passerelle_pannes", "passerelle_delais"]);
  });

  it("le statut d'une délégation : une action douteuse l'emporte ; seul « unknown » laisse des actions hors de la liste", () => {
    expect(statutDelegation({ douteux: true, coupure: "tours", echec: true, enAttente: true })).toBe("unknown");
    expect(statutDelegation({ douteux: false, coupure: "tours", echec: true, enAttente: true })).toBe("cut");
    expect(statutDelegation({ douteux: false, echec: true, enAttente: true })).toBe("failed");
    expect(statutDelegation({ douteux: false, enAttente: true })).toBe("waiting_approval");
    expect(statutDelegation({ douteux: false, enAttente: false })).toBe("done");
    expect(Object.entries(STATUTS_DELEGATION).filter(([, s]) => !s.actionsSures).map(([k]) => k)).toEqual(["unknown"]);
  });
});

describe("les écarts entre les deux voies extérieures, relevés et gardés (à trancher)", () => {
  it("un 409 : la première voie le réessaie (son client), la seconde non", async () => {
    let p = reseau(statut(409));
    await exterieur();
    expect(p.n).toBe(1 + REPRISES_MAX);
    vi.restoreAllMocks();
    p = reseau(statut(409));
    await second();
    expect(p.n).toBe(1);
  });

  it("une coupure du réseau : la première voie la réessaie et ne la dit pas facturée ; la seconde ne réessaie pas et la dit facturée", async () => {
    let p = reseau(() => new TypeError("coupure"));
    const a = await exterieur();
    expect(a).toMatchObject({ arret: "erreur" });
    expect(a.facturationIncertaine).toBeUndefined();
    expect(p.n).toBe(1 + REPRISES_MAX);
    vi.restoreAllMocks();
    p = reseau(() => new TypeError("coupure"));
    expect(await second()).toMatchObject({ arret: "erreur", facturationIncertaine: true });
    expect(p.n).toBe(1);
  });
});
