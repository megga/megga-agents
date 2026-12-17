// Lot 7 (B11) : le clone lit seul les mails qui arrivent dans la vraie boîte, Gmail par le push de Pub/Sub, Outlook par les
// abonnements de Graph, et le point du jour compte les non-lus de la vraie boîte. Le push n'est qu'un signal : la lecture part
// du curseur. Au premier branchement, rien n'est trié ; un mail n'est trié qu'une fois ; les envoyés, ceux du titulaire et
// ceux du clone sont écartés ; un mail trié ne garde que ses en-têtes.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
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

async function brancher(jeton: string, service: string, code: string) {
  const u = new URL((await appel("/comptes/lien", jeton, { service })).corps.url);
  return appel("/comptes/retour", jeton, { code, etat: u.searchParams.get("state") });
}

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

const veille = async (d?: unknown) =>
  (await (await env.FAUX.fetch("https://x/__veille", d === undefined ? undefined : { method: "POST", body: JSON.stringify(d) })).json()) as Json;

/** Les échéances de la veille dues tout de suite, puis l'alarme. */
async function passer(titulaire: string) {
  await dans(titulaire, async (m) => {
    m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'veille'");
  });
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}

const quandVeille = (titulaire: string) => dans(titulaire, async (m) => m.sql<{ quand: number }>("SELECT quand FROM echeances WHERE genre = 'veille'").map((x) => x.quand));
const compteur = (titulaire: string, nom: string) => dans(titulaire, async (m) => m.sql<{ valeur: number }>("SELECT valeur FROM compteurs WHERE nom = ?", nom)[0]?.valeur ?? 0);
const recus = (titulaire: string) =>
  dans(titulaire, async (m) =>
    Promise.all(
      m.sql<{ externe: string; corps_c: string; sujet_c: string; source: string }>("SELECT externe, corps_c, sujet_c, source FROM mails WHERE externe IS NOT NULL").map(async (x) => ({
        externe: x.externe,
        source: x.source,
        sujet: await m.d(x.sujet_c, "mails:sujet"),
        corps: await m.d(x.corps_c, "mails:corps"),
      })),
    ),
  );
const tries = (titulaire: string) => dans(titulaire, async (m) => Number(m.reglage("mails_tries") ?? 0));

// ---------- Le jeton OIDC de Pub/Sub : signé ici par une fausse clé de Google, servie par le faux fournisseur. ----------

const b64url = (o: Uint8Array) => btoa(String.fromCharCode(...o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const texte64 = (t: string) => b64url(new TextEncoder().encode(t));
let cle: CryptoKey;
let autreCle: CryptoKey;
const AUDIENCE = "https://clone.megga.ai/entrant/gmail";
const COMPTE = "pubsub-push@megga-clone-essai.iam.gserviceaccount.com";

async function paire() {
  return (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
}

async function jwt(corps: Record<string, unknown>, o: { cle?: CryptoKey; kid?: string; alg?: string } = {}) {
  const maintenant = Math.floor(Date.now() / 1000);
  const tete = texte64(JSON.stringify({ alg: o.alg ?? "RS256", kid: o.kid ?? "cle-essai", typ: "JWT" }));
  const charge = texte64(JSON.stringify({ iss: "https://accounts.google.com", aud: AUDIENCE, email: COMPTE, email_verified: true, iat: maintenant, exp: maintenant + 3600, ...corps }));
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", o.cle ?? cle, new TextEncoder().encode(`${tete}.${charge}`)));
  return `${tete}.${charge}.${b64url(sig)}`;
}

const pousse = async (jeton: string | null, adresse = "camille@gmail.example", corps?: string) =>
  SELF.fetch("https://clone.megga.ai/entrant/gmail", {
    method: "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps ?? JSON.stringify({ message: { data: btoa(JSON.stringify({ emailAddress: adresse, historyId: 1234 })), messageId: "1" }, subscription: "projects/megga-clone-essai/subscriptions/boites" }),
  });

const notifier = (value: unknown[]) =>
  SELF.fetch("https://clone.megga.ai/entrant/microsoft", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ value }) });

/** Un mail qui arrive chez Gmail : dans l'historique (après le curseur) et lisible par son identifiant. */
function arriveeGmail(id: string, h: number, o: { de?: string; labels?: string[]; sujet?: string; corps?: string } = {}) {
  return {
    id: h,
    message: {
      id,
      threadId: `fil-${id}`,
      labelIds: o.labels ?? ["INBOX", "UNREAD"],
      internalDate: String(Date.now()),
      payload: {
        mimeType: "text/plain",
        headers: [
          { name: "From", value: o.de ?? "Julie Martin <julie@exemple.fr>" },
          { name: "To", value: "camille@gmail.example" },
          { name: "Subject", value: o.sujet ?? `Question ${id}` },
        ],
        body: { data: texte64(o.corps ?? "Bonjour Camille, pouvez-vous me rappeler demain ? Julie") },
      },
    },
  };
}

async function arrivent(...a: ReturnType<typeof arriveeGmail>[]) {
  const g = (await veille()).gmail;
  const messages = { ...g.messages };
  for (const x of a) messages[x.message.id] = x.message;
  await veille({ gmail: { ajouts: [...g.ajouts, ...a], messages, historyId: Math.max(g.historyId, ...a.map((x) => x.id)) } });
}

/** Gmail branché et la veille posée (le premier passage) : le curseur à 1000. */
async function gmailVeille(courriel: string) {
  const a = await inscrire(courriel);
  expect((await brancher(a.jeton, "gmail", "code-gmail")).statut).toBe(200);
  await passer(a.titulaire);
  return a;
}

beforeAll(async () => {
  const k = await paire();
  cle = k.privateKey;
  autreCle = (await paire()).privateKey;
  const publique = (await crypto.subtle.exportKey("jwk", k.publicKey)) as JsonWebKey;
  await veille({ cles: [{ ...publique, kid: "cle-essai", alg: "RS256", use: "sig" }] });
});

beforeEach(async () => {
  const cles = (await veille()).cles;
  await veille({ defaut: true, cles });
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("POST /entrant/gmail : le jeton OIDC de Pub/Sub", () => {
  it("un jeton signé par Google, pour notre audience et notre compte de service : 204, que l'adresse soit connue ou non", async () => {
    expect((await pousse(await jwt({}))).status).toBe(204);
    expect((await pousse(await jwt({}), "inconnu@gmail.example")).status).toBe(204);
    // L'émetteur sans « https:// » est aussi celui de Google.
    expect((await pousse(await jwt({ iss: "accounts.google.com" }))).status).toBe(204);
  });

  it("tout autre jeton est refusé (401) : absent, autre clé, autre audience, autre émetteur, expiré, autre compte, adresse non vérifiée, autre algorithme", async () => {
    const refus = [
      null,
      "pas-un-jeton",
      await jwt({}, { cle: autreCle }),
      await jwt({}, { kid: "cle-inconnue" }),
      await jwt({ aud: "https://ailleurs.example/" }),
      await jwt({ iss: "https://pirate.example" }),
      await jwt({ exp: Math.floor(Date.now() / 1000) - 3600 }),
      await jwt({ email: "pirate@pirate.iam.gserviceaccount.com" }),
      await jwt({ email_verified: false }),
      (await jwt({})).replace(/^[^.]+/, texte64(JSON.stringify({ alg: "none", kid: "cle-essai" }))),
    ];
    for (const j of refus) expect((await pousse(j)).status, String(j).slice(0, 30)).toBe(401);
  });

  it("un corps trop gros est refusé (413) avant toute vérification ; un message illisible est accusé (204) sans rien réveiller", async () => {
    expect((await pousse(await jwt({}), undefined, "x".repeat(20_000))).status).toBe(413);
    expect((await pousse(await jwt({}), undefined, JSON.stringify({ message: { data: "!!!" } }))).status).toBe(204);
  });

  it("un signal rapproche la veille de l'instance retrouvée par l'empreinte de l'adresse, jamais par l'adresse en clair", async () => {
    const a = await gmailVeille("veille-signal@exemple.fr");
    const lignes = await env.ANNUAIRE.prepare("SELECT cle, titulaire FROM veilles WHERE titulaire = ?").bind(a.titulaire).all<{ cle: string }>();
    expect(lignes.results).toHaveLength(1);
    expect(lignes.results[0].cle).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(lignes.results)).not.toMatch(/@/);
    expect((await quandVeille(a.titulaire))[0]).toBeGreaterThan(Date.now() + 60_000);
    expect((await pousse(await jwt({}))).status).toBe(204);
    expect((await quandVeille(a.titulaire))[0]).toBeLessThanOrEqual(Date.now());
  });
});

describe("la veille de Gmail", () => {
  it("au premier branchement, le curseur est posé et le watch demandé sur le sujet de MEGGA ; rien n'est trié", async () => {
    await arrivent(arriveeGmail("ancien-1", 900));
    const a = await gmailVeille("veille-premier@exemple.fr");
    const g = (await veille()).gmail;
    expect(g.watches).toEqual([{ topicName: "projects/megga-clone-essai/topics/boites", labelIds: ["INBOX"], labelFilterBehavior: "INCLUDE" }]);
    expect(await recus(a.titulaire)).toEqual([]);
    expect(await tries(a.titulaire)).toBe(0);
    // Le curseur est gardé chiffré.
    expect(await dans(a.titulaire, async (m) => m.reglage("veille_c"))).not.toMatch(/1000|curseur/);
    // Avec le push, le prochain passage est celui de sûreté (6 heures), avant le renouvellement du watch (6 jours).
    const q = (await quandVeille(a.titulaire))[0];
    expect(q).toBeGreaterThan(Date.now() + 5 * 3600_000);
    expect(q).toBeLessThan(Date.now() + 7 * 3600_000);
  });

  it("un mail arrivé est trié une seule fois, gardé par ses en-têtes seulement ; un signal rejoué ne le retrie pas", async () => {
    const a = await gmailVeille("veille-tri@exemple.fr");
    await arrivent(arriveeGmail("arrive-1", 1001, { sujet: "Rappel demain", corps: "Bonjour Camille, CORPS-SECRET à rappeler. Julie" }));
    expect((await pousse(await jwt({}))).status).toBe(204);
    await runDurableObjectAlarm(await instanceDe(env, a.titulaire, "europe"));
    const l = await recus(a.titulaire);
    expect(l).toEqual([{ externe: "arrive-1", source: "outil", sujet: "Rappel demain", corps: "" }]);
    expect(await tries(a.titulaire)).toBe(1);
    expect(await compteur(a.titulaire, "veille_tries")).toBe(1);
    // Le corps est passé au modèle maison pour le tri, jamais gardé dans l'instance.
    const modele = (await (await env.FAUX.fetch("https://x/__journal")).json()) as { chemin: string; corps: string }[];
    expect(modele.some((x) => x.chemin.endsWith("/chat/completions") && x.corps.includes("CORPS-SECRET"))).toBe(true);
    // Le même historique relu (un signal rejoué, un curseur qui revient) : rien de plus.
    await dans(a.titulaire, async (m) => {
      const v = JSON.parse(await m.d(m.reglage("veille_c"), "reglages:veille"));
      m.poser("veille_c", await m.c(JSON.stringify({ ...v, curseur: "1000" }), "reglages:veille"));
    });
    await pousse(await jwt({}));
    await runDurableObjectAlarm(await instanceDe(env, a.titulaire, "europe"));
    expect(await recus(a.titulaire)).toHaveLength(1);
    expect(await tries(a.titulaire)).toBe(1);
  });

  it("les envoyés, les mails du titulaire et ceux du clone sont écartés", async () => {
    const a = await gmailVeille("veille-ecartes@exemple.fr");
    // Un mail parti du clone, noté dans ses sorties.
    await dans(a.titulaire, async (m) => {
      m.sql("INSERT INTO sorties (genre, part_le, etat, externe, cree_le) VALUES ('mail', ?, 'parti', 'du-clone', ?)", Date.now(), Date.now());
    });
    await arrivent(
      arriveeGmail("envoye-1", 1001, { labels: ["INBOX", "SENT"], de: "Camille <camille@gmail.example>" }),
      arriveeGmail("soi-1", 1002, { de: "Camille Martin <CAMILLE@gmail.example>" }),
      arriveeGmail("inscription-1", 1003, { de: "veille-ecartes@exemple.fr" }),
      arriveeGmail("du-clone", 1004),
      arriveeGmail("brouillon-1", 1005, { labels: ["INBOX", "DRAFT"] }),
      arriveeGmail("vrai-1", 1006),
    );
    await passer(a.titulaire);
    expect((await recus(a.titulaire)).map((x) => x.externe)).toEqual(["vrai-1"]);
    expect(await tries(a.titulaire)).toBe(1);
    expect(await compteur(a.titulaire, "veille_ecartes")).toBe(3);
  });

  it("au plus 20 mails par passage ; le reste attend en file et le passage suivant vient une minute après", async () => {
    const a = await gmailVeille("veille-vingt@exemple.fr");
    await arrivent(...Array.from({ length: 23 }, (_, i) => arriveeGmail(`lot-${i}`, 1001 + i)));
    await passer(a.titulaire);
    expect(await recus(a.titulaire)).toHaveLength(20);
    const q = (await quandVeille(a.titulaire))[0];
    expect(q).toBeLessThanOrEqual(Date.now() + 60_000);
    await passer(a.titulaire);
    expect(await recus(a.titulaire)).toHaveLength(23);
    expect(await tries(a.titulaire)).toBe(23);
  });

  it("le quota de l'offre (mailsTries) est respecté : au-delà, rien n'est trié ni gardé", async () => {
    const a = await gmailVeille("veille-quota@exemple.fr");
    await dans(a.titulaire, async (m) => {
      m.periode();
      m.poser("mails_tries", 300);
    });
    await arrivent(arriveeGmail("quota-1", 1001));
    await passer(a.titulaire);
    expect(await recus(a.titulaire)).toEqual([]);
    expect(await compteur(a.titulaire, "veille_hors_quota")).toBe(1);
  });

  it("un curseur trop ancien chez Google : la veille repart d'aujourd'hui, sans trier l'historique", async () => {
    const a = await gmailVeille("veille-perime@exemple.fr");
    await veille({ gmail: { perime: true, historyId: 5000 } });
    await passer(a.titulaire);
    expect(await compteur(a.titulaire, "veille_curseur_perime")).toBe(1);
    expect(await recus(a.titulaire)).toEqual([]);
    await veille({ gmail: { perime: false } });
    await arrivent(arriveeGmail("apres-perime", 5001));
    await passer(a.titulaire);
    expect((await recus(a.titulaire)).map((x) => x.externe)).toEqual(["apres-perime"]);
  });

  it("Google en panne : rien ne se perd, la veille reprend dans 15 minutes depuis le même curseur", async () => {
    const a = await gmailVeille("veille-panne@exemple.fr");
    await arrivent(arriveeGmail("pendant-panne", 1001));
    await veille({ gmail: { panne: true } });
    await passer(a.titulaire);
    expect(await recus(a.titulaire)).toEqual([]);
    const q = (await quandVeille(a.titulaire))[0];
    expect(q).toBeGreaterThan(Date.now() + 14 * 60_000);
    await veille({ gmail: { panne: false } });
    await passer(a.titulaire);
    expect((await recus(a.titulaire)).map((x) => x.externe)).toEqual(["pendant-panne"]);
  });

  it("débrancher : le watch arrêté chez Google, l'empreinte effacée de l'annuaire, la veille oubliée", async () => {
    const a = await gmailVeille("veille-debrancher@exemple.fr");
    expect((await appel("/comptes/google", a.jeton, undefined, "DELETE")).statut).toBe(200);
    expect((await veille()).gmail.stops).toBe(1);
    expect((await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM veilles WHERE titulaire = ?").bind(a.titulaire).first<{ n: number }>())?.n).toBe(0);
    expect(await quandVeille(a.titulaire)).toEqual([]);
    expect(await dans(a.titulaire, async (m) => m.reglage("veille_c"))).toBeNull();
  });

  it("une boîte branchée avant la veille reçoit la sienne à la prochaine alarme", async () => {
    const a = await gmailVeille("veille-avant@exemple.fr");
    await dans(a.titulaire, async (m) => {
      m.sql("DELETE FROM echeances WHERE genre = 'veille'");
      m.sql("DELETE FROM reglages WHERE cle = 'veille_c'");
      m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'point_du_jour'");
    });
    await runDurableObjectAlarm(await instanceDe(env, a.titulaire, "europe"));
    expect(await quandVeille(a.titulaire)).toHaveLength(1);
  });
});

describe("POST /entrant/microsoft et la veille d'Outlook", () => {
  /** Outlook branché, la veille posée ; l'abonnement créé chez le faux Graph. */
  async function outlookVeille(courriel: string): Promise<{ titulaire: string; jeton: string; abonnement: Json }> {
    const a = (await inscrire(courriel)) as { titulaire: string; jeton: string };
    expect((await brancher(a.jeton, "outlook", "code-outlook")).statut).toBe(200);
    await passer(a.titulaire);
    const abonnements = Object.values((await veille()).microsoft.abonnements) as Json[];
    return { ...a, abonnement: abonnements.at(-1) as Json };
  }

  const msMail = (id: string, de = "julie@exemple.fr") => ({
    id,
    conversationId: `conv-${id}`,
    subject: `Sujet ${id}`,
    from: { emailAddress: { name: "Julie", address: de } },
    toRecipients: [{ emailAddress: { address: "camille@outlook.example" } }],
    ccRecipients: [],
    receivedDateTime: new Date(Date.now() + 50).toISOString(),
    sentDateTime: new Date().toISOString(),
    isRead: false,
    isDraft: false,
    parentFolderId: "dossier-reception",
    internetMessageId: `<${id}@exemple.fr>`,
    body: { contentType: "text", content: "Bonjour, pouvez-vous confirmer ?" },
  });

  it("la validation de Graph : le validationToken renvoyé tel quel, en texte", async () => {
    const r = await SELF.fetch("https://clone.megga.ai/entrant/microsoft?validationToken=Validation%3A%20Testing%20client%20application", { method: "POST" });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toMatch(/^text\/plain/);
    expect(await r.text()).toBe("Validation: Testing client application");
    expect((await SELF.fetch(`https://clone.megga.ai/entrant/microsoft?validationToken=${"x".repeat(2000)}`, { method: "POST" })).status).toBe(400);
  });

  it("au premier branchement : un abonnement sans contenu, un clientState tiré au hasard, rien de trié", async () => {
    const a = await outlookVeille("veille-ms-premier@exemple.fr");
    expect(a.abonnement).toMatchObject({ changeType: "created", resource: "me/mailFolders('inbox')/messages", notificationUrl: "https://clone.megga.ai/entrant/microsoft", lifecycleNotificationUrl: "https://clone.megga.ai/entrant/microsoft" });
    expect(a.abonnement.clientState).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.abonnement.includeResourceData).toBeUndefined();
    // Sous la durée maximale de Graph pour des mails (10 080 minutes).
    expect(Date.parse(a.abonnement.expirationDateTime)).toBeLessThan(Date.now() + 10_080 * 60_000);
    expect(await recus(a.titulaire)).toEqual([]);
    expect(await dans(a.titulaire, async (m) => m.reglage("veille_c"))).not.toContain(a.abonnement.clientState);
  });

  it("un clientState faux ou un abonnement inconnu : 202 et rien ne bouge ; le bon : la veille lit et trie une fois", async () => {
    const a = await outlookVeille("veille-ms-etat@exemple.fr");
    await veille({ outlook: [msMail("ms-arrive-1")] });
    const avant = (await quandVeille(a.titulaire))[0];
    expect((await notifier([{ subscriptionId: a.abonnement.id, clientState: "faux".padEnd(43, "x"), changeType: "created" }])).status).toBe(202);
    expect((await notifier([{ subscriptionId: "abo-inconnu", clientState: a.abonnement.clientState, changeType: "created" }])).status).toBe(202);
    expect((await quandVeille(a.titulaire))[0]).toBe(avant);
    expect(await compteur(a.titulaire, "veille_signal_refuse")).toBe(1);
    expect((await notifier([{ subscriptionId: a.abonnement.id, clientState: a.abonnement.clientState, changeType: "created", resource: "Users/x/Messages/y" }])).status).toBe(202);
    expect((await quandVeille(a.titulaire))[0]).toBeLessThanOrEqual(Date.now());
    await runDurableObjectAlarm(await instanceDe(env, a.titulaire, "europe"));
    expect((await recus(a.titulaire)).map((x) => x.externe)).toEqual(["ms-arrive-1"]);
    // Relu : déjà vu, jamais retrié.
    await notifier([{ subscriptionId: a.abonnement.id, clientState: a.abonnement.clientState, changeType: "created" }]);
    await runDurableObjectAlarm(await instanceDe(env, a.titulaire, "europe"));
    expect(await tries(a.titulaire)).toBe(1);
  });

  it("le cycle de vie : reauthorizationRequired prolonge l'abonnement, subscriptionRemoved en crée un autre", async () => {
    const a = await outlookVeille("veille-ms-cycle@exemple.fr");
    await notifier([{ subscriptionId: a.abonnement.id, clientState: a.abonnement.clientState, lifecycleEvent: "reauthorizationRequired" }]);
    await runDurableObjectAlarm(await instanceDe(env, a.titulaire, "europe"));
    expect((await veille()).microsoft.prolongations).toBe(1);
    await notifier([{ subscriptionId: a.abonnement.id, clientState: a.abonnement.clientState, lifecycleEvent: "subscriptionRemoved" }]);
    await runDurableObjectAlarm(await instanceDe(env, a.titulaire, "europe"));
    const v = (await veille()).microsoft;
    expect(v.crees).toBe(2);
    // L'ancien abonnement ne réveille plus l'instance ; le nouveau, si.
    const nouveau = Object.values(v.abonnements).at(-1) as Json;
    expect(nouveau.id).not.toBe(a.abonnement.id);
    await notifier([{ subscriptionId: a.abonnement.id, clientState: a.abonnement.clientState }]);
    expect((await quandVeille(a.titulaire))[0]).toBeGreaterThan(Date.now());
    await notifier([{ subscriptionId: nouveau.id, clientState: nouveau.clientState }]);
    expect((await quandVeille(a.titulaire))[0]).toBeLessThanOrEqual(Date.now());
  });

  it("Graph refuse l'abonnement : la veille lit quand même, toutes les 15 minutes", async () => {
    await veille({ microsoft: { abonnementPanne: true } });
    const a = await outlookVeille("veille-ms-sans-push@exemple.fr");
    const q = (await quandVeille(a.titulaire))[0];
    expect(q).toBeGreaterThan(Date.now() + 14 * 60_000);
    expect(q).toBeLessThan(Date.now() + 16 * 60_000);
    await veille({ outlook: [msMail("ms-sans-push-1"), msMail("ms-soi-1", "camille@outlook.example")] });
    await passer(a.titulaire);
    expect((await recus(a.titulaire)).map((x) => x.externe)).toEqual(["ms-sans-push-1"]);
  });

  it("débrancher retire l'abonnement chez Microsoft", async () => {
    const a = await outlookVeille("veille-ms-debrancher@exemple.fr");
    expect((await appel("/comptes/microsoft", a.jeton, undefined, "DELETE")).statut).toBe(200);
    expect((await veille()).microsoft.retires).toEqual([a.abonnement.id]);
  });
});

describe("le point du jour compte les non-lus de la vraie boîte", () => {
  const point = (titulaire: string) =>
    dans(titulaire, async (m) => {
      const { pointDuJour } = await import("../src/titulaire/echeances");
      await pointDuJour(m);
      return m.d(m.sql<{ texte_c: string }>("SELECT texte_c FROM notifications ORDER BY id DESC LIMIT 1")[0].texte_c, "notifications:texte");
    });

  it("Gmail : labels.get INBOX ; Outlook : unreadItemCount", async () => {
    const g = await inscrire("veille-point-g@exemple.fr");
    await brancher(g.jeton, "gmail", "code-gmail");
    expect(await point(g.titulaire)).toMatch(/votre accord, et vous avez 7 mails non lus\.$/);
    const o = await inscrire("veille-point-o@exemple.fr");
    await brancher(o.jeton, "outlook", "code-outlook");
    expect(await point(o.titulaire)).toMatch(/votre accord, et vous avez 4 mails non lus\.$/);
  });

  it("le relais ou le fournisseur en panne : la phrase sur les mails est omise", async () => {
    const g = await inscrire("veille-point-panne@exemple.fr");
    await brancher(g.jeton, "gmail", "code-gmail");
    await veille({ gmail: { panne: true } });
    const t = await point(g.titulaire);
    expect(t).toMatch(/votre accord\.$/);
    expect(t).not.toMatch(/mail/);
  });

  it("sans vraie boîte, la boîte d'exemple comme avant", async () => {
    const d = await inscrire("veille-point-demo@exemple.fr");
    await appel("/comptes", d.jeton, { fournisseur: "demo" });
    expect(await point(d.titulaire)).toMatch(/vous avez \d+ mails? non lus?\.$/);
  });
});
