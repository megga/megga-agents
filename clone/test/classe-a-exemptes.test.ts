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
import { appel, dans, inscrire, type Json, viderJournaux } from "./c3-outils";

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
const route = async (r: RequeteModele) => (await env.PASSERELLE.generer(r)).route;

describe("la ligne du métier dit par le titulaire, nommée par l'instance", () => {
  beforeEach(viderJournaux);

  it("nommée et sans autre donnée de classe A : la tâche part vers l'extérieur ; sans être nommée, elle reste chez MEGGA", async () => {
    for (const metier of ["Médecin - chirurgien", "Avocate - droit de la famille", "Strafverteidiger", "Avvocato divorzista", "Lawyer handling divorces"]) {
      const systeme = CONSIGNES(`métier: ${metier}`);
      expect({ metier, route: await route(requete({ systeme, exemptes: { metiers: [`métier: ${metier}`] } })) }).toEqual({ metier, route: "exterieur" });
      expect({ metier, route: await route(requete({ systeme })) }).toEqual({ metier, route: "maison" });
    }
  });

  it("nommée mais d'un patient ou d'un justiciable : la tâche reste chez MEGGA", async () => {
    for (const metier of ["Comptable, suivie en psychiatrie", "Lehrer, seit März in der Psychiatrie", "Teacher, in hospital since March", "Buchhalter, Strafrecht gegen mich"]) {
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
      // L'instance nomme la ligne telle qu'elle est écrite dans les consignes, sauf pour un fait sensible, qui n'y est pas.
      const d = await dans(titulaire, async (m) => dossier(m as never));
      if (travail.includes("psychiatrie")) expect(d.stable).not.toContain(travail);
      else {
        expect(d.stable).toContain(`\n- métier: ${travail}\n`);
        expect(d.exemptes?.metiers).toEqual([`métier: ${travail}`]);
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
