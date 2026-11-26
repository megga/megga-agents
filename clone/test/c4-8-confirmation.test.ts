// C4.8 : une action non confirmée par le service n'est jamais dite faite (docs/clone-agent/05 : « Confirmée par le service ?
// non : dite comme échec, rien n'est annoncé fait »). Chaque panne connue, chez Gmail, dans l'agenda Google et chez un outil
// tiers, puis un seul invariant sur tout ce que le titulaire lit : au modèle, à l'écran du journal, dans la file.
// Les essais de détail restent à leur place (c4-mains, c4-5 pour Outlook, c4-6a à c, audit-c4).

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

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

const outil = async (jeton: string, nom: string, entree: unknown) =>
  (((await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json).actions as Json[]).find((a) => a.outil === nom)!;

async function brancher(jeton: string, service: string, code: string, ecriture = false) {
  const u = new URL((await appel("/comptes/lien", jeton, { service, ...(ecriture ? { ecriture: true } : {}) })).corps.url);
  return appel("/comptes/retour", jeton, { code, etat: u.searchParams.get("state") });
}

/** Les alarmes des envois, jouées tout de suite (la fenêtre d'annulation passée, puis chaque nouvel essai). */
async function envoisJoues(titulaire: string) {
  for (let i = 0; i < 3; i++) {
    await dans(titulaire, async (m) => {
      m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'envoi'");
    });
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
  }
}

/** Ce que le journal dit parti : un résultat d'action partie, sans sortie, ou une sortie que le service a confirmée. */
const PARTIES = new Set(["fait", "valide", "valide_lot", "retouche"]);
const ditParti = (l: Json) => PARTIES.has(l.resultat) && (!l.sortie || l.sortie.etat === "parti");

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("une action non confirmée n'est jamais dite faite (C4.8)", () => {
  it("chez Gmail, dans l'agenda Google, chez un outil tiers : chaque panne est dite échec ou incertaine, jamais partie", async () => {
    const { jeton, titulaire } = (await appel("/inscription", undefined, { courriel: "confirmation@exemple.fr", prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps;
    await dejaFait(titulaire);
    // Les deux services lus, puis l'autorisation d'agir pour chacun.
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "google_agenda", "code-agenda");
    await brancher(jeton, "gmail", "code-ecriture", true);
    await brancher(jeton, "google_agenda", "code-ecriture", true);
    expect((await appel("/outils", jeton, { id: "essai" })).statut).toBe(201);

    // Un envoi que Gmail refuse trois fois (503).
    const panne = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "PANNE prevue", corps: "Bonjour" });
    expect((await appel(`/a-valider/${panne.aValider}`, jeton, { decision: "oui" })).statut).toBe(200);
    await envoisJoues(titulaire);
    // Un mail qui n'existe plus chez Gmail (404), archivé seul.
    const disparu = await dans(titulaire, async (m) => {
      m.sql("INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, externe, source) VALUES ('recu', ?, ?, ?, ?, ?, 'disparu', 'outil')", await m.c("x@y.fr", "mails:de"), await m.c("c@y.fr", "mails:a"), await m.c("Vieux", "mails:sujet"), await m.c("", "mails:corps"), Date.now());
      return m.dernier();
    });
    const archive = await outil(jeton, "archiver_mail", { id: disparu });
    // Un événement dont la réponse de Google se perd (503), validé.
    const ev = await outil(jeton, "creer_evenement", { titre: "PERDU Point", debut: "2026-12-03T09:00:00", fin: "2026-12-03T10:00:00", avec: ["paul@cabinet-exemple.fr"] });
    const valideEv = await appel(`/a-valider/${ev.aValider}`, jeton, { decision: "oui" });
    // Un outil tiers qui dit avoir échoué, et un autre resté sans réponse claire (502).
    const refus = await outil(jeton, "t_essai__creer_note", { texte: "REFUS liste" });
    const incertain = await outil(jeton, "t_essai__creer_note", { texte: "note PANNE502" });

    // Au modèle : jamais « agir » pour une action que le service n'a pas confirmée.
    for (const a of [archive, refus, incertain]) expect(a, JSON.stringify(a)).toMatchObject({ decision: "refuser" });
    // Refusées par le service, pas avant lui : le mail disparu a bien été demandé à Gmail, et rien n'est archivé ici.
    expect(archive.raison).toBe("échec");
    expect(refus.raison).toBe("refusé par l'outil tiers");
    expect(incertain.raison).toBe("échec");
    expect(await dans(titulaire, async (m) => m.sql<{ archive: number }>("SELECT archive FROM mails WHERE id = ?", disparu)[0].archive)).toBe(0);
    // Au titulaire qui valide : une erreur, jamais « valide ».
    expect(valideEv.statut).toBe(400);
    // À l'écran du journal : rien n'y est dit parti ; le mail en panne est « echec », le reste échec ou incertain.
    // Sans les actions « déjà faites » semées par dejaFait.
    const journal = ((await appel("/journal", jeton)).corps as Json[]).filter((l) => l.apercu?.outil !== "deja");
    expect(journal.filter(ditParti)).toEqual([]);
    expect(journal.find((l) => l.sortie)?.sortie).toMatchObject({ etat: "echec" });
    expect(journal.map((l) => l.resultat).sort()).toEqual(["echec", "incertain", "valide"].sort());
    // Le titulaire est prévenu du mail qui n'est pas parti.
    expect(((await appel("/notifications", jeton)).corps as Json[]).map((n) => n.texte)).toContain("Un mail n'est pas parti : PANNE prevue");
    // L'événement attend encore (sa création revalidée retrouve le même identifiant chez Google : jamais deux).
    expect(((await appel("/a-valider", jeton)).corps as Json[]).map((c) => c.outil)).toEqual(["creer_evenement"]);
  });
});
