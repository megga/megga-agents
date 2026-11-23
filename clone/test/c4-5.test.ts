// C4.5 : Outlook, par Microsoft Graph, sur le modèle de Google. Une seule boîte à la fois ; la lecture, puis les actions par
// une autorisation de plus ; une action n'est dite faite que confirmée par Microsoft ; un mail n'est jamais envoyé deux
// fois ; débrancher efface les jetons sans rien demander à Microsoft.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { versGmail } from "../src/titulaire/boite";
import { faire } from "../src/titulaire/faire";
import type { Magasin } from "../src/titulaire/magasin";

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

const outil = async (jeton: string, nom: string, entree: unknown) =>
  ((await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json).actions.find((a: Json) => a.outil === nom);

async function brancher(jeton: string, service: string, code: string, ecriture = false) {
  const u = new URL((await appel("/comptes/lien", jeton, { service, ...(ecriture ? { ecriture: true } : {}) })).corps.url);
  const r = await appel("/comptes/retour", jeton, { code, etat: u.searchParams.get("state") });
  return { url: u, statut: r.statut, corps: r.corps };
}

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

type Ligne = { methode: string; hote: string; chemin: string; q: string; corps: string; prefer?: string };
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as Ligne[];
const chezMicrosoft = async () => (await journal()).filter((x) => /microsoft\.example$/.test(x.hote));
const ecrituresMicrosoft = async () => (await chezMicrosoft()).filter((x) => x.hote === "graph.microsoft.example" && x.methode !== "GET");

async function fenetrePassee(titulaire: string) {
  await dans(titulaire, async (m) => {
    m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'envoi'");
  });
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}

/** Les échéances d'un genre, jouées l'une après l'autre par l'alarme. */
async function jouer(titulaire: string, genre: string, tours = 20) {
  for (let i = 0; i < tours; i++) {
    const reste = await dans(titulaire, async (m) => {
      m.sql("UPDATE echeances SET quand = 0 WHERE genre = ? AND quand < ?", genre, Date.now() + 2 * 86_400_000);
      return m.sql<{ n: number }>("SELECT COUNT(*) AS n FROM echeances WHERE genre = ? AND quand = 0", genre)[0].n;
    });
    if (!reste) return;
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
  }
}

/** Outlook branché, en lecture et pour agir (mails et agenda). */
async function toutBrancher(jeton: string) {
  await brancher(jeton, "outlook", "code-outlook");
  await brancher(jeton, "outlook", "code-outlook-ecriture", true);
  await brancher(jeton, "outlook_agenda", "code-outlook-agenda");
  await brancher(jeton, "outlook_agenda", "code-outlook-agenda-ecriture", true);
}

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("brancher Outlook (C4.5)", () => {
  it("la lecture d'abord, avec PKCE, sur le locataire commun ; les accès gardés tels que Microsoft les accorde", async () => {
    const { jeton } = await inscrire("c45-brancher@exemple.fr");
    const b = await brancher(jeton, "outlook", "code-outlook");
    expect(b.url.origin + b.url.pathname).toBe("https://login.microsoft.example/common/oauth2/v2.0/authorize");
    expect(b.url.searchParams.get("scope")).toBe("openid email offline_access User.Read Mail.Read");
    expect(b.url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(b.url.searchParams.get("redirect_uri")).toBe("https://app.megga.ai/api/clone/microsoft");
    expect(b).toMatchObject({ statut: 200, corps: { services: ["outlook"] } });
    // L'échange : le vérificateur PKCE et le secret de MEGGA, au relais seulement.
    const echange = (await chezMicrosoft()).find((x) => x.chemin.endsWith("/token"));
    expect(new URLSearchParams(echange!.corps).get("code_verifier")).toMatch(/^[A-Za-z0-9_-]{64}$/);
    const comptes = (await appel("/accueil", jeton)).corps.comptes as Json[];
    expect(comptes).toEqual([{ service: "outlook", etat: "branche", compte: "camille@outlook.example", agir: false }]);
    // L'agenda ensuite : le jeton neuf ne redit pas l'accès aux mails, qui reste.
    expect((await brancher(jeton, "outlook_agenda", "code-outlook-agenda")).corps.services).toEqual(["outlook", "outlook_agenda"]);
    // Agir : une autorisation de plus ; refusée chez Microsoft, rien ne change.
    const refus = await brancher(jeton, "outlook", "code-outlook-ecriture-refusee", true);
    expect(refus.url.searchParams.get("scope")).toContain("Mail.ReadWrite Mail.Send");
    expect(refus.statut).toBe(400);
    expect((await brancher(jeton, "outlook", "code-outlook-ecriture", true)).statut).toBe(200);
    expect(((await appel("/accueil", jeton)).corps.comptes as Json[]).find((c) => c.service === "outlook")).toMatchObject({ agir: true });
  });

  it("une seule boîte à la fois : Gmail refusé tant qu'Outlook est branché, et l'inverse", async () => {
    const { jeton } = await inscrire("c45-une-boite@exemple.fr");
    await brancher(jeton, "outlook", "code-outlook");
    const r = await appel("/comptes/lien", jeton, { service: "gmail" });
    expect([r.statut, r.corps.erreur]).toEqual([400, "une autre boîte est déjà branchée : la débrancher d'abord"]);
    // Débrancher Outlook : rien n'est demandé à Microsoft (aucune révocation), les jetons sont effacés.
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    expect((await appel("/comptes/microsoft", jeton, undefined, "DELETE")).corps).toEqual({ revoque: true });
    expect(await chezMicrosoft()).toEqual([]);
    expect((await appel("/accueil", jeton)).corps.comptes).toEqual([]);
    expect((await brancher(jeton, "gmail", "code-gmail")).statut).toBe(200);
    expect((await appel("/comptes/lien", jeton, { service: "outlook" })).statut).toBe(400);
    expect((await appel("/comptes/microsoft", jeton, undefined, "DELETE")).statut).toBe(400);
  });

  it("un lien d'Outlook demandé avant le branchement de Gmail : son retour est refusé", async () => {
    const { jeton } = await inscrire("c45-course@exemple.fr");
    const u = new URL((await appel("/comptes/lien", jeton, { service: "outlook" })).corps.url);
    // Le lien de Gmail remplace celui d'Outlook (un seul en attente) : l'ancien état ne vaut plus rien.
    await brancher(jeton, "gmail", "code-gmail");
    const r = await appel("/comptes/retour", jeton, { code: "code-outlook", etat: u.searchParams.get("state") });
    expect(r.statut).toBe(400);
    expect(((await appel("/accueil", jeton)).corps.comptes as Json[]).map((c) => c.service)).toEqual(["gmail"]);
  });

  it("un autre compte Microsoft que celui branché est refusé ; un accès décoché n'est pas gardé", async () => {
    const { jeton } = await inscrire("c45-autre@exemple.fr");
    expect((await brancher(jeton, "outlook", "code-outlook-sans-acces")).statut).toBe(400);
    expect((await appel("/accueil", jeton)).corps.comptes).toEqual([]);
    await brancher(jeton, "outlook", "code-outlook");
    const r = await brancher(jeton, "outlook_agenda", "code-outlook-autre");
    expect([r.statut, r.corps.erreur]).toEqual([400, "autorisation invalide : un autre compte Microsoft est déjà branché"]);
  });

  it("le jeton de longue durée remplacé à chaque renouvellement ; retiré chez Microsoft, le compte est à rebrancher", async () => {
    const { jeton, titulaire } = await inscrire("c45-renouveler@exemple.fr");
    await brancher(jeton, "outlook", "code-outlook-revoque");
    const expirer = () => dans(titulaire, async (m) => {
      const l = m.sql<{ jetons_c: string }>("SELECT jetons_c FROM comptes WHERE fournisseur = 'microsoft'")[0];
      const j = JSON.parse(await m.d(l.jetons_c, "comptes:microsoft"));
      m.sql("UPDATE comptes SET jetons_c = ? WHERE fournisseur = 'microsoft'", await m.c(JSON.stringify({ ...j, expire: 0 }), "comptes:microsoft"));
    });
    await expirer();
    expect((await outil(jeton, "chercher_mails", {})).decision).toBe("lu");
    const renouvellement = (await chezMicrosoft()).filter((x) => x.chemin.endsWith("/token")).at(-1)!;
    expect(new URLSearchParams(renouvellement.corps).get("refresh_token")).toBe("ms-rt-code-outlook-revoque");
    // Les mêmes accès qu'avant, jamais plus.
    expect(new URLSearchParams(renouvellement.corps).get("scope")).toBe("openid email offline_access User.Read Mail.Read");
    const garde = await dans(titulaire, async (m) => JSON.parse(await m.d(m.sql<{ jetons_c: string }>("SELECT jetons_c FROM comptes")[0].jetons_c, "comptes:microsoft")));
    expect(garde.renouvellement).toBe("ms-rt2-code-outlook-revoque");
    // Le nouveau jeton est retiré chez Microsoft : le compte passe à rebrancher, rien ne se lit plus.
    await expirer();
    const a = await outil(jeton, "chercher_mails", {});
    expect(a.decision).toBe("refuser");
    expect(((await appel("/accueil", jeton)).corps.comptes as Json[])[0]).toMatchObject({ service: "outlook", etat: "a_rebrancher" });
    // Les sources disent Outlook, même à rebrancher (jamais « Rebrancher Gmail »).
    expect(((await appel("/sources", jeton)).corps as Json[]).map((x) => x.service)).toEqual(["outlook", "outlook", "outlook_agenda"]);
  });
});

describe("lire Outlook", () => {
  it("chercher et lire : la vraie boîte, sans les brouillons ; rien chez Google", async () => {
    const { jeton } = await inscrire("c45-lire@exemple.fr");
    await brancher(jeton, "outlook", "code-outlook");
    const r = (await appel("/messages", jeton, { texte: `OUTIL chercher_mails ${JSON.stringify({ de: "julie" })}` })).corps as Json;
    expect(r.actions[0]).toMatchObject({ outil: "chercher_mails", decision: "lu" });
    const recherche = (await chezMicrosoft()).find((x) => x.chemin === "/v1.0/me/messages" && x.q.includes("search"))!;
    expect(new URLSearchParams(recherche.q).get("$search")).toBe('"from:julie"');
    const j = await journal();
    expect(j.some((x) => /google\.example$/.test(x.hote))).toBe(false);
  });

  it("chercher : ni brouillon ni indésirable ; les identifiants immuables à chaque appel", async () => {
    const { jeton, titulaire } = await inscrire("c45-lire-propre@exemple.fr");
    await brancher(jeton, "outlook", "code-outlook");
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await appel("/messages", jeton, { texte: `OUTIL chercher_mails ${JSON.stringify({})}` });
    const l = await dans(titulaire, async (m) => m.sql<{ externe: string; corps_c: string }>("SELECT externe, corps_c FROM mails WHERE source = 'outil'"));
    const externes = l.map((x) => x.externe);
    expect(externes).toContain("ms-recu-1");
    expect(externes).not.toContain("ms-indesirable");
    expect(externes).not.toContain("ms-brouillon-0");
    // Jamais le corps.
    expect(await dans(titulaire, async (m) => Promise.all(l.map((x) => m.d(x.corps_c, "mails:corps"))))).toEqual(l.map(() => ""));
    const graphe = (await chezMicrosoft()).filter((x) => x.hote === "graph.microsoft.example");
    expect(graphe.length).toBeGreaterThan(0);
    expect(graphe.every((x) => x.prefer?.includes('IdType="ImmutableId"'))).toBe(true);
  });

  it("les envoyés puis les reçus, lus par pages ; les envoyés jamais comptés parmi les reçus", async () => {
    const { jeton, titulaire } = await inscrire("c45-sources@exemple.fr");
    await brancher(jeton, "outlook", "code-outlook");
    const s = ((await appel("/sources", jeton)).corps as Json[]).find((x) => x.genre === "gmail_envoyes");
    expect(s).toMatchObject({ service: "outlook", branche: true });
    await appel("/sources", jeton, { genre: "gmail_envoyes", mois: 24 }, "PUT");
    await appel("/sources", jeton, { genre: "gmail_recus", mois: 24 }, "PUT");
    await jouer(titulaire, "source", 30);
    const l = await dans(titulaire, async (m) => m.sql<{ sens: string; source: string; externe: string }>("SELECT sens, source, externe FROM mails WHERE source IN ('gmail_envoyes', 'gmail_recus')"));
    const envoyes = l.filter((x) => x.source === "gmail_envoyes");
    const recus = l.filter((x) => x.source === "gmail_recus");
    expect(envoyes).toHaveLength(22);
    expect(envoyes.every((x) => x.sens === "envoye")).toBe(true);
    // Sans l'indésirable ni le brouillon.
    expect(recus.map((x) => x.externe).sort()).toEqual(["ms-recu-1", "ms-recu-2"]);
    // Les pages suivantes : l'adresse rendue par Graph lui-même.
    expect((await chezMicrosoft()).some((x) => x.q.includes("skiptoken"))).toBe(true);
  });

  it("l'agenda : les heures en UTC, une journée entière par sa date, sans le titulaire parmi les invités", async () => {
    const { jeton, titulaire } = await inscrire("c45-agenda@exemple.fr");
    await brancher(jeton, "outlook", "code-outlook");
    await brancher(jeton, "outlook_agenda", "code-outlook-agenda");
    const r = (await appel("/messages", jeton, { texte: `OUTIL voir_agenda ${JSON.stringify({ du: "2026-11-24T00:00:00Z", au: "2026-12-05T00:00:00Z" })}` })).corps as Json;
    expect(r.actions[0]).toMatchObject({ outil: "voir_agenda", decision: "lu" });
    const vue = (await chezMicrosoft()).find((x) => x.chemin === "/v1.0/me/calendarView")!;
    expect(new URLSearchParams(vue.q).get("startDateTime")).toBe("2026-11-24T00:00:00.000Z");
    expect(vue.prefer).toContain('outlook.timezone="UTC"');
    const evs = await dans(titulaire, async (m) => {
      const o: Record<string, { debut: string; fin: string; avec: string[] }> = {};
      for (const e of m.sql<{ externe: string; debut: string; fin: string; avec_c: string | null }>("SELECT externe, debut, fin, avec_c FROM evenements"))
        o[e.externe] = { debut: e.debut, fin: e.fin, avec: e.avec_c ? JSON.parse(await m.d(e.avec_c, "evenements:avec")) : [] };
      return o;
    });
    expect(evs["ms-ev-1"]).toEqual({ debut: "2026-11-25T09:00:00.000Z", fin: "2026-11-25T10:00:00.000Z", avec: ["paul@exemple.fr"] });
    expect(evs["ms-ev-3"]).toMatchObject({ debut: "2026-12-01", fin: "2026-12-02" });
  });
});

describe("agir dans Outlook", () => {
  it("un mail validé part après sa fenêtre : un brouillon, notre identifiant, puis l'envoi ; signé", async () => {
    const { jeton, titulaire } = await inscrire("c45-envoi@exemple.fr");
    await toutBrancher(jeton);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis été", corps: "Bonjour Julie,\n\nVoici le devis." });
    expect(a.decision).toBe("proposer");
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    expect(await ecrituresMicrosoft()).toEqual([]);
    await fenetrePassee(titulaire);
    const w = await ecrituresMicrosoft();
    expect(w.map((x) => `${x.methode} ${x.chemin.replace(/ms-brouillon-\d+/, "B")}`)).toEqual(["POST /v1.0/me/messages", "PATCH /v1.0/me/messages/B", "POST /v1.0/me/messages/B/send"]);
    const brouillon = JSON.parse(w[0].corps);
    expect(brouillon).toMatchObject({ subject: "Devis été", toRecipients: [{ emailAddress: { address: "julie@exemple.fr" } }] });
    expect(brouillon.body).toEqual({ contentType: "Text", content: "Bonjour Julie,\n\nVoici le devis.\n\nRédigé avec mon assistant" });
    expect(JSON.parse(w[1].corps).internetMessageId).toMatch(/^<[0-9a-f-]+@clone\.megga\.ai>$/);
    // Les identifiants immuables, demandés à chaque appel.
    expect((await chezMicrosoft()).length).toBeGreaterThan(0);
    const j = ((await appel("/journal", jeton)).corps as Json[])[0];
    expect(j.sortie).toMatchObject({ etat: "parti", lien: null });
  });

  it("une réponse reste dans son fil, d'après le mail lu chez Microsoft", async () => {
    const { jeton, titulaire } = await inscrire("c45-reponse@exemple.fr");
    await toutBrancher(jeton);
    await appel("/messages", jeton, { texte: `OUTIL chercher_mails ${JSON.stringify({ de: "julie" })}` });
    const id = await dans(titulaire, async (m) => m.sql<{ id: number }>("SELECT id FROM mails WHERE externe = 'ms-recu-1'")[0].id);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "RE: Rendez-vous jeudi", corps: "Oui, parfait.", en_reponse_a: id });
    await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    await fenetrePassee(titulaire);
    const w = await ecrituresMicrosoft();
    expect(w[0].chemin).toBe("/v1.0/me/messages/ms-recu-1/createReply");
    expect(JSON.parse(w[1].corps)).toMatchObject({ body: { content: "Oui, parfait.\n\nRédigé avec mon assistant" }, toRecipients: [{ emailAddress: { address: "julie@exemple.fr" } }] });
    expect(((await appel("/journal", jeton)).corps as Json[])[0].sortie).toMatchObject({ etat: "parti" });
  });

  it("une réponse de Microsoft perdue : le nouvel essai retrouve le mail parti, jamais deux envois", async () => {
    const { jeton, titulaire } = await inscrire("c45-perdu@exemple.fr");
    await toutBrancher(jeton);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "PERDU en route", corps: "Bonjour" });
    await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    for (let i = 0; i < 3; i++) await fenetrePassee(titulaire);
    expect((await ecrituresMicrosoft()).filter((x) => x.chemin.endsWith("/send"))).toHaveLength(1);
    // Retrouvé par notre identifiant de message, parmi les envoyés.
    expect((await chezMicrosoft()).some((x) => x.chemin === "/v1.0/me/mailFolders/sentitems/messages" && x.q.includes("internetMessageId"))).toBe(true);
    expect(((await appel("/journal", jeton)).corps as Json[])[0].sortie).toMatchObject({ etat: "parti" });
  });

  it("un envoi en panne : réessayé, puis en échec, et le titulaire prévenu", async () => {
    const { jeton, titulaire } = await inscrire("c45-panne@exemple.fr");
    await toutBrancher(jeton);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "PANNE prevue", corps: "Bonjour" });
    await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    for (let i = 0; i < 3; i++) await fenetrePassee(titulaire);
    expect((await ecrituresMicrosoft()).filter((x) => x.chemin.endsWith("/send"))).toHaveLength(3);
    expect(((await appel("/journal", jeton)).corps as Json[])[0].sortie).toMatchObject({ etat: "echec" });
    expect(((await appel("/notifications", jeton)).corps as Json[])[0].texte).toBe("Un mail n'est pas parti : PANNE prevue");
  });

  it("archiver, étiqueter : confirmés par Microsoft, l'identifiant gardé", async () => {
    const { jeton, titulaire } = await inscrire("c45-ranger@exemple.fr");
    await toutBrancher(jeton);
    await appel("/autonomie", jeton, { domaine: "mails", genre: "agir", niveau: "agir" }, "PUT");
    await appel("/messages", jeton, { texte: `OUTIL chercher_mails ${JSON.stringify({ de: "julie" })}` });
    const id = await dans(titulaire, async (m) => m.sql<{ id: number }>("SELECT id FROM mails WHERE externe = 'ms-recu-1'")[0].id);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const a = await outil(jeton, "archiver_mail", { id });
    if (a.decision === "proposer") expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    else expect(a.decision).toBe("agir");
    const w = await ecrituresMicrosoft();
    expect(w[0]).toMatchObject({ methode: "POST", chemin: "/v1.0/me/messages/ms-recu-1/move" });
    expect(JSON.parse(w[0].corps)).toEqual({ destinationId: "archive" });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const e = await outil(jeton, "etiqueter_mail", { id, etiquette: "Clients" });
    if (e.decision === "proposer") await appel(`/a-valider/${e.aValider}`, jeton, { decision: "oui" });
    const p = (await ecrituresMicrosoft()).find((x) => x.methode === "PATCH")!;
    expect(JSON.parse(p.corps)).toEqual({ categories: ["Clients"] });
  });

  it("un événement créé une seule fois, même rejoué : l'identifiant de transaction du clone", async () => {
    const { jeton } = await inscrire("c45-evenement@exemple.fr");
    await toutBrancher(jeton);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const a = await outil(jeton, "creer_evenement", { titre: "Café", debut: "2026-12-03T10:00:00+01:00", fin: "2026-12-03T11:00:00+01:00", avec: ["julie@exemple.fr"] });
    expect(a.decision).toBe("proposer");
    await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    const [creation] = await ecrituresMicrosoft();
    const c = JSON.parse(creation.corps);
    expect(c).toMatchObject({ subject: "Café", start: { dateTime: "2026-12-03T09:00:00.000", timeZone: "UTC" }, attendees: [{ emailAddress: { address: "julie@exemple.fr" }, type: "required" }] });
    expect(c.transactionId).toMatch(/^[a-v0-9]{26}$/);
    const sortie = ((await appel("/journal", jeton)).corps as Json[])[0].sortie;
    expect(sortie.etat).toBe("parti");
    expect(sortie.lien).toMatch(/^https:\/\/outlook\.live\.com\/calendar\/item\/cree-\d+$/);
  });

  it("une heure sans décalage est dans le fuseau du titulaire, jamais en UTC", async () => {
    const { jeton, titulaire } = await inscrire("c45-fuseau@exemple.fr");
    await toutBrancher(jeton);
    const fuseau = await dans(titulaire, async (m) => m.config().fuseau);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const a = await outil(jeton, "creer_evenement", { titre: "Déjeuner", debut: "2026-12-03T12:00:00", fin: "2026-12-03T13:00:00" });
    await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    const c = JSON.parse((await ecrituresMicrosoft())[0].corps);
    expect(c.start).toEqual({ dateTime: "2026-12-03T12:00:00", timeZone: fuseau });
    expect(c.end).toEqual({ dateTime: "2026-12-03T13:00:00", timeZone: fuseau });
  });

  it("rejouer la création d'un même événement ne le crée pas deux fois", async () => {
    const { jeton, titulaire } = await inscrire("c45-rejouer@exemple.fr");
    await toutBrancher(jeton);
    const ids = await dans(titulaire, async (m) => {
      const acces = (JSON.parse(await m.d(m.sql<{ jetons_c: string }>("SELECT jetons_c FROM comptes")[0].jetons_c, "comptes:microsoft")) as { acces: string }).acces;
      const d = { acces, id: "abcdefghijklmnopqrstuv0123", titre: "Rejoué", debut: "2026-12-04T10:00:00Z", fin: "2026-12-04T11:00:00Z", avec: [], fuseau: "Europe/Paris" };
      return [(await m.env.RELAIS.creerEvenementMicrosoft(d)).id, (await m.env.RELAIS.creerEvenementMicrosoft(d)).id];
    });
    expect(ids[0]).toBe(ids[1]);
  });

  it("un événement déjà là selon Microsoft (409), introuvable par sa transaction : « incertain », jamais « échec »", async () => {
    const { jeton, titulaire } = await inscrire("c45-doublon@exemple.fr");
    await toutBrancher(jeton);
    const erreur = await dans(titulaire, async (m) => {
      const acces = (JSON.parse(await m.d(m.sql<{ jetons_c: string }>("SELECT jetons_c FROM comptes")[0].jetons_c, "comptes:microsoft")) as { acces: string }).acces;
      return m.env.RELAIS.creerEvenementMicrosoft({ acces, id: "abcdefghijklmnopqrstuv0124", titre: "DOUBLON", debut: "2026-12-04T10:00:00Z", fin: "2026-12-04T11:00:00Z", avec: [], fuseau: "Europe/Paris" }).then(
        () => "",
        (e: Error) => e.message,
      );
    });
    expect(erreur).toMatch(/^incertain/);
  });

  it("un code de Microsoft long (comptes d'entreprise) passe la porte", async () => {
    const { jeton } = await inscrire("c45-code-long@exemple.fr");
    const u = new URL((await appel("/comptes/lien", jeton, { service: "outlook" })).corps.url);
    const r = await appel("/comptes/retour", jeton, { code: "c".repeat(3000), etat: u.searchParams.get("state") });
    // Refusé par Microsoft (le faux ne connaît pas ce code), jamais par sa longueur.
    expect(r.statut).toBe(400);
    expect(r.corps.erreur).toBe("code invalide ou expiré");
  });

  it("le relais ne suit jamais une page suivante hors de Graph", async () => {
    const { jeton, titulaire } = await inscrire("c45-page@exemple.fr");
    await brancher(jeton, "outlook", "code-outlook");
    const erreur = await dans(titulaire, async (m) => {
      const acces = (JSON.parse(await m.d(m.sql<{ jetons_c: string }>("SELECT jetons_c FROM comptes")[0].jetons_c, "comptes:microsoft")) as { acces: string }).acces;
      return m.env.RELAIS.lotOutlook({ acces, recherche: { dossier: "envoyes" }, page: "https://pirate.example/v1.0/me/messages" }).then(
        () => "",
        (e: Error) => e.message,
      );
    });
    expect(erreur).toBe("demande invalide");
    expect((await journal()).some((x) => x.hote === "pirate.example")).toBe(false);
  });

  it("modifier seulement un événement qu'on organise ; répondre seulement à une invitation reçue", async () => {
    const { jeton, titulaire } = await inscrire("c45-modifier@exemple.fr");
    await toutBrancher(jeton);
    await appel("/messages", jeton, { texte: `OUTIL voir_agenda ${JSON.stringify({ du: "2026-11-24T00:00:00Z", au: "2026-12-05T00:00:00Z" })}` });
    const num = (externe: string) => dans(titulaire, async (m) => m.sql<{ id: number }>("SELECT id FROM evenements WHERE externe = ?", externe)[0].id);
    // L'événement d'un autre : refusé, rien n'est écrit.
    const autre = await outil(jeton, "modifier_evenement", { id: await num("ms-ev-1"), titre: "Point projet (déplacé)" });
    const refus = await appel(`/a-valider/${autre.aValider}`, jeton, { decision: "oui" });
    expect([refus.statut, refus.corps.erreur]).toEqual([400, "demande refusée : l'événement est organisé par un autre"]);
    // Le sien : changé, en UTC.
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const sien = await outil(jeton, "modifier_evenement", { id: await num("ms-ev-2"), debut: "2026-11-26T16:00:00+01:00", fin: "2026-11-26T17:00:00+01:00" });
    await appel(`/a-valider/${sien.aValider}`, jeton, { decision: "oui" });
    const patch = (await ecrituresMicrosoft()).find((x) => x.methode === "PATCH")!;
    expect(JSON.parse(patch.corps)).toEqual({ isAllDay: false, start: { dateTime: "2026-11-26T15:00:00.000", timeZone: "UTC" }, end: { dateTime: "2026-11-26T16:00:00.000", timeZone: "UTC" } });
    // Répondre à une invitation reçue : l'organisateur prévenu.
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const oui = await outil(jeton, "repondre_invitation", { id: await num("ms-ev-1"), reponse: "accepted" });
    await appel(`/a-valider/${oui.aValider}`, jeton, { decision: "oui" });
    const accept = (await ecrituresMicrosoft())[0];
    expect([accept.chemin, JSON.parse(accept.corps)]).toEqual(["/v1.0/me/events/ms-ev-1/accept", { sendResponse: true }]);
    // Répondre à son propre événement : refusé.
    const mien = await outil(jeton, "repondre_invitation", { id: await num("ms-ev-2"), reponse: "declined" });
    const r = await appel(`/a-valider/${mien.aValider}`, jeton, { decision: "oui" });
    expect([r.statut, r.corps.erreur]).toEqual([400, "demande refusée : vous organisez cet événement"]);
  });

  it("une action figée chez Google, jouée quand Outlook est branché : refusée, rien ne part", async () => {
    const { jeton, titulaire } = await inscrire("c45-fige@exemple.fr");
    await toutBrancher(jeton);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const erreur = await dans(titulaire, async (m) =>
      faire(m, "archiver_mail", { id: 1, google: true, boite: "google", gmail: "ms-recu-1" }).then(
        () => "",
        (e: Error) => e.message,
      ),
    );
    expect(erreur).toBe("compte débranché : rien ne part");
    expect(await ecrituresMicrosoft()).toEqual([]);
  });

  it("passer de Gmail à Outlook : les sources repartent du début, dans la nouvelle boîte", async () => {
    const { jeton, titulaire } = await inscrire("c45-sources-bascule@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await appel("/sources", jeton, { genre: "gmail_envoyes", mois: 24 }, "PUT");
    await jouer(titulaire, "source", 3);
    await appel("/comptes/google", jeton, undefined, "DELETE");
    expect(((await appel("/sources", jeton)).corps as Json[]).find((x) => x.genre === "gmail_envoyes")).toMatchObject({ etat: "a_rebrancher", lus: 0 });
    await brancher(jeton, "outlook", "code-outlook");
    await jouer(titulaire, "source", 30);
    const s = ((await appel("/sources", jeton)).corps as Json[]).find((x) => x.genre === "gmail_envoyes");
    expect(s).toMatchObject({ service: "outlook", etat: "finie" });
    const outlook = await dans(titulaire, async (m) => m.sql<{ n: number }>("SELECT COUNT(*) AS n FROM mails WHERE source = 'gmail_envoyes' AND externe LIKE 'ms-env-%'")[0].n);
    expect(outlook).toBe(22);
  });

  it("une proposition faite avec Gmail ne part jamais chez Microsoft", async () => {
    const { jeton } = await inscrire("c45-bascule@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour" });
    await appel("/comptes/google", jeton, undefined, "DELETE");
    await toutBrancher(jeton);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    // Débrancher Gmail a fait expirer la proposition ; même revalidée, rien ne part.
    const r = await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    expect(r.statut).toBe(400);
    expect(await ecrituresMicrosoft()).toEqual([]);
  });

  it("l'adresse du compte Outlook est masquée par le sas, comme celle de Google", async () => {
    const { jeton, titulaire } = await inscrire("c45-sas@exemple.fr");
    await brancher(jeton, "outlook", "code-outlook");
    const connus = await dans(titulaire, async (m) => (await m.connus()).filter((c) => c.genre === "courriel").map((c) => c.valeur));
    expect(connus).toContain("camille@outlook.example");
  });
});

describe("la recherche dans la langue de Gmail", () => {
  it("les dossiers, le destinataire juste après « in:sent », l'identifiant de message", () => {
    expect(versGmail({ dossier: "envoyes", a: "julie@exemple.fr", depuis: 1_700_000_000_000 })).toBe("in:sent to:julie@exemple.fr after:1700000000");
    expect(versGmail({ dossier: "envoyes", messageId: "<a-b@clone.megga.ai>" })).toBe("in:sent rfc822msgid:a-b@clone.megga.ai");
    expect(versGmail({ dossier: "recus", depuis: 1_700_000_000_000 })).toBe("-in:sent -in:chats -in:drafts after:1700000000");
    expect(versGmail({ dossier: "reception", jours: 14, sansPromotions: true })).toBe("in:inbox -in:sent -in:chats newer_than:14d -category:promotions -category:social -category:updates -category:forums");
    expect(versGmail({ dossier: "tous", de: "julie", mots: "devis", nonLus: true })).toBe("-in:chats -in:drafts from:(julie) is:unread devis");
  });
});
