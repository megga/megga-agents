// La rédaction d'un workflow écrit comme le titulaire (docs/clone-agent/30-clone-et-workflows.md, lot 1) : elle reçoit ses
// traits de style et ses préférences, et rien d'autre du portrait.

import { beforeEach, describe, expect, it } from "vitest";
import { verifier, WORKFLOWS } from "../commun/workflows";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as workflows from "../src/titulaire/workflows";
import { dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;
const vrai = (m: unknown) => m as VraiMagasin;
const MODELE = "finance-bookkeeper-controller.relance-facture";
const ESSAI = "finance-bookkeeper-controller.style-essai";
const ENTREE = { facture: "F-2026-12", client: "Julie", courriel: "julie@exemple.fr", sujet: "Facture F-2026-12", titre_rappel: "Relancer Julie", rappel_debut: "2026-12-14T09:00:00Z", rappel_fin: "2026-12-14T09:15:00Z" };
const REDIGER = [
  { type: "mapping", id: "consigne", mapConfig: JSON.stringify({ prompt: { template: "Write to the client.\n<client>${initData.client}</client>" } }) },
  { type: "agent", id: "brouillon", agentId: "redaction" },
];

async function rediger(titulaire: string): Promise<Json> {
  const g = structuredClone(WORKFLOWS.get(MODELE)!) as unknown as Json;
  Object.assign(g, { id: ESSAI, graph: REDIGER });
  WORKFLOWS.set(ESSAI, verifier(g) as never);
  try {
    return await dans(titulaire, async (m) =>
      JSON.parse((await workflows.lanceur(vrai(m))!.executer({ type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: ESSAI, entree: ENTREE } }, { origine: "titulaire", gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [], id: crypto.randomUUID() }, { aLu: false, aLuTiers: false })).contenu) as Json,
    );
  } finally {
    WORKFLOWS.delete(ESSAI);
  }
}

/** Le portrait d'essai : deux registres, une préférence, une règle dure, une préférence éteinte, et un fait confirmé. */
const apprendre = (titulaire: string) =>
  dans(titulaire, async (brut) => {
    const m = vrai(brut);
    const style = async (contexte: string, d: string) =>
      m.sql("INSERT INTO styles (contexte, description_c, maj_le, source) VALUES (?, ?, 1, 'gmail_envoyes')", contexte, await m.c(d, "styles:description"));
    await style("mail:pro", "ouverture: Bonjour, cloture: Bien à vous, longueur: courte");
    await style("mail:proche", "ouverture: Salut, ton: direct");
    const regle = async (texte: string, active: number, dure: number, registre: string | null) =>
      m.sql("INSERT INTO regles (texte_c, active, dure, registre, cree_le) VALUES (?, ?, ?, ?, 1)", await m.c(texte, "regles:texte"), active, dure, registre);
    await regle("Jamais de point d'exclamation", 1, 0, "pro");
    await regle("Ne jamais payer sans moi", 1, 1, null);
    await regle("Préférence retirée", 0, 0, null);
    await regle("Ma femme est enceinte de trois mois", 1, 0, null); // classe A : jamais dans une rédaction
    m.sql(
      "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, vu, cree_le) VALUES (?, ?, 'accueil', 1, 1, 0, 1, 1)",
      await m.c("adresse", "faits:attribut"), await m.c("12 rue des Essais", "faits:valeur"),
    );
  });

/** Le système de la rédaction partie chez le modèle : sa consigne fixe, puis sa partie variable. */
async function systeme(): Promise<string[]> {
  for (const x of await journal()) {
    if (x.chemin !== "/v1/messages" && !x.chemin.endsWith("/chat/completions")) continue;
    const c = JSON.parse(x.corps) as Json;
    const s: string[] = x.chemin === "/v1/messages" ? ((c.system ?? []) as Json[]).map((y) => y.text) : [(c.messages as Json[]).find((y) => y.role === "system")?.content ?? ""];
    if (s[0]?.startsWith("You write short, clear messages")) return s;
  }
  throw new Error("aucune rédaction partie");
}

beforeEach(viderJournaux);

describe("la voix du clone dans un workflow", () => {
  it("la rédaction reçoit le style et les préférences ; ni règle dure, ni préférence éteinte, ni fait, ni ligne sensible", async () => {
    const { titulaire } = await inscrire("style-workflow@exemple.fr");
    await apprendre(titulaire);
    expect((await rediger(titulaire)).status).not.toBe("failed");
    const lu = (await systeme()).join("\n");
    for (const t of ["How the user writes", "mail:pro: ouverture: Bonjour, cloture: Bien à vous", "mail:proche: ouverture: Salut", "said by them (mail:pro): Jamais de point d'exclamation"]) expect(lu, t).toContain(t);
    for (const t of ["Ne jamais payer", "Préférence retirée", "enceinte", "rue des Essais"]) expect(lu, t).not.toContain(t);
  });

  it("la consigne fixe reste la même avec ou sans style ; sans style appris, rien ne s'ajoute", async () => {
    const { titulaire } = await inscrire("sans-style-workflow@exemple.fr");
    await rediger(titulaire);
    const sans = await systeme();
    expect(sans.join("\n")).not.toContain("How the user writes");
    await apprendre(titulaire);
    await viderJournaux();
    await rediger(titulaire);
    const avec = await systeme();
    expect(avec.join("\n").startsWith(sans[0])).toBe(true);
    expect(avec.join("\n").length).toBeGreaterThan(sans.join("\n").length);
  });
});
