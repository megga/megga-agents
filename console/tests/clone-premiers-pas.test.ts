import { describe, expect, it } from "vitest";
import {
  AVATAR,
  avatarValide,
  cleAvatar,
  cleReponses,
  DUREE_MS,
  etapeDe,
  lireReponses,
  noterPassee,
  oublierPremiersPas,
  perimees,
  precedente,
  purgerPerimees,
  question,
  suivante,
  vides,
} from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";

// L'onboarding du clone (lot 6) : les réponses gardées dans le navigateur, relues sans confiance, et le passage d'un écran à
// l'autre.

describe("les réponses gardées", () => {
  it("partent de zéro : rien de prérempli, Nilo coché d'avance, la question 1", () => {
    expect(vides()).toEqual({ etape: "1", clone: { mascotte: "Nilo" }, nomAvatar: "", travail: "", corvees: [], corveeAutre: "", passees: [] });
    for (const brut of [null, undefined, "", "{", "null", "[]", "42", '"texte"']) expect(lireReponses(brut), String(brut)).toEqual(vides());
  });

  it("se relisent telles qu'elles ont été gardées", () => {
    const r = { etape: "3", clone: { mascotte: "Zephi" }, nomAvatar: "Lou", travail: "Graphiste", corvees: ["envoyer_devis", "relancer_factures"], corveeAutre: "Mes notes", passees: [2] };
    expect(lireReponses(JSON.stringify(r))).toEqual(r);
    const a = { ...r, clone: { avatar: true, nom: "Lou" } };
    expect(lireReponses(JSON.stringify(a)).clone).toEqual({ avatar: true, nom: "Lou" });
  });

  it("ne gardent qu'une valeur permise, champ par champ", () => {
    const r = lireReponses(
      JSON.stringify({
        etape: "9",
        clone: { mascotte: "Godzilla" },
        travail: 12,
        corvees: ["envoyer_devis", "pirater", 3, "envoyer_devis"],
        corveeAutre: "x".repeat(900),
        passees: [1, 2, 2, 7, "3", 6.5, 6],
      }),
    );
    expect(r.etape).toBe("1");
    expect(r.clone).toEqual({ mascotte: "Nilo" });
    expect(r.travail).toBe("");
    expect(r.corvees).toEqual(["envoyer_devis"]);
    expect(r.corveeAutre).toHaveLength(500);
    expect(r.passees).toEqual([2, 6]);
    // Un avatar sans prénom n'est pas un clone : on revient à la mascotte par défaut.
    expect(lireReponses(JSON.stringify({ clone: { avatar: true, nom: "   " } })).clone).toEqual({ mascotte: "Nilo" });
    expect(lireReponses(JSON.stringify({ clone: { avatar: true, nom: "N".repeat(80) } })).clone).toEqual({ avatar: true, nom: "N".repeat(40) });
  });
});

describe("le passage d'un écran à l'autre", () => {
  it("compte 1 bis comme la question 1, pour la barre", () => {
    expect(["1", "1b", "2", "3"].map((e) => question(e as "1"))).toEqual([1, 1, 2, 3]);
  });

  it("revient au choix du clone depuis l'avatar et depuis la question 2", () => {
    expect(precedente("1")).toBeNull();
    expect(precedente("1b")).toBe("1");
    expect(precedente("2")).toBe("1");
    expect(precedente("3")).toBe("2");
  });

  it("va à la question 2 après le choix ou l'avatar ; rien après la dernière question codée", () => {
    expect(suivante("1")).toBe("2");
    expect(suivante("1b")).toBe("2");
    expect(suivante("2")).toBe("3");
    expect(suivante("3")).toBeNull();
  });

  it("lit l'écran de l'adresse seulement s'il existe", () => {
    expect(etapeDe("1b")).toBe("1b");
    for (const v of [null, undefined, "", "7", "1B", "2 "]) expect(etapeDe(v), String(v)).toBeNull();
  });

  it("note une question passée, puis répondue", () => {
    const passee = noterPassee(noterPassee(vides(), 3, true), 2, true);
    expect(passee.passees).toEqual([2, 3]);
    expect(noterPassee(passee, 3, false).passees).toEqual([2]);
    expect(noterPassee(passee, 2, true).passees).toEqual([2, 3]);
  });
});

describe("ce que le navigateur garde", () => {
  const stockage = (cles: string[] | Record<string, string>) => {
    const m = new Map(Array.isArray(cles) ? cles.map((k) => [k, "x"]) : Object.entries(cles));
    return {
      m,
      get length() {
        return m.size;
      },
      key: (i: number) => [...m.keys()][i] ?? null,
      getItem: (k: string) => m.get(k) ?? null,
      removeItem: (k: string) => void m.delete(k),
    };
  };

  it("a une clé par compte, et tout s'efface d'un coup (déconnexion, suppression du compte)", () => {
    const s = stockage([cleReponses("u1"), cleAvatar("u1"), cleReponses("u2"), "clone-theme"]);
    expect(cleReponses("u1")).not.toBe(cleReponses("u2"));
    oublierPremiersPas(s);
    expect([...s.m.keys()]).toEqual(["clone-theme"]);
  });

  it("à l'ouverture, ne garde que les réponses du compte connecté", () => {
    // Une clé qui finit comme la sienne (« x:u1 ») n'est pas la sienne.
    const s = stockage([cleReponses("u1"), cleAvatar("u1"), cleReponses("u2"), cleAvatar("u2"), cleReponses("u11"), cleReponses("x:u1"), "clone-theme"]);
    oublierPremiersPas(s, "u1");
    expect([...s.m.keys()]).toEqual([cleReponses("u1"), cleAvatar("u1"), "clone-theme"]);
  });

  it("oublie les réponses périmées avec leur avatar, et un avatar resté seul", () => {
    const t = Date.UTC(2026, 10, 30);
    const s = stockage({
      [cleReponses("frais")]: JSON.stringify({ le: t - 1000 }),
      [cleAvatar("frais")]: "data:",
      [cleReponses("vieux")]: JSON.stringify({ le: t - DUREE_MS - 1 }),
      [cleAvatar("vieux")]: "data:",
      [cleAvatar("seul")]: "data:",
      "clone-theme": "sombre",
    });
    purgerPerimees(s, t);
    expect([...s.m.keys()]).toEqual([cleReponses("frais"), cleAvatar("frais"), "clone-theme"]);
  });

  it("oublie les réponses de plus de trente jours, ou sans date", () => {
    const t = Date.UTC(2026, 10, 30);
    expect(perimees(null, t)).toBe(false);
    expect(perimees(JSON.stringify({ le: t - 1000 }), t)).toBe(false);
    expect(perimees(JSON.stringify({ le: t - DUREE_MS - 1 }), t)).toBe(true);
    expect(perimees(JSON.stringify({ le: t + 3600_000 }), t)).toBe(true);
    expect(perimees(JSON.stringify({}), t)).toBe(true);
    expect(perimees("{", t)).toBe(true);
  });

  it("n'affiche comme avatar qu'une image encodée, de poids raisonnable", () => {
    expect(avatarValide("data:image/webp;base64,UklGRg==")).toBe(true);
    expect(avatarValide("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    for (const v of [null, 3, "", "https://exemple.test/a.png", "data:image/svg+xml;base64,PHN2Zz4=", "javascript:alert(1)", "data:image/png;base64,<script>", `data:image/png;base64,${"A".repeat(AVATAR.poids)}`])
      expect(avatarValide(v), String(v).slice(0, 40)).toBe(false);
  });

  it("a un texte pour chaque corvée", () => {
    for (const c of ["repondre_mails", "caler_rdv", "envoyer_devis", "relancer_factures", "ranger_factures", "formulaires", "suivre_commande", "resilier_abonnement", "publier_reseaux", "comptes_rendus", "preparer_reunions", "chercher_info"] as const)
      expect(TC.premiersPas.corvees[c]).toBeTruthy();
  });
});
