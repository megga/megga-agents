// Les pièces jointes d'un mail (plan 26, sous-lot W4) : des documents déjà gardés, désignés par leur numéro, du même agent que
// celui qui envoie, non sensibles, pdf, png, jpeg ou csv, 10 Mio et 3 au plus. Un mail avec pièces est toujours proposé,
// jamais envoyé d'office ; l'aperçu dit le nom, le type et la taille de chaque pièce ; les règles sont relues au « oui » puis au
// départ du mail. Chez Gmail, le mail part en MIME par l'adresse de téléversement ; chez Outlook, les pièces sont jointes au
// brouillon (d'un appel, ou par une session de téléversement au-delà de 3 Mio).

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import * as documents from "../src/titulaire/documents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { appel, dans, inscrire, type Json } from "./c3-outils";
import { pdf } from "./documents-fichiers";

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
      "POST /v1.0/me/messages/B/attachments",
      "POST /v1.0/me/messages/B/attachments/createUploadSession",
      ...Array.from({ length: tranches }, () => "PUT /televersement/S"),
      "PATCH /v1.0/me/messages/B",
      "POST /v1.0/me/messages/B/send",
    ]);
    expect(JSON.parse(w[1].corps)).toMatchObject({ "@odata.type": "#microsoft.graph.fileAttachment", name: "releve.csv", contentType: "text/csv" });
    expect(JSON.parse(w[2].corps)).toEqual({ AttachmentItem: { attachmentType: "file", name: "photo.jpg", size: gros.length, contentType: "image/jpeg" } });
    expect(w.filter((x) => x.methode === "PUT").map((x) => x.plage)[0]).toBe(`bytes 0-${9 * 320 * 1024 - 1}/${gros.length}`);
    const brouillon = w[1].chemin.split("/")[4];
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
