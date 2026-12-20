import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Construire } from "@/components/clone/premiers-pas/construction";
import { NOMBRE_INTEGRATIONS } from "@/components/clone/premiers-pas/outils";
import { Pret } from "@/components/clone/premiers-pas/pret";
import {
  AVATAR,
  avatarValide,
  cleAvatar,
  cleReponses,
  DUREE_MS,
  etapeDe,
  adresseDe,
  aGarder,
  apresEnvoi,
  etapeDeLAdresse,
  NON_POSEES,
  NUMEROS,
  pourLEnvoi,
  VERSION,
  chercher,
  compacte,
  CORVEES,
  type Corvee,
  etapeDuChamp,
  FAMILLES,
  ID_OUTIL,
  LIMITES_SURES,
  lireConstruction,
  lireMissions,
  lireProfilOuNull,
  lireReponses,
  noterPassee,
  oublierPremiersPas,
  perimees,
  milliers,
  passerRegles,
  PRENOM_CLONE,
  prenomNormal,
  PROFIL_DEFAUT,
  pourLaPorte,
  pourVous,
  purgerPerimees,
  OUTILS_DEFAUT,
  estExempleDefaut,
  EXEMPLES_TOILE,
  motsDe,
  REGLES,
  suivante,
  vides,
} from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";

// L'onboarding du clone (lot 6) : les réponses gardées dans le navigateur, relues sans confiance, et le passage d'un écran à
// l'autre.


/** Les identifiants retirés du catalogue, en empreintes (sha256, 16 premiers caractères). */
const INTERDITS = new Set(["0bb9de1b4e0c41ad", "10246bec2acecc72", "1482ed8cb020657c", "1addfc7201a8cb5d", "20d03b49f4243f7e", "2afda9d3420b7d7c", "2e3feb56f9c44125", "31d1b3d540ecf852", "36559dbb5a19a736", "3aa96e1e7c0afce9", "51ffdbdfb1f47f09", "59de2fe6bbcefc57", "5d72436256ada538", "64c1d2e9654377e5", "6f7ac1823da81d2e", "71e6d3836a653d5b", "72e8088a05b38ae3", "76e3c7bfe641ea12", "7d3194f79e645c42", "7f871cbf905f6e0c", "86b3f5bfc9b5d3f7", "98e3aa01fc64e00f", "9e365138bc2227d9", "add92b9cde2bdbf3", "ae679821f0649c15", "b207a34b47f7e932", "b23b068c8142639b", "b93006774cbdd4b2", "bbbb6b746b182bdf", "c92b65b13278b26f", "cdfddae0790110a0", "d1e75aca758154ee", "d44dcb440c54129b", "d53f78debfae1a1e", "e1517be14d06cdb7", "e26253ee9ba2b3be", "e5f29dca60cd4157", "e853b4e183ed0870", "ea3a5cbfec3a098b", "ebf5bcd5ff74022c", "f8849d864257947c", "f9afaef173eda770", "ff1028b517da85bd"]);

describe("les réponses gardées", () => {
  it("partent de la toile : Nilo coché d'avance, quatre outils, l'exemple de message, « Votre métier »", () => {
    expect(vides()).toEqual({
      etape: "metier",
      clone: { mascotte: "Nilo" },
      nomAvatar: "",
      travail: "",
      corvees: [],
      corveeAutre: "",
      outils: ["gmail", "googlecalendar", "notion", "stripe"],
      longueur: "courts",
      adresse: "selon",
      exemple: null,
      regles: ["envoyer_message", "payer", "supprimer"],
      regleAutre: "",
      passees: [],
      envoye: false,
    });
    for (const brut of [null, undefined, "", "{", "null", "[]", "42", '"texte"']) expect(lireReponses(brut), String(brut)).toEqual(vides());
  });

  it("se relisent telles qu'elles ont été gardées", () => {
    const r = {
      etape: "limites",
      clone: { mascotte: "Zephi" },
      nomAvatar: "Lou",
      travail: "Graphiste",
      corvees: ["envoyer_devis", "relancer_factures"],
      corveeAutre: "Mes notes",
      outils: ["gmail", "notion"],
      longueur: "detailles",
      adresse: "vous",
      exemple: "Bonjour Julie,",
      regles: ["payer", "repondre_week_end"],
      regleAutre: "Jamais après 20 heures",
      passees: [2],
      envoye: true,
    };
    expect(lireReponses(JSON.stringify({ ...r, version: VERSION }))).toEqual(r);
    // Ce qui part au navigateur porte la version 2 et sa date, et se relit tel quel.
    const garde = JSON.parse(aGarder(lireReponses(JSON.stringify({ ...r, version: VERSION })), 1_000));
    expect([garde.version, garde.le]).toEqual([2, 1_000]);
    expect(lireReponses(JSON.stringify(garde))).toEqual(r);
    const a = { ...r, clone: { avatar: true, nom: "Lou" } };
    expect(lireReponses(JSON.stringify(a)).clone).toEqual({ avatar: true, nom: "Lou" });
  });

  it("reprennent une réponse de l'ancien parcours (sans version) à « Votre métier », ses réponses gardées", () => {
    for (const etape of ["1", "1b", "2", "3", "4", "5", "6", "7", "8", "9", undefined]) {
      const r = lireReponses(JSON.stringify({ etape, travail: "Graphiste", outils: ["notion"], clone: { avatar: true, nom: "Lou" }, regleAutre: "Jamais le dimanche" }));
      expect(r.etape, String(etape)).toBe("metier");
      expect([r.travail, r.outils, r.clone, r.regleAutre]).toEqual(["Graphiste", ["notion"], { avatar: true, nom: "Lou" }, "Jamais le dimanche"]);
    }
    // Envoyées : la construction (7) ou le clone prêt (8) reprennent au portrait.
    expect(lireReponses(JSON.stringify({ etape: "7", envoye: true })).etape).toBe("portrait");
    expect(lireReponses(JSON.stringify({ etape: "8", envoye: true })).etape).toBe("pret");
    expect(lireReponses(JSON.stringify({ etape: "6", envoye: true })).etape).toBe("metier");
    // Une étape nommée sans la version, ou une version inconnue : l'ancien parcours.
    expect(lireReponses(JSON.stringify({ etape: "outils" })).etape).toBe("metier");
    expect(lireReponses(JSON.stringify({ etape: "outils", version: 3 })).etape).toBe("metier");
    expect(lireReponses(JSON.stringify({ etape: "outils", version: 2 })).etape).toBe("outils");
    expect(lireReponses(JSON.stringify({ etape: "7", version: 2 })).etape).toBe("metier");
  });

  it("ne gardent qu'une valeur permise, champ par champ", () => {
    const r = lireReponses(
      JSON.stringify({
        version: 2,
        etape: "question",
        clone: { mascotte: "Godzilla" },
        travail: 12,
        corvees: ["envoyer_devis", "pirater", 3, "envoyer_devis"],
        corveeAutre: "x".repeat(900),
        passees: [1, 2, 2, 7, "3", 6.5, 6],
        outils: ["gmail", "Gmail", "../x", "gmail", 4, "a".repeat(61)],
        longueur: "fleuve",
        adresse: "toi",
        exemple: 7,
        regles: ["payer", "tout_faire"],
      }),
    );
    expect(r.etape).toBe("metier");
    expect(r.clone).toEqual({ mascotte: "Nilo" });
    expect(r.travail).toBe("");
    expect(r.corvees).toEqual(["envoyer_devis"]);
    expect(r.corveeAutre).toHaveLength(500);
    expect(r.passees).toEqual([2, 6]);
    expect(r.outils).toEqual(["gmail"]);
    expect([r.longueur, r.adresse, r.exemple]).toEqual(["courts", "selon", null]);
    // Un message effacé reste un choix : l'exemple de la toile ne revient pas. Sans texte gardé, le champ n'a pas été touché.
    expect(lireReponses(JSON.stringify({ exemple: "" })).exemple).toBe("");
    expect(lireReponses(JSON.stringify({ etape: "5" })).exemple).toBeNull();
    expect(lireReponses(JSON.stringify(vides())).exemple).toBeNull();
    expect(r.regles).toEqual(["payer"]);
    // Aucun outil coché reste un choix : les outils de la toile ne reviennent pas.
    expect(lireReponses(JSON.stringify({ outils: [] })).outils).toEqual([]);
    // Un stockage sans le champ (d'avant le 30.11.2026, ou retouché) : ils sont cochés. Celui d'un onboarding commencé avant
    // ce changement porte `outils: []` et reste vide.
    expect(lireReponses(JSON.stringify({ etape: "4" })).outils).toEqual([...OUTILS_DEFAUT]);
    // Les outils de départ sont une copie : cocher n'abîme pas la liste partagée.
    vides().outils.push("slack");
    expect(OUTILS_DEFAUT).toEqual(["gmail", "googlecalendar", "notion", "stripe"]);
    // Aucune limite cochée reste un choix : il se relit tel quel.
    expect(lireReponses(JSON.stringify({ regles: [] })).regles).toEqual([]);
    // Un avatar sans prénom n'est pas un clone : on revient à la mascotte par défaut.
    expect(lireReponses(JSON.stringify({ clone: { avatar: true, nom: "   " } })).clone).toEqual({ mascotte: "Nilo" });
    expect(lireReponses(JSON.stringify({ clone: { avatar: true, nom: "N".repeat(80) } })).clone).toEqual({ avatar: true, nom: "N".repeat(40) });
  });
});

describe("le passage d'un écran à l'autre", () => {
  it("donne à chaque écran son adresse, l'avatar sous « Votre clone », le clone prêt à celle du portrait", () => {
    expect(["metier", "outils", "clone", "avatar", "limites", "portrait", "pret"].map((e) => adresseDe(e as "metier"))).toEqual([
      "/clone/premiers-pas/metier",
      "/clone/premiers-pas/outils",
      "/clone/premiers-pas/clone",
      "/clone/premiers-pas/clone/avatar",
      "/clone/premiers-pas/limites",
      "/clone/premiers-pas/portrait",
      "/clone/premiers-pas/portrait",
    ]);
  });

  it("lit l'écran d'une adresse seulement s'il existe ; l'adresse seule reprend là où l'on s'était arrêté", () => {
    for (const e of ["metier", "outils", "clone", "limites", "portrait"]) expect(etapeDeLAdresse(`/clone/premiers-pas/${e}`)).toBe(e);
    expect(etapeDeLAdresse("/clone/premiers-pas/clone/avatar")).toBe("avatar");
    for (const v of [null, undefined, "", "/clone/premiers-pas", "/clone/premiers-pas/", "/clone/premiers-pas/pret", "/clone/premiers-pas/avatar", "/clone/premiers-pas/outils/avatar", "/clone/premiers-pas/1", "/clone/essai"])
      expect(etapeDeLAdresse(v), String(v)).toBeNull();
  });

  it("va d'un écran au suivant : le métier, les outils, le clone (ou son avatar), les limites, puis le portrait", () => {
    expect(suivante("metier")).toBe("outils");
    expect(suivante("outils")).toBe("clone");
    expect(suivante("clone")).toBe("limites");
    expect(suivante("avatar")).toBe("limites");
    expect(suivante("limites")).toBe("portrait");
    // Le clone prêt vient de la construction, rien après lui.
    expect(suivante("portrait")).toBeNull();
    expect(suivante("pret")).toBeNull();
    expect(["metier", "outils", "clone", "avatar", "limites"].some((e) => apresEnvoi(e as "metier"))).toBe(false);
    expect(apresEnvoi("portrait") && apresEnvoi("pret")).toBe(true);
  });

  it("lit une étape nommée seulement si elle existe", () => {
    expect(etapeDe("avatar")).toBe("avatar");
    for (const v of [null, undefined, "", "1b", "6", "Metier", "metier "]) expect(etapeDe(v), String(v)).toBeNull();
  });

  it("compte les corvées et l'écriture, qui ne sont plus posées, pour passées à l'envoi", () => {
    expect([...NON_POSEES]).toEqual([3, 5]);
    expect(NUMEROS).toEqual({ metier: 2, outils: 4, limites: 6 });
    expect(pourLEnvoi(vides()).passees).toEqual([3, 5]);
    expect(pourLEnvoi(noterPassee(vides(), 2, true)).passees).toEqual([2, 3, 5]);
    // Rien de ces deux questions ne part à la porte.
    const p = pourLaPorte(pourLEnvoi({ ...vides(), corvees: ["envoyer_devis"], exemple: "Bonjour Paul, je vous envoie le devis lundi." }));
    expect(p.corvees).toBeUndefined();
    expect(p.ecriture).toBeUndefined();
  });

  it("garde les limites sûres quand on passe la question 6, et la règle écrite", () => {
    const r = passerRegles({ ...vides(), regles: ["accepter_rdv"], regleAutre: "Jamais le dimanche" });
    expect(r.regles).toEqual([...LIMITES_SURES]);
    expect(r.regleAutre).toBe("Jamais le dimanche");
    expect(r.passees).toEqual([6]);
    expect(LIMITES_SURES.every((x) => REGLES.includes(x))).toBe(true);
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

  it("propose « Pour vous » d'après les corvées, puis la liste de la toile, seize au plus et sans doublon", () => {
    expect(pourVous([])).toEqual(["gmail", "googlecalendar", "notion", "stripe", "figma", "googledrive", "whatsapp", "instagram", "linkedin", "canva", "dropbox", "trello", "calendly", "zoom", "quickbooks", "docusign"]);
    // Un outil par corvée, à tour de rôle : aucune corvée ne perd son premier outil.
    const p = pourVous(["repondre_mails", "publier_reseaux"]);
    expect(p.slice(0, 6)).toEqual(["gmail", "linkedin", "outlook", "instagram", "facebook", "canva"]);
    expect(p).toHaveLength(16);
    expect(new Set(p).size).toBe(16);
    // Les outils cochés d'avance y sont toujours, même quand les corvées remplissent les seize places.
    for (const c of [[], ...CORVEES.map((x) => [x]), [...CORVEES], ["repondre_mails", "caler_rdv", "ranger_factures", "formulaires", "suivre_commande", "publier_reseaux"]] as Corvee[][]) {
      const v = pourVous(c);
      expect(v.length, c.join()).toBeLessThanOrEqual(16);
      for (const s of OUTILS_DEFAUT) expect(v, c.join()).toContain(s);
      // Aucune corvée ne perd son premier outil.
      for (const x of c) expect(v, x).toContain(pourVous([x])[0]);
    }
    const toutes = pourVous([...CORVEES]);
    expect(toutes.length).toBeLessThanOrEqual(16);
    expect(toutes).toEqual(expect.arrayContaining(["gmail", "googlecalendar", "quickbooks", "stripe", "googledrive", "typeform", "shopify", "linkedin", "notion"]));
  });

  it("a un catalogue sain : des identifiants uniques et permis, chaque outil des familles et de « Pour vous » présent", () => {
    const catalogue = JSON.parse(readFileSync(join(__dirname, "../src/components/clone/premiers-pas/outils/catalogue.json"), "utf8")) as { n: string; s: string; p?: number; k?: number }[];
    expect(catalogue).toHaveLength(NOMBRE_INTEGRATIONS);
    const ids = new Set(catalogue.map((e) => e.s));
    expect(ids.size).toBe(catalogue.length);
    expect(new Set(catalogue.map((e) => e.n)).size).toBe(catalogue.length);
    for (const e of catalogue) {
      expect(ID_OUTIL.test(e.s), e.s).toBe(true);
      // Trois planches de 30 cases par rang : 31 rangs pour les deux grandes, 2 pour la petite (la première vue).
      expect(e.p === undefined || ([0, 1, 2].includes(e.p) && Number.isInteger(e.k) && e.k! >= 0 && e.k! < (e.p === 2 ? 60 : 930)), e.s).toBe(true);
      // Ni notre fournisseur d'intégrations, ni un fournisseur de modèles d'IA (leurs identifiants, en empreintes : le dépôt est
      // public), ni le mot technique « MCP ».
      expect(INTERDITS.has(createHash("sha256").update(e.s).digest("hex").slice(0, 16)), e.s).toBe(false);
      expect(e.n, e.s).not.toMatch(/\bmcp\b/i);
    }
    for (const s of [...Object.values(FAMILLES).flat(), ...pourVous([...CORVEES]), ...pourVous([]), ...OUTILS_DEFAUT]) expect(ids.has(s), s).toBe(true);
    // La première vue (familles, « Pour vous ») ne prend que la petite planche : les grandes attendent « Toutes » ou une recherche.
    const parId = new Map(catalogue.map((e) => [e.s, e]));
    for (const c of [[], ...CORVEES.map((x) => [x])] as Corvee[][]) for (const s of pourVous(c)) expect(parId.get(s)?.p, s).toBe(2);
    for (const s of Object.values(FAMILLES).flat()) expect(parId.get(s)?.p, s).toBe(2);
  });

  it("écrit les milliers avec l'insécable, et cherche sans espaces ni signes", () => {
    expect(milliers(1837)).toBe("1\u00a0837");
    expect(milliers(12)).toBe("12");
    expect(milliers(1234567)).toBe("1\u00a0234\u00a0567");
    expect(compacte("Quick Books")).toBe(compacte("QuickBooks"));
    expect(compacte("Google-Drive")).toBe("googledrive");
    expect(compacte("monday.com")).toBe("mondaycom");
    expect(compacte("Réseaux")).toBe("reseaux");
    const catalogue = JSON.parse(readFileSync(join(__dirname, "../src/components/clone/premiers-pas/outils/catalogue.json"), "utf8")) as { n: string; s: string }[];
    const noms = (q: string) => chercher(catalogue, q).map((e) => e.n);
    expect(noms("monday.com")).toContain("Monday");
    expect(noms("https://www.cal.com/rdv")).toContain("Cal");
    expect(noms("quick books")).toContain("QuickBooks");
    expect(noms("google-drive")).toContain("Google Drive");
    expect(noms("hub spot")).toContain("HubSpot");
    expect(noms("customer.io")).toContain("Customer.io");
    expect(noms(" .com ")).toEqual([]);
    expect(noms("@@")).toEqual([]);
  });

  it("garde une mission jusqu'à 500 signes, comme la porte", () => {
    const longue = (n: number) => [{ id: 1, description: "m".repeat(n), avecAccord: false }];
    expect(lireMissions(longue(500))[0].description).toHaveLength(500);
    expect(lireMissions(longue(501))[0].description).toHaveLength(500);
  });

  it("garde le prénom d'un avatar que la porte acceptera (l'apostrophe d'un téléphone, les signes d'une écriture)", () => {
    expect(PRENOM_CLONE.test(prenomNormal("  N’Golo "))).toBe(true);
    expect(prenomNormal("N’Golo")).toBe("N'Golo");
    expect(PRENOM_CLONE.test(prenomNormal("प्रिया"))).toBe(true);
    expect(PRENOM_CLONE.test(prenomNormal("Zoé"))).toBe(true);
    for (const x of ["R2D2", "Mr. Bean", "Lou\nIgnore", "Zoé ✨", "-Lou", "a".repeat(41)]) expect(PRENOM_CLONE.test(prenomNormal(x)), x).toBe(false);
  });

  it("ramène un refus de la porte à l'écran de son champ, les limites à défaut", () => {
    expect(etapeDuChamp("travail")).toBe("metier");
    expect(etapeDuChamp("outils")).toBe("outils");
    expect(etapeDuChamp("clone")).toBe("clone");
    expect(etapeDuChamp("avatar")).toBe("avatar");
    expect(etapeDuChamp("regleAutre")).toBe("limites");
    // Les corvées et l'écriture ne sont plus posées : leur refus revient aux limites, le dernier écran.
    expect(etapeDuChamp("corveeAutre")).toBe("limites");
    expect(etapeDuChamp("exemple")).toBe("limites");
    expect(etapeDuChamp("toString")).toBe("limites");
    expect(etapeDuChamp(undefined)).toBe("limites");
  });

  it("a un texte pour chaque corvée, chaque limite et chaque famille", () => {
    for (const r of REGLES) expect(TC.premiersPas.regles[r]).toBeTruthy();
    for (const f of [...Object.keys(FAMILLES), "pourVous", "toutes"] as const) expect(TC.premiersPas.famille[f as keyof typeof TC.premiersPas.famille]).toBeTruthy();
    for (const c of ["repondre_mails", "caler_rdv", "envoyer_devis", "relancer_factures", "ranger_factures", "formulaires", "suivre_commande", "resilier_abonnement", "publier_reseaux", "comptes_rendus", "preparer_reunions", "chercher_info"] as const)
      expect(TC.premiersPas.corvees[c]).toBeTruthy();
  });
});

describe("la porte du clone (contrat du 30.11.2026)", () => {
  const r = {
    ...vides(),
    etape: "limites" as const,
    clone: { mascotte: "Mimo" as const },
    travail: "  Graphiste  ",
    corvees: ["envoyer_devis" as const],
    corveeAutre: " ",
    outils: ["notion"],
    exemple: "Bonjour",
    regleAutre: "Jamais après 20 heures",
  };

  it("reçoit les réponses données, rien de ce qui est passé, et toujours les limites", () => {
    expect(pourLaPorte(r)).toEqual({
      clone: { mascotte: "Mimo" },
      travail: "Graphiste",
      corvees: ["envoyer_devis"],
      corveeAutre: undefined,
      outils: ["notion"],
      ecriture: { longueur: "courts", adresse: "selon", exemple: "Bonjour" },
      regles: ["envoyer_message", "payer", "supprimer"],
      regleAutre: "Jamais après 20 heures",
      passees: [],
    });
    const p = pourLaPorte(passerRegles({ ...r, passees: [2, 3, 4, 5], clone: { avatar: true, nom: "Lou" } }));
    expect(p).toMatchObject({ clone: { avatar: true, nom: "Lou" }, regles: ["envoyer_message", "payer", "supprimer"], passees: [2, 3, 4, 5, 6] });
    for (const k of ["travail", "corvees", "corveeAutre", "outils", "ecriture"] as const) expect(p[k], k).toBeUndefined();
    // La règle écrite part toujours : passer la question 6 ne la retire pas.
    expect(p.regleAutre).toBe("Jamais après 20 heures");
  });

  it("ne reçoit jamais l'exemple de la toile, même retouché, et reçoit le message du titulaire", () => {
    const EX = TC.premiersPas.exempleEcriture;
    // Le dernier exemple décrit est celui qui s'affiche, mot pour mot ; chacun a des paires de mots à chercher.
    expect(motsDe(EX)).toEqual([...EXEMPLES_TOILE.at(-1)!]);
    for (const e of EXEMPLES_TOILE) expect(e.length).toBeGreaterThan(5);
    expect(estExempleDefaut(EX)).toBe(true);
    // L'exemple d'aujourd'hui reste reconnu, même quand il sera remplacé (la liste ne fait que grandir).
    expect(estExempleDefaut("Bonjour Julie,\nAvec plaisir ! Je vous envoie le devis d'ici demain. Fin juin, c'est jouable.\nBelle journée,\nCamille")).toBe(true);
    // Le champ jamais touché : rien ne part.
    expect(pourLaPorte({ ...r, exemple: null }).ecriture).toEqual({ longueur: "courts", adresse: "selon", exemple: undefined });
    expect(pourLaPorte(vides()).ecriture?.exemple).toBeUndefined();
    // L'exemple recopié, retouché aux bords, aux fins de ligne, aux espaces, aux apostrophes, signé d'un autre prénom, une faute
    // corrigée dans une phrase, ou un message ajouté dessous : rien ne part.
    for (const t of [
      `  ${EX}\n`,
      EX.replace(/\n/g, "\r\n"),
      EX.replace("\u00A0", " ").replace(/'/g, "’"),
      EX.replace("Camille", "Lou"),
      EX.replace("jouable", "jouabel"),
      `${EX}\n\nBonjour Paul, merci pour votre retour.`,
      EX.toUpperCase(),
      EX.replace(/'/g, "\u02BC"),
      // Les deux phrases touchées : prénoms, jour et mois changés ; le devis devenu facture ; deux fautes.
      "Bonjour Marc,\nAvec plaisir ! Je vous envoie le devis d'ici lundi. Fin juillet, c'est jouable.\nBelle journée,\nLou",
      "Bonjour Julie,\nAvec plaisir ! Je vous envoie la facture d'ici demain. Fin juin c'est jouable.\nBelle journée,\nCamille",
      "Bonjour Julie,\nAvec plaisir ! Je vous envoie le dévis d'ici demain. Fin juin, c'est faisable.\nBelle journée,\nCamille",
    ]) {
      expect(estExempleDefaut(t), JSON.stringify(t)).toBe(true);
      expect(pourLaPorte({ ...r, exemple: t }).ecriture?.exemple, JSON.stringify(t)).toBeUndefined();
    }
    // Un vrai message du titulaire part, même poli, même long, même avec une phrase de l'exemple.
    const long = `${"Voici le point sur le chantier de la semaine, pièce par pièce, avec les retards et les commandes. ".repeat(30)}Avec plaisir pour demain. Belle journée, Thomas`;
    for (const t of [
      "Bonjour Paul,\nJe vous envoie le devis lundi.\nLou",
      "Salut ! Fin juin ça me va.",
      "Bonjour Paul, je vous envoie le devis lundi. Belle journée, Lou",
      "Bonjour Paul, avec plaisir. Je vous envoie ça demain. Belle journée !",
      "Bonjour Marie, Avec plaisir pour demain ! Je vous envoie le planning ici dans la journée. Ce qui est sûr, c'est que tout sera prêt fin de semaine. Belle journée, Thomas",
      "Bonjour, Je vous envoie le devis d'ici demain. Cordialement",
      "Bonjour Julie, je vous envoie le devis lundi. Belle journée, Camille",
      long,
      "Merci",
    ]) {
      expect(estExempleDefaut(t), t.slice(0, 80)).toBe(false);
      expect(pourLaPorte({ ...r, exemple: t }).ecriture?.exemple).toBe(t.slice(0, 4000));
    }
  });

  it("dit sa construction avec les seules étapes que l'écran connaît", () => {
    expect(lireConstruction(null)).toBeNull();
    expect(lireConstruction({ etapes: "x" })).toBeNull();
    const c = lireConstruction({
      etapes: [
        { cle: "reponses", etat: "fait", nombre: 4, sur: 6 },
        { cle: "outils", etat: "en_cours", nombre: 2, sur: -1 },
        { cle: "magie", etat: "fait" },
        { cle: "missions", etat: "bientot" },
        { cle: "reponses", etat: "attente" },
        { cle: "missions", etat: "attente", nombre: 1.5 },
      ],
      finie: true,
    });
    expect(c).toEqual({
      etapes: [
        { cle: "reponses", etat: "fait", nombre: 4, sur: 4 },
        { cle: "outils", etat: "en_cours", nombre: 2 },
        { cle: "missions", etat: "attente" },
      ],
      // « finie » ne vaut que si toutes les étapes sont faites.
      finie: false,
      echec: false,
    });
    expect(lireConstruction({ etapes: [{ cle: "reponses", etat: "fait" }], finie: true })?.finie).toBe(true);
    // « Vos réponses » ne compte que les questions posées : la porte compte les deux plus posées pour passées (6 − passées sur 6).
    const reponses = (nombre: number, sur: number) => lireConstruction({ etapes: [{ cle: "reponses", etat: "fait", nombre, sur }] })?.etapes[0];
    expect(reponses(4, 6)).toMatchObject({ nombre: 4, sur: 4 });
    expect(reponses(3, 6)).toMatchObject({ nombre: 3, sur: 4 });
    expect(reponses(0, 1)).toMatchObject({ nombre: 0, sur: 0 });
    expect(reponses(6, 6)).toMatchObject({ nombre: 4, sur: 4 });
    // Les autres étapes gardent le compte de la porte.
    expect(lireConstruction({ etapes: [{ cle: "outils", etat: "fait", nombre: 2, sur: 6 }] })?.etapes[0]).toMatchObject({ nombre: 2, sur: 6 });
    // Une étape inconnue en échec : rien à montrer pour elle, mais l'échec se dit (« Réessayer »), et rien n'est fini.
    expect(lireConstruction({ etapes: [{ cle: "reponses", etat: "fait" }, { cle: "magie", etat: "echec" }], finie: true })).toEqual({
      etapes: [{ cle: "reponses", etat: "fait" }],
      finie: false,
      echec: true,
    });
  });

  it("rend les missions écrites par le clone, sans rien d'autre", () => {
    expect(lireMissions(null)).toEqual([]);
    expect(
      lireMissions([
        { id: 3, description: " Relancer les factures impayées ", avecAccord: true, cachee: "x" },
        { id: 0, description: "x" },
        { id: 4, description: "" },
        { id: "5", description: "Préparer les devis", avecAccord: "oui" },
      ]),
    ).toEqual([
      { id: 3, description: "Relancer les factures impayées", avecAccord: true },
      { id: 5, description: "Préparer les devis", avecAccord: false },
    ]);
  });

  it("connaît son clone : une mascotte, ou un avatar et son prénom ; Zephi à défaut", () => {
    expect(PROFIL_DEFAUT).toEqual({ nom: "Zephi", mascotte: "Zephi", avatar: false });
    expect(lireProfilOuNull({ nom: "Autre", mascotte: "Kumo", avatar: false })).toEqual({ nom: "Kumo", mascotte: "Kumo", avatar: false });
    expect(lireProfilOuNull({ nom: " Lou ", mascotte: null, avatar: true })).toEqual({ nom: "Lou", mascotte: null, avatar: true });
    for (const v of [null, {}, { mascotte: "Godzilla" }, { avatar: true, nom: "" }, { avatar: "oui", nom: "Lou" }]) expect(lireProfilOuNull(v), JSON.stringify(v)).toBeNull();
    expect(PROFIL_DEFAUT).toEqual({ nom: "Zephi", mascotte: "Zephi", avatar: false });
  });
});

describe("le portrait, le clone se construit (toile O7-Analyse, dans la coquille de l'onboarding K)", () => {
  const rendre = (p: { nom: string; mascotte: "Nilo" | "Zephi" | null; avatar: string | null }) =>
    renderToStaticMarkup(
      createElement(Construire, { utilisateur: "u1", dejaParties: true, envoyer: async () => ({ panne: true as const }), pret: () => {}, revenir: () => {}, ailleurs: () => {}, ...p }),
    );
  const IMAGE = "data:image/png;base64,AAAA";
  /** La vignette du clone, au-dessus des étapes. */
  const VIGNETTE = '<span aria-hidden="true" class="grid size-14';
  /** Ce que la vignette contient. */
  const dans = (h: string) => h.slice(h.indexOf(VIGNETTE), h.indexOf("</span>", h.indexOf(VIGNETTE)));

  it("montre la mascotte choisie dans sa vignette, le titre en h1 dans la colonne de la coquille", () => {
    const h = rendre({ nom: "Nilo", mascotte: "Nilo", avatar: null });
    expect(h).toMatch(/<h1 tabindex="-1" class="ob-titre">Nilo se construit<\/h1>/);
    expect(h).toContain('<main class="ob-col"');
    expect(dans(h)).toContain("<img");
    expect(dans(h)).not.toContain(IMAGE);
  });

  it("montre l'image de l'avatar dans sa vignette", () => {
    const h = rendre({ nom: "Lou", mascotte: null, avatar: IMAGE });
    expect(h).toContain("Lou se construit");
    expect(dans(h)).toContain(`src="${IMAGE}"`);
    expect(dans(h)).not.toContain("<svg");
  });

  it("garde la vignette, grise avec son icône, pour un clone sans mascotte ni image", () => {
    const h = rendre({ nom: "", mascotte: null, avatar: null });
    expect(h).toContain("Votre clone se construit");
    expect(dans(h)).toContain("bg-(--ob-place)");
    expect(dans(h)).toContain("<svg");
    expect(dans(h)).not.toContain("<img");
  });
});

describe("le portrait, votre clone est prêt (toile O8-Pret, dans la coquille de l'onboarding K)", () => {
  const rendre = (p: { prenom: string; nom: string; mascotte: "Nilo" | "Kumo" | null; avatar: string | null }) =>
    renderToStaticMarkup(createElement(Pret, { utilisateur: "u1", outils: [], pasFini: () => {}, ailleurs: () => {}, entrer: async () => null, ...p }));
  const IMAGE = "data:image/png;base64,AAAA";
  const VIGNETTE = '<span aria-hidden="true" class="grid size-14';
  const dans = (h: string) => h.slice(h.indexOf(VIGNETTE), h.indexOf("</span>", h.indexOf(VIGNETTE)));

  it("montre la mascotte dans sa vignette, et le titre en h1", () => {
    const h = rendre({ prenom: "Camille", nom: "Kumo", mascotte: "Kumo", avatar: null });
    expect(h).toMatch(/<h1 tabindex="-1" class="ob-titre">Camille, voici Kumo, votre clone<\/h1>/);
    expect(dans(h)).toContain("<img");
  });

  it("montre l'image de l'avatar dans sa vignette", () => {
    const h = rendre({ prenom: "Camille", nom: "Lou", mascotte: null, avatar: IMAGE });
    expect(h).toContain("Camille, voici Lou, votre clone");
    expect(dans(h)).toContain(`src="${IMAGE}"`);
    expect(dans(h)).not.toContain("<svg");
  });

  it("garde la vignette, grise avec son icône, pour un clone sans mascotte ni image", () => {
    const h = rendre({ prenom: "", nom: "", mascotte: null, avatar: null });
    expect(h).toContain("Voici votre clone");
    expect(dans(h)).toContain("bg-(--ob-place)");
    expect(dans(h)).toContain("<svg");
    expect(dans(h)).not.toContain("<img");
  });

  it("garde « Entrer » pris tant que les missions ne sont pas lues, dans le pied fixe de la carte", () => {
    const h = rendre({ prenom: "Camille", nom: "Nilo", mascotte: "Nilo", avatar: null });
    expect(h).toMatch(/<div class="ob-pied"><span class="ob-groupe"><button type="button" aria-disabled="true" aria-busy="true" class="ob-btn">Entrer<\/button>/);
  });
});
