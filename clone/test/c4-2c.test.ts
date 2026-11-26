// C4.2c : étiqueter un mail, modifier un événement, répondre à une invitation, chez Google, sous le même contrôle que C4.2a
// (l'autorisation d'agir, la confirmation par Google, À valider pour ce qui part vers des tiers).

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

const voirAgenda = async (jeton: string) =>
  (await appel("/messages", jeton, { texte: `OUTIL voir_agenda ${JSON.stringify({ du: "2026-11-01T00:00:00Z", au: "2027-01-31T00:00:00Z" })}` })).corps as Json;

describe("étiqueter, modifier un événement, répondre à une invitation (C4.2c)", () => {
  it("étiqueter : l'étiquette existante, une neuve créée, jamais une étiquette du système", async () => {
    const { jeton, titulaire } = await inscrire("c42c-etiquette@exemple.fr");
    await dejaFait(titulaire);
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    await appel("/messages", jeton, { texte: `OUTIL chercher_mails ${JSON.stringify({ requete: "devis" })}` });
    const id = await dans(titulaire, async (m) => m.sql<{ id: number }>("SELECT id FROM mails WHERE source = 'outil' ORDER BY id")[0].id);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    expect(await outil(jeton, "etiqueter_mail", { id, etiquette: "factures" })).toMatchObject({ decision: "agir" });
    let e = await ecritures();
    expect(e.map((x) => x.chemin)).toEqual([expect.stringMatching(/\/messages\/[^/]+\/modify$/)]);
    expect(JSON.parse(e[0].corps)).toEqual({ addLabelIds: ["Label_1"] });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    expect(await outil(jeton, "etiqueter_mail", { id, etiquette: "Devis 2027" })).toMatchObject({ decision: "agir" });
    e = await ecritures();
    expect(e.map((x) => x.chemin)).toEqual(["/gmail/v1/users/me/labels", expect.stringMatching(/\/modify$/)]);
    expect(JSON.parse(e[0].corps)).toMatchObject({ name: "Devis 2027" });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    expect(await outil(jeton, "etiqueter_mail", { id, etiquette: "spam" })).toMatchObject({ decision: "refuser", raison: "échec" });
    expect(await ecritures()).toEqual([]);
    expect(((await appel("/journal", jeton)).corps as Json[])[0]).toMatchObject({ resultat: "fait", apercu: { outil: "etiqueter_mail", etiquette: "Devis 2027" }, sortie: { etat: "parti" } });
  });

  it("modifier un événement : toujours proposé (ses invités sont prévenus), puis changé chez Google", async () => {
    const { jeton, titulaire } = await inscrire("c42c-modifier@exemple.fr");
    await brancher(jeton, "google_agenda", "code-agenda");
    await brancher(jeton, "google_agenda", "code-ecriture", true);
    const evs = await dansEvenements(jeton, titulaire);
    const julie = evs.find((x) => x.titre === "Rendez-vous avec Julie")!;
    // Même en « agir », envois ouverts et l'agenda déjà touché : toujours proposé, jamais en lot.
    await appel("/autonomie", jeton, { domaine: "agenda", genre: "envoyer", niveau: "agir" }, "PUT");
    await dans(titulaire, async (m) => {
      m.poser("envois_autonomes", "1");
      for (let i = 0; i < 5; i++)
        m.sql("INSERT INTO episodes (domaine, genre, resume_c, resultat, le) VALUES ('agenda', 'envoyer', ?, 'valide', ?)", await m.c("creer_evenement {}", "episodes:resume"), Date.now());
    });
    const a = await outil(jeton, "modifier_evenement", { id: julie.id, debut: "2026-12-01T11:00:00", fin: "2026-12-01T12:00:00" });
    expect(a.decision).toBe("proposer");
    expect(((await appel("/a-valider", jeton)).corps as Json[])[0]).toMatchObject({ motif: "tiers", lot: false, raison: "Des invités seront prévenus : cela attend toujours votre accord." });
    const [carte] = (await appel("/a-valider", jeton)).corps as Json[];
    expect(carte.apercu).toMatchObject({ outil: "modifier_evenement", evenement: { titre: "Rendez-vous avec Julie", avec: ["julie@exemple.fr"] }, debut: "2026-12-01T11:00:00", fin: "2026-12-01T12:00:00" });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    const [patch] = (await (await env.FAUX.fetch("https://x/__journal")).json() as Json[]).filter((x) => x.methode === "PATCH");
    expect([patch.chemin, patch.q]).toEqual(["/calendar/v3/calendars/primary/events/ev-1", "?sendUpdates=all"]);
    expect(JSON.parse(patch.corps)).toEqual({ start: { date: null, dateTime: "2026-12-01T11:00:00", timeZone: "Europe/Paris" }, end: { date: null, dateTime: "2026-12-01T12:00:00", timeZone: "Europe/Paris" } });
    const [ligne] = (await appel("/journal", jeton)).corps as Json[];
    expect(ligne.sortie).toMatchObject({ etat: "parti", lien: "https://www.google.com/calendar/event?eid=ev-1" });
    // Le journal dit l'heure d'avant (figée à la proposition), pas la nouvelle.
    expect(ligne.apercu).toMatchObject({ evenement: { debut: "2026-12-01T09:00:00+01:00", fin: "2026-12-01T10:00:00+01:00" }, debut: "2026-12-01T11:00:00" });
  });

  it("répondre à une invitation : seulement la réponse du titulaire ; un événement où il n'est pas invité est refusé", async () => {
    const { jeton, titulaire } = await inscrire("c42c-invitation@exemple.fr");
    await brancher(jeton, "google_agenda", "code-agenda");
    await brancher(jeton, "google_agenda", "code-ecriture", true);
    const evs = await dansEvenements(jeton, titulaire);
    const julie = evs.find((x) => x.titre === "Rendez-vous avec Julie")!;
    const conges = evs.find((x) => x.titre === "Congés")!;
    const a = await outil(jeton, "repondre_invitation", { id: julie.id, reponse: "declined" });
    expect(a.decision).toBe("proposer");
    expect(((await appel("/a-valider", jeton)).corps as Json[])[0].apercu).toMatchObject({ outil: "repondre_invitation", evenement: { titre: "Rendez-vous avec Julie" }, reponse: "declined" });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    const [patch] = (await (await env.FAUX.fetch("https://x/__journal")).json() as Json[]).filter((x) => x.methode === "PATCH");
    // Seulement sa propre réponse : la liste des autres invités n'est jamais renvoyée.
    expect(JSON.parse(patch.corps)).toEqual({ attendeesOmitted: true, attendees: [{ email: "camille@gmail.example", responseStatus: "declined" }] });
    // Une réponse hors de la liste n'est jamais proposée.
    expect(await outil(jeton, "repondre_invitation", { id: julie.id, reponse: "peut-etre" })).toMatchObject({ decision: "refuser", raison: "entrée invalide" });
    // Son propre événement (Congés, organisé par le titulaire) : on n'y répond pas.
    const b = await outil(jeton, "repondre_invitation", { id: conges.id, reponse: "accepted" });
    const r = await appel(`/a-valider/${b.aValider}`, jeton, { decision: "oui" });
    expect([r.statut, r.corps.erreur]).toEqual([400, "demande refusée : vous organisez cet événement"]);
  });

  it("un numéro qui ne mène à aucun événement, proposé avant la lecture : jamais résolu plus tard vers un autre", async () => {
    const { jeton, titulaire } = await inscrire("c42c-numero@exemple.fr");
    await brancher(jeton, "google_agenda", "code-agenda");
    await brancher(jeton, "google_agenda", "code-ecriture", true);
    const a = await outil(jeton, "repondre_invitation", { id: 1, reponse: "declined" });
    expect(a.decision).toBe("proposer");
    // Lu ensuite, l'agenda donne le numéro 1 à un vrai événement.
    expect((await dansEvenements(jeton, titulaire))[0].id).toBe(1);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const r = await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    expect([r.statut, r.corps.erreur]).toEqual([400, "événement introuvable : il n'est pas dans l'agenda"]);
    expect((await (await env.FAUX.fetch("https://x/__journal")).json() as Json[]).filter((x) => x.methode === "PATCH")).toEqual([]);
    // Changer l'heure demande le début et une fin après lui ; une modification vide est refusée.
    expect(await outil(jeton, "modifier_evenement", { id: 1, debut: "2026-12-01T11:00:00" })).toMatchObject({ decision: "refuser", raison: "entrée invalide" });
    expect(await outil(jeton, "modifier_evenement", { id: 1, titre: "" })).toMatchObject({ decision: "refuser", raison: "entrée invalide" });
    // Un « avant » donné par le modèle n'est jamais repris : l'aperçu ne ment pas.
    const faux = await outil(jeton, "modifier_evenement", { id: 999, titre: "X", avant: { titre: "Réunion banque", debut: "2026-12-05T10:00", fin: "2026-12-05T11:00" } });
    const carte = ((await appel("/a-valider", jeton)).corps as Json[]).find((c) => c.id === faux.aValider);
    expect(carte?.apercu.evenement).toBeNull();
  });

  it("un événement figé à la proposition : repris par un autre, il est refusé", async () => {
    const { jeton, titulaire } = await inscrire("c42c-fige@exemple.fr");
    await brancher(jeton, "google_agenda", "code-agenda");
    await brancher(jeton, "google_agenda", "code-ecriture", true);
    const julie = (await dansEvenements(jeton, titulaire)).find((x) => x.titre === "Rendez-vous avec Julie")!;
    const a = await outil(jeton, "modifier_evenement", { id: julie.id, titre: "Point Julie" });
    await dans(titulaire, async (m) => m.sql("UPDATE evenements SET externe = 'autre-ev' WHERE id = ?", julie.id));
    const r = await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    expect([r.statut, r.corps.erreur]).toEqual([400, "événement introuvable : il n'est plus dans l'agenda"]);
  });

  it("un événement sur la journée entière, organisé par le titulaire, reçoit une heure ; effacer l'agenda efface aussi ce que les outils ont vu", async () => {
    const { jeton, titulaire } = await inscrire("c42c-journee@exemple.fr");
    await brancher(jeton, "google_agenda", "code-agenda");
    await brancher(jeton, "google_agenda", "code-ecriture", true);
    const conges = (await dansEvenements(jeton, titulaire)).find((x) => x.titre === "Congés")!;
    const a = await outil(jeton, "modifier_evenement", { id: conges.id, titre: "Congés d'hiver" });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    expect(await dans(titulaire, async (m) => m.sql<{ n: number }>("SELECT COUNT(*) AS n FROM evenements WHERE source = 'outil'")[0].n)).toBeGreaterThan(0);
    expect((await appel("/sources", jeton, { genre: "agenda", mois: 1 }, "PUT")).statut).toBe(200);
    expect((await appel("/sources/arreter", jeton, { genre: "agenda", effacer: true })).statut).toBe(200);
    expect(await dans(titulaire, async (m) => m.sql<{ n: number }>("SELECT COUNT(*) AS n FROM evenements WHERE source = 'outil'")[0].n)).toBe(0);
  });

  it("sans compte Google, l'agenda d'exemple : l'événement change, la réponse s'acquitte", async () => {
    const { jeton, titulaire } = await inscrire("c42c-demo@exemple.fr");
    const id = await dans(titulaire, async (m) => {
      m.sql("INSERT INTO evenements (titre_c, debut, fin, cree_le) VALUES (?, '2026-12-01T09:00', '2026-12-01T10:00', ?)", await m.c("Atelier", "evenements:titre"), Date.now());
      return m.dernier();
    });
    const a = await outil(jeton, "modifier_evenement", { id, titre: "Atelier peinture" });
    await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    expect(await dans(titulaire, async (m) => m.d(m.sql<{ titre_c: string }>("SELECT titre_c FROM evenements WHERE id = ?", id)[0].titre_c, "evenements:titre"))).toBe("Atelier peinture");
    const b = await outil(jeton, "repondre_invitation", { id, reponse: "accepted" });
    expect((await appel(`/a-valider/${b.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    const c = await outil(jeton, "repondre_invitation", { id: 999, reponse: "accepted" });
    const r = await appel(`/a-valider/${c.aValider}`, jeton, { decision: "oui" });
    expect([r.statut, r.corps.erreur]).toEqual([400, "événement introuvable : il n'est pas dans l'agenda"]);
    expect(await ecritures()).toEqual([]);
  });
});

/** Les événements lus dans l'agenda (voir_agenda), avec le numéro que l'instance leur donne. */
async function dansEvenements(jeton: string, titulaire: string): Promise<{ id: number; titre: string }[]> {
  const r = await voirAgenda(jeton);
  expect(r.actions[0]).toMatchObject({ outil: "voir_agenda", decision: "lu" });
  return dans(titulaire, async (m) => {
    const l = [];
    for (const v of m.sql<{ id: number; titre_c: string }>("SELECT id, titre_c FROM evenements WHERE source = 'outil' ORDER BY id"))
      l.push({ id: v.id, titre: await m.d(v.titre_c, "evenements:titre") });
    return l;
  });
}
