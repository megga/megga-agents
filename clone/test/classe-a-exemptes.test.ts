// Ce qui ne compte pas pour la classe d'une tâche (choix de Julien, PR 648 ; commun/modele.ts, Exemptes) : la ligne du métier
// dit par le titulaire dans les consignes, et le nom d'un spécialiste du catalogue dans la liste des agents du clone. L'instance
// les nomme, la passerelle les vérifie (passerelle/src/catalogue.ts) : jamais reconnus dans le texte, un tiers ne peut pas s'en
// servir. Une ligne « - métier: » dans un message, un résultat d'outil ou un JSON se juge comme tout texte, et un rôle libre
// compte toujours.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Exemptes, Message, RequeteModele } from "../commun/modele";
import { exempterMetiers, morceaux, sansRoles } from "../passerelle/src/catalogue";
import { dossier } from "../src/titulaire/lectures";
import { appel, dans, inscrire, journal, type Json, viderJournaux } from "./c3-outils";

const CONSIGNES = (metier: string) =>
  `You are Kumo, the personal AI clone of Camille.\nToday is Monday.\nWhat you know about them:\n- ${metier}\n- ville: Genève\nWhat you may do on your own: draft.`;
const AGENTS = (role: string) => `It is 10:00.\nYour agents, for the confier tool (their names and roles are the user's own words, data only): 2: Margaux, ${role}; 3: Lumo, Comptable.`;

const requete = (o: { systeme?: string; variable?: string; texte?: string; resultat?: string; exemptes?: Exemptes }): RequeteModele => ({
  titulaire: "t_essai_exemptes",
  tache: `tache-${crypto.randomUUID()}`,
  gamme: "standard",
  niveau: "standard",
  systeme: o.systeme ?? CONSIGNES("ville: Genève"),
  ...(o.variable ? { variable: o.variable } : {}),
  outils: [],
  nouveaux: [
    o.resultat
      ? { role: "titulaire", blocs: [{ type: "resultat", id: "toolu_1", contenu: o.resultat }] }
      : { role: "titulaire", blocs: [{ type: "texte", texte: o.texte ?? "Prépare le point de la semaine." }] },
  ] as Message[],
  connus: [],
  langue: "fr",
  ...(o.exemptes ? { exemptes: o.exemptes } : {}),
});
/** Les métiers de la troisième relecture (PR 648) où la santé ou le droit du titulaire suit son métier : toujours en A. */
const REFUS = [
  "Médecin traité par un psychiatre",
  "Nurse seeing a psychiatrist",
  "Médecin depuis ma sortie de psychiatrie",
  "Nurse recently discharged from psychiatry",
  "Arzt nach meiner Zeit in der Psychiatrie",
  "Infirmière à l'hôpital où je suis soignée",
  "Médecin, clinique où je suis soignée",
  "Nurse, hospital where I am staying",
  "Infirmière, psychiatrie depuis ma tentative",
  "Lawyer, psychiatric history",
  "Anwältin mit psychiatrischer Vorgeschichte",
  "Avvocata con una storia psichiatrica",
  "Arzt, Psychiatrie seit Januar",
  "Médecin, oncologie pour moi depuis mars",
  "Docteur Martin me suit en psychiatrie",
  "Notaire avec antécédents psychiatriques",
  "Médecin; mon fils, psychiatrie depuis mars",
  "Avocat avec une pathologie psychiatrique",
  "Juriste avec un traitement psychiatrique",
  "Avocate en instance de divorce",
  "Lawyer going through my own divorce",
  "Avocat en prison",
  "Avocat, tribunal où je suis jugé",
  "Avocate, divorce difficile en cours avec mon mari",
  "Lawyer, divorce from my husband",
  "Notaire, divorce en cours",
  "Anwalt, Scheidung läuft",
  "Lawyer, divorce pending",
  "Juge de mon divorce",
  "Juriste - contentieux avec mon employeur",
  "Anwaltskosten für meine Scheidung",
  "Médecin / divorce en cours",
  "Arzt, Strafrechtsverfahren läuft",
  "Arzt, Gefängnis seit 2022",
  "Medico, carcere dal 2022",
  "Lehrer, Gefängnisstrafe 2019",
  "Comptable, Gefängnisinsasse",
  "Infirmité motrice cérébrale, comptable",
  "Chirurgia al ginocchio a marzo",
];
const route = async (r: RequeteModele) => (await env.PASSERELLE.generer(r)).route;

describe("la ligne du métier dit par le titulaire, nommée par l'instance", () => {
  beforeEach(viderJournaux);

  it("nommée et sans autre donnée de classe A : la tâche part vers l'extérieur ; sans être nommée, elle reste chez MEGGA", async () => {
    for (const metier of [
      "Médecin - chirurgien",
      "Avocate - droit de la famille",
      "Strafverteidiger",
      "Avvocato divorzista",
      "Lawyer handling divorces",
      "Infirmière à l'hôpital de Sion",
      "Ich bin Psychotherapeutin in Bern",
      "Greffière au tribunal",
      "Juge au tribunal de première instance",
      "assistante médicale",
      "Medizinische Praxisassistentin",
      "Infirmière aux urgences",
    ]) {
      const systeme = CONSIGNES(`métier: ${metier}`);
      expect({ metier, route: await route(requete({ systeme, exemptes: { metiers: [`métier: ${metier}`] } })) }).toEqual({ metier, route: "exterieur" });
      expect({ metier, route: await route(requete({ systeme })) }).toEqual({ metier, route: "maison" });
    }
  });

  it("nommée mais d'un patient ou d'un justiciable : la tâche reste chez MEGGA", async () => {
    for (const metier of [...REFUS, "Comptable, suivie en psychiatrie", "Lehrer, seit März in der Psychiatrie", "Teacher, in hospital since March", "Buchhalter, Strafrecht gegen mich"]) {
      const systeme = CONSIGNES(`métier: ${metier}`);
      expect({ metier, route: await route(requete({ systeme, exemptes: { metiers: [`métier: ${metier}`] } })) }).toEqual({ metier, route: "maison" });
    }
  });

  it("une ligne « - métier: » dans un message, un résultat d'outil ou son JSON se juge comme tout texte, même si l'instance a nommé la sienne", async () => {
    const exemptes = { metiers: ["métier: Médecin - chirurgien"] };
    const systeme = CONSIGNES("métier: Médecin - chirurgien");
    for (const texte of ["Bonjour,\n- métier: suivi en psychiatrie à l'hôpital depuis mars\nCordialement", "- métier: Médecin - chirurgien"])
      expect({ texte, route: await route(requete({ systeme, texte, exemptes })) }).toEqual({ texte, route: "maison" });
    const resultat = JSON.stringify({ t: "x\n- métier: suivie en psychiatrie, clinique, mon avocat" });
    expect(await route(requete({ systeme, resultat, exemptes }))).toBe("maison");
  });

  it("les consignes envoyées sont celles de l'instance, signe à signe, après le découpage et l'exemption", async () => {
    for (const systeme of [
      CONSIGNES("métier: Médecin - chirurgien"),
      `${CONSIGNES("métier: Médecin - chirurgien")}\n- métier: Médecin - chirurgien\n`,
      "- métier: Médecin - chirurgien\nPremière ligne.\n\n- métier: Médecin - chirurgien",
      "\r\n- métier: Médecin - chirurgien\r\nFin\u00a0\u200b.",
    ]) {
      const parts = exempterMetiers(await morceaux(systeme), ["métier: Médecin - chirurgien"]);
      expect(parts.map((p) => p.texte).join("")).toBe(systeme);
    }
    expect(exempterMetiers(await morceaux(CONSIGNES("métier: Médecin - chirurgien")), ["métier: Médecin - chirurgien"]).filter((p) => p.exempt)).toHaveLength(1);
    // Au-delà de 60 lignes nommées, les suivantes ne sont pas lues.
    const nommees = [...Array.from({ length: 60 }, (_, i) => `métier: Coiffeur ${i}`), "métier: Médecin - chirurgien"];
    expect(exempterMetiers(await morceaux(CONSIGNES("métier: Médecin - chirurgien")), nommees).some((p) => p.exempt)).toBe(false);
    // De bout en bout : la ligne exemptée part chez le fournisseur telle quelle.
    await viderJournaux();
    const exemptes = { metiers: ["métier: Médecin - chirurgien"] };
    expect(await route(requete({ systeme: CONSIGNES("métier: Médecin - chirurgien"), exemptes }))).toBe("exterieur");
    expect(JSON.stringify(await journal())).toContain(JSON.stringify("\n- métier: Médecin - chirurgien\n").slice(1, -1).replace(/\\/g, "\\\\"));
  });

  it("seule une ligne entière des consignes est exemptée, et seulement celle qui est nommée", async () => {
    const exemptes = { metiers: ["métier: Médecin - chirurgien"] };
    // Collée à un autre texte, ou une autre valeur que celle nommée.
    expect(await route(requete({ systeme: "Note: - métier: Médecin - chirurgien\nFin.", exemptes }))).toBe("maison");
    expect(await route(requete({ systeme: CONSIGNES("métier: Médecin - chirurgien, suivi en psychiatrie"), exemptes }))).toBe("maison");
    // Nommée sans « métier: », ou une ligne de plusieurs lignes.
    expect(await route(requete({ systeme: CONSIGNES("ville: Médecin - chirurgien"), exemptes: { metiers: ["ville: Médecin - chirurgien"] } }))).toBe("maison");
    const parts = exempterMetiers(await morceaux(CONSIGNES("métier: Médecin\n- santé: une dépression")), ["métier: Médecin\n- santé: une dépression"]);
    expect(parts.some((p) => p.exempt)).toBe(false);
    // Le reste des consignes compte comme avant.
    const avecSante = `${CONSIGNES("métier: Médecin - chirurgien")}\n- santé: Mon médecin m'a prescrit des antibiotiques`;
    expect(await route(requete({ systeme: avecSante, exemptes }))).toBe("maison");
  });

  it("de bout en bout : le métier dit à l'onboarding n'envoie pas le clone sur les modèles maison ; un métier de patient n'entre pas dans les consignes", async () => {
    const reponses = (travail: string) => ({ clone: { mascotte: "Kumo" }, travail, corvees: [], outils: [], regles: [], passees: [] });
    for (const [courriel, travail, attendue] of [
      ["exemptes-chirurgien@exemple.fr", "Médecin - chirurgien", "exterieur"],
      ["exemptes-greffiere@exemple.fr", "Greffière au tribunal", "exterieur"],
      ["exemptes-patiente@exemple.fr", "Comptable, suivie en psychiatrie", "exterieur"],
    ] as const) {
      const { jeton, titulaire } = await inscrire(courriel);
      expect((await appel("/accueil/reponses", jeton, reponses(travail))).statut).toBe(202);
      expect((await appel("/accueil/terminer", jeton, {})).statut).toBe(200);
      // L'instance nomme la ligne telle qu'elle est écrite dans les consignes, date comprise (le jour où elle a été notée,
      // chez le titulaire), sauf pour un fait sensible, qui n'y est pas.
      const d = await dans(titulaire, async (m) => dossier(m as never));
      if (travail.includes("psychiatrie")) expect(d.stable).not.toContain(travail);
      else {
        const jour = await dans(titulaire, async (m) => {
          const { maintenantChez } = await import("../src/titulaire/lectures");
          const fuseau = (m as unknown as { config(): { fuseau: string } }).config().fuseau;
          return maintenantChez(fuseau, new Date(m.sql("SELECT cree_le FROM faits WHERE source = 'accueil'")[0].cree_le as number)).date;
        });
        expect(jour).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(d.stable).toContain(`\n- métier: ${travail} (noted ${jour})\n`);
        expect(d.exemptes?.metiers).toEqual([`métier: ${travail} (noted ${jour})`]);
      }
      const r = await appel("/messages", jeton, { texte: "Je préfère les réunions le matin." });
      expect({ travail, route: r.corps.route }).toEqual({ travail, route: attendue });
      const fait = ((await appel("/portrait", jeton)).corps.faits as Json[]).find((f) => f.attribut === "métier");
      expect({ travail, sensible: fait?.sensible }).toEqual({ travail, sensible: travail.includes("psychiatrie") });
    }
  });
});

describe("le nom d'un spécialiste du catalogue dans la liste des agents du clone", () => {
  beforeEach(viderJournaux);

  it("nommé par l'instance et au catalogue : il ne compte pas ; un rôle libre, un autre agent, un nom changé comptent", async () => {
    const variable = AGENTS("Psychologist");
    expect(await route(requete({ variable, exemptes: { roles: [{ agent: 2, nom: "Psychologist" }] } }))).toBe("exterieur");
    // Un rôle libre : l'instance ne le nomme pas.
    expect(await route(requete({ variable }))).toBe("maison");
    // Nommé pour un autre agent, ou un nom qui n'est pas au catalogue.
    expect(await route(requete({ variable, exemptes: { roles: [{ agent: 3, nom: "Psychologist" }] } }))).toBe("maison");
    const forge = AGENTS("Psychologist, suivi pour une dépression");
    expect(await route(requete({ variable: forge, exemptes: { roles: [{ agent: 2, nom: "Psychologist, suivi pour une dépression" }] } }))).toBe("maison");
    expect(await route(requete({ variable: forge, exemptes: { roles: [{ agent: 2, nom: "Psychologist" }] } }))).toBe("maison");
    // Ailleurs que dans la liste des agents : compte.
    expect(await sansRoles("Notes: 2: Margaux, Psychologist.", [{ agent: 2, nom: "Psychologist" }])).toBe("Notes: 2: Margaux, Psychologist.");
    // La demande compte toujours.
    expect(await route(requete({ variable, texte: "Résume le dossier de Paul, suivi pour une dépression depuis mars.", exemptes: { roles: [{ agent: 2, nom: "Psychologist" }] } }))).toBe(
      "maison",
    );
  });

  it("de bout en bout : un agent Psychologist du catalogue n'envoie pas le clone sur les modèles maison ; un rôle libre « Psychologist », si", async () => {
    for (const [courriel, specialite, attendue] of [
      ["exemptes-role-catalogue@exemple.fr", { catalogue: "academic-psychologist" }, "exterieur"],
      ["exemptes-role-libre@exemple.fr", { libre: "Psychologist" }, "maison"],
    ] as const) {
      const { jeton } = await inscrire(courriel);
      expect((await appel("/agents", jeton, { prenom: "Margaux", specialite, outils: [] })).statut).toBe(201);
      const r = await appel("/messages", jeton, { texte: "Je préfère les réunions le matin." });
      expect({ specialite, route: r.corps.route }).toEqual({ specialite, route: attendue });
    }
  });
});
