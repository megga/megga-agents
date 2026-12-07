// Sous-lot 26.0b : l'interrupteur par application (APPLICATIONS_FERMEES). Un id ferme l'application pour tous les titulaires,
// dans les deux voies : chez le fournisseur de connexions (« c-<id> ») et à clé (« k-<id> »). Fermée, elle n'est ni
// proposée, ni branchée, ni offerte au modèle, ni appelée ; un compte déjà branché est gardé tel quel, suspendu, retirable,
// et tout remarche à la réouverture sans rien rebrancher. La liste est posée sur l'instance le temps d'un essai.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";
import * as tiers from "../src/titulaire/tiers";

type Json = Record<string, any>;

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

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

/** Le temps de `f`, ces applications fermées pour l'instance ; la liste d'avant remise ensuite. */
const fermees = <T>(titulaire: string, liste: string, f: (m: Magasin) => Promise<T>) =>
  dans(titulaire, async (m) => {
    const e = m.env as { APPLICATIONS_FERMEES?: string };
    const avant = e.APPLICATIONS_FERMEES;
    e.APPLICATIONS_FERMEES = liste;
    try {
      return await f(m);
    } finally {
      e.APPLICATIONS_FERMEES = avant;
    }
  });

const erreur = (p: Promise<unknown>) => p.then(() => "", (x: Error) => x.message);

type Ligne = { methode: string; hote: string; chemin: string; corps: string };
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as Ligne[];
const chezFournisseur = async () => (await journal()).filter((x) => x.hote === "composio.example");
const reglerFournisseur = (d: Json) => env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify(d) });
const reglerApplications = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
  await reglerFournisseur({ defaut: true });
  await reglerApplications({ defaut: true });
});
afterEach(async () => {
  await reglerFournisseur({ defaut: true });
  await reglerApplications({ defaut: true });
});

/** Brancher l'application « notes » chez le faux fournisseur de connexions : le lien, puis le retour avec son compte. */
async function brancherNotes(jeton: string) {
  const r = await appel("/applications", jeton, { slug: "notes" });
  expect(r.statut).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const etat = new URLSearchParams(JSON.parse((await chezFournisseur()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!.corps).callback_url.split("?")[1]).get("application")!;
  return { compte, etat, retour: () => appel("/applications/retour", jeton, { etat, compte, statut: "success" }) };
}

const BREVO = { secret_text: "xkeysib-cle-essai-brevo1" };

/** Ce que l'instance montre et offre d'un serveur, tel quel en base. */
const vu = (m: Magasin, id: string) => ({
  serveur: tiers.serveurs(m).find((x) => x.id === id),
  ouvrir: tiers.ouvrir(m)?.schema,
  outils: tiers.outilsTiers(m).filter((o) => o.nom.startsWith(`t_${id}__`)).length,
  ligne: m.sql<{ etat: string; outils: string; connexion_c: string | null }>("SELECT etat, outils, connexion_c FROM serveurs WHERE id = ?", id)[0],
});

describe("la liste des applications fermées", () => {
  it("des ids séparés par des virgules, espaces ignorés, en minuscules ; un id ferme les deux voies, jamais un serveur du catalogue", () => {
    expect([...tiers.applicationsFermees({ APPLICATIONS_FERMEES: " Notes ,brevo,, " })]).toEqual(["notes", "brevo"]);
    expect([...tiers.applicationsFermees({ APPLICATIONS_FERMEES: "" })]).toEqual([]);
    // Avec son préfixe : la même application, dans les deux voies.
    expect([...tiers.applicationsFermees({ APPLICATIONS_FERMEES: "c-hubspot, K-Stripe" })]).toEqual(["hubspot", "stripe"]);
    expect([...tiers.applicationsFermees({})]).toEqual([]);
    const e = { APPLICATIONS_FERMEES: "notes, Brevo" };
    expect(["c-notes", "k-notes", "c-brevo", "k-brevo", "c-autre", "notes", "essai"].map((id) => tiers.applicationFermee(e, id))).toEqual([true, true, true, true, false, false, false]);
  });
});

describe("fermer une application du fournisseur de connexions", () => {
  it("ni proposée, ni au catalogue, ni branchée ; un retour arrivé après la fermeture : le compte ouvert par le lien est retiré", async () => {
    const { jeton, titulaire } = await inscrire("fermee-c-proposer@exemple.fr");
    const b = await brancherNotes(jeton);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const r = await fermees(titulaire, "notes", async (m) => ({
      catalogue: (await tiers.applications(m)).applications.map((a) => a.slug),
      brancher: await erreur(tiers.brancherApplication(m, "notes")),
      proposer: await erreur(tiers.proposerConnexion(m, "notes")),
      proposerId: await erreur(tiers.proposerConnexion(m, "c-notes")),
      retour: await erreur(tiers.retourApplication(m, b.etat, b.compte, "success")),
      lignes: m.sql("SELECT id FROM serveurs").length,
    }));
    expect(r).toEqual({ catalogue: ["cle_api"], brancher: "application : fermée", proposer: "unknown app", proposerId: "unknown app", retour: "application : fermée", lignes: 0 });
    // Le compte ouvert par le lien est retiré chez le fournisseur : aucun accès n'y reste.
    expect((await chezFournisseur()).filter((x) => x.methode === "DELETE").map((x) => x.chemin.split("/").at(-1))).toContain(b.compte);
  });

  it("un compte déjà branché : gardé tel quel et suspendu (montré « fermee » avec ses outils), refusé à l'appel ; rouvert, il remarche sans rien rebrancher", async () => {
    const { jeton, titulaire } = await inscrire("fermee-c-suspendu@exemple.fr");
    await (await brancherNotes(jeton)).retour();
    const avant = await dans(titulaire, async (m) => vu(m, "c-notes"));
    expect(avant.serveur).toMatchObject({ etat: "actif" });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const ferme = await fermees(titulaire, "notes", async (m) => ({
      ...vu(m, "c-notes"),
      utilisable: tiers.utilisable(m, "t_c-notes__NOTES_LIRE"),
      appel: await erreur(tiers.appeler(m, "t_c-notes__NOTES_LIRE", { requete: "pain" })),
    }));
    expect(ferme).toEqual({
      serveur: { id: "c-notes", nom: "Notes", etat: "fermee", outils: JSON.parse(avant.ligne.outils).length },
      ouvrir: undefined,
      outils: 0,
      utilisable: false,
      appel: "application : fermée",
      // La ligne et la connexion chiffrée, telles quelles.
      ligne: avant.ligne,
    });
    expect(await chezFournisseur()).toEqual([]);
    // Rouvert : rien à rebrancher.
    const rouvert = await fermees(titulaire, "", async (m) => ({ ...vu(m, "c-notes"), appel: await tiers.appeler(m, "t_c-notes__NOTES_LIRE", { requete: "pain" }) }));
    expect(rouvert.serveur).toMatchObject({ etat: "actif" });
    expect(rouvert.outils).toBe(avant.outils);
    expect(rouvert.appel).toContain("Third-party result");
    expect((await chezFournisseur()).some((x) => x.chemin.endsWith("/tools/execute/NOTES_LIRE"))).toBe(true);
  });

  it("fermée, le titulaire la retire : la ligne part, le compte est retiré chez le fournisseur comme aujourd'hui", async () => {
    const { jeton, titulaire } = await inscrire("fermee-c-retirer@exemple.fr");
    const b = await brancherNotes(jeton);
    await b.retour();
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const r = await fermees(titulaire, "notes", async (m) => ({ retire: await tiers.retirer(m, "c-notes"), lignes: m.sql("SELECT id FROM serveurs").length }));
    expect(r).toEqual({ retire: { attente: [], acces: null }, lignes: 0 });
    expect((await chezFournisseur()).filter((x) => x.methode === "DELETE").map((x) => x.chemin.split("/").at(-1))).toContain(b.compte);
  });
});

describe("fermer une application à clé", () => {
  it("ni proposée, ni branchée, ni vérifiée chez l'éditeur ; un compte branché suspendu, refusé à l'appel, retirable ; rouvert, il remarche", async () => {
    const { jeton, titulaire } = await inscrire("fermee-k@exemple.fr");
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const avantBranchement = await fermees(titulaire, "brevo", async (m) => ({
      brancher: await erreur(tiers.brancherCle(m, "brevo", BREVO)),
      proposer: await erreur(tiers.proposerConnexion(m, "k-brevo")),
      offerte: tiers.serveurs(m).some((x) => x.id === "k-brevo"),
      proposeur: tiers.proposeur(m)?.description.includes("k-brevo"),
    }));
    expect(avantBranchement).toEqual({ brancher: "application : fermée", proposer: "unknown app", offerte: false, proposeur: false });
    // La clé n'est jamais partie chez l'éditeur pour être vérifiée.
    expect((await journal()).some((x) => x.hote === "api.brevo.com")).toBe(false);
    expect((await appel("/applications/cle", jeton, { application: "brevo", cle: BREVO })).statut).toBe(201);
    const avant = await dans(titulaire, async (m) => vu(m, "k-brevo"));
    const ferme = await fermees(titulaire, "brevo", async (m) => {
      const outil = (JSON.parse(vu(m, "k-brevo").ligne.outils) as { modele: string }[])[0].modele;
      return { ...vu(m, "k-brevo"), appel: await erreur(tiers.appeler(m, outil, {})), rebrancher: await erreur(tiers.brancherCle(m, "brevo", BREVO)) };
    });
    expect(ferme).toMatchObject({
      serveur: { id: "k-brevo", etat: "fermee", outils: JSON.parse(avant.ligne.outils).length },
      ouvrir: undefined,
      outils: 0,
      appel: "application : fermée",
      rebrancher: "application : fermée",
      ligne: avant.ligne,
    });
    // Rouverte : actif tel qu'avant ; puis fermée à nouveau, retirée avec sa clé.
    expect(await fermees(titulaire, "", async (m) => vu(m, "k-brevo"))).toEqual(avant);
    expect(await fermees(titulaire, "brevo", async (m) => ({ retire: await tiers.retirer(m, "k-brevo"), lignes: m.sql("SELECT id FROM serveurs").length }))).toEqual({ retire: { attente: [], acces: null }, lignes: 0 });
  });
});
