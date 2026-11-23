// Le routage des modèles et les crédits (lot C4.4, docs/clone-agent/18-plan-c4.md) : le palier léger d'abord, le standard
// quand il le faut (un échec, une écriture au nom du titulaire, un texte dans son style), le difficile sur demande et en
// Pro ou Ultra seulement ; rien de ce que le sas et les niveaux interdisent ne sort ; la part du léger, le coût par tâche
// et par mission au relevé chiffré ; l'alerte à 80 % une seule fois par mois.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Gamme, Niveau } from "../commun/modele";
import { lireConfig } from "../commun/config";
import { releve } from "../src/titulaire/lectures";
import type { Magasin } from "../src/titulaire/magasin";
import { executerTache, texteDe } from "../src/titulaire/moteur";
import { OUTILS_CLONE } from "../src/titulaire/outils";
import { MIGRATIONS, VERSION_SCHEMA } from "../src/titulaire/schema";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

/** Les appels partis chez Claude, dans l'ordre : le modèle et le corps lu. */
const claude = async () => (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => JSON.parse(x.corps) as Json);
const modeles = async () => (await claude()).map((c) => c.model as string);
const message = async (jeton: string, texte: string) => (await appel("/messages", jeton, { texte })).corps as Json;
const leReleve = (titulaire: string) => dans(titulaire, async (m) => releve(m as unknown as Magasin));
const caisse = (nom: string) => env.TRESORERIE_ESSAI.get(env.TRESORERIE_ESSAI.idFromName(nom));
const poser = (titulaire: string, cle: string, valeur: string | number) =>
  dans(titulaire, async (m) => m.sql("INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", cle, String(valeur)));

/** Une tâche menée directement par le moteur, comme le font les brouillons, le jeu ou une mission. */
const tache = (titulaire: string, t: { texte: string; gamme?: Gamme; cout?: number; style?: boolean; niveau?: Niveau; mission?: number; id?: string }) =>
  dans(titulaire, async (m) =>
    executerTache(m as unknown as Magasin, {
      ...(t.id ? { id: t.id } : {}),
      origine: t.mission ? "mission" : "titulaire",
      gamme: t.gamme ?? "standard",
      cout: t.cout ?? 1,
      systeme: "You are the user's personal AI clone.",
      outils: OUTILS_CLONE,
      nouveaux: [texteDe(t.texte)],
      ...(t.style ? { style: true } : {}),
      ...(t.niveau ? { niveau: t.niveau } : {}),
      ...(t.mission ? { cause: { genre: "mission" as const, ref: t.mission } } : {}),
    }),
  );

/** Les notifications du titulaire, déchiffrées. */
const notifications = (titulaire: string) =>
  dans(titulaire, async (m) => {
    const l: string[] = [];
    for (const n of m.sql("SELECT texte_c FROM notifications ORDER BY id")) l.push(await m.d(n.texte_c, "notifications:texte"));
    return l;
  });

beforeEach(viderJournaux);

describe("le routage", () => {
  it("tout ce qui sort commence au palier léger, sans secours côté serveur", async () => {
    const { jeton, titulaire } = await inscrire("c44-leger@exemple.fr");
    const r = await message(jeton, "Bonjour.");
    expect(r.reponse).toBe("D'accord.");
    const [c] = await claude();
    expect(c.model).toBe("claude-haiku-5-5");
    // Le modèle léger n'a pas de secours côté serveur : l'option n'est jamais envoyée.
    expect(c.fallbacks).toBeUndefined();
    const rel = await leReleve(titulaire);
    expect(rel).toMatchObject({ tours_leger: 1, appels_leger: 1, cout_leger: 27, part_leger: 100 });
    expect(rel.montees_echec).toBeUndefined();
  });

  it("un refus du léger : le même tour rejoué au standard, son coût compté", async () => {
    const { jeton, titulaire } = await inscrire("c44-refus@exemple.fr");
    const avant = (await caisse("anthropic").etat()).depense;
    const r = await message(jeton, "ÉCHOUE-LÉGER Bonjour.");
    expect(r.reponse).toBe("D'accord.");
    expect(r.credits).toBe(1);
    const [leger, standard] = await claude();
    expect([leger.model, standard.model]).toEqual(["claude-haiku-5-5", "claude-sonnet-5-5"]);
    // Le standard reçoit exactement ce qu'a reçu le léger : la réponse écartée n'entre pas au fil.
    expect(standard.messages).toEqual(leger.messages);
    expect(standard.system).toEqual(leger.system);
    // Le standard garde son secours côté serveur.
    expect(standard.fallbacks).toBe("default");
    // 120 jetons lus au léger (12), puis 120 lus et 30 écrits au standard (540).
    expect((await caisse("anthropic").etat()).depense - avant).toBe(552);
    expect(await leReleve(titulaire)).toMatchObject({ montees_echec: 1, appels_leger: 1, appels_standard: 1, tours_standard: 1, cout_leger: 12, cout_standard: 540, part_leger: 0 });
  });

  it("une réponse vide du léger compte comme un échec", async () => {
    const { jeton, titulaire } = await inscrire("c44-vide@exemple.fr");
    expect((await message(jeton, "VIDE-LÉGER Bonjour.")).reponse).toBe("D'accord.");
    expect(await modeles()).toEqual(["claude-haiku-5-5", "claude-sonnet-5-5"]);
    expect((await leReleve(titulaire)).montees_echec).toBe(1);
  });

  it("le léger qui veut écrire au nom du titulaire : la tâche monte, et y reste", async () => {
    const { jeton, titulaire } = await inscrire("c44-ecrire@exemple.fr");
    const r = await message(jeton, `OUTIL envoyer_mail ${JSON.stringify({ a: "marc@exemple.net", sujet: "Jeudi", corps: "C'est d'accord." })}`);
    expect(r.actions.map((a: Json) => a.outil)).toEqual(["envoyer_mail"]);
    const appels = await claude();
    // Le léger, écarté ; le standard rejoue le tour ; le tour suivant (le résultat de l'outil) reste au standard.
    expect(appels.map((c) => c.model)).toEqual(["claude-haiku-5-5", "claude-sonnet-5-5", "claude-sonnet-5-5"]);
    expect(appels[1].messages).toEqual(appels[0].messages);
    // Rien du léger dans le fil du standard : son appel d'outil n'y est pas.
    expect(appels[2].messages.filter((x: Json) => x.role === "assistant")).toHaveLength(1);
    expect(await leReleve(titulaire)).toMatchObject({ montees_ecriture: 1, tours_standard: 2, appels_leger: 1, appels_standard: 2 });
    // Une lecture (chercher, lire) ne fait pas monter : seule une écriture au nom du titulaire.
    await viderJournaux();
    await message(jeton, "Bonjour encore.");
    expect(await modeles()).toEqual(["claude-haiku-5-5"]);
  });

  it("un texte dans le style du titulaire part d'emblée au standard", async () => {
    const { titulaire } = await inscrire("c44-style@exemple.fr");
    const r = await tache(titulaire, { texte: "Écris la réponse au mail.", style: true, cout: 0 });
    expect(r.echec).toBeUndefined();
    expect(await modeles()).toEqual(["claude-sonnet-5-5"]);
    expect(await leReleve(titulaire)).toMatchObject({ montees_style: 1, tours_standard: 1 });
  });

  it("le difficile : sur demande, en Pro et en Ultra seulement, à 5 crédits", async () => {
    const libre = await inscrire("c44-difficile-free@exemple.fr");
    let r = await tache(libre.titulaire, { texte: "Décide pour moi.", gamme: "difficile", cout: 5 });
    // En Free (et en Plus) : la gamme standard, au palier standard, au poids d'une tâche.
    expect(r.credits).toBe(1);
    expect(await modeles()).toEqual(["claude-sonnet-5-5"]);
    expect(await leReleve(libre.titulaire)).toMatchObject({ montees_difficile: 1, utilises: 1 });

    await viderJournaux();
    const plus = await inscrire("c44-difficile-plus@exemple.fr");
    await poser(plus.titulaire, "offre", "plus");
    r = await tache(plus.titulaire, { texte: "Décide pour moi.", gamme: "difficile", cout: 5 });
    expect(r.credits).toBe(1);
    expect(await modeles()).toEqual(["claude-sonnet-5-5"]);

    await viderJournaux();
    const pro = await inscrire("c44-difficile-pro@exemple.fr");
    await poser(pro.titulaire, "offre", "pro");
    r = await tache(pro.titulaire, { texte: "Décide pour moi.", gamme: "difficile", cout: 5 });
    expect(r.credits).toBe(5);
    const [c] = await claude();
    expect(c.model).toBe("claude-opus-5-5");
    expect(c.fallbacks).toBe("default");
    const rel = await leReleve(pro.titulaire);
    expect(rel).toMatchObject({ tours_difficile: 1, appels_difficile: 1, part_leger: 0, utilises: 5 });
    expect(rel.montees_difficile).toBeUndefined();
  });
});

describe("rien ne sort de ce que le sas et les niveaux interdisent", () => {
  it("le niveau strict : aucune tâche chez Claude, même un échec ou une écriture", async () => {
    const { jeton, titulaire } = await inscrire("c44-strict@exemple.fr");
    await dans(titulaire, async (m) => {
      const mm = m as unknown as Magasin;
      const c = mm.config();
      mm.poserConfig(lireConfig({ ...c, clone: { ...c.clone, niveau: "strict" } }));
    });
    await message(jeton, "ÉCHOUE-LÉGER Bonjour.");
    await message(jeton, `OUTIL envoyer_mail ${JSON.stringify({ a: "marc@exemple.net", sujet: "Jeudi", corps: "Oui." })}`);
    await tache(titulaire, { texte: "Écris la réponse au mail.", style: true, cout: 0 });
    expect(await claude()).toEqual([]);
    const rel = await leReleve(titulaire);
    expect(rel.tours_leger ?? 0).toBe(0);
    expect(rel.route_exterieur ?? 0).toBe(0);
  });

  it("une tâche stricte chez un titulaire standard, et une donnée de classe A : rien chez Claude", async () => {
    const { jeton, titulaire } = await inscrire("c44-classe-a@exemple.fr");
    await tache(titulaire, { texte: "ÉCHOUE-LÉGER Bonjour.", niveau: "strict" });
    await message(jeton, "ÉCHOUE-LÉGER Mon IBAN est FR76 3000 6000 0112 3456 7890 189.");
    await tache(titulaire, { texte: "Décide pour moi, mon IBAN est FR76 3000 6000 0112 3456 7890 189.", gamme: "difficile", cout: 5 });
    expect(await claude()).toEqual([]);
  });
});

describe("les crédits", () => {
  it("l'alerte à 80 % : une seule notification par mois, même après une recharge", async () => {
    const { jeton, titulaire } = await inscrire("c44-alerte@exemple.fr");
    const texte = "Vous avez utilisé 80\u00a0% de vos crédits du mois.";
    // Free : 25 crédits ; le seuil est à 20.
    await poser(titulaire, "periode", new Date().toISOString().slice(0, 7));
    await poser(titulaire, "credits_utilises", 18);
    await message(jeton, "Bonjour.");
    expect(await notifications(titulaire)).not.toContain(texte);
    await message(jeton, "Bonjour.");
    expect((await notifications(titulaire)).filter((t) => t === texte)).toHaveLength(1);
    await message(jeton, "Bonjour.");
    // Une recharge repasse sous le seuil ; le repasser ne prévient pas une seconde fois dans le mois.
    await poser(titulaire, "recharges", 100);
    await poser(titulaire, "credits_utilises", 99);
    await message(jeton, "Bonjour.");
    expect((await notifications(titulaire)).filter((t) => t === texte)).toHaveLength(1);
    expect((await leReleve(titulaire)).alertes_credits).toBe(1);
    // Un nouveau mois : la jauge repart, l'alerte peut revenir (l'alerte d'avant date du mois passé).
    await poser(titulaire, "periode", "2000-01");
    await poser(titulaire, "alerte_credits", "2000-01");
    await message(jeton, "Bonjour.");
    await poser(titulaire, "credits_utilises", 19);
    await message(jeton, "Bonjour.");
    expect((await notifications(titulaire)).filter((t) => t === texte)).toHaveLength(2);
  });

  it("une tâche qui n'a rien pu faire : aucun crédit, pas d'alerte, mais son coût reste au relevé", async () => {
    const { jeton, titulaire } = await inscrire("c44-alerte-rembourse@exemple.fr");
    await poser(titulaire, "periode", new Date().toISOString().slice(0, 7));
    await poser(titulaire, "credits_utilises", 19);
    // Un refus du léger, puis du standard : la tâche échoue, elle est remboursée.
    const r = await message(jeton, "ÉCHOUE-TOUT Bonjour.");
    expect(r.credits).toBe(0);
    expect(await modeles()).toEqual(["claude-haiku-5-5", "claude-sonnet-5-5"]);
    expect(await notifications(titulaire)).toEqual([]);
    const [ligne] = await dans(titulaire, async (m) => m.sql("SELECT credits, cout FROM taches"));
    expect(ligne.credits).toBe(0);
    expect(ligne.cout).toBeGreaterThanOrEqual(12 + 240);
    expect((await leReleve(titulaire)).utilises).toBe(19);
  });

  it("les poids des tâches", async () => {
    const { POIDS } = await import("../commun/offres");
    expect(POIDS).toMatchObject({ tache: 1, difficile: 5, navigateur: 6, minuteVocale: 4, minuteAppel: 6, minuteVideo: 50, tri: 0, pointDuJour: 0, consolidation: 0, memoire: 0 });
  });
});

describe("le relevé chiffré", () => {
  it("le coût réel par origine, par mission et par crédit, en nombres seulement", async () => {
    const { jeton, titulaire } = await inscrire("c44-releve@exemple.fr");
    await message(jeton, "Bonjour.");
    await message(jeton, "ÉCHOUE-LÉGER Bonjour.");
    await tache(titulaire, { texte: "Relance les factures.", mission: 7 });
    await tache(titulaire, { texte: "Relance encore.", mission: 7 });
    const rel = await leReleve(titulaire);
    // Chaque tâche garde son coût réel : l'appel extérieur (27 au léger ; 12 puis 540 quand il monte), et le détecteur
    // d'entités maison du tour.
    const lignes = await dans(titulaire, async (m) => m.sql("SELECT origine, credits, cout, mission FROM taches ORDER BY cree_le"));
    expect(lignes.map((l) => [l.origine, l.credits, l.mission])).toEqual([
      ["titulaire", 1, null],
      ["titulaire", 1, null],
      ["mission", 1, 7],
      ["mission", 1, 7],
    ]);
    const couts = lignes.map((l) => l.cout as number);
    expect(couts[0]).toBeGreaterThanOrEqual(27);
    expect(couts[1]).toBeGreaterThanOrEqual(552);
    expect(couts[1] - couts[0]).toBeGreaterThanOrEqual(552 - 27 - 5);
    const somme = (l: number[]) => l.reduce((a, b) => a + b, 0);
    expect(rel).toMatchObject({
      origine_titulaire_nombre: 2,
      origine_titulaire_credits: 2,
      origine_titulaire_cout: couts[0] + couts[1],
      origine_titulaire_cout_moyen: Math.round((couts[0] + couts[1]) / 2),
      origine_titulaire_cout_max: Math.max(couts[0], couts[1]),
      origine_mission_nombre: 2,
      mission_7_nombre: 2,
      mission_7_credits: 2,
      mission_7_cout: couts[2] + couts[3],
      mission_7_cout_max: Math.max(couts[2], couts[3]),
    });
    // Le coût moyen d'un crédit, sur les tâches payées.
    expect(rel.cout_par_credit).toBe(Math.round(somme(couts) / 4));
    // Seuls l'offre et la version de la clé sont des mots.
    for (const [k, v] of Object.entries(rel)) if (k !== "offre" && k !== "cle_version") expect(typeof v, k).toBe("number");
  });

  it("une tâche reprise additionne ses crédits et son coût", async () => {
    const { titulaire } = await inscrire("c44-reprise@exemple.fr");
    await tache(titulaire, { texte: "Bonjour.", id: "reprise" });
    const [un] = await dans(titulaire, async (m) => m.sql("SELECT credits, cout FROM taches WHERE id = 'reprise'"));
    await tache(titulaire, { texte: "Bonjour encore.", id: "reprise" });
    const [deux] = await dans(titulaire, async (m) => m.sql("SELECT credits, cout FROM taches WHERE id = 'reprise'"));
    expect(un.credits).toBe(1);
    expect(deux.credits).toBe(2);
    expect(deux.cout).toBeGreaterThan(un.cout);
  });

  it("une instance née en version 9 reçoit le coût et la mission de ses tâches", async () => {
    const { titulaire } = await inscrire("c44-migration@exemple.fr");
    expect(VERSION_SCHEMA).toBeGreaterThanOrEqual(10);
    expect(MIGRATIONS[10]).toHaveLength(2);
    await dans(titulaire, async (m) => {
      m.sql("ALTER TABLE taches DROP COLUMN cout");
      m.sql("ALTER TABLE taches DROP COLUMN mission");
      m.sql("UPDATE reglages SET valeur = '9' WHERE cle = 'schema'");
    });
    const { runInDurableObject } = await import("cloudflare:test");
    const { instanceDe } = await import("../src/porte/instances");
    await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, e) => {
      (o as unknown as { migrer(): void }).migrer();
      const colonnes = e.storage.sql.exec("SELECT name FROM pragma_table_info('taches')").toArray().map((c) => c.name);
      expect(colonnes).toContain("cout");
      expect(colonnes).toContain("mission");
      expect(e.storage.sql.exec("SELECT valeur FROM reglages WHERE cle = 'schema'").one().valeur).toBe(String(VERSION_SCHEMA));
    });
  });
});

// En dernier : il remplit la part des gratuits chez Claude pour la journée.
describe("le plafond au moment de monter", () => {
  it("le standard au plafond : la réponse du léger reste, rien ne monte", async () => {
    const { jeton, titulaire } = await inscrire("c44-plafond@exemple.fr");
    // La part des gratuits (30 % de 50 $) presque prise : le léger passe encore, pas le standard.
    const part = caisse("anthropic:gratuit");
    const { depense, reserve } = await part.etat();
    await part.regler(null, 15_000_000 - depense - reserve - 60_000);
    const r = await message(jeton, "ÉCHOUE-LÉGER Bonjour.");
    expect(await modeles()).toEqual(["claude-haiku-5-5"]);
    // La réponse du léger est écartée : le tour finit en erreur, rien n'est facturé.
    expect(r.reponse).toBe("Je n'ai pas pu terminer pour le moment.");
    expect(r.credits).toBe(0);
    const rel = await leReleve(titulaire);
    expect(rel.montees_echec).toBeUndefined();
    expect(rel).toMatchObject({ tours_leger: 1, appels_leger: 1 });
    // Aucune réservation oubliée : tout est réglé.
    expect((await part.etat()).reserve).toBe(0);
  });

  it("le standard au plafond : une écriture du léger au nom du titulaire n'est jamais faite", async () => {
    const { jeton } = await inscrire("c44-plafond-ecrire@exemple.fr");
    await viderJournaux();
    const r = await message(jeton, `OUTIL envoyer_mail ${JSON.stringify({ a: "marc@exemple.net", sujet: "Jeudi", corps: "Oui." })}`);
    expect(await modeles()).toEqual(["claude-haiku-5-5"]);
    expect(r.actions).toEqual([]);
    expect(r.credits).toBe(0);
  });
});
