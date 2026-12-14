// Les outils épinglés (plan 29, lot S3) : un fichier par application du fournisseur de connexions, test/outils/<application>.json,
// sa version et ses outils tels que le fournisseur les liste, schémas réduits aux champs utiles. vitest.config.ts les passe au
// faux fournisseur (test/faux-modeles.js, OUTILS_EPINGLES), qui les liste et les exécute. Une application nouvelle ajoute son
// fichier ; ces essais n'ont pas à changer.

import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import { type FichierOutils, InvariantRompu, verifierOutilsEpingles } from "./invariants";

type Json = Record<string, any>;

// @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
const DOSSIER = import.meta.glob("./outils/*.json", { eager: true, import: "default" }) as Record<string, FichierOutils>;
const FICHIERS: Record<string, FichierOutils> = Object.fromEntries(Object.entries(DOSSIER).map(([c, v]) => [c.split("/").at(-1)!.replace(/\.json$/, ""), v]));
const GESTES = (table as Json).gestes as Record<string, Json>;

describe("les outils épinglés, un fichier par application", () => {
  it("chaque outil que la table des gestes épingle est dans le fichier de son application, à sa version, avec les champs de sa correspondance", () => {
    expect(Object.keys(FICHIERS).length).toBeGreaterThan(0);
    expect(() => verifierOutilsEpingles(GESTES, FICHIERS)).not.toThrow();
  });

  it("le faux fournisseur liste les outils de chaque fichier, à sa version, et rien pour une application sans fichier", async () => {
    const liste = async (application: string): Promise<Json> =>
      (await env.FAUX.fetch(`https://composio.example/api/v3.1/tools?toolkit_slug=${application}`, { headers: { "x-api-key": "cle-composio-essai" } })).json();
    for (const [application, f] of Object.entries(FICHIERS)) {
      const r = await liste(application);
      expect(
        (r.items as Json[]).filter((o) => o.slug !== "GOOGLE_SEARCH_CONSOLE_LIST_SITES").map((o) => [o.slug, o.version]),
        application,
      ).toEqual(f.outils.map((o) => [o.slug, f.version]));
    }
    expect((await liste("application_sans_fichier")).items).toEqual([]);
  });

  it("un outil retiré, une version changée, un champ hors du schéma ou un fichier orphelin font échouer le contrôle", () => {
    const casse = (f: (x: Record<string, FichierOutils>, g: Record<string, Json>) => void) => () => {
      const x = structuredClone(FICHIERS);
      const g = structuredClone(GESTES);
      f(x, g);
      verifierOutilsEpingles(g, x);
    };
    expect(casse((x) => (x.hubspot.outils = x.hubspot.outils.filter((o) => o.slug !== "HUBSPOT_CREATE_TASK")))).toThrow(/crm__creer_tache\/hubspot : HUBSPOT_CREATE_TASK absent/);
    expect(casse((x) => (x.slack.version = "20990101_00"))).toThrow(/messagerie_equipe__messages_veille\/slack : version 20261208_00, fichier 20990101_00/);
    expect(casse((x) => delete x.github.outils.find((o) => o.slug === "GITHUB_GET_AN_ISSUE")!.input_parameters.properties.repo)).toThrow(/« repo » hors du schéma de GITHUB_GET_AN_ISSUE/);
    expect(casse((x) => (x.zendesk.outils.find((o) => o.slug === "ZENDESK_SEARCH_ZENDESK")!.is_deprecated = true))).toThrow(/ZENDESK_SEARCH_ZENDESK déprécié/);
    // Les chemins de texte libre, d'entier et de préfixe aussi.
    expect(casse((x) => delete x.linkedin.outils.find((o) => o.slug === "LINKEDIN_CREATE_LINKED_IN_POST")!.input_parameters.properties.commentary)).toThrow(/« commentary » hors du schéma/);
    expect(casse((x) => delete x.zendesk.outils.find((o) => o.slug === "ZENDESK_GET_TICKET_COMMENTS")!.input_parameters.properties.ticket_id)).toThrow(/« ticket_id » hors du schéma/);
    expect(casse((x) => delete x.google_analytics.outils.find((o) => o.slug === "GOOGLE_ANALYTICS_RUN_REPORT")!.input_parameters.properties.property)).toThrow(/« property » hors du schéma/);
    expect(casse((_, g) => delete g.crm__chercher_contact)).not.toThrow();
    expect(casse((x) => delete x.typeform)).toThrow(/formulaires_enquetes__reponses\/typeform : pas de fichier/);
    expect(casse((x) => (x.orpheline = { application: "orpheline", version: "20261201_00", outils: [{ slug: "ORPHELINE_LIRE", name: "Lire", description: "Lire.", input_parameters: { type: "object" }, tags: [] }] }))).toThrow(
      /fichier d'outils qu'aucun geste n'épingle : orpheline/,
    );
    expect(casse((x) => (x.linear.outils[0].slug = "AUTRE_LIST_ISSUES"))).toThrow(/hors de sa forme : linear\/AUTRE_LIST_ISSUES/);
    expect(casse((x) => x.notion.outils.push(structuredClone(x.notion.outils[0])))).toThrow(/NOTION_FETCH_BLOCK_CONTENTS deux fois/);
    expect(casse((x) => ((x.stripe as Json).releve = "x"))).toThrow(InvariantRompu);
  });
});
