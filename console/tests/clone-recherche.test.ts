import { describe, expect, it } from "vitest";
import { SECTIONS } from "@/components/clone/sections-reglages";
import {
  cheminReglages,
  cleRecentes,
  debutMot,
  garderRecente,
  lignesApplications,
  cibleDocument,
  cibleMessage,
  lignesConversation,
  lignesPortrait,
  lignesReglages,
  lireRecentes,
  morceaux,
  motsDe,
  noteApplication,
  noter,
  oublierRecentes,
  plat,
  ranger,
  retirerRecente,
  sansExtension,
  vueSection,
} from "@/lib/clone-recherche";
import { TS } from "@/lib/admin/textes-securite";
import { TC } from "@/lib/textes-clone";

// La recherche du logiciel (planche Recherche) : la note, le gras et les recherches récentes, comme le script de la planche.

const C = cleRecentes("compte-a");

class Memoire {
  m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

describe("recherche : chercher", () => {
  it("compare sans accents ni majuscules, lettre pour lettre", () => {
    expect(plat("Éléonore")).toBe("eleonore");
    expect(plat("l’agenda")).toBe("l'agenda");
    expect(plat("Éa😀b").length).toBe([..."Éa😀b"].length);
  });

  it("veut que chaque mot commence un mot du texte", () => {
    expect(debutMot("marc rossi", "marc")).toBe(true);
    expect(debutMot("refuser les demarchages", "marc")).toBe(false);
    expect(noter(motsDe("marc"), "Refuser les démarchages", "")).toBe(-1);
    expect(noter(motsDe("marc"), "Marc Rossi", "")).toBe(3);
  });

  it("note le titre qui commence, puis les mots du titre, puis le reste", () => {
    const m = motsDe("contenu createur");
    expect(noter(m, "Créateur de contenu", "")).toBe(2);
    expect(noter(motsDe("createur"), "Créateur de contenu", "")).toBe(3);
    expect(noter(motsDe("image"), "Gardien de marque", "Garde votre image cohérente partout")).toBe(0);
    expect(noter([], "Tout", "")).toBe(-1);
  });

  it("tient œ, ø ou ß pour des lettres, et un texte décomposé pour le même", () => {
    expect(noter(motsDe("ur"), "Sœur", "")).toBe(-1);
    expect(noter(motsDe("ecole"), "e\u0301cole", "")).toBe(3);
    expect(morceaux(motsDe("ecole"), "e\u0301cole")).toEqual([{ t: "\u00e9cole", m: true }]);
  });

  it("une seule lettre ne cherche que le début des titres", () => {
    expect(noter(motsDe("g"), "Gardien de marque", "")).toBe(3);
    expect(noter(motsDe("m"), "Gardien de marque", "")).toBe(2);
    expect(noter(motsDe("i"), "Gardien de marque", "image")).toBe(-1);
  });

  it("range les mieux notés d'abord, l'ordre d'origine ensuite, sans ceux qui manquent", () => {
    const l = ranger([
      { k: "a", note: 0 },
      { k: "b", note: 3 },
      { k: "c", note: -1 },
      { k: "d", note: 3 },
    ]);
    expect(l.map((x) => x.k)).toEqual(["b", "d", "a"]);
  });
});

describe("recherche : le gras", () => {
  it("marque les mots trouvés, au début d'un mot seulement", () => {
    expect(morceaux(motsDe("mar"), "Marc et le démarchage")).toEqual([
      { t: "Mar", m: true },
      { t: "c et le démarchage", m: false },
    ]);
  });

  it("garde le texte d'origine, accents compris", () => {
    const l = morceaux(motsDe("ele"), "Éléonore");
    expect(l.map((p) => p.t).join("")).toBe("Éléonore");
    expect(l[0]).toEqual({ t: "Élé", m: true });
  });

  it("un long texte commence un peu avant le premier mot trouvé", () => {
    const texte = `${"mot ".repeat(30)}facture de novembre`;
    const l = morceaux(motsDe("facture"), texte, 54);
    expect(l[0]!.t).toBe("… ");
    expect(l.find((p) => p.m)?.t).toBe("facture");
  });

  it("sans mot trouvé, rend le texte entier", () => {
    expect(morceaux(motsDe("zz"), "  Bonjour  Camille ")).toEqual([{ t: "Bonjour Camille", m: false }]);
  });
});

describe("recherche : les sections", () => {
  it("montrent quelques lignes, puis « Voir les N » ou « Voir plus » au-delà du plafond", () => {
    expect(vueSection(2, 3, 200, false)).toEqual({ vus: 2, voir: null });
    expect(vueSection(10, 3, 200, false)).toEqual({ vus: 3, voir: 10 });
    expect(vueSection(10, 3, 200, true)).toEqual({ vus: 10, voir: null });
    expect(vueSection(283, 3, 60, false)).toEqual({ vus: 3, voir: "plus" });
    expect(vueSection(283, 3, 60, true)).toEqual({ vus: 60, voir: null });
  });

  it("ont les textes de la planche", () => {
    expect(TC.recherche.voirLes(12)).toBe("Voir les 12");
    expect(TC.recherche.retirer("julie")).toBe("Retirer « julie »");
  });
});

describe("recherche : les recherches récentes", () => {
  it("gardent les cinq dernières, la plus récente en tête, sans doublon d'accent ou de majuscule", () => {
    const s = new Memoire();
    for (const q of ["un", "deux", "trois", "quatre", "cinq", "six"]) garderRecente(s, C, q);
    expect(lireRecentes(s, C)).toEqual(["six", "cinq", "quatre", "trois", "deux"]);
    garderRecente(s, C, "Quatre ");
    expect(lireRecentes(s, C)).toEqual(["Quatre", "six", "cinq", "trois", "deux"]);
  });

  it("se retirent une à une", () => {
    const s = new Memoire();
    garderRecente(s, C, "julie");
    garderRecente(s, C, "marc");
    retirerRecente(s, C, "julie");
    expect(lireRecentes(s, C)).toEqual(["marc"]);
  });

  it("ignorent une valeur abîmée ou étrangère", () => {
    const s = new Memoire();
    s.setItem(C, "pas du json");
    expect(lireRecentes(s, C)).toEqual([]);
    s.setItem(C, JSON.stringify(["a", 3, null, "", "b", "a", "x".repeat(900)]));
    expect(lireRecentes(s, C)).toEqual(["a", "b", "x".repeat(200)]);
    expect(lireRecentes(null, C)).toEqual([]);
    garderRecente(s, C, "   ");
    expect(lireRecentes(s, C)).toEqual(["a", "b", "x".repeat(200)]);
  });

  it("ne gardent pas une recherche démesurée", () => {
    const s = new Memoire();
    garderRecente(s, C, "x".repeat(1000));
    expect(lireRecentes(s, C)[0]!.length).toBe(200);
  });

  it("sont rangées par compte et s'effacent pour les autres comptes", () => {
    const s = new Memoire();
    const B = cleRecentes("compte-b");
    garderRecente(s, C, "julie");
    garderRecente(s, B, "marc");
    s.setItem("clone-recherches", JSON.stringify(["ancienne"]));
    s.setItem("clone-theme", "sombre");
    expect(lireRecentes(s, B)).toEqual(["marc"]);
    oublierRecentes(s, B);
    expect(lireRecentes(s, C)).toEqual([]);
    expect(lireRecentes(s, B)).toEqual(["marc"]);
    expect(s.getItem("clone-recherches")).toBeNull();
    expect(s.getItem("clone-theme")).toBe("sombre");
    oublierRecentes(s);
    expect(lireRecentes(s, B)).toEqual([]);
  });
});

describe("une routine trouvée", () => {
  it("dit « Prévu », puis quand, avec une virgule et sans majuscule au milieu", async () => {
    const { TC } = await import("@/lib/textes-clone");
    expect(TC.recherche.prevu("Chaque lundi, 9 h")).toBe("Prévu, chaque lundi, 9 h");
    expect(TC.recherche.prevu("Demain, 8 h 30")).toBe("Prévu, demain, 8 h 30");
  });
});

describe("les lignes des Réglages", () => {
  const trouvees = (q: string, forfait = true) =>
    ranger(lignesReglages(forfait).map((l) => ({ ...l, note: noter(motsDe(q), l.titre, `${l.mots} ${TC.sectionsReglages[l.section]}`) }))).map((l) => l.titre);

  it("mènent chacune à une section des Réglages de la console, ou à une de ses pages", () => {
    const ids = SECTIONS.map((s) => s.id);
    for (const l of lignesReglages(true)) {
      expect(ids, l.cle).toContain(l.section);
      expect(TC.sectionsReglages[l.section], l.cle).toBeTruthy();
      expect(["", "activite"], l.cle).toContain(l.page);
    }
    expect(cheminReglages({ section: "compte", page: "activite" })).toBe("/clone/reglages/compte/activite");
    expect(cheminReglages({ section: "general", page: "" })).toBe("/clone/reglages/general");
  });

  it("gardent les textes de la planche, au signe près", () => {
    const titres = lignesReglages(true).map((l) => l.titre);
    expect(titres).toContain("Vérifier l’orthographe pendant la saisie");
    expect(titres).toContain("Clés d’accès");
    expect(titres).toContain("Continuer à l’usage");
    // Ce qui n'a pas de place dans les Réglages de la console n'est pas cherché.
    for (const t of ["Accent", "Langue", "Fuseau horaire", "Photo de profil", "Point du jour", "Parrainage", "Payer"]) expect(titres).not.toContain(t);
  });

  it("un compte dont le clone se supprime seul : « Supprimer le clone », trouvé par les mêmes mots", () => {
    const de = (cloneSeul?: boolean) => lignesReglages(true, cloneSeul).find((l) => l.cle === "supprimer")!;
    expect([de(true).titre, de().titre]).toEqual(["Supprimer le clone", "Supprimer le compte"]);
    expect([de(true).ligne, de().ligne]).toEqual([TC.supprimerLeClone, TC.supprimerLeCompte]);
    expect(noter(motsDe("supprimer"), de(true).titre, de(true).mots)).toBeGreaterThan(0);
  });

  it("taisent Forfait et crédits quand la section n'est pas au menu", () => {
    expect(lignesReglages(false).some((l) => l.section === "forfait")).toBe(false);
    expect(trouvees("crédits", false)).toEqual(["Utilisation"]);
    // Le nom de la section compte, comme dans la planche : toutes les lignes de Forfait et crédits viennent.
    expect(trouvees("crédits")).toEqual(["Forfait et crédits", "Acheter des crédits", "Utilisation", "Abonnement", "Factures", "Continuer à l’usage", "Plafond du mois"]);
  });

  it("se trouvent par leurs mots, comme dans la planche", () => {
    expect(trouvees("déconnexion")).toEqual(["Se déconnecter"]);
    expect(trouvees("mot de passe")).toEqual(["Mot de passe"]);
    expect(trouvees("sombre")).toEqual(["Thème"]);
    expect(trouvees("passkey")).toEqual(["Clés d’accès"]);
    expect(trouvees("historique")).toEqual(["Garder vos conversations"]);
  });

  it("font ressortir leur ligne, la ligne du compte ou rien", () => {
    const ligne = Object.fromEntries(lignesReglages(true).map((l) => [l.cle, l.ligne]));
    expect(ligne.theme).toBe("Thème");
    expect(ligne.deconnexion).toBe("@compte");
    expect(ligne.factures).toBe("Abonnement");
    expect(ligne.motDePasse).toBe("Mot de passe");
    expect(ligne.coordonnees).toBe("");
  });

  it("visent un texte qui commence vraiment la ligne des Réglages", () => {
    // Le texte montré dans les Réglages de la console, ligne par ligne : s'il change, la ligne ne ressortirait plus.
    const page: Record<string, string> = {
      theme: TC.theme,
      pause: TC.pause.ligne,
      bulles: TC.vosBulles,
      orthographe: TC.orthographe,
      garder: TC.garderConversations,
      donnees: TC.toutesVosDonnees,
      supprimer: TC.supprimerLeCompte,
      cles: TS.cles,
      motDePasse: TC.motDePasseTitre,
      doubleAuthentification: TS.titre,
      abonnement: TC.forfait.abonnement,
      factures: TC.forfait.abonnement,
      acheter: TC.forfait.acheterDesCredits,
      usage: TC.forfait.continuerUsage,
      plafond: TC.forfait.plafondDuMois,
    };
    for (const l of lignesReglages(true)) {
      if (!l.ligne || l.ligne === "@compte") continue;
      expect(page[l.cle], l.cle).toBeDefined();
      expect(plat(page[l.cle]!).startsWith(plat(l.ligne)), l.cle).toBe(true);
      if (l.repli) expect(l.repli).toBe(TC.forfait.creditsEpuises);
    }
  });
});

describe("les lignes du portrait", () => {
  const portrait = {
    faits: [
      { id: 1, attribut: "Métier", valeur: "Graphiste indépendante à Lausanne", sensible: false },
      { id: 2, attribut: "Santé", valeur: "Diabète", sensible: true },
      { id: 3, attribut: "", valeur: "sans attribut", sensible: false },
      { id: 10, attribut: "Santé", valeur: "Asthme", sensible: 1 },
      { id: 11, attribut: "Santé", valeur: "Allergie" },
    ],
    personnes: [
      { id: 4, nom: "Marc Rossi", lien: "votre imprimeur" },
      { id: 5, nom: "Léa", lien: null },
      { id: 6, nom: "", lien: "sans nom" },
    ],
    regles: [
      { id: 7, texte: "Jamais de rendez-vous le mercredi matin", active: true },
      { id: 8, texte: "Règle éteinte", active: false },
    ],
    missions: [{ id: 9, description: "Relancer les impayés" }],
  };

  it("donne le texte de la section Portrait, son groupe et la ligne à faire ressortir", () => {
    expect(lignesPortrait(portrait)).toEqual([
      { cle: "fait-1", titre: "Métier : Graphiste indépendante à Lausanne", groupe: "Vous", cible: "fait-1" },
      { cle: "personne-4", titre: "Marc Rossi, votre imprimeur", groupe: "Vos proches", cible: "personne-4" },
      { cle: "personne-5", titre: "Léa", groupe: "Vos proches", cible: "personne-5" },
      { cle: "regle-7", titre: "Jamais de rendez-vous le mercredi matin", groupe: "Vos règles", cible: "regle-7" },
    ]);
  });

  it("laisse un fait sensible, une règle éteinte, les missions et ce qui n'a pas sa forme", () => {
    const titres = lignesPortrait(portrait).map((l) => l.titre);
    expect(titres.some((t) => /Diabète|Asthme|Allergie/.test(t))).toBe(false);
    expect(titres).not.toContain("Règle éteinte");
    expect(titres).not.toContain("Relancer les impayés");
    expect(lignesPortrait(null)).toEqual([]);
    expect(lignesPortrait({ faits: "rien", personnes: [null, 3, { id: "4", nom: "x" }, { id: -1, nom: "y" }, { id: 1.5, nom: "z" }] })).toEqual([]);
  });

  it("se trouve par son texte ou par son groupe, comme la planche", () => {
    const l = lignesPortrait(portrait);
    const note = (q: string, i: number) => noter(motsDe(q), l[i]!.titre, l[i]!.groupe);
    expect(note("marc", 1)).toBe(3);
    expect(note("imprimeur", 1)).toBe(2);
    expect(note("proches", 1)).toBe(0);
    expect(note("rossi lea", 1)).toBe(-1);
  });

  it("se dit avec la section, sans point médian", () => {
    expect(TC.recherche.dans(TC.sectionsReglages.portrait!, "Vos proches")).toBe("Portrait, Vos proches");
  });
});

describe("les Applications cherchées", () => {
  const serveurs = [
    { id: "notion", nom: "Notion", etat: "actif", outils: 12 },
    { id: "k-brevo", nom: "Brevo", etat: "non_branche", outils: 0 },
    { id: "c-googlesheets", nom: "Google Sheets", etat: "pause", outils: 3 },
    { id: "Mal Formé", nom: "Faux", etat: "actif", outils: 1 },
    { id: "vide", nom: "  ", etat: "actif", outils: 1 },
    { id: "notion", nom: "Notion bis", etat: "actif", outils: 1 },
  ];

  it("sans boîte branchée : les quatre services, puis les outils tiers, comme la section Applications", () => {
    expect(lignesApplications([], serveurs)).toEqual([
      { cle: "service-gmail", nom: "Gmail", slug: "gmail", logo: "/logos/gmail.svg", connectee: false },
      { cle: "service-google_agenda", nom: "Agenda Google", slug: "googlecalendar", logo: "/logos/googlecalendar.svg", connectee: false },
      { cle: "service-outlook", nom: "Outlook", slug: "outlook", logo: "/logos/outlook.svg", connectee: false },
      { cle: "service-outlook_agenda", nom: "Agenda Outlook", slug: "outlook", logo: "/logos/outlook.svg", connectee: false },
      { cle: "outil-notion", nom: "Notion", slug: "notion", logo: "/logos/notion.svg", connectee: true },
      { cle: "outil-k-brevo", nom: "Brevo", slug: "brevo", logo: "/logos/brevo.svg", connectee: false },
      { cle: "outil-c-googlesheets", nom: "Google Sheets", slug: "googlesheets", logo: "/logos/googlesheets.svg", connectee: false },
    ]);
  });

  it("une boîte branchée ne laisse que les services de son fournisseur ; seul un compte branché se dit connecté", () => {
    const l = lignesApplications(
      [
        { service: "outlook", etat: "branche" },
        { service: "outlook_agenda", etat: "a_rebrancher" },
        { service: "gmail", etat: "debranche" },
        { service: "drive", etat: "branche" },
      ],
      null,
    );
    expect(l.map((x) => [x.cle, x.connectee])).toEqual([
      ["service-outlook", true],
      ["service-outlook_agenda", false],
    ]);
  });

  it("sans réponse de l'accueil, aucun service ; sans outils tiers, les services seuls", () => {
    expect(lignesApplications(null, serveurs).every((x) => x.cle.startsWith("outil-"))).toBe(true);
    expect(lignesApplications([], null)).toHaveLength(4);
  });

  it("se trouve par son nom ; connectée, elle passe devant à note égale", () => {
    const l = lignesApplications([{ service: "gmail", etat: "branche" }], serveurs);
    const gmail = l.find((x) => x.cle === "service-gmail")!;
    expect(gmail.connectee).toBe(true);
    expect(noter(motsDe("gm"), gmail.nom, "")).toBe(3);
    expect(noter(motsDe("sheets"), "Google Sheets", "")).toBe(2);
    expect(noter(motsDe("calendrier"), "Agenda Google", "")).toBe(-1);
  });

  it("une application connectée passe devant une autre de même note, jamais devant une mieux notée", () => {
    const m = motsDe("agenda");
    const google = { nom: "Agenda Google", slug: "googlecalendar", connectee: false };
    const outlook = { nom: "Agenda Outlook", slug: "outlook", connectee: true };
    expect(ranger([google, outlook].map((x) => ({ ...x, note: noteApplication(m, x) }))).map((x) => x.nom)).toEqual(["Agenda Outlook", "Agenda Google"]);
    expect(noteApplication(motsDe("google"), { nom: "Agenda Google", slug: "googlecalendar", connectee: true })).toBe(2.5);
    expect(noteApplication(motsDe("google"), { nom: "Google Sheets", slug: "googlesheets", connectee: false })).toBe(3);
    expect(noteApplication(motsDe("zzz"), outlook)).toBe(-1);
    // Par son nom court, comme la planche : il doit commencer un mot (« calendar » ne trouve pas « googlecalendar »).
    expect(noteApplication(motsDe("calendar"), google)).toBe(-1);
    expect(noteApplication(motsDe("googlecalendar"), google)).toBe(0);
  });

  it("lit au plus 500 outils tiers", () => {
    const l = Array.from({ length: 800 }, (_, i) => ({ id: `o${i}`, nom: `Outil ${i}`, etat: "non_branche", outils: 0 }));
    expect(lignesApplications(null, l)).toHaveLength(500);
  });
});

describe("les messages et les documents cherchés", () => {
  it("prend les messages des deux côtés et les pièces du titulaire, ciblés par l'identifiant de la porte", () => {
    const { messages, documents } = lignesConversation([
      { id: 3, auteur: "titulaire", canal: "app", texte: "Voici la facture", le: "2026-12-14T08:00:00.000Z", pieces: [{ id: 9, nom: "Facture EDF.pdf", taille: 1200, type: "application/pdf" }] },
      { id: 4, auteur: "clone", canal: "app", texte: "Bien reçue, je la range." },
    ]);
    expect(messages).toEqual([
      { cle: "msg-3", texte: "Voici la facture", moi: true, le: "2026-12-14T08:00:00.000Z", cible: "msg-3" },
      { cle: "msg-4", texte: "Bien reçue, je la range.", moi: false, le: null, cible: "msg-4" },
    ]);
    expect(documents).toEqual([{ cle: "doc-3-0", nom: "Facture EDF.pdf", le: "2026-12-14T08:00:00.000Z", cible: "doc-3-0" }]);
  });

  it("laisse un échange sans identifiant de la porte, d'un autre auteur, sans texte, et les pièces d'une réponse du clone", () => {
    const { messages, documents } = lignesConversation([
      { id: "local-1", auteur: "titulaire", texte: "en route" },
      { id: 0, auteur: "titulaire", texte: "zéro" },
      { id: 5, auteur: "systeme", texte: "autre" },
      { id: 6, auteur: "clone", texte: "   " },
      { id: 7, auteur: "clone", texte: "avec pièce", pieces: [{ nom: "a.pdf", taille: 1, type: "application/pdf" }] },
      { id: 8, auteur: "titulaire", texte: "", pieces: [{ nom: "Photo.jpg", taille: 10, type: "image/jpeg" }, { nom: "", taille: 1 }] },
      null,
      "texte",
    ]);
    expect(messages.map((m) => m.cle)).toEqual(["msg-7"]);
    expect(documents.map((d) => d.cle)).toEqual(["doc-8-0"]);
  });

  it("vise les bulles que l'écran de la conversation marque", () => {
    expect(cibleMessage(12)).toBe("msg-12");
    expect(cibleDocument(12, 1)).toBe("doc-12-1");
  });

  it("rend des listes vides pour une réponse illisible", () => {
    expect(lignesConversation(null)).toEqual({ messages: [], documents: [] });
    expect(lignesConversation({ echanges: [] })).toEqual({ messages: [], documents: [] });
  });

  it("cherche un document par son nom sans extension", () => {
    expect(sansExtension("Déclaration d'impôts 2024.pdf")).toBe("Déclaration d'impôts 2024");
    expect(sansExtension("sans-extension")).toBe("sans-extension");
    expect(noter(motsDe("impots"), sansExtension("Déclaration d'impôts 2024.pdf"), "Déclaration d'impôts 2024.pdf")).toBe(2);
  });
});
