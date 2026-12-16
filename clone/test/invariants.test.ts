// Les invariants des essais (plan 29, lot S3, test/invariants.ts) : chacun tient sur la vraie donnée, et chacun échoue sur une
// copie cassée exprès. Le contrôle des outils épinglés a ses cas cassés dans test/outils-epingles.test.ts.

import { describe, expect, it } from "vitest";
import { COUPES_REPONSE, type CoupeReponseDef } from "../commun/coupes";
import { GESTES, type Geste } from "../commun/gestes";
import { FICHIERS, type Graphe, PARTAGES, reserveAuTitulaire, WORKFLOWS } from "../commun/workflows";
import {
  ajouteUneLigneCommeW12,
  chercheUneLigneCommeW15,
  copiesAttendues,
  InvariantRompu,
  litUneTableCommeW13,
  marqueDesLisants,
  modifieUneLigneCommeW15,
  routineSansApplication,
  verifierChacun,
  verifierCopies,
  verifierCoupes,
  verifierCouverture,
  verifierOrdre,
} from "./invariants";

type Json = Record<string, any>;

const entrees = PARTAGES as Json[];
const copieDe = (nom: string): Graphe => structuredClone([...WORKFLOWS.values()].find((g) => g.id.endsWith(`.${nom}`))!);
const tous = (): Graphe[] => [...WORKFLOWS.values()];
const etape = (toolId: string) => ({ type: "tool", id: `casse-${toolId}`, toolId });

describe("les copies des workflows", () => {
  it("le catalogue porte chaque copie attendue une fois, et rien d'autre", () => {
    const attendus = copiesAttendues(FICHIERS, entrees);
    expect(attendus.length).toBe(WORKFLOWS.size);
    expect(() => verifierCopies(attendus, WORKFLOWS.keys())).not.toThrow();
  });

  it("une copie qui manque, une de trop, une en double, un spécialiste ajouté sans sa copie font échouer", () => {
    const attendus = copiesAttendues(FICHIERS, entrees);
    const reels = [...WORKFLOWS.keys()];
    expect(() => verifierCopies(attendus, reels.slice(1))).toThrow(new InvariantRompu(`copie absente : ${reels[0]}`));
    expect(() => verifierCopies(attendus, [...reels, "sales-coach.inconnu"])).toThrow(/copie en trop : sales-coach\.inconnu/);
    expect(() => verifierCopies(attendus, [...reels, reels[3]])).toThrow(/copie présente deux fois/);
    const plus = structuredClone(entrees);
    const ajoute = ["zk-steward", "sales-coach", "language-translator"].find((s) => !plus[0].specialistes.includes(s))!;
    plus[0].specialistes.push(ajoute);
    expect(() => verifierCopies(copiesAttendues(FICHIERS, plus), reels)).toThrow(new InvariantRompu(`copie absente : ${ajoute}.${plus[0].nom}`));
  });
});

describe("l'ordre d'une liste", () => {
  it("des éléments dans l'ordre, d'autres entre eux ou après ; à la suite ; jamais en tête", () => {
    const l = ["a", "b", "c", "d", "e"];
    expect(() => verifierOrdre(l, ["b", "d"])).not.toThrow();
    expect(() => verifierOrdre(l, ["b", "c"], { suivis: true, pasEnTete: true })).not.toThrow();
    expect(() => verifierOrdre(l, ["d", "b"])).toThrow(new InvariantRompu("hors de l'ordre : b"));
    expect(() => verifierOrdre(l, ["b", "x"])).toThrow(new InvariantRompu("absent : x"));
    expect(() => verifierOrdre(l, ["b", "d"], { suivis: true })).toThrow(new InvariantRompu("pas à la suite : d"));
    expect(() => verifierOrdre(l, ["a", "b"], { pasEnTete: true })).toThrow(new InvariantRompu("en tête : a"));
    expect(() => verifierOrdre(["a", "b", "a"], ["a"])).toThrow(new InvariantRompu("présent deux fois : a"));
  });
});

describe("les coupes des réponses", () => {
  const gestes = () => structuredClone([...GESTES]) as [string, Geste][];
  const coupes = () => structuredClone(COUPES_REPONSE) as Record<string, CoupeReponseDef>;

  it("chaque coupe nommée est celle de son application et de son outil, sur une lecture", () => {
    expect(() => verifierCoupes(GESTES, COUPES_REPONSE)).not.toThrow();
  });

  it("une coupe inconnue, d'un autre outil, sur une écriture, ou qu'aucun geste ne nomme font échouer", () => {
    const g = gestes();
    const pr = g.find(([n]) => n === "developpement__lire_pr")![1];
    pr.applications.github.coupe = "inconnue";
    expect(() => verifierCoupes(g, COUPES_REPONSE)).toThrow(/developpement__lire_pr\/github : coupe inconnue inconnue/);
    pr.applications.github.coupe = "notion_blocs";
    expect(() => verifierCoupes(g, COUPES_REPONSE)).toThrow(/developpement__lire_pr\/github : coupe notion_blocs d'un autre outil/);
    const h = gestes();
    (h.find(([n]) => n === "developpement__lire_pr")![1] as { genre: string }).genre = "engager";
    expect(() => verifierCoupes(h, COUPES_REPONSE)).toThrow(/developpement__lire_pr\/github : coupe sur une écriture/);
    const c = coupes();
    c.github_pr_bis = { ...c.github_pr };
    expect(() => verifierCoupes(GESTES, c)).toThrow(new InvariantRompu("coupe qu'aucun geste ne nomme : github_pr_bis"));
    // Une coupe d'une application à clé peut attendre son geste.
    c.github_pr_bis = { ...c.github_pr, cle: true };
    expect(() => verifierCoupes(GESTES, c)).not.toThrow();
  });
});

describe("les règles sur chaque workflow", () => {
  it("chacune tient sur les workflows livrés", () => {
    expect(() => verifierChacun(tous(), "marque des lisants", marqueDesLisants)).not.toThrow();
    expect(() => verifierChacun(tous(), "ajout d'une ligne comme W12", ajouteUneLigneCommeW12)).not.toThrow();
    expect(() => verifierChacun(tous(), "lecture d'une table comme W13", litUneTableCommeW13)).not.toThrow();
    expect(() => verifierChacun(tous(), "recherche d'une ligne comme W15", chercheUneLigneCommeW15)).not.toThrow();
    expect(() => verifierChacun(tous(), "modification d'une ligne comme W15", modifieUneLigneCommeW15)).not.toThrow();
    expect(() => verifierChacun(tous().filter((g) => !reserveAuTitulaire(g)), "routine sans application", routineSansApplication)).not.toThrow();
  });

  it("W14 : un workflow de routine qui appelle un geste d'application fait échouer", () => {
    const g = copieDe("decliner-contenu");
    g.graph.push(etape("geste_crm__creer_tache") as never);
    expect(() => verifierChacun([g], "routine", routineSansApplication)).toThrow(new InvariantRompu(`routine : ${g.id}`));
  });

  it("W6 : un lisant sans la marque, un lisant qui ne lit pas en premier, un marqué qui ne lit rien d'abord font échouer", () => {
    const sansMarque = copieDe("point-mensuel");
    delete sansMarque.metadata.parLeTitulaire;
    expect(() => verifierChacun([sansMarque], "marque", marqueDesLisants)).toThrow(new InvariantRompu(`marque : ${sansMarque.id}`));
    const envoiDAbord = copieDe("revue-pipeline");
    envoiDAbord.graph.unshift(etape("clone_envoyer_mail") as never);
    expect(() => verifierChacun([envoiDAbord], "marque", marqueDesLisants)).toThrow(InvariantRompu);
    const marqueSansLecture = copieDe("decliner-contenu");
    marqueSansLecture.metadata.parLeTitulaire = true;
    expect(() => verifierChacun([marqueSansLecture], "marque", marqueDesLisants)).toThrow(InvariantRompu);
  });

  it("W12 : un workflow qui lit une application avant d'ajouter une ligne fait échouer", () => {
    const g = copieDe("calendrier-editorial");
    g.graph.unshift(etape("geste_crm__affaires") as never);
    expect(() => verifierChacun([g], "W12", ajouteUneLigneCommeW12)).toThrow(new InvariantRompu(`W12 : ${g.id}`));
  });

  it("W13 : une lecture de table sans la marque, ou après un autre outil, fait échouer", () => {
    const sansMarque = copieDe("echeances-table");
    delete sansMarque.metadata.parLeTitulaire;
    expect(() => verifierChacun([sansMarque], "W13", litUneTableCommeW13)).toThrow(InvariantRompu);
    const apres = copieDe("rapport-table");
    apres.graph.unshift(etape("clone_voir_agenda") as never);
    expect(() => verifierChacun([apres], "W13", litUneTableCommeW13)).toThrow(InvariantRompu);
  });

  it("W15 : une recherche de ligne sans la marque ou après un autre outil, une modification après une lecture, font échouer", () => {
    const sansMarque = copieDe("chercher-ligne");
    delete sansMarque.metadata.parLeTitulaire;
    expect(() => verifierChacun([sansMarque], "W15", chercheUneLigneCommeW15)).toThrow(new InvariantRompu(`W15 : ${sansMarque.id}`));
    const apres = copieDe("chercher-ligne");
    apres.graph.unshift(etape("clone_voir_agenda") as never);
    expect(() => verifierChacun([apres], "W15", chercheUneLigneCommeW15)).toThrow(InvariantRompu);
    const lue = copieDe("mettre-a-jour-ligne");
    lue.graph.unshift(etape("geste_crm__affaires") as never);
    expect(() => verifierChacun([lue], "W15", modifieUneLigneCommeW15)).toThrow(new InvariantRompu(`W15 : ${lue.id}`));
  });
});

describe("la couverture des spécialistes", () => {
  it("elle tient son plancher ; un catalogue amputé passe dessous", () => {
    expect(() => verifierCouverture(tous(), { tous: 214, agents: 94 })).not.toThrow();
    const sansLesAgents = tous().filter((g) => g.metadata.parLeTitulaire === true);
    expect(() => verifierCouverture(sansLesAgents, { tous: 214, agents: 94 })).toThrow(/couverture sous son plancher : tous \d+ < 214, agents \d+ < 94/);
  });
});
