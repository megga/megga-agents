// C4.6c : Composio. Le titulaire branche lui-même ses applications par le lien de Composio, où il n'est qu'un identifiant
// opaque ; chaque application branchée passe par le même sas que les serveurs du catalogue (épinglage, filtre des arguments,
// plafond, chargement à la demande) ; une lecture seulement quand Composio la dit « lecture seule » et rien de destructif.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";
import { composioPermis, empreinte, gardesDe } from "../src/titulaire/tiers";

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

const outil = async (jeton: string, nom: string, entree: unknown) =>
  ((await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json).actions as Json[];

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

type Ligne = { methode: string; hote: string; chemin: string; corps: string; q: string };
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as Ligne[];
const chezComposio = async () => (await journal()).filter((x) => x.hote === "composio.example");
const regler = (d: Json) => env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify(d) });

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

/** Brancher l'application « notes » : le lien de Composio, puis le retour avec le compte qu'il a ouvert. */
async function brancherNotes(jeton: string) {
  const r = await appel("/applications", jeton, { slug: "notes" });
  expect(r.statut).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const etat = new URLSearchParams(JSON.parse((await chezComposio()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!.corps).callback_url.split("?")[1]).get("application")!;
  return { compte, etat, retour: (statut = "success", c = compte) => appel("/applications/retour", jeton, { etat, compte: c, statut }) };
}

describe("brancher une application (C4.6c)", () => {
  it("le catalogue de Composio, le lien au nom d'un identifiant opaque, le compte relu au retour, les outils gardés", async () => {
    const { jeton, titulaire } = await inscrire("c46c-brancher@exemple.fr");
    const cat = (await appel("/applications?recherche=no", jeton)).corps;
    expect(cat).toEqual({ applications: [{ slug: "notes", nom: "Notes", description: "Notes app.", etat: "non_branche" }] });
    const { compte, retour } = await brancherNotes(jeton);
    // Rien du titulaire ne part chez Composio : ni son nom, ni son adresse, ni son identifiant chez MEGGA.
    const parti = JSON.stringify(await chezComposio());
    expect(parti).not.toMatch(/Camille|exemple\.fr/);
    expect(parti).not.toContain(titulaire);
    expect((await retour()).corps).toEqual({ outils: 3 });
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "c-notes")).toEqual({ id: "c-notes", nom: "Notes", etat: "actif", outils: 3 });
    // Le compte gardé chiffré.
    const brut = await dans(titulaire, async (m) => JSON.stringify(m.sql("SELECT * FROM serveurs")));
    expect(brut).not.toContain(compte);
    // Le retour est à usage unique ; un lien pour une application déjà branchée est refusé.
    expect((await retour()).statut).toBe(400);
    expect((await appel("/applications", jeton, { slug: "notes" })).statut).toBe(400);
  });

  it("un retour qui ne correspond pas au lien ouvert, un échec chez Composio, un compte inactif : rien n'est branché", async () => {
    const { jeton } = await inscrire("c46c-retour@exemple.fr");
    let b = await brancherNotes(jeton);
    expect((await b.retour("success", "ca_999")).statut).toBe(400);
    b = await brancherNotes(jeton);
    expect((await b.retour("failed")).statut).toBe(400);
    b = await brancherNotes(jeton);
    await regler({ inactif: true });
    expect((await b.retour()).statut).toBe(400);
    expect(((await appel("/outils", jeton)).corps as Json[]).some((x) => x.id === "c-notes")).toBe(false);
  });

  it("une application sans connexion gérée par Composio, une application inconnue : refusées", async () => {
    const { jeton } = await inscrire("c46c-refus@exemple.fr");
    expect(await appel("/applications", jeton, { slug: "cle_api" })).toMatchObject({ statut: 400, corps: { erreur: "application : connexion non prise en charge" } });
    expect((await appel("/applications", jeton, { slug: "inconnue" })).statut).toBe(400);
    expect((await appel("/applications", jeton, { slug: "Pas Bon" })).statut).toBe(400);
  });
});

describe("dans le sas", () => {
  it("lecture seule selon Composio : lue seule ; une écriture, un outil destructif : proposés ; un outil retiré : absent", async () => {
    const { jeton } = await inscrire("c46c-sas@exemple.fr");
    await (await brancherNotes(jeton)).retour();
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    expect((await outil(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" }))[0]).toMatchObject({ decision: "lu" });
    const execution = (await chezComposio()).find((x) => x.chemin.endsWith("/tools/execute/NOTES_LIRE"))!;
    expect(JSON.parse(execution.corps)).toMatchObject({ arguments: { requete: "pain" } });
    expect(JSON.parse(execution.corps).user_id).toMatch(/^u_/);
    expect((await outil(jeton, "t_c-notes__NOTES_ECRIRE", { texte: "pain" }))[0]).toMatchObject({ decision: "proposer" });
    expect((await outil(jeton, "t_c-notes__NOTES_EFFACER", {}))[0]).toMatchObject({ decision: "proposer" });
    expect((await outil(jeton, "t_c-notes__NOTES_VIEUX", {}))[0]).toMatchObject({ decision: "refuser" });
  });

  // Relecture de la PR 331 : quand les règles de MEGGA rendent un genre plus strict, l'application déjà branchée ne se met
  // pas en pause ; l'appel décidé sur l'ancien genre ne part pas, le suivant est décidé sur le nouveau.
  it("un genre devenu plus strict par les règles de MEGGA : ni pause ni notification ; l'appel décidé sur l'ancien genre ne part pas", async () => {
    const { jeton, titulaire } = await inscrire("c46c-resserre@exemple.fr");
    await (await brancherNotes(jeton)).retour();
    // Les règles d'avant : NOTES_ECRIRE était une lecture.
    await dans(titulaire, async (m) => {
      const outils = gardesDe(m, "c-notes").map((x) => (x.nom === "NOTES_ECRIRE" ? { ...x, genre: "lire" as const } : x));
      m.sql("UPDATE serveur_outils SET outil = ? WHERE serveur = 'c-notes' AND modele = 't_c-notes__NOTES_ECRIRE'", JSON.stringify(outils.find((x) => x.nom === "NOTES_ECRIRE")));
      m.sql("UPDATE serveurs SET empreinte = ? WHERE id = 'c-notes'", await empreinte(outils));
    });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const premier = (await outil(jeton, "t_c-notes__NOTES_ECRIRE", { texte: "pain" }))[0];
    expect(premier.decision).not.toBe("proposer");
    expect((await chezComposio()).some((x) => x.chemin.endsWith("/tools/execute/NOTES_ECRIRE"))).toBe(false);
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "c-notes")).toMatchObject({ etat: "actif" });
    expect(((await appel("/notifications", jeton)).corps as Json[]).map((n) => n.texte).join()).not.toContain("a changé");
    const genre = await dans(titulaire, async (m) => gardesDe(m, "c-notes").find((x) => x.nom === "NOTES_ECRIRE")!.genre);
    expect(genre).toBe("engager");
    // Le suivant : décidé sur le nouveau genre, proposé.
    expect((await outil(jeton, "t_c-notes__NOTES_ECRIRE", { texte: "pain" }))[0]).toMatchObject({ decision: "proposer" });
    // Les autres outils continuent : la lecture part toujours seule.
    expect((await outil(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" }))[0]).toMatchObject({ decision: "lu" });
  });

  it("le modèle n'en voit qu'un nom, ouvert à la demande", async () => {
    const { jeton } = await inscrire("c46c-ouvrir@exemple.fr");
    await (await brancherNotes(jeton)).retour();
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await appel("/messages", jeton, { texte: `OUTIL ouvrir_service ${JSON.stringify({ service: "c-notes" })}` });
    const requetes = (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => (JSON.parse(x.corps).tools as Json[]).map((t) => t.name));
    expect(requetes[0]).toContain("ouvrir_service");
    expect(requetes[0].some((n: string) => n.startsWith("t_"))).toBe(false);
    expect(requetes[1]).toEqual(expect.arrayContaining(["t_c-notes__NOTES_LIRE", "t_c-notes__NOTES_ECRIRE"]));
  });

  it("un compte qui n'est plus actif chez Composio : à rebrancher, le titulaire prévenu ; rebranché, l'ancien compte retiré", async () => {
    const { jeton } = await inscrire("c46c-perdu@exemple.fr");
    const premier = await brancherNotes(jeton);
    await premier.retour();
    await regler({ inactif: true });
    expect((await outil(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" }))[0]).toMatchObject({ decision: "refuser" });
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "c-notes")).toMatchObject({ etat: "a_rebrancher" });
    expect(((await appel("/notifications", jeton)).corps as Json[]).map((n) => n.texte)).toContain("Notes : la connexion est à refaire.");
    await regler({ inactif: false });
    const second = await brancherNotes(jeton);
    expect((await second.retour()).corps).toEqual({ outils: 3 });
    expect((await chezComposio()).some((x) => x.methode === "DELETE" && x.chemin.endsWith(`/connected_accounts/${premier.compte}`))).toBe(true);
    expect((await outil(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" }))[0]).toMatchObject({ decision: "lu" });
  });

  it("retirer : le compte retiré chez Composio aussi", async () => {
    const { jeton } = await inscrire("c46c-retirer@exemple.fr");
    const b = await brancherNotes(jeton);
    await b.retour();
    expect((await appel("/outils/retirer", jeton, { id: "c-notes" })).statut).toBe(200);
    expect((await chezComposio()).some((x) => x.methode === "DELETE" && x.chemin.endsWith(`/connected_accounts/${b.compte}`))).toBe(true);
    expect(((await appel("/outils", jeton)).corps as Json[]).some((x) => x.id === "c-notes")).toBe(false);
  });
});

describe("aucun accès laissé chez Composio", () => {
  const supprimes = async () => (await chezComposio()).filter((x) => x.methode === "DELETE").map((x) => ({ compte: x.chemin.split("/").at(-1), revoquer: x.q.includes("revoke_on_delete=true") }));

  it("un lien remplacé, un retour refusé, un compte d'un autre : le compte ouvert est retiré chez Composio, accès compris", async () => {
    const { jeton } = await inscrire("c46c-laisse@exemple.fr");
    const premier = await brancherNotes(jeton);
    const second = await brancherNotes(jeton);
    expect(await supprimes()).toContainEqual({ compte: premier.compte, revoquer: true });
    expect((await second.retour("failed")).statut).toBe(400);
    expect(await supprimes()).toContainEqual({ compte: second.compte, revoquer: true });
    const troisieme = await brancherNotes(jeton);
    await regler({ autre: true });
    expect((await troisieme.retour()).statut).toBe(400);
    expect(await supprimes()).toContainEqual({ compte: troisieme.compte, revoquer: true });
    expect(((await appel("/outils", jeton)).corps as Json[]).some((x) => x.id === "c-notes")).toBe(false);
  });

  // L'API ne rend plus l'utilisateur à cette lecture (référence v3.1, champ abandonné) : un compte sans lui reste accepté,
  // et compté ; un compte d'un autre reste refusé (l'essai d'au-dessus).
  it("un retour dont le compte ne nomme pas son utilisateur : accepté et compté, jamais refusé faute du champ", async () => {
    const { jeton, titulaire } = await inscrire("c46c-sans-utilisateur@exemple.fr");
    const b = await brancherNotes(jeton);
    await regler({ sansUtilisateur: true });
    expect((await b.retour()).corps).toEqual({ outils: 3 });
    expect(await dans(titulaire, async (m) => m.compte("SELECT valeur AS n FROM compteurs WHERE nom = 'composio_sans_utilisateur'"))).toBe(1);
  });

  it("effacer le clone retire chez Composio chaque application branchée et chaque connexion commencée", async () => {
    const { jeton, titulaire } = await inscrire("c46c-effacer@exemple.fr");
    const b = await brancherNotes(jeton);
    await b.retour();
    const recu = await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => (o as unknown as { effacer: () => Promise<Json> }).effacer());
    expect(recu).toMatchObject({ efface: true, composio: "retire" });
    expect(await supprimes()).toContainEqual({ compte: b.compte, revoquer: true });
  });

  it("un compte disparu chez Composio : à rebrancher, jamais « outil inconnu » sans fin", async () => {
    const { jeton } = await inscrire("c46c-disparu@exemple.fr");
    await (await brancherNotes(jeton)).retour();
    await regler({ disparu: true });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    expect((await outil(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" }))[0]).toMatchObject({ decision: "refuser" });
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "c-notes")).toMatchObject({ etat: "a_rebrancher" });
    // Relu avant d'être dit perdu (sous-lot 26.0b) : la lecture du compte suit l'exécution.
    expect((await chezComposio()).some((x) => x.methode === "GET" && /\/connected_accounts\/ca_\w+$/.test(x.chemin))).toBe(true);
  });

  it("chaque appel parti compte dans le plafond du mois", async () => {
    const { jeton, titulaire } = await inscrire("c46c-plafond@exemple.fr");
    await (await brancherNotes(jeton)).retour();
    await outil(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" });
    expect(await dans(titulaire, async (m) => m.reglage(`tiers_mois:${new Date().toISOString().slice(0, 7)}`))).toBe("1");
  });
});

describe("la seconde relecture (C4.6c)", () => {
  const supprimes = async () => (await chezComposio()).filter((x) => x.methode === "DELETE").map((x) => x.chemin.split("/").at(-1));

  it("une panne après un retour accepté retire le compte chez Composio ; rien n'est branché", async () => {
    const { jeton } = await inscrire("c46c-panne@exemple.fr");
    const b = await brancherNotes(jeton);
    await regler({ outilsPanne: true });
    expect((await b.retour()).statut).toBe(502);
    expect(await supprimes()).toContain(b.compte);
    expect(((await appel("/outils", jeton)).corps as Json[]).some((x) => x.id === "c-notes")).toBe(false);
  });

  it("un échec revenu sans compte : l'essai est clos, son compte retiré", async () => {
    const { jeton } = await inscrire("c46c-sans-compte@exemple.fr");
    const b = await brancherNotes(jeton);
    expect((await appel("/applications/retour", jeton, { etat: b.etat, statut: "failed" })).statut).toBe(400);
    expect(await supprimes()).toContain(b.compte);
  });

  it("la clé de MEGGA refusée par Composio : une panne de MEGGA (502), jamais un refus du titulaire", async () => {
    const { jeton } = await inscrire("c46c-cle@exemple.fr");
    await regler({ cle: false });
    expect(await appel("/applications", jeton)).toMatchObject({ statut: 502, corps: { erreur: "application : clé de MEGGA refusée" } });
  });

  it("un retrait qui échoue est réessayé ; l'effacement retire aussi une connexion commencée", async () => {
    const { jeton, titulaire } = await inscrire("c46c-reessai@exemple.fr");
    const b = await brancherNotes(jeton);
    await b.retour();
    await regler({ suppressionPanne: true });
    expect((await appel("/outils/retirer", jeton, { id: "c-notes" })).statut).toBe(200);
    await regler({ suppressionPanne: false });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await appel("/applications", jeton);
    expect(await supprimes()).toContain(b.compte);
    const commencee = await brancherNotes(jeton);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const recu = await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => (o as unknown as { effacer: () => Promise<Json> }).effacer());
    expect(recu).toMatchObject({ composio: "retire" });
    expect(await supprimes()).toContain(commencee.compte);
  });
});

describe("ouvert à qui", () => {
  it("Composio refermé : une application déjà branchée n'est plus offerte, ni ouverte, ni appelée ; elle se retire", async () => {
    const { jeton, titulaire } = await inscrire("c46c-referme@exemple.fr");
    await (await brancherNotes(jeton)).retour();
    const vu = await dans(titulaire, async (m) => {
      const t = await import("../src/titulaire/tiers");
      const avant = m.env.COMPOSIO;
      (m.env as { COMPOSIO?: string }).COMPOSIO = "ferme";
      try {
        const appel = await t.appeler(m, "t_c-notes__NOTES_LIRE", { requete: "pain" }).then(() => "", (e: Error) => e.message);
        return { ouvrir: t.ouvrir(m), outils: t.outilsTiers(m).length, etat: t.serveurs(m).find((x) => x.id === "c-notes")?.etat, appel };
      } finally {
        (m.env as { COMPOSIO?: string }).COMPOSIO = avant;
      }
    });
    expect(vu).toEqual({ ouvrir: null, outils: 0, etat: "hors_catalogue", appel: "outil tiers inconnu : serveur retiré" });
  });

  it("fermé par défaut ; en essai, seulement les titulaires nommés ; ouvert, à tous", () => {
    expect(composioPermis({}, "t_1")).toBe(false);
    expect(composioPermis({ COMPOSIO: "ferme" }, "t_1")).toBe(false);
    expect(composioPermis({ COMPOSIO: "essai", COMPOSIO_TITULAIRES: "t_2, t_1" }, "t_1")).toBe(true);
    expect(composioPermis({ COMPOSIO: "essai", COMPOSIO_TITULAIRES: "t_2" }, "t_1")).toBe(false);
    expect(composioPermis({ COMPOSIO: "essai" }, "t_1")).toBe(false);
    expect(composioPermis({ COMPOSIO: "ouvert" }, "t_1")).toBe(true);
  });

  it("niveau strict : ni le catalogue, ni un branchement", async () => {
    const { jeton, titulaire } = await inscrire("c46c-strict@exemple.fr");
    await dans(titulaire, async (m) => {
      const { lireConfig } = await import("../commun/config");
      const c = m.config();
      m.poserConfig(lireConfig({ ...c, clone: { ...c.clone, niveau: "strict" } }));
    });
    expect((await appel("/applications", jeton)).statut).toBe(400);
    expect((await appel("/applications", jeton, { slug: "notes" })).statut).toBe(400);
  });
});

describe("la lecture bornée du relais (sous-lot 26.0b)", () => {
  it("une réponse du fournisseur de connexions au-delà de 1 Mo, annoncée ou en flux sans longueur : refusée ; un appel d'outil reste incertain", async () => {
    const { titulaire } = await inscrire("c46c-geant@exemple.fr");
    for (const geant of ["annonce", "flux"]) {
      await regler({ geant });
      const vu = await dans(titulaire, async (m) => ({
        outils: await m.env.RELAIS.outilsComposio({ toolkit: "notes" }).then(() => "", (e: Error) => e.message),
        appel: await m.env.RELAIS.appelerComposio({ outil: "NOTES_LIRE", utilisateur: "u_essaigeant1", compte: "ca_1", arguments: {} }).then(() => "", (e: Error) => e.message),
      }));
      expect(vu, geant).toEqual({ outils: "application : service indisponible (200)", appel: "incertain : l'application n'a pas répondu" });
    }
    // Une réponse ordinaire passe.
    await regler({ geant: null });
    expect((await dans(titulaire, async (m) => m.env.RELAIS.outilsComposio({ toolkit: "notes" }))).outils.length).toBeGreaterThan(0);
  });
});

describe("le fournisseur de connexions, tel que relevé le 08.12.2026 (sous-lot 26.0b)", () => {
  it("une application d'un autre type que « api » (un serveur MCP chez lui, « MCP », un type inconnu) : ni proposée, ni branchée", async () => {
    const { jeton, titulaire } = await inscrire("c46c-mcp@exemple.fr");
    const cat = await dans(titulaire, async (m) => m.env.RELAIS.applicationsComposio({ recherche: "notes" }));
    expect(cat.applications.map((a) => a.slug)).toEqual(["notes"]);
    for (const slug of ["notes_mcp", "notes_mcp2", "notes_autre"])
      expect(await appel("/applications", jeton, { slug })).toMatchObject({ statut: 400, corps: { erreur: "application : connexion non prise en charge" } });
    expect((await chezComposio()).some((x) => x.chemin.endsWith("/connected_accounts/link"))).toBe(false);
  });

  it("une erreur d'exécution lue par son slug ou son code, avant le statut ; un corps sans eux : le statut", async () => {
    const { titulaire } = await inscrire("c46c-erreurs@exemple.fr");
    const compte = await dans(titulaire, async (m) => (await m.env.RELAIS.lienComposio({ toolkit: "notes", utilisateur: "u_essaierreurs1", etat: "e".repeat(32) })).compte);
    const executer = (d: { utilisateur?: string; outil?: string; version?: string } = {}) =>
      dans(titulaire, async (m) =>
        m.env.RELAIS.appelerComposio({ outil: d.outil ?? "NOTES_LIRE", utilisateur: d.utilisateur ?? "u_essaierreurs1", compte, arguments: {}, ...(d.version ? { version: d.version } : {}) }).then(
          () => "",
          (e: Error) => e.message,
        ),
      );
    expect(await executer()).toBe("");
    await regler({ inactif: true });
    expect(await executer()).toBe("application : connexion à refaire");
    await regler({ inactif: false, initialisation: true });
    expect(await executer()).toBe("application : connexion à refaire");
    // Disparu : l'instance le relit avant de le dire perdu.
    await regler({ initialisation: false, disparu: true });
    expect(await executer()).toBe("application : compte introuvable");
    await regler({ disparu: false });
    // Le compte d'un autre titulaire : jamais une panne.
    expect(await executer({ utilisateur: "u_quelquunautre1" })).toBe("application : compte étranger");
    // Une version inconnue : l'outil est inconnu.
    expect(await executer({ version: "20251201_00" })).toBe("outil tiers inconnu");
    // Une version mal formée, ou « latest » (toute casse), ne part pas.
    for (const version of ["../x", "latest", "LATEST", "Latest"]) expect(await executer({ version })).toBe("demande invalide");
    // Un 404 ou un 410 sans slug ni code : l'outil est inconnu.
    for (const executionErreur of [404, 410]) {
      await regler({ executionErreur });
      expect(await executer()).toBe("outil tiers inconnu");
    }
    await regler({ executionErreur: null });
    // Un corps sans slug ni code : le repli sur le statut.
    await regler({ executionPanne: true });
    expect(await executer()).toBe("application : service indisponible (503)");
  });

  it("la version de la liste relue part avec l'appel ; une nouvelle, aux mêmes outils, part avec le suivant ; rien n'est gardé", async () => {
    const { jeton, titulaire } = await inscrire("c46c-version@exemple.fr");
    await (await brancherNotes(jeton)).retour();
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    expect((await outil(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" }))[0]).toMatchObject({ decision: "lu" });
    const envoyee = async () => JSON.parse((await chezComposio()).filter((x) => x.chemin.endsWith("/tools/execute/NOTES_LIRE")).at(-1)!.corps).version;
    expect(await envoyee()).toBe("20261208_00");
    // Une version nouvelle, mêmes outils : ni pause, la nouvelle envoyée (le faux refuse toute autre version).
    await regler({ version: "20261215_00" });
    expect((await outil(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" }))[0]).toMatchObject({ decision: "lu" });
    expect(await envoyee()).toBe("20261215_00");
    expect(await dans(titulaire, async (m) => m.compte("SELECT count(*) AS n FROM reglages WHERE cle LIKE 'tiers_version%'"))).toBe(0);
    expect(await dans(titulaire, async (m) => m.compte("SELECT count(*) AS n FROM compteurs WHERE nom = 'tiers_version_absente'"))).toBe(0);
  });

  it("sans version chez le fournisseur, ou « latest » : l'appel part sans, compté une fois par appel, jamais bloqué", async () => {
    const { jeton, titulaire } = await inscrire("c46c-sans-version@exemple.fr");
    await regler({ version: null });
    await (await brancherNotes(jeton)).retour();
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    expect((await outil(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" }))[0]).toMatchObject({ decision: "lu" });
    const absentes = () => dans(titulaire, async (m) => m.compte("SELECT valeur AS n FROM compteurs WHERE nom = 'tiers_version_absente'"));
    expect(await absentes()).toBe(1);
    await regler({ version: "latest" });
    expect((await dans(titulaire, async (m) => m.env.RELAIS.outilsComposio({ toolkit: "notes" }))).version).toBeUndefined();
    expect((await outil(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" }))[0]).toMatchObject({ decision: "lu" });
    expect(await absentes()).toBe(2);
    for (const x of (await chezComposio()).filter((x) => x.chemin.endsWith("/tools/execute/NOTES_LIRE"))) expect(JSON.parse(x.corps)).not.toHaveProperty("version");
  });

  it("le compte d'un autre titulaire (1812) : à rebrancher, oublié ici, jamais retiré chez le fournisseur, compté", async () => {
    const { jeton, titulaire } = await inscrire("c46c-etranger@exemple.fr");
    const b = await brancherNotes(jeton);
    await b.retour();
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await regler({ etrangers: [b.compte] });
    expect((await outil(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" }))[0]).toMatchObject({ decision: "refuser" });
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "c-notes")).toMatchObject({ etat: "a_rebrancher" });
    expect(await dans(titulaire, async (m) => m.compte("SELECT valeur AS n FROM compteurs WHERE nom = 'composio_compte_etranger'"))).toBe(1);
    expect(await dans(titulaire, async (m) => m.compte("SELECT count(*) AS n FROM serveurs WHERE id = 'c-notes' AND connexion_c IS NULL"))).toBe(1);
    // Rebranché, puis le clone effacé : jamais un retrait de ce compte.
    await regler({ etrangers: [] });
    expect((await (await brancherNotes(jeton)).retour()).corps).toEqual({ outils: 3 });
    await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => (o as unknown as { effacer: () => Promise<Json> }).effacer());
    expect((await chezComposio()).some((x) => x.methode === "DELETE" && x.chemin.endsWith(`/connected_accounts/${b.compte}`))).toBe(false);
  });

  it("rebranché, l'ancien compte : retiré s'il est relu à ce titulaire, seulement oublié s'il est à un autre", async () => {
    const { jeton, titulaire } = await inscrire("c46c-ancien@exemple.fr");
    const premier = await brancherNotes(jeton);
    await premier.retour();
    await regler({ inactif: true });
    expect((await outil(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" }))[0]).toMatchObject({ decision: "refuser" });
    await regler({ inactif: false, etrangers: [premier.compte] });
    expect((await (await brancherNotes(jeton)).retour()).corps).toEqual({ outils: 3 });
    expect((await chezComposio()).some((x) => x.methode === "DELETE" && x.chemin.endsWith(`/connected_accounts/${premier.compte}`))).toBe(false);
    expect(await dans(titulaire, async (m) => m.compte("SELECT valeur AS n FROM compteurs WHERE nom = 'composio_ancien_oublie'"))).toBe(1);
    expect((await outil(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" }))[0]).toMatchObject({ decision: "lu" });
  });

  it("rebranché, l'ancien compte relu sans utilisateur : retiré, il vient de nos liens", async () => {
    const { jeton } = await inscrire("c46c-ancien-muet@exemple.fr");
    const premier = await brancherNotes(jeton);
    await premier.retour();
    await regler({ inactif: true });
    expect((await outil(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" }))[0]).toMatchObject({ decision: "refuser" });
    await regler({ inactif: false, sansUtilisateur: true });
    expect((await (await brancherNotes(jeton)).retour()).corps).toEqual({ outils: 3 });
    expect((await chezComposio()).some((x) => x.methode === "DELETE" && x.chemin.endsWith(`/connected_accounts/${premier.compte}`))).toBe(true);
  });

  it("un refus relu sur un compte actif mais à un autre titulaire : traité comme un compte étranger, jamais retiré", async () => {
    const { jeton, titulaire } = await inscrire("c46c-relu-autre@exemple.fr");
    const b = await brancherNotes(jeton);
    await b.retour();
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await regler({ autre: true, executionErreur: 404 });
    expect((await outil(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" }))[0]).toMatchObject({ decision: "refuser" });
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "c-notes")).toMatchObject({ etat: "a_rebrancher" });
    expect(await dans(titulaire, async (m) => m.compte("SELECT valeur AS n FROM compteurs WHERE nom = 'composio_compte_etranger'"))).toBe(1);
    expect((await chezComposio()).some((x) => x.methode === "DELETE")).toBe(false);
  });

  it("une liste à plusieurs versions : refusée comme une panne passagère, jamais amputée", async () => {
    const { titulaire } = await inscrire("c46c-melange@exemple.fr");
    await regler({ melange: true });
    await expect(dans(titulaire, async (m) => m.env.RELAIS.outilsComposio({ toolkit: "notes" }))).rejects.toThrow("application : service indisponible (versions mêlées)");
  });
});
