// La recherche dans le passé de la conversation (src/titulaire/conversations.ts, choix de Julien du 06.12.2026) : par les mots
// et par le sens, dans la seule conversation de l'agent qui cherche ; les échanges gardés chez MEGGA retrouvés gardent la
// tâche sur les modèles maison (pas sur WhatsApp) ; un secret n'est jamais rendu ni vectorisé ; un échange effacé, ou qui citait
// un document supprimé, disparaît ; les moitiés de tour, l'heure, les dates, les bornes ; un passé retrouvé est un contenu lu.
// Le fil récent ne redonne rien de ce que la recherche écarte, et la recherche ne rend rien de ce qu'il montre ; la borne des
// recherches et le passé lu tiennent à travers la reprise.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { lireConfig } from "../commun/config";
import { instanceDe } from "../src/porte/instances";
import { OUTILS_AGENT, supprimer as supprimerAgent, tacheDe } from "../src/titulaire/agents";
import { BORNES_CONVERSATION, borner, CHERCHER_CONVERSATION, chercher, debutDuJour, outilConversation, vectoriser } from "../src/titulaire/conversations";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { DEMANDER_CHOIX } from "../src/titulaire/question";
import { INDEX, SCHEMA } from "../src/titulaire/schema";
import { appel, dans, inscrire, jouer, journal, toutDechiffre, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;
type Vecteurs = (x: { textes: string[] }) => Promise<{ vecteurs: number[][]; cout: number }>;

const JOUR = 86_400_000;
/** Plus vieux que le fil récent (7 jours) : seule la recherche peut le retrouver. */
const ancien = () => Date.now() - 10 * JOUR;
const ENVOI = { a: "julie@exemple.fr", sujet: "Acte", corps: "Bonjour Julie, voici l'acte." };
const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const outil = (requete: string, extra: Json = {}) => `OUTIL ${CHERCHER_CONVERSATION} ${JSON.stringify({ requete, ...extra })}`;
const lignes = (titulaire: string, requete: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(requete, ...p));
const vrai = <T>(titulaire: string, f: (m: VraiMagasin) => Promise<T>) => dans(titulaire, async (m) => f(m as unknown as VraiMagasin));
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const creer = async (jeton: string, prenom: string) => {
  const r = await appel("/agents", jeton, { prenom, specialite: { libre: "aide de bureau" }, outils: [...OUTILS_AGENT] });
  expect(r.statut).toBe(201);
  return r.corps.id as number;
};
const demander = async (jeton: string, id: number, texte: string) => {
  const r = await appel(`/agents/${id}/messages`, jeton, { texte });
  expect(r.statut).toBe(200);
  return r.corps as Json;
};
const message = async (jeton: string, texte: string) => {
  const r = await appel("/messages", jeton, { texte });
  expect(r.statut).toBe(200);
  return r.corps as Json;
};
/** Les appels de génération partis : chez le modèle extérieur (/v1/messages) et chez les modèles maison. */
const exterieurs = async () => (await journal()).filter((x) => x.chemin === "/v1/messages");
const maisons = async () => (await journal()).filter((x) => x.chemin.endsWith("/chat/completions"));
const vectorisations = async () => (await journal()).filter((x) => x.chemin.endsWith("/embeddings"));
const outilsDe = (corps: string) => ((JSON.parse(corps).tools ?? []) as Json[]).map((o) => (o.name ?? o.function?.name) as string);

/** Des échanges écrits tels quels dans la conversation d'un agent : [auteur, texte, fil, le, tache]. Rend leurs numéros. */
async function inserer(m: VraiMagasin, agent: number, l: [string, string, number, number, string?][]): Promise<number[]> {
  const ids: number[] = [];
  for (const [auteur, texte, fil, le, tache] of l) {
    m.sql("INSERT INTO echanges (auteur, canal, texte_c, fil, le, agent, tache) VALUES (?, 'app', ?, ?, ?, ?, ?)", auteur, await m.c(texte, "echanges:texte"), fil, le, agent, tache ?? null);
    ids.push(m.sql<{ id: number }>("SELECT MAX(id) AS id FROM echanges")[0].id);
  }
  return ids;
}

/** La passerelle remplacée pour ses seuls vecteurs, le temps de `f`. */
async function avecVecteurs<T>(m: VraiMagasin, vecteurs: Vecteurs, f: () => Promise<T>): Promise<T> {
  const env = m.env;
  const vraie = env.PASSERELLE;
  const passerelle = { generer: (x: Parameters<typeof vraie.generer>[0]) => vraie.generer(x), vecteurs };
  (m as unknown as { env: unknown }).env = new Proxy(env, { get: (o, k) => (k === "PASSERELLE" ? passerelle : (o as unknown as Record<string | symbol, unknown>)[k]) });
  try {
    return await f();
  } finally {
    (m as unknown as { env: unknown }).env = env;
  }
}
const UN = Array.from({ length: 64 }, (_, i) => (i === 0 ? 1 : 0));
/** Le même vecteur pour tout texte : tout est proche de tout par le sens. */
const identiques: Vecteurs = async (x) => ({ vecteurs: x.textes.map(() => UN), cout: 1 });

/** Un document déposé chez cet agent ; rend son numéro. */
async function deposer(jeton: string, agent: number, nom: string, texte: string): Promise<number> {
  const d = await SELF.fetch(`https://clone.megga.ai/agents/${agent}/documents`, {
    method: "POST",
    headers: { authorization: `Bearer ${jeton}`, "content-type": "text/plain", "x-nom": encodeURIComponent(nom) },
    body: new TextEncoder().encode(texte),
  });
  expect(d.status).toBe(201);
  return ((await d.json()) as Json).id as number;
}

/** Les résultats d'outils renvoyés au modèle extérieur, tels qu'ils sont partis. */
const resultatsPartis = async () =>
  (await exterieurs())
    .flatMap((x) => (JSON.parse(x.corps).messages as Json[]).flatMap((y) => (Array.isArray(y.content) ? (y.content as Json[]) : [])))
    .filter((b) => b.type === "tool_result")
    .map((b) => JSON.stringify(b.content));

/** L'outil construit pour cet agent, appelé tel que le modèle l'appellerait. */
const appeler = (o: Awaited<ReturnType<typeof outilConversation>>, entree: Json) => o!.executer({ type: "outil", id: "appel", nom: CHERCHER_CONVERSATION, entree }, "tache-essai");

beforeEach(viderJournaux);

describe("le cloisonnement", () => {
  it("1. un agent ne retrouve jamais la conversation d'un autre, ni par les mots ni par le sens ; ni le clone celle d'un agent, ni l'inverse", { timeout: 30_000 }, async () => {
    const { jeton, titulaire: t } = await inscrire("passe-cloison@exemple.fr");
    const a = await creer(jeton, "Margaux");
    const b = await creer(jeton, "Paul");
    await demander(jeton, a, "Le devis de Marc est de 4 200 euros.");
    await message(jeton, "Le contrat de Sophie arrive demain.");
    // Chacun a un échange ancien, hors du fil récent : l'outil lui est offert.
    await vrai(t, async (m) => {
      await inserer(m, b, [["titulaire", "Le planning de la semaine est prêt.", 1, ancien()]]);
      await inserer(m, 1, [["titulaire", "Le planning du mois est prêt.", 1, ancien()]]);
      await inserer(m, a, [["titulaire", "Le planning de l'année est prêt.", 1, ancien()]]);
    });
    // Par les mots.
    expect(await vrai(t, (m) => chercher(m, b, "devis Marc"))).toEqual([]);
    expect(await vrai(t, (m) => chercher(m, 1, "devis Marc"))).toEqual([]);
    expect(await vrai(t, (m) => chercher(m, a, "contrat Sophie"))).toEqual([]);
    // Par le sens : tous les vecteurs identiques, la demande comprise.
    const sens = await vrai(t, (m) =>
      avecVecteurs(m, identiques, async () => {
        await vectoriser(m);
        return { a: await chercher(m, a, "zzz qqq"), b: await chercher(m, b, "zzz qqq"), clone: await chercher(m, 1, "zzz qqq") };
      }),
    );
    expect(JSON.stringify(sens.a)).toContain("Marc");
    expect(JSON.stringify(sens.a)).not.toContain("Sophie");
    expect(JSON.stringify(sens.b)).not.toMatch(/Marc|Sophie/);
    expect(JSON.stringify(sens.clone)).toContain("Sophie");
    expect(JSON.stringify(sens.clone)).not.toContain("Marc");

    // Par la demande : l'agent B et le clone cherchent ; aucun tour parti ne porte ce qui est à un autre.
    const partis = async () => [...(await exterieurs()), ...(await maisons())].map((x) => x.corps).join("\n");
    for (const [qui, requete, interdits] of [
      [b, "devis", ["Marc", "4 200", "Sophie"]],
      [1, "devis", ["Marc", "4 200"]],
      [a, "contrat", ["Sophie"]],
    ] as [number, string, string[]][]) {
      await viderJournaux();
      const r = qui === 1 ? await message(jeton, outil(requete)) : await demander(jeton, qui, outil(requete));
      expect(r.actions).toEqual([{ outil: CHERCHER_CONVERSATION, decision: "lu" }]);
      const p = await partis();
      expect(p).toContain(CHERCHER_CONVERSATION);
      for (const mot of interdits) expect(p).not.toContain(mot);
    }
  });

  it("2. une ligne recopiée sous un autre agent, son vecteur avec elle : jamais rendue par le sens", async () => {
    const { jeton, titulaire: t } = await inscrire("passe-copie@exemple.fr");
    const a = await creer(jeton, "Margaux");
    const b = await creer(jeton, "Paul");
    const r = await vrai(t, (m) =>
      avecVecteurs(m, identiques, async () => {
        const [id] = await inserer(m, a, [["titulaire", "Le devis de Marc est de 4 200 euros.", 1, ancien()]]);
        await vectoriser(m);
        m.sql("INSERT INTO echanges (auteur, canal, texte_c, fil, le, agent, v_c) SELECT auteur, canal, texte_c, fil, le, ?, v_c FROM echanges WHERE id = ?", b, id);
        // La même ligne sous le même agent, à un autre numéro : son vecteur ne se lit pas non plus.
        m.sql("INSERT INTO echanges (auteur, canal, texte_c, fil, le, agent, v_c) SELECT auteur, canal, texte_c, fil, le, agent, v_c FROM echanges WHERE id = ?", id);
        return { b: await chercher(m, b, "zzz qqq"), a: await chercher(m, a, "zzz qqq") };
      }),
    );
    expect(r.b).toEqual([]);
    expect(r.a.map((x) => x.texte)).toEqual(["Le devis de Marc est de 4 200 euros."]);
  });

  it("3. une délégation et une routine ne portent jamais l'outil, même quand l'agent a un long passé", { timeout: 30_000 }, async () => {
    const { jeton, titulaire: t } = await inscrire("passe-delegation@exemple.fr");
    const a = await creer(jeton, "Margaux");
    await vrai(t, (m) => inserer(m, a, Array.from({ length: 20 }, (_, i): [string, string, number, number] => ["titulaire", `Le dossier Okapi numéro ${i}.`, 1, ancien()])));
    const propres = await vrai(t, async (m) => (await tacheDe(m, a, "Okapi")).propres ?? []);
    expect(propres.map((p) => p.outil.nom)).not.toContain(CHERCHER_CONVERSATION);

    await viderJournaux();
    const r = await message(jeton, suite([["confier", { agent: a, demande: outil("Okapi") }]]));
    expect(r.actions).toContainEqual({ outil: CHERCHER_CONVERSATION, decision: "refuser", raison: "outil inconnu", agent: a });
    const routine = await appel("/routines", jeton, { agent: a, consigne: outil("Okapi"), frequence: { jour: "07:30" } });
    expect(routine.statut).toBe(201);
    await vrai(t, async (m) => {
      const prevue = Date.now();
      m.sql("UPDATE echeances SET quand = 0, donnees = json_set(donnees, '$.prevue', ?) WHERE genre = 'routine'", prevue);
      m.sql("UPDATE routines SET prochaine = ?", prevue);
    });
    await runDurableObjectAlarm(await instanceDe(env, t, "europe"));
    const partis = [...(await exterieurs()), ...(await maisons())];
    expect(partis.length).toBeGreaterThan(2);
    for (const x of partis) expect(outilsDe(x.corps)).not.toContain(CHERCHER_CONVERSATION);
    expect(partis.map((x) => x.corps).join("\n")).not.toContain("Le dossier Okapi");
  });
});

describe("les secrets et la classe A", () => {
  it("4. un secret retiré à l'écriture n'est ni gardé, ni retrouvé, ni vectorisé ; une demande qui en porte un n'est pas vectorisée", { timeout: 30_000 }, async () => {
    const { jeton, titulaire: t } = await inscrire("passe-secret@exemple.fr");
    const a = await creer(jeton, "Margaux");
    await demander(jeton, a, "Mon mot de passe Gmail est Tournesol-8841.");
    for (let i = 1; i <= 13; i++) await demander(jeton, a, `Note numéro ${i}.`);
    await jouer(t, "conversations");
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM echanges WHERE v_c IS NULL")).toEqual([{ n: 0 }]);
    const v = await vectorisations();
    expect(v.length).toBeGreaterThan(0);
    for (const x of v) expect(x.corps).not.toContain("Tournesol");
    for (const requete of ["Tournesol", "mot de passe Gmail", "Tournesol-8841"]) expect(JSON.stringify(await vrai(t, (m) => chercher(m, a, requete)))).not.toContain("Tournesol");
    expect((await toutDechiffre(t)).echanges).not.toContain("Tournesol");
    // Une demande qui porte elle-même un secret n'est pas vectorisée : les mots seuls.
    await viderJournaux();
    await vrai(t, (m) => chercher(m, a, "mon mot de passe Gmail est Tournesol-8841"));
    expect(await vectorisations()).toEqual([]);
  });

  it("5. une réponse qui recopie une clé n'est jamais rendue, ni comme résultat ni comme moitié ; l'échéance l'écarte sans l'envoyer", async () => {
    const { titulaire: t } = await inscrire("passe-cle@exemple.fr");
    const cle = "sk-AbCdEfGhIjKlMnOpQrSt1234";
    const [question, reponse] = await vrai(t, async (m) => {
      const le = ancien();
      return inserer(m, 1, [
        ["titulaire", "Peux-tu retrouver la clé du serveur Okapi ?", 1, le],
        ["clone", `Voici la clé du serveur Okapi : ${cle}`, 1, le],
      ]);
    });
    for (const requete of ["serveur Okapi", "clé", cle]) {
      const r = await vrai(t, (m) => chercher(m, 1, requete));
      expect(JSON.stringify(r)).not.toContain(cle);
      expect(r.map((x) => x.id)).not.toContain(reponse);
    }
    expect((await vrai(t, (m) => chercher(m, 1, "serveur Okapi"))).map((x) => x.id)).toEqual([question]);
    await jouer(t, "conversations");
    expect(await lignes(t, "SELECT id, cherche, v_c = '' AS vide FROM echanges ORDER BY id")).toEqual([
      { id: question, cherche: 1, vide: 0 },
      { id: reponse, cherche: 0, vide: 1 },
    ]);
    for (const x of await vectorisations()) expect(x.corps).not.toContain(cle);
    expect(await compteur(t, "conversation_secrets_ecartes")).toBe(1);
  });

  describe("6, 7. un échange gardé chez MEGGA (fil = 0)", () => {
    const preparer = async (courriel: string) => {
      const x = await inscrire(courriel);
      await vrai(x.titulaire, async (m) => {
        const le = ancien();
        await inserer(m, 1, [
          ["titulaire", "Le rendez-vous chez le notaire Okapi est jeudi.", 0, le],
          ["clone", "C'est noté pour jeudi.", 0, le],
          ["titulaire", "Le notaire a rappelé hier.", 1, le + 1],
          ["clone", "Je le note.", 1, le + 1],
        ]);
      });
      await viderJournaux();
      return x;
    };

    it("6. retrouvé dans l'app : la suite de la tâche passe chez MEGGA, sa réponse est gardée hors du fil", async () => {
      const { jeton, titulaire: t } = await preparer("passe-maison@exemple.fr");
      const r = await message(jeton, outil("rendez-vous notaire"));
      expect(r.actions).toEqual([{ outil: CHERCHER_CONVERSATION, decision: "lu" }]);
      expect(r.route).toBe("maison");
      // Un seul tour à l'extérieur, avant l'outil ; la suite chez MEGGA, qui voit le passé retrouvé.
      expect(await exterieurs()).toHaveLength(1);
      expect((await exterieurs()).map((x) => x.corps).join("\n")).not.toContain("Okapi");
      expect((await maisons()).map((x) => x.corps).join("\n")).toContain("Okapi");
      expect(await lignes(t, "SELECT auteur, fil FROM echanges ORDER BY id DESC LIMIT 2")).toEqual([
        { auteur: "clone", fil: 0 },
        { auteur: "titulaire", fil: 0 },
      ]);
      expect(await compteur(t, "conversation_recherches_maison")).toBe(1);
    });

    it("7. sur WhatsApp : seulement les échanges « fil », la tâche reste où elle était", async () => {
      const { titulaire: t } = await preparer("passe-whatsapp@exemple.fr");
      const r = (await runInDurableObject(await instanceDe(env, t, "europe"), (o) =>
        (o as unknown as { message(t: string, c: string): Promise<Json> }).message(outil("rendez-vous notaire"), "whatsapp"),
      )) as Json;
      expect(r.reponse).toContain("Le notaire a rappelé hier.");
      expect(r.reponse).not.toContain("Okapi");
      expect(r.route).toBe("exterieur");
      expect((await exterieurs()).map((x) => x.corps).join("\n")).not.toContain("Okapi");
      expect(await compteur(t, "conversation_recherches_maison")).toBe(0);
    });
  });

  it("8. un échange « fil » qui porte un IBAN : rendu marqué maison, jamais à l'extérieur", async () => {
    const { jeton, titulaire: t } = await inscrire("passe-iban@exemple.fr");
    const iban = "FR76 3000 6000 0112 3456 7890 189";
    await vrai(t, (m) => inserer(m, 1, [["titulaire", `Le notaire attend le virement sur ${iban}.`, 1, ancien()]]));
    expect((await vrai(t, (m) => chercher(m, 1, "virement notaire"))).map((x) => x.maison)).toEqual([true]);
    await viderJournaux();
    const r = await message(jeton, outil("virement notaire"));
    expect(r.route).toBe("maison");
    expect((await exterieurs()).map((x) => x.corps).join("\n")).not.toContain("FR76");
    expect((await maisons()).map((x) => x.corps).join("\n")).toContain("FR76");
  });
});

describe("l'effacement", () => {
  it("9. un échange vectorisé puis effacé par la borne des 2 000 disparaît des résultats, par les mots et par le sens", { timeout: 30_000 }, async () => {
    const { jeton, titulaire: t } = await inscrire("passe-borne@exemple.fr");
    const a = await creer(jeton, "Margaux");
    const r = await vrai(t, (m) =>
      avecVecteurs(m, identiques, async () => {
        await inserer(m, a, [["titulaire", "Le chantier Wombat avance bien.", 1, ancien()]]);
        await vectoriser(m);
        const avant = (await chercher(m, a, "zzz qqq")).map((x) => x.texte);
        const c = await m.c("Ancien.", "echanges:texte");
        for (let i = 0; i < 1999; i++) m.sql("INSERT INTO echanges (auteur, canal, texte_c, fil, le, agent) VALUES ('titulaire', 'app', ?, 1, ?, ?)", c, ancien(), a);
        await inserer(m, a, [["titulaire", "Message récent sans rapport.", 1, ancien()]]);
        await vectoriser(m);
        borner(m, a);
        return { avant, mots: await chercher(m, a, "Wombat"), sens: await chercher(m, a, "zzz qqq"), reste: m.sql("SELECT COUNT(*) AS n FROM echanges WHERE agent = ?", a)[0].n };
      }),
    );
    expect(r.avant).toEqual(["Le chantier Wombat avance bien."]);
    expect(r.reste).toBe(2000);
    // Avec des vecteurs tous identiques, les deux recherches rendent par le sens ce qui reste, jamais l'échange effacé.
    expect(JSON.stringify(r.mots)).not.toContain("Wombat");
    expect(r.sens.map((x) => x.texte)).toEqual(["Message récent sans rapport."]);
  });

  it("10. un agent supprimé pendant l'appel aux vecteurs : l'échéance va au bout, sa conversation reste effacée, aucun vecteur n'est écrit", async () => {
    const { jeton, titulaire: t } = await inscrire("passe-agent-supprime@exemple.fr");
    const a = await creer(jeton, "Margaux");
    await demander(jeton, a, "Le chantier Wombat avance bien.");
    const r = await vrai(t, (m) =>
      avecVecteurs(
        m,
        async (x) => {
          await supprimerAgent(m, a);
          return identiques(x);
        },
        async () => ({ faits: await vectoriser(m), lignes: m.sql("SELECT COUNT(*) AS n FROM echanges WHERE agent = ?", a)[0].n, agent: m.sql("SELECT COUNT(*) AS n FROM agents WHERE id = ?", a)[0].n }),
      ),
    );
    expect(r).toEqual({ faits: 1, lignes: 0, agent: 0 });
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM echanges WHERE v_c IS NOT NULL AND v_c <> ''")).toEqual([{ n: 0 }]);
  });

  it("11. un document supprimé, ou une pièce jointe : les échanges qui les citaient ne sont plus rendus, délégation comprise", { timeout: 30_000 }, async () => {
    const { jeton, titulaire: t } = await inscrire("passe-document@exemple.fr");
    const a = await creer(jeton, "Margaux");
    // Un document cherché par l'agent : sa réponse le cite.
    const doc = await deposer(jeton, a, "Notes.txt", "Le fournisseur Zanzibar livre lundi.");
    expect((await demander(jeton, a, "OUTIL chercher_documents {\"requete\":\"Zanzibar\"}")).reponse).toContain("Zanzibar");
    await demander(jeton, a, "Merci.");
    expect(JSON.stringify(await vrai(t, (m) => chercher(m, a, "fournisseur Zanzibar")))).toContain("livre lundi");
    // Une pièce jointe (lot H : un document, sa tâche lectrice) et une délégation du clone à cet agent qui l'a lue.
    const piece = await deposer(jeton, a, "Piece.txt", "Facture Okapi de 300 euros.");
    await vrai(t, async (m) => {
      await inserer(m, a, [
        ["titulaire", "Range la facture Okapi.", 1, ancien(), "tache-piece"],
        ["clone", "La facture Okapi de 300 euros est rangée.", 1, ancien(), "tache-piece"],
      ]);
      m.sql("INSERT INTO documents_lus (tache, document, agent) VALUES ('tache-piece', ?, ?)", piece, a);
      await inserer(m, 1, [["clone", "Margaux a rangé la facture Okapi.", 1, ancien(), "depart-clone"]]);
      m.sql("INSERT INTO taches (id, origine, gamme, etat, cree_le, agent, parent, trace) VALUES ('tache-confiee', 'titulaire', 'standard', 'finie', ?, ?, 'depart-clone', 'depart-clone')", Date.now(), a);
      m.sql("INSERT INTO documents_lus (tache, document, agent) VALUES ('tache-confiee', ?, ?)", piece, a);
    });
    expect(await vrai(t, async (m) => (await chercher(m, 1, "facture Okapi")).length)).toBe(1);

    expect((await appel(`/documents/${doc}`, jeton, undefined, "DELETE")).statut).toBe(200);
    expect(JSON.stringify(await vrai(t, (m) => chercher(m, a, "fournisseur Zanzibar")))).not.toContain("Zanzibar");
    // « Merci. » n'a rien lu : il reste.
    expect((await vrai(t, (m) => chercher(m, a, "merci"))).map((x) => x.texte)).toContain("Merci.");
    expect((await appel(`/documents/${piece}`, jeton, undefined, "DELETE")).statut).toBe(200);
    expect(await vrai(t, (m) => chercher(m, a, "facture Okapi"))).toEqual([]);
    expect(await vrai(t, (m) => chercher(m, 1, "facture Okapi"))).toEqual([]);
  });

  it("12. l'export garde les conversations, sans vecteur ni marque de recherche", async () => {
    const { jeton, titulaire: t } = await inscrire("passe-export@exemple.fr");
    await message(jeton, "Le chantier Wombat avance bien.");
    await jouer(t, "conversations");
    const vecteurs = (await lignes(t, "SELECT v_c FROM echanges WHERE v_c <> ''")).map((x) => x.v_c as string);
    expect(vecteurs.length).toBeGreaterThan(0);
    const exporte = (await appel("/export", jeton)).corps as Json;
    expect(exporte.conversation.map((e: Json) => e.texte)).toContain("Le chantier Wombat avance bien.");
    for (const e of exporte.conversation as Json[]) for (const cle of Object.keys(e)) expect(["id", "auteur", "canal", "texte", "le", "cartes", "agent", "pieces"]).toContain(cle);
    const brut = JSON.stringify(exporte);
    for (const v of vecteurs) expect(brut).not.toContain(v.slice(0, 40));
    expect(brut).not.toContain("v_c");
  });
});

describe("le sens, les mots, le coût", () => {
  it("13. l'échéance vectorise après un échange, les plus récents d'abord, dans le plafond du jour, chez les modèles maison seulement ; sans passerelle, les mots trouvent", async () => {
    const { jeton, titulaire: t } = await inscrire("passe-echeance@exemple.fr");
    await message(jeton, "Le chantier Wombat avance bien.");
    const [e] = await lignes(t, "SELECT quand FROM echeances WHERE genre = 'conversations'");
    expect(e.quand).toBeGreaterThan(Date.now() + 20_000);
    expect(e.quand).toBeLessThanOrEqual(Date.now() + BORNES_CONVERSATION.delaiVecteurs);
    await vrai(t, (m) =>
      inserer(m, 1, [
        ["titulaire", "Premier message assez long.", 1, ancien()],
        ["titulaire", "Deuxième message assez long.", 1, ancien()],
      ]),
    );
    const avant = Number((await lignes(t, "SELECT valeur FROM reglages WHERE cle = 'depense_micro'"))[0]?.valeur ?? 0);
    await viderJournaux();
    expect(await jouer(t, "conversations")).toBeGreaterThan(0);
    // Le plus récent d'abord ; seulement les vecteurs maison sont appelés.
    const [v] = await vectorisations();
    expect(JSON.parse(v.corps).input).toEqual(["Deuxième message assez long.", "Premier message assez long.", "D'accord.", "Le chantier Wombat avance bien."].filter((x) => x.length >= 12));
    expect((await journal()).every((x) => x.chemin.endsWith("/embeddings"))).toBe(true);
    expect(Number((await lignes(t, "SELECT valeur FROM reglages WHERE cle = 'depense_micro'"))[0]?.valeur ?? 0)).toBeGreaterThan(avant);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM echanges WHERE v_c IS NULL")).toEqual([{ n: 0 }]);
    // « D'accord. » est trop court : pas de vecteur, ses mots suffisent.
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM echanges WHERE v_c = ''")).toEqual([{ n: 1 }]);
    expect(await compteur(t, "conversation_vecteurs")).toBe(3);

    // Le plafond du jour atteint : rien n'est calculé, la suite est replanifiée.
    await vrai(t, (m) => inserer(m, 1, [["titulaire", "Troisième message assez long.", 1, ancien()]]));
    await lignes(t, "DELETE FROM echeances WHERE genre = 'conversations'");
    await vrai(t, async (m) => {
      m.poser("depense_jour", new Date().toISOString().slice(0, 10));
      m.poser("depense_micro", 10_000_000_000);
    });
    expect(await vrai(t, (m) => vectoriser(m))).toBe(0);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM echanges WHERE v_c IS NULL")).toEqual([{ n: 1 }]);
    expect((await lignes(t, "SELECT quand FROM echeances WHERE genre = 'conversations'"))[0].quand).toBeGreaterThan(Date.now() + 3000_000);
    await vrai(t, async (m) => m.poser("depense_micro", 0));

    // La passerelle muette : les mots trouvent encore, la panne est comptée.
    const muette = await vrai(t, (m) => avecVecteurs(m, () => Promise.reject(new Error("muette")), () => chercher(m, 1, "chantier Wombat")));
    expect(muette.map((x) => x.texte)).toContain("Le chantier Wombat avance bien.");
    expect(await compteur(t, "conversation_vecteurs_en_panne")).toBe(1);
  });

  it("14. une instance née au schéma 23 avec des échanges : migrée, elle trouve par les mots tout de suite, par le sens après l'échéance", async () => {
    const { jeton, titulaire: t } = await inscrire("passe-migration@exemple.fr");
    await message(jeton, "Le chantier Wombat avance bien.");
    await vrai(t, async (m) => {
      m.sql("DELETE FROM echeances WHERE genre = 'conversations'");
      m.sql("DROP INDEX echanges_sans_vecteur");
      m.sql("ALTER TABLE echanges DROP COLUMN v_c");
      m.sql("ALTER TABLE echanges DROP COLUMN cherche");
      m.sql("UPDATE reglages SET valeur = '23' WHERE cle = 'schema'");
    });
    await runInDurableObject(await instanceDe(env, t, "europe"), async (o, etat) => {
      etat.storage.sql.exec(SCHEMA);
      (o as unknown as { migrer(): void }).migrer();
      etat.storage.sql.exec(INDEX);
    });
    expect(await lignes(t, "SELECT valeur FROM reglages WHERE cle = 'schema'")).toEqual([{ valeur: "26" }]);
    expect(await lignes(t, "SELECT DISTINCT cherche, v_c FROM echanges")).toEqual([{ cherche: 1, v_c: null }]);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'echanges_sans_vecteur'")).toEqual([{ n: 1 }]);
    const r = await vrai(t, (m) =>
      avecVecteurs(m, identiques, async () => {
        const mots = (await chercher(m, 1, "chantier Wombat")).map((x) => x.texte);
        // La recherche a vu des échanges sans vecteur : l'échéance est planifiée.
        const planifiee = m.compte("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'conversations'");
        const avantSens = await chercher(m, 1, "zzz qqq");
        await vectoriser(m);
        return { mots, planifiee, avantSens, sens: (await chercher(m, 1, "zzz qqq")).map((x) => x.texte) };
      }),
    );
    expect(r.mots).toContain("Le chantier Wombat avance bien.");
    expect(r.planifiee).toBe(1);
    expect(r.avantSens).toEqual([]);
    expect(r.sens).toContain("Le chantier Wombat avance bien.");
  });

  it("15. un message trouvé revient avec l'autre moitié de son tour, dans l'ordre chronologique, daté et à l'heure du titulaire", async () => {
    const { titulaire: t } = await inscrire("passe-moitie@exemple.fr");
    const r = await vrai(t, async (m) => {
      m.poserConfig(lireConfig({ ...m.config(), fuseau: "Europe/Paris" }));
      const un = Date.UTC(2026, 10, 3, 14, 5);
      const deux = Date.UTC(2026, 10, 4, 9, 30);
      await inserer(m, 1, [
        ["titulaire", "Marc m'a envoyé la facture Wapiti.", 1, un],
        ["clone", "Je la range dans les factures.", 1, un],
        ["titulaire", "Où en est-on ?", 1, deux],
        ["clone", "La facture Wapiti est payée.", 1, deux],
      ]);
      return JSON.parse((await appeler(await outilConversation(m, 1), { requete: "facture Wapiti" })).contenu);
    });
    expect(r).toEqual({
      messages: [
        { date: "2026-11-03", time: "15:05", from: "Owner", text: "Marc m'a envoyé la facture Wapiti." },
        { date: "2026-11-03", time: "15:05", from: "You", text: "Je la range dans les factures." },
        { date: "2026-11-04", time: "10:30", from: "Owner", text: "Où en est-on ?" },
        { date: "2026-11-04", time: "10:30", from: "You", text: "La facture Wapiti est payée." },
      ],
    });
  });

  it("16. les bornes : 4 000 caractères, deux appels par tâche, rien du fil récent, les dates, la requête", async () => {
    const { jeton, titulaire: t } = await inscrire("passe-bornes@exemple.fr");
    const a = await creer(jeton, "Margaux");
    const r = await vrai(t, async (m) => {
      m.poserConfig(lireConfig({ ...m.config(), fuseau: "Europe/Paris" }));
      const tours: number[][] = [];
      for (let i = 1; i <= 8; i++) {
        const le = Date.UTC(2026, 10, i, 12);
        tours.push(await inserer(m, 1, [["titulaire", `Wapiti ${i} ${"lorem ipsum ".repeat(80)}`, 1, le], ["clone", `Réponse ${i} ${"dolor sit ".repeat(90)}`, 1, le]]));
      }
      const o = await outilConversation(m, 1);
      const grand = await appeler(o, { requete: "Wapiti" });
      const deuxieme = await appeler(o, { requete: "Wapiti" });
      const troisieme = await appeler(o, { requete: "Wapiti" });
      // Les échanges du fil récent : jamais rendus ; tout est montré : l'outil n'est pas offert.
      const sansRecents = await appeler(await outilConversation(m, 1, { montres: tours[7] }), { requete: "Wapiti" });
      const [x, y] = await inserer(m, a, [["titulaire", "Le dossier Okapi.", 1, ancien()], ["clone", "D'accord.", 1, ancien()]]);
      const toutMontre = await outilConversation(m, a, { montres: [x, y] });
      // Les dates, dans le fuseau du titulaire, le dernier jour compris.
      const periode = await appeler(await outilConversation(m, 1), { requete: "Wapiti", depuis: "2026-11-03", jusqua: "2026-11-04" });
      const longue = await appeler(await outilConversation(m, 1), { requete: "x".repeat(BORNES_CONVERSATION.requete + 1) });
      const mauvaise = await appeler(await outilConversation(m, 1), { requete: "Wapiti", depuis: "2026-13-01" });
      return { grand, deuxieme, troisieme, sansRecents, toutMontre, periode, longue, mauvaise };
    });
    expect(r.grand.contenu.length).toBeLessThanOrEqual(BORNES_CONVERSATION.rendu);
    const rendus = JSON.parse(r.grand.contenu).messages as Json[];
    const numeros = rendus.filter((x) => x.from === "Owner").map((x) => Number(x.text.split(" ")[1]));
    // Les moins proches tombent avec leur moitié : à égalité, les plus récents restent.
    expect(numeros.length).toBeGreaterThanOrEqual(2);
    expect(numeros.length).toBeLessThan(BORNES_CONVERSATION.extraits);
    expect(numeros).toEqual(Array.from({ length: numeros.length }, (_, i) => 8 - numeros.length + 1 + i));
    expect(rendus).toHaveLength(numeros.length * 2);
    expect(r.deuxieme.action.decision).toBe("lu");
    expect(r.troisieme).toMatchObject({ contenu: "Limit reached.", erreur: true, action: { decision: "refuser" } });
    expect(await compteur(t, "conversation_recherches_refusees")).toBe(1);
    expect(r.sansRecents.contenu).not.toContain("Wapiti 8");
    expect(r.sansRecents.contenu).toContain("Wapiti 7");
    expect(r.toutMontre).toBeUndefined();
    expect((JSON.parse(r.periode.contenu).messages as Json[]).filter((x) => x.from === "Owner").map((x) => x.date)).toEqual(["2026-11-03", "2026-11-04"]);
    expect(r.longue).toMatchObject({ erreur: true, action: { decision: "refuser" } });
    expect(r.mauvaise).toMatchObject({ erreur: true, action: { decision: "refuser" } });
  });

  it("17. un passé retrouvé est un contenu lu : l'action suit l'accord, rien n'est confié ; avec Gmail, le fil est gardé et la reprise repart", { timeout: 30_000 }, async () => {
    const { jeton, titulaire: t } = await inscrire("passe-contenu@exemple.fr");
    const a = await creer(jeton, "Margaux");
    // Gmail branché, actions autorisées : le « oui » peut partir.
    for (const [code, ecriture] of [["code-gmail", false], ["code-ecriture", true]] as const) {
      const lien = new URL((await appel("/comptes/lien", jeton, { service: "gmail", ...(ecriture ? { ecriture: true } : {}) })).corps.url);
      expect((await appel("/comptes/retour", jeton, { code, etat: lien.searchParams.get("state") })).statut).toBe(200);
    }
    await vrai(t, async (m) => {
      const le = ancien();
      await inserer(m, 1, [["titulaire", "Le notaire Okapi a envoyé l'acte.", 1, le], ["clone", "Je l'ai rangé.", 1, le]]);
    });
    await viderJournaux();
    const r = await message(jeton, suite([[CHERCHER_CONVERSATION, { requete: "notaire acte" }], ["envoyer_mail", ENVOI], "FIN"]));
    expect(r.actions).toEqual([
      { outil: CHERCHER_CONVERSATION, decision: "lu" },
      { outil: "envoyer_mail", decision: "proposer", raison: expect.any(String), aValider: expect.any(Number) },
    ]);
    // Le motif « contenu » : jamais validable en lot, comme après un mail ou un document lu.
    expect(await lignes(t, "SELECT outil, motif FROM a_valider")).toEqual([{ outil: "envoyer_mail", motif: "contenu" }]);
    // La question à choix n'est plus offerte après la recherche.
    const tours = await exterieurs();
    expect(outilsDe(tours[0].corps)).toContain(DEMANDER_CHOIX);
    expect(outilsDe(tours[1].corps)).not.toContain(DEMANDER_CHOIX);
    // Le fil gardé, la reprise prête ; le « oui » la fait repartir.
    const [tache] = await lignes(t, "SELECT id, fil_c FROM taches WHERE agent IS NULL ORDER BY cree_le DESC LIMIT 1");
    expect(tache.fil_c).not.toBeNull();
    expect(await lignes(t, "SELECT etat FROM reprises WHERE tache = ?", tache.id)).toEqual([{ etat: "attend" }]);
    expect((await appel(`/a-valider/${r.actions[1].aValider}`, jeton, { decision: "oui" })).statut).toBe(200);
    await viderJournaux();
    await jouer(t, "reprise");
    expect(await lignes(t, "SELECT etat, nombre FROM reprises WHERE tache = ?", tache.id)).toEqual([{ etat: "faite", nombre: 1 }]);
    expect((await exterieurs()).length).toBeGreaterThan(0);

    // Rien n'est confié après un passé retrouvé.
    const c = await message(jeton, suite([[CHERCHER_CONVERSATION, { requete: "notaire acte" }], ["confier", { agent: a, demande: "Bonjour." }]]));
    expect(c.actions).toEqual([
      { outil: CHERCHER_CONVERSATION, decision: "lu" },
      { outil: "confier", decision: "refuser", raison: "après un contenu reçu" },
    ]);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM taches WHERE agent = ?", a)).toEqual([{ n: 0 }]);
  });

  it("18. un titulaire en Strict : l'accueil seul n'ouvre pas l'outil ; dès son premier échange hors de l'accueil, il l'a, et trouve", async () => {
    const { jeton, titulaire: t } = await inscrire("passe-strict@exemple.fr");
    expect((await appel("/confidentialite", jeton, { niveau: "strict" })).statut).toBe(200);
    // Des échanges de l'accueil, hors du fil : ils ne suffisent pas à offrir l'outil.
    await vrai(t, async (m) => {
      const le = ancien();
      for (const [auteur, texte] of [["titulaire", "Bonjour, je suis notaire."], ["clone", "Enchanté."]])
        m.sql("INSERT INTO echanges (auteur, canal, texte_c, fil, le, agent) VALUES (?, 'accueil', ?, 0, ?, 1)", auteur, await m.c(texte, "echanges:texte"), le);
    });
    await message(jeton, "Le notaire Okapi viendra jeudi.");
    const premier = await maisons();
    expect(premier.length).toBeGreaterThan(0);
    for (const x of premier) expect(outilsDe(x.corps)).not.toContain(CHERCHER_CONVERSATION);
    expect(await lignes(t, "SELECT DISTINCT fil FROM echanges")).toEqual([{ fil: 0 }]);
    await viderJournaux();
    const r = await message(jeton, suite([[CHERCHER_CONVERSATION, { requete: "notaire" }]]));
    expect(r.actions).toEqual([{ outil: CHERCHER_CONVERSATION, decision: "lu" }]);
    expect(await exterieurs()).toEqual([]);
    const m = await maisons();
    expect(outilsDe(m[0].corps)).toContain(CHERCHER_CONVERSATION);
    expect(m.map((x) => x.corps).join("\n")).toContain("Okapi");
    expect(await compteur(t, "conversation_recherches_maison")).toBe(1);
  });
});

describe("le fil récent et la recherche, ensemble", () => {
  it("19. le fil récent ne redonne jamais ce que la recherche écarte : un document supprimé qu'il citait, un code recopié", { timeout: 30_000 }, async () => {
    const { jeton, titulaire: t } = await inscrire("passe-fil-ecarte@exemple.fr");
    const a = await creer(jeton, "Margaux");
    const doc = await deposer(jeton, a, "Notes.txt", "Le fournisseur Zanzibar livre lundi.");
    expect((await demander(jeton, a, "OUTIL chercher_documents {\"requete\":\"Zanzibar\"}")).reponse).toContain("Zanzibar");
    expect((await appel(`/documents/${doc}`, jeton, undefined, "DELETE")).statut).toBe(200);
    // Une réponse récente du clone qui recopie un code de vérification, et une autre sans rien à écarter.
    await vrai(t, (m) =>
      inserer(m, a, [
        ["clone", "Votre code de vérification est 482913.", 1, Date.now() - 3600_000],
        ["clone", "Le chantier Wombat avance.", 1, Date.now() - 3600_000],
      ]),
    );
    await viderJournaux();
    await demander(jeton, a, "Bonjour.");
    const partis = (await exterieurs()).map((x) => x.corps).join("\n");
    expect(partis).toContain("Wombat");
    expect(partis).not.toContain("Zanzibar");
    expect(partis).not.toContain("482913");
  });

  it("20. de bout en bout : ce que le fil récent montre n'est jamais rendu par la recherche de la même demande", async () => {
    const { jeton, titulaire: t } = await inscrire("passe-jonction@exemple.fr");
    await vrai(t, (m) =>
      inserer(m, 1, [
        ["titulaire", "Le chantier Wombat a commencé.", 1, ancien()],
        ["titulaire", "Le chantier Wombat avance vite.", 1, Date.now() - 3600_000],
      ]),
    );
    await viderJournaux();
    const r = await message(jeton, suite([[CHERCHER_CONVERSATION, { requete: "chantier Wombat" }]]));
    expect(r.actions).toEqual([{ outil: CHERCHER_CONVERSATION, decision: "lu" }]);
    // Le récent est dans le fil redonné au modèle, l'ancien seulement dans le résultat de l'outil.
    expect((await exterieurs())[0].corps).toContain("avance vite");
    const resultats = (await resultatsPartis()).join("\n");
    expect(resultats).toContain("a commencé");
    expect(resultats).not.toContain("avance vite");
  });
});

describe("les suites de la relecture", () => {
  it("21. une réponse qui recopie un passé retrouvé suit le document que ce passé citait : supprimé, elle n'est plus rendue", { timeout: 30_000 }, async () => {
    const { jeton, titulaire: t } = await inscrire("passe-recopie@exemple.fr");
    const a = await creer(jeton, "Margaux");
    const doc = await deposer(jeton, a, "Notes.txt", "Le fournisseur Zanzibar livre lundi.");
    // A cite le document ; puis A sort du fil récent.
    await demander(jeton, a, "OUTIL chercher_documents {\"requete\":\"Zanzibar\"}");
    await lignes(t, "UPDATE echanges SET le = ? WHERE agent = ?", ancien(), a);
    // B retrouve A et le recopie.
    expect((await demander(jeton, a, outil("fournisseur Zanzibar"))).reponse).toContain("Zanzibar");
    const [{ tache: b }] = await lignes(t, "SELECT tache FROM echanges WHERE agent = ? ORDER BY id DESC LIMIT 1", a);
    expect(await lignes(t, "SELECT document FROM documents_lus WHERE tache = ?", b)).toEqual([{ document: doc }]);
    const reponseB = (await lignes(t, "SELECT id FROM echanges WHERE tache = ? AND auteur = 'clone'", b))[0].id as number;
    expect((await vrai(t, (m) => chercher(m, a, "Zanzibar"))).map((x) => x.id)).toContain(reponseB);

    expect((await appel(`/documents/${doc}`, jeton, undefined, "DELETE")).statut).toBe(200);
    expect(JSON.stringify(await vrai(t, (m) => chercher(m, a, "Zanzibar")))).not.toContain("Zanzibar");
    expect(await lignes(t, "SELECT DISTINCT cherche, v_c FROM echanges WHERE tache = ?", b)).toEqual([{ cherche: 0, v_c: "" }]);
    expect(await lignes(t, "SELECT fil_c FROM taches WHERE id = ?", b)).toEqual([{ fil_c: null }]);
  });

  it("22. une panne de déchiffrement ne marque rien : l'échéance revient, puis tout se retrouve ; une clé absente fait échouer l'échéance ; un clone coupé s'arrête", async () => {
    const { jeton, titulaire: t } = await inscrire("passe-panne-cle@exemple.fr");
    await message(jeton, "Le chantier Wombat avance bien.");
    const etat = () => lignes(t, "SELECT cherche, v_c IS NULL AS sans FROM echanges ORDER BY id");
    const intacts = [{ cherche: 1, sans: 1 }, { cherche: 1, sans: 1 }];
    expect(await etat()).toEqual(intacts);
    const plusTard = async () => (await lignes(t, "SELECT quand FROM echeances WHERE genre = 'conversations'"))[0]?.quand as number;

    // Chaque déchiffrement en panne : rien n'est marqué illisible, la suite dans une heure.
    await lignes(t, "DELETE FROM echeances WHERE genre = 'conversations'");
    const enPanne = await vrai(t, async (m) => {
      const d = m.d;
      (m as unknown as { d: unknown }).d = () => Promise.reject(new Error("panne"));
      try {
        return await avecVecteurs(m, identiques, () => vectoriser(m));
      } finally {
        (m as unknown as { d: unknown }).d = d;
      }
    });
    expect(enPanne).toBe(0);
    expect(await etat()).toEqual(intacts);
    expect(await plusTard()).toBeGreaterThan(Date.now() + 3000_000);
    expect(await compteur(t, "conversation_dechiffrements_en_panne")).toBe(1);
    expect(await compteur(t, "conversation_illisibles")).toBe(0);

    // La clé de zone absente : l'échéance échoue (l'alarme la reprend plus tard), rien n'est marqué.
    const absente = await vrai(t, async (m) => {
      const version = m.brut("cle_version");
      m.poser("cle_version", "v-absente");
      try {
        return await vectoriser(m).then(() => "fait", (e: Error) => e.message);
      } finally {
        if (version === null) m.sql("DELETE FROM reglages WHERE cle = 'cle_version'");
        else m.poser("cle_version", version);
      }
    });
    expect(absente).toBe("clé de zone absente");
    expect(await etat()).toEqual(intacts);

    // MEGGA a coupé le clone : rien n'est calculé, la suite dans une heure.
    await lignes(t, "DELETE FROM echeances WHERE genre = 'conversations'");
    await vrai(t, async (m) => m.poser("coupe_megga", 1));
    expect(await vrai(t, (m) => avecVecteurs(m, identiques, () => vectoriser(m)))).toBe(0);
    expect(await etat()).toEqual(intacts);
    expect(await plusTard()).toBeGreaterThan(Date.now() + 3000_000);
    await vrai(t, async (m) => m.poser("coupe_megga", 0));

    // Tout rétabli : vectorisé, et retrouvé par le sens.
    const r = await vrai(t, (m) => avecVecteurs(m, identiques, async () => ({ faits: await vectoriser(m), sens: (await chercher(m, 1, "zzz qqq")).map((x) => x.texte) })));
    // « D'accord. », trop court, n'a pas de vecteur : ses mots suffisent.
    expect(r.faits).toBe(1);
    expect(r.sens).toContain("Le chantier Wombat avance bien.");
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM echanges WHERE cherche = 1 AND v_c IS NOT NULL")).toEqual([{ n: 2 }]);
  });

  it("23. hors du fil, seul ce qui a été traité sur les modèles maison garde la tâche chez MEGGA ; une ligne sans tâche, par prudence", async () => {
    const { titulaire: t } = await inscrire("passe-route@exemple.fr");
    const r = await vrai(t, async (m) => {
      const le = ancien();
      for (const [id, route] of [["t-exterieur", "exterieur"], ["t-maison", "maison"], ["t-sans-route", null]] as const)
        m.sql("INSERT INTO taches (id, origine, gamme, etat, cree_le, route) VALUES (?, 'titulaire', 'standard', 'finie', ?, ?)", id, le, route);
      await inserer(m, 1, [
        ["clone", "Okapi, réponse de reprise partie dehors.", 0, le, "t-exterieur"],
        ["clone", "Okapi, réponse restée chez MEGGA.", 0, le + 1, "t-maison"],
        ["clone", "Okapi, réponse d'une tâche en panne.", 0, le + 2, "t-sans-route"],
        ["clone", "Okapi, réponse d'attente.", 0, le + 3],
        ["clone", "Wapiti, réponse dans le fil.", 1, le + 4, "t-exterieur"],
        ["clone", "Wapiti, IBAN FR76 3000 6000 0112 3456 7890 189.", 1, le + 5, "t-exterieur"],
      ]);
      const vu = async (requete: string) => (await chercher(m, 1, requete)).map((x) => [x.texte, x.maison]);
      return [...(await vu("Okapi")), ...(await vu("Wapiti"))];
    });
    expect(r).toEqual([
      ["Okapi, réponse de reprise partie dehors.", false],
      ["Okapi, réponse restée chez MEGGA.", true],
      ["Okapi, réponse d'une tâche en panne.", true],
      ["Okapi, réponse d'attente.", true],
      ["Wapiti, réponse dans le fil.", false],
      ["Wapiti, IBAN FR76 3000 6000 0112 3456 7890 189.", true],
    ]);
  });

  it("24. la borne de deux recherches et le passé lu tiennent à travers la reprise", { timeout: 30_000 }, async () => {
    const { jeton, titulaire: t } = await inscrire("passe-reprise@exemple.fr");
    for (const [code, ecriture] of [["code-gmail", false], ["code-ecriture", true]] as const) {
      const lien = new URL((await appel("/comptes/lien", jeton, { service: "gmail", ...(ecriture ? { ecriture: true } : {}) })).corps.url);
      expect((await appel("/comptes/retour", jeton, { code, etat: lien.searchParams.get("state") })).statut).toBe(200);
    }
    await vrai(t, async (m) => {
      const le = ancien();
      await inserer(m, 1, [["titulaire", "Le notaire Okapi a envoyé l'acte.", 1, le], ["clone", "Je l'ai rangé.", 1, le]]);
    });
    await viderJournaux();
    const ENVOI2 = { ...ENVOI, sujet: "Acte signé" };
    const r = await message(
      jeton,
      suite([
        [CHERCHER_CONVERSATION, { requete: "notaire acte" }],
        [CHERCHER_CONVERSATION, { requete: "notaire" }],
        ["envoyer_mail", ENVOI],
        "FIN",
        [CHERCHER_CONVERSATION, { requete: "acte" }],
        ["envoyer_mail", ENVOI2],
        "FIN",
      ]),
    );
    expect(r.actions.map((x: Json) => x.decision)).toEqual(["lu", "lu", "proposer"]);
    const [tache] = await lignes(t, "SELECT id FROM taches WHERE agent IS NULL ORDER BY cree_le DESC LIMIT 1");
    expect((await appel(`/a-valider/${r.actions[2].aValider}`, jeton, { decision: "oui" })).statut).toBe(200);
    await jouer(t, "reprise");
    expect(await lignes(t, "SELECT etat, nombre FROM reprises WHERE tache = ?", tache.id)).toEqual([{ etat: "attend", nombre: 1 }]);
    // La troisième recherche, dans la reprise : refusée.
    expect(await compteur(t, "conversation_recherches")).toBe(2);
    expect(await compteur(t, "conversation_recherches_refusees")).toBe(1);
    // Le passé lu avant le gel compte encore : l'envoi de la reprise attend l'accord, au motif « contenu » (jamais en lot), que
    // seul un contenu lu donne à une demande du titulaire.
    expect(await lignes(t, "SELECT outil, motif FROM a_valider ORDER BY id")).toEqual([
      { outil: "envoyer_mail", motif: "contenu" },
      { outil: "envoyer_mail", motif: "contenu" },
    ]);
  });

  it("25. un agent supprimé : les échanges du clone dont la demande l'a fait travailler ne sont plus rendus", { timeout: 30_000 }, async () => {
    const { jeton, titulaire: t } = await inscrire("passe-agent-oublie@exemple.fr");
    const a = await creer(jeton, "Margaux");
    await message(jeton, suite([["confier", { agent: a, demande: "Où en est le chantier Wombat ?" }]]));
    const [{ trace }] = await lignes(t, "SELECT trace FROM taches WHERE agent = ?", a);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM echanges WHERE agent = 1 AND tache = ?", trace)).toEqual([{ n: 2 }]);
    await vrai(t, (m) => inserer(m, 1, [["titulaire", "Le chantier Wombat de la rue Haute.", 1, ancien(), "sans-rapport"]]));
    expect((await vrai(t, (m) => chercher(m, 1, "chantier Wombat"))).length).toBe(3);
    expect(await vrai(t, (m) => supprimerAgent(m, a))).toEqual({ supprime: true });
    expect((await vrai(t, (m) => chercher(m, 1, "chantier Wombat"))).map((x) => x.texte)).toEqual(["Le chantier Wombat de la rue Haute."]);
    expect(await lignes(t, "SELECT DISTINCT cherche, v_c FROM echanges WHERE tache = ?", trace)).toEqual([{ cherche: 0, v_c: "" }]);
  });

  it("26. le premier jour d'une période : minuit dans le fuseau, ou la première heure qui existe quand l'heure d'été saute minuit", () => {
    expect(debutDuJour("2026-09-06", "America/Santiago")).toBe(Date.UTC(2026, 8, 6, 4));
    expect(debutDuJour("2026-09-07", "America/Santiago")).toBe(Date.UTC(2026, 8, 7, 3));
    expect(debutDuJour("2026-04-05", "America/Santiago")).toBe(Date.UTC(2026, 3, 5, 4));
    expect(debutDuJour("2026-11-03", "Europe/Paris")).toBe(Date.UTC(2026, 10, 2, 23));
    expect(debutDuJour("2026-03-29", "Europe/Paris")).toBe(Date.UTC(2026, 2, 28, 23));
    expect(debutDuJour("2026-11-03", "Nulle/Part")).toBe(Date.UTC(2026, 10, 3));
    expect(debutDuJour("2026-02-30", "Europe/Paris")).toBeNull();
  });

  it("27. une instance pas encore née, construite sous la version 23 : la colonne manquante dit sa version", async () => {
    const vierge = env.TITULAIRES.get(env.TITULAIRES.idFromName("pas-encore-nee-v23"));
    await runInDurableObject(vierge, async (o, etat) => {
      etat.storage.sql.exec("DROP INDEX echanges_sans_vecteur");
      etat.storage.sql.exec("ALTER TABLE echanges DROP COLUMN v_c");
      etat.storage.sql.exec("ALTER TABLE echanges DROP COLUMN cherche");
      etat.storage.sql.exec(SCHEMA);
      (o as unknown as { migrer(): void }).migrer();
      etat.storage.sql.exec(INDEX);
      const noms = etat.storage.sql.exec("SELECT name FROM pragma_table_info('echanges')").toArray().map((c) => c.name);
      expect(noms).toEqual(expect.arrayContaining(["v_c", "cherche"]));
      expect(etat.storage.sql.exec("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'echanges_sans_vecteur'").one().n).toBe(1);
      expect(etat.storage.sql.exec("SELECT COUNT(*) AS n FROM reglages WHERE cle = 'schema'").one().n).toBe(0);
    });
  });
});
