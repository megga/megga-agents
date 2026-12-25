// Le métier écrit avec des majuscules dans le Portrait de l'onboarding (« Agent Immobilier », « Wedding Photographer ») : le sas
// n'y voit plus un nom de personne (passerelle/src/metiers.ts, liste fermée), ni dans « In English » d'une correction. Un nom
// de personne ou d'entreprise y reste masqué, et rien ne change ailleurs : une requête sans `portrait`, les consignes, les messages.

import { env, runDurableObjectAlarm, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Connu, RequeteModele } from "../commun/modele";
import { suitesDeMetier } from "../passerelle/src/metiers";
import { nouvelleTable, pseudonymiserLu, VALEURS_FIXES } from "../passerelle/src/pseudonymes";
import { instanceDe } from "../src/porte/instances";
import { consigneLecture, consigneLivrable, DEMANDE_LIVRABLE } from "../src/titulaire/portrait/consignes";
import { dans, inscrire, journal, viderJournaux } from "./c3-outils";

/** Les deux parties variables du Portrait, telles que l'instance les envoie. */
const lecture = (travail: string) => consigneLecture({ travail, outils: ["gmail"], candidats: [], bref: true }).variable;
const livrable = (travail: string, correction?: string) =>
  consigneLivrable({ travail, equipe: [{ tache: "Relancer les clients" }], taches: ["Trier les demandes"], ...(correction ? { correction } : {}) }).variable;

/** Ce que la passerelle fait de la partie variable d'une requête du Portrait. */
function sas(variable: string, connus: Connu[] = []) {
  const table = nouvelleTable();
  const { texte } = pseudonymiserLu(variable, table, connus, false, new Set([...VALEURS_FIXES, ...suitesDeMetier(variable)]));
  return { texte, jetons: Object.values(table.jetons) };
}
const enClair = (variable: string) => expect(sas(variable)).toEqual({ texte: variable, jetons: [] });
/** Aucun mot de `noms` ne reste dans le texte qui part. */
function masque(travail: string, noms: string[], connus: Connu[] = []) {
  for (const variable of [lecture(travail), livrable(travail), livrable("graphiste", travail)]) {
    const { texte } = sas(variable, connus);
    for (const nom of noms) expect({ travail, nom, reste: texte.includes(nom) }).toEqual({ travail, nom, reste: false });
  }
}

const METIERS = [
  // Français
  "Agent Immobilier", "Agente Immobilière", "Agence Immobilière", "Coach Sportif", "Coach Sportive", "Photographe Indépendant", "Graphiste Freelance",
  "Décoratrice Intérieur", "Assistante Administrative", "Formatrice Indépendante", "Conseiller Financier", "Rédactrice Web", "Chef De Projet", "Coach De Vie", "Architecte D'intérieur",
  "Photographe De Mariage", "Organisatrice De Mariages", "Boulanger Pâtissier", "Expert Comptable", "Expert-Comptable Indépendant", "Courtier Immobilier",
  // Anglais
  "Community Manager", "Wedding Photographer", "Law Firm", "Personal Trainer", "Real Estate Agent", "Virtual Assistant", "Graphic Designer", "Art Director",
  "Wedding Planner", "Social Media Manager", "Life Coach", "Web Developer", "Licensed Real Estate Agent", "Web Design",
  // Allemand
  "Immobilien Makler", "Selbstständiger Fotograf", "Selbständige Grafikerin", "Freiberufliche Übersetzerin", "Freie Journalistin", "Mobile Friseurin",
  // Italien
  "Agente Immobiliare", "Fotografo Matrimonialista", "Studio Legale", "Consulente Finanziario", "Agenzia Immobiliare", "Guida Turistica", "Libero Professionista", "Agente Di Commercio",
];
const CORRECTIONS = ["In English please.", "Auf Deutsch bitte.", "En Anglais", "En Français s'il vous plaît.", "In Italiano per favore.", "En Español por favor.", "Auf Englisch, und kürzer."];

describe("en clair dans le Portrait", () => {
  it("un métier écrit avec des majuscules : le texte sort identique, la table reste vide", () => {
    for (const m of METIERS) {
      enClair(lecture(m));
      enClair(livrable(m));
      enClair(livrable(`${m}, je relance mes clients et je prépare les devis.`));
    }
  });

  it("la langue demandée dans la correction", () => {
    for (const c of CORRECTIONS) {
      enClair(livrable("graphiste", c));
      enClair(livrable("Agent Immobilier", c));
    }
  });

  it("sans casse ni accents, et un métier par ligne", () => {
    for (const m of ["Agente Immobiliere", "Decoratrice Interieur", "Selbststandiger Fotograf", "Community-Manager Freelance", "Coach Bien-Être"]) enClair(livrable(m));
    enClair(livrable("graphiste", "Coach Sportif\nPersonal Trainer"));
    // Un accent écrit à part se lit comme l'accent réuni.
    expect([...suitesDeMetier("Agente Immobilière".normalize("NFD"))]).toEqual(["Agente Immobilière"]);
  });
});

describe("masqués dans le Portrait comme ailleurs", () => {
  it("un nom de personne, seul, à côté d'un métier, ou fait d'un nom de métier", () => {
    masque("Julie Martin, coach", ["Julie", "Martin"]);
    for (const nom of ["Paul Boulanger", "Boulanger Paul", "Mason Baker", "Taylor Cook", "Art Richter", "Martin Koch"]) masque(nom, nom.split(" "));
    masque("Coach Sportif Julie Martin", ["Julie", "Martin"]);
    masque("Julie Martin Coach Sportif", ["Julie", "Martin"]);
    masque("Coach Sportif\nJulie Martin", ["Julie", "Martin"]);
    masque("Signe Paul Durand", ["Paul", "Durand"]);
    masque("Coach Sportif. Monsieur Durand et Madame Berger", ["Durand", "Berger"]);
  });

  it("un nom d'entreprise fait d'un nom de famille ; une forme juridique ; un titre ; une valeur connue", () => {
    masque("Berger Immobilier", ["Berger"]);
    masque("Agent Immobilier SARL", ["Agent Immobilier"]);
    masque("Monsieur Agent Immobilier", ["Agent Immobilier"]);
    masque("Agent Immobilier", ["Agent Immobilier"], [{ valeur: "Agent Immobilier", genre: "organisation" }]);
    masque("Agent Immobilier", ["Agent"], [{ valeur: "Agent Dupont", genre: "personne" }]);
  });

  it("des compléments sans nom de métier, ou plus de quatre mots", () => {
    for (const t of ["Digital Community", "Freelance Marketing", "Real Estate Berger", "Agent Immobilier Commercial Indépendant Freelance"]) expect([...suitesDeMetier(t)]).toEqual([]);
    // Une liaison ne commence ni ne finit un métier.
    for (const t of ["De Agent Immobilier", "Agent Immobilier De", "Chef De"]) expect([...suitesDeMetier(t)]).toEqual([]);
  });

  const PRENOMS = (
    "Marie Paul Julie Pierre Réal Camille Jean Sophie Louis Claire Guy James Emma John Grace Mark Taylor Mason Art Will Rose " +
    "Hans Anna Peter Max Karl Greta Heidi Uwe Frank Ernst Giulia Marco Paolo Chiara Luca Rosa Angelo Libero Vita Dino"
  ).split(" ");
  const NOMS = (
    "Boulanger Marchand Berger Fournier Mercier Charpentier Boucher Couturier Barbier Vigneron Baker Cook Taylor Mason Carpenter Gardner Page Law Butler Painter " +
    "Singer Porter Koch Maler Schreiner Richter Kaufmann Müller Schneider Fischer Zimmermann Gärtner Metzger Becker Sarto Ferraro Medici Barbieri Cuoco Guida Panettiere Orefice"
  ).split(" ");

  it("un prénom et un nom de famille qui est aussi un métier, dans les deux ordres", () => {
    expect(PRENOMS.length).toBeGreaterThanOrEqual(40);
    expect(NOMS.length).toBeGreaterThanOrEqual(40);
    for (const prenom of PRENOMS)
      for (const nom of NOMS)
        for (const personne of [`${prenom} ${nom}`, `${nom} ${prenom}`]) {
          const { texte, jetons } = sas(livrable(personne));
          expect({ personne, texte }).toEqual({ personne, texte: livrable("[PERSONNE_1]") });
          expect(jetons).toEqual([personne]);
        }
  });

  it("ces noms à côté d'un mot de métier, avant ou après lui", () => {
    for (const nom of [...PRENOMS, ...NOMS])
      for (const mot of ["Coach", "Immobilier", "Photography", "Studio", "Agentur", "Immobiliare", "Marketing", "Freelance"])
        for (const t of [`${nom} ${mot}`, `${mot} ${nom}`]) expect({ t, suites: [...suitesDeMetier(t)] }).toEqual({ t, suites: [] });
  });
});

describe("par la passerelle : la partie variable du Portrait seulement", () => {
  beforeEach(viderJournaux);

  const requete = (o: Partial<RequeteModele> & { message?: string }): RequeteModele => {
    const { message, ...reste } = o;
    return {
      titulaire: "t_essai_portrait_metier",
      tache: `tache-${crypto.randomUUID()}`,
      gamme: "standard",
      niveau: "standard",
      langue: "fr",
      systeme: "You write a note.",
      outils: [],
      nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: message ?? DEMANDE_LIVRABLE }] }],
      connus: [],
      ...reste,
    };
  };
  /** Ce que le modèle extérieur a reçu, le détecteur maison mis à part. */
  async function recu(r: RequeteModele) {
    const rep = await env.PASSERELLE.generer(r);
    expect(rep.route).toBe("exterieur");
    const corps = (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps);
    expect(corps).toHaveLength(1);
    return { corps: corps[0], masques: rep.masques };
  }

  it("avec `portrait`, le métier et la langue de la correction partent en clair ; un nom, non", async () => {
    const { corps, masques } = await recu(requete({ portrait: true, variable: livrable("Agent Immobilier", "In English please. Signe Paul Durand") }));
    expect(corps).toContain("Agent Immobilier");
    expect(corps).toContain("In English please.");
    expect(corps).not.toContain("Durand");
    expect(masques).toBe(1);
  });

  it("sans `portrait`, ou avec une autre valeur que true, la même partie variable reste masquée", async () => {
    for (const portrait of [undefined, "oui" as unknown as true]) {
      await viderJournaux();
      const { corps } = await recu(requete({ ...(portrait ? { portrait } : {}), variable: livrable("Agent Immobilier", "In English please.") }));
      expect(corps).not.toContain("Agent Immobilier");
      expect(corps).not.toContain("In English");
    }
  });

  it("avec `portrait`, un message, un résultat d'outil et les consignes qui portent un métier restent masqués", async () => {
    const message = await recu(requete({ portrait: true, variable: livrable("graphiste"), message: "Agent Immobilier" }));
    expect(message.corps).not.toContain("Agent Immobilier");
    await viderJournaux();
    const resultat = await recu(
      requete({ portrait: true, variable: livrable("graphiste"), nouveaux: [{ role: "titulaire", blocs: [{ type: "resultat", id: "toolu_1", contenu: JSON.stringify({ de: "Agent Immobilier" }) }] }] }),
    );
    expect(resultat.corps).not.toContain("Agent Immobilier");
    await viderJournaux();
    const consignes = await recu(requete({ portrait: true, variable: livrable("graphiste"), systeme: "You write a note for Agent Immobilier." }));
    expect(consignes.corps).not.toContain("Agent Immobilier");
  });

  it("le même métier dans la partie variable et ailleurs : masqué ailleurs, il ne part nulle part en clair", async () => {
    const variable = livrable("Agent Immobilier");
    const consignes = await recu(requete({ portrait: true, variable, systeme: "You write a note for Agent Immobilier." }));
    expect(consignes.corps).not.toContain("Agent Immobilier");
    // Un message passe au sas après elle : le contrôle de sortie y voit la valeur masquée, la tâche reste chez MEGGA.
    await viderJournaux();
    const message = await env.PASSERELLE.generer(requete({ portrait: true, variable, nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: "Agent Immobilier" }] }] }));
    expect(message.route).toBe("maison");
    expect((await journal()).filter((x) => x.chemin === "/v1/messages")).toEqual([]);
  });
});

describe("de bout en bout", () => {
  it("le calcul du Portrait d'un « Agent Immobilier » envoie son métier en clair au modèle", async () => {
    await viderJournaux();
    const t = await inscrire(`portrait-metier-${Date.now()}@exemple.fr`);
    // Avec une adresse : sans elle, le Portrait se fait sans livrable (src/porte/quota-portrait.ts).
    const r = await SELF.fetch("https://clone.megga.ai/accueil/portrait", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${t.jeton}`, "cf-connecting-ip": "203.0.113.77" },
      body: JSON.stringify({ travail: "Agent Immobilier", outils: [] }),
    });
    expect(r.status).toBe(202);
    const stub = await instanceDe(env, t.titulaire, "europe");
    for (let i = 0; i < 6; i++) {
      const reste = await dans(t.titulaire, async (m) => {
        m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'portrait'");
        return m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'portrait'")[0].n as number;
      });
      if (!reste) break;
      await runDurableObjectAlarm(stub);
    }
    // Les deux appels lisent le métier en clair ; la lecture au moins part chez le modèle extérieur, donc par le sas.
    const appels = (await journal()).flatMap((x) => {
      const travail = x.corps.match(/<work>\\n(.*?)\\n<\/work>/)?.[1];
      return travail && !x.corps.includes("List every value in this text") ? [{ chemin: x.chemin, travail }] : [];
    });
    expect(appels.map((x) => x.travail)).toEqual(["Agent Immobilier", "Agent Immobilier"]);
    expect(appels[0].chemin).toBe("/v1/messages");
  });
});
