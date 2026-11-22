// L'onboarding conversationnel (lot C2.1, docs/clone-agent/03) : l'agent d'accueil, ses outils d'écriture, les cartes
// qu'il fait apparaître dans la conversation, le portrait corrigé en parlant, les missions tirées des corvées, le curseur
// d'autonomie ; aucun mot de passe retenu ; l'abandon et la reprise ; la migration des instances déjà nées.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { contientSecret, RETIRE, sansSecret } from "../src/titulaire/secrets";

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
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as Json;

const dire = async (jeton: string, message: string) => (await appel("/accueil", jeton, { message })).corps as Json;

async function journal() {
  return (await (await env.FAUX.fetch("https://x/__journal")).json()) as { chemin: string; corps: string }[];
}

const brut = async (titulaire: string, requete: string) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (_o, etat) => etat.storage.sql.exec(requete).toArray());

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("l'accueil", () => {
  it("de la première phrase au portrait corrigé, au compte branché et au curseur, dans un seul fil", async () => {
    const { jeton, titulaire } = await inscrire("accueil1@exemple.fr");

    // L'agent d'accueil parle le premier, sans modèle : rien n'est parti.
    const ouverture = (await appel("/conversation", jeton)).corps as Json[];
    expect(ouverture).toEqual([expect.objectContaining({ auteur: "clone", canal: "accueil", texte: expect.stringMatching(/^Bonjour Camille\. Je suis votre clone/) })]);
    expect(await journal()).toEqual([]);
    expect((await appel("/accueil", jeton)).corps).toMatchObject({ etape: "connaissance", termine: false, restants: 80, comptes: [], portraitMontre: false });

    // 1. Les corvées : notées, puis proposées comme missions, en cartes.
    let r = await dire(jeton, "Je déteste relancer les factures impayées. Mon associé s'appelle Marc Dupont, je le tutoie.");
    expect(r.cartes).toEqual([{ genre: "mission", id: expect.any(Number) }]);
    expect(r.credits).toBe(0);
    let portrait = (await appel("/portrait", jeton)).corps;
    expect(portrait.missions).toEqual([
      expect.objectContaining({ id: r.cartes[0].id, corvee: "relancer les factures impayées", description: expect.stringMatching(/relancer les factures/), domaine: "administratif", autonomie: "proposer", etat: "proposee" }),
    ]);
    // Accepter la mission, d'un geste ; un état inconnu est refusé.
    expect((await appel("/portrait/corriger", jeton, { genre: "mission", id: r.cartes[0].id, valeur: "acceptee" })).statut).toBe(200);
    expect((await appel("/portrait/corriger", jeton, { genre: "mission", id: r.cartes[0].id, valeur: "faite" })).statut).toBe(400);
    expect((await appel("/portrait/corriger", jeton, { genre: "fait", id: 999, valeur: "x" })).statut).toBe(400);

    // 2. Les comptes : le bouton de branchement, proposé d'après la corvée ; le titulaire branche lui-même.
    r = await dire(jeton, "Mes factures partent de mon Gmail.");
    expect(r.cartes).toEqual([{ genre: "compte", service: "gmail" }]);
    expect(r.etape).toBe("comptes");
    await appel("/comptes", jeton, { fournisseur: "demo" });

    // 3. Le portrait, montré puis corrigé en parlant.
    r = await dire(jeton, "Montre-moi mon portrait.");
    expect(r.cartes).toEqual([{ genre: "portrait" }]);
    expect(r.etape).toBe("portrait");
    r = await dire(jeton, "Non, Marc c'est mon frère.");
    portrait = (await appel("/portrait", jeton)).corps;
    expect(portrait.personnes).toEqual([expect.objectContaining({ nom: "Marc Dupont", lien: "frère", confirme: true })]);

    // 4. L'autonomie : le curseur du domaine, que le titulaire règle lui-même.
    r = await dire(jeton, "Réglons l'autonomie.");
    expect(r.cartes).toEqual([{ genre: "autonomie", domaine: "mails", suggestion: "proposer" }]);
    expect((await appel("/accueil", jeton)).corps.autonomie).toEqual({ mails: "proposer", agenda: "proposer", administratif: "proposer" });
    expect((await appel("/autonomie/domaine", jeton, { domaine: "mails", niveau: "agir" }, "PUT")).corps).toMatchObject({ mails: "agir" });
    expect((await appel("/autonomie/domaine", jeton, { domaine: "memoire", niveau: "agir" }, "PUT")).statut).toBe(400);
    const config = ((await appel("/export", jeton)).corps as Json).reglages.config;
    // Agir et rendre compte : tout, sauf engager, qui reste toujours à valider.
    expect(config.clone.autonomie.mails).toEqual({ lire: "agir", preparer: "agir", agir: "agir", envoyer: "agir", engager: "proposer" });
    expect(config.clone.autonomie.agenda.envoyer).toBe("proposer");

    r = await dire(jeton, "C'est tout.");
    expect(r).toMatchObject({ termine: true, etape: "fin" });
    expect((await appel("/accueil", jeton)).corps).toMatchObject({ termine: true, etape: "fin", comptes: [{ service: "demo", etat: "branche" }], portraitMontre: true });

    // Un seul fil : l'ouverture, puis chaque message et chaque réponse, avec ses cartes, gardées.
    const fil = (await appel("/conversation", jeton)).corps as Json[];
    expect(fil.every((e) => e.canal === "accueil")).toBe(true);
    expect(fil.map((e) => e.auteur)).toEqual(["clone", ...Array(6).fill(["titulaire", "clone"]).flat()]);
    expect(fil.filter((e) => e.cartes).map((e) => e.cartes[0].genre)).toEqual(["mission", "compte", "portrait", "autonomie"]);
    // Les cartes ne portent que des genres et des identifiants ; les messages sont chiffrés en base.
    const lignes = await brut(titulaire, "SELECT texte_c, cartes FROM echanges");
    expect(JSON.stringify(lignes)).not.toMatch(/factures|Marc|Gmail/);

    // Les mesures du parcours, des nombres seulement, dans le relevé de MEGGA.
    const compteurs = Object.fromEntries((await brut(titulaire, "SELECT nom, valeur FROM compteurs")).map((c) => [c.nom, c.valeur]));
    expect(compteurs.accueil_portrait_s).toBeGreaterThanOrEqual(0);
    expect(compteurs.accueil_compte_s).toBeGreaterThanOrEqual(0);
    expect((await appel("/accueil", jeton, { message: "Encore un mot." })).statut).toBe(400);
  });

  it("ne retient aucun mot de passe, code ni numéro de carte, nulle part", async () => {
    const { jeton, titulaire } = await inscrire("accueil2@exemple.fr");
    const secrets = ["Mon mot de passe Gmail est Tournesol-8841-Brume.", "Ma carte : 4111 1111 1111 1111, si besoin.", "Voilà mon code PIN 4821."];
    for (const s of secrets) {
      const r = await dire(jeton, s);
      expect(r.reponse).toMatch(/jamais besoin d'un mot de passe/);
    }
    // Le titulaire voit ce qui a été gardé à la place de son message.
    const fil = ((await appel("/conversation", jeton)).corps as Json[]).filter((e) => e.auteur === "titulaire");
    expect(fil.map((e) => e.texte)).toEqual(Array(3).fill(RETIRE.fr));
    // Aucun modèle ne l'a vu, même maison ; rien en base, même chiffré (la tâche garde le message remplacé).
    const sorti = JSON.stringify(await journal());
    for (const v of ["Tournesol", "4111", "4821"]) expect(sorti).not.toContain(v);
    const compteurs = Object.fromEntries((await brut(titulaire, "SELECT nom, valeur FROM compteurs")).map((c) => [c.nom, c.valeur]));
    expect(compteurs.secrets_retires).toBe(3);
    // Le texte gardé à la place n'envoie pas l'accueil sur les modèles maison pour la suite.
    expect((await dire(jeton, "Je déteste trier mes mails.")).route).toBe("exterieur");
    // Un modèle qui tenterait d'en noter un : l'écriture est refusée.
    await dire(jeton, "OUTIL-SECRET");
    expect(((await appel("/portrait", jeton)).corps as Json).faits).toEqual([]);
  });

  it("reconnaît les secrets sans prendre une phrase ordinaire pour un secret", () => {
    for (const t of ["mon mdp c'est chat123", "password: hunter2", "le code d'accès est 1234", "sk-abcdefghijklmnop1234", "5555 5555 5555 4444"]) expect(contientSecret(t), t).toBe(true);
    for (const t of ["Je déteste relancer les factures.", "Mon associé, Marc, 06 12 34 56 78.", "Rendez-vous le 12/03/2026 à 14 h.", "https://exemple.fr/annonce/appartement-3-pieces-lyon-2024-tres-lumineux-proche-metro"])
      expect(contientSecret(t), t).toBe(false);
    expect(sansSecret("password: x", "en").texte).toBe(RETIRE.en);
  });

  it("reprend là où le titulaire s'est arrêté, sans rien perdre ni répéter", async () => {
    const { jeton } = await inscrire("accueil3@exemple.fr");
    // Deux lectures simultanées n'écrivent qu'une ouverture.
    await Promise.all([appel("/conversation", jeton), appel("/conversation", jeton), appel("/accueil", jeton)]);
    await dire(jeton, "Je déteste trier mes mails.");
    await dire(jeton, "Mes mails sont sur Gmail.");
    // Il ferme l'app ; il revient plus tard : l'étape, les cartes et tout le fil sont là.
    const etat = (await appel("/accueil", jeton)).corps;
    expect(etat).toMatchObject({ etape: "comptes", termine: false, restants: 78 });
    const fil = (await appel("/conversation", jeton)).corps as Json[];
    expect(fil.filter((e) => e.auteur === "clone" && e.texte.startsWith("Bonjour"))).toHaveLength(1);
    expect(fil).toHaveLength(5);
    // La suite reprend la même tâche : ce qui est déjà parti vers le modèle ne change pas.
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await dire(jeton, "Montre-moi mon portrait.");
    const [envoi] = (await journal()).filter((x) => x.chemin === "/v1/messages");
    expect(JSON.stringify(JSON.parse(envoi.corps).messages)).toMatch(/trier mes mails/);
  });

  it("une instance née en version 1 passe en version 2 sans rien perdre", async () => {
    const { jeton, titulaire } = await inscrire("accueil4@exemple.fr");
    await dire(jeton, "Je déteste relancer les factures impayées.");
    const stub = await instanceDe(env, titulaire, "europe");
    // Le schéma d'avant : sans les colonnes de C2.1, en version 1.
    await runInDurableObject(stub, async (o, etat) => {
      for (const q of ["ALTER TABLE missions DROP COLUMN corvee_c", "ALTER TABLE missions DROP COLUMN frequence", "ALTER TABLE missions DROP COLUMN autonomie", "ALTER TABLE echanges DROP COLUMN cartes"])
        etat.storage.sql.exec(q);
      etat.storage.sql.exec("UPDATE reglages SET valeur = '1' WHERE cle = 'schema'");
      (o as unknown as { migrer(): void }).migrer();
    });
    expect((await brut(titulaire, "SELECT valeur FROM reglages WHERE cle = 'schema'"))[0].valeur).toBe("2");
    const portrait = (await appel("/portrait", jeton)).corps;
    expect(portrait.missions).toEqual([expect.objectContaining({ description: expect.stringMatching(/relancer les factures/), corvee: null })]);
    expect(((await appel("/conversation", jeton)).corps as Json[]).length).toBe(3);
  });
});
