// C4.2 : les mains Google. Le clone agit vraiment chez Gmail et dans l'agenda, par le relais, seulement avec l'autorisation
// d'agir que le titulaire donne lui-même ; une action n'est dite faite que confirmée par Google ; un mail part après sa
// fenêtre d'annulation ; aucun envoi autonome chez un vrai titulaire tant que MEGGA ne l'a pas ouvert.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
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

const outil = async (jeton: string, nom: string, entree: unknown) =>
  ((await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json).actions.find((a: Json) => a.outil === nom);

async function brancher(jeton: string, service: string, code: string, ecriture = false) {
  const u = new URL((await appel("/comptes/lien", jeton, { service, ...(ecriture ? { ecriture: true } : {}) })).corps.url);
  const r = await appel("/comptes/retour", jeton, { code, etat: u.searchParams.get("state") });
  return { url: u, statut: r.statut, corps: r.corps };
}

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

/** Les écritures reçues par le faux Google. */
async function ecritures() {
  const j = (await (await env.FAUX.fetch("https://x/__journal")).json()) as { methode: string; hote: string; chemin: string; corps: string }[];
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
    expect(journal[0].sortie).toMatchObject({ etat: "parti" });
    expect(journal[0].sortie.lien).toMatch(/^https:\/\/mail\.google\.com\/mail\/\?authuser=camille%40gmail\.example#all\/fil-parti-/);
    // Le texte du mail ne reste pas dans la sortie.
    expect(await dans(titulaire, async (m) => m.sql<{ entree_c: string | null }>("SELECT entree_c FROM sorties")[0].entree_c)).toBeNull();

    // Un second, annulé dans sa fenêtre : rien ne part ; l'annuler deux fois est refusé.
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const b = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Oups", corps: "Pas encore" });
    const oui = (await appel(`/a-valider/${b.aValider}`, jeton, { decision: "oui" })).corps;
    const ligne = ((await appel("/journal", jeton)).corps as Json[])[0];
    // Le « oui » donne la ligne du journal du mail en attente : l'écran l'annule d'ici.
    expect(oui).toMatchObject({ etat: "valide", envoi: ligne.id });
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

  it("le clone en pause : le mail validé ne part pas", async () => {
    const { jeton, titulaire } = await inscrire("c42-pause@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Avant la pause", corps: "Bonjour" });
    await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    await appel("/pause", jeton, { pause: true });
    await fenetrePassee(titulaire);
    expect(await ecritures()).toEqual([]);
    expect(((await appel("/journal", jeton)).corps as Json[])[0].sortie).toMatchObject({ etat: "annule" });
  });

  it("chercher, lire et archiver chez Gmail ; un mail disparu n'est jamais dit archivé", async () => {
    const { jeton, titulaire } = await inscrire("c42-archive@exemple.fr");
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
    expect(await outil(jeton, "archiver_mail", { id: ids[0].id })).toMatchObject({ decision: "agir" });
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

  it("créer un événement dans l'agenda ; avec des invités, il attend l'accord", async () => {
    const { jeton } = await inscrire("c42-agenda@exemple.fr");
    await brancher(jeton, "google_agenda", "code-agenda");
    await brancher(jeton, "google_agenda", "code-ecriture", true);
    expect(await outil(jeton, "creer_evenement", { titre: "Bloc de travail", debut: "2026-12-02T09:00:00", fin: "2026-12-02T11:00:00" })).toMatchObject({ decision: "agir" });
    const [cree] = await ecritures();
    expect(cree.chemin).toBe("/calendar/v3/calendars/primary/events");
    expect(JSON.parse(cree.corps)).toEqual({ summary: "Bloc de travail", start: { dateTime: "2026-12-02T09:00:00", timeZone: "Europe/Paris" }, end: { dateTime: "2026-12-02T11:00:00", timeZone: "Europe/Paris" } });
    expect(((await appel("/journal", jeton)).corps as Json[])[0].sortie).toMatchObject({ etat: "parti", lien: expect.stringMatching(/^https:\/\/www\.google\.com\/calendar\/event/) });
    const a = await outil(jeton, "creer_evenement", { titre: "Point", debut: "2026-12-03T09:00:00", fin: "2026-12-03T10:00:00", avec: ["paul@cabinet-exemple.fr"] });
    expect(a.decision).toBe("proposer");
    await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    const invitation = (await ecritures()).at(-1)!;
    expect(invitation.chemin).toBe("/calendar/v3/calendars/primary/events");
    expect(JSON.parse(invitation.corps).attendees).toEqual([{ email: "paul@cabinet-exemple.fr" }]);
  });
});
