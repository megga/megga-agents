// Sous-lot 26.4 : les applications à clé d'API (docs/clone-agent/27-applications-a-cle.md). La clé collée dans la fenêtre
// de l'app est vérifiée par l'application, gardée chiffrée dans l'instance, relue pour un seul appel ; chaque action passe
// par le même sas que les autres outils tiers. Essayés ici : le branchement (clé acceptée, refusée, mal formée, plafond des
// refus, panne pendant la vérification), Stripe en lecture seule (dans le sas et dans le Worker), Notion (lectures seules,
// le reste proposé), une clé retirée, un accès refusé, une panne pendant un appel, un identifiant piégé, la carte qui
// propose de connecter, l'interrupteur de la voie et le catalogue qui passe d'abord. Les intégrations tournent dans le
// Worker d'applications de la famille « a », face à de faux Stripe et Notion (test/faux-modeles.js).
//
// Stripe et Notion ont aussi leur serveur officiel au catalogue (commun/tiers.ts), qui passe d'abord : leur voie à clé y est
// cachée (tiers.ts, clesOffertes). Pour l'essayer, ces deux serveurs sortent du catalogue le temps de ce fichier, sans rien
// changer au code ; l'essai « le catalogue passe d'abord » les remet et vérifie qu'ils cachent alors les applications à clé.
// Une application à clé de test, à la place, demanderait une intégration de plus dans le Worker de production.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { adresseSure, applicationCle, cleValide, hotesDeLaCle, type ApplicationsRpc } from "../commun/applications";
import { sortieFiltree, type Appel } from "../applications/src/sortie";
import { CATALOGUE, type ServeurCatalogue } from "../commun/tiers";
import { instanceDe } from "../src/porte/instances";
import { servicePermis } from "../src/titulaire/agents";
import type { Magasin } from "../src/titulaire/magasin";
import { clesPermises, gardesDe } from "../src/titulaire/tiers";

type Json = Record<string, any>;

const STRIPE = { secret_text: "rk_test_CleEssaiStripe1" };
const NOTION = { accessToken: "ntn_cle-essai-notion" };
const worker = () => (env as unknown as { APPLICATIONS_ESSAI: ApplicationsRpc }).APPLICATIONS_ESSAI;
const workerB = () => (env as unknown as { APPLICATIONS_ESSAI_B: ApplicationsRpc }).APPLICATIONS_ESSAI_B;

async function appel(chemin: string, jeton?: string, corps?: unknown) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as { jeton: string; titulaire: string };

const outil = async (jeton: string, nom: string, entree: unknown) => (await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json;

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

type Ligne = { methode: string; hote: string; chemin: string; corps: string; q: string };
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as Ligne[];
const viderJournal = () => env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
const regler = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const outilsDe = async (titulaire: string, id: string) => dans(titulaire, async (m) => gardesDe(m, id));
const auModele = async () => (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps).join();

// Les deux serveurs du catalogue qui cachent les applications à clé du même nom, retirés le temps de ce fichier.
const DOUBLONS = ["stripe", "notion"];
let retires: ServeurCatalogue[] = [];
const sortirDoublons = () => {
  retires = CATALOGUE.filter((c) => DOUBLONS.includes(c.id));
  for (const c of retires) CATALOGUE.splice(CATALOGUE.indexOf(c), 1);
};
const remettreDoublons = () => {
  CATALOGUE.push(...retires.filter((c) => !CATALOGUE.includes(c)));
  retires = [];
};
beforeAll(sortirDoublons);
afterAll(remettreDoublons);

beforeEach(async () => {
  await viderJournal();
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

describe("brancher une application à clé (26.4)", () => {
  it("Stripe : la clé vérifiée chez Stripe, gardée chiffrée, jamais rendue ; seulement les lectures", async () => {
    const { jeton, titulaire } = await inscrire("cle-stripe@exemple.fr");
    const avant = ((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "k-stripe");
    expect(avant).toEqual({ id: "k-stripe", nom: "Stripe", etat: "non_branche", outils: 0, champs: ["secret_text"] });
    const r = await appel("/applications/cle", jeton, { application: "stripe", cle: STRIPE });
    expect(r.statut).toBe(201);
    expect(r.corps.outils).toBeGreaterThan(20);
    // La vérification est partie chez Stripe.
    expect((await journal()).some((x) => x.hote === "api.stripe.com")).toBe(true);
    const liste = (await appel("/outils", jeton)).corps as Json[];
    expect(liste.find((x) => x.id === "k-stripe")).toMatchObject({ etat: "actif", outils: r.corps.outils });
    expect(JSON.stringify(liste)).not.toContain(STRIPE.secret_text);
    // Gardée chiffrée : nulle part en clair dans l'instance.
    const brut = await dans(titulaire, async (m) => JSON.stringify([m.sql("SELECT * FROM serveurs"), m.sql("SELECT * FROM reglages")]));
    expect(brut).not.toContain("CleEssaiStripe1");
    // Lecture seule : aucune action qui crée, rembourse, annule ou paie n'arrive au modèle ; un moyen de paiement non plus.
    const outils = await outilsDe(titulaire, "k-stripe");
    expect(outils.every((o) => o.genre === "lire")).toBe(true);
    const noms = outils.map((o) => o.nom);
    expect(noms).toEqual(expect.arrayContaining(["list_customers", "get_invoice", "list_invoices", "search_customers"]));
    expect(noms.some((n) => /create|update|refund|cancel|confirm|capture|payment_method|custom_api_call/.test(n))).toBe(false);
    // Le plancher de MEGGA garde aussi hors du modèle des lectures sensibles d'argent : le solde, les remboursements, les
    // virements, les moyens de paiement.
    expect(noms.some((n) => /balance|refund|payout|transfer|charge/.test(n))).toBe(false);
  });

  it("une clé refusée par l'application : rien n'est gardé, et la clé ne revient jamais dans l'erreur", async () => {
    const { jeton, titulaire } = await inscrire("cle-refusee@exemple.fr");
    const r = await appel("/applications/cle", jeton, { application: "stripe", cle: { secret_text: "rk_test_MauvaiseCle123" } });
    expect(r.statut).toBe(400);
    expect(JSON.stringify(r.corps)).not.toContain("Mauvaise");
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
    // Une clé mal formée, un champ de trop, une application inconnue : refusés avant tout appel.
    await viderJournal();
    expect((await appel("/applications/cle", jeton, { application: "stripe", cle: { secret_text: "court" } })).statut).toBe(400);
    expect((await appel("/applications/cle", jeton, { application: "stripe", cle: { ...STRIPE, autre: "rk_test_xxxxxxxx" } })).statut).toBe(400);
    expect((await appel("/applications/cle", jeton, { application: "inconnue", cle: STRIPE })).statut).toBe(400);
    expect((await journal()).some((x) => x.hote === "api.stripe.com")).toBe(false);
  });

  it("Stripe n'accepte qu'une clé restreinte ; aucune clé ne porte de guillemet ni de barre oblique inverse", async () => {
    const stripe = applicationCle("stripe")!;
    const notion = applicationCle("notion")!;
    expect(cleValide(stripe, STRIPE)).toBe(true);
    expect(cleValide(stripe, { secret_text: "rk_live_Abc123456789" })).toBe(true);
    expect(cleValide(stripe, { secret_text: "sk_test_Abc123456789" })).toBe(false);
    expect(cleValide(stripe, { secret_text: "sk_live_Abc123456789" })).toBe(false);
    expect(cleValide(stripe, { secret_text: "rk_test_Abc-12345678" })).toBe(false);
    expect(cleValide(notion, NOTION)).toBe(true);
    expect(cleValide(notion, { accessToken: 'ntn_abc"defgh' })).toBe(false);
    expect(cleValide(notion, { accessToken: "ntn_abc\\defgh" })).toBe(false);
    // Par la porte : une clé secrète est refusée avant tout appel à Stripe.
    const { jeton } = await inscrire("cle-secrete@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "stripe", cle: { secret_text: "sk_test_CleEssaiStripe1" } })).statut).toBe(400);
    expect((await journal()).some((x) => x.hote === "api.stripe.com")).toBe(false);
  });

  it("plus de 10 clés refusées en 24 h : la suivante n'est plus essayée", async () => {
    const { jeton, titulaire } = await inscrire("cle-plafond@exemple.fr");
    for (let i = 0; i < 10; i++) expect((await appel("/applications/cle", jeton, { application: "stripe", cle: { secret_text: `rk_test_Mauvaise${i}abc` } })).statut).toBe(400);
    await viderJournal();
    const r = await appel("/applications/cle", jeton, { application: "notion", cle: NOTION });
    expect(r).toMatchObject({ statut: 429, corps: { erreur: "trop d'essais : réessayez demain" } });
    expect((await journal()).some((x) => x.hote === "api.notion.com" || x.hote === "api.stripe.com")).toBe(false);
    // Les refus d'hier ne comptent plus.
    await dans(titulaire, async (m) => m.poser("cles_refusees_le", JSON.stringify(Array(10).fill(Date.now() - 86_400_001))));
    expect((await appel("/applications/cle", jeton, { application: "notion", cle: NOTION })).statut).toBe(201);
  });

  it("une panne chez l'éditeur pendant la vérification : pas un refus, rien n'est gardé ni compté", async () => {
    const { jeton, titulaire } = await inscrire("cle-verif-panne@exemple.fr");
    await regler({ panne: true });
    const r = await appel("/applications/cle", jeton, { application: "notion", cle: NOTION });
    expect(r).toMatchObject({ statut: 502, corps: { erreur: "application : injoignable" } });
    expect(await dans(titulaire, async (m) => [m.sql("SELECT id FROM serveurs").length, m.reglage("cles_refusees_le")])).toEqual([0, null]);
  });

  it("une application déjà branchée ne se rebranche pas par-dessus", async () => {
    const { jeton } = await inscrire("cle-deux-fois@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "notion", cle: NOTION })).statut).toBe(201);
    expect((await appel("/applications/cle", jeton, { application: "notion", cle: NOTION })).statut).toBe(400);
  });
});

describe("dans le sas", () => {
  it("Stripe : une lecture part seule, avec la clé du titulaire, et son résultat revient comme une donnée", async () => {
    const { jeton } = await inscrire("cle-stripe-lire@exemple.fr");
    await appel("/applications/cle", jeton, { application: "stripe", cle: STRIPE });
    await viderJournal();
    const r = await outil(jeton, "t_k-stripe__list_customers", { limit: 5 });
    expect(r.actions[0]).toMatchObject({ decision: "lu" });
    expect((await journal()).some((x) => x.hote === "api.stripe.com" && x.chemin === "/v1/customers")).toBe(true);
    // Le résultat est arrivé au modèle (le second appel au faux modèle le porte), jamais la clé.
    const texte = await auModele();
    expect(texte).toContain("cus_ESSAI1");
    expect(texte).not.toContain("CleEssaiStripe1");
  });

  it("Notion : une recherche part seule ; une écriture est proposée, rien ne part ; une destruction aussi", async () => {
    const { jeton, titulaire } = await inscrire("cle-notion@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "notion", cle: NOTION })).statut).toBe(201);
    const outils = await outilsDe(titulaire, "k-notion");
    const genre = (n: string) => outils.find((o) => o.nom === n)?.genre;
    expect(genre("notion_search")).toBe("lire");
    expect(genre("notion_get_page")).toBe("lire");
    expect(genre("notion_create_page")).toBe("engager");
    expect(genre("notion_delete_block")).toBe("engager");
    // Les actions écrites pour un écran (listes lues chez l'éditeur) ne sont pas offertes : seulement celles pour un agent.
    expect(outils.some((o) => o.nom === "createPage" || o.nom === "custom_api_call")).toBe(false);
    await viderJournal();
    expect((await outil(jeton, "t_k-notion__notion_search", { query: "ventes" })).actions[0]).toMatchObject({ decision: "lu" });
    const recherche = (await journal()).find((x) => x.hote === "api.notion.com" && x.chemin === "/v1/search");
    expect(JSON.parse(recherche!.corps)).toMatchObject({ query: "ventes" });
    // Le résultat arrive au modèle comme une donnée, ses noms masqués par la passerelle comme tout texte venu d'ailleurs.
    const texte = await auModele();
    expect(texte).toContain("p_ventes");
    expect(texte).not.toContain("Ventes Genève");
    await viderJournal();
    expect((await outil(jeton, "t_k-notion__notion_create_page", { parent_page_id: "p_ventes", title: "Bilan" })).actions[0]).toMatchObject({ decision: "proposer" });
    expect((await outil(jeton, "t_k-notion__notion_delete_block", { block_id: "b1" })).actions[0]).toMatchObject({ decision: "proposer" });
    expect((await journal()).some((x) => x.hote === "api.notion.com")).toBe(false);
  });

  it("une clé retirée chez l'éditeur : l'application à rebrancher, la clé oubliée, le titulaire prévenu ; rebranchée, elle repart", async () => {
    const { jeton, titulaire } = await inscrire("cle-retiree@exemple.fr");
    await appel("/applications/cle", jeton, { application: "stripe", cle: STRIPE });
    await regler({ retiree: true });
    expect((await outil(jeton, "t_k-stripe__list_customers", {})).actions[0]).toMatchObject({ decision: "refuser" });
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "k-stripe")).toMatchObject({ etat: "a_rebrancher" });
    expect(await dans(titulaire, async (m) => m.sql("SELECT connexion_c FROM serveurs WHERE id = 'k-stripe'")[0].connexion_c)).toBeNull();
    expect(((await appel("/notifications", jeton)).corps as Json[]).map((n) => n.texte)).toContain("Stripe : la connexion est à refaire.");
    await regler({ retiree: false });
    expect((await appel("/applications/cle", jeton, { application: "stripe", cle: STRIPE })).statut).toBe(201);
    expect((await outil(jeton, "t_k-stripe__list_customers", {})).actions[0]).toMatchObject({ decision: "lu" });
  });

  it("un accès que la clé n'a pas : « accès refusé », la clé gardée, l'application toujours branchée", async () => {
    const { jeton } = await inscrire("cle-interdit@exemple.fr");
    await appel("/applications/cle", jeton, { application: "stripe", cle: STRIPE });
    await regler({ interdit: true });
    await viderJournal();
    expect((await outil(jeton, "t_k-stripe__list_customers", {})).actions[0]).toMatchObject({ decision: "refuser" });
    expect(await auModele()).toContain("application : accès refusé");
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "k-stripe")).toMatchObject({ etat: "actif" });
  });

  it("une panne chez l'éditeur pendant l'appel : l'issue est incertaine, le modèle ne réessaie pas", async () => {
    const { jeton, titulaire } = await inscrire("cle-panne@exemple.fr");
    await appel("/applications/cle", jeton, { application: "stripe", cle: STRIPE });
    await regler({ panne: true });
    await viderJournal();
    expect((await outil(jeton, "t_k-stripe__list_customers", {})).actions[0].decision).not.toBe("lu");
    expect(await auModele()).toContain("Not confirmed: the provider did not answer, it may have been done. Do not retry");
    expect(await dans(titulaire, async (m) => m.sql("SELECT valeur FROM compteurs WHERE nom = 'actions_incertaines'")[0]?.valeur)).toBe(1);
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "k-stripe")).toMatchObject({ etat: "actif" });
  });

  it("retirer : la ligne et la clé partent ensemble", async () => {
    const { jeton, titulaire } = await inscrire("cle-retirer@exemple.fr");
    await appel("/applications/cle", jeton, { application: "notion", cle: NOTION });
    expect((await appel("/outils/retirer", jeton, { id: "k-notion" })).statut).toBe(200);
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "k-notion")).toMatchObject({ etat: "non_branche" });
  });
});

describe("proposer de connecter", () => {
  it("le chemin réel : le proposeur liste l'application à clé, le modèle la demande par son nom, la carte ouvre la fenêtre de la clé", async () => {
    const { jeton, titulaire } = await inscrire("cle-carte@exemple.fr");
    const description = await dans(titulaire, async (m) => (await import("../src/titulaire/tiers")).proposeur(m)?.description ?? "");
    expect(description).toContain("k-notion (Notion: pages, databases, comments)");
    expect(description).toContain("k-stripe (Stripe: ");
    const r = await outil(jeton, "proposer_connexion", { service: "notion" });
    expect(r.cartes).toContainEqual({ genre: "connexion", service: "k-notion", nom: "Notion", logo: "/logos/notion.svg", parCle: true });
    // Une fois branchée, elle n'est plus proposée.
    await appel("/applications/cle", jeton, { application: "notion", cle: NOTION });
    expect(await dans(titulaire, async (m) => (await import("../src/titulaire/tiers")).proposeur(m)?.description ?? "")).not.toContain("k-notion");
  });

  it("en pause : la nouvelle liste à accepter d'abord, sans carte qui mènerait à la fenêtre de la clé", async () => {
    const { jeton, titulaire } = await inscrire("cle-carte-pause@exemple.fr");
    await appel("/applications/cle", jeton, { application: "notion", cle: NOTION });
    await dans(titulaire, async (m) => m.sql("UPDATE serveurs SET etat = 'pause' WHERE id = 'k-notion'"));
    const reponse = await dans(titulaire, async (m) => (await import("../src/titulaire/tiers")).proposerConnexion(m, "k-notion"));
    expect(reponse).toContain("Notion changed its tools: the user must accept the new list first");
    const r = await outil(jeton, "proposer_connexion", { service: "k-notion" });
    expect(r.cartes ?? []).toEqual([]);
  });

  it("la page d'utilisation nomme une application à clé et montre son logo, même retirée", async () => {
    const { titulaire } = await inscrire("cle-utilisation@exemple.fr");
    const u = await dans(titulaire, async (m) => {
      m.sql("INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, services) VALUES ('t-k', 'titulaire', 'standard', 'finie', 5, ?, ?)", Date.now(), JSON.stringify(["k-stripe"]));
      return (await import("../src/titulaire/utilisation")).utilisation(m);
    });
    expect(u.services).toContainEqual(expect.objectContaining({ id: "k-stripe", nom: "Stripe", logo: "/logos/stripe.svg" }));
  });

  it("un spécialiste voit l'application à clé par son nom court", () => {
    expect(servicePermis("k-stripe", ["stripe"])).toBe(true);
    expect(servicePermis("k-notion", ["stripe"])).toBe(false);
  });
});

describe("l'interrupteur et le catalogue", () => {
  it("l'interrupteur de la voie : fermé, en essai pour certains titulaires, ouvert", () => {
    expect(clesPermises({}, "t_1")).toBe(false);
    expect(clesPermises({ APPLICATIONS_CLE: "ferme" }, "t_1")).toBe(false);
    expect(clesPermises({ APPLICATIONS_CLE: "essai", APPLICATIONS_CLE_TITULAIRES: "t_2, t_1" }, "t_1")).toBe(true);
    expect(clesPermises({ APPLICATIONS_CLE: "essai", APPLICATIONS_CLE_TITULAIRES: "t_2" }, "t_1")).toBe(false);
    expect(clesPermises({ APPLICATIONS_CLE: "ouvert" }, "t_1")).toBe(true);
  });

  it("la voie fermée de bout en bout : le branchement refusé, les applications déjà branchées cachées", async () => {
    const { jeton, titulaire } = await inscrire("cle-fermee@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "notion", cle: NOTION })).statut).toBe(201);
    const fermer = (valeur: string | undefined) =>
      dans(titulaire, async (m) => {
        (m.env as { APPLICATIONS_CLE?: string }).APPLICATIONS_CLE = valeur;
      });
    await fermer("ferme");
    try {
      await viderJournal();
      expect(await appel("/applications/cle", jeton, { application: "stripe", cle: STRIPE })).toMatchObject({ statut: 400, corps: { erreur: "application : fermée" } });
      expect((await journal()).some((x) => x.hote === "api.stripe.com")).toBe(false);
      const vu = await dans(titulaire, async (m) => {
        const t = await import("../src/titulaire/tiers");
        const appelTiers = await t.appeler(m, "t_k-notion__notion_search", { query: "ventes" }).then(() => "", (e: Error) => e.message);
        return { ouvrir: t.ouvrir(m), outils: t.outilsTiers(m).length, proposeur: t.proposeur(m)?.description.includes("k-") ?? false, appel: appelTiers };
      });
      expect(vu).toEqual({ ouvrir: null, outils: 0, proposeur: false, appel: "outil tiers inconnu : serveur retiré" });
      expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "k-notion")).toMatchObject({ etat: "hors_catalogue" });
      expect((await journal()).some((x) => x.hote === "api.notion.com")).toBe(false);
    } finally {
      await fermer("ouvert");
    }
  });

  it("le catalogue passe d'abord : Stripe et Notion à clé cachés tant que leur serveur officiel y est", async () => {
    remettreDoublons();
    try {
      const { jeton, titulaire } = await inscrire("cle-catalogue@exemple.fr");
      const ids = ((await appel("/outils", jeton)).corps as Json[]).map((x) => x.id);
      expect(ids).toEqual(expect.arrayContaining(["stripe", "notion"]));
      // Les applications à clé sans serveur au catalogue (Brevo et les autres) restent listées ; Stripe et Notion, non.
      expect(ids).toContain("k-brevo");
      expect(ids.some((x) => x === "k-stripe" || x === "k-notion")).toBe(false);
      expect(await dans(titulaire, async (m) => /k-(stripe|notion)\b/.test((await import("../src/titulaire/tiers")).proposeur(m)?.description ?? ""))).toBe(false);
      // Demandée par son nom ou par son id à clé : la carte est celle du serveur officiel.
      for (const service of ["stripe", "k-stripe"]) {
        const r = await outil(jeton, "proposer_connexion", { service });
        expect(r.cartes).toContainEqual(expect.objectContaining({ service: "stripe" }));
        expect(JSON.stringify(r.cartes)).not.toContain("parCle");
      }
      expect(await appel("/applications/cle", jeton, { application: "stripe", cle: STRIPE })).toMatchObject({ statut: 400, corps: { erreur: "application inconnue" } });
      expect((await journal()).some((x) => x.hote === "api.stripe.com")).toBe(false);
    } finally {
      sortirDoublons();
    }
  });
});

describe("le Worker d'applications", () => {
  it("garde les avis de licence des intégrations qu'il porte", async () => {
    const licences = await worker().licences();
    expect(licences).toContain("Copyright (c) 2020-2024 Activepieces Inc.");
    expect(licences).toContain("@notionhq/client");
  });

  it("tient lui-même la lecture seule de Stripe : une écriture demandée en direct est refusée, rien ne part", async () => {
    const { outils } = await worker().outils({ application: "stripe" });
    const ecriture = outils.find((o) => o.annotations?.readOnlyHint === false);
    expect(ecriture).toBeDefined();
    const refus = await worker()
      .executer({ application: "stripe", action: ecriture!.nom, cle: STRIPE, arguments: {} })
      .then(
        () => "",
        (e: Error) => e.message,
      );
    expect(refus).toBe("outil tiers inconnu");
    expect((await journal()).some((x) => x.hote === "api.stripe.com")).toBe(false);
    // Une lecture passe.
    expect(await worker().executer({ application: "stripe", action: "list_customers", cle: STRIPE, arguments: {} })).toMatchObject({ erreur: false });
  });

  it("refuse un identifiant piégé avant tout appel : il irait tel quel dans le chemin", async () => {
    for (const database_id of ["../comments#", "abc/../../v1/users", "abc?x=1", "abc def"]) {
      const r = await worker().executer({ application: "notion", action: "notion_query_database", cle: NOTION, arguments: { database_id } });
      expect(r).toEqual({ texte: "champ database_id : identifiant invalide", erreur: true });
    }
    expect((await journal()).some((x) => x.hote === "api.notion.com")).toBe(false);
  });
});

// Le lot du 07.12.2026 : sept applications de plus, chacune face à son faux éditeur (test/faux-modeles.js, LOT_CLE), qui
// n'accepte la clé qu'à la place où l'éditeur l'attend. Une lecture qui revient bien prouve donc aussi la place de la clé.
type CasLot = {
  id: string;
  cle: Record<string, string>;
  /** Bien formée, mais pas la bonne : l'éditeur la refuse. */
  autre: Record<string, string>;
  /** Hors de la forme de l'application : refusée avant tout appel. */
  malFormee: Record<string, string>;
  hote: string;
  verification: string;
  offertes: number;
  lecture: { action: string; arguments: Json; chemin: string; marque: string };
};
const DEEPL = { key: "0e55a100-0000-4000-8000-000000000001:fx", type: "free" };
const LOT: CasLot[] = [
  {
    id: "brevo",
    cle: { secret_text: "xkeysib-cle-essai-brevo1" },
    autre: { secret_text: "xkeysib-cle-essai-brevo2" },
    malFormee: { secret_text: "xkeysib.cle.essai" },
    hote: "api.brevo.com",
    verification: "/v3/account",
    offertes: 32,
    lecture: { action: "list_contact_lists", arguments: { limit: 5 }, chemin: "/v3/contacts/lists", marque: "LISTE_ESSAI_BREVO" },
  },
  {
    id: "mailerlite",
    cle: { secret_text: "eyJessai.mailerlite.CleEssai1" },
    autre: { secret_text: "eyJessai.mailerlite.CleEssai2" },
    malFormee: { secret_text: "eyJessai.mailer.lite.CleEssai1" },
    hote: "connect.mailerlite.com",
    verification: "/api/groups",
    offertes: 37,
    lecture: { action: "list_segments", arguments: { limit: 5 }, chemin: "/api/segments", marque: "SEGMENT_ESSAI_MAILERLITE" },
  },
  {
    id: "klaviyo",
    cle: { secret_text: "pk_CleEssaiKlaviyo1" },
    autre: { secret_text: "pk_CleEssaiKlaviyo2" },
    malFormee: { secret_text: "sk_CleEssaiKlaviyo1" },
    hote: "a.klaviyo.com",
    verification: "/api/accounts",
    offertes: 5,
    lecture: { action: "findListByName", arguments: { search_query: "Clients" }, chemin: "/api/lists", marque: "LISTE_ESSAI_KLAVIYO" },
  },
  {
    id: "close",
    cle: { secret_text: "api_EssaiId1.CleEssaiClose1" },
    autre: { secret_text: "api_EssaiId1.CleEssaiClose2" },
    malFormee: { secret_text: "api_EssaiIdCleEssaiClose1" },
    hote: "api.close.com",
    verification: "/api/v1/me/",
    offertes: 40,
    lecture: { action: "list_lead_statuses", arguments: {}, chemin: "/api/v1/status/lead/", marque: "stat_ESSAI_CLOSE" },
  },
  {
    id: "folk",
    cle: { secret_text: "folk_cle-essai-1" },
    autre: { secret_text: "folk_cle-essai-2" },
    malFormee: { secret_text: "folk:cle-essai-1" },
    hote: "api.folk.app",
    verification: "/v1/users/me",
    offertes: 28,
    lecture: { action: "list_groups", arguments: { limit: 5 }, chemin: "/v1/groups", marque: "grp_ESSAI_FOLK" },
  },
  {
    id: "clockify",
    cle: { secret_text: "CleEssaiClockify1" },
    autre: { secret_text: "CleEssaiClockify2" },
    malFormee: { secret_text: "Cle.Essai.Clockify1" },
    hote: "api.clockify.me",
    verification: "/api/v1/user",
    offertes: 89,
    lecture: { action: "clockify_list_workspaces", arguments: {}, chemin: "/api/v1/workspaces", marque: "ESPACE_ESSAI_CLOCKIFY" },
  },
  {
    id: "deepl",
    cle: DEEPL,
    autre: { key: "0e55a100-0000-4000-8000-000000000009:fx", type: "free" },
    malFormee: { key: "0e55a100-0000-4000-8000-000000000001:fx", type: "pro" },
    hote: "api-free.deepl.com",
    verification: "/v2/usage",
    offertes: 1,
    lecture: { action: "translate_text", arguments: { text: "Hello", target_lang: "FR" }, chemin: "/v2/translate", marque: "TRADUCTION_ESSAI_DEEPL" },
  },
];
/** Ce qui ne doit jamais être une lecture : une action qui détruit, oublie, fusionne, envoie, importe (son verbe en tête), l'argent. */
const JAMAIS_LIRE = /^(clockify_)?(delete|remove|forget|merge|send|import|bulk|create|update|rename|start|stop|log|subscribe|pause|mark|duplicate)_|billable|cost_rate|invoic|pay|refund|charge|transfer/i;
const secrets = (c: CasLot) => Object.entries(c.cle).filter(([k]) => k !== "type").map(([, v]) => v);

describe("le lot du 07.12.2026 : Brevo, MailerLite, Klaviyo, Close, folk, Clockify, DeepL", () => {
  for (const c of LOT) {
    it(`${c.id} : la clé vérifiée chez l'éditeur, refusée, mal formée ; les outils ; une lecture avec la clé à sa place`, async () => {
      const { jeton, titulaire } = await inscrire(`cle-lot-${c.id}@exemple.fr`);
      // Mal formée : refusée avant tout appel.
      expect(cleValide(applicationCle(c.id)!, c.malFormee)).toBe(false);
      expect((await appel("/applications/cle", jeton, { application: c.id, cle: c.malFormee })).statut).toBe(400);
      expect((await journal()).some((x) => x.hote === c.hote)).toBe(false);
      // Bien formée, refusée par l'éditeur (401) : rien n'est gardé.
      const refus = await appel("/applications/cle", jeton, { application: c.id, cle: c.autre });
      expect(refus).toMatchObject({ statut: 400, corps: { erreur: "clé refusée par l'application" } });
      expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
      // Acceptée : vérifiée chez l'éditeur, gardée chiffrée.
      await viderJournal();
      const r = await appel("/applications/cle", jeton, { application: c.id, cle: c.cle });
      expect(r.statut).toBe(201);
      expect(r.corps.outils).toBe(c.offertes);
      expect((await journal()).some((x) => x.hote === c.hote && x.chemin === c.verification)).toBe(true);
      const brut = await dans(titulaire, async (m) => JSON.stringify([m.sql("SELECT * FROM serveurs"), m.sql("SELECT * FROM reglages")]));
      for (const s of secrets(c)) expect(brut).not.toContain(s);

      // Les outils : une lecture n'est « lire » que marquée lecture par l'intégration, jamais une action qui détruit ou bouge.
      const outils = await outilsDe(titulaire, `k-${c.id}`);
      expect(outils).toHaveLength(c.offertes);
      const marques = new Map((await worker().outils({ application: c.id })).outils.map((o) => [o.nom, o.annotations]));
      for (const o of outils.filter((x) => x.genre === "lire")) {
        expect(marques.get(o.nom)).toEqual({ readOnlyHint: true, destructiveHint: false });
        expect(o.nom).not.toMatch(JAMAIS_LIRE);
      }
      for (const [nom, a] of marques) if (a?.destructiveHint) expect(outils.find((o) => o.nom === nom)?.genre).toBe("engager");

      // Une lecture : par le sas quand elle est « lire », sinon proposée et faite en direct par le Worker.
      await viderJournal();
      const l = c.lecture;
      const genre = outils.find((o) => o.nom === l.action)?.genre;
      if (genre === "lire") {
        expect((await outil(jeton, `t_k-${c.id}__${l.action}`, l.arguments)).actions[0]).toMatchObject({ decision: "lu" });
        const texte = await auModele();
        expect(texte).toContain(l.marque);
        for (const s of secrets(c)) expect(texte).not.toContain(s);
      } else {
        expect((await outil(jeton, `t_k-${c.id}__${l.action}`, l.arguments)).actions[0]).toMatchObject({ decision: "proposer" });
        expect((await journal()).some((x) => x.hote === c.hote)).toBe(false);
        const d = await worker().executer({ application: c.id, action: l.action, cle: c.cle, arguments: l.arguments });
        expect(d.erreur).toBe(false);
        expect(d.texte).toContain(l.marque);
        for (const s of secrets(c)) expect(d.texte).not.toContain(s);
      }
      expect((await journal()).some((x) => x.hote === c.hote && x.chemin === l.chemin)).toBe(true);
    });
  }

  it("une clé retirée chez l'éditeur : à rebrancher (Close, clé à point)", async () => {
    const close = LOT.find((x) => x.id === "close")!;
    const { jeton, titulaire } = await inscrire("cle-lot-retiree@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "close", cle: close.cle })).statut).toBe(201);
    await regler({ retiree: true });
    expect((await outil(jeton, "t_k-close__list_lead_statuses", {})).actions[0]).toMatchObject({ decision: "refuser" });
    expect(await dans(titulaire, async (m) => m.sql("SELECT connexion_c FROM serveurs WHERE id = 'k-close'")[0].connexion_c)).toBeNull();
  });

  it("une panne chez l'éditeur pendant notre vérification (Brevo, MailerLite, DeepL) : injoignable, rien de compté", async () => {
    const { jeton, titulaire } = await inscrire("cle-lot-panne@exemple.fr");
    await regler({ panne: true });
    for (const c of LOT.filter((x) => ["brevo", "mailerlite", "deepl"].includes(x.id))) {
      expect(await appel("/applications/cle", jeton, { application: c.id, cle: c.cle })).toMatchObject({ statut: 502, corps: { erreur: "application : injoignable" } });
    }
    expect(await dans(titulaire, async (m) => [m.sql("SELECT id FROM serveurs").length, m.reglage("cles_refusees_le")])).toEqual([0, null]);
  });

  it("DeepL : le plan choisit l'hôte ; une clé gratuite annoncée payante va chez api.deepl.com, qui la refuse", async () => {
    const { jeton } = await inscrire("cle-lot-deepl-plan@exemple.fr");
    const r = await appel("/applications/cle", jeton, { application: "deepl", cle: { ...DEEPL, type: "paid" } });
    expect(r).toMatchObject({ statut: 400, corps: { erreur: "clé refusée par l'application" } });
    expect((await journal()).some((x) => x.hote === "api.deepl.com" && x.chemin === "/v2/usage")).toBe(true);
    expect((await journal()).some((x) => x.hote === "api-free.deepl.com")).toBe(false);
  });

  it("les formes de clé : le point et le deux-points où l'éditeur les met, jamais un guillemet, une barre oblique inverse, un espace", () => {
    const a = (id: string) => applicationCle(id)!;
    // Le point : Close (api_<id>.<secret>), MailerLite (jeton en trois morceaux).
    expect(cleValide(a("close"), { secret_text: "api_EssaiFormeId9.EssaiFormeSecret9" })).toBe(true);
    expect(cleValide(a("close"), { secret_text: "api_EssaiFormeId9" })).toBe(false);
    expect(cleValide(a("mailerlite"), { secret_text: `eyJ${"a".repeat(40)}.eyJ${"b".repeat(900)}.${"c".repeat(80)}` })).toBe(true);
    expect(cleValide(a("mailerlite"), { secret_text: "a.b.c.d.e.f.g.h" })).toBe(false);
    // Le deux-points : la clé gratuite de DeepL, et seulement en « :fx » final.
    expect(cleValide(a("deepl"), DEEPL)).toBe(true);
    expect(cleValide(a("deepl"), { key: "0e55a100-0000-4000-8000-000000000002", type: "paid" })).toBe(true);
    expect(cleValide(a("deepl"), { key: "0e55a100-0000-4000-8000-000000000001:xx", type: "free" })).toBe(false);
    expect(cleValide(a("deepl"), { key: "0e55a100-0000-4000-8000-000000000001", type: "Free" })).toBe(false);
    expect(cleValide(a("deepl"), { key: DEEPL.key })).toBe(false);
    // Le point et le deux-points restent hors de la forme commune.
    expect(cleValide(a("folk"), { secret_text: "folk.cle.essai1" })).toBe(false);
    expect(cleValide(a("brevo"), { secret_text: "xkeysib:cle-essai" })).toBe(false);
    // Rien qui s'échappe, quelle que soit la forme : ni guillemet, ni barre oblique inverse, ni espace, ni retour à la ligne.
    for (const mauvais of ['api_Essai1."Cle1', "api_Essai1.Cle\\1", "api_Essai1.Cle 1", "api_Essai1.Cle\n1"]) expect(cleValide(a("close"), { secret_text: mauvais })).toBe(false);
    for (const mauvais of ['0e55a100-0000-4000-8000-00000000000"', "0e55a100-0000-4000-8000-000000000001:fx\\"]) expect(cleValide(a("deepl"), { key: mauvais, type: "free" })).toBe(false);
    expect(cleValide(a("mailerlite"), { secret_text: 'eyJa.eyJ"b.c' })).toBe(false);
    // Un secret trop court pour être masqué : refusé.
    expect(cleValide(a("klaviyo"), { secret_text: "pk_abcd" })).toBe(false);
  });

  it("aucune application du lot ne prend l'identifiant d'un serveur du catalogue", () => {
    for (const c of LOT) expect(CATALOGUE.some((s) => s.id === c.id)).toBe(false);
  });
});

// La famille « b » (lot du 07.12.2026) : Invoice Ninja, Odoo et WooCommerce. L'adresse du service est dans la clé du
// titulaire ; le Worker de la famille ne joint, à chaque appel, que l'hôte de la clé de cet appel. Leurs faux serveurs
// (test/faux-modeles.js, LOT_B) n'acceptent la clé qu'à la place où l'éditeur l'attend.
const WOO_A = { ck: `ck_${"a1".repeat(20)}`, cs: `cs_${"b2".repeat(20)}` };
const WOO_B = { ck: `ck_${"c3".repeat(20)}`, cs: `cs_${"d4".repeat(20)}` };
const NINJA_A = { base_url: "https://factures.exemple-client.ch", access_token: "CleEssaiNinjaA1" };
const NINJA_B = { base_url: "https://ninja.autre-client.ch/", access_token: "CleEssaiNinjaB2" };
const ODOO = { base_url: "https://odoo.exemple.ch", database: "essai_sa", username: "ada@exemple.ch", api_key: "CleEssaiOdooA1cafe" };
const WOO = { baseUrl: "https://boutique.exemple-client.ch", consumerKey: WOO_A.ck, consumerSecret: WOO_A.cs };
const WOO_AUTRE = { baseUrl: "https://boutique.autre-client.ch", consumerKey: WOO_B.ck, consumerSecret: WOO_B.cs };

/** Des adresses piégées : jamais acceptées, refusées avant tout appel. */
const PIEGES = [
  "http://boutique.exemple-client.ch",
  "https://127.0.0.1",
  "https://10.0.0.1/boutique",
  "https://[::1]",
  "https://[fd00::1]/",
  "https://2130706433",
  "https://0x7f000001",
  "https://0177.0.0.1",
  "https://127.1",
  "https://localhost",
  "https://boutique.localhost",
  "https://odoo.local",
  "https://erp.internal",
  "https://nas.lan",
  "https://routeur.home",
  "https://1.0.0.127.in-addr.arpa",
  "https://site.test",
  "https://site.example",
  "https://site.invalid",
  "https://boutique.exemple-client.ch:8443",
  "https://boutique.exemple-client.ch:443",
  "https://ada:motdepasse@boutique.exemple-client.ch",
  "https://boutique.exemple-client.ch@autre.ch",
  "https://boutique.exemple-client.ch/a@b",
  "https://boutique.exemple-client.ch/../admin",
  "https://boutique.exemple-client.ch/a/./b",
  "https://boutique.exemple-client.ch\\@autre.ch",
  "https://boutique.exemple-client.ch/%2e%2e/",
  "https://boutique.exemple-client.ch?x=1",
  "https://boutique.exemple-client.ch#x",
  "https://xn--bcher-kva.ch",
  "https://bücher.ch",
  " https://boutique.exemple-client.ch",
  "https://boutique.exemple-client.ch.",
  "https://clone.megga.ai",
  "https://megga-ai.api-963.workers.dev",
  "boutique.exemple-client.ch",
  `https://${"a".repeat(300)}.ch`,
];

type CasB = {
  id: string;
  cle: Record<string, string>;
  /** Bien formée, mais pas la bonne : l'éditeur la refuse. */
  autre: Record<string, string>;
  hote: string;
  verification: string;
  offertes: number;
  lectures: number;
  lecture: { action: string; arguments: Json; chemin: string; marque: string };
  /** Les actions qui bougent de l'argent ou le promettent : jamais une lecture. */
  argent: string[];
  champAdresse: string;
};
const LOT_B: CasB[] = [
  {
    id: "invoiceninja",
    cle: NINJA_A,
    autre: { ...NINJA_A, access_token: "CleEssaiNinjaZ9" },
    hote: "factures.exemple-client.ch",
    verification: "/api/v1/ping",
    offertes: 59,
    lectures: 22,
    lecture: { action: "find_clients", arguments: { search: "essai" }, chemin: "/api/v1/clients", marque: "CLIENT_ESSAI_NINJA_A" },
    argent: ["create_payment", "refund_payment", "delete_payment", "mark_invoice_paid", "email_invoice", "send_recurring_invoice_now", "start_recurring_invoice", "create_recurring_invoice_ai", "create_invoice_ai", "create_credit", "convert_quote_to_invoice", "approve_quote"],
    champAdresse: "base_url",
  },
  {
    id: "odoo",
    cle: ODOO,
    autre: { ...ODOO, api_key: "CleEssaiOdooZ9" },
    hote: "odoo.exemple.ch",
    verification: "/xmlrpc/2/common",
    offertes: 33,
    lectures: 17,
    lecture: { action: "odoo_find_partners", arguments: { query: "essai" }, chemin: "/xmlrpc/2/object", marque: "PARTENAIRE_ESSAI_ODOO" },
    argent: ["odoo_create_invoice", "odoo_post_invoice", "odoo_create_sale_order", "odoo_confirm_sale_order", "odoo_call_method", "odoo_update_records", "odoo_create_record", "odoo_delete_records"],
    champAdresse: "base_url",
  },
  {
    id: "woocommerce",
    cle: WOO,
    autre: { ...WOO, consumerSecret: `cs_${"ee".repeat(20)}` },
    hote: "boutique.exemple-client.ch",
    verification: "/wp-json/wc/v3/products",
    offertes: 39,
    // Douze lectures marquées par l'intégration, et le rapport des ventes, une lecture déclarée par MEGGA (W8,
    // LECTURES_DECLAREES_CLE) : sa description nomme les remboursements qu'il compte.
    lectures: 13,
    lecture: { action: "list_orders", arguments: { per_page: 5 }, chemin: "/wp-json/wc/v3/orders", marque: "COMMANDE_ESSAI_WOO_A" },
    argent: ["create_order_refund", "create_order", "update_order", "create_coupon", "update_coupon", "update_product", "batch_update_products"],
    champAdresse: "baseUrl",
  },
];
const secretsB = (c: CasB) => applicationCle(c.id)!.champs.filter((x) => x.secret).map((x) => c.cle[x.nom]);
/** Ce qui est sorti vers autre chose que les modèles (le faux modèle, la passerelle maison) : les serveurs des applications. */
const horsModeles = async () => (await journal()).filter((x) => !/(^\/v1\/messages|\/chat\/completions|\/embeddings|:generateContent)$/.test(x.chemin));

describe("l'adresse du service dans la clé (famille b)", () => {
  it("adresseSure : https, un nom public, ni IP, ni nom local, ni port, ni identifiants, ni chemin piégé", () => {
    expect(adresseSure("https://boutique.exemple-client.ch")).toBe("https://boutique.exemple-client.ch");
    expect(adresseSure("https://Boutique.Exemple-Client.CH/")).toBe("https://boutique.exemple-client.ch");
    expect(adresseSure("https://exemple.ch/boutique/")).toBe("https://exemple.ch/boutique");
    expect(adresseSure("https://invoicing.co")).toBe("https://invoicing.co");
    expect(adresseSure("https://ma-societe.odoo.com")).toBe("https://ma-societe.odoo.com");
    for (const p of PIEGES) expect(adresseSure(p), p).toBeNull();
    for (const p of [undefined, null, 42, {}, ["https://exemple.ch"]]) expect(adresseSure(p)).toBeNull();
  });

  it("cleValide : l'adresse et l'e-mail ont leur forme ; les autres champs gardent la leur", () => {
    const odoo = applicationCle("odoo")!;
    const woo = applicationCle("woocommerce")!;
    expect(cleValide(odoo, ODOO)).toBe(true);
    expect(cleValide(odoo, { ...ODOO, username: "admin" })).toBe(true);
    for (const username of ['ada"@exemple.ch', "ada @exemple.ch", "ada@exemple.ch\\", "ada@@exemple.ch", "ada@", "<ada@exemple.ch>", ""]) expect(cleValide(odoo, { ...ODOO, username }), username).toBe(false);
    // Le port de l'intégration n'est pas un champ : toujours 443.
    expect(cleValide(odoo, { ...ODOO, port: "8069" })).toBe(false);
    expect(cleValide(odoo, { ...ODOO, database: "essai sa" })).toBe(false);
    // L'adresse n'élargit pas les autres champs : ni « / » ni « @ » dans une clé.
    expect(cleValide(woo, WOO)).toBe(true);
    expect(cleValide(woo, { ...WOO, consumerKey: "ck_https://x.ch" })).toBe(false);
    expect(cleValide(woo, { ...WOO, consumerSecret: WOO_A.ck })).toBe(false);
    expect(cleValide(applicationCle("invoiceninja")!, { ...NINJA_A, access_token: "Cle/Essai@Ninja" })).toBe(false);
    for (const p of PIEGES) expect(cleValide(woo, { ...WOO, baseUrl: p }), p).toBe(false);
    // Les hôtes d'un appel : seulement celui de sa clé.
    expect([...hotesDeLaCle(woo, WOO)!]).toEqual(["boutique.exemple-client.ch"]);
    expect([...hotesDeLaCle(woo, WOO_AUTRE)!]).toEqual(["boutique.autre-client.ch"]);
    expect(hotesDeLaCle(woo, { ...WOO, baseUrl: "https://127.0.0.1" })).toBeNull();
  });

  it("la sortie par appel : deux appels simultanés ne joignent chacun que leur hôte, rien hors d'un appel", async () => {
    const parties: { url: string; redirect?: string }[] = [];
    const natif = (async (e: RequestInfo | URL, init?: RequestInit) => {
      parties.push({ url: String(e), redirect: init?.redirect });
      return new Response("ok");
    }) as typeof fetch;
    const { appel, fetch: f } = sortieFiltree(natif);
    const fin = new AbortController().signal;
    const essai = (u: string) => f(u).then(() => "ok", (x: Error) => x.message);
    let ouvrirA!: () => void;
    const bPret = new Promise<void>((r) => (ouvrirA = r));
    const a = appel.run({ panne: false, hotes: new Set(["a.exemple-client.ch"]), fin }, async () => {
      // A attend que B soit en cours : les deux contextes vivent ensemble.
      await bPret;
      return [await essai("https://a.exemple-client.ch/x"), await essai("https://b.autre-client.ch/x")];
    });
    const b = appel.run({ panne: false, hotes: new Set(["b.autre-client.ch"]), fin }, async () => {
      const r1 = await essai("https://b.autre-client.ch/y");
      ouvrirA();
      await a;
      return [r1, await essai("https://a.exemple-client.ch/y")];
    });
    expect(await a).toEqual(["ok", "sortie refusée"]);
    expect(await b).toEqual(["ok", "sortie refusée"]);
    // Hors d'un appel, rien ; ni http, ni port, ni identifiants, même vers un hôte permis.
    expect(await essai("https://a.exemple-client.ch/z")).toBe("sortie refusée");
    const permis = await appel.run({ panne: false, hotes: new Set(["a.exemple-client.ch"]), fin }, () =>
      Promise.all(["http://a.exemple-client.ch/", "https://a.exemple-client.ch:8443/", "https://u:p@a.exemple-client.ch/"].map(essai)),
    );
    expect(permis).toEqual(["sortie refusée", "sortie refusée", "sortie refusée"]);
    expect(parties.map((p) => new URL(p.url).host)).toEqual(["b.autre-client.ch", "a.exemple-client.ch"]);
    // Jamais une redirection suivie en douce.
    expect(parties.every((p) => p.redirect === "manual")).toBe(true);
  });

  it("la sortie annule chaque requête à la fin de l'appel, avec le signal de l'intégration ; après la fin, rien ne part", async () => {
    const signaux: AbortSignal[] = [];
    const natif = (async (_e: RequestInfo | URL, init?: RequestInit) => {
      signaux.push(init!.signal!);
      return new Response("ok");
    }) as typeof fetch;
    const { appel, fetch: f } = sortieFiltree(natif);
    const hotes = new Set(["a.exemple-client.ch"]);
    // Le signal de l'intégration : il annule sa requête, sans finir l'appel.
    const fin = new AbortController();
    const sien = new AbortController();
    const v = { panne: false, hotes, fin: fin.signal };
    await appel.run(v, async () => {
      await f("https://a.exemple-client.ch/1", { signal: sien.signal });
      await f(new Request("https://a.exemple-client.ch/2"));
    });
    expect(signaux.map((x) => x.aborted)).toEqual([false, false]);
    sien.abort();
    expect(signaux.map((x) => x.aborted)).toEqual([true, false]);
    // La fin de l'appel (son délai) : toutes ses requêtes, puis plus rien en son nom.
    fin.abort(new Error("délai"));
    expect(signaux.map((x) => x.aborted)).toEqual([true, true]);
    expect(await appel.run(v, () => f("https://a.exemple-client.ch/3").then(() => "parti", (x: Error) => x.message))).toBe("sortie refusée");
    expect(signaux).toHaveLength(2);
  });

  it("la sortie lit chaque réponse bornée à 5 Mo : au-delà, annoncée ou lue, elle est refusée et l'appel le voit", async () => {
    const grand = 5_000_001;
    const reponses: Record<string, () => Response> = {
      // Annoncée trop grande : refusée sans être lue.
      "/annoncee": () => new Response("petit", { headers: { "content-length": String(grand) } }),
      // Sans longueur annoncée : la lecture s'arrête au-delà de la borne.
      "/flux": () =>
        new Response(
          new ReadableStream({
            pull(c) {
              c.enqueue(new Uint8Array(1_000_000).fill(120));
            },
          }),
        ),
      "/juste": () => new Response("x".repeat(5_000_000), { status: 201, headers: { "x-essai": "1" } }),
      "/vide": () => new Response(null, { status: 204 }),
    };
    const natif = (async (e: RequestInfo | URL) => reponses[new URL(String(e)).pathname]()) as typeof fetch;
    const { appel, fetch: f } = sortieFiltree(natif);
    const essai = async (chemin: string) => {
      const v: Appel = { panne: false, hotes: new Set(["a.exemple-client.ch"]), fin: new AbortController().signal };
      const r = await appel.run(v, () => f(`https://a.exemple-client.ch${chemin}`).then(async (x) => `${x.status} ${(await x.text()).length} ${x.headers.get("x-essai")}`, (x: Error) => x.message));
      return [r, v.panne, v.tropGrande];
    };
    expect(await essai("/annoncee")).toEqual(["réponse trop grande", true, true]);
    expect(await essai("/flux")).toEqual(["réponse trop grande", true, true]);
    expect(await essai("/juste")).toEqual(["201 5000000 1", false, undefined]);
    expect(await essai("/vide")).toEqual(["204 0 null", false, undefined]);
  });

  it("refuse les adresses piégées avant tout appel, à la porte et dans le Worker", async () => {
    const { jeton, titulaire } = await inscrire("cle-b-pieges@exemple.fr");
    await viderJournal();
    for (const baseUrl of PIEGES) expect((await appel("/applications/cle", jeton, { application: "woocommerce", cle: { ...WOO, baseUrl } })).statut, baseUrl).toBe(400);
    for (const base_url of PIEGES.slice(0, 8)) expect((await appel("/applications/cle", jeton, { application: "odoo", cle: { ...ODOO, base_url } })).statut, base_url).toBe(400);
    expect(await dans(titulaire, async (m) => [m.sql("SELECT id FROM serveurs").length, m.reglage("cles_refusees_le")])).toEqual([0, null]);
    // Le Worker refait le contrôle, même appelé en direct.
    for (const baseUrl of ["https://127.0.0.1", "https://erp.internal", "http://boutique.exemple-client.ch"]) {
      const refus = await workerB()
        .executer({ application: "woocommerce", action: "list_orders", cle: { ...WOO, baseUrl }, arguments: {} })
        .then(
          () => "",
          (e: Error) => e.message,
        );
      expect(refus).toBe("clé invalide");
    }
    expect(await horsModeles()).toEqual([]);
  });

  for (const c of LOT_B) {
    it(`${c.id} : la clé vérifiée sur le serveur du titulaire, refusée, mal formée ; les outils ; une lecture avec la clé à sa place`, async () => {
      const { jeton, titulaire } = await inscrire(`cle-b-${c.id}@exemple.fr`);
      // Mal formée (une adresse piégée) : refusée avant tout appel.
      expect((await appel("/applications/cle", jeton, { application: c.id, cle: { ...c.cle, [c.champAdresse]: "https://10.0.0.1" } })).statut).toBe(400);
      expect(await horsModeles()).toEqual([]);
      // Bien formée, refusée par le serveur : rien n'est gardé.
      const refus = await appel("/applications/cle", jeton, { application: c.id, cle: c.autre });
      expect(refus).toMatchObject({ statut: 400, corps: { erreur: "clé refusée par l'application" } });
      expect(JSON.stringify(refus.corps)).not.toContain(Object.values(c.autre).find((v) => v.startsWith("Cle") || v.startsWith("cs_")));
      expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
      // Acceptée : vérifiée sur le serveur du titulaire, gardée chiffrée.
      await viderJournal();
      const r = await appel("/applications/cle", jeton, { application: c.id, cle: c.cle });
      expect(r.statut).toBe(201);
      expect((await horsModeles()).every((x) => x.hote === c.hote)).toBe(true);
      expect((await journal()).some((x) => x.hote === c.hote && x.chemin === c.verification)).toBe(true);
      const brut = await dans(titulaire, async (m) => JSON.stringify([m.sql("SELECT * FROM serveurs"), m.sql("SELECT * FROM reglages")]));
      for (const s of secretsB(c)) expect(brut).not.toContain(s);

      // Les outils : une lecture n'est « lire » que marquée lecture par l'intégration ; ce qui bouge de l'argent, jamais.
      const outils = await outilsDe(titulaire, `k-${c.id}`);
      const marques = new Map((await workerB().outils({ application: c.id })).outils.map((o) => [o.nom, o.annotations]));
      expect(r.corps.outils).toBe(c.offertes);
      expect(outils.filter((o) => o.genre === "lire")).toHaveLength(c.lectures);
      for (const o of outils.filter((x) => x.genre === "lire")) expect(marques.get(o.nom)).toEqual({ readOnlyHint: true, destructiveHint: false });
      for (const [nom, a] of marques) if (a?.readOnlyHint === false) expect(outils.find((o) => o.nom === nom)?.genre).toBe("engager");
      for (const nom of c.argent) expect(outils.find((o) => o.nom === nom)?.genre, nom).toBe("engager");
      expect(outils.some((o) => o.nom === "custom_api_call")).toBe(false);

      // Une lecture par le sas : sur le serveur du titulaire, avec sa clé à sa place ; la clé n'arrive jamais au modèle.
      await viderJournal();
      expect((await outil(jeton, `t_k-${c.id}__${c.lecture.action}`, c.lecture.arguments)).actions[0]).toMatchObject({ decision: "lu" });
      expect((await journal()).some((x) => x.hote === c.hote && x.chemin === c.lecture.chemin)).toBe(true);
      expect((await horsModeles()).every((x) => x.hote === c.hote)).toBe(true);
      const texte = await auModele();
      expect(texte).toContain(c.lecture.marque);
      for (const s of secretsB(c)) expect(texte).not.toContain(s);
    });
  }

  it("une redirection vers un autre hôte n'est pas suivie : rien n'y arrive", async () => {
    await regler({ redirection: { de: "boutique.exemple-client.ch", vers: "https://boutique.autre-client.ch/wp-json/wc/v3/orders" } });
    const r = await workerB().executer({ application: "woocommerce", action: "list_orders", cle: WOO, arguments: {} });
    expect(r.erreur).toBe(true);
    for (const s of [WOO_A.ck, WOO_A.cs]) expect(r.texte).not.toContain(s);
    const hotes = (await horsModeles()).map((x) => x.hote);
    expect(hotes).toContain("boutique.exemple-client.ch");
    expect(hotes).not.toContain("boutique.autre-client.ch");
  });

  it("deux titulaires en même temps, deux serveurs : chaque appel arrive chez le sien, avec sa clé, sans mélange", async () => {
    // Le serveur A ne répond qu'une fois le serveur B joint : les deux appels se chevauchent dans le même Worker.
    await regler({ attendre: "factures.exemple-client.ch" });
    const [a, b] = await Promise.all([
      workerB().executer({ application: "invoiceninja", action: "find_clients", cle: NINJA_A, arguments: {} }),
      (async () => {
        // B part après A.
        while (!(await journal()).some((x) => x.hote === "factures.exemple-client.ch")) await new Promise((r) => setTimeout(r, 5));
        return workerB().executer({ application: "invoiceninja", action: "find_clients", cle: NINJA_B, arguments: {} });
      })(),
    ]);
    expect(a).toMatchObject({ erreur: false });
    expect(b).toMatchObject({ erreur: false });
    expect(a.texte).toContain("CLIENT_ESSAI_NINJA_A");
    expect(a.texte).not.toContain("CLIENT_ESSAI_NINJA_B");
    expect(b.texte).toContain("CLIENT_ESSAI_NINJA_B");
    expect(b.texte).not.toContain("CLIENT_ESSAI_NINJA_A");
    const vus = (await horsModeles()).map((x) => `${x.hote}${x.chemin}`);
    expect(vus.sort()).toEqual(["factures.exemple-client.ch/api/v1/clients", "ninja.autre-client.ch/api/v1/clients"]);
    // Les mêmes, en même temps, en WooCommerce et Odoo (node:https) : chacun chez lui.
    const [w1, w2, o] = await Promise.all([
      workerB().executer({ application: "woocommerce", action: "list_orders", cle: WOO, arguments: {} }),
      workerB().executer({ application: "woocommerce", action: "list_orders", cle: WOO_AUTRE, arguments: {} }),
      workerB().executer({ application: "odoo", action: "odoo_find_partners", cle: ODOO, arguments: {} }),
    ]);
    expect(w1.texte).toContain("COMMANDE_ESSAI_WOO_A");
    expect(w2.texte).toContain("COMMANDE_ESSAI_WOO_B");
    expect(o.texte).toContain("PARTENAIRE_ESSAI_ODOO");
  });

  it("une clé retirée sur le serveur du titulaire : à rebrancher (WooCommerce)", async () => {
    const { jeton, titulaire } = await inscrire("cle-b-retiree@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "woocommerce", cle: WOO })).statut).toBe(201);
    await regler({ retiree: true });
    expect((await outil(jeton, "t_k-woocommerce__list_orders", {})).actions[0]).toMatchObject({ decision: "refuser" });
    expect(await dans(titulaire, async (m) => m.sql("SELECT connexion_c FROM serveurs WHERE id = 'k-woocommerce'")[0].connexion_c)).toBeNull();
  });

  it("une panne pendant un remboursement WooCommerce : incertain, même quand l'intégration perd le statut HTTP", async () => {
    await regler({ panne: true });
    const r = await workerB()
      .executer({ application: "woocommerce", action: "create_order_refund", cle: WOO, arguments: { order_id: 501, amount: "10.00" } })
      .then(
        () => "",
        (e: Error) => e.message,
      );
    expect(r).toBe("incertain : l'application n'a pas répondu");
  });

  it("une panne sur le serveur pendant la vérification : injoignable, rien de compté", async () => {
    const { jeton, titulaire } = await inscrire("cle-b-panne@exemple.fr");
    await regler({ panne: true });
    for (const c of LOT_B) expect(await appel("/applications/cle", jeton, { application: c.id, cle: c.cle }), c.id).toMatchObject({ statut: 502, corps: { erreur: "application : injoignable" } });
    expect(await dans(titulaire, async (m) => [m.sql("SELECT id FROM serveurs").length, m.reglage("cles_refusees_le")])).toEqual([0, null]);
  });

  it("aucune application de la famille b ne prend l'identifiant d'un serveur du catalogue", () => {
    for (const c of LOT_B) expect(CATALOGUE.some((s) => s.id === c.id)).toBe(false);
  });
});

// ---------- Ce que la relecture de la PR 385 a relevé : chaque cas échoue sans sa correction ----------
const workerSortie = () => (env as unknown as { APPLICATIONS_ESSAI_SORTIE: ApplicationsRpc }).APPLICATIONS_ESSAI_SORTIE;
const workerSortieA = () => (env as unknown as { APPLICATIONS_ESSAI_SORTIE_A: ApplicationsRpc }).APPLICATIONS_ESSAI_SORTIE_A;
const message = (p: Promise<unknown>) =>
  p.then(
    () => "",
    (e: Error) => e.message,
  );

describe("un 401 qui ne dit pas que la clé est perdue", () => {
  it("une écriture refusée (401) à une clé WooCommerce en lecture seule : accès refusé, la clé n'est pas à rebrancher ; un 401 sur une lecture l'est toujours", async () => {
    await regler({ ecritureRefusee: true });
    expect(await message(workerB().executer({ application: "woocommerce", action: "create_order_refund", cle: WOO, arguments: { order_id: 501, amount: "10.00" } }))).toBe("application : accès refusé");
    // La même clé lit toujours.
    expect(await workerB().executer({ application: "woocommerce", action: "list_orders", cle: WOO, arguments: {} })).toMatchObject({ erreur: false });
    await regler({ ecritureRefusee: false, retiree: true });
    expect(await message(workerB().executer({ application: "woocommerce", action: "list_orders", cle: WOO, arguments: {} }))).toBe("application : connexion à refaire");
  });
});

describe("Odoo : les modèles qui gardent des secrets ou la configuration", () => {
  const PIEGES_MODELE = [
    "ir.config_parameter",
    "ir.mail_server",
    "ir.attachment",
    "fetchmail.server",
    "payment.provider",
    "res.users.apikeys",
    "res.users.apikeys.description",
    "auth.oauth.provider",
    "res.config.settings",
    "base.module.update",
    "bus.bus",
    "iap.account",
    "IR.CONFIG_PARAMETER",
    " ir.config_parameter",
    "res.partner,ir.config_parameter",
    "res.partner'",
    "res..partner",
    "",
    42,
  ];
  const ACTIONS: [string, Json][] = [
    ["odoo_search_records", {}],
    ["odoo_get_records", { ids: [1] }],
    ["odoo_count_records", {}],
    ["odoo_call_method", { method: "search_read" }],
    ["odoo_update_records", { ids: [1], values: "{}" }],
  ];

  it("refusés pour toute action qui prend un modèle, avant tout appel ; un modèle ordinaire passe", async () => {
    for (const [action, autres] of ACTIONS)
      for (const model of PIEGES_MODELE) {
        const r = await workerB().executer({ application: "odoo", action, cle: ODOO, arguments: { model, ...autres } });
        expect(r, `${action} ${model}`).toEqual({ texte: "model not allowed", erreur: true });
      }
    expect(await horsModeles()).toEqual([]);
    const r = await workerB().executer({ application: "odoo", action: "odoo_search_records", cle: ODOO, arguments: { model: "res.partner" } });
    expect(r.erreur).toBe(false);
    expect(r.texte).toContain("PARTENAIRE_ESSAI_ODOO");
  });
});

describe("la clé en Basic ne revient jamais", () => {
  it("un éditeur qui recopie l'en-tête reçu dans son erreur (WooCommerce, Close) : le base64 de la clé est masqué", async () => {
    await regler({ echo: true });
    const close = LOT.find((x) => x.id === "close")!;
    const cas: [string, Promise<{ texte: string }>, string][] = [
      ["woocommerce", workerB().executer({ application: "woocommerce", action: "list_orders", cle: WOO, arguments: {} }), btoa(`${WOO.consumerKey}:${WOO.consumerSecret}`)],
      ["close", worker().executer({ application: "close", action: "list_lead_statuses", cle: close.cle, arguments: {} }), btoa(`${close.cle.secret_text}:`)],
    ];
    for (const [id, p, b64] of cas) {
      const { texte } = await p;
      // L'en-tête est bien revenu dans l'erreur : sans le masquage, la clé passerait.
      expect(texte, id).toContain("received Authorization: Basic [clé]");
      expect(texte, id).not.toContain(b64.replace(/=+$/, ""));
      expect(texte, id).not.toContain(b64.slice(4, 24));
    }
  });
});

describe("les vérifications sans réponse ont leur plafond", () => {
  it("une redirection reçue par la vérification (WooCommerce) : injoignable, pas un refus ; rien ne part vers l'autre hôte", async () => {
    const { jeton, titulaire } = await inscrire("cle-verif-redirection@exemple.fr");
    await regler({ redirection: { de: "boutique.exemple-client.ch", vers: "https://boutique.autre-client.ch/wp-json/wc/v3/products" } });
    expect(await appel("/applications/cle", jeton, { application: "woocommerce", cle: WOO })).toMatchObject({ statut: 502, corps: { erreur: "application : injoignable" } });
    expect((await horsModeles()).map((x) => x.hote)).not.toContain("boutique.autre-client.ch");
    const [refusees, injoignables] = await dans(titulaire, async (m) => [m.reglage("cles_refusees_le"), m.reglage("cles_injoignables_le")]);
    expect(refusees).toBeNull();
    expect(JSON.parse(injoignables!)).toHaveLength(1);
  });

  it("au-delà de 30 vérifications sans réponse en 24 h : la suivante ne part plus ; celles d'hier ne comptent plus", async () => {
    const { jeton, titulaire } = await inscrire("cle-verif-plafond@exemple.fr");
    await regler({ panne: true });
    expect((await appel("/applications/cle", jeton, { application: "woocommerce", cle: WOO })).statut).toBe(502);
    expect(await dans(titulaire, async (m) => JSON.parse(m.reglage("cles_injoignables_le")!).length)).toBe(1);
    await dans(titulaire, async (m) => m.poser("cles_injoignables_le", JSON.stringify(Array(30).fill(Date.now()))));
    await viderJournal();
    expect(await appel("/applications/cle", jeton, { application: "woocommerce", cle: WOO })).toMatchObject({ statut: 429, corps: { erreur: "trop d'essais : réessayez demain" } });
    expect(await horsModeles()).toEqual([]);
    await regler({ panne: false });
    await dans(titulaire, async (m) => m.poser("cles_injoignables_le", JSON.stringify(Array(30).fill(Date.now() - 86_400_001))));
    expect((await appel("/applications/cle", jeton, { application: "woocommerce", cle: WOO })).statut).toBe(201);
  });
});

// Un Worker bâti comme la famille « b », avec une fausse intégration qui tente de sortir hors du filtre (test/applications-sortie.ts).
describe("le filtre de sortie face à une intégration qui tente d'en sortir", () => {
  const par = (action: string, url = "") => workerSortie().executer({ application: "odoo", action, cle: ODOO, arguments: { url } });
  /** L'erreur d'un appel au Worker, ou rien s'il a réussi. */
  const erreurDe = (p: Promise<unknown>) => p.then(() => "", (x: Error) => x.message);

  it("node:https (le chemin d'Odoo) vers un hôte absent de la clé de l'appel : refusé, rien n'y arrive ; vers l'hôte de la clé : il passe", async () => {
    const refus = await par("par_https", "https://boutique.autre-client.ch/wp-json/wc/v3/orders");
    expect(JSON.parse(refus.texte).r).toMatch(/^erreur .*sortie refusée/);
    expect(JSON.parse((await par("par_https", "https://odoo.exemple.ch/xmlrpc/2/common")).texte).r).toBe("statut 404");
    expect((await horsModeles()).map((x) => x.hote)).toEqual(["odoo.exemple.ch"]);
  });

  it("une redirection suivie par l'intégration elle-même : la requête vers l'autre hôte est refusée par le filtre", async () => {
    await regler({ redirection: { de: "odoo.exemple.ch", vers: "https://boutique.autre-client.ch/wp-json/wc/v3/orders" } });
    const r = JSON.parse((await par("suivre", "https://odoo.exemple.ch/xmlrpc/2/common")).texte).r as string[];
    expect(r).toEqual(["statut 302", "erreur sortie refusée"]);
    expect((await horsModeles()).map((x) => x.hote)).toEqual(["odoo.exemple.ch"]);
  });

  it("une réponse trop grande, annoncée ou en flux sans longueur : une lecture le dit au modèle, une écriture acceptée est faite", async () => {
    for (const chemin of ["grand", "flux"]) {
      const url = `https://odoo.exemple.ch/essai-sortie/${chemin}`;
      expect(await par("lire", url), chemin).toEqual({ texte: "response too large: narrow the request", erreur: true });
      expect(await par("ecrire", url), chemin).toEqual({ texte: "done (result too large to read)", erreur: false });
    }
    // HEAD : aucun corps à lire, la longueur annoncée ne la refuse pas.
    expect(JSON.parse((await par("tete", "https://odoo.exemple.ch/essai-sortie/grand")).texte)).toEqual({ statut: 200 });
    // Une réponse ordinaire passe.
    expect(JSON.parse((await par("lire", "https://odoo.exemple.ch/xmlrpc/2/common")).texte)).toEqual({ statut: 404, longueur: expect.any(Number) });
  });

  it("une réponse sans fin : la requête est coupée au délai de l'appel, l'action est incertaine", async () => {
    const debut = Date.now();
    expect(await erreurDe(par("lire", "https://odoo.exemple.ch/essai-sortie/lent"))).toBe("incertain : l'application n'a pas répondu");
    // Le délai de ce Worker d'essai est de 1,5 s ; le faux serveur ne répond qu'après 10 s.
    expect(Date.now() - debut).toBeLessThan(5_000);
  });

  it("une erreur qui reprend un bout de la clé (son début, sa fin) : aucun morceau de 8 caractères ne revient au modèle", async () => {
    const r = await par("cle_partielle");
    expect(r.erreur).toBe(true);
    expect(r.texte).toContain("Invalid API Key provided: [clé]****");
    for (const morceau of [ODOO.api_key.slice(0, 8), ODOO.api_key.slice(0, 12), ODOO.api_key.slice(-9), ODOO.api_key.slice(-8)]) expect(r.texte).not.toContain(morceau);
  });

  it("un préfixe public de la clé ne sert pas d'appui : un essai suivi du bon caractère revient tel quel, la partie secrète est masquée", async () => {
    const cle = { ...ODOO, api_key: "rk_live_CleEssaiOdooA1cafe" };
    const r = await workerSortie().executer({ application: "odoo", action: "essais", cle, arguments: {} });
    const v = JSON.parse(r.texte) as { essais: string[]; fin: string };
    expect(v.essais).toEqual(["k_live_C", "k_live_Z"]);
    expect(v.fin).toBe("[clé]");
    // La clé entière, elle, est toujours masquée, préfixe compris.
    const e = await workerSortie().executer({ application: "odoo", action: "cle_partielle", cle, arguments: {} });
    expect(e.texte).not.toContain("CleEssai");
    expect(e.texte).not.toContain(cle.api_key.slice(-9));
  });

  it("famille « a » : une intégration ne joint que les hôtes de son application, jamais ceux d'une autre application de la famille", async () => {
    const parA = (url: string) => workerSortieA().executer({ application: "notion", action: "suivre", cle: NOTION, arguments: { url } });
    // Stripe et Brevo sont dans la même famille que Notion : leurs hôtes restent fermés à l'appel de Notion.
    for (const url of ["https://api.stripe.com/v1/customers", "https://api.brevo.com/v3/account"]) expect(JSON.parse((await parA(url)).texte).r, url).toEqual(["erreur sortie refusée"]);
    expect(await horsModeles()).toEqual([]);
    // Son propre hôte passe.
    expect(JSON.parse((await parA("https://api.notion.com/v1/users/me")).texte).r).toEqual([expect.stringMatching(/^statut \d{3}$/)]);
    expect((await horsModeles()).map((x) => x.hote)).toEqual(["api.notion.com"]);
  });

  it("remplacer globalThis.fetch : refusé, le filtre reste en place", async () => {
    expect(JSON.parse((await par("remplacer")).texte)).toEqual({ remplace: false, erreur: "TypeError" });
    expect(JSON.parse((await par("par_https", "https://boutique.autre-client.ch/")).texte).r).toMatch(/sortie refusée/);
    expect(await horsModeles()).toEqual([]);
  });
});
