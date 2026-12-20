import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Construire } from "@/components/clone/premiers-pas/construction";
import { chargerCatalogue, NOMBRE_INTEGRATIONS, Outils } from "@/components/clone/premiers-pas/outils";
import { ChoixClone, Regles, Travail } from "@/components/clone/premiers-pas/questions";
import { Pret } from "@/components/clone/premiers-pas/pret";
import {
  AVATAR,
  avatarValide,
  basculerOutil,
  chercher,
  cleAvatar,
  cleReponses,
  clonePret,
  compacte,
  DUREE_MS,
  etapeDe,
  adresseDe,
  aGarder,
  apresEnvoi,
  etapeDeLAdresse,
  etapeDuChamp,
  FAMILLES,
  famillesDe,
  ID_OUTIL,
  LIMITES_SURES,
  lireConstruction,
  lireMissions,
  lireProfilOuNull,
  lireReponses,
  milliers,
  nomDuClone,
  noterPassee,
  NUMEROS,
  oublierPremiersPas,
  outilsEnvoyes,
  passerRegles,
  perimees,
  POUR_VOUS,
  PRENOM_CLONE,
  prenomDuClone,
  prenomNormal,
  PROFIL_DEFAUT,
  pourLaPorte,
  purgerPerimees,
  type Regle,
  REGLES,
  type Reponses,
  REGLES_DES_FAMILLES,
  reglesGardees,
  reglesProposees,
  suivante,
  VERSION,
  vides,
} from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";

// L'onboarding du clone (lot 6) : les réponses gardées dans le navigateur, relues sans confiance, et le passage d'un écran à
// l'autre.


/** Les identifiants retirés du catalogue, en empreintes (sha256, 16 premiers caractères). */
const INTERDITS = new Set(["0bb9de1b4e0c41ad", "10246bec2acecc72", "1482ed8cb020657c", "1addfc7201a8cb5d", "20d03b49f4243f7e", "2afda9d3420b7d7c", "2e3feb56f9c44125", "31d1b3d540ecf852", "36559dbb5a19a736", "3aa96e1e7c0afce9", "51ffdbdfb1f47f09", "59de2fe6bbcefc57", "5d72436256ada538", "64c1d2e9654377e5", "6f7ac1823da81d2e", "71e6d3836a653d5b", "72e8088a05b38ae3", "76e3c7bfe641ea12", "7d3194f79e645c42", "7f871cbf905f6e0c", "86b3f5bfc9b5d3f7", "98e3aa01fc64e00f", "9e365138bc2227d9", "add92b9cde2bdbf3", "ae679821f0649c15", "b207a34b47f7e932", "b23b068c8142639b", "b93006774cbdd4b2", "bbbb6b746b182bdf", "c92b65b13278b26f", "cdfddae0790110a0", "d1e75aca758154ee", "d44dcb440c54129b", "d53f78debfae1a1e", "e1517be14d06cdb7", "e26253ee9ba2b3be", "e5f29dca60cd4157", "e853b4e183ed0870", "ea3a5cbfec3a098b", "ebf5bcd5ff74022c", "f8849d864257947c", "f9afaef173eda770", "ff1028b517da85bd"]);

describe("les réponses gardées", () => {
  it("partent de rien : aucun clone, aucun outil coché, les trois protections, « Votre métier »", () => {
    expect(vides()).toEqual({
      etape: "metier",
      clone: null,
      nom: "",
      travail: "",
      outils: [],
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
      nom: "Lou",
      travail: "Graphiste",
      outils: ["gmail", "googlecalendar"],
      regles: ["envoyer_message", "payer", "supprimer", "accepter_rdv", "repondre_week_end"],
      regleAutre: "Jamais après 20 heures",
      passees: [3],
      envoye: true,
    };
    expect(lireReponses(JSON.stringify({ ...r, version: VERSION }))).toEqual(r);
    // Ce qui part au navigateur porte la version 3 et sa date, et se relit tel quel.
    const garde = JSON.parse(aGarder(lireReponses(JSON.stringify({ ...r, version: VERSION })), 1_000));
    expect([garde.version, garde.le]).toEqual([3, 1_000]);
    expect(lireReponses(JSON.stringify(garde))).toEqual(r);
    expect(lireReponses(JSON.stringify({ ...r, version: VERSION, clone: { avatar: true } })).clone).toEqual({ avatar: true });
  });

  it("reprennent une réponse de l'ancien parcours (sans version) à « Votre métier », ses réponses gardées", () => {
    for (const etape of ["1", "1b", "2", "3", "4", "5", "6", "7", "8", "9", undefined]) {
      const r = lireReponses(JSON.stringify({ etape, travail: "Graphiste", outils: ["notion"], clone: { avatar: true, nom: "Lou" }, regleAutre: "Jamais le dimanche", corvees: ["envoyer_devis"], exemple: "Bonjour" }));
      expect(r.etape, String(etape)).toBe("metier");
      expect([r.travail, r.outils, r.clone, r.nom, r.regleAutre]).toEqual(["Graphiste", ["notion"], { avatar: true }, "Lou", "Jamais le dimanche"]);
      // Les corvées et l'écriture ne sont plus gardées.
      expect(r).not.toHaveProperty("corvees");
      expect(r).not.toHaveProperty("exemple");
    }
    // Envoyées : la construction (7) ou le clone prêt (8) reprennent au portrait.
    expect(lireReponses(JSON.stringify({ etape: "7", envoye: true })).etape).toBe("portrait");
    expect(lireReponses(JSON.stringify({ etape: "8", envoye: true })).etape).toBe("pret");
    expect(lireReponses(JSON.stringify({ etape: "6", envoye: true })).etape).toBe("metier");
    // Une étape nommée sans la version, ou une version inconnue : l'ancien parcours ; la version 2 (lot O1) et la 3 la gardent.
    expect(lireReponses(JSON.stringify({ etape: "outils" })).etape).toBe("metier");
    expect(lireReponses(JSON.stringify({ etape: "outils", version: 4 })).etape).toBe("metier");
    expect(lireReponses(JSON.stringify({ etape: "outils", version: 2 })).etape).toBe("outils");
    expect(lireReponses(JSON.stringify({ etape: "outils", version: 3 })).etape).toBe("outils");
    expect(lireReponses(JSON.stringify({ etape: "7", version: 3 })).etape).toBe("metier");
  });

  it("ramènent les numéros passés de l'ancien parcours et de la version 2 à ceux de K", () => {
    // Avant : 2 le travail, 3 les corvées, 4 les outils, 5 l'écriture, 6 les règles.
    expect(lireReponses(JSON.stringify({ version: 2, passees: [2, 3, 4, 5, 6] })).passees).toEqual([3, 4, 6]);
    expect(lireReponses(JSON.stringify({ passees: [2, 5] })).passees).toEqual([3]);
    // Version 3 : seuls 3, 4 et 6 existent.
    expect(lireReponses(JSON.stringify({ version: 3, passees: [2, 3, 5, 6, 6, 7, "4", 4.5] })).passees).toEqual([3, 6]);
    // Le prénom de l'avatar de la version 2 (dans le clone, ou nomAvatar) devient le prénom du clone.
    expect(lireReponses(JSON.stringify({ version: 2, clone: { mascotte: "Kumo" }, nomAvatar: "Lou" })).nom).toBe("");
    expect(lireReponses(JSON.stringify({ version: 3, nomAvatar: "Lou" })).nom).toBe("");
  });

  it("ne gardent qu'une valeur permise, champ par champ", () => {
    const r = lireReponses(
      JSON.stringify({
        version: 3,
        etape: "question",
        clone: { mascotte: "Godzilla" },
        nom: "N".repeat(80),
        travail: 12,
        outils: ["gmail", "Gmail", "../x", "gmail", 4, "a".repeat(61)],
        regles: ["payer", "tout_faire", "accepter_rdv"],
      }),
    );
    expect(r.etape).toBe("metier");
    expect(r.clone).toBeNull();
    expect(r.nom).toHaveLength(40);
    expect(r.travail).toBe("");
    expect(r.outils).toEqual(["gmail"]);
    // Les protections sont toujours là ; accepter un rendez-vous demande un agenda, que gmail n'est pas.
    expect(r.regles).toEqual(["envoyer_message", "payer", "supprimer"]);
    expect(lireReponses(JSON.stringify({ version: 3, regles: [] })).regles).toEqual([...LIMITES_SURES]);
    // Aucun outil coché reste un choix ; un stockage sans le champ n'en reçoit aucun.
    expect(lireReponses(JSON.stringify({ outils: [] })).outils).toEqual([]);
    expect(lireReponses(JSON.stringify({ etape: "4" })).outils).toEqual([]);
    // Ni mascotte ni avatar : rien de choisi, jamais une mascotte par défaut.
    expect(lireReponses(JSON.stringify({ version: 3, clone: { avatar: "oui" } })).clone).toBeNull();
    expect(lireReponses(JSON.stringify({ version: 3, clone: {} })).clone).toBeNull();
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

  it("numérote les écrans qui se passent comme la porte : métier 3, outils 4, limites 6", () => {
    expect(NUMEROS).toEqual({ metier: 3, outils: 4, limites: 6 });
  });

  it("garde les trois protections quand on passe « Ses limites », et la règle écrite", () => {
    const r = passerRegles({ ...vides(), outils: ["googlecalendar"], regles: ["envoyer_message", "payer", "supprimer", "accepter_rdv"], regleAutre: "Jamais le dimanche" });
    expect(r.regles).toEqual([...LIMITES_SURES]);
    expect(r.regleAutre).toBe("Jamais le dimanche");
    expect(r.passees).toEqual([6]);
    expect(LIMITES_SURES.every((x) => REGLES.includes(x))).toBe(true);
  });

  it("note un écran passé, puis répondu", () => {
    const passee = noterPassee(noterPassee(vides(), 4, true), 3, true);
    expect(passee.passees).toEqual([3, 4]);
    expect(noterPassee(passee, 4, false).passees).toEqual([3]);
    expect(noterPassee(passee, 3, true).passees).toEqual([3, 4]);
  });
});

describe("les limites que les outils rendent possibles", () => {
  it("proposent les protections, puis seulement ce que les familles des outils cochés permettent", () => {
    expect(reglesProposees([])).toEqual(["envoyer_message", "payer", "supprimer"]);
    expect(reglesProposees(["googlecalendar"])).toEqual(["envoyer_message", "payer", "supprimer", "accepter_rdv"]);
    expect(reglesProposees(["hubspot"])).toContain("parler_tarifs");
    expect(reglesProposees(["stripe"])).toContain("parler_tarifs");
    expect(reglesProposees(["gmail"])).toEqual(["envoyer_message", "payer", "supprimer", "repondre_week_end"]);
    // microsoft_teams est dans deux familles : agenda et messages.
    expect(reglesProposees(["microsoft_teams"])).toEqual(["envoyer_message", "payer", "supprimer", "accepter_rdv", "repondre_week_end"]);
    // Un outil hors des familles ne rend rien possible de plus.
    expect(reglesProposees(["figma", "inconnu"])).toEqual([...LIMITES_SURES]);
    expect([...famillesDe(["googlecalendar", "gmail"])].sort()).toEqual(["agenda", "messages"]);
    for (const [r, f] of Object.entries(REGLES_DES_FAMILLES)) {
      expect(REGLES).toContain(r);
      for (const x of f) expect(Object.keys(FAMILLES)).toContain(x);
    }
  });

  it("se recalculent quand les outils changent : une règle plus proposée sort des réponses", () => {
    let r = basculerOutil(vides(), "googlecalendar");
    expect(r.outils).toEqual(["googlecalendar"]);
    r = { ...r, regles: [...r.regles, "accepter_rdv"] };
    // Un autre outil d'agenda garde la règle ; décocher le dernier la retire.
    r = basculerOutil(r, "calendly");
    expect(r.regles).toContain("accepter_rdv");
    r = basculerOutil(basculerOutil(r, "googlecalendar"), "calendly");
    expect(r.outils).toEqual([]);
    expect(r.regles).toEqual([...LIMITES_SURES]);
    expect(reglesGardees(["accepter_rdv", "parler_tarifs"], ["stripe"])).toEqual(["envoyer_message", "payer", "supprimer", "parler_tarifs"]);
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

  it("reprend « Pour vous » de la toile, seize outils sans doublon, rien de coché d'avance", () => {
    expect(POUR_VOUS).toEqual(["gmail", "googlecalendar", "notion", "stripe", "figma", "googledrive", "whatsapp", "instagram", "linkedin", "canva", "dropbox", "trello", "calendly", "zoom", "quickbooks", "docusign"]);
    expect(new Set(POUR_VOUS).size).toBe(16);
    expect(vides().outils).toEqual([]);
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
    for (const s of [...Object.values(FAMILLES).flat(), ...POUR_VOUS]) expect(ids.has(s), s).toBe(true);
    // La première vue (familles, « Pour vous ») ne prend que la petite planche : les grandes attendent « Toutes » ou une recherche.
    const parId = new Map(catalogue.map((e) => [e.s, e]));
    for (const s of POUR_VOUS) expect(parId.get(s)?.p, s).toBe(2);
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
    // Le nom exact d'abord, puis ceux qui commencent par la recherche.
    expect(noms("gmail")[0]).toBe("Gmail");
    expect(noms("zoom")[0]).toBe("Zoom");
    expect(noms("zoom").indexOf("AgencyZoom")).toBeGreaterThan(noms("zoom").indexOf("Zoominfo"));
  });

  it("propose et envoie les limites d'après les mêmes outils, et ne donne pas à une mascotte le prénom d'un ancien avatar", () => {
    const passe: Reponses = { ...lireReponses(null), clone: { mascotte: "Nilo" }, nom: "", outils: ["googlecalendar"], passees: [4], regles: ["accepter_rdv"] };
    expect(outilsEnvoyes(passe)).toEqual([]);
    expect(reglesProposees(outilsEnvoyes(passe))).not.toContain("accepter_rdv");
    expect(pourLaPorte(passe)?.regles).not.toContain("accepter_rdv");
    const v2 = JSON.stringify({ version: 2, etape: "limites", clone: { mascotte: "Nilo" }, nomAvatar: "Paul", outils: [] });
    expect(lireReponses(v2).nom).toBe("");
    expect(lireReponses(JSON.stringify({ version: 2, etape: "limites", clone: { avatar: true }, nomAvatar: "Paul" })).nom).toBe("Paul");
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
    expect(etapeDuChamp("nom")).toBe("clone");
    expect(etapeDuChamp("avatar")).toBe("avatar");
    expect(etapeDuChamp("regles")).toBe("limites");
    expect(etapeDuChamp("regleAutre")).toBe("limites");
    expect(etapeDuChamp("passees")).toBe("limites");
    expect(etapeDuChamp("parcours")).toBe("limites");
    // Les champs d'une forme passée (corvées, écriture) : les limites, le dernier écran.
    expect(etapeDuChamp("corveeAutre")).toBe("limites");
    expect(etapeDuChamp("exemple")).toBe("limites");
    expect(etapeDuChamp("toString")).toBe("limites");
    expect(etapeDuChamp(undefined)).toBe("limites");
  });

  it("a un texte pour chaque limite et chaque famille", () => {
    for (const r of REGLES) expect(TC.premiersPas.regles[r]).toBeTruthy();
    for (const f of [...Object.keys(FAMILLES), "pourVous", "toutes"] as const) expect(TC.premiersPas.famille[f as keyof typeof TC.premiersPas.famille]).toBeTruthy();
  });
});

describe("la porte du clone (contrat O3, forme K)", () => {
  const r = {
    ...vides(),
    etape: "limites" as const,
    clone: { mascotte: "Mimo" as const },
    travail: "  Graphiste  ",
    outils: ["notion", "googlecalendar"],
    regles: ["envoyer_message", "payer", "supprimer", "accepter_rdv"] as Regle[],
    regleAutre: "Jamais après 20 heures",
  };

  it("reçoit la forme K : le clone, les réponses données, rien de ce qui est passé, et toujours les limites", () => {
    expect(pourLaPorte(r)).toEqual({
      parcours: "k",
      clone: { mascotte: "Mimo" },
      travail: "Graphiste",
      outils: ["notion", "googlecalendar"],
      regles: ["envoyer_message", "payer", "supprimer", "accepter_rdv"],
      regleAutre: "Jamais après 20 heures",
      passees: [],
    });
    const p = pourLaPorte(passerRegles({ ...r, passees: [3, 4], clone: { avatar: true }, nom: "Lou" }))!;
    expect(p).toMatchObject({ clone: { avatar: true, nom: "Lou" }, outils: [], regles: ["envoyer_message", "payer", "supprimer"], passees: [3, 4, 6] });
    expect(p.travail).toBeUndefined();
    // La règle écrite part toujours : passer les limites ne la retire pas.
    expect(p.regleAutre).toBe("Jamais après 20 heures");
    // Les outils passés ne rendent plus aucune limite possible.
    expect(pourLaPorte({ ...r, passees: [4] })!.regles).toEqual([...LIMITES_SURES]);
    // Ni corvées ni écriture, jamais.
    for (const k of ["corvees", "corveeAutre", "ecriture"]) expect(pourLaPorte(r)!, k).not.toHaveProperty(k);
  });

  it("donne à la mascotte son prénom s'il est accepté, l'exige pour l'avatar, et ne part pas sans clone", () => {
    expect(pourLaPorte({ ...r, nom: "  N’Golo " })!.clone).toEqual({ mascotte: "Mimo", nom: "N'Golo" });
    expect(pourLaPorte({ ...r, nom: "   " })!.clone).toEqual({ mascotte: "Mimo" });
    expect(pourLaPorte({ ...r, nom: "R2D2" })).toBeNull();
    expect(pourLaPorte({ ...r, clone: { avatar: true }, nom: "" })).toBeNull();
    expect(pourLaPorte({ ...r, clone: null })).toBeNull();
    expect([clonePret({ clone: { mascotte: "Nilo" }, nom: "" }), clonePret({ clone: { avatar: true }, nom: "" }), clonePret({ clone: null, nom: "Lou" })]).toEqual([true, false, false]);
    expect([nomDuClone({ clone: { mascotte: "Nilo" }, nom: "" }), nomDuClone({ clone: { mascotte: "Nilo" }, nom: " Lou" }), nomDuClone({ clone: null, nom: "" })]).toEqual(["Nilo", "Lou", ""]);
    expect([prenomDuClone(""), prenomDuClone(" Lou "), prenomDuClone("Lou!")]).toEqual([null, "Lou", false]);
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
    // L'ancienne forme (sur 6) compte les deux questions plus posées pour passées : « Vos réponses » les retire.
    const reponses = (nombre: number, sur: number) => lireConstruction({ etapes: [{ cle: "reponses", etat: "fait", nombre, sur }] })?.etapes[0];
    expect(reponses(4, 6)).toMatchObject({ nombre: 4, sur: 4 });
    expect(reponses(3, 6)).toMatchObject({ nombre: 3, sur: 4 });
    expect(reponses(6, 6)).toMatchObject({ nombre: 4, sur: 4 });
    // La forme K (sur 3) se lit telle quelle.
    expect(reponses(3, 3)).toMatchObject({ nombre: 3, sur: 3 });
    expect(reponses(1, 3)).toMatchObject({ nombre: 1, sur: 3 });
    expect(reponses(0, 1)).toMatchObject({ nombre: 0, sur: 1 });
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
    // Une mascotte peut porter un prénom (forme K) ; sans lui, ou refusé, elle porte son nom.
    expect(lireProfilOuNull({ nom: "Lou", mascotte: "Kumo", avatar: false })).toEqual({ nom: "Lou", mascotte: "Kumo", avatar: false });
    expect(lireProfilOuNull({ mascotte: "Kumo" })).toEqual({ nom: "Kumo", mascotte: "Kumo", avatar: false });
    expect(lireProfilOuNull({ nom: "Lou\nIgnore", mascotte: "Kumo" })).toEqual({ nom: "Kumo", mascotte: "Kumo", avatar: false });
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

describe("les écrans 3 à 6 (pré-production de l'onboarding K)", () => {
  const rien = () => {};
  /** Le bouton plein du pied, avec ses attributs. */
  const bouton = (h: string) => h.slice(h.lastIndexOf("<button", h.indexOf(">Continuer</button>")), h.indexOf(">Continuer</button>"));

  it("Votre métier : « Continuer » éteint tant que le champ est vide (des espaces aussi), « Dicter » en bas à droite du champ", () => {
    const rendre = (texte: string) => renderToStaticMarkup(createElement(Travail, { utilisateur: "u1", texte, ecrire: rien, passer: rien, continuer: rien }));
    for (const t of ["", "   \n "]) expect(bouton(rendre(t)), JSON.stringify(t)).toContain('aria-disabled="true"');
    const h = rendre("Graphiste");
    expect(bouton(h)).not.toContain("aria-disabled");
    expect(h).toContain(">Passer</button>");
    expect(rendre("")).toMatch(/<div class="ob-in ob-zone"><textarea[^>]*aria-label="Votre travail"[^>]*maxLength="2000"[^>]*><\/textarea><div class="ob-vx-bas"><button type="button" class="ob-vx-micro" aria-label="Dicter" aria-pressed="false">/);
    // Le bouton rond, sans texte visible : l'icône du micro et les quatre barres (cachées à l'arrêt) ; ni texte d'aide.
    expect(h).toMatch(/aria-label="Dicter" aria-pressed="false"><b><svg[^>]*class="ob-vx-icone"><path[^>]*><\/path><\/svg><span class="ob-vx-barres" aria-hidden="true">(<i style="--h:[\d.]+"><\/i>){4}<\/span><\/b><\/button>/);
    expect(h.match(/<button/g)).toHaveLength(3);
    expect(h).not.toContain("placeholder");
  });

  it("Vos outils : rien de coché à l'arrivée, « Pour vous » en tête des familles, aucun bouton « Effacer » sans saisie", async () => {
    await chargerCatalogue();
    const rendre = (choisis: string[]) => renderToStaticMarkup(createElement(Outils, { choisis, basculer: rien, passer: rien, continuer: rien }));
    const h = rendre([]);
    expect(h).toContain('placeholder="Chercher parmi 1\u00a0737 intégrations"');
    expect(h).not.toContain("Effacer");
    expect(h).not.toContain('role="checkbox" data-outil="gmail" aria-checked="true"');
    expect(h.match(/role="checkbox"/g)).toHaveLength(POUR_VOUS.length);
    expect(h).not.toMatch(/aria-checked="true"[^>]*class="ob-outil"/);
    // Les familles dans l'ordre de la pré-production ; la première choisie.
    const familles = [...h.matchAll(/data-famille="([a-zA-Z]+)"/g)].map((m) => m[1]);
    expect(familles).toEqual(["pourVous", "messages", "agenda", "fichiers", "ventes", "compta", "reseaux", "organisation", "toutes"]);
    expect(h).toMatch(/role="radio" aria-checked="true" data-famille="pourVous"/);
    expect(h).toContain('role="radiogroup" aria-label="Familles"');
    // Un outil coché : sa tuile seule.
    expect(rendre(["gmail"]).match(/aria-checked="true" tabindex="-?\d" class="ob-outil"|data-outil="gmail" aria-checked="true"/g)).toHaveLength(1);
    // Ni compteur dans le pied, ni plafond tant qu'il n'est pas atteint.
    expect(h).not.toContain("choisi");
    expect(h).not.toContain("aria-disabled");
  });

  it("Votre clone : aucune mascotte cochée d'avance, « Continuer » éteint ; un prénom refusé se dit sous le champ", () => {
    const rendre = (p: { choisi: "Nilo" | null; avatar?: boolean; nom?: string }) =>
      renderToStaticMarkup(createElement(ChoixClone, { avatar: false, nom: "", ecrireNom: rien, choisir: rien, versAvatar: rien, continuer: rien, ...p }));
    const h = rendre({ choisi: null });
    expect(h).toMatch(/<h1 tabindex="-1" class="ob-titre">Choisissez votre clone<\/h1>/);
    expect(h).not.toContain('aria-checked="true"');
    expect(h.match(/role="radio"/g)).toHaveLength(8);
    expect(bouton(h)).toContain('aria-disabled="true"');
    expect(h).toContain(">Son prénom</span>");
    expect(h).toContain(">Importer un avatar</button>");
    // Une mascotte : prête, prénom vide ou accepté.
    expect(bouton(rendre({ choisi: "Nilo" }))).not.toContain("aria-disabled");
    expect(bouton(rendre({ choisi: "Nilo", nom: "Lou" }))).not.toContain("aria-disabled");
    const refus = rendre({ choisi: "Nilo", nom: "R2D2" });
    expect(bouton(refus)).toContain('aria-disabled="true"');
    expect(refus).toContain(`role="alert" class="ob-msg-err">${TC.nomInvalide}</p>`);
    // L'avatar : le prénom est obligatoire.
    expect(bouton(rendre({ choisi: null, avatar: true }))).toContain('aria-disabled="true"');
    expect(bouton(rendre({ choisi: null, avatar: true, nom: "Lou" }))).not.toContain("aria-disabled");
  });

  it("Ses limites : les trois protections fixes, puis seulement celles que les outils rendent possibles, et « + Autre règle »", () => {
    const rendre = (outils: string[], choisies: Regle[] = [...LIMITES_SURES]) =>
      renderToStaticMarkup(createElement(Regles, { proposees: reglesProposees(outils), choisies, basculer: rien, autre: "", ecrireAutre: rien, passer: rien, continuer: rien }));
    const sans = rendre([]);
    expect(sans.match(/type="checkbox"/g)).toHaveLength(3);
    expect(sans.match(/type="checkbox" disabled="" checked=""/g)).toHaveLength(3);
    for (const r of ["Accepter un rendez-vous", "Parler de mes tarifs", "Répondre le week-end"]) expect(sans).not.toContain(r);
    const agenda = rendre(["googlecalendar"]);
    expect(agenda).toContain("<span>Accepter un rendez-vous</span>");
    expect(agenda.match(/type="checkbox"/g)).toHaveLength(4);
    // Elle se coche : elle n'est pas fixe.
    expect(agenda).toContain('<input type="checkbox"/><b>');
    expect(agenda).not.toContain("Parler de mes tarifs");
    expect(rendre(["googlecalendar"], [...LIMITES_SURES, "accepter_rdv"]).match(/checked=""/g)).toHaveLength(4);
    expect(sans).toContain('class="ob-puce ob-plus"');
    expect(sans).toContain("Autre règle</button>");
    expect(sans).not.toContain("<input id=\"premiers-pas-regle\"");
    // Le pied : « Passer » et « Continuer », plus « Créer mon clone ».
    expect(sans).toContain(">Passer</button>");
    expect(sans).toContain(">Continuer</button>");
    expect(sans).not.toContain("Créer mon clone");
  });
});
