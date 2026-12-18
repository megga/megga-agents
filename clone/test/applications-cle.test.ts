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
import { actionPermise, adresseSure, APPLICATIONS_CLE, applicationCle, champsExclusDe, cleNormalisee, cleValide, descriptionDe, hotesDeLaCle, modelePermis, relusDe, type ApplicationsRpc } from "../commun/applications";
import { argumentsSurs, champRefuse, champsDemandesSurs, champSecret, domaineSur, ecritureLibreOdoo, methodeSure, optionsSures, sansChampsSecrets, triSur, valeursSansSecret, type OperationOdoo } from "../commun/odoo";
import { champsControles, descriptionControlee, ECRITURES_CONTROLEES, requisDe } from "../commun/ecritures";
import { IDENTIFIANTS_HORS_CHEMIN, outils as outilsDuMoteur } from "../applications/src/moteur";
import { champsLus, PROFONDEUR_VALEURS, SAUTS_LIES } from "../applications/src/valeurs";
import { sortieFiltree, type Appel } from "../applications/src/sortie";
import { RETIRE } from "../commun/secrets";
import { CATALOGUE, type ServeurCatalogue } from "../commun/tiers";
import { instanceDe } from "../src/porte/instances";
import { servicePermis } from "../src/titulaire/agents";
import type { Magasin } from "../src/titulaire/magasin";
import { clesPermises, ecritureDuSas, gardesDe } from "../src/titulaire/tiers";

/** La déclaration de la forme d'un champ, rendue avec lui depuis le lot S2e (choix de Julien du 14.12.2026). */
const formeDe = (application: string, nom: string) => ({ forme: applicationCle(application)!.champs.find((c) => c.nom === nom)!.declaration! });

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
    expect(avant).toEqual({ id: "k-stripe", nom: "Stripe", etat: "non_branche", outils: 0, champs: [{ nom: "secret_text", secret: true, ...formeDe("stripe", "secret_text") }] });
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
    expect(r.cartes).toContainEqual({ genre: "connexion", service: "k-notion", nom: "Notion", logo: "/logos/notion.svg", parCle: true, champs: [{ nom: "accessToken", secret: true }] });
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

  it("refuse un identifiant piégé en camelCase (Clockify : workspaceId, projectId, et chaque élément d'une liste …Ids)", async () => {
    const CLOCKIFY = { secret_text: "CleEssaiClockify1" };
    const faire = (action: string, args: Json) => worker().executer({ application: "clockify", action, cle: CLOCKIFY, arguments: args });
    for (const piege of ["../../../user", "a?b=1", "a#b", "a/b"]) {
      for (const action of ["clockify_get_project", "clockify_delete_project"]) {
        expect(await faire(action, { workspaceId: "ESPACE_ESSAI_CLOCKIFY", projectId: piege }), `${action} ${piege}`).toEqual({ texte: "champ projectId : identifiant invalide", erreur: true });
        expect(await faire(action, { workspaceId: piege, projectId: "p1" }), `${action} ${piege}`).toEqual({ texte: "champ workspaceId : identifiant invalide", erreur: true });
      }
      // timeEntryIds part dans le corps du POST, pas dans le chemin : l'essai montre que la règle des listes se déclenche.
      expect(await faire("clockify_get_time_entries_by_ids", { workspaceId: "ESPACE_ESSAI_CLOCKIFY", timeEntryIds: ["e1", piege] }), piege).toEqual({ texte: "champ timeEntryIds : identifiant invalide", erreur: true });
    }
    expect((await journal()).some((x) => x.hote === "api.clockify.me")).toBe(false);
    // Un identifiant ordinaire passe : la requête arrive chez l'éditeur, au chemin attendu.
    await faire("clockify_get_project", { workspaceId: "ESPACE_ESSAI_CLOCKIFY", projectId: "5e7f9a0b1c2d3e4f5a6b7c8d" });
    expect((await journal()).map((x) => `${x.hote}${x.chemin}`)).toContain("api.clockify.me/api/v1/workspaces/ESPACE_ESSAI_CLOCKIFY/projects/5e7f9a0b1c2d3e4f5a6b7c8d");
  });

  it("un identifiant n'est ni un tableau, ni un objet, ni un booléen, quel que soit le type du champ ; un nombre déclaré reçu en texte est relu (relecture du 13.12.2026)", async () => {
    const CLOCKIFY = { secret_text: "CleEssaiClockify1" };
    const clockify = (action: string, args: Json) => worker().executer({ application: "clockify", action, cle: CLOCKIFY, arguments: args });
    // Un tableau d'un seul texte deviendrait ce texte dans le gabarit du chemin (« /projects/../../../user ») ; un objet ou un
    // booléen, « [object Object] » ou « true ».
    for (const piege of [["../../../user"], { id: "p1" }, true]) {
      expect(await clockify("clockify_get_project", { workspaceId: "ESPACE_ESSAI_CLOCKIFY", projectId: piege }), JSON.stringify(piege)).toEqual({ texte: "champ projectId : identifiant invalide", erreur: true });
      expect(await clockify("clockify_get_project", { workspaceId: piege, projectId: "p1" }), JSON.stringify(piege)).toEqual({ texte: "champ workspaceId : identifiant invalide", erreur: true });
    }
    // Dans une liste : seulement des textes ou des nombres qui sont des identifiants, ni tableau imbriqué ni objet.
    for (const piege of [[["../../../user"]], [{ id: "e1" }], ["e1", null]])
      expect(await clockify("clockify_get_time_entries_by_ids", { workspaceId: "ESPACE_ESSAI_CLOCKIFY", timeEntryIds: piege }), JSON.stringify(piege)).toEqual({ texte: "champ timeEntryIds : identifiant invalide", erreur: true });
    expect((await journal()).some((x) => x.hote === "api.clockify.me")).toBe(false);

    // Brevo déclare campaign_id en nombre et le colle tel quel dans le chemin : en texte, « 1/../../contacts/lists/5 »
    // lirait GET /v3/contacts/lists/5. Refusé, rien n'arrive chez l'éditeur. (delete_email_template, le cas d'avant, n'est
    // plus offerte depuis N2 : Brevo n'offre que ses lectures et ses écritures contrôlées.)
    const BREVO = { secret_text: "xkeysib-cle-essai-brevo1" };
    const brevo = (action: string, args: Json) => worker().executer({ application: "brevo", action, cle: BREVO, arguments: args });
    // Un nombre n'est un identifiant qu'entier sûr, positif ou nul : « 1e-7 », « 5e-324 » et « -5 » ont aussi la forme
    // d'un identifiant une fois écrits, et 2^53 n'est plus exact en JSON (seconde relecture du 13.12.2026).
    for (const campaign_id of ["1/../../contacts/lists/5", 1.5, [42], 1e-7, 5e-324, -5, 2 ** 53])
      expect(await brevo("get_email_campaign", { campaign_id }), JSON.stringify(campaign_id)).toEqual({ texte: "champ campaign_id : identifiant invalide", erreur: true });
    expect((await journal()).some((x) => x.hote === "api.brevo.com")).toBe(false);
    // Un nombre ordinaire passe, au chemin attendu.
    await brevo("get_email_campaign", { campaign_id: 42 });
    expect((await journal()).filter((x) => x.hote === "api.brevo.com").map((x) => `${x.methode} ${x.chemin}`)).toEqual(["GET /v3/emailCampaigns/42"]);

    // Close : un leadId vide veut dire « un nouveau lead ». Le champ facultatif vide ne part pas ; vide et requis, il est refusé.
    await viderJournal();
    const CLOSE = { secret_text: "api_EssaiId1.CleEssaiClose1" };
    const r = await worker().executer({ application: "close", action: "create_contact_ai", cle: CLOSE, arguments: { leadId: "", name: "Ada Lovelace" } });
    expect(r.texte).not.toContain("identifiant invalide");
    const envois = (await journal()).filter((x) => x.hote === "api.close.com");
    expect(envois.map((x) => `${x.methode} ${x.chemin}`)).toEqual(["POST /api/v1/contact/"]);
    expect(JSON.parse(envois[0].corps)).toEqual({ name: "Ada Lovelace" });
    await viderJournal();
    expect(await worker().executer({ application: "close", action: "get_lead", cle: CLOSE, arguments: { leadId: "" } })).toEqual({ texte: "champ leadId : identifiant invalide", erreur: true });
    expect((await journal()).some((x) => x.hote === "api.close.com")).toBe(false);
  });

  it("un identifiant légitime de Close et de folk passe toujours (camelCase compris)", async () => {
    const r = await worker().executer({ application: "close", action: "get_lead", cle: { secret_text: "api_EssaiId1.CleEssaiClose1" }, arguments: { leadId: "lead_AbC123-xyz" } });
    expect(r.texte).not.toContain("identifiant invalide");
    expect((await journal()).some((x) => x.hote === "api.close.com" && x.chemin.includes("lead_AbC123-xyz"))).toBe(true);
    const f = await worker().executer({ application: "folk", action: "get_person_ai", cle: { secret_text: "folk_cle-essai-1" }, arguments: { personId: "per_55175e86-0b6c-4c8f-9f71-2b1a3c4d5e6f" } });
    expect(f.texte).not.toContain("identifiant invalide");
    expect((await journal()).some((x) => x.hote === "api.folk.app" && x.chemin.includes("per_55175e86-0b6c-4c8f-9f71-2b1a3c4d5e6f"))).toBe(true);
  });

  // Les identifiants hors du chemin (IDENTIFIANTS_HORS_CHEMIN) : pour chaque entrée de la liste, un appel avec une valeur
  // légitime et l'envoi attendu chez l'éditeur. La valeur arrive en paramètre de requête ou dans le corps, jamais dans le
  // chemin, avec les options par défaut de l'action.
  type HorsChemin = {
    application: string;
    action: string;
    champ: string;
    cle: Record<string, string>;
    /** Les autres arguments, ceux que l'action demande pour partir. */
    autres: Json;
    valeur: string;
    /** Une valeur légitime de n signes, pour la borne. */
    longue: (n: number) => string;
    hote: string;
    envoi: { methode: string; chemin: string; q: string };
    /** La valeur telle que l'éditeur la reçoit. */
    lue: (l: Ligne) => unknown;
  };
  const horsChemin = (): HorsChemin[] => [
    {
      application: "brevo",
      action: "list_transactional_email_events",
      champ: "message_id",
      cle: { secret_text: "xkeysib-cle-essai-brevo1" },
      autres: { days: 7 },
      valeur: "<201798300811.5787683@relay.domain.com>",
      longue: (n) => `<${"a".repeat(n - 13)}@exemple.ch>`,
      hote: "api.brevo.com",
      envoi: { methode: "GET", chemin: "/v3/smtp/statistics/events", q: "?days=7&messageId=%3C201798300811.5787683%40relay.domain.com%3E" },
      lue: (l) => new URLSearchParams(l.q).get("messageId"),
    },
    // Brevo update_contact (ext_id) : plus offerte depuis N2 (Brevo fermé à ses écritures contrôlées), sortie de la liste.
    {
      application: "klaviyo",
      action: "createProfile",
      champ: "external_id",
      cle: { secret_text: "pk_CleEssaiKlaviyo1" },
      // Un e-mail en plus : sans aucun des trois identifiants (e-mail, téléphone, external_id), l'intégration refuse.
      autres: { email: "ada@exemple.fr" },
      valeur: "boutique.42@exemple.ch",
      longue: (n) => `${"a".repeat(n - 11)}@exemple.ch`,
      hote: "a.klaviyo.com",
      envoi: { methode: "POST", chemin: "/api/profiles", q: "" },
      lue: (l) => JSON.parse(l.corps).data.attributes.external_id,
    },
  ];
  const executerHorsChemin = (c: HorsChemin, valeur: unknown) =>
    (applicationCle(c.application)!.famille === "b" ? workerB() : worker()).executer({ application: c.application, action: c.action, cle: c.cle, arguments: { ...c.autres, [c.champ]: valeur } });

  it("un identifiant hors du chemin passe avec « . » et « @ » (« < » « > » pour un Message-ID), et arrive chez l'éditeur hors du chemin", async () => {
    for (const c of horsChemin()) {
      await viderJournal();
      expect(await executerHorsChemin(c, c.valeur), c.champ).toMatchObject({ erreur: false });
      const envois = (await journal()).filter((x) => x.hote === c.hote);
      expect(envois.map((x) => ({ methode: x.methode, chemin: x.chemin, q: x.q })), c.champ).toEqual([c.envoi]);
      expect(c.lue(envois[0]), c.champ).toBe(c.valeur);
    }
  });

  it("WooCommerce update_order : transaction_id n'est ni offert ni accepté, id, qui va dans le chemin, garde la règle commune (choix de Julien du 13.12.2026)", async () => {
    const schema = (await workerB().outils({ application: "woocommerce" })).outils.find((o) => o.nom === "update_order")!.schema as Json;
    expect(Object.keys(schema.properties).sort()).toEqual(["customer_note", "id", "status"]);
    expect(schema.required).toEqual(["id"]);
    expect(JSON.stringify(schema)).not.toContain("transaction_id");
    const woo = (args: Json) => workerB().executer({ application: "woocommerce", action: "update_order", cle: WOO, arguments: args });
    // Porté par l'appel, quelle qu'en soit la valeur, et avant tout autre contrôle : refusé.
    for (const transaction_id of ["pi_3Nabc", "", null, 501, ["pi_3Nabc"], { id: "pi_3Nabc" }])
      expect(await woo({ id: 501, status: "completed", transaction_id }), JSON.stringify(transaction_id)).toEqual({ texte: "champ transaction_id : non offert", erreur: true });
    expect(await woo({ id: "../../customers/1", transaction_id: "pi_3Nabc" })).toEqual({ texte: "champ transaction_id : non offert", erreur: true });
    for (const id of ["../../customers/1", "501.json", "501@exemple.ch", "<501>"]) expect(await woo({ id, status: "completed" }), id).toEqual({ texte: "champ id : identifiant invalide", erreur: true });
    expect((await journal()).some((x) => x.hote === "boutique.exemple-client.ch")).toBe(false);
    // id et status seuls : partis, dans le corps, au chemin attendu.
    expect(await woo({ id: 501, status: "completed" })).toMatchObject({ erreur: false });
    const envois = (await journal()).filter((x) => x.hote === "boutique.exemple-client.ch");
    expect(envois.map((x) => `${x.methode} ${x.chemin}`)).toEqual(["PUT /wp-json/wc/v3/orders/501"]);
    expect(JSON.parse(envois[0].corps)).toEqual({ status: "completed" });
  });

  it("WooCommerce : le Worker refuse dans update_order une référence de paiement lue dans une autre commande (choix de Julien du 13.12.2026)", async () => {
    const a = await workerB().executer({ application: "woocommerce", action: "get_order", cle: WOO, arguments: { id: "500" } });
    expect(a).toMatchObject({ erreur: false });
    const reference = (JSON.parse(a.texte) as Json).transaction_id;
    expect(reference).toBe("pi_3NabcCommandeA500");
    await viderJournal();
    expect(await workerB().executer({ application: "woocommerce", action: "update_order", cle: WOO, arguments: { id: 501, transaction_id: reference } })).toEqual({
      texte: "champ transaction_id : non offert",
      erreur: true,
    });
    expect((await journal()).some((x) => x.hote === "boutique.exemple-client.ch")).toBe(false);
  });

  it("WooCommerce : aucune action offerte n'a dans son schéma, à aucune profondeur, transaction_id, meta_data ni set_paid", async () => {
    // Une nouvelle version de l'intégration qui les offrirait dans une autre action (create_order...) fait tomber cet essai.
    const noms = (s: unknown): string[] => {
      if (Array.isArray(s)) return s.flatMap(noms);
      if (!s || typeof s !== "object") return [];
      const o = s as Record<string, unknown>;
      const ici = o.properties && typeof o.properties === "object" ? Object.keys(o.properties) : [];
      return [...ici, ...Object.values(o).flatMap(noms)];
    };
    const offerts = (await workerB().outils({ application: "woocommerce" })).outils;
    expect(offerts.some((o) => o.nom === "create_order")).toBe(true);
    expect(noms(offerts.find((o) => o.nom === "create_order")!.schema)).toContain("product_id");
    for (const o of offerts) for (const interdit of ["transaction_id", "meta_data", "set_paid"]) expect(noms(o.schema), `${o.nom} ${interdit}`).not.toContain(interdit);
  });

  it("chaque entrée de champsExclus nomme une action offerte, sans ce champ dans son schéma, et que le Worker refuse quand il le porte", async () => {
    // Les arguments d'un appel qui partirait, par application : une entrée de plus demande la sienne.
    const essais: Record<string, { cle: Record<string, string>; autres: Json }> = {
      woocommerce: { cle: WOO, autres: { id: 501 } },
      // N2 : le brouillon Brevo, par un modèle, jamais du HTML libre ni programmé.
      brevo: { cle: { secret_text: "xkeysib-cle-essai-brevo1" }, autres: { name: "Noël", subject: "Nos pains de fête", sender_id: 1, template_id: 7, list_ids: [3] } },
      // A1 : la page créée dans Coda, sans sous-titre ni icône.
      coda: { cle: { secret_text: "cle-essai-coda-1" }, autres: { docId: "AbCDeFGH", name: "Plan d'ouverture", content: "Texte.", contentFormat: "markdown" } },
      // W15 : le texte ajouté à la fin d'une page Coda, sans son nom.
      "coda update_page": { cle: { secret_text: "cle-essai-coda-1" }, autres: { docId: "AbCDeFGH", pageIdOrName: "canvas-AbCDeF", content: "Texte.", contentFormat: "markdown", insertionMode: "append" } },
      // W15 : la ligne modifiée dans Coda, sans « disableParsing ».
      "coda update_row_by_id": { cle: { secret_text: "cle-essai-coda-1" }, autres: { docId: "AbCDeFGH", tableIdOrName: "grid-Clients1", rowIdOrName: "i-Ab12Cd", cells: { Ville: "Genève" } } },
      // A3 : la réponse publique à un ticket Freshservice, sans copie ni copie cachée.
      freshservice: { cle: { domain: "https://atelier.freshservice.com", api_key: "CleEssaiFreshservice01" }, autres: { ticket_id: 4521, body: "Texte." } },
      // A6 : Workable, le compte tiré de l'adresse de la clé, jamais envoyé par le modèle.
      workable: { cle: { account_url: "https://atelier.workable.com", access_token: "JetonEssaiWorkable01" }, autres: { shortcode: "BOUL01" } },
      // A7 : l'article Ghost en brouillon, sans date, extrait, image, mise en avant, visibilité, étiquette, auteur ni méta.
      ghost: {
        cle: { site_url: "https://atelier-rive.ghost.io", admin_key_id: "6762f0a1b2c3d4e5f6a7b8c9", admin_key_secret: "9c1f4e7a2b5d8c0e3f6a9b2c5d8e1f4a7b0c3d6e9f2a5b8c1d4e7f0a3b6c9d2e" },
        autres: { title: "Horaires", html: "<p>Texte.</p>", status: "draft" },
      },
    };
    const entrees = APPLICATIONS_CLE.flatMap((a) => Object.entries(a.champsExclus ?? {}).flatMap(([action, champs]) => champs.map((champ) => ({ a, action, champ }))));
    expect(entrees.map((e) => `${e.a.id} ${e.action} ${e.champ}`)).toEqual([
      ...["html_content", "html_url", "header", "footer", "params", "scheduled_at"].map((c) => `brevo create_email_campaign ${c}`),
      "woocommerce update_order transaction_id",
      "coda create_page subtitle",
      "coda create_page iconName",
      // W15 : la page complétée, sans nom, sous-titre, icône ni visibilité.
      ...["name", "subtitle", "iconName", "visibility"].map((c) => `coda update_page ${c}`),
      "coda update_row_by_id disableParsing",
      // A3 : la réponse à un ticket Freshservice ne part qu'au demandeur.
      "freshservice ai_reply_to_ticket cc_emails",
      "freshservice ai_reply_to_ticket bcc_emails",
      // W18 : la note d'un ticket Freshservice reste privée (le paquet la met privée sans ce champ).
      "freshservice ai_add_ticket_note private",
      // A6 : le compte Workable vient de l'adresse de la clé (applications/src/adaptateurs.ts).
      "workable create_candidate_ai account_subdomain",
      "workable create_candidate_ai resume_url",
      "workable create_candidate_ai sourced",
      "workable list_candidates account_subdomain",
      "workable list_jobs account_subdomain",
      "workable move_candidate_ai account_subdomain",
      // A7 : l'article Ghost ne porte que son titre, son corps, son statut et son adresse (test/workflows-a7.test.ts).
      ...["published_at", "custom_excerpt", "feature_image", "featured", "visibility", "tags", "authors", "meta_title", "meta_description"].map((c) => `ghost ghost_create_post ${c}`),
      // W19 : la page Ghost, de même.
      ...["published_at", "custom_excerpt", "feature_image", "featured", "visibility", "tags", "authors", "meta_title", "meta_description"].map((c) => `ghost ghost_create_page ${c}`),
    ]);
    for (const { a, action, champ } of entrees) {
      const nom = `${a.id} ${action} ${champ}`;
      const w = a.famille === "b" ? workerB() : worker();
      const o = (await w.outils({ application: a.id })).outils.find((x) => x.nom === action);
      expect(o, nom).toBeDefined();
      expect(Object.keys((o!.schema as Json).properties), nom).not.toContain(champ);
      // Refusé, donc encore déclaré par l'intégration : un champ qu'elle ne déclare plus ne serait pas lu, et l'appel partirait.
      const { cle, autres } = essais[`${a.id} ${action}`] ?? essais[a.id];
      await viderJournal();
      expect(await w.executer({ application: a.id, action, cle, arguments: { ...autres, [champ]: "x" } }), nom).toEqual({ texte: `champ ${champ} : non offert`, erreur: true });
      const hotes = hotesDeLaCle(a, cle)!;
      expect((await journal()).some((x) => hotes.has(x.hote)), nom).toBe(false);
    }
    // Seulement une clé propre de la liste : jamais une du prototype.
    for (const action of ["constructor", "__proto__", "toString", "hasOwnProperty"]) expect(champsExclusDe(applicationCle("woocommerce")!, action), action).toEqual([]);
    expect(champsExclusDe(applicationCle("brevo")!, "update_order")).toEqual([]);
  });

  it("un champ exclu obligatoire : l'action n'est pas offerte, plutôt qu'avec un schéma qui l'omettrait", () => {
    const action = (name: string, props: Json) => ({ name, audience: "ai", classification: "WRITE", props, run: async () => null });
    const integration = {
      actions: () => ({
        requis: action("requis", { id: { type: "SHORT_TEXT", required: true }, ref: { type: "SHORT_TEXT", required: true } }),
        facultatif: action("facultatif", { id: { type: "SHORT_TEXT", required: true }, ref: { type: "SHORT_TEXT" } }),
      }),
    };
    // Klaviyo, hors des écritures contrôlées : Brevo, fermé depuis N2, n'offrirait aucune de ces deux actions.
    const app = { ...applicationCle("klaviyo")!, champsExclus: { requis: ["ref"], facultatif: ["ref"] } };
    const l = outilsDuMoteur(integration, app);
    expect(l.map((o) => o.nom)).toEqual(["facultatif"]);
    expect(l[0].schema).toMatchObject({ properties: { id: { type: "string" } }, required: ["id"] });
    expect(Object.keys((l[0].schema as Json).properties)).toEqual(["id"]);
  });

  it("un identifiant hors du chemin a sa forme, 255 signes au plus, ou la règle commune : ni signe de chemin ou de requête, ni « .. », ni blanc, ni accent, ni « @ » ou « + » en tête ; ni tableau, ni objet, ni booléen (relectures du 13.12.2026)", async () => {
    const hotes = new Set(horsChemin().map((c) => c.hote));
    // « / », « \ », « ? », « # », « % », « & » : la valeur est gardée chez l'éditeur, et un autre logiciel qui la relit
    // pourrait la coller à un chemin ou à une requête. « .. » y remonterait, même entouré de signes qu'un nettoyage ôte
    // (« <..> » devient « .. »). « @A1 » ou « +A1 » : une formule pour un tableur. « rapport. » : sous Windows, le fichier
    // « rapport ».
    const pieges = ["pi_1/../../refunds", "a\\b", "a?b=1", "a#b", "a%2Fb", "a&b=1", "'a'", "a\"b", "a b", "a+b@exemple.ch", "<..>", ".<b>.", "<.>", ".", "..", "a..b@exemple.ch", "<a@b", "a@b>", "@A1", "+A1", "ada @exemple.ch", "<a.b@c>\n", "a\tb", "café@exemple.ch", "rapport.", "ada@"];
    for (const c of horsChemin())
      for (const piege of [...pieges, c.longue(256), [c.valeur], { valeur: c.valeur }, true, 1.5, -1])
        expect(await executerHorsChemin(c, piege), `${c.champ} ${JSON.stringify(piege)}`).toEqual({ texte: `champ ${c.champ} : identifiant invalide`, erreur: true });
    // Les chevrons, seulement pour un Message-ID : une valeur gardée chez l'éditeur n'en a pas.
    for (const c of horsChemin().filter((x) => x.champ !== "message_id"))
      expect(await executerHorsChemin(c, "<boutique.42@exemple.ch>"), c.champ).toEqual({ texte: `champ ${c.champ} : identifiant invalide`, erreur: true });
    // Un Message-ID a un « @ », un seul : une référence sans « @ » ou à deux « @ » n'en est pas un.
    const message = horsChemin().find((x) => x.champ === "message_id")!;
    for (const piege of ["crm.contact-42", "a@b@exemple.ch"])
      expect(await executerHorsChemin(message, piege), piege).toEqual({ texte: "champ message_id : identifiant invalide", erreur: true });
    // Dans la même action, un autre champ d'identifiant garde la règle commune : la forme va au champ, pas à l'action.
    const gabarit = await worker().executer({ application: "brevo", action: "list_transactional_email_events", cle: message.cle, arguments: { days: 7, template_id: message.valeur } });
    expect(gabarit).toEqual({ texte: "champ template_id : identifiant invalide", erreur: true });
    expect((await journal()).some((x) => hotes.has(x.hote))).toBe(false);
    // À la borne, 255 signes passent. Un nombre entier et un texte de la règle commune (« -A1 », ou 300 lettres : la règle
    // commune n'a pas de borne) passent aussi, comme avant. Un Message-ID passe aussi sans ses chevrons.
    for (const c of horsChemin())
      for (const valeur of [c.longue(255), 42, "-A1", "a".repeat(300), ...(c.champ === "message_id" ? ["201798300811.5787683@relay.domain.com"] : [])]) {
        await viderJournal();
        expect(await executerHorsChemin(c, valeur), `${c.champ} ${valeur}`).toMatchObject({ erreur: false });
        const envoi = (await journal()).find((x) => x.hote === c.hote)!;
        expect(envoi.chemin, `${c.champ} ${valeur}`).toBe(c.envoi.chemin);
        expect(String(c.lue(envoi)), `${c.champ} ${valeur}`).toBe(String(valeur));
      }
  });

  it("vide, un identifiant hors du chemin facultatif ne part pas, comme tout identifiant (relecture du 13.12.2026)", async () => {
    // Brevo enverrait un texte vide tel quel (« ext_id: "" », « messageId= ») : ses deux cas prouvent le sas. Klaviyo ôte
    // le vide lui-même.
    for (const c of horsChemin()) {
      await viderJournal();
      expect(await executerHorsChemin(c, ""), c.champ).toMatchObject({ erreur: false });
      const envois = (await journal()).filter((x) => x.hote === c.hote);
      expect(envois.map((x) => `${x.methode} ${x.chemin}`), c.champ).toEqual([`${c.envoi.methode} ${c.envoi.chemin}`]);
      expect(c.lue(envois[0]) ?? undefined, c.champ).toBeUndefined();
    }
  });

  it("chaque entrée de IDENTIFIANTS_HORS_CHEMIN nomme une action offerte qui a ce champ, et a son essai de place", async () => {
    const niveaux = [IDENTIFIANTS_HORS_CHEMIN, ...Object.values(IDENTIFIANTS_HORS_CHEMIN), ...Object.values(IDENTIFIANTS_HORS_CHEMIN).flatMap((x) => Object.values(x))];
    const entrees = Object.entries(IDENTIFIANTS_HORS_CHEMIN).flatMap(([application, actions]) =>
      Object.entries(actions).flatMap(([action, champs]) => Object.entries(champs).map(([champ, { forme, raison }]) => ({ application, action, champ, forme, raison }))),
    );
    expect([...niveaux, ...entrees.map((e) => IDENTIFIANTS_HORS_CHEMIN[e.application][e.action][e.champ])].every(Object.isFrozen)).toBe(true);
    for (const e of entrees) {
      const nom = `${e.application} ${e.action} ${e.champ}`;
      expect(e.raison, nom).not.toBe("");
      expect(e.forme, nom).toBeInstanceOf(RegExp);
      expect(Object.isFrozen(e.forme), nom).toBe(true);
      const a = applicationCle(e.application);
      expect(a, nom).toBeDefined();
      const { outils } = await (a!.famille === "b" ? workerB() : worker()).outils({ application: e.application });
      const o = outils.find((x) => x.nom === e.action);
      expect(o, nom).toBeDefined();
      expect(Object.keys((o!.schema as Json).properties), nom).toContain(e.champ);
    }
    // Chaque entrée a son cas dans les essais ci-dessus, et chaque cas son entrée.
    const cle = (x: { application: string; action: string; champ: string }) => `${x.application} ${x.action} ${x.champ}`;
    expect(horsChemin().map(cle).sort()).toEqual(entrees.map(cle).sort());
  });

  it("une clé « __proto__ » dans les arguments ne pose aucun champ hérité : seuls les champs propres de l'action sont lus (seconde relecture du 13.12.2026)", async () => {
    // Lu par JSON.parse, « __proto__ » est un champ propre des arguments. Recopié, il changerait le prototype des arguments
    // relus : l'intégration y lirait un workspaceId hérité, jamais contrôlé (« ../../workspaces/autre# »).
    const args = JSON.parse('{"__proto__":{"workspaceId":"../../workspaces/autre#","projectId":"p1"},"userIds":["u1"]}');
    expect(Object.hasOwn(args, "__proto__")).toBe(true);
    await worker().executer({ application: "clockify", action: "clockify_assign_project_users", cle: { secret_text: "CleEssaiClockify1" }, arguments: args });
    const chemins = (await journal()).filter((x) => x.hote === "api.clockify.me").map((x) => x.chemin);
    expect(chemins.filter((c) => c.includes("autre") || !c.startsWith("/api/v1/workspaces/"))).toEqual([]);
  });

  it("un texte « . » ou « .. », blancs ôtés, est refusé dans tout champ, liste comprise : encodé, il remonterait le chemin (seconde relecture du 13.12.2026)", async () => {
    // folk colle objectType au chemin, blancs ôtés et encodé : « .. » y reste « .. », et GET /v1/groups/grp_x/.. lirait un
    // autre chemin. (delete_group_object, le cas d'avant, n'est plus offerte depuis N2 : folk n'offre que ses lectures et ses
    // écritures contrôlées.)
    const FOLK = { secret_text: "folk_cle-essai-1" };
    const folk = (action: string, args: Json) => worker().executer({ application: "folk", action, cle: FOLK, arguments: args });
    for (const objectType of ["..", " .. ", ".", "\t.\n"])
      expect(await folk("list_group_objects", { groupId: "grp_x", objectType }), JSON.stringify(objectType)).toEqual({ texte: "champ objectType : valeur invalide", erreur: true });
    expect(await folk("create_person_ai", { firstName: "Ada", companyNames: ["Atelier", ".."] })).toEqual({ texte: "champ companyNames : valeur invalide", erreur: true });
    expect((await journal()).some((x) => x.hote === "api.folk.app")).toBe(false);

    // Brevo colle identifier au chemin, encodé : « .. » enverrait DELETE /v3/, « . » DELETE /v3/contacts/.
    const BREVO = { secret_text: "xkeysib-cle-essai-brevo1" };
    const brevo = (action: string, args: Json) => worker().executer({ application: "brevo", action, cle: BREVO, arguments: args });
    // (delete_contact n'est plus offerte depuis N2 ; la lecture garde le même chemin.)
    for (const identifier of [".", ".."])
      expect(await brevo("get_contact_campaign_stats", { identifier }), identifier).toEqual({ texte: "champ identifier : valeur invalide", erreur: true });
    expect((await journal()).some((x) => x.hote === "api.brevo.com")).toBe(false);
    // Une adresse e-mail ordinaire passe, au chemin attendu.
    await brevo("get_contact_campaign_stats", { identifier: "ada@exemple.fr" });
    expect((await journal()).filter((x) => x.hote === "api.brevo.com").map((x) => `${x.methode} ${x.chemin}`)).toEqual(["GET /v3/contacts/ada%40exemple.fr/campaignStats"]);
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
    offertes: 20, // N2 : ses lectures et ses écritures contrôlées seules (32 avant)
    lecture: { action: "list_contact_lists", arguments: { limit: 5 }, chemin: "/v3/contacts/lists", marque: "LISTE_ESSAI_BREVO" },
  },
  {
    id: "mailerlite",
    cle: { secret_text: "eyJessai.mailerlite.CleEssai1" },
    autre: { secret_text: "eyJessai.mailerlite.CleEssai2" },
    malFormee: { secret_text: "eyJessai.mailer.lite.CleEssai1" },
    hote: "connect.mailerlite.com",
    verification: "/api/groups",
    offertes: 20, // N2 : ses lectures et ses écritures contrôlées seules (37 avant)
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
    offertes: 21, // N2 : ses lectures et ses écritures contrôlées seules (40 avant)
    lecture: { action: "list_lead_statuses", arguments: {}, chemin: "/api/v1/status/lead/", marque: "stat_ESSAI_CLOSE" },
  },
  {
    id: "folk",
    cle: { secret_text: "folk_cle-essai-1" },
    autre: { secret_text: "folk_cle-essai-2" },
    malFormee: { secret_text: "folk:cle-essai-1" },
    hote: "api.folk.app",
    verification: "/v1/users/me",
    offertes: 14, // N2 : ses lectures et ses écritures contrôlées seules (28 avant)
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
    // Le plan est déduit de la clé (26.8) : une clé mal formée seulement.
    malFormee: { key: "0e55a100-0000-4000-8000-000000000001:xx", type: "free" },
    hote: "api-free.deepl.com",
    verification: "/v2/usage",
    offertes: 1,
    lecture: { action: "translate_text", arguments: { text: "Hello", target_lang: "FR" }, chemin: "/v2/translate", marque: "TRADUCTION_ESSAI_DEEPL" },
  },
];
// P1 (13.12.2026) : Pipedrive, une intégration écrite par MEGGA (applications/sources/pipedrive), hors du lot. Son cas commun
// est rejoué dans « Pipedrive (P1) ».
const PIPEDRIVE_CAS: CasLot = {
  id: "pipedrive",
  cle: { secret_text: "a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0" },
  autre: { secret_text: "0000000000000000000000000000000000000001" },
  malFormee: { secret_text: "jeton.pipedrive.essai1" },
  hote: "api.pipedrive.com",
  verification: "/v1/users/me",
  offertes: 23,
  lecture: { action: "list_stages", arguments: {}, chemin: "/api/v2/stages", marque: "ETAPE_ESSAI_PIPEDRIVE" },
};
/** Ce qui ne doit jamais être une lecture : une action qui détruit, oublie, fusionne, envoie, importe (son verbe en tête), l'argent. */
const JAMAIS_LIRE = /^(clockify_)?(delete|remove|forget|merge|send|import|bulk|create|update|rename|start|stop|log|subscribe|pause|mark|duplicate)_|billable|cost_rate|invoic|pay|refund|charge|transfer/i;
const secrets = (c: CasLot) => Object.entries(c.cle).filter(([k]) => k !== "type").map(([, v]) => v);
/** Le titre du cas commun d'une application à clé. */
const titreCommun = (c: CasLot) => `${c.id} : la clé vérifiée chez l'éditeur, refusée, mal formée ; les outils ; une lecture avec la clé à sa place`;

/** Le cas commun d'une application à clé, face à son faux éditeur. */
function casCommun(c: CasLot): () => Promise<void> {
  return async () => {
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
  };
}

describe("le lot du 07.12.2026 : Brevo, MailerLite, Klaviyo, Close, folk, Clockify, DeepL", () => {
  for (const c of LOT) it(titreCommun(c), casCommun(c));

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

  it("DeepL : le plan lu dans la clé (26.8) choisit l'hôte ; un plan envoyé ne compte pas", async () => {
    // Une clé gratuite annoncée payante : déduite gratuite, vérifiée chez api-free.deepl.com.
    const { jeton } = await inscrire("cle-lot-deepl-plan@exemple.fr");
    const r = await appel("/applications/cle", jeton, { application: "deepl", cle: { ...DEEPL, type: "paid" } });
    expect(r.statut).toBe(201);
    expect((await journal()).some((x) => x.hote === "api-free.deepl.com" && x.chemin === "/v2/usage")).toBe(true);
    expect((await journal()).some((x) => x.hote === "api.deepl.com")).toBe(false);
    // Une clé payante, sans plan : vérifiée chez api.deepl.com.
    await viderJournal();
    const { jeton: j2, titulaire: t2 } = await inscrire("cle-lot-deepl-payant@exemple.fr");
    expect((await appel("/applications/cle", j2, { application: "deepl", cle: { key: "0e55a100-0000-4000-8000-000000000002" } })).statut).toBe(201);
    expect((await journal()).some((x) => x.hote === "api.deepl.com" && x.chemin === "/v2/usage")).toBe(true);
    expect((await journal()).some((x) => x.hote === "api-free.deepl.com")).toBe(false);
    const garde = await dans(t2, async (m) => {
      const l = m.sql<{ connexion_c: string }>("SELECT connexion_c FROM serveurs WHERE id = 'k-deepl'")[0];
      return JSON.parse(await m.d(l.connexion_c, "serveurs:connexion")) as { cle: Record<string, string> };
    });
    expect(garde.cle).toEqual({ key: "0e55a100-0000-4000-8000-000000000002", type: "paid" });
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
  // Le service de métadonnées des nuages, l'IPv4 dans l'IPv6, l'adresse nulle, un entier, le nom local à point final :
  // écrits avec et sans « https:// ».
  "https://169.254.169.254",
  "169.254.169.254",
  "https://[::ffff:127.0.0.1]",
  "[::ffff:127.0.0.1]",
  "https://0.0.0.0",
  "0.0.0.0",
  "2130706433",
  "https://localhost.",
  "localhost.",
  "https://clone.megga.ai",
  "https://megga-ai.api-963.workers.dev",
  "boutique.exemple-client.ch",
  `https://${"a".repeat(300)}.ch`,
];

/** Les mêmes, par la porte : l'instance ôte les blancs du début et de la fin de chaque champ (26.8), ce piège-là n'en est plus un. */
const PIEGES_PORTE = PIEGES.filter((p) => p.trim() === p);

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
    offertes: 32,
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
    for (const baseUrl of PIEGES_PORTE) expect((await appel("/applications/cle", jeton, { application: "woocommerce", cle: { ...WOO, baseUrl } })).statut, baseUrl).toBe(400);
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
    "pos.payment.method",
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
    ["odoo_call_method", { method: "action_archive" }],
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
    // Les autres modèles du point de vente se lisent : seul pos.payment.method est refusé.
    for (const model of ["pos.payment", "pos.order"])
      for (const [action, autres] of ACTIONS.slice(0, 2)) {
        await viderJournal();
        const lu = await workerB().executer({ application: "odoo", action, cle: ODOO, arguments: { model, ...autres } });
        expect(lu, `${action} ${model}`).toMatchObject({ erreur: false });
        expect((await horsModeles()).some((x) => x.chemin === "/xmlrpc/2/object" && x.corps.includes(`<string>${model}</string>`)), `${action} ${model}`).toBe(true);
      }
  });
});

// Choix de Julien du 13.12.2026 : un modèle de paiement d'Odoo, donné dans `model`, ne sert qu'à une lecture. Les actions
// parcourues sont celles que le Worker offre (outils) : une nouvelle version de l'intégration est relue d'elle-même. Les noms
// écrits ici sont ceux de la version installée, le minimum attendu.
describe("Odoo : les modèles de paiement se lisent seulement", () => {
  const PAIEMENT = ["payment.transaction", "payment.token", "payment.refund.wizard", "payment.link.wizard", "payment.method"];
  const odoo = (action: string, args: Json) => workerB().executer({ application: "odoo", action, cle: ODOO, arguments: args });
  /** Les actions offertes qui prennent un modèle, en deux parts : les lectures (marquées lecture ou recherche) et les autres. */
  const avecModele = async () => {
    const offertes = (await workerB().outils({ application: "odoo" })).outils.filter((o) => Object.hasOwn((o.schema as Json).properties, "model"));
    return { lectures: offertes.filter((o) => o.annotations?.readOnlyHint === true), autres: offertes.filter((o) => o.annotations?.readOnlyHint !== true) };
  };
  /**
   * Des arguments valides pour chaque champ obligatoire d'une action offerte, tirés de son schéma, et le modèle en dernier :
   * le Worker relit tous les autres champs avant lui. Une méthode est toujours « action_archive », une forme permise
   * (commun/odoo.ts) ; une méthode de lecture est refusée pour tout modèle (« Odoo : domaines, tri, méthodes et valeurs »).
   */
  const argumentsDe = (o: Json, model: unknown): Json => {
    const s = o.schema as Json;
    const r: Json = {};
    for (const k of s.required as string[]) {
      if (k === "model") continue;
      const p = s.properties[k] as Json;
      if (k === "method") r[k] = "action_archive";
      else if (p.enum) r[k] = p.enum[0];
      else if (p.type === "number") r[k] = 1;
      else if (p.type === "boolean") r[k] = false;
      else if (p.type === "array") r[k] = [1];
      else r[k] = /\(JSON text\)$/.test(p.description ?? "") ? '{"name":"essai"}' : "essai";
    }
    return { ...r, model };
  };
  const appelDe = (o: Json, model: unknown) => odoo(o.nom, argumentsDe(o, model));
  const vuParOdoo = async (model: string) => (await horsModeles()).some((x) => x.chemin === "/xmlrpc/2/object" && x.corps.includes(`<string>${model}</string>`));

  it("toute action offerte qui prend un modèle et n'est pas une lecture : refusée, avant tout appel, odoo_call_method compris ; res.partner s'écrit", async () => {
    const { autres } = await avecModele();
    expect(autres.map((o) => o.nom)).toEqual(expect.arrayContaining(["odoo_call_method", "odoo_create_record", "odoo_delete_records", "odoo_post_message", "odoo_update_records"]));
    for (const o of autres)
      for (const model of PAIEMENT) expect(await appelDe(o, model), `${o.nom} ${model}`).toEqual({ texte: "model not allowed", erreur: true });
    expect(await horsModeles()).toEqual([]);
    // Les mêmes arguments sur un modèle ordinaire : relus, partis chez Odoo.
    for (const o of autres) {
      await viderJournal();
      expect(await appelDe(o, "res.partner"), o.nom).not.toEqual({ texte: "model not allowed", erreur: true });
      expect(await vuParOdoo("res.partner"), o.nom).toBe(true);
    }
  });

  it("les lectures d'un modèle de paiement partent chez Odoo et rendent leur résultat", async () => {
    const r = await odoo("odoo_search_records", { model: "payment.transaction" });
    expect(r.erreur).toBe(false);
    expect(r.texte).toContain("PARTENAIRE_ESSAI_ODOO");
    expect(await vuParOdoo("payment.transaction")).toBe(true);
    const { lectures } = await avecModele();
    expect(lectures.map((o) => o.nom)).toEqual(expect.arrayContaining(["odoo_count_records", "odoo_get_model_fields", "odoo_get_records", "odoo_list_record_attachments", "odoo_name_search", "odoo_search_records"]));
    for (const o of lectures)
      for (const model of PAIEMENT) {
        await viderJournal();
        expect(await appelDe(o, model), `${o.nom} ${model}`).toMatchObject({ erreur: false });
        expect(await vuParOdoo(model), `${o.nom} ${model}`).toBe(true);
      }
  });

  it("payment.provider et pos.payment.method : refusés pour toute action offerte qui prend un modèle, lecture comprise", async () => {
    const { lectures, autres } = await avecModele();
    for (const o of [...lectures, ...autres])
      for (const model of ["payment.provider", "pos.payment.method"]) expect(await appelDe(o, model), `${o.nom} ${model}`).toEqual({ texte: "model not allowed", erreur: true });
    expect(await horsModeles()).toEqual([]);
  });

  it("modelePermis : la lecture seule ne vaut que pour les modèles de sa liste ; une application sans elle n'est pas touchée", async () => {
    const odooCle = applicationCle("odoo")!;
    expect(odooCle.modeles?.lectureSeule).toEqual(["payment.*", "account.payment", "account.payment.register", "account.batch.payment"]);
    for (const lecture of [true, false]) {
      for (const model of PAIEMENT) expect(modelePermis(odooCle, model, lecture), `${model} ${lecture}`).toBe(lecture);
      for (const model of ["payment.provider", "pos.payment.method"]) expect(modelePermis(odooCle, model, lecture), `${model} ${lecture}`).toBe(false);
      // Une liste se lit par le début du nom : « payment. » ou « ir. » au milieu d'un nom ne compte pas.
      for (const model of ["res.partner", "pos.payment", "pos.order", "account.payment.term", "account.payment.method", "repair.order"]) expect(modelePermis(odooCle, model, lecture), `${model} ${lecture}`).toBe(true);
      // Les paiements de la comptabilité, en noms exacts : lus, jamais écrits.
      for (const model of ["account.payment", "account.payment.register", "account.batch.payment"]) expect(modelePermis(odooCle, model, lecture), `${model} ${lecture}`).toBe(lecture);
    }
    // Sans lectureSeule : les mêmes refus, et un modèle de paiement s'écrit.
    const sans = { ...odooCle, modeles: { champ: "model", refuses: odooCle.modeles!.refuses } };
    for (const model of PAIEMENT) expect(modelePermis(sans, model, false), model).toBe(true);
    expect(modelePermis(sans, "payment.provider", true)).toBe(false);
    // Sans modeles (WooCommerce) : aucun nom relu.
    expect(applicationCle("woocommerce")!.modeles).toBeUndefined();
    expect(modelePermis(applicationCle("woocommerce")!, "payment.transaction", false)).toBe(true);
  });
});

// Choix de Julien du 13.12.2026 : ce que le modèle de langue envoie à Odoo est relu avant tout appel. Un domaine ne porte
// que sur les champs du modèle lui-même, un tri n'a aucun « . », une méthode est un bouton ou l'une des trois de la liste,
// sans argument, sauf les abonnés d'un suivi (commun/odoo.ts, dans le Worker et dans l'instance) ; les valeurs d'une
// écriture ne visent que des champs connus et des modèles liés permis en écriture, chemins liés compris
// (applications/src/valeurs.ts, dans le Worker, avec les champs que le faux Odoo décrit : test/faux-modeles.js, CHAMPS_ODOO).
describe("Odoo : domaines, tri, méthodes et valeurs relus avant l'appel", () => {
  const odoo = (action: string, args: Json) => workerB().executer({ application: "odoo", action, cle: ODOO, arguments: args });
  /** Le modèle et la méthode de chaque appel reçu par le faux Odoo (execute_kw), dans l'ordre. */
  const appelsOdoo = async () =>
    (await horsModeles())
      .filter((x) => x.chemin === "/xmlrpc/2/object")
      .map((x) => {
        const s = [...x.corps.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => m[1]);
        return `${s[2]} ${s[3]}`;
      });
  const ecritures = async () => (await appelsOdoo()).filter((x) => / (create|write)$/.test(x));
  const DOMAINES = ["odoo_count_records", "odoo_search_records", "odoo_name_search"];
  const ANY = ["any", "ANY", " any ", "Any", "not any", "NOT ANY", "not  any", "not\tany", " Not Any ", "any!", "ANY!", "not any!", " NOT ANY! ", "not  any!"];
  const SOUS_DOMAINE = [["name", "=", "x"]];
  /** Refusés par la règle : une liste ou son texte JSON. */
  const DOMAINES_REFUSES: unknown[] = [
    [["country_id.code", "=", "US"]],
    '[["country_id.code", "=", "US"]]',
    ["|", ["name", "ilike", "a"], ["parent_id.name", "ilike", "b"]],
    [["parent_id.", "=", 1]],
    ...ANY.map((op) => [["child_ids", op, SOUS_DOMAINE]]),
    ...ANY.map((op) => JSON.stringify(["&", ["is_company", "=", true], ["child_ids", op, SOUS_DOMAINE]])),
    [["name", "="]],
    [["name", "=", "x", "y"]],
    [[1, "=", 1]],
    [["name", 1, "x"]],
    [["name", null, "x"]],
    ["?"],
    [42],
    [[["name", "=", "x"]]],
    { name: "x" },
    JSON.stringify(JSON.stringify([["country_id.code", "=", "US"]])),
    42,
    true,
  ];
  const DOMAINES_PERMIS: unknown[] = [
    [],
    null,
    "[]",
    [["is_company", "=", true]],
    '[["is_company", "=", true], ["country_id", "=", 233]]',
    ["|", ["name", "ilike", "essai"], ["email", "ilike", "essai"]],
    [["partner_id", "in", [1, 2]]],
    ["!", ["active", "=", false]],
    [["name", "not ilike", "x"], ["id", "not in", [1]]],
    [["name", "not =ilike", "x%"], ["ref", "=?", false]],
  ];
  const METHODES_REFUSEES: unknown[] = [
    "search_read", "read", "write", "create", "unlink", "copy", "message_post", "sudo", "with_context", "action_create_payments",
    " action_confirm", "action_confirm ", "action_confirm\n", "ACTION_CONFIRM", "Action_confirm", "action_", "button_", "action-confirm", "_action_confirm",
    "action_confirm()", "toggle_active2", "message_subscribe ", "", 42, null,
  ];
  const METHODES_PERMISES = ["action_confirm", "action_archive", "action_unarchive", "button_validate", "message_subscribe", "message_unsubscribe", "toggle_active", "action_set_won_2"];
  /** Les arguments nommés de message_subscribe : refusés, permis. */
  const KWARGS_REFUSES: unknown[] = [
    '{"context": {"active_test": false}}', '{"Context": {}}', '{" context ": {}}', '{"CONTEXT": 1}', { context: {} }, "[1]", "5", '"texte"',
    { partner_ids: [7], context: {} }, { partner_ids: ["7"] }, { partner_ids: [0] }, { partner_ids: [-1] }, { partner_ids: [1.5] }, { partner_ids: 7 },
    { partner_ids: "7" }, { partner_ids: [[7]] }, { partner_ids: [7], channel_ids: [2] }, { vals: { name: "x" } }, '{"partner_ids": [7], "partner_ids ": [1]}',
  ];
  const KWARGS_PERMIS: unknown[] = ['{"partner_ids": [7]}', "{}", null, { partner_ids: [7] }, '{"partner_ids": [7], "subtype_ids": [1, 2]}', { partner_ids: [], subtype_ids: [3] }];
  /** Les arguments nommés d'un bouton et de toggle_active : refusés dès qu'ils ne sont pas vides. */
  const KWARGS_BOUTON_REFUSES: unknown[] = [{ partner_ids: [7] }, '{"partner_ids": [7]}', '{"name": "x"}', { values: { name: "x" } }, { a: null }];
  /** Les arguments positionnels : refusés dès qu'ils ne sont pas vides, pour toute méthode. */
  const ARGS_REFUSES: unknown[] = [[1], "[1]", '[["name"]]', [[]], ["x"], [{ name: "x" }], '"texte"', "5", { a: 1 }, true];
  /** Vides, en texte JSON ou tels quels. */
  const VIDES: unknown[] = [undefined, null, "", "null", "[]", "{}", " {} ", [], {}];

  it("les champs lus : un chemin lié en texte, ou rien ; toute autre forme n'est pas lue", () => {
    const lus = (related: unknown) => champsLus({ returned_none: false, result: { name: { type: "char", relation: false, related } } });
    expect(lus("partner_id.name").get("name")?.lie).toBe("partner_id.name");
    for (const r of [undefined, null, false, ""]) expect(lus(r).get("name")?.lie, String(r)).toBeNull();
    for (const r of [["partner_id", "name"], { a: 1 }, 1, true]) expect(() => lus(r), JSON.stringify(r)).toThrow("champs illisibles");
  });

  it("les règles pures : domaine, tri, méthode et arguments nommés", () => {
    for (const d of DOMAINES_REFUSES) expect(domaineSur(d), JSON.stringify(d)).toBe(false);
    for (const d of [...DOMAINES_PERMIS, "", undefined]) expect(domaineSur(d), JSON.stringify(d)).toBe(true);
    for (const d of ["pas du JSON", '[["name", "="', " "]) expect(domaineSur(d), d).toBe(false);
    for (const t of ["partner_id.name", "name, partner_id.name desc", ".", "id.desc", 5, ["name"], { a: 1 }]) expect(triSur(t), JSON.stringify(t)).toBe(false);
    for (const t of ["create_date desc, id desc", "name", "", null, undefined]) expect(triSur(t), String(t)).toBe(true);
    for (const m of METHODES_REFUSEES) expect(methodeSure(m), JSON.stringify(m)).toBe(false);
    for (const m of METHODES_PERMISES) expect(methodeSure(m), m).toBe(true);
    for (const k of [...KWARGS_REFUSES, "{pas du JSON", " "]) expect(optionsSures(k, "message_subscribe"), JSON.stringify(k)).toBe(false);
    for (const k of [...KWARGS_PERMIS, "", undefined]) expect(optionsSures(k, "message_subscribe"), JSON.stringify(k)).toBe(true);
    // message_unsubscribe : partner_ids seulement ; un bouton, toggle_active ou une méthode inconnue : aucun argument nommé.
    expect(optionsSures({ partner_ids: [7] }, "message_unsubscribe")).toBe(true);
    expect(optionsSures({ partner_ids: [7], subtype_ids: [1] }, "message_unsubscribe")).toBe(false);
    for (const methode of ["action_archive", "button_validate", "toggle_active", "search_read", "__proto__", undefined]) {
      for (const k of [...KWARGS_BOUTON_REFUSES, ...KWARGS_REFUSES]) expect(optionsSures(k, methode), `${methode} ${JSON.stringify(k)}`).toBe(false);
      for (const k of VIDES) expect(optionsSures(k, methode), `${methode} ${JSON.stringify(k)}`).toBe(true);
    }
    for (const a of [...ARGS_REFUSES, "{pas du JSON", " "]) expect(argumentsSurs(a), JSON.stringify(a)).toBe(false);
    for (const a of VIDES) expect(argumentsSurs(a), JSON.stringify(a)).toBe(true);
    // Le premier champ relu refusé d'une action ; rien pour une action ou une application sans liste.
    const app = applicationCle("odoo")!;
    expect(champRefuse(app, "odoo_search_records", { model: "res.partner", domain: "[]", order: "partner_id.name" })).toBe("order");
    expect(champRefuse(app, "odoo_call_method", { model: "res.partner", method: "action_confirm", kwargs: { context: {} } })).toBe("kwargs");
    expect(champRefuse(app, "odoo_call_method", { model: "res.partner", method: "action_confirm" })).toBeUndefined();
    // La méthode se lit avec ses arguments, quel que soit l'ordre des champs.
    expect(champRefuse(app, "odoo_call_method", { model: "res.partner", method: "action_confirm", kwargs: { partner_ids: [7] } })).toBe("kwargs");
    expect(champRefuse(app, "odoo_call_method", { kwargs: { partner_ids: [7] }, model: "res.partner", method: "message_subscribe" })).toBeUndefined();
    expect(champRefuse(app, "odoo_call_method", { model: "res.partner", method: "message_subscribe", args: [[7]] })).toBe("args");
    expect(champRefuse(app, "odoo_call_method", { model: "res.partner", kwargs: { partner_ids: [7] } })).toBe("kwargs");
    expect(champRefuse(app, "odoo_find_partners", { domain: [["a.b", "=", 1]] })).toBeUndefined();
    expect(champRefuse(app, "odoo_create_record", { model: "res.partner", values: { inconnu: 1 } })).toBeUndefined();
    expect(champRefuse(applicationCle("woocommerce")!, "odoo_search_records", { domain: [["a.b", "=", 1]] })).toBeUndefined();
    expect(relusDe(app, "__proto__")).toEqual({});
  });

  it("l'intégration déclare chaque champ relu ; nos descriptions, en cent signes au plus, posées telles quelles par le Worker", async () => {
    const app = applicationCle("odoo")!;
    const offertes = (await workerB().outils({ application: "odoo" })).outils;
    for (const [action, champs] of Object.entries(app.relus!)) {
      const o = offertes.find((x) => x.nom === action);
      expect(o, action).toBeDefined();
      for (const k of Object.keys(champs)) expect(Object.hasOwn((o!.schema as Json).properties, k), `${action} ${k}`).toBe(true);
    }
    // Chaque description de chaque application tient en cent signes : l'instance n'en garde pas plus.
    for (const a of APPLICATIONS_CLE)
      for (const [action, champs] of Object.entries(a.descriptions ?? {}))
        for (const [k, d] of Object.entries(champs)) expect(d.length, `${a.id} ${action} ${k}`).toBeLessThanOrEqual(100);
    for (const [action, champs] of Object.entries(app.descriptions!))
      for (const [k, d] of Object.entries(champs)) {
        const o = offertes.find((x) => x.nom === action);
        expect((o!.schema as Json).properties[k].description, `${action} ${k}`).toBe(d);
      }
    for (const action of DOMAINES) {
      const d = descriptionDe(app, action, "domain")!;
      expect(d).toContain('no "." or any');
      expect(d).toContain('"in"');
    }
    expect(descriptionDe(app, "odoo_call_method", "method")).toContain("action_* or button_*, message_subscribe, message_unsubscribe or toggle_active");
    expect(descriptionDe(app, "odoo_call_method", "args")).toBe("Leave empty.");
    expect(descriptionDe(app, "odoo_call_method", "kwargs")).toContain("partner_ids");
    // Aucune description d'odoo_call_method ne cite une méthode refusée.
    const appel = (offertes.find((x) => x.nom === "odoo_call_method")!.schema as Json).properties as Record<string, Json>;
    for (const [k, p] of Object.entries(appel)) expect(String(p.description ?? ""), k).not.toContain("default_get");
    expect(descriptionDe(app, "odoo_search_records", "order")).toBeUndefined();
    expect(descriptionDe(app, "__proto__", "domain")).toBeUndefined();
  });

  it("un domaine refusé : refusé dans les trois actions, avant tout appel à Odoo ; un domaine permis part", async () => {
    for (const action of DOMAINES) {
      for (const domain of DOMAINES_REFUSES) expect(await odoo(action, { model: "res.partner", domain }), `${action} ${JSON.stringify(domain)}`).toEqual({ texte: "domain not allowed", erreur: true });
      for (const domain of ["pas du JSON", '[["name", "="']) expect(await odoo(action, { model: "res.partner", domain }), `${action} ${domain}`).toEqual({ texte: "champ domain : JSON illisible", erreur: true });
    }
    expect(await horsModeles()).toEqual([]);
    const methode: Record<string, string> = { odoo_count_records: "search_count", odoo_search_records: "search_read", odoo_name_search: "name_search" };
    for (const action of DOMAINES)
      for (const domain of DOMAINES_PERMIS) {
        await viderJournal();
        expect(await odoo(action, { model: "res.partner", domain }), `${action} ${JSON.stringify(domain)}`).toMatchObject({ erreur: false });
        expect(await appelsOdoo(), `${action} ${JSON.stringify(domain)}`).toContain(`res.partner ${methode[action]}`);
      }
    // La condition partie telle quelle, sans rien de plus.
    await viderJournal();
    await odoo("odoo_search_records", { model: "res.partner", domain: '[["partner_id", "in", [1, 2]]]' });
    expect((await horsModeles()).some((x) => x.corps.includes("<string>partner_id</string>") && x.corps.includes("<string>in</string>"))).toBe(true);
  });

  it("un tri avec « . » : refusé avant tout appel ; un tri sur les champs du modèle part", async () => {
    for (const order of ["partner_id.name", "name, partner_id.name desc", "id.desc", "name desc.", 5])
      expect(await odoo("odoo_search_records", { model: "res.partner", order }), String(order)).toEqual({ texte: "order not allowed", erreur: true });
    // « . » seul, blancs ôtés : refusé plus tôt, par la règle commune à tout champ.
    for (const order of [".", " . "]) expect(await odoo("odoo_search_records", { model: "res.partner", order }), order).toEqual({ texte: "champ order : valeur invalide", erreur: true });
    expect(await horsModeles()).toEqual([]);
    for (const order of ["create_date desc, id desc", "name", ""]) {
      await viderJournal();
      expect(await odoo("odoo_search_records", { model: "res.partner", order }), order).toMatchObject({ erreur: false });
      expect(await appelsOdoo()).toContain("res.partner search_read");
    }
    await viderJournal();
    await odoo("odoo_search_records", { model: "res.partner", order: "create_date desc, id desc" });
    expect((await horsModeles()).some((x) => x.corps.includes("<string>create_date desc, id desc</string>"))).toBe(true);
  });

  it("odoo_call_method : une méthode hors des formes permises, un bouton avec des arguments, un abonnement avec d'autres arguments que les abonnés, refusés avant tout appel ; un bouton sans argument et un abonnement partent", async () => {
    for (const method of METHODES_REFUSEES)
      expect(await odoo("odoo_call_method", { model: "res.partner", method, ids: [1] }), JSON.stringify(method)).toEqual({ texte: "method not allowed", erreur: true });
    for (const kwargs of KWARGS_REFUSES)
      expect(await odoo("odoo_call_method", { model: "res.partner", method: "message_subscribe", ids: [1], kwargs }), JSON.stringify(kwargs)).toEqual({ texte: "kwargs not allowed", erreur: true });
    expect(await odoo("odoo_call_method", { model: "res.partner", method: "message_unsubscribe", ids: [1], kwargs: { partner_ids: [7], subtype_ids: [1] } })).toEqual({ texte: "kwargs not allowed", erreur: true });
    for (const method of ["action_archive", "button_validate", "toggle_active"]) {
      for (const kwargs of KWARGS_BOUTON_REFUSES)
        expect(await odoo("odoo_call_method", { model: "res.partner", method, ids: [1], kwargs }), `${method} ${JSON.stringify(kwargs)}`).toEqual({ texte: "kwargs not allowed", erreur: true });
      for (const args of ARGS_REFUSES)
        expect(await odoo("odoo_call_method", { model: "res.partner", method, ids: [1], args }), `${method} ${JSON.stringify(args)}`).toEqual({ texte: "args not allowed", erreur: true });
    }
    for (const args of ARGS_REFUSES)
      expect(await odoo("odoo_call_method", { model: "res.partner", method: "message_subscribe", ids: [1], args, kwargs: { partner_ids: [7] } }), JSON.stringify(args)).toEqual({ texte: "args not allowed", erreur: true });
    expect(await horsModeles()).toEqual([]);
    // Vides, ils partent : rien de plus que les identifiants.
    for (const [args, kwargs] of [[null, null], ["[]", "{}"], [[], {}], ["null", "null"]]) {
      await viderJournal();
      expect(await odoo("odoo_call_method", { model: "res.partner", method: "action_archive", ids: [1], args, kwargs }), JSON.stringify([args, kwargs])).toMatchObject({ erreur: false });
      expect(await appelsOdoo()).toEqual(["res.partner action_archive"]);
    }
    for (const method of METHODES_PERMISES) {
      await viderJournal();
      expect(await odoo("odoo_call_method", { model: "res.partner", method, ids: [1] }), method).toMatchObject({ erreur: false });
      expect(await appelsOdoo(), method).toEqual([`res.partner ${method}`]);
    }
    for (const kwargs of KWARGS_PERMIS) {
      await viderJournal();
      expect(await odoo("odoo_call_method", { model: "res.partner", method: "message_subscribe", ids: [1], kwargs }), JSON.stringify(kwargs)).toMatchObject({ erreur: false });
      expect(await appelsOdoo()).toEqual(["res.partner message_subscribe"]);
    }
    await viderJournal();
    expect(await odoo("odoo_call_method", { model: "res.partner", method: "message_unsubscribe", ids: [1], kwargs: '{"partner_ids": [7]}' })).toMatchObject({ erreur: false });
    expect(await appelsOdoo()).toEqual(["res.partner message_unsubscribe"]);
  });

  const LIGNES_PERMISES = {
    name: "Devis",
    note: "<p>Merci</p>",
    partner_id: 7,
    order_line: [
      [0, 0, { name: "Bureau", product_id: 3, product_uom_qty: 2, tax_id: [[6, 0, [1, 2]]] }],
      [0, false, { name: "Chaise", product_id: false }],
    ],
    tag_ids: [[6, 0, [1, 2]], [4, 3], [3, 4]],
  };

  it("les valeurs d'une écriture : des champs connus, un many2one à un identifiant, des lignes en commandes d'Odoo vers un modèle permis ; elles partent, chaque modèle lu une fois", async () => {
    const values = JSON.stringify(LIGNES_PERMISES);
    expect(await odoo("odoo_create_record", { model: "sale.order", values }), values).toMatchObject({ erreur: false });
    const appels = await appelsOdoo();
    expect(appels.filter((x) => x === "sale.order fields_get")).toHaveLength(1);
    expect(appels.filter((x) => x === "sale.order.line fields_get")).toHaveLength(1);
    // Lus avant l'écriture, qui part une seule fois.
    expect(appels.indexOf("sale.order create")).toBeGreaterThan(appels.lastIndexOf("sale.order.line fields_get"));
    expect(await ecritures()).toEqual(["sale.order create"]);
    // Une modification : lignes modifiées, supprimées, détachées, vidées ; un many2one vidé.
    await viderJournal();
    const modif = { partner_id: false, order_line: [[1, 5, { product_uom_qty: 3 }], [2, 6], [3, 7, 0], [4, 8, false], [5], [5, 0, 0]], tag_ids: false };
    expect(await odoo("odoo_update_records", { model: "sale.order", ids: [1], values: JSON.stringify(modif) })).toMatchObject({ erreur: false });
    expect(await ecritures()).toEqual(["sale.order write"]);
    // Les lignes dans les lignes, jusqu'à la profondeur permise.
    const lignes = (n: number): Json => (n === 0 ? { name: "fin" } : { name: `niveau ${n}`, x_sous_lignes: [[0, 0, lignes(n - 1)]] });
    await viderJournal();
    expect(await odoo("odoo_create_record", { model: "sale.order", values: JSON.stringify({ order_line: [[0, 0, lignes(PROFONDEUR_VALEURS - 1)]] }) })).toMatchObject({ erreur: false });
    expect((await appelsOdoo()).filter((x) => x === "sale.order.line fields_get")).toHaveLength(1);
    expect(await ecritures()).toEqual(["sale.order create"]);
    // Plus profond : refusé, rien n'est écrit.
    await viderJournal();
    expect(await odoo("odoo_create_record", { model: "sale.order", values: JSON.stringify({ order_line: [[0, 0, lignes(PROFONDEUR_VALEURS)]] }) })).toEqual({
      texte: "values not allowed: lines too deep",
      erreur: true,
    });
    expect(await ecritures()).toEqual([]);
  });

  it("les valeurs refusées avant toute écriture : un champ inconnu, une relation refusée ou en lecture seule, un many2one qui n'est pas un identifiant, une commande malformée, un type refusé", async () => {
    const cas: [Json, string][] = [
      [{ inconnu: 1 }, "unknown field inconnu"],
      [{ name: "Devis", order_line: [[0, 0, { inconnu: 1 }]] }, "unknown field order_line[0].inconnu"],
      [{ order_line: [[0, 0, { name: "a" }], [1, 5, { x_sous_lignes: [[0, 0, { inconnu: 1 }]] }]] }, "unknown field order_line[1].x_sous_lignes[0].inconnu"],
      [{ message_main_attachment_id: 5 }, "field message_main_attachment_id not allowed"],
      [{ message_main_attachment_id: false }, "field message_main_attachment_id not allowed"],
      [{ transaction_ids: [[4, 1]] }, "field transaction_ids not allowed"],
      [{ transaction_ids: [] }, "field transaction_ids not allowed"],
      [{ transaction_ids: false }, "field transaction_ids not allowed"],
      [{ x_proprietes: [] }, "field x_proprietes not allowed"],
      [{ x_proprietes: false }, "field x_proprietes not allowed"],
      [{ x_reference: "res.partner,1" }, "field x_reference not allowed"],
      [{ x_nouveau: "a" }, "field x_nouveau not allowed"],
      [{ partner_id: { name: "Nouveau" } }, "field partner_id takes a record ID"],
      [{ partner_id: "7" }, "field partner_id takes a record ID"],
      [{ partner_id: [7, "Ada"] }, "field partner_id takes a record ID"],
      [{ partner_id: 1.5 }, "field partner_id takes a record ID"],
      [{ partner_id: -1 }, "field partner_id takes a record ID"],
      [{ partner_id: 0 }, "field partner_id takes a record ID"],
      [{ partner_id: true }, "field partner_id takes a record ID"],
      [{ order_line: [[0, 0, { order_id: { name: "x" } }]] }, "field order_line[0].order_id takes a record ID"],
      [{ order_line: { name: "x" } }, "field order_line takes Odoo commands"],
      [{ order_line: "[[0, 0, {}]]" }, "field order_line takes Odoo commands"],
      [{ order_line: 5 }, "field order_line takes Odoo commands"],
      [{ tag_ids: [1, 2] }, "field tag_ids[0] is not an Odoo command"],
      [{ order_line: [{ name: "x" }] }, "field order_line[0] is not an Odoo command"],
      [{ order_line: [[]] }, "field order_line[0] is not an Odoo command"],
      [{ order_line: [[7, 0, {}]] }, "field order_line[0] is not an Odoo command"],
      [{ order_line: [[-1, 0, {}]] }, "field order_line[0] is not an Odoo command"],
      [{ order_line: [["0", 0, {}]] }, "field order_line[0] is not an Odoo command"],
      [{ order_line: [[0, 0]] }, "field order_line[0] is not an Odoo command"],
      [{ order_line: [[0, 0, {}, 1]] }, "field order_line[0] is not an Odoo command"],
      [{ order_line: [[0, "virtuel", {}]] }, "field order_line[0] is not an Odoo command"],
      [{ order_line: [[0, 0, [1]]] }, "field order_line[0] is not an Odoo command"],
      [{ order_line: [[1, 0, {}]] }, "field order_line[0] is not an Odoo command"],
      [{ order_line: [[1, "5", {}]] }, "field order_line[0] is not an Odoo command"],
      [{ order_line: [[2]] }, "field order_line[0] is not an Odoo command"],
      [{ order_line: [[3, 7, 1]] }, "field order_line[0] is not an Odoo command"],
      [{ order_line: [[4, "x"]] }, "field order_line[0] is not an Odoo command"],
      [{ order_line: [[5, 1]] }, "field order_line[0] is not an Odoo command"],
      [{ order_line: [[5, 0, 1]] }, "field order_line[0] is not an Odoo command"],
      [{ tag_ids: [[6, 0, [1, "2"]]] }, "field tag_ids[0] is not an Odoo command"],
      [{ tag_ids: [[6, 0, 3]] }, "field tag_ids[0] is not an Odoo command"],
      [{ tag_ids: [[6, 0]] }, "field tag_ids[0] is not an Odoo command"],
    ];
    for (const [values, raison] of cas)
      for (const action of ["odoo_create_record", "odoo_update_records"])
        expect(await odoo(action, { model: "sale.order", ids: action === "odoo_update_records" ? [1] : undefined, values: JSON.stringify(values) }), `${action} ${JSON.stringify(values)}`).toEqual({
          texte: `values not allowed: ${raison}`,
          erreur: true,
        });
    for (const values of ["[1]", "5"]) expect(await odoo("odoo_create_record", { model: "sale.order", values }), values).toEqual({ texte: "values not allowed: a JSON object is expected", erreur: true });
    // Un texte JSON qui ne contient qu'un texte : refusé plus tôt, par la règle des noms de champs.
    expect(await odoo("odoo_create_record", { model: "sale.order", values: '"texte"' })).toEqual({ texte: "values not allowed", erreur: true });
    // Une clé que tout objet hérite : un champ inconnu comme un autre.
    for (const k of ["__proto__", "constructor", "toString", "hasOwnProperty"])
      expect(await odoo("odoo_create_record", { model: "sale.order", values: `{"${k}": {"name": "x"}}` }), k).toEqual({ texte: `values not allowed: unknown field ${k}`, erreur: true });
    // Rien n'a été écrit : seulement les champs lus.
    expect(await ecritures()).toEqual([]);
    expect((await appelsOdoo()).every((x) => / fields_get$/.test(x))).toBe(true);
  });

  it("les champs illisibles chez Odoo (une erreur, une réponse d'une autre forme) : l'écriture refusée, rien n'est écrit", async () => {
    const illisible = { texte: "values not checked: model fields not readable", erreur: true };
    expect(await odoo("odoo_create_record", { model: "essai.panne", values: '{"name": "x"}' })).toEqual(illisible);
    expect(await odoo("odoo_update_records", { model: "essai.illisible", ids: [1], values: '{"name": "x"}' })).toEqual(illisible);
    expect(await odoo("odoo_create_record", { model: "sale.order", values: JSON.stringify({ name: "Devis", x_lignes_panne: [[0, 0, { name: "x" }]] }) })).toEqual(illisible);
    expect(await odoo("odoo_update_records", { model: "sale.order", ids: [1], values: JSON.stringify({ x_lignes_illisibles: [[1, 4, { name: "x" }]] }) })).toEqual(illisible);
    expect(await appelsOdoo()).toContain("essai.panne fields_get");
    expect(await appelsOdoo()).toContain("essai.illisible fields_get");
    expect(await ecritures()).toEqual([]);
    // Une ligne sans valeurs à relire ne lit pas le modèle lié : elle part.
    await viderJournal();
    expect(await odoo("odoo_update_records", { model: "sale.order", ids: [1], values: JSON.stringify({ x_lignes_panne: [[4, 3]] }) })).toMatchObject({ erreur: false });
    expect(await ecritures()).toEqual(["sale.order write"]);
  });

  it("un champ lié : suivi jusqu'au champ qu'il écrit ; refusé avant toute écriture si un modèle traversé est refusé ; vers des modèles permis, il part", async () => {
    // Les champs se lisent par fields_get, avec leur type, leur relation et leur chemin lié, sans autre argument.
    await odoo("odoo_create_record", { model: "essai.delegue", values: '{"name": "a"}' });
    const lecture = (await horsModeles()).find((x) => x.chemin === "/xmlrpc/2/object" && x.corps.includes("<string>fields_get</string>"))!;
    const serre = lecture.corps.replace(/>\s+</g, "><");
    expect(serre).toMatch(/<string>essai\.delegue<\/string><\/value><\/param><param><value><string>fields_get<\/string><\/value><\/param><param><value><array><data\s*\/?>(<\/data>)?<\/array><\/value><\/param><param><value><struct><member><name>attributes<\/name>/);
    expect([...serre.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => m[1]).slice(4)).toEqual(["type", "relation", "related"]);
    const cas: [string, Json, string][] = [
      ["essai.delegue", { titre: "x" }, "field titre not allowed"],
      ["essai.delegue", { name: "a", titre: false }, "field titre not allowed"],
      ["essai.petit", { titre: "x" }, "field titre not allowed"],
      ["essai.delegue", { piece_id: 5 }, "field piece_id not allowed: write on sale.order directly"],
      ["essai.delegue", { x_inconnu: "a" }, "field x_inconnu not allowed"],
      ["essai.delegue", { x_plat: "a" }, "field x_plat not allowed"],
      ["essai.delegue", { x_bout: "a" }, "field x_bout not allowed"],
      ["essai.delegue", { x_points: "a" }, "field x_points not allowed"],
      ["essai.delegue", { x_fin_inconnue: "a" }, "field x_fin_inconnue not allowed"],
      ["essai.delegue", { x_boucle: "a" }, "field x_boucle not allowed"],
      // Un chemin par une commande de vente, depuis un modèle hors du plancher : à écrire sur la commande elle-même.
      ["essai.delegue", { client_id: 7 }, "field client_id not allowed: write on sale.order directly"],
      ["essai.delegue", { lignes_ids: [[0, 0, { name: "x" }]] }, "field lignes_ids not allowed: write on sale.order directly"],
    ];
    await viderJournal();
    for (const [model, values, raison] of cas)
      for (const action of ["odoo_create_record", "odoo_update_records"])
        expect(await odoo(action, { model, ids: action === "odoo_update_records" ? [1] : undefined, values: JSON.stringify(values) }), `${action} ${model} ${JSON.stringify(values)}`).toEqual({
          texte: `values not allowed: ${raison}`,
          erreur: true,
        });
    // Rien n'a été écrit, et un modèle refusé n'a jamais été lu.
    const lus = await appelsOdoo();
    expect(lus.every((x) => / fields_get$/.test(x))).toBe(true);
    expect(lus.filter((x) => /^ir\./.test(x))).toEqual([]);
    // Vers des modèles permis : il part, chaque modèle lu une fois.
    const permises = { name: "a", courriel: "a@exemple.ch", x_ordinaire: "b", x_vide: "c" };
    for (const action of ["odoo_create_record", "odoo_update_records"]) {
      await viderJournal();
      expect(await odoo(action, { model: "essai.delegue", ids: action === "odoo_update_records" ? [1] : undefined, values: JSON.stringify(permises) }), action).toMatchObject({ erreur: false });
      const appels = await appelsOdoo();
      expect(appels.filter((x) => x === "res.partner fields_get"), action).toHaveLength(1);
      expect(await ecritures()).toEqual([`essai.delegue ${action === "odoo_create_record" ? "create" : "write"}`]);
    }
    await viderJournal();
    expect(await odoo("odoo_create_record", { model: "essai.petit", values: '{"courriel": "a@exemple.ch"}' })).toMatchObject({ erreur: false });
    expect(await ecritures()).toEqual(["essai.petit create"]);
    expect(SAUTS_LIES).toBe(8);
  });

  it("une écriture hors du plancher ne touche un modèle au plancher que par un many2one ; la même écriture sur le modèle au plancher passe la relecture", async () => {
    const COMMANDES: Json[] = [[0, 0, { name: "x" }], [1, 5, { name: "x" }], [2, 5], [4, 5], [6, 0, [5]], [3, 5], [5]];
    const cas: [Json, string][] = [
      ...COMMANDES.flatMap((c): [Json, string][] => [
        [{ invoice_ids: [c] }, "field invoice_ids not allowed: write on account.move directly"],
        [{ sale_order_ids: [c] }, "field sale_order_ids not allowed: write on sale.order directly"],
        [{ x_factures_ids: [c] }, "field x_factures_ids not allowed: write on account.move directly"],
      ]),
      [{ invoice_ids: false }, "field invoice_ids not allowed: write on account.move directly"],
      [{ x_factures_ids: [] }, "field x_factures_ids not allowed: write on account.move directly"],
      [{ x_nom_commande: "x" }, "field x_nom_commande not allowed: write on sale.order directly"],
      [{ x_client_commande: "x" }, "field x_client_commande not allowed: write on sale.order directly"],
      [{ x_lignes_commande: [[0, 0, { name: "x" }]] }, "field x_lignes_commande not allowed: write on sale.order directly"],
      // Dans les lignes d'un modèle hors du plancher : la même règle.
      [{ child_ids: [[0, 0, { name: "y", sale_order_ids: [[4, 5]] }]] }, "field child_ids[0].sale_order_ids not allowed: write on sale.order directly"],
    ];
    for (const [values, raison] of cas)
      for (const action of ["odoo_create_record", "odoo_update_records"])
        expect(await odoo(action, { model: "res.partner", ids: action === "odoo_update_records" ? [1] : undefined, values: JSON.stringify(values) }), `${action} ${JSON.stringify(values)}`).toEqual({
          texte: `values not allowed: ${raison}`,
          erreur: true,
        });
    // Rien n'est parti chez Odoo qu'une lecture des champs ; aucune facture, aucune commande lue.
    const lus = await appelsOdoo();
    expect(lus.every((x) => / fields_get$/.test(x))).toBe(true);
    expect(lus.filter((x) => /^(account\.move|sale\.order) /.test(x))).toEqual([]);
    // Un many2one vers une facture ou une commande : il ne fait que pointer, il part.
    for (const values of [{ x_facture_id: 88 }, { x_commande_id: 7, name: "a" }, { x_facture_id: false }]) {
      await viderJournal();
      expect(await odoo("odoo_update_records", { model: "res.partner", ids: [1], values: JSON.stringify(values) }), JSON.stringify(values)).toMatchObject({ erreur: false });
      expect(await ecritures()).toEqual(["res.partner write"]);
    }
    // Les mêmes lignes écrites sur la commande ou la facture elle-même : relues comme avant, elles partent.
    for (const [model, values] of [
      ["sale.order", { order_line: [[0, 0, { name: "x" }], [1, 5, { name: "x" }], [2, 5], [4, 5], [6, 0, [5]]] }],
      ["sale.order", { name: "a", partner_id: 7 }],
      ["account.move", { ref: "a", partner_id: 7 }],
    ] as [string, Json][]) {
      await viderJournal();
      expect(await odoo("odoo_update_records", { model, ids: [1], values: JSON.stringify(values) }), `${model} ${JSON.stringify(values)}`).toMatchObject({ erreur: false });
      expect(await ecritures()).toEqual([`${model} write`]);
    }
  });

  it("les lignes de commande et d'achat, les mouvements de stock, les rapprochements : au plancher ; depuis un contact, seulement par un many2one ; écrits sur eux-mêmes, ils passent la relecture", async () => {
    const cas: [Json, string][] = [
      [{ x_lignes_ids: [[0, 0, { name: "x" }]] }, "field x_lignes_ids not allowed: write on sale.order.line directly"],
      [{ x_lignes_ids: [[4, 5]] }, "field x_lignes_ids not allowed: write on sale.order.line directly"],
      [{ x_lignes_achat_ids: [[6, 0, [5]]] }, "field x_lignes_achat_ids not allowed: write on purchase.order.line directly"],
      [{ x_mouvements_ids: false }, "field x_mouvements_ids not allowed: write on stock.move directly"],
      [{ x_rapprochements_ids: [[4, 5]] }, "field x_rapprochements_ids not allowed: write on account.partial.reconcile directly"],
    ];
    for (const [values, raison] of cas)
      for (const action of ["odoo_create_record", "odoo_update_records"])
        expect(await odoo(action, { model: "res.partner", ids: action === "odoo_update_records" ? [1] : undefined, values: JSON.stringify(values) }), `${action} ${JSON.stringify(values)}`).toEqual({
          texte: `values not allowed: ${raison}`,
          erreur: true,
        });
    expect(await ecritures()).toEqual([]);
    // Un many2one vers une ligne : il pointe, il part.
    await viderJournal();
    expect(await odoo("odoo_update_records", { model: "res.partner", ids: [1], values: '{"x_ligne_id": 5}' })).toMatchObject({ erreur: false });
    expect(await ecritures()).toEqual(["res.partner write"]);
    // Les réglages comptables (taxes, journaux) : un many2many depuis un contact les lie, les détache, les vide ou les
    // remplace ; il n'y crée ni n'y modifie rien. Un one2many vers eux reste refusé.
    for (const [values, raison] of [
      [{ x_taxes_ids: [[0, 0, { name: "x" }]] }, "field x_taxes_ids[0] not allowed: write on account.tax directly"],
      [{ x_taxes_ids: [[1, 2, { amount: 0 }]] }, "field x_taxes_ids[0] not allowed: write on account.tax directly"],
      [{ x_journaux_ids: [[2, 2]] }, "field x_journaux_ids[0] not allowed: write on account.journal directly"],
      [{ x_comptes_ids: [[4, 2]] }, "field x_comptes_ids not allowed: write on account.account directly"],
    ] as [Json, string][])
      expect(await odoo("odoo_update_records", { model: "res.partner", ids: [1], values: JSON.stringify(values) }), JSON.stringify(values)).toEqual({ texte: `values not allowed: ${raison}`, erreur: true });
    // Les feuilles de temps (account.analytic.line) sont hors du plancher : une ligne se crée, se modifie ou se retire depuis
    // un autre modèle.
    for (const values of [{ x_temps_ids: [[0, 0, { name: "Réunion" }]] }, { x_temps_ids: [[1, 4, { name: "Réunion" }]] }, { x_temps_ids: [[2, 4]] }]) {
      await viderJournal();
      expect(await odoo("odoo_update_records", { model: "res.partner", ids: [1], values: JSON.stringify(values) }), JSON.stringify(values)).toMatchObject({ erreur: false });
      expect(await ecritures()).toEqual(["res.partner write"]);
    }
    for (const values of [{ x_taxes_ids: [[6, 0, [1, 2]]] }, { x_taxes_ids: [[4, 3], [3, 1]] }, { x_journaux_ids: [[5]] }, { x_taxes_ids: false }]) {
      await viderJournal();
      expect(await odoo("odoo_update_records", { model: "res.partner", ids: [1], values: JSON.stringify(values) }), JSON.stringify(values)).toMatchObject({ erreur: false });
      expect(await ecritures()).toEqual(["res.partner write"]);
    }
    // Sur la ligne elle-même, ses taxes et ses sous-lignes passent la relecture.
    for (const action of ["odoo_create_record", "odoo_update_records"]) {
      await viderJournal();
      const values = { name: "Bureau", order_id: 7, tax_id: [[6, 0, [1, 2]]], x_sous_lignes: [[0, 0, { name: "Pied" }]] };
      expect(await odoo(action, { model: "sale.order.line", ids: action === "odoo_update_records" ? [1] : undefined, values: JSON.stringify(values) }), action).toMatchObject({ erreur: false });
      expect(await ecritures()).toEqual([`sale.order.line ${action === "odoo_create_record" ? "create" : "write"}`]);
    }
  });

  it("les participants d'un événement, l'étape d'une tâche ou d'un ticket : écrits sur leur modèle, ils passent la relecture ; depuis un autre modèle, refusés sans écriture", async () => {
    const cas: [string, Json, string][] = [
      // Un many2many vers un événement en fait un participant : refusé quelle que soit sa valeur.
      ...([[0, 0, { name: "Réunion", partner_ids: [[4, 7]] }], [1, 5, { attendee_ids: [[0, 0, { partner_id: 7 }]] }], [0, 0, { name: "Pour soi" }], [4, 5], [6, 0, [5]], [3, 5]] as Json[]).map((c): [string, Json, string] => [
        "res.partner",
        { x_evenements_ids: [c] },
        "field x_evenements_ids not allowed: write on calendar.event directly",
      ]),
      ["res.partner", { x_invites: [[4, 7]] }, "field x_invites not allowed: write on calendar.event directly"],
      ...([[0, 0, { partner_id: 7 }], [1, 5, { state: "accepted" }], [4, 5], [6, 0, [5]], [2, 5], [5]] as Json[]).map((c): [string, Json, string] => [
        "res.partner",
        { x_participants_ids: [c] },
        "field x_participants_ids not allowed: write on calendar.attendee directly",
      ]),
      ["res.partner", { x_participants_ids: false }, "field x_participants_ids not allowed: write on calendar.attendee directly"],
      ["res.partner", { x_taches_ids: [[0, 0, { name: "Relance", stage_id: 3 }]] }, "field x_taches_ids[0].stage_id not allowed: write on project.task directly"],
      ["res.partner", { x_taches_ids: [[1, 5, { stage_id: 3 }]] }, "field x_taches_ids[0].stage_id not allowed: write on project.task directly"],
      ["res.partner", { x_etape_tache: 3 }, "field x_etape_tache not allowed: write on project.task directly"],
      ["res.partner", { x_tickets_ids: [[1, 5, { stage_id: 2 }]] }, "field x_tickets_ids[0].stage_id not allowed: write on helpdesk.ticket directly"],
      // Dans les lignes d'une tâche sans étape : la sous-tâche suit la même règle.
      ["project.task", { name: "Parent", child_ids: [[0, 0, { name: "Enfant", stage_id: 3 }]] }, "field child_ids[0].stage_id not allowed: write on project.task directly"],
    ];
    for (const [model, values, raison] of cas)
      for (const action of ["odoo_create_record", "odoo_update_records"]) {
        await viderJournal();
        expect(await odoo(action, { model, ids: action === "odoo_update_records" ? [1] : undefined, values: JSON.stringify(values) }), `${action} ${JSON.stringify(values)}`).toEqual({
          texte: `values not allowed: ${raison}`,
          erreur: true,
        });
        expect(await ecritures(), `${action} ${JSON.stringify(values)}`).toEqual([]);
      }
    // Le prix de revient d'une variante, écrit depuis son modèle de produit sans y être au plancher : refusé ; écrit avec le
    // prix du modèle, l'écriture est au plancher et part.
    for (const action of ["odoo_create_record", "odoo_update_records"]) {
      await viderJournal();
      expect(await odoo(action, { model: "product.template", ids: action === "odoo_update_records" ? [1] : undefined, values: JSON.stringify({ name: "Bureau", product_variant_ids: [[1, 4, { standard_price: 0.01 }]] }) }), action).toEqual({
        texte: "values not allowed: field product_variant_ids[0].standard_price not allowed: write on product.product directly",
        erreur: true,
      });
      expect(await ecritures()).toEqual([]);
      expect(await odoo(action, { model: "product.template", ids: action === "odoo_update_records" ? [1] : undefined, values: JSON.stringify({ standard_price: 12, product_variant_ids: [[1, 4, { standard_price: 12 }]] }) }), action).toMatchObject({ erreur: false });
    }
    // Un many2one vers un événement, un participant ou une tâche : il pointe, il part.
    for (const values of [{ x_evenement_id: 4 }, { x_participant_id: 5 }, { x_tache_id: 6 }, { x_taches_ids: [[0, 0, { name: "Sans étape" }]] }]) {
      await viderJournal();
      expect(await odoo("odoo_update_records", { model: "res.partner", ids: [1], values: JSON.stringify(values) }), JSON.stringify(values)).toMatchObject({ erreur: false });
      expect(await ecritures()).toEqual(["res.partner write"]);
    }
    // Écrits sur leur modèle, ils passent la relecture : l'instance met l'écriture au plancher.
    for (const [model, values] of [
      ["calendar.event", { name: "Réunion", partner_ids: [[6, 0, [7, 8]]], attendee_ids: [[0, 0, { partner_id: 7 }]] }],
      ["calendar.event", { name: "Pour soi", start: "2026-12-15 09:00:00" }],
      ["calendar.attendee", { state: "accepted" }],
      ["project.task", { name: "Relance", stage_id: 3, child_ids: [[0, 0, { name: "Enfant", stage_id: 3 }]] }],
      ["helpdesk.ticket", { stage_id: 2 }],
    ] as [string, Json][])
      for (const action of ["odoo_create_record", "odoo_update_records"]) {
        await viderJournal();
        expect(await odoo(action, { model, ids: action === "odoo_update_records" ? [1] : undefined, values: JSON.stringify(values) }), `${model} ${action}`).toMatchObject({ erreur: false });
        expect(await ecritures()).toEqual([`${model} ${action === "odoo_create_record" ? "create" : "write"}`]);
      }
  });

  it("une écriture que la liste fermée dit sans preuve : relue avec elle par le Worker, au bout d'un champ lié compris ; un écart avec Odoo est refusé, rien ne part ; au plancher, la même valeur passe les contrôles d'avant", async () => {
    const action = (op: string) => (op === "creation" ? "odoo_create_record" : "odoo_update_records");
    // Les écritures courantes : relues avec les champs d'Odoo, elles partent ; une variante écrit le prix de son modèle par un
    // champ lié.
    const libres: [string, string, Json][] = [
      ["creation", "res.partner", { name: "Ada", country_id: 43, category_id: [[0, 0, { name: "Salon", color: 2 }], [4, 1]] }],
      ["miseAJour", "res.partner", { function: "Directrice", category_id: [[1, 3, { name: "Salon 2027" }], [3, 1]] }],
      ["creation", "crm.lead", { name: "Piste", email_from: "ada@exemple.ch", tag_ids: [[0, 0, { name: "Salon" }]] }],
      ["creation", "product.product", { name: "Bureau", list_price: 130 }],
      ["creation", "account.analytic.line", { name: "Réunion", unit_amount: 1, project_id: 3, task_id: 8 }],
    ];
    for (const [op, model, values] of libres) {
      expect(ecritureLibreOdoo(model, values, op as OperationOdoo), `${model} ${JSON.stringify(values)}`).toBe(true);
      await viderJournal();
      expect(await odoo(action(op), { model, ids: op === "miseAJour" ? [1] : undefined, values: JSON.stringify(values) }), `${model} ${JSON.stringify(values)}`).toMatchObject({ erreur: false });
      expect(await ecritures()).toEqual([`${model} ${op === "creation" ? "create" : "write"}`]);
    }
    // Un écart entre la liste et les champs d'Odoo : un type ou une relation qui ne sont pas ceux de la liste, un champ lié
    // qui écrit un champ hors de la liste, une ligne de même. Refusé, rien n'est écrit.
    const ecarts: [string, string, Json, string][] = [
      ["creation", "helpdesk.tag", { name: "Facturation", color: 3 }, "field color not allowed"],
      ["miseAJour", "helpdesk.tag", { color: 3 }, "field color not allowed"],
      ["creation", "helpdesk.ticket", { name: "Panne", tag_ids: [[0, 0, { name: "x", color: 3 }]] }, "field tag_ids[0].color not allowed"],
      ["miseAJour", "product.product", { description_sale: "Bureau en chêne" }, "field description_sale not allowed"],
    ];
    for (const [op, model, values, raison] of ecarts) {
      expect(ecritureLibreOdoo(model, values, op as OperationOdoo), `${model} ${JSON.stringify(values)}`).toBe(true);
      await viderJournal();
      expect(await odoo(action(op), { model, ids: op === "miseAJour" ? [1] : undefined, values: JSON.stringify(values) }), `${model} ${JSON.stringify(values)}`).toEqual({ texte: `values not allowed: ${raison}`, erreur: true });
      expect(await ecritures()).toEqual([]);
    }
    // Les mêmes champs dans une écriture au plancher (un champ hors de la liste en plus) : la preuve est demandée par
    // l'instance, le Worker les relit avec ses contrôles d'avant, et ils partent.
    for (const [op, model, values] of [
      ["creation", "helpdesk.tag", { name: "Facturation", color: 3, active: true }],
      ["miseAJour", "product.product", { description_sale: "Bureau en chêne", standard_price: 3 }],
      // Hors de la liste depuis le 14.12.2026 : une assignation, le prix de vente d'un produit existant.
      ["creation", "res.partner", { name: "Ada", user_id: 2 }],
      ["miseAJour", "product.product", { list_price: 130 }],
    ] as [string, string, Json][]) {
      expect(ecritureLibreOdoo(model, values, op as OperationOdoo), `${model} ${JSON.stringify(values)}`).toBe(false);
      await viderJournal();
      expect(await odoo(action(op), { model, ids: op === "miseAJour" ? [1] : undefined, values: JSON.stringify(values) }), `${model} ${JSON.stringify(values)}`).toMatchObject({ erreur: false });
      expect(await ecritures()).toEqual([`${model} ${op === "creation" ? "create" : "write"}`]);
    }
  });

  const OPERATEURS_PERMIS = ["=", "!=", "<", "<=", ">", ">=", "=?", "=like", "=ilike", "like", "not like", "ilike", "not ilike", "in", "not in", "not =like", "not =ilike"];
  const OPERATEURS_REFUSES = ["child_of", "parent_of", "<>", "LIKE", "ILIKE", "In", " in", "in ", "not  in", "=  like", "any", "not any", "any!", "==", "", "~"];
  const SECRETS = ["password", "new_password", "passwd", "client_secret", "api_key", "x_apikey", "private_key", "signup_token", "signup_url", "signup_type", "access_token", "oauth_access_token", "google_calendar_rtoken", "Access_Token", "SIGNUP_URL"];
  const NON_SECRETS = ["name", "email", "token_count", "x_signup", "partner_id", "tokens", "sign_up_url"];

  it("les règles pures : opérateurs en liste fermée, champs secrets nulle part, réponses sans secret", () => {
    for (const op of OPERATEURS_PERMIS) expect(domaineSur([["name", op, "x"]]), op).toBe(true);
    for (const op of OPERATEURS_REFUSES) expect(domaineSur([["name", op, "x"]]), op).toBe(false);
    for (const n of SECRETS) expect(champSecret(n), n).toBe(true);
    for (const n of NON_SECRETS) expect(champSecret(n), n).toBe(false);
    for (const n of SECRETS) {
      expect(domaineSur([[n, "=", "x"]]), n).toBe(false);
      expect(triSur(`name, ${n} desc`), n).toBe(false);
      expect(champsDemandesSurs(["name", n]), n).toBe(false);
      expect(champsDemandesSurs(`name,${n}`), n).toBe(false);
      expect(valeursSansSecret({ name: "a", [n]: "x" }), n).toBe(false);
      expect(valeursSansSecret(JSON.stringify({ order_line: [[0, 0, { name: "a", [n]: "x" }]] })), n).toBe(false);
    }
    for (const t of ["name desc, id", "create_date desc", "name   asc"]) expect(triSur(t), t).toBe(true);
    for (const f of [["name", "email"], "name, email", null, "", []]) expect(champsDemandesSurs(f), JSON.stringify(f)).toBe(true);
    for (const f of ['["name", "signup_url"]', [1], { name: 1 }, 5]) expect(champsDemandesSurs(f), JSON.stringify(f)).toBe(false);
    for (const v of [{ name: "a", order_line: [[0, 0, { name: "b" }]] }, '{"name": "a"}', null, ""]) expect(valeursSansSecret(v), JSON.stringify(v)).toBe(true);
    expect(valeursSansSecret("{pas du JSON")).toBe(false);
    const propre = sansChampsSecrets({ id: 1, signup_url: "x", a: [{ access_token: "y", b: "https://o.ch/p?access_token=z&x=1", c: "/p?x=1&amp;token=w#f" }] });
    expect(propre).toEqual({ id: 1, a: [{ b: `https://o.ch/p?access_token=${RETIRE.en}&x=1`, c: `/p?x=1&amp;token=${RETIRE.en}#f` }] });
  });

  it("paiements : account.payment, account.payment.register et account.batch.payment se lisent, ne s'écrivent pas ; account.payment.term s'écrit", async () => {
    for (const model of ["account.payment", "account.payment.register", "account.batch.payment"]) {
      expect(await odoo("odoo_create_record", { model, values: '{"name": "x"}' }), model).toEqual({ texte: "model not allowed", erreur: true });
      expect(await odoo("odoo_update_records", { model, ids: [1], values: '{"name": "x"}' }), model).toEqual({ texte: "model not allowed", erreur: true });
      expect(await odoo("odoo_call_method", { model, method: "action_post", ids: [1] }), model).toEqual({ texte: "model not allowed", erreur: true });
    }
    expect(await horsModeles()).toEqual([]);
    expect(await odoo("odoo_search_records", { model: "account.payment" })).toMatchObject({ erreur: false });
    await viderJournal();
    expect(await odoo("odoo_create_record", { model: "account.payment.term", values: '{"name": "30 jours"}' })).toMatchObject({ erreur: false });
    expect(await ecritures()).toEqual(["account.payment.term create"]);
    // Dans les valeurs : un lien vers un paiement est refusé, vers des conditions de paiement permis.
    expect(await odoo("odoo_create_record", { model: "essai.liens", values: '{"payment_id": 3}' })).toEqual({ texte: "values not allowed: field payment_id not allowed", erreur: true });
    expect(await odoo("odoo_create_record", { model: "essai.liens", values: '{"payment_term_id": 3}' })).toMatchObject({ erreur: false });
  });

  it("modèles jamais écrits : refusés comme cible d'une écriture, lus ; un many2one et les commandes 3 à 6 d'un many2many vers eux permis, 0 à 2 et un one2many refusés", async () => {
    const JAMAIS: string[] = [
      "res.users", "res.users.log", "res.groups", "website", "portal.wizard", "portal.wizard.user", "change.password.wizard", "mail.message", "mail.followers", "mail.activity",
      "mail.notification", "mail.template", "mail.scheduled.message", "sms.sms", "mailing.mailing", "snailmail.letter", "whatsapp.message",
    ];
    for (const model of JAMAIS) {
      expect(await odoo("odoo_update_records", { model, ids: [1], values: '{"name": "x"}' }), model).toEqual({ texte: "model not allowed", erreur: true });
      expect(await odoo("odoo_create_record", { model, values: '{"name": "x"}' }), model).toEqual({ texte: "model not allowed", erreur: true });
      expect(await odoo("odoo_call_method", { model, method: "action_archive", ids: [1] }), model).toEqual({ texte: "model not allowed", erreur: true });
      expect(await odoo("odoo_delete_records", { model, ids: [1] }), model).toEqual({ texte: "model not allowed", erreur: true });
    }
    expect(await horsModeles()).toEqual([]);
    for (const model of ["res.users", "mail.message", "mail.followers", "mail.template", "sms.sms", "mailing.mailing", "snailmail.letter", "whatsapp.message"])
      expect(await odoo("odoo_search_records", { model }), model).toMatchObject({ erreur: false });
    const refuses: [Json, string][] = [
      [{ message_ids: [[4, 2]] }, "field message_ids not allowed"],
      [{ sms_ids: [[0, 0, { body: "x" }]] }, "field sms_ids not allowed"],
      [{ sms_ids: [[4, 2]] }, "field sms_ids not allowed"],
      [{ mail_ids: [[0, 0, { subject: "x" }]] }, "field mail_ids not allowed"],
      [{ mail_ids: false }, "field mail_ids not allowed"],
      [{ mailing_list_ids: [[0, 0, { name: "Clients" }]] }, "field mailing_list_ids[0] not allowed"],
      [{ message_ids: [[0, 0, { body: "x" }]] }, "field message_ids not allowed"],
      [{ message_follower_ids: [[0, 0, { partner_id: 7 }]] }, "field message_follower_ids not allowed"],
      [{ activity_ids: [[0, 0, { summary: "x" }]] }, "field activity_ids[0] not allowed"],
      [{ activity_ids: [[1, 2, { summary: "x" }]] }, "field activity_ids[0] not allowed"],
      [{ group_ids: [[0, 0, { name: "Admins" }]] }, "field group_ids[0] not allowed"],
      [{ group_ids: [[1, 2, { name: "x" }]] }, "field group_ids[0] not allowed"],
      [{ group_ids: [[2, 2]] }, "field group_ids[0] not allowed"],
      [{ group_ids: [[4, 2], [0, 0, { name: "x" }]] }, "field group_ids[1] not allowed"],
      [{ user_ids: [[4, 2]] }, "field user_ids not allowed"],
      [{ user_ids: [[6, 0, [2]]] }, "field user_ids not allowed"],
      [{ user_ids: false }, "field user_ids not allowed"],
      [{ x_nom_utilisateur: "Ada" }, "field x_nom_utilisateur not allowed"],
      [{ x_jeton: "x" }, "field x_jeton not allowed"],
    ];
    for (const [values, raison] of refuses)
      for (const action of ["odoo_create_record", "odoo_update_records"])
        expect(await odoo(action, { model: "essai.liens", ids: action === "odoo_update_records" ? [1] : undefined, values: JSON.stringify(values) }), `${action} ${JSON.stringify(values)}`).toEqual({
          texte: `values not allowed: ${raison}`,
          erreur: true,
        });
    expect(await ecritures()).toEqual([]);
    const permises = { name: "a", user_id: 2, website_id: 1, group_ids: [[6, 0, [1, 2]], [4, 3], [3, 4], [5]], message_id: 9, activity_ids: [[4, 3]], template_id: 4, mailing_list_ids: [[4, 2]] };
    for (const action of ["odoo_create_record", "odoo_update_records"]) {
      await viderJournal();
      expect(await odoo(action, { model: "essai.liens", ids: action === "odoo_update_records" ? [1] : undefined, values: JSON.stringify(permises) }), action).toMatchObject({ erreur: false });
      expect(await ecritures()).toEqual([`essai.liens ${action === "odoo_create_record" ? "create" : "write"}`]);
      expect((await appelsOdoo()).filter((x) => /^(res\.users|res\.groups|website|mail\.|mailing\.) /.test(x))).toEqual([]);
    }
  });

  it("les comptes bancaires des contacts : depuis un contact, seulement par un many2one ; écrits sur eux-mêmes, ils passent la relecture", async () => {
    const COMMANDES: Json[] = [[0, 0, { acc_number: "x" }], [1, 5, { acc_number: "x" }], [2, 5], [3, 5], [4, 5], [5], [6, 0, [5]]];
    const cas: [Json, string][] = [
      ...COMMANDES.flatMap((c): [Json, string][] => [
        [{ bank_ids: [c] }, "field bank_ids not allowed: write on res.partner.bank directly"],
        [{ x_comptes_bancaires_ids: [c] }, "field x_comptes_bancaires_ids not allowed: write on res.partner.bank directly"],
      ]),
      [{ bank_ids: false }, "field bank_ids not allowed: write on res.partner.bank directly"],
      [{ bank_ids: [] }, "field bank_ids not allowed: write on res.partner.bank directly"],
      [{ child_ids: [[0, 0, { name: "y", bank_ids: [[0, 0, { acc_number: "x" }]] }]] }, "field child_ids[0].bank_ids not allowed: write on res.partner.bank directly"],
    ];
    for (const [values, raison] of cas)
      for (const action of ["odoo_create_record", "odoo_update_records"])
        expect(await odoo(action, { model: "res.partner", ids: action === "odoo_update_records" ? [1] : undefined, values: JSON.stringify(values) }), `${action} ${JSON.stringify(values)}`).toEqual({
          texte: `values not allowed: ${raison}`,
          erreur: true,
        });
    // Rien n'est parti chez Odoo qu'une lecture des champs, et aucune de celles d'un compte bancaire.
    const lus = await appelsOdoo();
    expect(lus.every((x) => / fields_get$/.test(x))).toBe(true);
    expect(lus.filter((x) => x.startsWith("res.partner.bank "))).toEqual([]);
    for (const values of [{ x_compte_bancaire_id: 5 }, { x_compte_bancaire_id: false, name: "a" }]) {
      await viderJournal();
      expect(await odoo("odoo_update_records", { model: "res.partner", ids: [1], values: JSON.stringify(values) }), JSON.stringify(values)).toMatchObject({ erreur: false });
      expect(await ecritures()).toEqual(["res.partner write"]);
    }
    for (const action of ["odoo_create_record", "odoo_update_records"]) {
      await viderJournal();
      expect(await odoo(action, { model: "res.partner.bank", ids: action === "odoo_update_records" ? [1] : undefined, values: '{"acc_number": "x", "partner_id": 7}' }), action).toMatchObject({ erreur: false });
      expect(await ecritures()).toEqual([`res.partner.bank ${action === "odoo_create_record" ? "create" : "write"}`]);
    }
  });

  it("les abonnés d'un enregistrement (message_partner_ids) : refusés à l'écriture sur tout modèle, quelle que soit la valeur, dans les lignes et par un champ lié", async () => {
    const cas: [string, Json, string][] = [
      ...[[[4, 7]], [[6, 0, [7]]], [[3, 7]], [[5]], [], false, null, 7, "x"].map((v): [string, Json, string] => ["res.partner", { message_partner_ids: v }, "field message_partner_ids not allowed"]),
      ["res.partner", { name: "a", child_ids: [[0, 0, { name: "b", message_partner_ids: [[4, 7]] }]] }, "field child_ids[0].message_partner_ids not allowed"],
      ["sale.order", { message_partner_ids: [[4, 7]] }, "field message_partner_ids not allowed"],
      ["res.partner.bank", { message_partner_ids: [[4, 7]] }, "field message_partner_ids not allowed"],
      ["essai.liens", { x_abonnes_ids: [[4, 7]] }, "field x_abonnes_ids not allowed"],
    ];
    for (const [model, values, raison] of cas)
      for (const action of ["odoo_create_record", "odoo_update_records"])
        expect(await odoo(action, { model, ids: action === "odoo_update_records" ? [1] : undefined, values: JSON.stringify(values) }), `${action} ${model} ${JSON.stringify(values)}`).toEqual({
          texte: `values not allowed: ${raison}`,
          erreur: true,
        });
    expect(await ecritures()).toEqual([]);
  });

  it("champs secrets : refusés dans les valeurs, le domaine, le tri et les champs demandés ; retirés de toute réponse ; certificate.* et les méthodes d'inscription refusés", async () => {
    for (const values of ['{"password": "x"}', '{"name": "a", "order_line": [[0, 0, {"access_token": "x"}]]}', '{"Signup_Token": "x"}'])
      expect(await odoo("odoo_create_record", { model: "sale.order", values }), values).toEqual({ texte: "values not allowed", erreur: true });
    expect(await odoo("odoo_update_records", { model: "essai.liens", ids: [1], values: '{"password": "x"}' })).toEqual({ texte: "values not allowed", erreur: true });
    expect(await odoo("odoo_search_records", { model: "res.partner", domain: [["signup_token", "!=", false]] })).toEqual({ texte: "domain not allowed", erreur: true });
    expect(await odoo("odoo_count_records", { model: "res.partner", domain: '[["access_token", "=", "x"]]' })).toEqual({ texte: "domain not allowed", erreur: true });
    expect(await odoo("odoo_search_records", { model: "res.partner", order: "access_token desc" })).toEqual({ texte: "order not allowed", erreur: true });
    expect(await odoo("odoo_search_records", { model: "res.partner", fields: ["name", "signup_url"] })).toEqual({ texte: "fields not allowed", erreur: true });
    expect(await odoo("odoo_get_records", { model: "res.partner", ids: [1], fields: ["name", "signup_url"] })).toEqual({ texte: "fields not allowed", erreur: true });
    expect(await odoo("odoo_get_model_fields", { model: "res.partner", field_names: ["password"] })).toEqual({ texte: "field_names not allowed", erreur: true });
    for (const model of ["certificate.key", "certificate.certificate"]) expect(await odoo("odoo_search_records", { model }), model).toEqual({ texte: "model not allowed", erreur: true });
    for (const method of ["action_signup_prepare", "action_reset_password"]) expect(await odoo("odoo_call_method", { model: "res.partner", method, ids: [1] }), method).toEqual({ texte: "method not allowed", erreur: true });
    expect(await horsModeles()).toEqual([]);
    // Une réponse : les clés secrètes retirées à toute profondeur, la valeur d'un paramètre d'adresse secret masquée.
    for (const r of [
      await odoo("odoo_search_records", { model: "essai.secrets" }),
      await odoo("odoo_get_records", { model: "essai.secrets", ids: [7] }),
      await odoo("odoo_call_method", { model: "essai.secrets", method: "action_preview_sale_order", ids: [7] }),
    ]) {
      expect(r.erreur).toBe(false);
      for (const retire of ["jeton-a", "jeton-b", "jeton-c", "jeton-d", "signup_url", '"access_token"']) expect(r.texte).not.toContain(retire);
    }
    expect((await odoo("odoo_search_records", { model: "essai.secrets" })).texte).toContain(`?access_token=${RETIRE.en}&x=1`);
    expect((await odoo("odoo_call_method", { model: "essai.secrets", method: "action_preview_sale_order", ids: [7] })).texte).toContain(`&amp;access_token=${RETIRE.en}#fin`);
  });

  it("odoo_download_attachment n'est pas offerte", async () => {
    expect((await workerB().outils({ application: "odoo" })).outils.map((o) => o.nom)).not.toContain("odoo_download_attachment");
    expect(await message(odoo("odoo_download_attachment", { attachment_id: 1 }))).toBe("outil tiers inconnu");
    expect(await horsModeles()).toEqual([]);
  });

  it("dans l'instance : le modèle, le domaine, le tri, la méthode et ses arguments relus avant toute proposition ; les valeurs, au Worker", async () => {
    const { jeton, titulaire } = await inscrire("odoo-sas-relus@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "odoo", cle: ODOO })).statut).toBe(201);
    const outils = await outilsDe(titulaire, "k-odoo");
    for (const action of [...DOMAINES, "odoo_get_records"]) expect(outils.find((o) => o.nom === action)?.genre, action).toBe("lire");
    // Chaque action qui prend un modèle : lue dans l'instance comme dans le Worker (marquée lecture ou recherche).
    const offertes = (await workerB().outils({ application: "odoo" })).outils.filter((o) => Object.hasOwn((o.schema as Json).properties, "model"));
    for (const o of offertes) expect(outils.find((x) => x.nom === o.nom)?.genre === "lire", o.nom).toBe(o.annotations?.readOnlyHint === true);
    // Nos descriptions, gardées entières par l'instance.
    const app = applicationCle("odoo")!;
    const vue = (action: string, champ: string) => (outils.find((o) => o.nom === action)!.schema as Json).properties[champ].description as string;
    for (const [action, champs] of Object.entries(app.descriptions!)) for (const [k, d] of Object.entries(champs)) expect(vue(action, k), `${action} ${k}`).toBe(d);
    const sas = (action: string, args: Json) => dans(titulaire, async (m) => ecritureDuSas(m, `t_k-odoo__${action}`, args, [])) as Promise<Json>;
    const refus = (champ: string) => ({ refus: "valeur", raison: expect.any(String), champ });
    for (const action of DOMAINES) {
      for (const domain of [...DOMAINES_REFUSES, "pas du JSON"]) expect(await sas(action, { model: "res.partner", domain }), `${action} ${JSON.stringify(domain)}`).toEqual(refus("domain"));
      for (const domain of [...DOMAINES_PERMIS, ""]) expect(await sas(action, { model: "res.partner", domain }), `${action} ${JSON.stringify(domain)}`).toEqual({ args: { model: "res.partner", domain } });
    }
    expect(await sas("odoo_search_records", { model: "res.partner", order: "partner_id.name desc" })).toEqual(refus("order"));
    expect(await sas("odoo_search_records", { model: "res.partner", order: "name desc" })).toEqual({ args: { model: "res.partner", order: "name desc" } });
    for (const method of METHODES_REFUSEES) expect(await sas("odoo_call_method", { model: "res.partner", method }), JSON.stringify(method)).toEqual(refus("method"));
    for (const method of METHODES_PERMISES) expect(await sas("odoo_call_method", { model: "res.partner", method }), method).toEqual({ args: { model: "res.partner", method } });
    for (const kwargs of [...KWARGS_REFUSES, "{pas du JSON"]) expect(await sas("odoo_call_method", { model: "res.partner", method: "message_subscribe", kwargs }), JSON.stringify(kwargs)).toEqual(refus("kwargs"));
    for (const kwargs of KWARGS_PERMIS) expect(await sas("odoo_call_method", { model: "res.partner", method: "message_subscribe", kwargs }), JSON.stringify(kwargs)).toEqual({ args: { model: "res.partner", method: "message_subscribe", kwargs } });
    // Un bouton et toggle_active : ni argument nommé, ni argument positionnel ; vides, ils passent.
    for (const method of ["action_archive", "button_validate", "toggle_active"]) {
      for (const kwargs of KWARGS_BOUTON_REFUSES) expect(await sas("odoo_call_method", { model: "res.partner", method, kwargs }), `${method} ${JSON.stringify(kwargs)}`).toEqual(refus("kwargs"));
      for (const args of [...ARGS_REFUSES, "{pas du JSON"]) expect(await sas("odoo_call_method", { model: "res.partner", method, args }), `${method} ${JSON.stringify(args)}`).toEqual(refus("args"));
      for (const vide of VIDES.filter((v) => v !== undefined))
        expect(await sas("odoo_call_method", { model: "res.partner", method, args: vide, kwargs: vide }), `${method} ${JSON.stringify(vide)}`).toEqual({ args: { model: "res.partner", method, args: vide, kwargs: vide } });
    }
    expect(await sas("odoo_call_method", { model: "res.partner", method: "message_subscribe", args: [[7]], kwargs: { partner_ids: [7] } })).toEqual(refus("args"));
    // Le modèle : refusé pour toute action ; un modèle de paiement se lit, ne s'écrit pas.
    expect(await sas("odoo_search_records", { model: "ir.config_parameter" })).toEqual(refus("model"));
    expect(await sas("odoo_get_records", { model: "res.users.apikeys", ids: [1] })).toEqual(refus("model"));
    expect(await sas("odoo_search_records", { model: "payment.transaction" })).toEqual({ args: { model: "payment.transaction" } });
    expect(await sas("odoo_call_method", { model: "payment.transaction", method: "action_archive" })).toEqual(refus("model"));
    expect(await sas("odoo_create_record", { model: "payment.transaction", values: "{}" })).toEqual(refus("model"));
    // Paiements, modèles jamais écrits, certificats : la même règle que le Worker.
    expect(await sas("odoo_create_record", { model: "account.payment", values: "{}" })).toEqual(refus("model"));
    expect(await sas("odoo_search_records", { model: "account.payment" })).toEqual({ args: { model: "account.payment" } });
    expect(await sas("odoo_update_records", { model: "res.users", ids: [1], values: '{"name": "x"}' })).toEqual(refus("model"));
    expect(await sas("odoo_call_method", { model: "res.users", method: "action_archive" })).toEqual(refus("model"));
    expect(await sas("odoo_search_records", { model: "res.users" })).toEqual({ args: { model: "res.users" } });
    expect(await sas("odoo_search_records", { model: "certificate.key" })).toEqual(refus("model"));
    // Champs secrets et opérateurs.
    expect(await sas("odoo_create_record", { model: "sale.order", values: '{"order_line": [[0, 0, {"access_token": "x"}]]}' })).toEqual(refus("values"));
    expect(await sas("odoo_search_records", { model: "res.partner", domain: [["signup_token", "=", "x"]] })).toEqual(refus("domain"));
    expect(await sas("odoo_search_records", { model: "res.partner", order: "access_token desc" })).toEqual(refus("order"));
    expect(await sas("odoo_search_records", { model: "res.partner", fields: ["name", "signup_url"] })).toEqual(refus("fields"));
    expect(await sas("odoo_get_records", { model: "res.partner", ids: [1], fields: "name,signup_url" })).toEqual(refus("fields"));
    expect(await sas("odoo_call_method", { model: "res.partner", method: "action_signup_prepare" })).toEqual(refus("method"));
    for (const op of ["child_of", "<>", "LIKE"]) expect(await sas("odoo_search_records", { model: "res.partner", domain: [["name", op, "x"]] }), op).toEqual(refus("domain"));
    expect(await sas("odoo_search_records", { model: "res.partner", domain: [["name", "not =ilike", "x"]] })).toEqual({ args: { model: "res.partner", domain: [["name", "not =ilike", "x"]] } });
    // Les valeurs d'une écriture : relues par le Worker seul.
    expect(await sas("odoo_create_record", { model: "sale.order", values: '{"inconnu": 1}' })).toEqual({ args: { model: "sale.order", values: '{"inconnu": 1}' } });
    // Par le chemin réel : un refus, rien n'est proposé, rien ne part ; le modèle lit pourquoi.
    await viderJournal();
    const lecture = await outil(jeton, "t_k-odoo__odoo_search_records", { model: "res.partner", domain: '[["country_id.code", "=", "US"]]' });
    expect(lecture.actions[0]).toMatchObject({ decision: "refuser", raison: "valeur refusée" });
    expect(await auModele()).toContain("has a value this application does not allow. Nothing was sent.");
    const ecriture = await outil(jeton, "t_k-odoo__odoo_call_method", { model: "res.partner", method: "search_read", ids: [1] });
    expect(ecriture.actions[0]).toMatchObject({ decision: "refuser", raison: "valeur refusée" });
    const bouton = await outil(jeton, "t_k-odoo__odoo_call_method", { model: "res.partner", method: "action_archive", ids: [1], kwargs: '{"name": "x"}' });
    expect(bouton.actions[0]).toMatchObject({ decision: "refuser", raison: "valeur refusée" });
    expect(await auModele()).toContain('"kwargs\\" has a value this application does not allow');
    expect((await horsModeles()).filter((x) => x.hote === "odoo.exemple.ch")).toEqual([]);
    expect(await dans(titulaire, async (m) => m.sql<{ n: number }>("SELECT COUNT(*) AS n FROM a_valider")[0].n)).toBe(0);
    // Un domaine permis : la lecture part seule chez Odoo.
    expect((await outil(jeton, "t_k-odoo__odoo_search_records", { model: "res.partner", domain: '[["partner_id", "in", [1, 2]]]' })).actions[0]).toMatchObject({ decision: "lu" });
    expect(await appelsOdoo()).toContain("res.partner search_read");
  });
});

// P1 (13.12.2026) : Pipedrive par le jeton d'API personnel. Six actions écrites ici, face au faux Pipedrive
// (test/faux-modeles.js, fauxPipedrive), qui ne lit le jeton que dans l'en-tête x-api-token. Le bloc P du plan 29
// (17.12.2026) y ajoute neuf lectures : « Pipedrive, les lectures du bloc P », plus bas.
describe("Pipedrive (P1)", () => {
  const PIPEDRIVE = PIPEDRIVE_CAS.cle;
  const JETON = PIPEDRIVE.secret_text;
  const faire = (action: string, args: Json = {}) => worker().executer({ application: "pipedrive", action, cle: PIPEDRIVE, arguments: args });
  const versPipedrive = async () => (await journal()).filter((x) => x.hote === "api.pipedrive.com");
  // Un seul titulaire pour les essais qui passent par le sas : le fichier fait naître 50 titulaires au plus
  // (PLACES_GRATUITES, vitest.config.ts, comptées au mois). Sa naissance est reportée au début de l'horloge : il ne prend
  // pas de place du mois. Un essai peut lui faire perdre sa clé (un 401) : elle est rebranchée au besoin, et l'ordre des
  // essais ne compte pas.
  /** Les deux affaires du faux, telles que list_deals les rend : la liste fermée des champs, l'étape et le tunnel par leur nom. */
  const AFFAIRE_11 = {
    id: 11, title: "Affaire essai", value: 1000, currency: "USD", status: "open", stage_id: 7, stage: "ETAPE_ESSAI_PIPEDRIVE", pipeline_id: 1, pipeline: "TUNNEL_ESSAI_PIPEDRIVE", person_id: 5, org_id: 3,
    expected_close_date: "2027-01-15", update_time: "2026-12-12T09:00:00Z", stage_change_time: "2026-12-10T08:00:00Z",
  };
  const AFFAIRE_12 = { id: 12, title: "Sans étape", value: 0, currency: "EUR", status: "open", stage_id: 99, pipeline_id: 2, pipeline: "Mandats", person_id: null, org_id: null, update_time: null };
  let commun: Promise<{ jeton: string; titulaire: string }> | null = null;
  const horsDesPlaces = async (courriel: string) => {
    const t = await inscrire(courriel);
    await env.ANNUAIRE.prepare("UPDATE titulaires SET cree_le = 0 WHERE id = ?").bind(t.titulaire).run();
    return t;
  };
  const brancher = async () => {
    commun ??= horsDesPlaces("pipedrive-sas@exemple.fr");
    const t = await commun;
    const serveur = await dans(t.titulaire, async (m) => m.sql<{ etat: string; c: string | null }>("SELECT etat, connexion_c AS c FROM serveurs WHERE id = 'k-pipedrive'")[0]);
    if (serveur?.etat !== "actif" || serveur.c === null) expect((await appel("/applications/cle", t.jeton, { application: "pipedrive", cle: PIPEDRIVE })).statut).toBe(201);
    await viderJournal();
    return t;
  };

  it(titreCommun(PIPEDRIVE_CAS), casCommun(PIPEDRIVE_CAS));

  it("Pipedrive, dans les écritures contrôlées sans liste d'actions sans texte, est fermé : aucune autre écriture permise", () => {
    // Point 6 de la note du 13.12.2026 : une application de la table sans liste ne part plus ouverte par absence.
    const pd = applicationCle("pipedrive")!;
    expect(pd.actionsSansTexte).toBeUndefined();
    // P2 : les six écritures du lot, chacune déclarée champ par champ, et les deux de P1.
    for (const nom of ["create_person", "create_activity", "add_note", "create_deal", "update_deal_stage", "update_person", "update_deal_field", "update_person_field"])
      expect(actionPermise(pd, nom, false), nom).toBe(true);
    for (const nom of ["search_persons", "list_deals", "get_deal", "list_notes", "list_activities", "search_open_deals"]) expect(actionPermise(pd, nom, true), nom).toBe(true);
    for (const nom of ["delete_person", "delete_deal", "merge_persons", "update_note", "update_activity"]) expect(actionPermise(pd, nom, false), nom).toBe(false);
    // Une application à clé hors de la table, sans liste : inchangée, toutes ses actions.
    expect(actionPermise(applicationCle("odoo")!, "create", false)).toBe(true);
  });

  it("pipedrive ne prend pas l'identifiant d'un serveur du catalogue", () => {
    expect(CATALOGUE.some((s) => s.id === PIPEDRIVE_CAS.id)).toBe(false);
  });

  it("le jeton part dans x-api-token, jamais dans l'adresse", async () => {
    const r = await faire("list_stages");
    expect(r.erreur).toBe(false);
    expect(r.texte).toContain("ETAPE_ESSAI_PIPEDRIVE");
    const lignes = await versPipedrive();
    expect(lignes.map((x) => `${x.methode} ${x.chemin}`)).toEqual(["GET /api/v2/stages"]);
    for (const x of lignes) {
      expect(`${x.chemin}${x.q}`).not.toContain("api_token");
      expect(`${x.chemin}${x.q}${x.corps}`).not.toContain(JETON);
    }
    // Le jeton dans l'adresse seule, sans l'en-tête : le faux le refuse (401). La lecture réussie prouve donc l'en-tête.
    const nu = await env.FAUX.fetch(`https://api.pipedrive.com/api/v2/stages?api_token=${JETON}`);
    expect(nu.status).toBe(401);
  });

  it("les vingt-trois actions, et rien qui supprime ou fusionne ; le sujet n'annonce que ce qu'elles font", async () => {
    const { outils } = await worker().outils({ application: "pipedrive" });
    // Le lot P2 du plan 29 : six écritures contrôlées et la recherche des affaires ouvertes d'une adresse ; P3, les échéances
    // d'un tunnel (list_deals_due).
    expect(outils.map((o) => o.nom)).toEqual([
      "add_note", "create_activity", "create_deal", "create_person", "get_deal", "get_organization", "get_person", "list_activities", "list_deal_fields", "list_deals", "list_deals_due", "list_notes", "list_person_deals",
      "list_person_fields", "list_pipelines", "list_stages", "search_open_deals", "search_organizations", "search_persons", "update_deal_field", "update_deal_stage", "update_person",
      "update_person_field",
    ]);
    // Le sujet que lit le modèle avant d'ouvrir l'application : rien qu'aucune action ne lit (ni produits, ni fichiers).
    expect(applicationCle("pipedrive")!.sujet).toBe("sales CRM persons, organizations, deals, notes, pipelines and stages, custom fields, tasks");
    for (const o of outils) {
      expect(o.annotations, o.nom).toEqual({ readOnlyHint: !/^(create|add|update)_/.test(o.nom), destructiveHint: false });
      expect(o.description, o.nom).not.toBe("");
    }
    expect(outils.find((o) => o.nom === "create_activity")!.schema).toMatchObject({ required: ["subject", "due_date"], additionalProperties: false });
    expect(outils.find((o) => o.nom === "get_person")!.schema).toMatchObject({ properties: { id: { type: "number" } }, required: ["id"] });
    // Une action hors de la liste, demandée en direct : inconnue.
    for (const action of ["delete_person", "merge_persons", "custom_api_call"]) {
      expect(await faire(action).then(() => "", (e: Error) => e.message)).toBe("outil tiers inconnu");
    }
    expect(await versPipedrive()).toEqual([]);
  });

  it("une lecture part seule, une écriture est proposée", async () => {
    const { jeton, titulaire } = await brancher();
    const genres = Object.fromEntries((await outilsDe(titulaire, "k-pipedrive")).map((o) => [o.nom, o.genre]));
    const ecrit = (n: string) => /^(create|add|update)_/.test(n);
    for (const nom of Object.keys(genres).filter((n) => !ecrit(n))) expect(genres[nom], nom).toBe("lire");
    expect(Object.keys(genres).filter((n) => !ecrit(n))).toHaveLength(15);
    expect(Object.keys(genres).filter(ecrit)).toHaveLength(8);
    for (const nom of Object.keys(genres).filter(ecrit)) expect(genres[nom], nom).not.toBe("lire");
    expect((await outil(jeton, "t_k-pipedrive__list_deals", {})).actions[0]).toMatchObject({ decision: "lu" });
    const texte = await auModele();
    expect(texte).toContain("ETAPE_ESSAI_PIPEDRIVE");
    expect(texte).not.toContain(JETON);
    await viderJournal();
    expect((await outil(jeton, "t_k-pipedrive__create_person", { email: "ada@exemple.fr" })).actions[0]).toMatchObject({ decision: "proposer" });
    expect((await outil(jeton, "t_k-pipedrive__create_activity", { subject: "Rappeler Ada", due_date: "2026-12-20" })).actions[0]).toMatchObject({ decision: "proposer" });
    expect(await versPipedrive()).toEqual([]);
  });

  it("list_deals : le nom de l'étape joint, l'étape inconnue laissée, aucun champ personnalisé", async () => {
    const r = await faire("list_deals");
    expect(r.erreur).toBe(false);
    // Un objet, jamais un tableau (I4 de la relecture du 17.12.2026) : une coupe exige un objet.
    const { items: affaires, has_more } = JSON.parse(r.texte) as { items: Json[]; has_more: boolean };
    expect(has_more).toBe(false);
    expect(affaires).toEqual([AFFAIRE_11, AFFAIRE_12]);
    expect(r.texte).toContain('"stage":"ETAPE_ESSAI_PIPEDRIVE"');
    expect(Object.hasOwn(affaires[1], "stage")).toBe(false);
    // Aucun champ personnalisé, ni sa clé ni sa valeur : ils ne sortent que de get_deal, sous leur nom.
    expect(r.texte).not.toMatch(/[a-f0-9]{40}|custom_fields|Villa|Lutry/);
    // Trois requêtes, pas plus, dans un ordre quelconque : les affaires ouvertes, les plus récentes d'abord ; les étapes et
    // les tunnels, 500 au plus (le maximum de Pipedrive, 100 sans limite).
    expect((await versPipedrive()).map((x) => `${x.methode} ${x.chemin}${x.q}`).sort()).toEqual([
      "GET /api/v2/deals?status=open&limit=25&sort_by=update_time&sort_direction=desc", "GET /api/v2/pipelines?limit=500", "GET /api/v2/stages?limit=500",
    ]);
  });

  it("list_deals : les affaires et les étapes demandées en même temps", async () => {
    // Le faux ne rend les affaires qu'une fois les étapes demandées : deux lectures à la suite échouent (503).
    await regler({ pdEnsemble: true });
    const r = await faire("list_deals");
    expect(r.erreur, r.texte).toBe(false);
    expect(r.texte).toContain('"stage":"ETAPE_ESSAI_PIPEDRIVE"');
  });

  it("list_deals : les étapes en panne ou illisibles, les affaires rendues sans nom d'étape", async () => {
    for (const d of [{ pdEtapesPanne: true }, { pdIllisible: ["/api/v2/stages"] }]) {
      await regler({ defaut: true });
      await regler(d);
      const r = await faire("list_deals");
      expect(r.erreur, JSON.stringify(d)).toBe(false);
      const { stage: _, ...sansEtape } = AFFAIRE_11;
      expect(JSON.parse(r.texte), JSON.stringify(d)).toEqual({ items: [sansEtape, AFFAIRE_12], has_more: false });
    }
  });

  it("list_deals : la limite du compte atteinte sur les étapes seules est dite au modèle, jamais avalée", async () => {
    // Point 9 de la note du 13.12.2026 : les affaires rendues sans nom d'étape cacheraient la limite ; le modèle doit la savoir.
    await regler({ pdEtapesLimite: true });
    const r = await faire("list_deals");
    expect(r).toEqual({ texte: "Pipedrive rate limit reached. Do not retry Pipedrive in this task: the limit is shared by the whole Pipedrive account, and repeated calls get blocked.", erreur: true });
  });

  it("une lecture dont la réponse 2xx n'est pas du JSON : une erreur, jamais une liste vide ; une écriture acceptée reste faite", async () => {
    await regler({ pdIllisible: ["/api/v2/deals", "/api/v2/stages", "/api/v2/persons/search", "/api/v2/persons/5", "/api/v2/activities"] });
    const illisible = { texte: "Pipedrive returned a response that is not JSON", erreur: true };
    expect(await faire("list_deals")).toEqual(illisible);
    expect(await faire("list_stages")).toEqual(illisible);
    expect(await faire("search_persons", { email: "ada@exemple.fr" })).toEqual(illisible);
    expect(await faire("get_person", { id: 5 })).toEqual(illisible);
    // L'écriture est partie et acceptée : faite, même si sa réponse ne se lit pas (comme le moteur, executer).
    expect((await faire("create_activity", { subject: "Rappeler Ada", due_date: "2026-12-20" })).erreur).toBe(false);
  });

  it("search_persons : l'adresse exacte, la personne réduite à son nom, ses adresses, son organisation", async () => {
    const r = await faire("search_persons", { email: "ada@exemple.fr" });
    expect(JSON.parse(r.texte)).toEqual({ items: [{ id: 5, name: "Ada Essai", emails: ["ada@exemple.fr"], organization: "Essai SA" }], has_more: false });
    expect(r.texte).not.toMatch(/champ perso|Note libre|\+4121/);
    expect((await versPipedrive()).map((x) => `${x.methode} ${x.chemin}${x.q}`)).toEqual(["GET /api/v2/persons/search?term=ada%40exemple.fr&fields=email&exact_match=true&limit=5"]);
    expect(JSON.parse((await faire("search_persons", { email: "inconnue@exemple.fr" })).texte)).toEqual({ items: [], has_more: false });
    // Sans adresse : refusé avant tout appel.
    await viderJournal();
    expect(await faire("search_persons", { email: " " })).toEqual({ texte: "email is required", erreur: true });
    expect(await versPipedrive()).toEqual([]);
  });

  it("get_person : un identifiant entier seulement, la personne sans ses champs personnalisés", async () => {
    for (const id of ["../deals", "5/../../v1/users", "5?x=1", "abc", 1.5, -5]) {
      const r = await faire("get_person", { id });
      expect(r.erreur, String(id)).toBe(true);
    }
    expect(await versPipedrive()).toEqual([]);
    const r = await faire("get_person", { id: 5 });
    expect(JSON.parse(r.texte)).toEqual({ id: 5, name: "Ada Essai", first_name: "Ada", last_name: "Essai", emails: [{ value: "ada@exemple.fr", primary: true, label: "work" }], org_id: 3 });
    expect(r.texte).not.toContain("champ perso");
    expect((await versPipedrive()).map((x) => `${x.methode} ${x.chemin}${x.q}`)).toEqual(["GET /api/v2/persons/5"]);
  });

  it("create_person sans prénom ni nom : name vaut l'adresse", async () => {
    expect((await faire("create_person", { email: "lea@prospect.example" })).erreur).toBe(false);
    expect((await faire("create_person", { email: "lea@prospect.example", first_name: " Léa ", last_name: "Martin" })).erreur).toBe(false);
    // Un prénom fait d'espaces seulement : vide, comme une chaîne vide, depuis la troisième relecture de P1 (13.12.2026 ; avant,
    // le Worker le refusait et repondre-prospect échouait sur un mail sans prénom). Le nom seul part.
    expect((await faire("create_person", { email: "lea@prospect.example", first_name: "  ", last_name: "Martin" })).erreur).toBe(false);
    const recus = (await versPipedrive()).filter((x) => x.methode === "POST").map((x) => [`${x.methode} ${x.chemin}${x.q}`, JSON.parse(x.corps)]);
    expect(recus).toEqual([
      ["POST /api/v2/persons", { name: "lea@prospect.example", emails: [{ value: "lea@prospect.example", primary: true }] }],
      ["POST /api/v2/persons", { name: "Léa Martin", emails: [{ value: "lea@prospect.example", primary: true }] }],
      ["POST /api/v2/persons", { name: "Martin", emails: [{ value: "lea@prospect.example", primary: true }] }],
    ]);
  });

  it("create_person : l'adresse cherchée d'abord ; déjà dans Pipedrive, rien n'est créé", async () => {
    // Une adresse inconnue : la recherche exacte, puis la création, rien d'autre.
    expect((await faire("create_person", { email: "lea@prospect.example" })).erreur).toBe(false);
    expect((await versPipedrive()).map((x) => `${x.methode} ${x.chemin}${x.q}`)).toEqual(["GET /api/v2/persons/search?term=lea%40prospect.example&fields=email&exact_match=true&limit=1", "POST /api/v2/persons"]);
    // Ada est déjà dans Pipedrive : une erreur dite au modèle, comme le conflit d'un CRM qui refuse le doublon ; aucun POST.
    await viderJournal();
    expect(await faire("create_person", { email: "ada@exemple.fr", first_name: "Ada" })).toEqual({ texte: "A person with this email already exists in Pipedrive (id 5). Nothing was created.", erreur: true });
    expect((await versPipedrive()).map((x) => x.methode)).toEqual(["GET"]);
  });

  it("create_person : la recherche d'avant en panne ou d'une autre forme : une erreur nette, jamais incertaine, et rien n'est créé", async () => {
    // Point 4 de la note du 13.12.2026 : le POST n'est jamais parti, l'issue n'a rien d'incertain.
    for (const d of [{ pdRecherchePanne: true }, { pdRechercheForme: true }, { pdIllisible: ["/api/v2/persons/search"] }]) {
      await regler({ defaut: true });
      await regler(d);
      await viderJournal();
      const r = await faire("create_person", { email: "lea@prospect.example" }).then(
        (x) => x,
        (e: Error) => ({ leve: e.message }),
      );
      expect(r, JSON.stringify(d)).toMatchObject({ erreur: true, texte: expect.stringContaining("The search for this email failed, so nothing was created.") });
      expect((await versPipedrive()).map((x) => x.methode), JSON.stringify(d)).toEqual(["GET"]);
    }
    // La recherche seule (search_persons), d'une autre forme : une erreur, jamais « personne ».
    await regler({ defaut: true });
    await regler({ pdRechercheForme: true });
    expect(await faire("search_persons", { email: "lea@prospect.example" })).toEqual({ texte: "Pipedrive returned a search result in an unknown form", erreur: true });
  });

  it("une erreur qui dit « avantEcriture » sans venir de Pipedrive écrite ici : incertaine, comme toute coupure", async () => {
    // Troisième relecture de P1 (Julien, 13.12.2026) : seule l'erreur de l'intégration écrite ici (RienEnvoye) dit que rien
    // n'est parti ; une pièce tierce qui pose le même champ n'y gagne rien.
    const { executer } = await import("../applications/src/moteur");
    const { pipedrive } = await import("../applications/sources/pipedrive/src/index");
    const vraies = pipedrive.actions();
    for (const leve of [Object.assign(new TypeError("Network connection lost."), { avantEcriture: true }), Object.assign(new Error("Bad gateway"), { avantEcriture: true, status: 502 })]) {
      const autre = { ...pipedrive, actions: () => ({ ...vraies, create_person: { ...vraies.create_person, run: async () => Promise.reject(leve) } }) };
      await expect(executer(autre, applicationCle("pipedrive")!, "create_person", PIPEDRIVE, { email: "lea@prospect.example" }), leve.message).rejects.toThrow("incertain : l'application n'a pas répondu");
    }
  });

  it("create_person : la recherche d'avant coupée (le réseau, son délai de 20 s) : rien n'est parti, une erreur ordinaire du moteur", async () => {
    // Par executer, le moteur du Worker (troisième relecture de P1, 13.12.2026), jamais par l'action seule : c'est lui qui
    // choisit entre une erreur ordinaire et « incertain ». Le délai de la recherche ne s'attend pas 20 s : son signal est
    // celui que la recherche a demandé à AbortSignal.timeout, déclenché ici.
    const { executer } = await import("../applications/src/moteur");
    const { pipedrive } = await import("../applications/sources/pipedrive/src/index");
    const a = applicationCle("pipedrive")!;
    const vrais = { fetch: globalThis.fetch, timeout: AbortSignal.timeout };
    const delais: { ms: number; c: AbortController }[] = [];
    const envoyes: string[] = [];
    const vu = (u: unknown, i?: RequestInit) => envoyes.push(`${i?.method ?? "GET"} ${new URL(String(u instanceof Request ? u.url : u)).pathname}`);
    AbortSignal.timeout = (ms: number) => {
      const c = new AbortController();
      delais.push({ ms, c });
      return c.signal;
    };
    try {
      // Le réseau coupé pendant la recherche.
      globalThis.fetch = (async (u: unknown, i?: RequestInit) => {
        vu(u, i);
        throw new TypeError("Network connection lost.");
      }) as typeof fetch;
      expect(await executer(pipedrive, a, "create_person", PIPEDRIVE, { email: "lea@prospect.example" })).toEqual({
        texte: "Network connection lost. The search for this email failed, so nothing was created.",
        erreur: true,
      });
      expect(envoyes).toEqual(["GET /api/v2/persons/search"]);
      // La recherche sans réponse : son propre délai, 20 s, à part de celui de l'action, qui ne se déclenche pas.
      envoyes.length = 0;
      delais.length = 0;
      globalThis.fetch = ((u: unknown, i?: RequestInit) => {
        vu(u, i);
        return new Promise((_, rejeter) => i!.signal!.addEventListener("abort", () => rejeter(i!.signal!.reason)));
      }) as typeof fetch;
      const r = executer(pipedrive, a, "create_person", PIPEDRIVE, { email: "lea@prospect.example" });
      for (let n = 0; !envoyes.length && n < 100; n++) await new Promise((x) => setTimeout(x, 0));
      const recherche = delais.filter((d) => d.ms === 20_000);
      expect(recherche).toHaveLength(1);
      expect(delais.length).toBe(2);
      recherche[0].c.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
      expect(await r).toEqual({ texte: "Pipedrive did not answer in time. The search for this email failed, so nothing was created.", erreur: true });
      expect(envoyes).toEqual(["GET /api/v2/persons/search"]);
    } finally {
      globalThis.fetch = vrais.fetch;
      AbortSignal.timeout = vrais.timeout;
    }
  });

  it("create_activity : la date seule, le type task ; une date nue ou un instant ISO complet, rien d'autre", async () => {
    // Un instant complet : le jour qu'il écrit, dans son propre décalage (le sas l'a déjà ramené au jour du titulaire).
    for (const [due_date, jour] of [
      ["2026-12-20T09:00:00+01:00", "2026-12-20"],
      ["2026-12-20", "2026-12-20"],
      ["2026-12-20T23:30:00-05:00", "2026-12-20"],
      ["2026-12-20T09:00Z", "2026-12-20"],
      ["2026-12-20T09:00:00.250+11:00", "2026-12-20"],
    ]) {
      await viderJournal();
      expect((await faire("create_activity", { subject: "Rappeler Ada", note: "Suite au rendez-vous", due_date })).erreur, due_date).toBe(false);
      const recus = (await versPipedrive()).map((x) => [`${x.methode} ${x.chemin}`, JSON.parse(x.corps)]);
      expect(recus, due_date).toEqual([["POST /api/v2/activities", { subject: "Rappeler Ada", note: "Suite au rendez-vous", due_date: jour, type: "task" }]]);
      expect(JSON.stringify(recus)).not.toContain("due_time");
    }
    // Une date qui n'en est pas une, ou un instant incomplet ou impossible : une erreur, rien ne part.
    await viderJournal();
    for (const due_date of ["demain", "20.12.2026", "2026-13-01", "2026-02-30", "", "2026-12-20xyz", "2026-12-20T09:00", "2026-12-20T09:00:00", "2026-12-20T25:00:00Z", "2026-12-20T09:60:00Z", "2026-02-30T09:00:00Z", "2026-12-20T09:00:00+1:00", "2026-12-20T09:00:00+24:00", " 2026-12-20"]) {
      const r = await faire("create_activity", { subject: "Rappeler Ada", due_date });
      expect(r.erreur, due_date).toBe(true);
      expect(r.texte, due_date).toMatch(/due_date/);
    }
    expect(await versPipedrive()).toEqual([]);
  });

  it("create_activity : le sujet et la note passent par le contrôle des textes (W11), au sas puis au Worker", async () => {
    const { jeton } = await brancher();
    const refus = { decision: "refuser", raison: "écriture refusée" };
    // Au sas, avant toute proposition : une balise dans la note, une balise en entités, une balise dans le sujet. Le sujet
    // sur deux lignes est refusé au Worker plus bas.
    for (const [nom, args] of [
      ["balise", { subject: "Rappeler Ada", note: "<img src=x onerror=alert(1)>", due_date: "2026-12-20" }],
      ["entités", { subject: "Rappeler Ada", note: "&lt;script&gt;alert(1)&lt;/script&gt;", due_date: "2026-12-20" }],
      ["sujet", { subject: "<b>Rappeler</b> Ada", due_date: "2026-12-20" }],
    ] as const)
      expect((await outil(jeton, "t_k-pipedrive__create_activity", args)).actions[0], nom).toMatchObject(refus);
    // Un texte simple : proposé.
    expect((await outil(jeton, "t_k-pipedrive__create_activity", { subject: "Rappeler Ada", note: "Suite au rendez-vous", due_date: "2026-12-20" })).actions[0]).toMatchObject({ decision: "proposer" });
    expect(await versPipedrive()).toEqual([]);
    // Au Worker, le second contrôle : rien ne part.
    expect(await faire("create_activity", { subject: "Rappeler Ada", note: "<b>gras</b>", due_date: "2026-12-20" })).toEqual({ texte: "champ note : texte refusé", erreur: true });
    expect(await faire("create_activity", { subject: "Rappeler\nAda", due_date: "2026-12-20" })).toEqual({ texte: "champ subject : texte refusé", erreur: true });
    expect(await versPipedrive()).toEqual([]);
    // Leurs descriptions sont celles du contrôle, au Worker comme dans la liste gardée par l'instance.
    const schema = (await worker().outils({ application: "pipedrive" })).outils.find((o) => o.nom === "create_activity")!.schema as Json;
    for (const champ of ["subject", "note"]) expect(schema.properties[champ].description, champ).toBe(descriptionControlee("pipedrive", "create_activity", champ));
    expect(schema.properties.note.description).toContain("no HTML tag");
  });

  it("429 : ne pas réessayer dans la même tâche, la clé gardée", async () => {
    const { jeton, titulaire } = await brancher();
    await regler({ limite: true });
    // Le budget de Pipedrive est celui de tout le compte, et un trafic insistant se fait bloquer : le modèle ne réessaie pas
    // dans cette tâche. Aucune durée promise (point 9 de la note du 13.12.2026 : la fin du blocage n'est pas documentée).
    const texte = "Pipedrive rate limit reached. Do not retry Pipedrive in this task: the limit is shared by the whole Pipedrive account, and repeated calls get blocked.";
    const limite = { texte, erreur: true };
    expect(await faire("list_stages")).toEqual(limite);
    // Une écriture aussi : une erreur dite, jamais « incertain ». La recherche d'avant la création a reçu le 429 : le
    // message le dit, et dit que rien n'a été créé (point 4).
    expect(await faire("create_person", { email: "nouvelle@exemple.fr" })).toEqual({ texte: `${texte.slice(0, -1)}. The search for this email failed, so nothing was created.`, erreur: true });
    await outil(jeton, "t_k-pipedrive__list_stages", {});
    expect(await auModele()).toContain("Do not retry Pipedrive in this task");
    expect(await dans(titulaire, async (m) => m.sql("SELECT connexion_c FROM serveurs WHERE id = 'k-pipedrive'")[0].connexion_c)).not.toBeNull();
    // À la vérification du jeton : injoignable, jamais un refus de la clé.
    expect(await worker().verifier({ application: "pipedrive", cle: PIPEDRIVE }).then(() => "", (e: Error) => e.message)).toBe("application : injoignable");
    await regler({ limite: false, retiree: true });
    expect(await worker().verifier({ application: "pipedrive", cle: PIPEDRIVE })).toEqual({ valide: false });
  });

  it("la vérification du jeton : au chemin du client officiel ; acceptée sur success et un identifiant ; un blocage, un abonnement échu ou une réponse sans identifiant, injoignables", async () => {
    const verifier = async (d: Json) => {
      await regler({ defaut: true });
      await regler(d);
      await viderJournal();
      return worker()
        .verifier({ application: "pipedrive", cle: PIPEDRIVE })
        .then(
          (r) => (r.valide ? "acceptée" : "refusée"),
          (e: Error) => e.message,
        );
    };
    expect(await verifier({})).toBe("acceptée");
    // https://api.pipedrive.com/v1, comme le client officiel de Pipedrive (src/versions/v1/base.ts), le jeton dans l'en-tête.
    const lignes = await versPipedrive();
    expect(lignes.map((x) => `${x.methode} ${x.chemin}${x.q}`)).toEqual(["GET /v1/users/me"]);
    expect(JSON.stringify(lignes)).not.toContain(JETON);
    // Refusé : un 401, ou un 403 que Pipedrive rend lui-même, avec son JSON.
    expect(await verifier({ retiree: true })).toBe("refusée");
    expect(await verifier({ pdInterdit: true })).toBe("refusée");
    // Rien ne dit que le jeton est accepté ni refusé : injoignable, jamais un refus compté.
    for (const d of [{ pdMe: "illisible" }, { pdMe: "sansSucces" }, { pdMe: "sansId" }, { pdBloque: true }, { pdEchu: true }, { limite: true }, { panne: true }])
      expect(await verifier(d), JSON.stringify(d)).toBe("application : injoignable");
  });

  it("rebrancher pendant un blocage ou un abonnement échu : injoignable, aucun refus compté ; le blocage levé, rebranché", async () => {
    const { jeton, titulaire } = await brancher();
    const refusees = () => dans(titulaire, async (m) => m.reglage("cles_refusees_le"));
    const avant = await refusees();
    await dans(titulaire, async (m) => m.sql("UPDATE serveurs SET etat = 'a_rebrancher', connexion_c = NULL WHERE id = 'k-pipedrive'"));
    for (const d of [{ pdBloque: true }, { pdEchu: true }]) {
      await regler(d);
      expect(await appel("/applications/cle", jeton, { application: "pipedrive", cle: PIPEDRIVE }), JSON.stringify(d)).toMatchObject({ statut: 502, corps: { erreur: "application : injoignable" } });
      await regler({ defaut: true });
    }
    expect(await refusees()).toBe(avant);
    expect((await appel("/applications/cle", jeton, { application: "pipedrive", cle: PIPEDRIVE })).statut).toBe(201);
  });

  it("un éditeur qui recopie le jeton : [clé]", async () => {
    await regler({ echo: true });
    const r = await faire("list_stages");
    expect(r).toEqual({ texte: "Pipedrive error 400: bad token [clé]", erreur: true });
    expect(r.texte).not.toContain("a1b2c3d4");
  });

  it("401 pendant un appel : à rebrancher", async () => {
    const { jeton, titulaire } = await brancher();
    await regler({ retiree: true });
    expect((await outil(jeton, "t_k-pipedrive__list_stages", {})).actions[0]).toMatchObject({ decision: "refuser" });
    expect(await dans(titulaire, async (m) => m.sql("SELECT connexion_c FROM serveurs WHERE id = 'k-pipedrive'")[0].connexion_c)).toBeNull();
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

// ---------- W11 (plan 26.9) : PandaDoc (famille « a ») et WordPress (famille « b ») ----------
// Leurs faux (test/faux-modeles.js) n'acceptent la clé qu'à sa place : PandaDoc en « API-Key <clé> », WordPress en Basic
// (l'identifiant ou l'e-mail, et le mot de passe d'application). Chaque écriture qui leur arrive est gardée (/__ecritures-cle).
type Ecriture = { hote: string; methode: string; chemin: string; corps: any };
const ecritures = async () => (await (await env.FAUX.fetch("https://x/__ecritures-cle")).json()) as Ecriture[];
const PANDADOC = { secret_text: "CleEssaiPandaDoc1" };
const DOC = "DocModeleContrat000001";
/** Ce que PandaDoc offre au modèle : ses huit actions « ai », moins le téléchargement, plus l'envoi et le rappel. */
const OUTILS_PANDADOC = [
  "create_contact",
  "create_document_from_template",
  "get_document",
  "list_document_attachments",
  "search_documents",
  "send_document",
  "send_document_reminder",
  "update_contact",
];
/** Ses autres actions « both » : jamais offertes. */
const AUTRES_BOTH_PANDADOC = [
  "create_document_from_file", "create_signing_link", "update_document_status", "delete_document", "move_document_to_folder", "add_document_recipient",
  "list_document_fields", "list_templates", "get_template_details", "list_document_folders", "create_document_folder", "find_contacts", "delete_contact",
];
const WP = { website_url: "https://blog.exemple-client.ch", username: "redaction", password: "CleEssaiWordPress1234567" };
const horsPandaDoc = async () => (await horsModeles()).filter((x) => x.hote === "api.pandadoc.com");

describe("W11 : PandaDoc, dans la famille « a »", () => {
  it("la clé vérifiée chez PandaDoc, refusée, mal formée ; ses outils, les mêmes dans le Worker et l'instance ; une lecture avec la clé à sa place", async () => {
    const { jeton, titulaire } = await inscrire("cle-w11-pandadoc@exemple.fr");
    // Mal formée : refusée avant tout appel.
    for (const secret_text of ["court", "Cle.Essai.PandaDoc1", "CleEssai PandaDoc1"]) expect((await appel("/applications/cle", jeton, { application: "pandadoc", cle: { secret_text } })).statut, secret_text).toBe(400);
    expect(await horsPandaDoc()).toEqual([]);
    // Bien formée, refusée par PandaDoc (401) : rien n'est gardé, la clé ne revient pas.
    const refus = await appel("/applications/cle", jeton, { application: "pandadoc", cle: { secret_text: "CleEssaiPandaDoc2" } });
    expect(refus).toMatchObject({ statut: 400, corps: { erreur: "clé refusée par l'application" } });
    expect(JSON.stringify(refus.corps)).not.toContain("CleEssaiPandaDoc2");
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
    // Acceptée : vérifiée par notre sonde (GET /public/v1/members/current), gardée chiffrée.
    await viderJournal();
    const r = await appel("/applications/cle", jeton, { application: "pandadoc", cle: PANDADOC });
    expect(r.statut).toBe(201);
    expect((await horsModeles()).map((x) => `${x.methode} ${x.hote}${x.chemin}`)).toEqual(["GET api.pandadoc.com/public/v1/members/current"]);
    const brut = await dans(titulaire, async (m) => JSON.stringify([m.sql("SELECT * FROM serveurs"), m.sql("SELECT * FROM reglages")]));
    expect(brut).not.toContain(PANDADOC.secret_text);

    // Les outils : les deux actions « both » de la liste, aucune autre ; ni le téléchargement, ni l'appel libre.
    const outils = await outilsDe(titulaire, "k-pandadoc");
    const offerts = (await worker().outils({ application: "pandadoc" })).outils.map((o) => o.nom);
    expect(offerts).toEqual(OUTILS_PANDADOC);
    expect(outils.map((o) => o.nom).sort()).toEqual(OUTILS_PANDADOC);
    expect(r.corps.outils).toBe(OUTILS_PANDADOC.length);
    for (const nom of [...AUTRES_BOTH_PANDADOC, "download_document", "add_document_attachment", "custom_api_call"]) expect(offerts, nom).not.toContain(nom);
    const genre = (n: string) => outils.find((o) => o.nom === n)?.genre;
    for (const n of ["get_document", "search_documents", "list_document_attachments"]) expect(genre(n), n).toBe("lire");
    for (const n of ["send_document", "send_document_reminder", "create_document_from_template", "create_contact", "update_contact"]) expect(genre(n), n).toBe("engager");
    // Fermée (W11) : chaque écriture offerte est une écriture contrôlée, aucune action sans texte en plus.
    expect(applicationCle("pandadoc")!.actionsSansTexte).toEqual([]);
    for (const o of outils.filter((x) => x.genre !== "lire")) expect(champsControles("pandadoc", o.nom), o.nom).toBeDefined();

    // Une lecture par le sas : chez PandaDoc, la clé à sa place (le faux n'accepte que « API-Key ») ; jamais au modèle.
    await viderJournal();
    expect((await outil(jeton, "t_k-pandadoc__get_document", { document_id: DOC })).actions[0]).toMatchObject({ decision: "lu" });
    expect((await horsModeles()).map((x) => `${x.methode} ${x.hote}${x.chemin}`)).toEqual([`GET api.pandadoc.com/public/v1/documents/${DOC}/details`]);
    const texte = await auModele();
    expect(texte).toContain("DOCUMENT_ESSAI_PANDADOC");
    expect(texte).not.toContain(PANDADOC.secret_text);
  });

  it("l'envoi et le rappel proposés au titulaire, rien ne part ; faits, ils arrivent chez PandaDoc avec ce qui a été accepté", async () => {
    const { jeton } = await inscrire("cle-w11-pandadoc-envoi@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "pandadoc", cle: PANDADOC })).statut).toBe(201);
    await viderJournal();
    expect((await outil(jeton, "t_k-pandadoc__send_document", { document_id: DOC, message: "Merci de signer" })).actions[0]).toMatchObject({ decision: "proposer" });
    expect((await outil(jeton, "t_k-pandadoc__send_document_reminder", { document_id: DOC })).actions[0]).toMatchObject({ decision: "proposer" });
    expect(await horsPandaDoc()).toEqual([]);
    expect(await ecritures()).toEqual([]);

    // Faits par le Worker, comme après l'accord : un document créé d'un modèle, sans attendre son traitement.
    const cree = await worker().executer({
      application: "pandadoc",
      action: "create_document_from_template",
      cle: PANDADOC,
      arguments: { template_id: "TplEssaiContrat0000001", name: "Contrat Martin", recipients: [{ email: "paul@exemple.ch", first_name: "Paul", role: "Client" }], wait_until_ready: false },
    });
    expect(cree.erreur).toBe(false);
    const id = JSON.parse(cree.texte).id as string;
    expect(id).toMatch(/^[A-Za-z0-9]{22}$/);
    expect(JSON.parse(cree.texte).status).toBe("document.uploaded");
    // Le document d'essai envoyé, puis rappelé : le rappel lit d'abord ses destinataires.
    const envoi = await worker().executer({ application: "pandadoc", action: "send_document", cle: PANDADOC, arguments: { document_id: DOC, subject: "Contrat", message: "Merci de signer" } });
    expect(envoi.erreur).toBe(false);
    expect(JSON.parse(envoi.texte)).toMatchObject({ id: DOC, status: "document.sent" });
    const rappel = await worker().executer({ application: "pandadoc", action: "send_document_reminder", cle: PANDADOC, arguments: { document_id: DOC } });
    expect(rappel.erreur).toBe(false);
    expect(JSON.parse(rappel.texte)).toMatchObject({ document_id: DOC, results: [{ recipient_id: "RecEssai0001", email_status: "SENT" }] });
    for (const t of [cree.texte, envoi.texte, rappel.texte]) expect(t).not.toContain(PANDADOC.secret_text);
    expect(await ecritures()).toEqual([
      { hote: "api.pandadoc.com", methode: "POST", chemin: "/public/v1/documents", corps: { template_uuid: "TplEssaiContrat0000001", name: "Contrat Martin", recipients: [{ email: "paul@exemple.ch", first_name: "Paul", role: "Client" }] } },
      { hote: "api.pandadoc.com", methode: "POST", chemin: `/public/v1/documents/${DOC}/send`, corps: { silent: false, subject: "Contrat", message: "Merci de signer" } },
      { hote: "api.pandadoc.com", methode: "POST", chemin: `/public/v1/documents/${DOC}/send-reminder`, corps: { reminders: [{ recipient_id: "RecEssai0001", delivery_methods: { email: true, sms: false } }] } },
    ]);
  });

  it("un lien de signature dans la réponse (un jeton de 40 caractères hexadécimaux) : la lecture n'arrive pas au modèle", async () => {
    const { jeton } = await inscrire("cle-w11-pandadoc-lien@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "pandadoc", cle: PANDADOC })).statut).toBe(201);
    await regler({ lienSignature: true });
    await outil(jeton, "t_k-pandadoc__get_document", { document_id: DOC });
    expect((await horsPandaDoc()).map((x) => x.chemin)).toContain(`/public/v1/documents/${DOC}/details`);
    // La réponse entière remplacée, comme un secret trouvé dans l'instance (relais/src/borne.ts).
    const texte = await auModele();
    expect(texte).toContain(JSON.stringify(RETIRE.fr).slice(1, 30));
    expect(texte).not.toContain("a1b2c3d4e5");
    expect(texte).not.toContain("DOCUMENT_ESSAI_PANDADOC");
  });

  it("le Worker refuse lui-même ce qu'il n'offre pas : le téléchargement, l'appel libre, une autre action « both » ; rien ne part", async () => {
    for (const [action, args] of [
      ["download_document", { document_id: DOC }],
      ["custom_api_call", { url: "/documents", method: "GET" }],
      ["create_signing_link", { document_id: DOC, recipient_email: "client@exemple.ch" }],
      ["delete_document", { document_id: DOC }],
      ["update_document_status", { document_id: DOC, status: 11 }],
      ["add_document_attachment", { document_id: DOC, url: "https://piege.example/annexe.pdf", name: "annexe.pdf" }],
    ] as [string, Json][])
      expect(await message(worker().executer({ application: "pandadoc", action, cle: PANDADOC, arguments: args })), action).toBe("outil tiers inconnu");
    expect(await horsPandaDoc()).toEqual([]);
  });

  it("les champs contrôlés portent notre description, jamais celle de l'intégration, dans le Worker comme dans l'instance", async () => {
    const { jeton, titulaire } = await inscrire("cle-w11-descriptions@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "pandadoc", cle: PANDADOC })).statut).toBe(201);
    expect((await appel("/applications/cle", jeton, { application: "wordpress", cle: WP })).statut).toBe(201);
    expect((await appel("/applications/cle", jeton, { application: "pipedrive", cle: PIPEDRIVE_CAS.cle })).statut).toBe(201);
    // HubSpot, dans la table depuis P1 (13.12.2026), passe par le fournisseur de connexions : ni Worker d'applications ni
    // description à nous ; seules les trois applications à clé sont parcourues ici.
    // N2 : Brevo, MailerLite, Close et folk, dans l'ordre des fichiers, parcourus aussi.
    for (const c of LOT.filter((x) => ["brevo", "mailerlite", "close", "folk"].includes(x.id)))
      expect((await appel("/applications/cle", jeton, { application: c.id, cle: c.cle })).statut).toBe(201);
    // A1 : Coda, parcourue aussi.
    expect((await appel("/applications/cle", jeton, { application: "coda", cle: { secret_text: "cle-essai-coda-1" } })).statut).toBe(201);
    // A2 : Salesforce, Zoho CRM, Attio, Capsule et Dynamics 365 passent, comme HubSpot, par le fournisseur de connexions.
    // A3 : Freshservice, à clé, a sa description, relue par test/workflows-a3.test.ts.
    expect(Object.keys(ECRITURES_CONTROLEES)).toEqual(["brevo", "mailerlite", "close", "folk", "wordpress", "pandadoc", "pipedrive", "hubspot", "coda", "salesforce", "zoho", "attio", "capsule_crm", "dynamics365", "freshservice", "ghost"]);
    const n2 = (["brevo", "mailerlite", "close", "folk", "coda"] as const).map((a) => [a, worker(), `k-${a}`] as const);
    for (const [app, w, serveur] of [["pandadoc", worker(), "k-pandadoc"], ["wordpress", workerB(), "k-wordpress"], ["pipedrive", worker(), "k-pipedrive"], ...n2] as const) {
      const offerts = (await w.outils({ application: app })).outils;
      const gardes = await outilsDe(titulaire, serveur);
      for (const outil of Object.keys(ECRITURES_CONTROLEES[app])) {
        const props = (offerts.find((o) => o.nom === outil)!.schema as Json).properties as Record<string, Json>;
        const garde = (gardes.find((o) => o.nom === outil)!.schema as Json).properties as Record<string, Json>;
        for (const champ of Object.keys(champsControles(app, outil)!).filter((c) => c in props)) {
          const d = props[champ].description as string;
          expect(d, `${outil}.${champ}`).toBe(descriptionControlee(app, outil, champ));
          expect(garde[champ].description, `${outil}.${champ}`).toBe(d);
          expect(d.length, `${outil}.${champ}`).toBeLessThanOrEqual(300);
          expect(d, `${outil}.${champ}`).toMatch(/^[\x20-\x7e]+$/);
          // W15 : la page complétée de Coda ajoute son texte, requis, à la fin, et les cellules d'une ligne de Coda sont requises :
          // rien n'y garde la valeur d'avant, jamais « Leave empty ».
          // P2 : un champ « current_… » de Pipedrive porte la valeur lue, comparée avant d'écrire, jamais « Leave empty ».
          expect(d.includes("Leave empty to keep the current value."), `${outil}.${champ}`).toBe(
            outil.startsWith("update_") && !(app === "coda" && outil === "update_page") && !requisDe(app, outil).includes(champ) && !champ.startsWith("current_"),
          );
        }
      }
    }
    const article = ((await workerB().outils({ application: "wordpress" })).outils.find((o) => o.nom === "create_blog_post")!.schema as Json).properties;
    expect(article.content.description).toContain("Simple Markdown");
    expect(article.content.description).not.toMatch(/\bHTML (?:content|format)/i);
    expect(article.title.description).toContain("Plain text");
    // Un champ hors de la table garde la description de l'intégration.
    expect(article.slug.description).not.toBe(descriptionControlee("wordpress", "create_blog_post", "slug"));
    expect(descriptionControlee("wordpress", "create_blog_post", "slug")).toBeUndefined();
  });

  it("le second contrôle du Worker : un article ou un titre hors de la forme convertie, une balise dans un texte simple, refusés avant l'appel", async () => {
    // Le statut d'une création, que le sas pose toujours (W11, relecture) : un brouillon, sauf dans le cas qui le change.
    const appelWp = (action: string, args: Json) => workerB().executer({ application: "wordpress", action, cle: WP, arguments: { status: "draft", ...args } });
    for (const [action, args, champ] of [
      ["create_blog_post", { title: "Annonce", content: "<p>Bonjour [gallery]</p>" }, "content"],
      ["create_blog_post", { title: "Annonce", content: "<script>alert(1)</script>" }, "content"],
      ["create_blog_post", { title: "Annonce", content: '<p><a href="https://exemple-client.ch" onclick="x">a</a></p>' }, "content"],
      ["create_blog_post", { title: "Annonce", content: "<p>a</p><iframe src=x></iframe>" }, "content"],
      ["create_site_page", { title: "Horaires", content: "<p>x</p>", excerpt: "<div>x</div>" }, "excerpt"],
      // Un lien vers autre chose qu'une adresse http ou https, même écrit en entités.
      ["create_blog_post", { title: "Annonce", content: '<p><a href="javascript:alert(1)">x</a></p>' }, "content"],
      ["create_blog_post", { title: "Annonce", content: '<p><a href="javascript&#58;alert(1)">x</a></p>' }, "content"],
      // Les champs fermés, relus comme dans le sas : une valeur hors de sa forme, un champ hors de la liste.
      ["create_blog_post", { title: "Annonce", content: "<p>x</p>", status: "publish" }, "status"],
      ["create_blog_post", { title: "Annonce", content: "<p>x</p>", author: 3 }, "author"],
      ["create_blog_post", { title: "Annonce", content: "<p>x</p>", acf: { encart: "x" } }, "acf"],
      ["create_site_page", { title: "<b>Page</b>", content: "<p>x</p>" }, "title"],
      ["create_site_page", { title: "Page [embed]", content: "<p>x</p>" }, "title"],
      // Un code court écrit en entités, que le sas ne rend jamais (W11, relecture) : refusé dans le titre comme dans le corps.
      ["create_site_page", { title: "Page &#91;embed&#93;", content: "<p>x</p>" }, "title"],
      ["create_blog_post", { title: "Annonce", content: "<p>Bonjour &#91;gallery&#93;</p>" }, "content"],
      ["create_blog_post", { title: "Annonce", content: "<p>Fin &#91;/caption&#93;</p>" }, "content"],
      // Une création sans statut (W11, relecture) : le sas le pose toujours.
      ["create_blog_post", { title: "Annonce", content: "<p>x</p>", status: null }, "status"],
    ] as const) {
      const r = await appelWp(action, args);
      expect(r, `${action} ${JSON.stringify(args)}`).toEqual({ texte: `champ ${champ} : texte refusé`, erreur: true });
    }
    const appelPd = (action: string, args: Json) => worker().executer({ application: "pandadoc", action, cle: PANDADOC, arguments: args });
    for (const [action, args, champ] of [
      ["send_document", { document_id: DOC, subject: "Contrat", message: "Bonjour <b>Paul</b>" }, "message"],
      ["send_document_reminder", { document_id: DOC, subject: "&lt;img src=x&gt;" }, "subject"],
      ["create_document_from_template", { template_id: "TplEssaiContrat0000001", name: "Contrat", tokens: '{"Client.Company":"<a href=x>ACME</a>"}' }, "tokens.Client.Company"],
      ["create_document_from_template", { template_id: "TplEssaiContrat0000001", name: "Contrat", recipients: [{ email: "paul@exemple.ch", first_name: "<script>" }] }, "recipients.0.first_name"],
      ["create_contact", { email: "paul@exemple.ch", company: "<b>Alpha</b>" }, "company"],
      ["send_document", { document_id: DOC, subject: "Contrat", sender_email: "patron@exemple.ch" }, "sender_email"],
      ["create_document_from_template", { template_id: "TplEssaiContrat0000001", name: "Contrat", recipients: [{ email: "Paul <paul@exemple.ch>" }] }, "recipients.0.email"],
      ["create_contact", { email: "paul@exemple.ch", phone: "appelez https://piege.example" }, "phone"],
      // Une valeur que le sas ne rend jamais (W11, relecture) : un objet, un nombre ou une chaîne vide pour un texte, un objet
      // pour une liste de textes, un objet pour des destinataires, un objet de texte dans une liste, un objet trop profond.
      ["send_document", { document_id: DOC, subject: "Contrat", message: { a: "b" } }, "message"],
      ["send_document", { document_id: DOC, subject: "Contrat", message: 5 }, "message"],
      ["create_contact", { email: "paul@exemple.ch", company: 12 }, "company"],
      ["create_document_from_template", { template_id: "TplEssaiContrat0000001", name: "Contrat", tags: { a: "b" } }, "tags"],
      ["create_document_from_template", { template_id: "TplEssaiContrat0000001", name: "Contrat", tags: ["ok", ""] }, "tags.1"],
      ["create_document_from_template", { template_id: "TplEssaiContrat0000001", name: "Contrat", recipients: { email: "paul@exemple.ch" } }, "recipients"],
      ["create_document_from_template", { template_id: "TplEssaiContrat0000001", name: "Contrat", recipients: [{ email: "paul@exemple.ch", first_name: 3 }] }, "recipients.0.first_name"],
      ["create_document_from_template", { template_id: "TplEssaiContrat0000001", name: null, recipients: [{ email: "paul@exemple.ch" }] }, "name"],
      ["create_document_from_template", { template_id: "TplEssaiContrat0000001", name: "Contrat", metadata: { a: { b: { c: { d: { e: "f" } } } } } }, "metadata.a.b.c.d.e"],
      // L'objet de l'e-mail sur plusieurs lignes (W11, relecture).
      ["send_document", { document_id: DOC, subject: "Contrat\nSigné", message: "Bonjour" }, "subject"],
      ["send_document_reminder", { document_id: DOC, subject: "Contrat\u2028Signé" }, "subject"],
      // Une fin de ligne en entités, dans l'objet ou le nom d'un document ; une variable d'un modèle qui n'est pas scalaire
      // (W11, quatrième relecture).
      ["send_document", { document_id: DOC, subject: "Objet&#10;Suite", message: "Bonjour" }, "subject"],
      ["create_document_from_template", { template_id: "TplEssaiContrat0000001", name: "Contrat\nUrgent" }, "name"],
      ["create_document_from_template", { template_id: "TplEssaiContrat0000001", name: "Contrat&#x0A;Urgent" }, "name"],
      ["create_document_from_template", { template_id: "TplEssaiContrat0000001", name: "Contrat", tokens: { Societe: { "Voir exemple.com": 1 } } }, "tokens.Societe"],
      ["create_document_from_template", { template_id: "TplEssaiContrat0000001", name: "Contrat", tokens: '{"Societe":["Acme"]}' }, "tokens.Societe"],
      ["create_document_from_template", { template_id: "TplEssaiContrat0000001", name: "Contrat", tokens: [{ name: "Societe", value: { a: 1 } }] }, "tokens.0.value"],
    ] as const) {
      const r = await appelPd(action, args);
      expect(r, `${action} ${JSON.stringify(args)}`).toEqual({ texte: `champ ${champ} : texte refusé`, erreur: true });
    }
    expect(await ecritures()).toEqual([]);
    // Ce que la conversion écrit passe : un article, un titre échappé, un texte simple avec « < » qui n'ouvre rien.
    expect((await appelWp("create_blog_post", { title: "L&#39;offre &#91;1&#93;", content: '<h2>Ouverture</h2>\n<ol start="3">\n<li><a href="https://exemple-client.ch/offre">l&#39;offre</a></li>\n</ol>' })).erreur).toBe(false);
    expect((await appelPd("send_document", { document_id: DOC, subject: "Contrat", message: "Prix < 100 CHF, [v2]\nMerci" })).erreur).toBe(false);
  });

  it("un 429 à la vérification (le bac à sable de PandaDoc) : injoignable, aucun refus compté ; une panne aussi ; un 403 est un refus", async () => {
    const { jeton, titulaire } = await inscrire("cle-w11-pandadoc-429@exemple.fr");
    await regler({ limite: true });
    expect(await appel("/applications/cle", jeton, { application: "pandadoc", cle: PANDADOC })).toMatchObject({ statut: 502, corps: { erreur: "application : injoignable" } });
    await regler({ limite: false, panne: true });
    expect(await appel("/applications/cle", jeton, { application: "pandadoc", cle: PANDADOC })).toMatchObject({ statut: 502, corps: { erreur: "application : injoignable" } });
    const [refusees, injoignables] = await dans(titulaire, async (m) => [m.reglage("cles_refusees_le"), m.reglage("cles_injoignables_le")]);
    expect(refusees).toBeNull();
    expect(JSON.parse(injoignables!)).toHaveLength(2);
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
    await regler({ panne: false, interdit: true });
    expect(await appel("/applications/cle", jeton, { application: "pandadoc", cle: PANDADOC })).toMatchObject({ statut: 400, corps: { erreur: "clé refusée par l'application" } });
    await regler({ interdit: false });
    expect((await appel("/applications/cle", jeton, { application: "pandadoc", cle: PANDADOC })).statut).toBe(201);
  });
});

describe("W11 : WordPress, dans la famille « b »", () => {
  it("la clé vérifiée sur le site du titulaire, refusée, mal formée ; ses outils ; une lecture et un article proposé puis fait", async () => {
    const { jeton, titulaire } = await inscrire("cle-w11-wordpress@exemple.fr");
    // Mal formée : une adresse piégée, un mot de passe hors de sa forme. Refusées avant tout appel.
    for (const cle of [{ ...WP, website_url: "https://10.0.0.1" }, { ...WP, password: "CleEssaiWordPress123456" }, { ...WP, password: "CleEssai-WordPress123456" }])
      expect((await appel("/applications/cle", jeton, { application: "wordpress", cle })).statut, JSON.stringify(cle)).toBe(400);
    expect(await horsModeles()).toEqual([]);
    // Bien formée, refusée par le site (401 sur /users/me) : rien n'est gardé.
    const refus = await appel("/applications/cle", jeton, { application: "wordpress", cle: { ...WP, password: "CleEssaiWordPress7654321" } });
    expect(refus).toMatchObject({ statut: 400, corps: { erreur: "clé refusée par l'application" } });
    expect(JSON.stringify(refus.corps)).not.toContain("CleEssaiWordPress7654321");
    expect((await horsModeles()).map((x) => `${x.hote}${x.chemin}${x.q}`)).toEqual(["blog.exemple-client.ch/wp-json/wp/v2/users/me?_fields=id"]);
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
    // Acceptée : gardée chiffrée, ni le mot de passe ni son Basic en clair.
    await viderJournal();
    const r = await appel("/applications/cle", jeton, { application: "wordpress", cle: WP });
    expect(r.statut).toBe(201);
    expect((await horsModeles()).map((x) => `${x.methode} ${x.hote}${x.chemin}`)).toEqual(["GET blog.exemple-client.ch/wp-json/wp/v2/users/me"]);
    const brut = await dans(titulaire, async (m) => JSON.stringify([m.sql("SELECT * FROM serveurs"), m.sql("SELECT * FROM reglages")]));
    expect(brut).not.toContain(WP.password);
    expect(brut).not.toContain(btoa(`${WP.username}:${WP.password}`).slice(0, 20));

    // Les outils : celles pour un agent, sauf le téléversement d'un fichier et les écritures de texte hors des écritures
    // contrôlées (W11, commun/ecritures.ts) ; jamais l'appel libre.
    const outils = await outilsDe(titulaire, "k-wordpress");
    const offerts = (await workerB().outils({ application: "wordpress" })).outils.map((o) => o.nom);
    expect(outils.map((o) => o.nom).sort()).toEqual(offerts);
    expect(r.corps.outils).toBe(22);
    // Fermée (W11, actionPermise) : chaque écriture offerte est une écriture contrôlée ou une action sans texte libre de sa
    // liste ; pour le sas, chaque outil gardé qui n'est pas une lecture aussi. Une écriture que l'intégration ajouterait n'est
    // jamais offerte.
    const wp = applicationCle("wordpress")!;
    const permise = (n: string) => champsControles("wordpress", n) !== undefined || wp.actionsSansTexte!.includes(n);
    const ecrituresOffertes = (await workerB().outils({ application: "wordpress" })).outils.filter((o) => o.annotations?.readOnlyHint !== true).map((o) => o.nom);
    expect(ecrituresOffertes.length).toBe(9);
    for (const n of ecrituresOffertes) expect(permise(n), n).toBe(true);
    for (const o of outils.filter((x) => x.genre !== "lire")) expect(permise(o.nom), o.nom).toBe(true);
    expect([
      actionPermise(wp, "create_widget", false), actionPermise(wp, "create_widget", true), actionPermise(applicationCle("pandadoc")!, "create_widget", false),
      // Klaviyo, hors de la table : toute action ; Brevo, fermé depuis N2, plus.
      actionPermise(applicationCle("klaviyo")!, "create_widget", false), actionPermise(applicationCle("brevo")!, "create_widget", false),
    ]).toEqual([false, true, false, true, false]);
    for (const nom of [
      "upload_media", "custom_api_call", "create_post", "get_post", "create_comment", "create_category", "create_tag", "update_media_details", "update_blog_post", "update_page", "moderate_comment",
    ])
      expect(offerts, nom).not.toContain(nom);
    for (const nom of ["create_blog_post", "create_site_page"]) expect(offerts, nom).toContain(nom);
    const genre = (n: string) => outils.find((o) => o.nom === n)?.genre;
    for (const n of ["get_post_by_id", "get_page", "get_current_user", "list_tags", "list_comments", "search_site_content"]) expect(genre(n), n).toBe("lire");
    for (const n of ["create_blog_post", "create_site_page", "trash_post", "delete_post_permanently", "delete_comment", "delete_media"]) expect(genre(n), n).toBe("engager");
    // Deux recherches restent au plancher du sas : leur description nomme trash_post et trash_page.
    for (const n of ["list_posts", "list_pages"]) expect(genre(n), n).toBe("engager");

    // Une lecture par le sas, sur le site du titulaire, la clé à sa place ; jamais au modèle.
    await viderJournal();
    expect((await outil(jeton, "t_k-wordpress__get_post_by_id", { post_id: 7 })).actions[0]).toMatchObject({ decision: "lu" });
    expect((await horsModeles()).map((x) => `${x.methode} ${x.hote}${x.chemin}`)).toEqual(["GET blog.exemple-client.ch/wp-json/wp/v2/posts/7"]);
    const texte = await auModele();
    expect(texte).toContain("ARTICLE_ESSAI_WP");
    expect(texte).not.toContain(WP.password);

    // Un article : proposé par le sas, rien ne part ; fait par le Worker, il arrive en brouillon.
    await viderJournal();
    expect((await outil(jeton, "t_k-wordpress__create_blog_post", { title: "Nouveautés", content: "<p>Bonjour</p>" })).actions[0]).toMatchObject({ decision: "proposer" });
    expect(await horsModeles()).toEqual([]);
    // Le statut, que le sas pose toujours (W11, relecture) : sans lui, le Worker refuse ; avec lui, l'article part en brouillon.
    const sans = await workerB().executer({ application: "wordpress", action: "create_blog_post", cle: WP, arguments: { title: "Nouveautés", content: "<p>Bonjour</p>" } });
    expect(sans).toEqual({ texte: "champ status : texte refusé", erreur: true });
    expect(await ecritures()).toEqual([]);
    const fait = await workerB().executer({ application: "wordpress", action: "create_blog_post", cle: WP, arguments: { title: "Nouveautés", content: "<p>Bonjour</p>", status: "draft" } });
    expect(fait.erreur).toBe(false);
    expect(JSON.parse(fait.texte)).toMatchObject({ id: 101, status: "draft" });
    const [e] = await ecritures();
    expect(e).toMatchObject({ hote: "blog.exemple-client.ch", methode: "POST", chemin: "/wp-json/wp/v2/posts", corps: { title: "Nouveautés", content: "<p>Bonjour</p>", status: "draft" } });
  });

  it("le mot de passe collé avec ses espaces : accepté, gardé sans espaces ; aucun autre champ ni aucune autre application n'est normalisé", async () => {
    const wp = applicationCle("wordpress")!;
    const groupes = "CleE ssai Word Pres s123 4567";
    expect(cleNormalisee(wp, { ...WP, password: groupes })).toEqual(WP);
    // Les espaces ASCII seulement : ni tabulation, ni espace insécable, ni retour à la ligne.
    for (const password of ["CleE\tssai Word Pres s123 4567", "CleE ssai Word Pres s123 4567", "CleE ssai Word Pres s123\n4567"]) expect(cleValide(wp, cleNormalisee(wp, { ...WP, password })), JSON.stringify(password)).toBe(false);
    // Les autres champs restent tels quels : un identifiant avec une espace (accepté, ChampCle.espaces), une adresse avec une espace.
    expect(cleNormalisee(wp, { ...WP, username: "Ada Lovelace" })).toEqual({ ...WP, username: "Ada Lovelace" });
    expect(cleValide(wp, cleNormalisee(wp, { ...WP, username: "Ada Lovelace" }))).toBe(true);
    expect(cleValide(wp, cleNormalisee(wp, { ...WP, website_url: "https://blog.exemple-client.ch /" }))).toBe(false);
    // Les autres applications non plus.
    expect(cleValide(applicationCle("brevo")!, cleNormalisee(applicationCle("brevo")!, { secret_text: "xkeysib cle essai" }))).toBe(false);
    expect(cleValide(applicationCle("woocommerce")!, cleNormalisee(applicationCle("woocommerce")!, { ...WOO, consumerSecret: `cs_${"b2".repeat(10)} ${"b2".repeat(10)}` }))).toBe(false);
    // Une clé qui n'est pas un objet reste telle quelle.
    for (const x of [null, "texte", ["a"], 42]) expect(cleNormalisee(wp, x)).toBe(x);

    // Par la porte : collé avec ses espaces, vérifié et gardé sans elles.
    const { jeton, titulaire } = await inscrire("cle-w11-wordpress-espaces@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "wordpress", cle: { ...WP, password: groupes } })).statut).toBe(201);
    const garde = await dans(titulaire, async (m) => {
      const l = m.sql<{ connexion_c: string }>("SELECT connexion_c FROM serveurs WHERE id = 'k-wordpress'")[0];
      return JSON.parse(await m.d(l.connexion_c, "serveurs:connexion")) as { cle: Record<string, string> };
    });
    expect(garde.cle).toEqual(WP);
    // Rien d'autre n'est corrigé par la porte : un identifiant avec « : » est refusé avant tout appel ; l'e-mail passe.
    const autre = await inscrire("cle-w11-wordpress-identifiant@exemple.fr");
    await viderJournal();
    expect((await appel("/applications/cle", autre.jeton, { application: "wordpress", cle: { ...WP, username: "Ada:Lovelace" } })).statut).toBe(400);
    expect(await horsModeles()).toEqual([]);
    expect((await appel("/applications/cle", autre.jeton, { application: "wordpress", cle: { ...WP, username: "redaction@exemple-client.ch" } })).statut).toBe(201);
    // Le relais et le Worker ne normalisent rien : une clé qui leur arrive avec des espaces est refusée.
    expect(await message(workerB().executer({ application: "wordpress", action: "list_posts", cle: { ...WP, password: groupes }, arguments: {} }))).toBe("clé invalide");
  });

  it("refuse les adresses piégées avant tout appel, à la porte et dans le Worker", async () => {
    const { jeton, titulaire } = await inscrire("cle-w11-wordpress-pieges@exemple.fr");
    await viderJournal();
    for (const website_url of PIEGES_PORTE) expect((await appel("/applications/cle", jeton, { application: "wordpress", cle: { ...WP, website_url } })).statut, website_url).toBe(400);
    expect(await dans(titulaire, async (m) => [m.sql("SELECT id FROM serveurs").length, m.reglage("cles_refusees_le")])).toEqual([0, null]);
    for (const website_url of ["https://127.0.0.1", "https://blog.internal", "http://blog.exemple-client.ch"])
      expect(await message(workerB().executer({ application: "wordpress", action: "list_posts", cle: { ...WP, website_url }, arguments: {} })), website_url).toBe("clé invalide");
    expect(await horsModeles()).toEqual([]);
  });

  it("une adresse gardée avec une barre finale : l'intégration et la sonde l'ôtent, chaque requête va à /wp-json sans double barre", async () => {
    const { jeton } = await inscrire("cle-w11-wordpress-barre@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "wordpress", cle: { ...WP, website_url: "https://blog.exemple-client.ch/" } })).statut).toBe(201);
    expect((await outil(jeton, "t_k-wordpress__get_post_by_id", { post_id: 7 })).actions[0]).toMatchObject({ decision: "lu" });
    expect((await horsModeles()).map((x) => x.chemin)).toEqual(["/wp-json/wp/v2/users/me", "/wp-json/wp/v2/posts/7"]);
  });

  it("une redirection n'est pas suivie, à la vérification comme dans une action ; un site sans API REST ou un 429 : injoignable, aucun refus compté", async () => {
    const { jeton, titulaire } = await inscrire("cle-w11-wordpress-redirection@exemple.fr");
    await regler({ redirection: { de: "blog.exemple-client.ch", vers: "https://boutique.autre-client.ch/wp-json/wp/v2/users/me" } });
    expect(await appel("/applications/cle", jeton, { application: "wordpress", cle: WP })).toMatchObject({ statut: 502, corps: { erreur: "application : injoignable" } });
    const r = await workerB().executer({ application: "wordpress", action: "list_posts", cle: WP, arguments: {} });
    expect(r.erreur).toBe(true);
    expect(r.texte).not.toContain(WP.password);
    expect((await horsModeles()).map((x) => x.hote)).not.toContain("boutique.autre-client.ch");
    await regler({ redirection: null, sansRest: true });
    expect(await appel("/applications/cle", jeton, { application: "wordpress", cle: WP })).toMatchObject({ statut: 502, corps: { erreur: "application : injoignable" } });
    await regler({ sansRest: false, limite: true });
    expect(await appel("/applications/cle", jeton, { application: "wordpress", cle: WP })).toMatchObject({ statut: 502, corps: { erreur: "application : injoignable" } });
    const [refusees, injoignables] = await dans(titulaire, async (m) => [m.reglage("cles_refusees_le"), m.reglage("cles_injoignables_le")]);
    expect(refusees).toBeNull();
    expect(JSON.parse(injoignables!)).toHaveLength(3);
    // Un site qui refuse la clé (401) : un refus, compté.
    await regler({ limite: false, retiree: true });
    expect(await appel("/applications/cle", jeton, { application: "wordpress", cle: WP })).toMatchObject({ statut: 400, corps: { erreur: "clé refusée par l'application" } });
    expect(JSON.parse((await dans(titulaire, async (m) => m.reglage("cles_refusees_le")))!)).toHaveLength(1);
  });

  it("la vérification lit la réponse : une clé qui n'arrive pas, un pare-feu, une page sans utilisateur, injoignables ; une erreur de WordPress, un refus", async () => {
    const { jeton, titulaire } = await inscrire("cle-w11-wordpress-sonde@exemple.fr");
    for (const wpSonde of ["nonConnecte", "pareFeu", "protectionServeur", "pageHtml", "sansId", "idTexte"]) {
      await regler({ wpSonde });
      expect(await appel("/applications/cle", jeton, { application: "wordpress", cle: WP }), wpSonde).toMatchObject({ statut: 502, corps: { erreur: "application : injoignable" } });
    }
    for (const wpSonde of ["desactive", "interdit"]) {
      await regler({ wpSonde });
      expect(await appel("/applications/cle", jeton, { application: "wordpress", cle: WP }), wpSonde).toMatchObject({ statut: 400, corps: { erreur: "clé refusée par l'application" } });
    }
    const [refusees, injoignables] = await dans(titulaire, async (m) => [m.reglage("cles_refusees_le"), m.reglage("cles_injoignables_le")]);
    expect(JSON.parse(refusees!)).toHaveLength(2);
    expect(JSON.parse(injoignables!)).toHaveLength(6);
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
    await regler({ wpSonde: null });
    expect((await appel("/applications/cle", jeton, { application: "wordpress", cle: WP })).statut).toBe(201);
  });

  it("un site qui recopie l'en-tête reçu dans son erreur : le Basic de l'identifiant et du mot de passe est masqué", async () => {
    await regler({ echo: true });
    const { texte } = await workerB().executer({ application: "wordpress", action: "list_posts", cle: WP, arguments: {} });
    const b64 = btoa(`${WP.username}:${WP.password}`);
    expect(texte).toContain("received Authorization: Basic [clé]");
    expect(texte).not.toContain(b64.replace(/=+$/, ""));
    expect(texte).not.toContain(b64.slice(4, 24));
  });

  it("aucune des deux ne prend l'identifiant d'un serveur du catalogue", () => {
    for (const id of ["pandadoc", "wordpress"]) expect(CATALOGUE.some((s) => s.id === id)).toBe(false);
  });
});

describe("W11 : les actions « both », une liste fermée par application", () => {
  it("MailerLite, Brevo et Invoice Ninja : leurs listes d'outils ne changent pas, aucune de leurs actions « both » n'est offerte ni faite", async () => {
    // Brevo et MailerLite : 20 outils depuis N2 (32 et 37 avant), leurs lectures et leurs écritures contrôlées seules.
    const both: [ApplicationsRpc, string, number, string[]][] = [
      [worker(), "brevo", 20, ["create_or_update_contact", "find_contact", "unsubscribe_contact", "send_transactional_email", "send_transactional_sms", "create_event"]],
      [
        worker(),
        "mailerlite",
        20,
        ["add_subscriber_to_group", "add_or_update_subscriber", "find_subscriber", "remove_subscriber_from_group", "list_subscribers", "unsubscribe_subscriber", "delete_subscriber", "list_groups", "create_group", "list_group_subscribers"],
      ],
      [workerB(), "invoiceninja", 59, ["create_client"]],
    ];
    for (const [w, application, n, noms] of both) {
      const offerts = (await w.outils({ application })).outils.map((o) => o.nom);
      expect(offerts, application).toHaveLength(n);
      for (const nom of noms) expect(offerts, `${application} ${nom}`).not.toContain(nom);
      expect(applicationCle(application)!.actionsAjoutees, application).toBeUndefined();
    }
    const brevo = LOT.find((x) => x.id === "brevo")!;
    expect(await message(worker().executer({ application: "brevo", action: "send_transactional_email", cle: brevo.cle, arguments: {} }))).toBe("outil tiers inconnu");
    expect(await message(workerB().executer({ application: "invoiceninja", action: "create_client", cle: NINJA_A, arguments: { name: "Essai" } }))).toBe("outil tiers inconnu");
    expect((await horsModeles()).filter((x) => x.hote === "api.brevo.com" || x.hote === "factures.exemple-client.ch")).toEqual([]);
  });
});
