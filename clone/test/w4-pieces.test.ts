// Les pièces jointes d'un mail (plan 26, sous-lot W4) : des documents déjà gardés, désignés par leur numéro, du même agent que
// celui qui envoie, non sensibles, pdf, png, jpeg ou csv, 10 Mio et 3 au plus. Un mail avec pièces est toujours proposé,
// jamais envoyé d'office ; l'aperçu dit le nom, le type et la taille de chaque pièce ; les règles sont relues au « oui » puis au
// départ du mail. Chez Gmail, le mail part en MIME par l'adresse de téléversement ; chez Outlook, les pièces sont jointes au
// brouillon (d'un appel, ou par une session de téléversement au-delà de 3 Mio).

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { instanceDe } from "../src/porte/instances";
import * as documents from "../src/titulaire/documents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { appel, dans, inscrire, type Json } from "./c3-outils";
import { pdf } from "./documents-fichiers";

// Des pièces de plusieurs Mio, chiffrées puis recousues : plus long que les 5 s par défaut sur la machine de la CI.
vi.setConfig({ testTimeout: 30_000 });

type Ligne = { methode: string; hote: string; chemin: string; q: string; corps: string; plage?: string };
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as Ligne[];
const ecrituresGoogle = async () => (await journal()).filter((x) => x.methode === "POST" && /google\.example$/.test(x.hote) && !/oauth2/.test(x.hote));
const ecrituresMicrosoft = async () => (await journal()).filter((x) => x.hote === "graph.microsoft.example" && x.methode !== "GET");

const outil = async (jeton: string, nom: string, entree: unknown) =>
  ((await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json).actions.find((a: Json) => a.outil === nom) as Json;

async function brancher(jeton: string, service: string, code: string, ecriture = false) {
  const u = new URL((await appel("/comptes/lien", jeton, { service, ...(ecriture ? { ecriture: true } : {}) })).corps.url);
  expect((await appel("/comptes/retour", jeton, { code, etat: u.searchParams.get("state") })).statut).toBe(200);
}
const gmail = async (jeton: string) => {
  await brancher(jeton, "gmail", "code-gmail");
  await brancher(jeton, "gmail", "code-ecriture", true);
};
const outlook = async (jeton: string) => {
  await brancher(jeton, "outlook", "code-outlook");
  await brancher(jeton, "outlook", "code-outlook-ecriture", true);
};

/** Un document gardé chez un agent, écrit tel quel (sans extraction de texte) ; rend son numéro. */
const deposer = (titulaire: string, nom: string, type: documents.TypeRecu, octets: Uint8Array, agent = 1) =>
  dans(titulaire, async (m) => {
    const v = m as unknown as VraiMagasin;
    // Un autre agent, écrit comme agents.ts l'écrit : son prénom et sa spécialité chiffrés.
    if (agent !== 1 && !v.sql("SELECT 1 FROM agents WHERE id = ?", agent).length)
      v.sql(
        "INSERT INTO agents (id, prenom_c, specialite_c, outils, cree_le, maj_le) VALUES (?, ?, ?, '[]', 0, 0)",
        agent,
        await v.c("Léa", "agents:prenom"),
        await v.c(JSON.stringify({ libre: "Assistante" }), "agents:specialite"),
      );
    const pret = await documents.preparer(v, agent, documents.prochainDocument(v), { nom, type, octets, decoupe: { morceaux: [], longueur: 0 } });
    return (await documents.inscrire(v, [pret]))[0].id;
  });
const octets = (n: number, graine = 7) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + graine) % 256);
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);

/** L'alarme des envois, jouée tout de suite (la fenêtre d'annulation passée). */
async function fenetrePassee(titulaire: string) {
  await dans(titulaire, async (m) => {
    m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'envoi'");
  });
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}

/** Le mail MIME téléversé chez Gmail : la seconde partie du multipart/related (le mail tel quel). */
function mailTeleverse(corps: string): string {
  const f = corps.match(/^--([^\r\n]+)\r\n/)![1];
  const parties = corps.split(`--${f}`);
  expect(JSON.parse(parties[1].slice(parties[1].indexOf("\r\n\r\n") + 4))).toEqual({});
  expect(parties[2]).toMatch(/^\r\nContent-Type: message\/rfc822\r\n/);
  return parties[2].slice(parties[2].indexOf("\r\n\r\n") + 4).replace(/\r\n$/, "");
}
const deBase64 = (t: string) => Uint8Array.from(atob(t.replace(/\r\n/g, "")), (c) => c.charCodeAt(0));

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("les pièces jointes refusées avant toute proposition", () => {
  it("une pièce d'un autre agent, sensible, trop lourde, d'un type refusé, ou une quatrième : refusées, rien n'attend", async () => {
    const { jeton, titulaire } = await inscrire("w4-refus@exemple.fr");
    const ami = await deposer(titulaire, "devis-agent.pdf", "application/pdf", pdf(["Devis"]), 2);
    const sensible = await deposer(titulaire, "releve.pdf", "application/pdf", pdf(["Releve"]));
    await lignes(titulaire, "UPDATE documents SET sensible = 1 WHERE id = ?", sensible);
    const lourd = await deposer(titulaire, "gros.pdf", "application/pdf", pdf(["Gros"]));
    await lignes(titulaire, "UPDATE documents SET taille = ? WHERE id = ?", 10 * 1024 * 1024 + 1, lourd);
    const texte = await deposer(titulaire, "notes.txt", "text/plain", new TextEncoder().encode("notes"));
    const bons = [];
    for (let i = 0; i < 4; i++) bons.push(await deposer(titulaire, `piece-${i}.csv`, "text/csv", new TextEncoder().encode(`a,b\n${i},2\n`)));
    const mail = { a: "julie@exemple.fr", sujet: "Pièces", corps: "Bonjour" };
    for (const pieces of [[ami], [sensible], [lourd], [texte], bons, [bons[0], bons[0]], [99], ["x"]]) {
      const a = await outil(jeton, "envoyer_mail", { ...mail, pieces });
      expect(a, JSON.stringify(pieces)).toMatchObject({ decision: "refuser", raison: "entrée invalide" });
    }
    // Un document d'un autre agent se dit introuvable, comme un document qui n'existe pas : son existence ne se devine pas.
    const consignes = (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps).join("\n");
    expect(consignes).toContain("Invalid attachment: no such document.");
    expect(await lignes(titulaire, "SELECT id FROM a_valider")).toEqual([]);
    expect(await lignes(titulaire, "SELECT id FROM mails WHERE sens = 'envoye'")).toEqual([]);
    // Trois pièces du même agent, d'un type permis : proposées.
    expect(await outil(jeton, "envoyer_mail", { ...mail, pieces: bons.slice(0, 3) })).toMatchObject({ decision: "proposer" });
  });

  it("documents.fichier filtre par agent quand on le lui demande, sans changer les appels sans agent", async () => {
    const { titulaire } = await inscrire("w4-fichier@exemple.fr");
    const id = await deposer(titulaire, "a.pdf", "application/pdf", pdf(["A"]), 2);
    await dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      expect((await documents.fichier(v, id))?.nom).toBe("a.pdf");
      expect((await documents.fichier(v, id, 2))?.nom).toBe("a.pdf");
      expect(await documents.fichier(v, id, 1)).toBeNull();
    });
  });
});

describe("un mail avec pièces jointes chez Gmail", () => {
  it("jamais envoyé d'office : proposé, motif à part, l'aperçu dit nom, type et taille ; jamais validé en lot", async () => {
    const { jeton, titulaire } = await inscrire("w4-office@exemple.fr");
    await gmail(jeton);
    await appel("/autonomie", jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT");
    await dans(titulaire, async (m) => {
      m.sql("INSERT INTO episodes (domaine, genre, resume_c, resultat, le) VALUES ('mails', 'envoyer', ?, 'valide', ?)", await m.c("envoyer_mail {}", "episodes:resume"), Date.now());
      (m as unknown as VraiMagasin).poser("envois_autonomes", "1");
    });
    // Sans pièce : envoyé seul, comme le titulaire l'a réglé.
    expect(await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Sans", corps: "Bonjour" })).toMatchObject({ decision: "agir" });
    const fichier = pdf(["Devis de Julie"]);
    const id = await deposer(titulaire, "Devis été.pdf", "application/pdf", fichier);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Avec", corps: "Bonjour", pieces: [id] });
    expect(a).toMatchObject({ decision: "proposer", raison: "Des pièces jointes partiraient : cela attend votre accord." });
    const [carte] = (await appel("/a-valider", jeton)).corps as Json[];
    expect(carte).toMatchObject({ id: a.aValider, motif: "pieces", lot: false });
    expect(carte.apercu.pieces).toEqual([{ nom: "Devis été.pdf", type: "application/pdf", taille: fichier.length }]);
    // « Tout valider » du genre ne la prend pas : son motif n'est pas un réglage du titulaire.
    await dans(titulaire, async (m) => {
      for (let i = 0; i < 5; i++) m.sql("INSERT INTO episodes (domaine, genre, resume_c, resultat, le) VALUES ('mails', 'envoyer', ?, 'valide', ?)", await m.c("envoyer_mail {}", "episodes:resume"), Date.now());
    });
    expect((await appel("/a-valider/lot", jeton, { domaine: "mails", genre: "envoyer", ids: [a.aValider] })).corps).toEqual({ valides: [], ecartes: [a.aValider] });
    expect(await lignes(titulaire, "SELECT etat FROM a_valider WHERE id = ?", a.aValider)).toEqual([{ etat: "en_attente" }]);
  });

  it("après le « oui », le mail part en MIME avec sa pièce, par le téléversement de Gmail", async () => {
    const { jeton, titulaire } = await inscrire("w4-mime@exemple.fr");
    await gmail(jeton);
    const fichier = pdf(["Devis de Julie"]);
    const image = octets(70_000);
    const p1 = await deposer(titulaire, "Devis été.pdf", "application/pdf", fichier);
    const p2 = await deposer(titulaire, "plan.png", "image/png", image);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Le devis", corps: "Bonjour Julie,\n\nLe devis est joint.", pieces: [p1, p2] });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    // La sortie ne garde que les numéros des pièces et leur agent, jamais leurs octets.
    const sortie = await dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM sorties")[0].entree_c, "sorties:entree")) as Json);
    expect(sortie).toMatchObject({ pieces: [p1, p2], agent: 1 });
    await fenetrePassee(titulaire);
    const [envoi] = await ecrituresGoogle();
    expect(envoi.chemin).toBe("/upload/gmail/v1/users/me/messages/send");
    expect(envoi.q).toBe("?uploadType=multipart");
    const mail = mailTeleverse(envoi.corps);
    const [entetes, ...reste] = mail.split("\r\n\r\n");
    expect(entetes).toContain("To: julie@exemple.fr");
    const frontiere = entetes.match(/^Content-Type: multipart\/mixed; boundary="([^"]+)"$/m)![1];
    const parties = reste.join("\r\n\r\n").split(`--${frontiere}`).slice(1, -1);
    expect(parties).toHaveLength(3);
    const corpsDe = (p: string) => p.slice(p.indexOf("\r\n\r\n") + 4).replace(/\r\n$/, "");
    expect(parties[0]).toContain("Content-Type: text/plain; charset=UTF-8");
    expect(new TextDecoder().decode(deBase64(corpsDe(parties[0])))).toBe("Bonjour Julie,\r\n\r\nLe devis est joint.\r\n\r\nRédigé avec mon assistant");
    expect(parties[1]).toContain(`Content-Type: application/pdf; name="=?UTF-8?B?`);
    expect(parties[1]).toContain("filename*=UTF-8''Devis%20%C3%A9t%C3%A9.pdf");
    expect(parties[1]).toContain("Content-Transfer-Encoding: base64");
    expect(deBase64(corpsDe(parties[1]))).toEqual(fichier);
    expect(parties[2]).toContain('Content-Type: image/png; name="plan.png"');
    expect(deBase64(corpsDe(parties[2]))).toEqual(image);
    // Les lignes du base64 ne dépassent pas 76 signes.
    expect(corpsDe(parties[2]).split("\r\n").every((l) => l.length <= 76)).toBe(true);
    const j = ((await appel("/journal", jeton)).corps as Json[])[0];
    expect(j).toMatchObject({ resultat: "valide", sortie: { etat: "parti" }, apercu: { pieces: [{ nom: "Devis été.pdf" }, { nom: "plan.png", type: "image/png", taille: image.length }] } });
    // Rien ne reste à envoyer dans la sortie.
    expect(await lignes(titulaire, "SELECT entree_c FROM sorties")).toEqual([{ entree_c: null }]);
  });

  it("un document disparu ou passé à un autre agent au « oui » : rien ne part, la proposition attend encore", async () => {
    const { jeton, titulaire } = await inscrire("w4-oui@exemple.fr");
    await gmail(jeton);
    const id = await deposer(titulaire, "devis.pdf", "application/pdf", pdf(["Devis"]));
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour", pieces: [id] });
    await lignes(titulaire, "UPDATE documents SET agent = 2 WHERE id = ?", id);
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toEqual({ erreur: "pièce jointe introuvable" });
    await lignes(titulaire, "UPDATE documents SET agent = 1, sensible = 1 WHERE id = ?", id);
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toEqual({ erreur: "pièce jointe refusée" });
    await lignes(titulaire, "UPDATE documents SET sensible = 0 WHERE id = ?", id);
    await dans(titulaire, async (m) => documents.supprimer(m as unknown as VraiMagasin, id));
    const r = await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    expect([r.statut, r.corps.erreur]).toEqual([400, "pièce jointe introuvable"]);
    expect(await lignes(titulaire, "SELECT etat FROM a_valider WHERE id = ?", a.aValider)).toEqual([{ etat: "en_attente" }]);
    expect(await lignes(titulaire, "SELECT id FROM sorties")).toEqual([]);
    expect(await ecrituresGoogle()).toEqual([]);
  });

  it("un document supprimé dans la fenêtre d'annulation : le mail ne part pas, sans nouvel essai, le titulaire est prévenu", async () => {
    const { jeton, titulaire } = await inscrire("w4-fenetre@exemple.fr");
    await gmail(jeton);
    const id = await deposer(titulaire, "devis.pdf", "application/pdf", pdf(["Devis"]));
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis joint", corps: "Bonjour", pieces: [id] });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    await dans(titulaire, async (m) => documents.supprimer(m as unknown as VraiMagasin, id));
    await fenetrePassee(titulaire);
    expect(await ecrituresGoogle()).toEqual([]);
    expect(await lignes(titulaire, "SELECT etat, entree_c, essais FROM sorties")).toEqual([{ etat: "echec", entree_c: null, essais: 0 }]);
    expect(((await appel("/notifications", jeton)).corps as Json[])[0].texte).toBe("Un mail n'est pas parti : Devis joint");
  });
});

describe("un mail avec pièces jointes chez Outlook", () => {
  it("les pièces sont jointes au brouillon avant l'envoi : d'un appel, ou téléversées au-delà de 3 Mio, sans le jeton", async () => {
    const { jeton, titulaire } = await inscrire("w4-outlook@exemple.fr");
    await outlook(jeton);
    const petit = new TextEncoder().encode("date,montant\n2026-12-01,120\n");
    const gros = octets(3 * 1024 * 1024 + 500_000, 3);
    const p1 = await deposer(titulaire, "releve.csv", "text/csv", petit);
    const p2 = await deposer(titulaire, "photo.jpg", "image/jpeg", gros);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Relevé", corps: "Bonjour", pieces: [p1, p2] });
    expect(a.decision).toBe("proposer");
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    await fenetrePassee(titulaire);
    const w = await ecrituresMicrosoft();
    const chemins = w.map((x) => `${x.methode} ${x.chemin.replace(/ms-brouillon-\d+/, "B").replace(/session-\d+/, "S")}`);
    const tranches = Math.ceil(gros.length / (9 * 320 * 1024));
    expect(chemins).toEqual([
      "POST /v1.0/me/messages",
      // Notre identifiant posé avant les pièces : un essai qui échoue en route retrouve ce brouillon.
      "PATCH /v1.0/me/messages/B",
      "POST /v1.0/me/messages/B/attachments",
      "POST /v1.0/me/messages/B/attachments/createUploadSession",
      ...Array.from({ length: tranches }, () => "PUT /televersement/S"),
      "POST /v1.0/me/messages/B/send",
    ]);
    expect(JSON.parse(w[1].corps)).toEqual({ internetMessageId: expect.stringMatching(/@clone\.megga\.ai>$/) });
    expect(JSON.parse(w[2].corps)).toMatchObject({ "@odata.type": "#microsoft.graph.fileAttachment", name: "releve.csv", contentType: "text/csv" });
    expect(JSON.parse(w[3].corps)).toEqual({ AttachmentItem: { attachmentType: "file", name: "photo.jpg", size: gros.length, contentType: "image/jpeg" } });
    expect(w.filter((x) => x.methode === "PUT").map((x) => x.plage)[0]).toBe(`bytes 0-${9 * 320 * 1024 - 1}/${gros.length}`);
    const brouillon = w[2].chemin.split("/")[4];
    const pieces = (await (await env.FAUX.fetch(`https://x/__pieces-outlook?id=${brouillon}`)).json()) as Json[];
    expect(pieces.map((p) => [p.name, p.contentType, p.size])).toEqual([
      ["releve.csv", "text/csv", petit.length],
      ["photo.jpg", "image/jpeg", gros.length],
    ]);
    expect(deBase64(pieces[0].contentBytes)).toEqual(petit);
    expect(deBase64(pieces[1].contentBytes)).toEqual(gros);
    expect(((await appel("/journal", jeton)).corps as Json[])[0].sortie).toMatchObject({ etat: "parti" });
  });
});

describe("Outlook : un téléversement en panne", () => {
  it("le nouvel essai reprend le même brouillon, sans en créer un second ni joindre une pièce deux fois", async () => {
    const { jeton, titulaire } = await inscrire("w4-outlook-panne@exemple.fr");
    await outlook(jeton);
    const petit = new TextEncoder().encode("date,montant\n2026-12-01,120\n");
    const gros = octets(3 * 1024 * 1024 + 100_000, 5);
    const ids = [await deposer(titulaire, "releve.csv", "text/csv", petit), await deposer(titulaire, "photo.jpg", "image/jpeg", gros)];
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Relevé repris", corps: "Bonjour", pieces: ids });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await env.FAUX.fetch("https://x/__pieces-outlook", { method: "POST", body: JSON.stringify({ pannes: 1 }) });
    try {
      await fenetrePassee(titulaire);
    } finally {
      await env.FAUX.fetch("https://x/__pieces-outlook", { method: "POST", body: JSON.stringify({ pannes: 0 }) });
    }
    expect(await lignes(titulaire, "SELECT etat, essais FROM sorties")).toEqual([{ etat: "en_attente", essais: 1 }]);
    await fenetrePassee(titulaire);
    expect(await lignes(titulaire, "SELECT etat FROM sorties")).toEqual([{ etat: "parti" }]);
    const w = await ecrituresMicrosoft();
    // Un seul brouillon créé, envoyé une fois.
    expect(w.filter((x) => x.methode === "POST" && x.chemin === "/v1.0/me/messages")).toHaveLength(1);
    expect(w.filter((x) => x.methode === "POST" && /\/send$/.test(x.chemin))).toHaveLength(1);
    const brouillon = w.find((x) => /\/attachments$/.test(x.chemin))!.chemin.split("/")[4];
    expect(w.every((x) => !x.chemin.startsWith("/v1.0/me/messages/") || x.chemin.split("/")[4] === brouillon)).toBe(true);
    const pieces = (await (await env.FAUX.fetch(`https://x/__pieces-outlook?id=${brouillon}`)).json()) as Json[];
    expect(pieces.map((p) => [p.name, p.size])).toEqual([
      ["releve.csv", petit.length],
      ["photo.jpg", gros.length],
    ]);
    expect(deBase64(pieces[1].contentBytes)).toEqual(gros);
  });
});

describe("Outlook : la frontière de l'appel direct", () => {
  it("un appel direct ne dépasse jamais 4 000 000 octets ; au-delà, une session, et sous 3 Mio refusée par Graph, l'appel direct", async () => {
    const { jeton, titulaire } = await inscrire("w4-frontiere@exemple.fr");
    await outlook(jeton);
    // La plus grande pièce dont l'appel tient en 4 000 000 octets, la suivante d'un octet, et une de 3 Mio tout juste.
    const enveloppe = JSON.stringify({ "@odata.type": "#microsoft.graph.fileAttachment", name: "a.png", contentType: "image/png", contentBytes: "" }).length;
    const juste = Math.floor((4_000_000 - enveloppe) / 4) * 3;
    const a1 = octets(juste, 1);
    const a2 = octets(juste + 1, 2);
    const a3 = octets(3 * 1024 * 1024, 3);
    const ids = [await deposer(titulaire, "a.png", "image/png", a1), await deposer(titulaire, "b.png", "image/png", a2), await deposer(titulaire, "c.png", "image/png", a3)];
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Frontière", corps: "Bonjour", pieces: ids });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    await fenetrePassee(titulaire);
    const w = await ecrituresMicrosoft();
    const chemins = w.map((x) => `${x.methode} ${x.chemin.replace(/ms-brouillon-\d+/, "B").replace(/session-\d+/, "S")}`);
    expect(chemins).toEqual([
      "POST /v1.0/me/messages",
      "PATCH /v1.0/me/messages/B",
      "POST /v1.0/me/messages/B/attachments",
      // Un octet de plus : la session d'abord, refusée sous 3 Mio, puis l'appel direct (sous 4 Mio).
      "POST /v1.0/me/messages/B/attachments/createUploadSession",
      "POST /v1.0/me/messages/B/attachments",
      // 3 Mio tout juste : une session, jamais un appel de plus de 4 Mio.
      "POST /v1.0/me/messages/B/attachments/createUploadSession",
      ...Array.from({ length: Math.ceil(a3.length / (9 * 320 * 1024)) }, () => "PUT /televersement/S"),
      "POST /v1.0/me/messages/B/send",
    ]);
    const taille = (x: Ligne) => new TextEncoder().encode(x.corps).length;
    expect(taille(w[2])).toBeLessThanOrEqual(4_000_000);
    expect(taille(w[2]) + 4).toBeGreaterThan(4_000_000);
    expect(taille(w[4])).toBeGreaterThan(4_000_000);
    expect(taille(w[4])).toBeLessThanOrEqual(4 * 1024 * 1024);
    const brouillon = w[2].chemin.split("/")[4];
    const pieces = (await (await env.FAUX.fetch(`https://x/__pieces-outlook?id=${brouillon}`)).json()) as Json[];
    expect(pieces.map((p) => [p.name, p.size])).toEqual([
      ["a.png", a1.length],
      ["b.png", a2.length],
      ["c.png", a3.length],
    ]);
    expect(deBase64(pieces[1].contentBytes)).toEqual(a2);
    expect(((await appel("/journal", jeton)).corps as Json[])[0].sortie).toMatchObject({ etat: "parti" });
  });
});

describe("le plafond de 20 Mio par mail", () => {
  it("deux pièces de 10 Mio passent, trois de 8 Mio sont refusées avant toute proposition", async () => {
    const { jeton, titulaire } = await inscrire("w4-total@exemple.fr");
    const dix = [await deposer(titulaire, "a.pdf", "application/pdf", pdf(["A"])), await deposer(titulaire, "b.pdf", "application/pdf", pdf(["B"]))];
    const huit = [await deposer(titulaire, "c.pdf", "application/pdf", pdf(["C"])), await deposer(titulaire, "d.pdf", "application/pdf", pdf(["D"])), await deposer(titulaire, "e.pdf", "application/pdf", pdf(["E"]))];
    // Les tailles seules comptent pour les règles : elles sont posées sans écrire 44 Mio.
    for (const id of dix) await lignes(titulaire, "UPDATE documents SET taille = ? WHERE id = ?", 10 * 1024 * 1024, id);
    for (const id of huit) await lignes(titulaire, "UPDATE documents SET taille = ? WHERE id = ?", 8 * 1024 * 1024, id);
    const mail = { a: "julie@exemple.fr", sujet: "Lourd", corps: "Bonjour" };
    expect(await outil(jeton, "envoyer_mail", { ...mail, pieces: dix })).toMatchObject({ decision: "proposer" });
    expect(await outil(jeton, "envoyer_mail", { ...mail, pieces: huit })).toMatchObject({ decision: "refuser", raison: "entrée invalide" });
    await dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      expect(await documents.verifierPieces(v, 1, huit)).toEqual({ refus: "refusee" });
      expect("pieces" in (await documents.verifierPieces(v, 1, dix))).toBe(true);
    });
  });

  it("le relais refuse plus de 20 Mio en tout, et accepte 20 Mio tout juste", async () => {
    const { piecesConformes } = await import("../commun/relais");
    const piece = (n: number) => ({ nom: "a.pdf", type: "application/pdf", octets: new Uint8Array(n) });
    expect(piecesConformes([piece(10 * 1024 * 1024), piece(10 * 1024 * 1024)])).toBe(true);
    expect(piecesConformes([piece(8 * 1024 * 1024), piece(8 * 1024 * 1024), piece(8 * 1024 * 1024)])).toBe(false);
    expect(piecesConformes([piece(10 * 1024 * 1024), piece(10 * 1024 * 1024), piece(1)])).toBe(false);
  });
});

describe("une lecture en panne au départ", () => {
  /** Un morceau du fichier rendu illisible (son chiffré abîmé), puis rendu tel qu'il était ; rend la remise en état. */
  const abimer = (titulaire: string, id: number) =>
    dans(titulaire, async (m) => {
      const [p] = m.sql("SELECT octets_c FROM documents_parts WHERE document = ? AND rang = 0", id) as { octets_c: ArrayBuffer }[];
      const bon = new Uint8Array(p.octets_c).slice();
      const abime = bon.slice();
      abime[abime.length - 1] ^= 0xff;
      m.sql("UPDATE documents_parts SET octets_c = ? WHERE document = ? AND rang = 0", abime, id);
      return bon;
    });
  const reparer = (titulaire: string, id: number, bon: Uint8Array) =>
    dans(titulaire, async (m) => {
      m.sql("UPDATE documents_parts SET octets_c = ? WHERE document = ? AND rang = 0", bon, id);
    });

  it("fichiersPieces : absent, c'est un refus ; illisible, une erreur levée", async () => {
    const { titulaire } = await inscrire("w4-lecture@exemple.fr");
    const id = await deposer(titulaire, "devis.pdf", "application/pdf", pdf(["Devis"]));
    const bon = await abimer(titulaire, id);
    await dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      await expect(documents.fichiersPieces(v, 1, [id])).rejects.toThrow("pièce jointe illisible pour l'instant");
      expect(await documents.fichiersPieces(v, 1, [id + 50])).toEqual({ refus: "introuvable" });
    });
    await reparer(titulaire, id, bon);
    await dans(titulaire, async (m) => {
      const f = await documents.fichiersPieces(m as unknown as VraiMagasin, 1, [id]);
      expect("fichiers" in f && f.fichiers[0].nom).toBe("devis.pdf");
    });
  });

  it("un morceau illisible au départ : le mail est réessayé, puis part une fois la lecture revenue", async () => {
    const { jeton, titulaire } = await inscrire("w4-reessai@exemple.fr");
    await gmail(jeton);
    const fichier = pdf(["Devis de Julie"]);
    const id = await deposer(titulaire, "devis.pdf", "application/pdf", fichier);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour", pieces: [id] });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    const bon = await abimer(titulaire, id);
    await fenetrePassee(titulaire);
    expect(await ecrituresGoogle()).toEqual([]);
    // Jamais tenté : l'essai est compté dans l'entrée, pas dans « essais ».
    expect(await lignes(titulaire, "SELECT etat, essais FROM sorties")).toEqual([{ etat: "en_attente", essais: 0 }]);
    await reparer(titulaire, id, bon);
    await fenetrePassee(titulaire);
    const [envoi] = await ecrituresGoogle();
    expect(envoi.chemin).toBe("/upload/gmail/v1/users/me/messages/send");
    expect(await lignes(titulaire, "SELECT etat FROM sorties")).toEqual([{ etat: "parti" }]);
  });
});

describe("une panne de lecture n'est pas une tentative d'envoi", () => {
  const abimer = (titulaire: string, id: number) =>
    dans(titulaire, async (m) => {
      const [p] = m.sql("SELECT octets_c FROM documents_parts WHERE document = ? AND rang = 0", id) as { octets_c: ArrayBuffer }[];
      const bon = new Uint8Array(p.octets_c).slice();
      const abime = bon.slice();
      abime[abime.length - 1] ^= 0xff;
      m.sql("UPDATE documents_parts SET octets_c = ? WHERE document = ? AND rang = 0", abime, id);
      return bon;
    });
  const tente = (titulaire: string) =>
    dans(titulaire, async (m) => {
      const l = m.sql("SELECT entree_c FROM sorties WHERE etat = 'en_attente'") as { entree_c: string }[];
      return l.length ? (JSON.parse(await m.d(l[0].entree_c, "sorties:entree")) as Json).tente : null;
    });

  it("une seconde relance au même client et au même sujet part vraiment, jamais dite partie à tort", async () => {
    const { jeton, titulaire } = await inscrire("w4-seconde@exemple.fr");
    await gmail(jeton);
    const mail = { a: "client-w4-seconde@exemple.fr", sujet: "Relance facture", corps: "Bonjour" };
    // La première relance, sans pièce, part.
    const un = await outil(jeton, "envoyer_mail", mail);
    expect((await appel(`/a-valider/${un.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    await fenetrePassee(titulaire);
    expect(await ecrituresGoogle()).toHaveLength(1);
    // La seconde, avec sa pièce : la lecture tombe en panne au départ, avant toute tentative.
    const id = await deposer(titulaire, "facture.pdf", "application/pdf", pdf(["Facture"]));
    const deux = await outil(jeton, "envoyer_mail", { ...mail, corps: "Bonjour, la facture est jointe.", pieces: [id] });
    expect((await appel(`/a-valider/${deux.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    const bon = await abimer(titulaire, id);
    await fenetrePassee(titulaire);
    expect(await ecrituresGoogle()).toHaveLength(1);
    expect(await tente(titulaire)).toBe(false);
    await dans(titulaire, async (m) => {
      m.sql("UPDATE documents_parts SET octets_c = ? WHERE document = ? AND rang = 0", bon, id);
    });
    await fenetrePassee(titulaire);
    // Elle part vraiment : un second envoi chez Gmail, avec sa pièce.
    const w = await ecrituresGoogle();
    expect(w).toHaveLength(2);
    expect(w[1].chemin).toBe("/upload/gmail/v1/users/me/messages/send");
    expect(await lignes(titulaire, "SELECT etat FROM sorties ORDER BY id")).toEqual([{ etat: "parti" }, { etat: "parti" }]);
  });

  it("un mail dont seule la lecture d'une pièce a échoué reste annulable ; deux pannes de lecture, puis l'échec", async () => {
    const { jeton, titulaire } = await inscrire("w4-annulable@exemple.fr");
    await gmail(jeton);
    const id = await deposer(titulaire, "devis.pdf", "application/pdf", pdf(["Devis"]));
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis annulable", corps: "Bonjour", pieces: [id] });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    const bon = await abimer(titulaire, id);
    await fenetrePassee(titulaire);
    expect(await lignes(titulaire, "SELECT etat, essais FROM sorties")).toEqual([{ etat: "en_attente", essais: 0 }]);
    expect(await tente(titulaire)).toBe(false);
    const [{ episode }] = (await lignes(titulaire, "SELECT episode FROM sorties")) as { episode: number }[];
    expect((await appel(`/journal/${episode}/annuler`, jeton, {})).corps).toEqual({ annule: true });
    expect(await lignes(titulaire, "SELECT etat, entree_c FROM sorties")).toEqual([{ etat: "annule", entree_c: null }]);
    await dans(titulaire, async (m) => {
      m.sql("UPDATE documents_parts SET octets_c = ? WHERE document = ? AND rang = 0", bon, id);
    });
    await fenetrePassee(titulaire);
    expect(await ecrituresGoogle()).toEqual([]);

    // Une lecture qui reste en panne : deux nouveaux essais, puis l'échec, sans jamais rien envoyer.
    const b = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis illisible", corps: "Bonjour", pieces: [id] });
    expect((await appel(`/a-valider/${b.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    await abimer(titulaire, id);
    for (let i = 0; i < 3; i++) await fenetrePassee(titulaire);
    expect(await ecrituresGoogle()).toEqual([]);
    expect(await lignes(titulaire, "SELECT etat, essais FROM sorties ORDER BY id")).toEqual([
      { etat: "annule", essais: 0 },
      { etat: "echec", essais: 0 },
    ]);
  });

  it("une seconde relance au même client et au même sujet, en panne à sa vraie tentative : jamais confondue avec la première", async () => {
    const { jeton, titulaire } = await inscrire("w4-confondue@exemple.fr");
    await gmail(jeton);
    const mail = { a: "client-w4-confondue@exemple.fr", sujet: "Relance facture", corps: "Bonjour" };
    const un = await outil(jeton, "envoyer_mail", mail);
    expect((await appel(`/a-valider/${un.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    await fenetrePassee(titulaire);
    expect(await ecrituresGoogle()).toHaveLength(1);
    const deux = await outil(jeton, "envoyer_mail", { ...mail, corps: "Bonjour, je me permets de vous relancer." });
    expect((await appel(`/a-valider/${deux.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    // Sa vraie tentative tombe en panne chez Gmail, rien ne part.
    await env.FAUX.fetch("https://x/__envois-gmail", { method: "POST", body: JSON.stringify({ pannes: 1 }) });
    try {
      await fenetrePassee(titulaire);
    } finally {
      await env.FAUX.fetch("https://x/__envois-gmail", { method: "POST", body: JSON.stringify({ pannes: 0 }) });
    }
    expect(await lignes(titulaire, "SELECT etat, essais FROM sorties ORDER BY id")).toEqual([
      { etat: "parti", essais: 0 },
      { etat: "en_attente", essais: 1 },
    ]);
    // Le nouvel essai cherche dans les envoyés, y trouve la première relance (même client, même sujet) et ne la prend pas
    // pour la seconde : celle-ci part vraiment.
    await fenetrePassee(titulaire);
    const w = await ecrituresGoogle();
    expect(w).toHaveLength(3);
    const externes = (await lignes(titulaire, "SELECT etat, externe FROM sorties ORDER BY id")) as { etat: string; externe: string }[];
    expect(externes.map((x) => x.etat)).toEqual(["parti", "parti"]);
    expect(externes[0].externe).not.toBe(externes[1].externe);
  });

  it("après un essai sans réponse, un document supprimé : la boîte dit d'abord que le mail est parti, jamais « en échec »", async () => {
    const { jeton, titulaire } = await inscrire("w4-perdu@exemple.fr");
    await gmail(jeton);
    const id = await deposer(titulaire, "devis.pdf", "application/pdf", pdf(["Devis"]));
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis PERDU", corps: "Bonjour", pieces: [id] });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    // Gmail l'envoie, mais sa réponse se perd.
    await fenetrePassee(titulaire);
    expect(await ecrituresGoogle()).toHaveLength(1);
    expect(await lignes(titulaire, "SELECT etat, essais FROM sorties")).toEqual([{ etat: "en_attente", essais: 1 }]);
    expect(await tente(titulaire)).toBe(true);
    await dans(titulaire, async (m) => documents.supprimer(m as unknown as VraiMagasin, id));
    await fenetrePassee(titulaire);
    expect(await ecrituresGoogle()).toHaveLength(1);
    expect(await lignes(titulaire, "SELECT etat FROM sorties")).toEqual([{ etat: "parti" }]);
    expect(((await appel("/notifications", jeton)).corps as Json[]).map((n) => n.texte)).not.toContain("Un mail n'est pas parti : Devis PERDU");
  });
});

describe("la boîte d'exemple et les pièces", () => {
  it("relit les pièces comme au départ, garde leurs noms avec le mail, et n'envoie rien d'illisible", async () => {
    const { jeton, titulaire } = await inscrire("w4-exemple@exemple.fr");
    const id = await deposer(titulaire, "devis.pdf", "application/pdf", pdf(["Devis"]));
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour", pieces: [id] });
    expect(a.decision).toBe("proposer");
    // Un morceau abîmé : le « oui » ne dit pas envoyé, rien n'est gardé.
    const bon = await dans(titulaire, async (m) => {
      const [p] = m.sql("SELECT octets_c FROM documents_parts WHERE document = ? AND rang = 0", id) as { octets_c: ArrayBuffer }[];
      const b = new Uint8Array(p.octets_c).slice();
      const x = b.slice();
      x[0] ^= 0xff;
      m.sql("UPDATE documents_parts SET octets_c = ? WHERE document = ? AND rang = 0", x, id);
      return b;
    });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps.etat).not.toBe("valide");
    expect(await lignes(titulaire, "SELECT id FROM mails WHERE sens = 'envoye'")).toEqual([]);
    await dans(titulaire, async (m) => {
      m.sql("UPDATE documents_parts SET octets_c = ? WHERE document = ? AND rang = 0", bon, id);
    });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    const corps = await dans(titulaire, async (m) => m.d((m.sql("SELECT corps_c FROM mails WHERE sens = 'envoye'") as { corps_c: string }[])[0].corps_c, "mails:corps"));
    expect(corps).toBe("Bonjour\n\n[devis.pdf]");
  });
});

describe("Outlook : un envoi refusé pour de bon", () => {
  const brouillons = async (sujet: string) => (await (await env.FAUX.fetch(`https://x/__brouillons-outlook?sujet=${encodeURIComponent(sujet)}`)).json()) as string[];

  it("le brouillon créé par cet essai est supprimé ; le mail est dit en échec, sans nouvel essai", async () => {
    const { jeton, titulaire } = await inscrire("w4-outlook-refus@exemple.fr");
    await outlook(jeton);
    const id = await deposer(titulaire, "releve.csv", "text/csv", new TextEncoder().encode("a,b\n1,2\n"));
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Relevé REFUS-PIECE", corps: "Bonjour", pieces: [id] });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await fenetrePassee(titulaire);
    const w = await ecrituresMicrosoft();
    const brouillon = w.find((x) => /\/attachments$/.test(x.chemin))!.chemin.split("/")[4];
    expect(w.map((x) => x.methode)).toEqual(["POST", "PATCH", "POST", "DELETE"]);
    expect(w[3].chemin).toBe(`/v1.0/me/messages/${brouillon}`);
    expect(await brouillons("REFUS-PIECE")).toEqual([]);
    expect(await lignes(titulaire, "SELECT etat, essais FROM sorties")).toEqual([{ etat: "echec", essais: 0 }]);
  });

  it("une suppression en panne ne change pas l'issue : le mail reste en échec", async () => {
    const { jeton, titulaire } = await inscrire("w4-outlook-refus-panne@exemple.fr");
    await outlook(jeton);
    const id = await deposer(titulaire, "releve.csv", "text/csv", new TextEncoder().encode("a,b\n1,2\n"));
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Relevé REFUS-PIECE SUPPRESSION-PANNE", corps: "Bonjour", pieces: [id] });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await fenetrePassee(titulaire);
    expect((await ecrituresMicrosoft()).map((x) => x.methode)).toEqual(["POST", "PATCH", "POST", "DELETE"]);
    expect(await lignes(titulaire, "SELECT etat, essais FROM sorties")).toEqual([{ etat: "echec", essais: 0 }]);
    expect(((await appel("/notifications", jeton)).corps as Json[])[0].texte).toBe("Un mail n'est pas parti : Relevé REFUS-PIECE SUPPRESSION-PANNE");
  });

  it("une panne passagère ne supprime rien : le brouillon reste pour le nouvel essai", async () => {
    const { jeton, titulaire } = await inscrire("w4-outlook-garde@exemple.fr");
    await outlook(jeton);
    const id = await deposer(titulaire, "photo.jpg", "image/jpeg", octets(3 * 1024 * 1024 + 100_000, 9));
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Photo gardée", corps: "Bonjour", pieces: [id] });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await env.FAUX.fetch("https://x/__pieces-outlook", { method: "POST", body: JSON.stringify({ pannes: 1 }) });
    try {
      await fenetrePassee(titulaire);
    } finally {
      await env.FAUX.fetch("https://x/__pieces-outlook", { method: "POST", body: JSON.stringify({ pannes: 0 }) });
    }
    expect((await ecrituresMicrosoft()).some((x) => x.methode === "DELETE")).toBe(false);
    expect(await brouillons("Photo gardée")).toHaveLength(1);
  });
});
