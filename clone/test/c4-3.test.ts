// C4.3 : les règles dures dites en langage naturel. Une règle dite en mots est traduite sur les modèles maison en termes à
// surveiller, montrée au titulaire dans son portrait ; tant qu'il ne l'a pas confirmée, une action qu'elle toucherait attend
// son accord ; confirmée, elle refuse ; une règle qui ne se dit pas en termes reste une consigne.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { autonomieDeDepart, decider } from "../src/titulaire/autonomie";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";
import { lireTraduction } from "../src/titulaire/regles";
import { dejaFait } from "./deja-fait";

type Json = Record<string, any>;

async function appel(chemin: string, jeton?: string, corps?: unknown, methode?: string) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: methode ?? (corps === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as { jeton: string; titulaire: string };

const outil = async (jeton: string, nom: string, entree: unknown) =>
  ((await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json).actions as Json[];

const stub = (titulaire: string) => instanceDe(env, titulaire, "europe");
const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) => runInDurableObject(await stub(titulaire), async (o) => f((o as unknown as { m: Magasin }).m));

const regle = async (jeton: string, id: number) => ((await appel("/portrait", jeton)).corps.regles as Json[]).find((r) => r.id === id)!;
const evenement = (titre: string) => ({ titre, debut: "2026-12-04T10:00:00Z", fin: "2026-12-04T11:00:00Z" });
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as { chemin: string; corps: string }[];

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("une règle dite en mots (C4.3)", () => {
  it("traduite sur les modèles maison, montrée, puis : proposée tant qu'elle n'est pas confirmée, refusée ensuite", async () => {
    const { jeton, titulaire } = await inscrire("c43-cycle@exemple.fr");
    await dejaFait(titulaire);
    const { id } = (await appel("/regles", jeton, { texte: "Ne prends jamais de rendez-vous « garagiste » pour moi" })).corps;
    expect((await regle(jeton, id)).traduction).toEqual({ etat: "a_traduire" });
    await runDurableObjectAlarm(await stub(titulaire));
    // La traduction, montrée : les termes et le domaine, à confirmer.
    expect((await regle(jeton, id)).traduction).toEqual({ etat: "proposee", termes: ["garagiste"], domaine: null });
    expect((await appel("/notifications", jeton)).corps.map((n: Json) => n.texte)).toContain("Une règle que vous m'avez donnée attend votre accord dans votre portrait.");
    // Le texte de la règle est resté sur les modèles maison : rien vers l'extérieur.
    const j = await journal();
    expect(j.filter((x) => x.chemin === "/v1/messages")).toEqual([]);
    expect(j.some((x) => x.chemin.endsWith("/chat/completions") && x.corps.includes("garagiste"))).toBe(true);

    // Pas encore confirmée : l'action attend l'accord, rien n'est créé ; une action qu'elle ne touche pas passe.
    const [p] = await outil(jeton, "creer_evenement", evenement("Garagiste"));
    expect(p).toMatchObject({ decision: "proposer", raison: `Une règle que vous m'avez donnée pourrait l'interdire (règle ${id}) : confirmez-la dans votre portrait.` });
    // Jamais validable en lot : elle se regarde seule.
    expect(((await appel("/a-valider", jeton)).corps as Json[]).find((c) => c.id === p.aValider)).toMatchObject({ motif: "regle", lot: false });
    const [libre] = await outil(jeton, "creer_evenement", evenement("Coiffeur"));
    expect(libre).toMatchObject({ decision: "agir" });

    // Confirmée : une règle dure, qui refuse.
    expect((await appel(`/regles/${id}`, jeton, { decision: "accepter" })).statut).toBe(200);
    const r = await regle(jeton, id);
    expect(r).toMatchObject({ motif: "garagiste", domaine: null, traduction: null });
    const [refus] = await outil(jeton, "creer_evenement", evenement("Garagiste"));
    expect(refus).toMatchObject({ decision: "refuser", raison: `Une de vos règles l'interdit (règle ${id}).` });
    // Et la proposition d'avant, validée maintenant : la règle confirmée l'emporte sur le « oui ».
    expect((await appel(`/a-valider/${p.aValider}`, jeton, { decision: "oui" })).corps.erreur).toBe("interdit par une règle du titulaire");
    // Déjà active : elle ne se retraduit pas.
    expect((await appel(`/regles/${id}`, jeton, { decision: "consigne" })).statut).toBe(400);
    // Dite autrement dans le portrait : les termes d'avant ne valent plus, la nouvelle traduction est de nouveau à confirmer.
    expect((await appel("/portrait/corriger", jeton, { genre: "regle", id, valeur: "Jamais de rendez-vous « piscine »" })).statut).toBe(200);
    expect(await regle(jeton, id)).toMatchObject({ motif: null, traduction: { etat: "a_traduire" } });
    await runDurableObjectAlarm(await stub(titulaire));
    expect((await regle(jeton, id)).traduction).toMatchObject({ etat: "proposee", termes: ["piscine"] });
    const [garagiste] = await outil(jeton, "creer_evenement", evenement("Garagiste"));
    expect(garagiste).toMatchObject({ decision: "agir" });
  });

  it("un motif écrit à la main reste le sien quand le texte change ; le domaine choisi par le titulaire l'emporte", async () => {
    const { jeton, titulaire } = await inscrire("c43-domaine@exemple.fr");
    const main = (await appel("/regles", jeton, { texte: "Jamais de virement", motif: "virement" })).corps.id;
    expect((await appel("/portrait/corriger", jeton, { genre: "regle", id: main, valeur: "Jamais aucun virement" })).statut).toBe(200);
    expect(await regle(jeton, main)).toMatchObject({ motif: "virement", traduction: null });
    // Le modèle ne devine aucun domaine ; le titulaire a dit « agenda » : la règle reste dans l'agenda, provisoire comme confirmée.
    const { id } = (await appel("/regles", jeton, { texte: "Rien avec « loto »", domaine: "agenda" })).corps;
    await runDurableObjectAlarm(await stub(titulaire));
    expect(await dans(titulaire, async (m) => (await (await import("../src/titulaire/regles")).provisoires(m)).map((r) => r.domaine))).toEqual(["agenda"]);
    expect((await appel(`/regles/${id}`, jeton, { decision: "accepter" })).statut).toBe(200);
    expect(await regle(jeton, id)).toMatchObject({ motif: "loto", domaine: "agenda" });
  });

  it("le titulaire donne ses propres termes ; un motif illisible, un secret ou un domaine inconnu sont refusés", async () => {
    const { jeton, titulaire } = await inscrire("c43-termes@exemple.fr");
    const { id } = (await appel("/regles", jeton, { texte: "Pas de « virement » par mail" })).corps;
    await runDurableObjectAlarm(await stub(titulaire));
    expect((await regle(jeton, id)).traduction).toEqual({ etat: "proposee", termes: ["virement"], domaine: "mails" });
    expect((await appel(`/regles/${id}`, jeton, { decision: "accepter", motif: "(virement)" })).statut).toBe(400);
    expect((await appel(`/regles/${id}`, jeton, { decision: "accepter", motif: "mot de passe Tournesol-8841" })).statut).toBe(400);
    expect((await appel(`/regles/${id}`, jeton, { decision: "accepter", motif: "virement|iban", domaine: "mail" })).statut).toBe(400);
    expect((await appel(`/regles/${id}`, jeton, { decision: "accepter", motif: "virement|iban|rib" })).statut).toBe(200);
    expect(await regle(jeton, id)).toMatchObject({ motif: "virement|iban|rib", domaine: "mails", traduction: null });
  });

  it("une règle qui ne se dit pas en termes reste une consigne : elle ne bloque rien, et le portrait le dit", async () => {
    const { jeton, titulaire } = await inscrire("c43-consigne@exemple.fr");
    await dejaFait(titulaire);
    const { id } = (await appel("/regles", jeton, { texte: "Réponds toujours poliment" })).corps;
    await runDurableObjectAlarm(await stub(titulaire));
    expect((await regle(jeton, id)).traduction).toEqual({ etat: "consigne" });
    const [a] = await outil(jeton, "creer_evenement", evenement("Réunion"));
    expect(a).toMatchObject({ decision: "agir" });
    // Le titulaire peut toujours lui donner des termes lui-même.
    expect((await appel(`/regles/${id}`, jeton, { decision: "accepter", motif: "grossier" })).statut).toBe(200);
  });

  it("une traduction en panne est réessayée, puis devient une consigne après trois essais", async () => {
    const { jeton, titulaire } = await inscrire("c43-panne@exemple.fr");
    const { id } = (await appel("/regles", jeton, { texte: "TRADUCTION-PANNE jamais « banque »" })).corps;
    await runDurableObjectAlarm(await stub(titulaire));
    expect((await regle(jeton, id)).traduction).toEqual({ etat: "a_traduire", essais: 1 });
    const { traduire } = await import("../src/titulaire/regles");
    await dans(titulaire, async (m) => {
      await traduire(m);
      await traduire(m);
    });
    expect((await regle(jeton, id)).traduction).toEqual({ etat: "consigne", echec: true });
    // Accepter sans traduction ni motif : rien à accepter.
    expect((await appel(`/regles/${id}`, jeton, { decision: "accepter" })).statut).toBe(400);
    // Une consigne faute de traduction est retentée au point du jour (une vraie consigne, jamais).
    expect(await dans(titulaire, async (m) => (await import("../src/titulaire/regles")).rattraper(m))).toBe(true);
    expect((await regle(jeton, id)).traduction).toEqual({ etat: "a_traduire" });
  });

  it("plusieurs règles en panne : une seule échéance de traduction, un essai par heure", async () => {
    const { jeton, titulaire } = await inscrire("c43-echeance@exemple.fr");
    const a = (await appel("/regles", jeton, { texte: "TRADUCTION-PANNE « a1 »" })).corps.id;
    const b = (await appel("/regles", jeton, { texte: "TRADUCTION-PANNE « b2 »" })).corps.id;
    await runDurableObjectAlarm(await stub(titulaire));
    expect((await regle(jeton, a)).traduction).toEqual({ etat: "a_traduire", essais: 1 });
    expect((await regle(jeton, b)).traduction).toEqual({ etat: "a_traduire", essais: 1 });
    expect(await dans(titulaire, async (m) => m.compte("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'traduire_regles'"))).toBe(1);
  });

  it("dite à l'agent d'accueil ou notée avant C4.3, elle est traduite aussi ; changée, elle se retraduit ; oubliée, sa traduction aussi", async () => {
    const { jeton, titulaire } = await inscrire("c43-rattraper@exemple.fr");
    // Une règle notée avant C4.3 : sans motif, sans traduction.
    const id = await dans(titulaire, async (m) => {
      m.sql("INSERT INTO regles (texte_c, domaine, dure, cree_le) VALUES (?, NULL, 1, ?)", await m.c("Jamais « loterie »", "regles:texte"), Date.now());
      const id = m.dernier();
      const { rattraper } = await import("../src/titulaire/regles");
      expect(await rattraper(m)).toBe(true);
      expect(await rattraper(m)).toBe(false);
      return id;
    });
    await runDurableObjectAlarm(await stub(titulaire));
    expect((await regle(jeton, id)).traduction).toMatchObject({ etat: "proposee", termes: ["loterie"] });
    // Corrigée dans le portrait : retraduite.
    expect((await appel("/portrait/corriger", jeton, { genre: "regle", id, valeur: "Jamais « casino »" })).statut).toBe(200);
    await runDurableObjectAlarm(await stub(titulaire));
    expect((await regle(jeton, id)).traduction).toMatchObject({ etat: "proposee", termes: ["casino"] });
    // Oubliée : plus aucune trace de sa traduction.
    expect((await appel("/portrait/corriger", jeton, { genre: "regle", id, supprimer: true })).statut).toBe(200);
    expect(await dans(titulaire, async (m) => m.reglage(`regle_traduction:${id}`))).toBeNull();
  });
});

describe("la décision avec une règle pas encore confirmée", () => {
  const base = { domaine: "agenda" as const, genre: "agir" as const, origine: "titulaire" as const, inconnus: [], dejaFait: true, texte: "Dentiste demain" };
  const provisoire = { id: 1, domaine: null, motif: "dentiste", provisoire: true };

  it("proposer, jamais refuser ; une règle confirmée l'emporte ; observer reste observer ; une lecture passe", () => {
    const a = autonomieDeDepart();
    expect(decider(base, a, [provisoire], false).decision).toBe("proposer");
    expect(decider(base, a, [provisoire, { id: 2, domaine: null, motif: "demain" }], false).decision).toBe("refuser");
    expect(decider(base, { ...a, agenda: { ...a.agenda, agir: "observer" } }, [provisoire], false).decision).toBe("observer");
    expect(decider({ ...base, genre: "lire" }, a, [provisoire], false).decision).toBe("agir");
    expect(decider({ ...base, texte: "Coiffeur" }, a, [provisoire], false).decision).toBe("agir");
  });

  it("la sortie du modèle est lue avec méfiance : termes nettoyés, bornés, domaine connu seulement", () => {
    // Un terme trop court est écarté, une parenthèse retirée, un doublon fondu ; un domaine inconnu vaut « tous ».
    expect(lireTraduction('{"interdit":true,"termes":["virement","(iban)","virement","a"],"domaine":"banque"}')).toEqual({ etat: "proposee", termes: ["virement", "iban"], domaine: null });
    expect(lireTraduction('{"interdit":true,"termes":["a","b"]}')).toEqual({ etat: "consigne" });
    expect(lireTraduction('Voici : {"interdit":true,"termes":["casino"],"domaine":"mails"}')).toEqual({ etat: "proposee", termes: ["casino"], domaine: "mails" });
    expect(lireTraduction('{"interdit":false}')).toEqual({ etat: "consigne" });
    expect(lireTraduction("Je ne sais pas.")).toBeNull();
    expect((lireTraduction(JSON.stringify({ interdit: true, termes: Array.from({ length: 30 }, (_, i) => `terme${i}`) })) as { termes: string[] }).termes).toHaveLength(10);
  });
});
