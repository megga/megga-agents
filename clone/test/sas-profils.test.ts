// Les règles du sas en commun (commun/autonomie.ts, sas-outils.ts, sas-arguments.ts) sous leurs deux profils : ce qu'un
// titulaire voit d'une règle, ce qu'une entreprise en voit. Les attaques contre le profil « entreprise » sont dans
// sas-attaques-entreprise.test.ts. Tout est pur : ni base, ni réseau. Les personnes et les numéros sont inventés.

import { describe, expect, it } from "vitest";
import * as autonomie from "../commun/autonomie";
import * as bornes from "../commun/bornes";
import * as domaines from "../commun/domaines";
import * as sasArguments from "../commun/sas-arguments";
import * as sasOutils from "../commun/sas-outils";
import type { Connu } from "../commun/modele";
import type { OutilTiers } from "../commun/tiers";
import { CONCEPTS_A } from "../passerelle/src/classes";
import * as autonomieTitulaire from "../src/titulaire/autonomie";
import * as bornesTitulaire from "../src/titulaire/bornes";
import * as domainesTitulaire from "../src/titulaire/domaines";
import type { Magasin } from "../src/titulaire/magasin";
import * as tiersTitulaire from "../src/titulaire/tiers";

/** La personne qui écrit à l'entreprise, inventée. */
const CONNUS: Connu[] = [
  { valeur: "Camille Exemple", genre: "personne" },
  { valeur: "+41 79 555 01 23", genre: "telephone" },
  { valeur: "camille@exemple.ch", genre: "courriel" },
];

/** Un titulaire qui ne tient que ses valeurs connues, et compte ses lectures. */
function titulaire(connus: Connu[] = CONNUS) {
  const m = { lectures: 0, connus: async () => (m.lectures++, connus) };
  return m as unknown as Magasin & { lectures: number };
}

const outil = (nom: string, reste: Partial<sasOutils.OutilGarde> = {}): sasOutils.OutilGarde => ({
  modele: `t_accueil__${nom}`,
  nom,
  description: `Rend ${nom}`,
  schema: { type: "object", properties: { service: { type: "string" } } },
  genre: "lire",
  ...reste,
});

describe("la réponse à un message reçu", () => {
  const recu = { personne: "p-1", conversation: "c-1" };
  const reponse: autonomie.ReponseEntreprise = { texte: "Nous ouvrons à 9 h.", personne: "p-1", conversation: "c-1", recu, regles: [], pause: false, controlee: true };

  it("titulaire : proposée, jamais envoyée seule, même au curseur « agir »", () => {
    const agir = Object.fromEntries(autonomie.DOMAINES.map((d) => [d, autonomie.niveauxDuCurseur("agir")])) as autonomie.Autonomie;
    const d = autonomie.decider({ domaine: "mails", genre: "envoyer", origine: "contenu", inconnus: [], dejaFait: true, texte: reponse.texte }, agir, [], false);
    expect(d).toMatchObject({ decision: "proposer", cle: "message_recu" });
  });

  it("entreprise : part seule, à la personne qui a écrit, dans sa conversation, une fois contrôlée", () => {
    expect(autonomie.reponseEntreprise(reponse)).toEqual({ part: true });
  });

  it("entreprise : une règle qui ne touche pas la réponse la laisse partir", () => {
    expect(autonomie.reponseEntreprise({ ...reponse, regles: [{ id: 1, motif: "remise|rabais" }] })).toEqual({ part: true });
  });

  it("entreprise : chaque refus a sa clé, d'une liste fermée", () => {
    const cles = [
      autonomie.reponseEntreprise({ ...reponse, pause: true }),
      autonomie.reponseEntreprise({ ...reponse, regles: [{ id: 1, motif: "ouvrons" }] }),
      autonomie.reponseEntreprise({ ...reponse, personne: "p-2" }),
      autonomie.reponseEntreprise({ ...reponse, conversation: "c-2" }),
      autonomie.reponseEntreprise({ ...reponse, controlee: false }),
    ].map((x) => (x.part ? "part" : x.cle));
    expect(cles).toEqual(["pause", "regle", "autre_personne", "autre_conversation", "non_controlee"]);
    for (const c of cles) expect(autonomie.CLES_REPONSE_ENTREPRISE).toContain(c);
  });
});

describe("le niveau", () => {
  it("titulaire : aucun outil tiers au niveau strict", () => {
    expect(sasOutils.outilsTiersPermis("standard", "titulaire")).toBe(true);
    expect(sasOutils.outilsTiersPermis("strict", "titulaire")).toBe(false);
  });

  it("entreprise : le niveau strict ne parle que des modèles", () => {
    expect(sasOutils.outilsTiersPermis("standard", "entreprise")).toBe(true);
    expect(sasOutils.outilsTiersPermis("strict", "entreprise")).toBe(true);
  });
});

describe("le genre d'un outil", () => {
  const lu: OutilTiers = { nom: "creneaux_libres", description: "Les créneaux libres", schema: {}, annotations: { readOnlyHint: true } };

  it("titulaire : le classement du catalogue ; sans lui, « engager », quoi que dise le serveur", () => {
    expect(sasOutils.genreTiers(lu)).toBe("engager");
    expect(sasOutils.genreTiers(lu, { id: "x", nom: "X", url: "https://x.exemple/mcp", genres: { creneaux_libres: "lire" } })).toBe("lire");
  });

  it("entreprise : « lire » pour un geste que MEGGA a nommé, « engager » pour tout autre", () => {
    expect(sasOutils.genreEntreprise(lu, ["creneaux_libres"])).toBe("lire");
    expect(sasOutils.genreEntreprise(lu, ["horaires"])).toBe("engager");
    expect(sasOutils.genreEntreprise(lu, [])).toBe("engager");
  });
});

describe("la liste relue avant chaque appel", () => {
  it("les deux profils : les mêmes fonctions, au même objet", () => {
    expect(tiersTitulaire.couvre).toBe(sasOutils.couvre);
    expect(tiersTitulaire.empreinte).toBe(sasOutils.empreinte);
  });

  it("titulaire et entreprise : un ajout couvre, un changement non", () => {
    const [a, b] = [outil("horaires"), outil("tarifs")];
    expect(sasOutils.couvre([a], [a, b])).toBe(true);
    expect(sasOutils.couvre([a, b], [a])).toBe(false);
    expect(sasOutils.couvre([a], [{ ...a, description: "Autre" }])).toBe(false);
  });
});

describe("un geste après un contenu reçu", () => {
  const horaires = outil("horaires");
  const geste: sasOutils.GesteEntreprise = {
    pause: false,
    adresse: "https://gestes.exemple.ch/mcp",
    declaree: "https://gestes.exemple.ch/mcp",
    gardee: [horaires],
    relue: [horaires],
    modele: horaires.modele,
    lectures: ["horaires"],
    arguments: { service: "laser" },
    connus: CONNUS,
  };

  it("entreprise : une lecture nommée part sans accord vers l'adresse déclarée", () => {
    expect(sasOutils.gesteEntreprise(geste)).toEqual({ part: true });
  });

  it("entreprise : chaque refus a sa clé, dans l'ordre des conditions", () => {
    const cles = [
      { ...geste, pause: true },
      { ...geste, adresse: "https://autre.exemple.ch/mcp" },
      { ...geste, relue: [] },
      { ...geste, modele: "t_accueil__inconnu" },
      { ...geste, lectures: [] },
      { ...geste, gardee: [{ ...horaires, genre: "engager" as const }], relue: [{ ...horaires, genre: "engager" as const }] },
      { ...geste, arguments: { limite: 3 } },
      { ...geste, arguments: { service: "mot de passe" } },
      { ...geste, arguments: { service: "Camille Exemple" } },
    ].map((g) => sasOutils.gesteEntreprise(g)).map((x) => (x.part ? "part" : x.cle));
    expect(cles).toEqual(["pause", "adresse", "liste_changee", "geste_inconnu", "geste_non_nomme", "pas_une_lecture", "argument_inconnu", "donnee_sensible", "personne"]);
    expect([...sasOutils.CLES_GESTE_ENTREPRISE]).toEqual(cles);
  });
});

describe("les arguments", () => {
  it("titulaire : un mot de santé est refusé, une valeur connue attend, le reste est libre", async () => {
    expect(await tiersTitulaire.filtre(titulaire(), "grossesse")).toBe("refus");
    expect(await tiersTitulaire.filtre(titulaire(), "Camille")).toBe("personnel");
    expect(await tiersTitulaire.filtre(titulaire(), "Liste de courses")).toBe("libre");
  });

  it("titulaire : ses valeurs connues ne sont lues qu'après un verdict autre que « refus », une fois", async () => {
    const m = titulaire();
    expect(await tiersTitulaire.filtre(m, "mot de passe Tournesol-8841")).toBe("refus");
    expect(m.lectures).toBe(0);
    await tiersTitulaire.filtre(m, "Last Month", { reste: "", valeurs: ["Last Month"] });
    expect(m.lectures).toBe(1);
  });

  it("titulaire : une valeur de liste ne passe pas pour un nom propre, un nom si", async () => {
    expect(await tiersTitulaire.filtre(titulaire(), "Last Month")).toBe("personnel");
    expect(await tiersTitulaire.filtre(titulaire(), "Last Month", { reste: "", valeurs: ["Last Month"] })).toBe("libre");
    expect(await tiersTitulaire.filtre(titulaire(), "Doris\nDay", { reste: "Doris", valeurs: ["Day"] })).toBe("personnel");
  });

  it("entreprise : un mot de santé seul part, sous toutes ses écritures courantes", () => {
    for (const service of [
      "grossesse", "Allergie", "traitement du cancer", "cancer", "dépression", "ordonnance", "médecin", "diabète", "arrêt de travail", "handicap", "chirurgie",
      "Ärztin", "künstliche Befruchtung", "sage-femme", "anti-dépresseurs", "hospital", "VIH", "allergic to peanuts", "certificat_medical", "suiviPsychologique", "prise  de sang",
      "gros\u200Bsesse", "ｇｒｏｓｓｅｓｓｅ",
    ])
      expect([service, sasArguments.filtreEntreprise({ service }, CONNUS)]).toEqual([service, "libre"]);
    expect(sasArguments.filtreEntreprise({ motif_medical: "allergie", suiviMedical: "asthme" }, CONNUS)).toBe("libre");
  });

  it("entreprise : des arguments ordinaires partent", () => {
    for (const e of [
      { service: "laser", date: "2027-01-14", heure: "14:30", langue: "fr" },
      { service: "Épilation laser", duree: 45, actif: true, options: null },
      { date: "14.01.2027", heure: "14h30", langue: "français" },
      { debut: "2027-01-14T14:30:00+01:00", fin: "2027-01-14T15:00:00+01:00" },
      { numero_dossier: "D-4821" },
      // Les noms que le contrat conseille (docs/clone-agent/32-contrat-gestes.md), avec un numéro long.
      { numero_dossier: "48213" },
      { numero_dossier: "D-48213" },
      { numero_commande: "482135" },
      { numero_facture: "2030-00123" },
      { numero_dossier: "2026-00123" },
      { nom: "peeling", id: 12, name: "peeling" },
      { filtres: { jours: ["lundi", "mardi"], semaine: 3 } },
      {},
    ])
      expect([e, sasArguments.filtreEntreprise(e, CONNUS)]).toEqual([e, "libre"]);
  });

  it("entreprise : la liste des concepts ouverts existe toute dans CONCEPTS_A, et tout autre concept est fermé", () => {
    const noms = CONCEPTS_A.map((c) => c.concept);
    expect(sasArguments.CONCEPTS_OUVERTS_ENTREPRISE).toHaveLength(19);
    expect(sasArguments.CONCEPTS_OUVERTS_ENTREPRISE.filter((c) => !noms.includes(c))).toEqual([]);
    expect(noms.filter((c) => !sasArguments.CONCEPTS_OUVERTS_ENTREPRISE.includes(c))).toEqual([
      "violences", "avocat", "huissier", "procès", "tribunal", "plainte", "litige", "mise en demeure", "garde à vue", "condamnation", "divorce et famille",
      "succession", "enfants mineurs", "rémunération et aides d'une personne", "appartenance syndicale", "convictions religieuses", "opinions politiques",
      "orientation et identité de genre",
    ]);
  });
});

describe("le code d'un titulaire et le profil « entreprise »", () => {
  const COMMUNS = { autonomie, bornes, domaines, sasArguments, sasOutils };
  const DU_PROFIL = Object.values(COMMUNS).flatMap((m) => Object.keys(m)).filter((n) => /entreprise/i.test(n));
  // @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
  const SOURCES = import.meta.glob("../src/**/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

  it("aucun fichier de src/ ne nomme une fonction du profil", () => {
    expect(DU_PROFIL.sort()).toEqual([
      "CLES_GESTE_ENTREPRISE", "CLES_REPONSE_ENTREPRISE", "CONCEPTS_OUVERTS_ENTREPRISE", "filtreEntreprise", "genreEntreprise", "gesteEntreprise", "refusEntreprise", "reponseEntreprise",
    ]);
    expect(Object.keys(SOURCES).length).toBeGreaterThan(30);
    for (const [chemin, texte] of Object.entries(SOURCES)) {
      expect([chemin, DU_PROFIL.filter((n) => texte.includes(n))]).toEqual([chemin, []]);
      expect([chemin, [...texte.matchAll(/outilsTiersPermis\([^;]*"entreprise"/g)].length]).toEqual([chemin, 0]);
    }
  });

  it("les fichiers d'origine réexportent par une liste nommée, et rien du profil", () => {
    for (const f of ["autonomie", "tiers", "bornes", "domaines"]) {
      const texte = SOURCES[`../src/titulaire/${f}.ts`];
      expect([f, /export \* /.test(texte)]).toEqual([f, false]);
      expect([f, /from "\.\.\/\.\.\/commun\//.test(texte)]).toEqual([f, true]);
    }
    for (const m of [autonomieTitulaire, tiersTitulaire, bornesTitulaire, domainesTitulaire]) expect(Object.keys(m).filter((n) => /entreprise/i.test(n))).toEqual([]);
  });

  it("ce qu'ils réexportent est la règle commune, jamais une copie", () => {
    const memes = (origine: Record<string, unknown>, commun: Record<string, unknown>) => Object.keys(origine).filter((n) => n in commun && origine[n] !== commun[n]);
    expect(memes(autonomieTitulaire, autonomie)).toEqual([]);
    expect(memes(bornesTitulaire, bornes)).toEqual([]);
    expect(memes(domainesTitulaire, domaines)).toEqual([]);
    expect(memes(tiersTitulaire, { ...sasOutils, ...sasArguments })).toEqual([]);
    expect(Object.keys(autonomieTitulaire).sort()).toEqual([
      "CLES_DECISION", "DOMAINES", "DOMAINES_CURSEUR", "GENRES", "NIVEAUX", "autonomieDeDepart", "decider", "distance", "niveauxDuCurseur", "normaliser", "positionDuCurseur", "termesDuMotif",
    ]);
    expect(Object.keys(bornesTitulaire).sort()).toEqual(["EXTENSIONS", "formeLien", "hoteEcrit", "liens", "liensInconnus", "liensNonEcrits"]);
    expect(Object.keys(domainesTitulaire)).toEqual(["estDomaine"]);
  });
});
