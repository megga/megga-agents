// L'audit du 25.11.2026, à mi-chemin de C4 : chaque défaut corrigé a son essai. Un numéro de carte ou un IBAN suivi d'un mot
// ne sort plus en clair ; une action restée sans réponse n'est jamais rejouée ; un outil tiers qui échoue n'est jamais dit
// fait ; un paiement non encaissé ne donne rien ; l'export est complet ; une règle dans un domaine inconnu est refusée ; le
// journal ne garde pas le texte d'un mail qui n'est pas parti.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { classer, contientA } from "../passerelle/src/classes";
import { instanceDe } from "../src/porte/instances";
import { hmac } from "../src/titulaire/chiffrement";
import type { Magasin } from "../src/titulaire/magasin";
import { contientSecret } from "../src/titulaire/secrets";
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

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as { hote: string; corps: string }[];
const appelsOutils = async () => (await journal()).filter((x) => x.hote === "outils.example").map((x) => JSON.parse(x.corps || "{}") as Json).filter((x) => x.method === "tools/call");

/** Les épisodes du journal, résumé déchiffré. */
const episodes = (titulaire: string) =>
  dans(titulaire, async (m) => {
    const l = [];
    // Sans les actions « déjà faites » semées par dejaFait.
    for (const e of m.sql<{ genre: string; resultat: string; resume_c: string }>("SELECT genre, resultat, resume_c FROM episodes WHERE tache IS NOT 'deja' ORDER BY id"))
      l.push({ genre: e.genre, resultat: e.resultat, resume: await m.d(e.resume_c, "episodes:resume") });
    return l;
  });

async function stripe(evt: Json, signatures?: (attendue: string) => string[]) {
  const corps = JSON.stringify({ livemode: true, ...(evt as object) });
  const t = Math.floor(Date.now() / 1000);
  const bonne = await hmac("whsec_essai", `${t}.${corps}`);
  const v1 = (signatures ? signatures(bonne) : [bonne]).map((s) => `v1=${s}`).join(",");
  return (await SELF.fetch("https://clone.megga.ai/stripe", { method: "POST", headers: { "stripe-signature": `t=${t},${v1}` }, body: corps })).status;
}

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("la classe A ne se perd pas dans un motif glouton", () => {
  it("un IBAN ou une carte suivis d'un mot ou d'un code restent en classe A, à la passerelle comme dans l'instance", () => {
    for (const t of [
      "Mon IBAN est BE68 5390 0754 7034 merci",
      "IBAN ES91 2100 0418 4502 0005 1332 pour Paul",
      "SE45 5000 0000 0583 9825 7466 pour le loyer",
      "Mon IBAN est FR76 3000 6000 0112 3456 7890 189 merci",
      "carte 4111 1111 1111 1111 123 au dos",
      "N° 12 4111 1111 1111 1111",
    ]) {
      expect(classer([t], true).classe, t).toBe("A");
      expect(contientA(t), t).toBe(true);
    }
    // L'instance retire aussi la carte suivie de son code, avant tout modèle.
    expect(contientSecret("ma carte 4111 1111 1111 1111 123")).toBe(true);
    // Un texte ordinaire reste ordinaire : seules les suites qui ont la forme d'une carte sont essayées (pas les sous-suites
    // d'un numéro de commande, de deux téléphones ou de dates).
    expect(classer(["Rendez-vous le 12 03 2026 à 14 h, salle 4"], true).classe).not.toBe("A");
    for (const t of ["Appelez le 06 12 34 56 78 06 12 34 56 71", "Commande 403-1234567-1234561"]) {
      expect(classer([t], true).classe, t).not.toBe("A");
      expect(contientSecret(t), t).toBe(false);
    }
  });
});

async function brancheEssai(courriel: string) {
  const t = await inscrire(courriel);
  expect((await appel("/outils", t.jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
  return t;
}

describe("un outil tiers qui échoue, ou ne répond pas clairement", () => {
  it("un échec dit par le serveur n'est jamais écrit « fait » : refusé, au journal comme pour le lot", async () => {
    const { jeton, titulaire } = await brancheEssai("audit-refus@exemple.fr");
    await dejaFait(titulaire);
    const [a] = await outil(jeton, "t_essai__creer_note", { texte: "REFUS liste" });
    expect(a).toMatchObject({ decision: "refuser", raison: "refusé par l'outil tiers" });
    expect(await appelsOutils()).toHaveLength(1);
    // Au journal : l'appel est parti, il a échoué ; jamais « fait ».
    expect((await episodes(titulaire)).map((e) => e.resultat)).toEqual(["echec"]);
  });

  it("validé, puis une panne 502 du serveur : la proposition close « incertaine », jamais rejouée", async () => {
    const { jeton, titulaire } = await brancheEssai("audit-incertain@exemple.fr");
    // Le prénom du titulaire part : l'appel attend son accord.
    const [p] = await outil(jeton, "t_essai__creer_note", { texte: "Camille PANNE502" });
    expect(p).toMatchObject({ decision: "proposer" });
    const r = await appel(`/a-valider/${p.aValider}`, jeton, { decision: "oui" });
    expect(r.statut).toBe(400);
    expect(r.corps.erreur).toMatch(/^incertain/);
    // Plus dans la file ; un second « oui » ne refait rien.
    expect((await appel("/a-valider", jeton)).corps).toEqual([]);
    expect((await appel(`/a-valider/${p.aValider}`, jeton, { decision: "oui" })).statut).toBe(400);
    expect(await appelsOutils()).toHaveLength(1);
    expect((await episodes(titulaire)).map((e) => e.resultat)).toEqual(["incertain"]);
  });

  it("en « agir », une panne 502 est dite incertaine au modèle et écrite au journal", async () => {
    const { jeton, titulaire } = await brancheEssai("audit-incertain-agir@exemple.fr");
    await dejaFait(titulaire);
    const [a] = await outil(jeton, "t_essai__creer_note", { texte: "note PANNE502" });
    expect(a).toMatchObject({ decision: "refuser", raison: "échec" });
    expect((await episodes(titulaire)).map((e) => e.resultat)).toEqual(["incertain"]);
  });
});

describe("Stripe", () => {
  it("une session payée plus tard (SEPA) ne donne rien avant l'encaissement", async () => {
    const { titulaire } = await inscrire("audit-sepa@exemple.fr");
    const objet = { customer: "cus_sepa", metadata: { titulaire, offre: "plus" } };
    expect(await stripe({ id: "evt_s1", type: "checkout.session.completed", data: { object: { ...objet, payment_status: "unpaid" } } })).toBe(200);
    expect(await env.ANNUAIRE.prepare("SELECT offre FROM titulaires WHERE id = ?").bind(titulaire).first("offre")).toBe("free");
    expect(await stripe({ id: "evt_s2", type: "checkout.session.async_payment_succeeded", data: { object: { ...objet, payment_status: "paid" } } })).toBe(200);
    expect(await env.ANNUAIRE.prepare("SELECT offre FROM titulaires WHERE id = ?").bind(titulaire).first("offre")).toBe("plus");
  });

  it("pendant le changement d'un secret, une signature valide parmi plusieurs suffit ; aucune valide, refusé", async () => {
    const { titulaire } = await inscrire("audit-rotation@exemple.fr");
    const evt = { id: "evt_r1", type: "invoice.paid", data: { object: { customer: "cus_r", metadata: { titulaire, offre: "plus" } } } };
    expect(await stripe(evt, (b) => [b, "0".repeat(64)])).toBe(200);
    expect(await stripe({ ...evt, id: "evt_r2" }, () => ["0".repeat(64), "1".repeat(64)])).toBe(401);
  });
});

describe("l'export, les règles, le journal", () => {
  it("l'export donne aussi les brouillons, les sources et les outils tiers (sans jeton)", async () => {
    const { jeton } = await brancheEssai("audit-export@exemple.fr");
    const e = (await appel("/export", jeton)).corps as Json;
    expect(e).toHaveProperty("brouillons");
    expect(e).toHaveProperty("sources");
    expect(e.outils_tiers).toEqual([expect.objectContaining({ id: "essai", etat: "actif" })]);
    expect(JSON.stringify(e.outils_tiers)).not.toMatch(/connexion|jeton|acces/);
  });

  it("une règle dans un domaine qui n'existe pas est refusée", async () => {
    const { jeton } = await inscrire("audit-domaine@exemple.fr");
    expect((await appel("/regles", jeton, { texte: "Jamais de virement", domaine: "mail", motif: "virement" })).statut).toBe(400);
    expect((await appel("/regles", jeton, { texte: "Jamais de virement", domaine: "mails", motif: "virement" })).statut).toBe(201);
  });

  it("un mail observé (pas parti) laisse au journal à qui et quoi, jamais son texte", async () => {
    const { jeton, titulaire } = await inscrire("audit-observe@exemple.fr");
    await appel("/autonomie/domaine", jeton, { domaine: "mails", niveau: "observer" }, "PUT");
    const [a] = await outil(jeton, "envoyer_mail", { a: "audit-observe@exemple.fr", sujet: "Bilan", corps: "Le texte secret du mail" });
    expect(a).toMatchObject({ decision: "observer" });
    const [e] = await episodes(titulaire);
    expect(e.resultat).toBe("observer");
    expect(e.resume).toContain("Bilan");
    expect(e.resume).not.toContain("Le texte secret du mail");
  });
});
