// La rédaction d'un workflow écrit comme le titulaire (docs/clone-agent/30-clone-et-workflows.md, lot 1) : un mail à quelqu'un
// d'autre reçoit ses traits de style et ses préférences, sans aucun nom ; le reste ne reçoit rien du portrait.

import { beforeEach, describe, expect, it } from "vitest";
import { ecritAQuelquUn, toutesLesEtapes, verifier, WORKFLOWS } from "../commun/workflows";
import { lireConfig } from "../commun/config";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as workflows from "../src/titulaire/workflows";
import { dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;
const vrai = (m: unknown) => m as VraiMagasin;
const MODELE = "finance-bookkeeper-controller.relance-facture";
const ESSAI = "finance-bookkeeper-controller.style-essai";
const ENTREE = { facture: "F-2026-12", client: "Julie", courriel: "julie@exemple.fr", sujet: "Facture F-2026-12", titre_rappel: "Relancer Julie", rappel_debut: "2026-12-14T09:00:00Z", rappel_fin: "2026-12-14T09:15:00Z" };
/** Une rédaction, puis le mail qui la porte : au client, ou au titulaire lui-même. */
const graphe = (a: Json) => [
  { type: "mapping", id: "consigne", mapConfig: JSON.stringify({ prompt: { template: "Write to the client.\n<client>${initData.client}</client>" } }) },
  { type: "agent", id: "brouillon", agentId: "redaction" },
  { type: "mapping", id: "mail", mapConfig: JSON.stringify({ a, objet: { initData: true, path: "sujet" }, corps: { step: "brouillon", path: "text" } }) },
  { type: "tool", id: "envoi", toolId: "clone_envoyer_mail" },
];
const AU_CLIENT = { initData: true, path: "courriel" };
const A_SOI = { titulaire: "courriel" };

async function rediger(titulaire: string, a: Json = AU_CLIENT): Promise<Json> {
  const g = structuredClone(WORKFLOWS.get(MODELE)!) as unknown as Json;
  Object.assign(g, { id: ESSAI, graph: graphe(a) });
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
    await style("mail:fr:pro", "ouverture: Bonjour Madame, cloture: Cordialement, Camille, 079 123 45 67, longueur: courte");
    await style("mail:fr:proche", "ouverture: Salut Marc, ton: direct");
    await style("mail:de:pro", "ouverture: Guten Tag, cloture: Freundliche Grüsse");
    await style("mail:fr:ami", "ouverture: Coucou Léa");
    const regle = async (texte: string, active: number, dure: number, registre: string | null) =>
      m.sql("INSERT INTO regles (texte_c, active, dure, registre, cree_le) VALUES (?, ?, ?, ?, 1)", await m.c(texte, "regles:texte"), active, dure, registre);
    await regle("Jamais de point d'exclamation", 1, 0, "pro");
    await regle("Ne jamais payer sans moi", 1, 1, null);
    await regle("Préférence retirée", 0, 0, null);
    await regle("Avec Julie Martin, reste froid", 1, 0, null);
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
    for (const t of [
      "How the user writes",
      "The request comes first",
      "- mail:fr:pro: ouverture: Bonjour Madame, cloture: Cordialement, longueur: courte\n",
      "- mail:fr:proche: ton: direct\n",
      "- mail:de:pro: ouverture: Guten Tag, cloture: Freundliche Grüsse\n",
      "said by them (mail:pro): Jamais de point d'exclamation",
    ]) expect(lu, t).toContain(t);
    for (const t of ["Ne jamais payer", "Préférence retirée", "enceinte", "rue des Essais"]) expect(lu, t).not.toContain(t);
    // Aucun nom, aucun téléphone, même sous un jeton que le retour rendrait en clair.
    const styles = lu.slice(lu.indexOf("How the user writes"));
    for (const t of ["Marc", "Camille", "Léa", "Julie", "079", "mail:fr:ami", "[P", "[T"]) expect(styles, t).not.toContain(t);
  });

  it("un texte que le titulaire reçoit lui-même s'écrit sans son style", async () => {
    const { titulaire } = await inscrire("rapport-workflow@exemple.fr");
    await apprendre(titulaire);
    expect((await rediger(titulaire, A_SOI)).status).not.toBe("failed");
    expect((await systeme()).join("\n")).not.toContain("How the user writes");
  });

  it("un style illisible ne perd pas le message : il s'écrit sans lui, et c'est compté", async () => {
    const { titulaire } = await inscrire("style-illisible@exemple.fr");
    await apprendre(titulaire);
    await dans(titulaire, async (m) => vrai(m).sql("UPDATE styles SET description_c = 'illisible'"));
    expect((await rediger(titulaire)).status).not.toBe("failed");
    expect((await systeme()).join("\n")).not.toContain("How the user writes");
    expect(await dans(titulaire, async (m) => vrai(m).sql<{ valeur: number }>("SELECT valeur FROM compteurs WHERE nom = 'workflows_style_illisible'")[0]?.valeur)).toBe(1);
  });

  it("chez un titulaire en niveau strict, le style reste sur les modèles maison avec le reste", async () => {
    const { titulaire } = await inscrire("strict-workflow@exemple.fr");
    await apprendre(titulaire);
    await dans(titulaire, async (m) => {
      const c = vrai(m).config();
      vrai(m).poserConfig(lireConfig({ ...c, clone: { ...c.clone, niveau: "strict" } }));
    });
    await viderJournaux();
    await rediger(titulaire);
    expect((await systeme()).join("\n")).toContain("How the user writes");
    expect((await journal()).filter((x) => x.chemin === "/v1/messages")).toEqual([]);
  });

  it("dans le catalogue, seuls les mails à quelqu'un d'autre prennent le style", () => {
    const ecrivent = [...WORKFLOWS].flatMap(([id, g]) =>
      toutesLesEtapes(g).some((e) => e.type === "agent" && e.agentId === "redaction" && ecritAQuelquUn(g, e.id)) ? [id.split(".").at(-1)] : [],
    );
    expect([...new Set(ecrivent)].sort()).toEqual([
      "accueil-salarie", "compte-rendu", "fixer-rendez-vous", "pieces-manquantes", "rappel-rendez-vous", "relance-facture", "relancer-candidat",
      "relancer-impaye", "relancer-prospect", "repondre-prospect", "retour-commande", "suivi-apres-rendez-vous",
    ]);
    const accueil = [...WORKFLOWS.values()].find((g) => g.id.endsWith(".accueil-salarie"))!;
    expect([ecritAQuelquUn(accueil, "bienvenue"), ecritAQuelquUn(accueil, "taches")]).toEqual([true, false]);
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
