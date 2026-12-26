// C4.2 : les mains Google. Le clone agit vraiment chez Gmail et dans l'agenda, par le relais, seulement avec l'autorisation
// d'agir que le titulaire donne lui-même ; une action n'est dite faite que confirmée par Google ; un mail part après sa
// fenêtre d'annulation ; aucun envoi autonome chez un vrai titulaire tant que MEGGA ne l'a pas ouvert.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";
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
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as Json;

const outil = async (jeton: string, nom: string, entree: unknown) =>
  ((await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json).actions.find((a: Json) => a.outil === nom);
/** Une carte d'« À valider », par son numéro. */
const carte = async (jeton: string, id: number) => ((await appel("/a-valider", jeton)).corps as Json[]).find((x) => x.id === id);

async function brancher(jeton: string, service: string, code: string, ecriture = false) {
  const u = new URL((await appel("/comptes/lien", jeton, { service, ...(ecriture ? { ecriture: true } : {}) })).corps.url);
  const r = await appel("/comptes/retour", jeton, { code, etat: u.searchParams.get("state") });
  return { url: u, statut: r.statut, corps: r.corps };
}

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

/** Les écritures reçues par le faux Google. */
async function ecritures() {
  const j = (await (await env.FAUX.fetch("https://x/__journal")).json()) as { methode: string; hote: string; chemin: string; q: string; corps: string }[];
  return j.filter((x) => x.methode === "POST" && /google\.example$/.test(x.hote) && !/oauth2/.test(x.hote));
}
const brut = (corps: string) => new TextDecoder().decode(Uint8Array.from(atob((JSON.parse(corps).raw as string).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
const texteDuMail = (raw: string) => {
  const [, b] = raw.split("\r\n\r\n");
  return new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\r\n/g, "")), (c) => c.charCodeAt(0)));
};

/** L'alarme des envois, jouée tout de suite (la fenêtre d'annulation passée). */
async function fenetrePassee(titulaire: string) {
  await dans(titulaire, async (m) => {
    m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'envoi'");
  });
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("les mains Google (C4.2)", () => {
  it("sans l'autorisation d'agir, rien n'est écrit chez Google ; la carte reste", async () => {
    const { jeton } = await inscrire("c42-lecture@exemple.fr");
    expect((await brancher(jeton, "gmail", "code-gmail")).statut).toBe(200);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour" });
    expect(a.decision).toBe("proposer");
    const r = await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    expect([r.statut, r.corps.erreur]).toEqual([400, "actions non autorisées : autoriser les actions dans Mes comptes"]);
    expect((await appel("/a-valider", jeton)).corps).toHaveLength(1);
    expect(await ecritures()).toEqual([]);
    expect(((await appel("/accueil", jeton)).corps.comptes as Json[]).find((c) => c.service === "gmail")).toMatchObject({ agir: false });
  });

  it("l'autorisation d'agir se demande en plus de la lecture ; décochée chez Google, rien ne change", async () => {
    const { jeton } = await inscrire("c42-accord@exemple.fr");
    expect((await appel("/comptes/lien", jeton, { service: "gmail", ecriture: true })).statut).toBe(400);
    await brancher(jeton, "gmail", "code-gmail");
    const refus = await brancher(jeton, "gmail", "code-ecriture-refusee", true);
    expect(refus.url.searchParams.get("scope")).toContain("gmail.modify");
    expect(refus.statut).toBe(400);
    expect(((await appel("/accueil", jeton)).corps.comptes as Json[]).find((c) => c.service === "gmail")).toMatchObject({ etat: "branche", agir: false });
    expect((await brancher(jeton, "gmail", "code-ecriture", true)).statut).toBe(200);
    expect(((await appel("/accueil", jeton)).corps.comptes as Json[]).find((c) => c.service === "gmail")).toMatchObject({ etat: "branche", agir: true });
    expect((await appel("/comptes/lien", jeton, { service: "gmail", ecriture: true })).statut).toBe(400);
  });

  it("un mail validé part après sa fenêtre, signé, confirmé par Gmail ; un autre s'annule", async () => {
    const { jeton, titulaire } = await inscrire("c42-envoi@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis été", corps: "Bonjour Julie,\n\nVoici le devis.\n\nBelle journée" });
    // L'aperçu dit la signature qui partira avec le texte.
    expect((await appel("/a-valider", jeton)).corps[0].apercu).toMatchObject({ corps: "Bonjour Julie,\n\nVoici le devis.\n\nBelle journée", signature: "Rédigé avec mon assistant" });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    // Dans sa fenêtre : rien n'est parti, le journal le dit annulable.
    expect(await ecritures()).toEqual([]);
    let journal = (await appel("/journal", jeton)).corps as Json[];
    expect(journal[0]).toMatchObject({ resultat: "valide", sortie: { etat: "en_attente", lien: null } });
    await fenetrePassee(titulaire);
    const [envoi] = await ecritures();
    expect(envoi.chemin).toBe("/gmail/v1/users/me/messages/send");
    const mail = brut(envoi.corps);
    expect(mail).toContain("To: julie@exemple.fr");
    expect(mail).toContain("Subject: =?UTF-8?B?");
    expect(texteDuMail(mail)).toBe("Bonjour Julie,\r\n\r\nVoici le devis.\r\n\r\nBelle journée\r\n\r\nRédigé avec mon assistant");
    journal = (await appel("/journal", jeton)).corps as Json[];
    expect(journal[0].sortie).toMatchObject({ etat: "parti", signature: "Rédigé avec mon assistant" });
    // La signature partie avec le mail, même si l'autorisation d'agir est retirée ensuite.
    expect(journal[0].apercu).toMatchObject({ corps: "Bonjour Julie,\n\nVoici le devis.\n\nBelle journée", signature: "Rédigé avec mon assistant" });
    expect(journal[0].sortie.lien).toMatch(/^https:\/\/mail\.google\.com\/mail\/\?authuser=camille%40gmail\.example#all\/fil-parti-/);
    // Le texte du mail ne reste pas dans la sortie.
    expect(await dans(titulaire, async (m) => m.sql<{ entree_c: string | null }>("SELECT entree_c FROM sorties")[0].entree_c)).toBeNull();

    // Un second, annulé dans sa fenêtre : rien ne part ; l'annuler deux fois est refusé.
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const b = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Oups", corps: "Pas encore" });
    const oui = (await appel(`/a-valider/${b.aValider}`, jeton, { decision: "oui" })).corps;
    const ligne = ((await appel("/journal", jeton)).corps as Json[])[0];
    // Le « oui » donne la ligne du journal du mail en attente : l'écran l'annule d'ici.
    expect(oui).toMatchObject({ etat: "valide", envoi: ligne.id, part: expect.any(String) });
    // Dans sa fenêtre, le texte ne va pas à l'écran : il n'est pas encore parti.
    expect(ligne.apercu.corps).toBe("");
    expect(ligne.sortie.part).toBe(oui.part);
    expect((await appel(`/journal/${ligne.id}/annuler`, jeton, {})).corps).toEqual({ annule: true });
    expect((await appel(`/journal/${ligne.id}/annuler`, jeton, {})).statut).toBe(400);
    await fenetrePassee(titulaire);
    expect(await ecritures()).toEqual([]);
    expect(((await appel("/journal", jeton)).corps as Json[])[0].sortie).toMatchObject({ etat: "annule" });
    expect((await appel("/journal/abc/annuler", jeton, {})).statut).toBe(404);
  });

  it("un sujet piégé n'ajoute jamais d'en-tête (ni copie cachée, ni autre destinataire)", async () => {
    const { jeton, titulaire } = await inscrire("c42-entete@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis\r\nBcc: pirate@pirate.example", corps: "Bonjour" });
    await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    await fenetrePassee(titulaire);
    const mail = brut((await ecritures())[0].corps);
    const entetes = mail.split("\r\n\r\n")[0].split("\r\n");
    expect(entetes.filter((l) => /^(bcc|cc|to):/i.test(l))).toEqual(["To: julie@exemple.fr"]);
    expect(mail).not.toMatch(/\r\nBcc:/i);
  });

  it("chez un vrai titulaire, « agir » pour envoyer reste « proposer » tant que MEGGA ne l'a pas ouvert", async () => {
    const { jeton, titulaire } = await inscrire("c42-autonome@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    await appel("/autonomie", jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT");
    await dans(titulaire, async (m) => {
      m.sql("INSERT INTO episodes (domaine, genre, resume_c, resultat, le) VALUES ('mails', 'envoyer', ?, 'valide', ?)", await m.c("envoyer_mail {}", "episodes:resume"), Date.now());
    });
    expect(await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "x", corps: "y" })).toMatchObject({ decision: "proposer" });
    // Ouvert par MEGGA : l'autonomie choisie s'applique.
    await dans(titulaire, async (m) => m.poser("envois_autonomes", "1"));
    expect(await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "x", corps: "y" })).toMatchObject({ decision: "agir" });
    const j = (await appel("/journal", jeton)).corps as Json[];
    expect(j[0]).toMatchObject({ resultat: "fait", sortie: { etat: "en_attente" } });
  });

  it("un envoi en panne est réessayé, puis dit en échec, et le titulaire est prévenu", async () => {
    const { jeton, titulaire } = await inscrire("c42-panne@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "PANNE prevue", corps: "Bonjour" });
    await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    for (let i = 0; i < 3; i++) await fenetrePassee(titulaire);
    expect((await ecritures()).filter((x) => x.chemin.endsWith("/send"))).toHaveLength(3);
    expect(((await appel("/journal", jeton)).corps as Json[])[0].sortie).toMatchObject({ etat: "echec" });
    expect(((await appel("/notifications", jeton)).corps as Json[])[0].texte).toBe("Un mail n'est pas parti : PANNE prevue");
  });

  it("une réponse de Gmail perdue : le nouvel essai retrouve le mail parti, jamais deux envois", async () => {
    const { jeton, titulaire } = await inscrire("c42-perdu@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "PERDU en route", corps: "Bonjour" });
    await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    for (let i = 0; i < 3; i++) await fenetrePassee(titulaire);
    expect((await ecritures()).filter((x) => x.chemin.endsWith("/send"))).toHaveLength(1);
    expect(((await appel("/journal", jeton)).corps as Json[])[0].sortie).toMatchObject({ etat: "parti" });
  });

  it("une réponse à un numéro sans mail de Gmail : figée à rien, jamais accrochée au fil d'un autre", async () => {
    const { jeton, titulaire } = await inscrire("c42-reponse-figee@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Re", corps: "Bonjour", en_reponse_a: 4242 });
    const entree = await dans(titulaire, async (m) => JSON.parse(await m.d(m.sql<{ entree_c: string }>("SELECT entree_c FROM a_valider WHERE id = ?", a.aValider)[0].entree_c, "a_valider:entree")));
    expect(entree.gmail_reponse).toBeNull();
    const r = await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    expect([r.statut, r.corps.erreur]).toEqual([400, "mail introuvable : il n'est pas dans la boîte"]);
  });

  it("un compte à rebrancher : rien ne part, rien n'est dit fait, jamais la boîte d'exemple", async () => {
    const { jeton, titulaire } = await inscrire("c42-rebrancher@exemple.fr");
    await dejaFait(titulaire);
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour" });
    await dans(titulaire, async (m) => m.sql("UPDATE comptes SET etat = 'a_rebrancher'"));
    const r = await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    expect([r.statut, r.corps.erreur]).toEqual([400, "compte Google à rebrancher"]);
    expect(await dans(titulaire, async (m) => m.sql<{ n: number }>("SELECT COUNT(*) AS n FROM mails WHERE sens = 'envoye'")[0].n)).toBe(0);
    // L'agenda jamais branché, Gmail seul : créer un événement ne retombe pas sur l'agenda d'exemple.
    await dans(titulaire, async (m) => m.sql("UPDATE comptes SET etat = 'branche'"));
    expect(await outil(jeton, "creer_evenement", { titre: "Bloc", debut: "2026-12-02T09:00:00", fin: "2026-12-02T10:00:00" })).toMatchObject({ decision: "refuser", raison: "échec" });
    expect(await dans(titulaire, async (m) => m.sql<{ n: number }>("SELECT COUNT(*) AS n FROM evenements")[0].n)).toBe(0);
  });

  it("un contenu lu ne pilote jamais les mains : l'archivage qui suit une lecture est proposé, jamais fait seul", async () => {
    const { jeton } = await inscrire("c42-tri@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    // Archiver est en « agir » par défaut : sans lecture avant, il se ferait seul.
    const r = (await appel("/messages", jeton, { texte: "Range mes mails de devis." })).corps as Json;
    expect(r.actions.map((a: Json) => [a.outil, a.decision])).toEqual([
      ["chercher_mails", "lu"],
      ["archiver_mail", "proposer"],
    ]);
    expect((await appel("/a-valider", jeton)).corps[0]).toMatchObject({ outil: "archiver_mail", motif: "contenu", lot: false });
    expect(await ecritures()).toEqual([]);
  });

  it("Gmail remplace l'identifiant de message et la réponse se perd : le mail est retrouvé, jamais renvoyé", async () => {
    const { jeton, titulaire } = await inscrire("c42-remplace@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "REMPLACE PERDU", corps: "Bonjour" });
    await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    for (let i = 0; i < 3; i++) await fenetrePassee(titulaire);
    expect((await ecritures()).filter((x) => x.chemin.endsWith("/send"))).toHaveLength(1);
    expect(((await appel("/journal", jeton)).corps as Json[])[0].sortie).toMatchObject({ etat: "parti" });
  });

  it("un événement dont la réponse se perd : revalidé, il n'est jamais créé deux fois", async () => {
    const { jeton } = await inscrire("c42-ev-perdu@exemple.fr");
    await brancher(jeton, "google_agenda", "code-agenda");
    await brancher(jeton, "google_agenda", "code-ecriture", true);
    const a = await outil(jeton, "creer_evenement", { titre: "PERDU Point", debut: "2026-12-03T09:00:00", fin: "2026-12-03T10:00:00", avec: ["paul@cabinet-exemple.fr"] });
    expect(a.decision).toBe("proposer");
    const r1 = await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    expect(r1.statut).toBe(400);
    expect((await appel("/a-valider", jeton)).corps).toHaveLength(1);
    // Revalidé : le même identifiant, Google dit 409 (déjà créé), c'est fait.
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    const posts = (await ecritures()).filter((x) => x.chemin.endsWith("/events"));
    expect(posts).toHaveLength(2);
    expect(new Set(posts.map((x) => JSON.parse(x.corps).id)).size).toBe(1);
  });

  it("débrancher Google : les propositions en attente expirent, rien ne retombe sur la boîte d'exemple", async () => {
    const { jeton, titulaire } = await inscrire("c42-debranche@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour" });
    const b = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Fenêtre", corps: "Bonjour" });
    await appel(`/a-valider/${b.aValider}`, jeton, { decision: "oui" });
    expect((await appel("/comptes/google", jeton, undefined, "DELETE")).statut).toBe(200);
    expect((await appel("/a-valider", jeton)).corps).toEqual([]);
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).statut).toBe(400);
    await fenetrePassee(titulaire);
    expect((await ecritures()).filter((x) => x.chemin.endsWith("/send"))).toEqual([]);
    expect(await dans(titulaire, async (m) => m.sql<{ n: number }>("SELECT COUNT(*) AS n FROM mails WHERE sens = 'envoye'")[0].n)).toBe(0);
    const j = (await appel("/journal", jeton)).corps as Json[];
    expect(j.map((l) => [l.resultat, l.sortie?.etat ?? null])).toEqual([
      ["expire", null],
      ["valide", "annule"],
    ]);
    // Le texte du mail annulé ne reste pas au journal.
    expect(j[1].apercu.corps).toBe("");
    const resume = await dans(titulaire, async (m) => m.d(m.sql<{ resume_c: string }>("SELECT resume_c FROM episodes WHERE resultat = 'valide'")[0].resume_c, "episodes:resume"));
    expect(resume).not.toContain("Bonjour");
  });

  it("le fil d'une tâche qui a reçu le corps d'un mail de Gmail n'est jamais gardé, même quand elle attend un accord", async () => {
    const { jeton, titulaire } = await inscrire("c42-fil@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await appel("/messages", jeton, { texte: "Range mes mails de devis." });
    await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour Julie." });
    const fils = await dans(titulaire, async (m) => m.sql<{ origine: string; fil: number }>("SELECT origine, fil_c IS NOT NULL AS fil FROM taches ORDER BY cree_le"));
    // La première a lu Gmail : pas de fil ; la seconde n'a rien lu et attend l'accord : son fil est gardé.
    expect(fils.slice(-2).map((x) => x.fil)).toEqual([0, 1]);
  });

  it("le clone en pause : le mail validé ne part pas, et rien ne se valide", async () => {
    const { jeton, titulaire } = await inscrire("c42-pause@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Avant la pause", corps: "Bonjour" });
    await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    await appel("/pause", jeton, { pause: true });
    await fenetrePassee(titulaire);
    expect(await ecritures()).toEqual([]);
    expect(((await appel("/journal", jeton)).corps as Json[])[0].sortie).toMatchObject({ etat: "annule" });
    // Une proposition faite avant la pause ne se valide pas pendant.
    await appel("/pause", jeton, { pause: false });
    const b = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Après", corps: "Bonjour" });
    await appel("/pause", jeton, { pause: true });
    const r = await appel(`/a-valider/${b.aValider}`, jeton, { decision: "oui" });
    expect([r.statut, r.corps.erreur]).toEqual([400, "clone en pause : rien ne part"]);
  });

  it("chercher, lire et archiver chez Gmail ; un mail disparu n'est jamais dit archivé", async () => {
    const { jeton, titulaire } = await inscrire("c42-archive@exemple.fr");
    await dejaFait(titulaire);
    await brancher(jeton, "gmail", "code-gmail");
    const r = (await appel("/messages", jeton, { texte: `OUTIL chercher_mails ${JSON.stringify({ requete: "devis" })}` })).corps as Json;
    expect(r.actions[0]).toMatchObject({ outil: "chercher_mails", decision: "lu" });
    const ids = await dans(titulaire, async (m) => m.sql<{ id: number; corps_c: string }>("SELECT id, corps_c FROM mails WHERE source = 'outil'"));
    expect(ids.length).toBeGreaterThan(0);
    // Des en-têtes seulement : aucun corps gardé.
    for (const x of ids) expect(await dans(titulaire, (m) => m.d(x.corps_c, "mails:corps"))).toBe("");
    // Sans l'autorisation d'agir, archiver échoue sans rien écrire.
    expect(await outil(jeton, "archiver_mail", { id: ids[0].id })).toMatchObject({ decision: "refuser", raison: "échec" });
    expect(await ecritures()).toEqual([]);
    await brancher(jeton, "gmail", "code-ecriture", true);
    // Le numéro figé à la proposition : repris par un autre mail, il est refusé.
    await appel("/autonomie", jeton, { domaine: "mails", genre: "agir", niveau: "proposer" }, "PUT");
    const p = await outil(jeton, "archiver_mail", { id: ids[0].id });
    expect(p.decision).toBe("proposer");
    await dans(titulaire, async (m) => m.sql("UPDATE mails SET externe = 'autre-mail' WHERE id = ?", ids[0].id));
    const refus = await appel(`/a-valider/${p.aValider}`, jeton, { decision: "oui" });
    expect([refus.statut, refus.corps.erreur]).toEqual([400, "mail introuvable : il n'est plus dans la boîte"]);
    expect(await ecritures()).toEqual([]);
    await appel(`/a-valider/${p.aValider}`, jeton, { decision: "non" });
    await appel("/autonomie", jeton, { domaine: "mails", genre: "agir", niveau: "agir" }, "PUT");
    expect(await outil(jeton, "archiver_mail", { id: ids[1].id })).toMatchObject({ decision: "agir" });
    const [modif] = await ecritures();
    expect(modif.chemin).toMatch(/\/gmail\/v1\/users\/me\/messages\/[^/]+\/modify$/);
    expect(JSON.parse(modif.corps)).toEqual({ removeLabelIds: ["INBOX"] });
    expect(((await appel("/journal", jeton)).corps as Json[])[0]).toMatchObject({ resultat: "fait", sortie: { etat: "parti" } });
    const disparu = await dans(titulaire, async (m) => {
      m.sql("INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, externe, source) VALUES ('recu', ?, ?, ?, ?, ?, 'disparu', 'outil')", await m.c("x@y.fr", "mails:de"), await m.c("c@y.fr", "mails:a"), await m.c("Vieux", "mails:sujet"), await m.c("", "mails:corps"), Date.now());
      return m.dernier();
    });
    expect(await outil(jeton, "archiver_mail", { id: disparu })).toMatchObject({ decision: "refuser", raison: "échec" });
    expect(await dans(titulaire, async (m) => m.sql<{ archive: number }>("SELECT archive FROM mails WHERE id = ?", disparu)[0].archive)).toBe(0);
  });

  it("un mail dont les en-têtes sont vidés : relu avant que l'action parte ou soit proposée ; introuvable ou en panne, l'action est refusée, jamais proposée muette", async () => {
    const { jeton, titulaire } = await inscrire("c42-entetes-vides@exemple.fr");
    await dejaFait(titulaire);
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    await outil(jeton, "chercher_mails", { requete: "devis" });
    const [un, deux, trois] = await dans(titulaire, async (m) => m.sql<{ id: number }>("SELECT id FROM mails WHERE source = 'outil' ORDER BY id").map((x) => x.id));
    // Extraits d'une source, vidés avec leur corps (entetes.ts).
    const vider = (externe?: string) =>
      dans(titulaire, async (m) => {
        m.sql("UPDATE mails SET de_c = '', a_c = '', sujet_c = '', cite_le = NULL, source = 'gmail_recus', lu_par_ingestion = 1");
        if (externe) m.sql("UPDATE mails SET externe = ? WHERE id = ?", externe, trois);
      });
    const vides = async () => dans(titulaire, async (m) => m.sql<{ id: number }>("SELECT id FROM mails WHERE sujet_c = '' ORDER BY id").map((x) => x.id));
    const mail = { de: { adresse: expect.stringContaining("@"), nom: null }, sujet: expect.stringMatching(/^(Devis|Question) \d+$|^Votre facture$/) };

    // Cité à l'instant (entetes.ts) : ses en-têtes restent douze mois de plus.
    const cites = async () => dans(titulaire, async (m) => m.sql<{ id: number }>("SELECT id FROM mails WHERE cite_le > ? ORDER BY id", Date.now() - 60_000).map((x) => x.id));

    // Lu par un outil : rempli, jamais cité. Retrouvés par une recherche : de même.
    await vider();
    expect(await outil(jeton, "lire_mail", { id: un })).toMatchObject({ decision: "lu" });
    expect(await vides()).not.toContain(un);
    await outil(jeton, "chercher_mails", { requete: "devis" });
    expect([await vides(), await cites()]).toEqual([[], []]);
    // Proposées : la carte dit le mail, ou celui auquel on répond ; le Journal aussi, après un « non ».
    await vider();
    await appel("/autonomie", jeton, { domaine: "mails", genre: "agir", niveau: "proposer" }, "PUT");
    const cartes: [string, Json, string][] = [
      ["archiver_mail", { id: un }, "mail"],
      ["etiqueter_mail", { id: deux, etiquette: "Devis" }, "mail"],
      ["envoyer_mail", { a: "julie@exemple.fr", sujet: "Re", corps: "Bonjour", en_reponse_a: trois }, "reponseA"],
    ];
    for (const [nom, entree, champ] of cartes) {
      const p = await outil(jeton, nom, entree);
      expect(p, nom).toMatchObject({ decision: "proposer" });
      const carte = ((await appel("/a-valider", jeton)).corps as Json[]).find((x) => x.id === p.aValider);
      expect(carte?.apercu[champ], nom).toEqual(mail);
      await appel(`/a-valider/${p.aValider}`, jeton, { decision: "non" });
      expect(((await appel("/journal", jeton)).corps as Json[])[0].apercu[champ], nom).toEqual(mail);
    }
    // Un envoyé garde son destinataire, un en-tête peut manquer seul : l'expéditeur vidé, l'objet là, il est relu aussi.
    await dans(titulaire, async (m) => m.sql("UPDATE mails SET de_c = '' WHERE id = ?", un));
    const seul = await outil(jeton, "archiver_mail", { id: un });
    expect((await carte(jeton, seul.aValider))?.apercu.mail).toEqual(mail);
    await appel(`/a-valider/${seul.aValider}`, jeton, { decision: "non" });
    // Faite sans validation : le Journal nomme le mail, cité au moment de l'action.
    await vider();
    await appel("/autonomie", jeton, { domaine: "mails", genre: "agir", niveau: "agir" }, "PUT");
    expect(await outil(jeton, "archiver_mail", { id: deux })).toMatchObject({ decision: "agir" });
    expect(((await appel("/journal", jeton)).corps as Json[])[0]).toMatchObject({ resultat: "fait", apercu: { mail } });
    expect(await cites()).toEqual([deux]);
    // Proposée, puis acceptée longtemps après : citée par le « oui ».
    await appel("/autonomie", jeton, { domaine: "mails", genre: "agir", niveau: "proposer" }, "PUT");
    const tard = await outil(jeton, "archiver_mail", { id: un });
    await dans(titulaire, async (m) => m.sql("UPDATE mails SET cite_le = 1"));
    expect((await appel(`/a-valider/${tard.aValider}`, jeton, { decision: "oui" })).statut).toBe(200);
    expect(await cites()).toEqual([un]);

    // Supprimé de la boîte, puis la boîte en panne : refusée au modèle, rien n'est proposé, rien ne part.
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await vider("disparu");
    const attendent = (await appel("/a-valider", jeton)).corps.length;
    const lignesAvant = (await appel("/journal", jeton)).corps.length;
    const refusees = async (id: number) => {
      for (const [niveau, nom, entree] of [["agir", "archiver_mail", { id }], ["proposer", "archiver_mail", { id }], ["proposer", "envoyer_mail", { a: "julie@exemple.fr", sujet: "Re", corps: "Bonjour", en_reponse_a: id }]] as const) {
        await appel("/autonomie", jeton, { domaine: "mails", genre: "agir", niveau }, "PUT");
        const r = (await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json;
        expect(r.actions[0], `${niveau} ${nom}`).toMatchObject({ outil: nom, decision: "refuser", raison: "échec" });
      }
    };
    await refusees(trois);
    await dans(titulaire, async (m) => m.sql("UPDATE comptes SET etat = 'a_rebrancher'"));
    await refusees(deux);
    expect([(await appel("/a-valider", jeton)).corps.length, (await appel("/journal", jeton)).corps.length, await ecritures()]).toEqual([attendent, lignesAvant, []]);
    expect(await vides()).toEqual(expect.arrayContaining([deux, trois]));
    // Un numéro qui ne mène à aucun mail : comme avant, proposé sans mail.
    await dans(titulaire, async (m) => m.sql("UPDATE comptes SET etat = 'branche'"));
    const p = await outil(jeton, "archiver_mail", { id: 4242 });
    expect(p.decision).toBe("proposer");
    expect(((await appel("/a-valider", jeton)).corps as Json[]).find((x) => x.id === p.aValider)?.apercu.mail).toBeNull();
  });

  it("observée, ou refusée par une règle, une action nomme aussi au Journal un mail aux en-têtes vidés ; la boîte en panne, elle reste ce qu'elle est", async () => {
    const { jeton, titulaire } = await inscrire("c42-observee@exemple.fr");
    await dejaFait(titulaire);
    await brancher(jeton, "gmail", "code-gmail");
    await outil(jeton, "chercher_mails", { requete: "devis" });
    const [{ id }] = await dans(titulaire, async (m) => m.sql<{ id: number }>("SELECT id FROM mails WHERE source = 'outil' ORDER BY id LIMIT 1"));
    const vider = () => dans(titulaire, async (m) => m.sql("UPDATE mails SET de_c = '', a_c = '', sujet_c = '', cite_le = NULL"));
    await appel("/regles", jeton, { texte: "Jamais de réponse aux relances", domaine: "mails", motif: "relance" });
    const cas: [string, string, Json, string][] = [
      ["observer", "archiver_mail", { id }, "mail"],
      ["refuser", "envoyer_mail", { a: "julie@exemple.fr", sujet: "relance", corps: "Bonjour", en_reponse_a: id }, "reponseA"],
    ];
    await appel("/autonomie", jeton, { domaine: "mails", genre: "agir", niveau: "observer" }, "PUT");
    for (const etat of ["branche", "a_rebrancher"])
      for (const [decision, nom, entree, champ] of cas) {
        await vider();
        await dans(titulaire, async (m) => m.sql("UPDATE comptes SET etat = ?", etat));
        expect(await outil(jeton, nom, entree), `${etat} ${nom}`).toMatchObject({ decision });
        const ligne = ((await appel("/journal", jeton)).corps as Json[])[0];
        expect([ligne.resultat, ligne.apercu.outil], `${etat} ${nom}`).toEqual([decision, nom]);
        if (etat === "branche") expect(ligne.apercu[champ], nom).toMatchObject({ sujet: expect.stringMatching(/\w/) });
        else expect(ligne.apercu[champ], nom).toBeNull();
      }
  });

  it("coupé par MEGGA pendant la relecture du mail : l'action qui partait seule ne part pas", async () => {
    const { jeton, titulaire } = await inscrire("c42-coupe@exemple.fr");
    await dejaFait(titulaire);
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    await appel("/autonomie", jeton, { domaine: "mails", genre: "agir", niveau: "agir" }, "PUT");
    await outil(jeton, "chercher_mails", { requete: "devis" });
    const [{ id }] = await dans(titulaire, async (m) => m.sql<{ id: number }>("SELECT id FROM mails WHERE source = 'outil' ORDER BY id LIMIT 1"));
    await dans(titulaire, async (m) => m.sql("UPDATE mails SET de_c = '', a_c = '', sujet_c = ''"));
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    // La coupure arrive quand le mail vient d'être relu, avant que ses en-têtes soient rangés : la décision est déjà prise.
    const remettre = await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => {
      const { m } = o as unknown as { m: Magasin };
      const c = m.c;
      m.c = async (t: string, ou: string) => {
        if (ou === "mails:sujet") await o.couperParMegga(true);
        return c.call(m, t, ou);
      };
      return () => void (m.c = c);
    });
    const a = await outil(jeton, "archiver_mail", { id });
    await dans(titulaire, async () => remettre());
    expect(a).toMatchObject({ decision: "refuser", raison: "clone coupé par MEGGA" });
    expect(await ecritures()).toEqual([]);
    expect(((await appel("/journal", jeton)).corps as Json[]).filter((x) => x.apercu.outil === "archiver_mail")).toEqual([]);
  });

  it("chaque champ d'un outil a le type de son schéma, sinon l'action est refusée ; ce que la carte montre est ce qui part", async () => {
    const { jeton, titulaire } = await inscrire("c42-types@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    await outil(jeton, "chercher_mails", { requete: "devis" });
    const [{ id }] = await dans(titulaire, async (m) => m.sql<{ id: number }>("SELECT id FROM mails WHERE source = 'outil' ORDER BY id LIMIT 1"));
    const mail = { a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour" };
    const rdv = { titre: "Point", debut: "2026-12-29T09:00:00", fin: "2026-12-29T10:00:00" };
    const objet = { valueOf: 1, toString: 1 };
    const invalides: [string, Json][] = [
      ["envoyer_mail", { ...mail, corps: ["Texte jamais montré"] }],
      ["envoyer_mail", { ...mail, sujet: { fr: "Devis" } }],
      ["envoyer_mail", { ...mail, en_reponse_a: objet }],
      ["envoyer_mail", { ...mail, en_reponse_a: [id] }],
      ["envoyer_mail", { ...mail, pieces: "1" }],
      ["envoyer_mail", { ...mail, pieces: [objet] }],
      ["archiver_mail", { id: objet }],
      ["archiver_mail", { id: 1.5 }],
      ["archiver_mail", { id: "le premier" }],
      ["archiver_mail", { id: true }],
      ["etiqueter_mail", { id, etiquette: ["Cachée"] }],
      ["creer_evenement", { ...rdv, titre: ["Titre caché"] }],
      ["lire_mail", { id: objet }],
    ];
    const attendent = (await appel("/a-valider", jeton)).corps;
    for (const [nom, entree] of invalides) expect(await outil(jeton, nom, entree), `${nom} ${JSON.stringify(entree)}`).toMatchObject({ decision: "refuser", raison: "entrée invalide" });
    expect((await appel("/a-valider", jeton)).corps).toEqual(attendent);
    // Des invités qui ne sont pas des adresses gardent leur refus.
    expect(await outil(jeton, "creer_evenement", { ...rdv, avec: [["julie@exemple.fr"]] })).toMatchObject({ decision: "refuser", raison: "destinataire illisible" });

    // Un numéro écrit en chiffres, un nombre dans un texte, un champ facultatif à null : ramenés à leur forme, dans la carte
    // comme dans ce qui part.
    const p = await outil(jeton, "envoyer_mail", { ...mail, sujet: 2026, corps: 42, en_reponse_a: String(id), pieces: null });
    expect(p.decision).toBe("proposer");
    expect((await carte(jeton, p.aValider))?.apercu).toMatchObject({ sujet: "2026", corps: "42", reponseA: { sujet: expect.any(String) } });
    const [gardee] = await dans(titulaire, async (m) => Promise.all(m.sql<{ entree_c: string }>("SELECT entree_c FROM a_valider WHERE id = ?", p.aValider).map(async (x) => JSON.parse(await m.d(x.entree_c, "a_valider:entree")))));
    expect(gardee).toMatchObject({ sujet: "2026", corps: "42", en_reponse_a: id });
    expect("pieces" in gardee).toBe(false);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    expect((await appel(`/a-valider/${p.aValider}`, jeton, { decision: "oui" })).statut).toBe(200);
    await fenetrePassee(titulaire);
    expect(texteDuMail(brut((await ecritures())[0].corps))).toBe("42\r\n\r\nRédigé avec mon assistant");
    // Un champ hors du schéma ne fait rien échouer.
    expect(await outil(jeton, "archiver_mail", { id, pourquoi: ["rangé"] })).toMatchObject({ decision: "proposer" });
    expect(await outil(jeton, "chercher_mails", { requete: 12, de: null, non_lus: false })).toMatchObject({ decision: "lu" });
    // Un booléen écrit en texte est refusé : « "false" » valait vrai. Au sas lui-même, le faux modèle ne sait pas lire ce refus.
    const seul = await dans(titulaire, async (m) => {
      const { executerOutil } = await import("../src/titulaire/moteur");
      const { OUTILS_CLONE } = await import("../src/titulaire/outils");
      return executerOutil(m, { type: "outil", id: "x", nom: "chercher_mails", entree: { non_lus: "false" } }, OUTILS_CLONE, "titulaire", "t", [], false);
    });
    expect(seul).toMatchObject({ erreur: true, contenu: "Invalid: non_lus.", action: { raison: "entrée invalide" } });
  });

  it("un événement de l'agenda au titre vidé : jamais une carte sans titre ; l'agenda relu, l'action est proposée", async () => {
    const { jeton, titulaire } = await inscrire("c42-titre-vide@exemple.fr");
    await dejaFait(titulaire);
    await brancher(jeton, "google_agenda", "code-agenda");
    await brancher(jeton, "google_agenda", "code-ecriture", true);
    const voir = () => outil(jeton, "voir_agenda", { du: "2026-11-01T00:00:00Z", au: "2027-01-31T00:00:00Z" });
    await voir();
    const [{ id }] = await dans(titulaire, async (m) => {
      m.sql("UPDATE evenements SET titre_c = '', avec_c = NULL WHERE externe IS NOT NULL");
      return m.sql<{ id: number }>("SELECT id FROM evenements WHERE externe IS NOT NULL ORDER BY id LIMIT 1");
    });
    const actions: [string, Json][] = [["modifier_evenement", { id, titre: "Nouveau" }], ["repondre_invitation", { id, reponse: "declined" }]];
    for (const [nom, entree] of actions) {
      const r = (await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json;
      expect(r.actions[0], nom).toMatchObject({ decision: "refuser", raison: "échec" });
      // Le modèle sait quoi faire.
      expect(r.reponse, nom).toContain("voir_agenda");
    }
    expect([(await appel("/a-valider", jeton)).corps, await ecritures()]).toEqual([[], []]);
    await voir();
    for (const [nom, entree] of actions) {
      const p = await outil(jeton, nom, entree);
      expect(p, nom).toMatchObject({ decision: "proposer" });
      expect((await carte(jeton, p.aValider))?.apercu.evenement.titre, nom).toMatch(/\w/);
    }
  });

  it("créer un événement dans l'agenda ; avec des invités, il attend l'accord", async () => {
    const { jeton, titulaire } = await inscrire("c42-agenda@exemple.fr");
    await dejaFait(titulaire);
    await brancher(jeton, "google_agenda", "code-agenda");
    await brancher(jeton, "google_agenda", "code-ecriture", true);
    expect(await outil(jeton, "creer_evenement", { titre: "Bloc de travail", debut: "2026-12-02T09:00:00", fin: "2026-12-02T11:00:00" })).toMatchObject({ decision: "agir" });
    const [cree] = await ecritures();
    expect(cree.chemin).toBe("/calendar/v3/calendars/primary/events");
    expect(cree.q).toBe("?sendUpdates=none");
    expect(JSON.parse(cree.corps)).toEqual({ id: expect.stringMatching(/^[a-v0-9]{26}$/), summary: "Bloc de travail", start: { dateTime: "2026-12-02T09:00:00", timeZone: "Europe/Paris" }, end: { dateTime: "2026-12-02T11:00:00", timeZone: "Europe/Paris" } });
    expect(((await appel("/journal", jeton)).corps as Json[])[0].sortie).toMatchObject({ etat: "parti", lien: expect.stringMatching(/^https:\/\/www\.google\.com\/calendar\/event/) });
    const a = await outil(jeton, "creer_evenement", { titre: "Point", debut: "2026-12-03T09:00:00", fin: "2026-12-03T10:00:00", avec: ["paul@cabinet-exemple.fr"] });
    expect(a.decision).toBe("proposer");
    await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    const invitation = (await ecritures()).at(-1)!;
    expect(invitation.chemin).toBe("/calendar/v3/calendars/primary/events");
    expect(invitation.q).toBe("?sendUpdates=all");
    expect(JSON.parse(invitation.corps).attendees).toEqual([{ email: "paul@cabinet-exemple.fr" }]);
  });
});
