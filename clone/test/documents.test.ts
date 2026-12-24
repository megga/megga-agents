// Les documents des agents (lot D du multi-agents, src/titulaire/documents.ts) : chaque agent, le clone compris, cherche ses
// documents et jamais ceux d'un autre ; un document lu est un contenu reçu ; un document classé A garde la tâche sur les
// modèles maison ; les bornes, les types et les bombes zip sont refusés ; la recherche tient sans la passerelle.

import { env, runDurableObjectAlarm, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OUTILS_AGENT, tacheDe } from "../src/titulaire/agents";
import { instanceDe } from "../src/porte/instances";
import { BORNES_DOCUMENTS, CHERCHER_DOCUMENTS, chercher, fichier, nomPropre, outilDocuments, texteDocx, textePdf, vectoriser, verifierPdf } from "../src/titulaire/documents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { executerTache, texteDe } from "../src/titulaire/moteur";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";
import { bombe, docx, pdf, pdfFlux, pdfPages, zip, zlib, zlibZeros } from "./documents-fichiers";

type Json = Record<string, any>;

const COMPTABLE = "finance-bookkeeper-controller";
const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
/** Le mot qui n'est que dans le document de l'agent 2, celui qui n'est que dans celui de l'agent 3, et dans celui du clone. */
const SIEN = "Zanzibar";
const TIEN = "Tombouctou";
const CLONE = "Samarcande";

const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
/** Un envoi proposé, qui attend l'accord : la demande peut reprendre, son fil reste (reprise.ts). */
const ENVOI = ["envoyer_mail", { a: "julie@exemple.fr", sujet: "Contrat", corps: "Bonjour Julie." }];
const PROPOSE = { outil: "envoyer_mail", decision: "proposer", raison: expect.any(String), aValider: expect.any(Number) };
const chercherDocs = (requete: string, extra: Json = {}) => [CHERCHER_DOCUMENTS, { requete, ...extra }];
const lignes = (titulaire: string, requete: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(requete, ...p));
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const vrai = <T>(titulaire: string, f: (m: VraiMagasin) => Promise<T>) => dans(titulaire, async (m) => f(m as unknown as VraiMagasin));
/** Les appels de génération partis vers les modèles (pas ceux des vecteurs). */
const generations = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions"));
const vu = async (mot: string) => (await generations()).some((x) => x.corps.includes(mot));

/** Un dépôt : le fichier brut dans le corps, son type en content-type, son nom encodé dans x-nom. */
async function deposer(jeton: string, agent: number, nom: string, type: string, octets: Uint8Array | ReadableStream, entetes: Record<string, string> = {}) {
  const r = await SELF.fetch(`https://clone.megga.ai/agents/${agent}/documents`, {
    method: "POST",
    headers: { authorization: `Bearer ${jeton}`, "content-type": type, "x-nom": encodeURIComponent(nom), ...entetes },
    body: octets,
  });
  return { statut: r.status, corps: (await r.json()) as any };
}
const demander = async (jeton: string, agent: number, texte: string) => (await appel(`/agents/${agent}/messages`, jeton, { texte })).corps as Json;

/** Le contrat de l'agent 2 (un PDF), et ce qu'en dit chaque ligne. */
const contrat = (mot = SIEN) => pdf([`Contrat fournisseur ${mot}`, `Le fournisseur ${mot} livre chaque lundi.`, "Paiement a trente jours."]);

/** Un titulaire, son agent 2 (le comptable, tous les outils) et son agent 3 (un rôle libre, tous les outils). */
async function titulaire(courriel: string) {
  const t = await inscrire(courriel);
  expect((await appel("/agents", t.jeton, { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
  expect((await appel("/agents", t.jeton, { prenom: "Léonie", specialite: { libre: "Relances clients" }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
  return t;
}

beforeEach(viderJournaux);

describe("déposer, lister, télécharger, supprimer", () => {
  it("un PDF et un docx : leur texte extrait dans l'instance, sans aucun appel extérieur ; le fichier rendu tel quel", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-depot@exemple.fr");
    const octets = contrat();
    const r = await deposer(jeton, 2, "Contrat fournisseur.pdf", PDF, octets);
    expect(r.statut).toBe(201);
    expect(r.corps).toMatchObject({ agent: 2, nom: "Contrat fournisseur.pdf", type: PDF, taille: octets.length, origine: "titulaire", texte: true });
    const d = await deposer(jeton, 2, "Notes.docx", DOCX, await docx(["Premier paragraphe", `Le client ${TIEN} & associés`]));
    expect(d.statut).toBe(201);
    // Ni la porte ni l'instance n'ont appelé l'extérieur pour extraire.
    expect(await (await env.GARDE.fetch("https://x/__journal")).json()).toEqual([]);
    expect(await vrai(t, async (m) => (await chercher(m, 2, TIEN)).map((x) => x.texte))).toEqual([expect.stringContaining(`Le client ${TIEN} & associés`)]);
    expect(await vrai(t, async (m) => (await chercher(m, 2, "livre lundi"))[0]?.texte)).toContain(`Le fournisseur ${SIEN} livre chaque lundi.`);

    const liste = await appel("/agents/2/documents", jeton);
    expect(liste.corps.map((x: Json) => x.nom)).toEqual(["Notes.docx", "Contrat fournisseur.pdf"]);
    expect((await appel("/agents/1/documents", jeton)).corps).toEqual([]);
    expect((await appel("/agents/9/documents", jeton)).statut).toBe(404);

    const f = await SELF.fetch(`https://clone.megga.ai/documents/${r.corps.id}`, { headers: { authorization: `Bearer ${jeton}` } });
    expect(f.status).toBe(200);
    expect(f.headers.get("content-type")).toBe(PDF);
    expect(f.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(f.headers.get("cache-control")).toBe("private, no-store");
    expect(f.headers.get("content-disposition")).toBe("attachment; filename*=UTF-8''Contrat%20fournisseur.pdf");
    expect(new Uint8Array(await f.arrayBuffer())).toEqual(octets);

    expect(await appel(`/documents/${r.corps.id}`, jeton, undefined, "DELETE")).toEqual({ statut: 200, corps: { ok: true } });
    expect(await appel(`/documents/${r.corps.id}`, jeton, undefined, "DELETE")).toEqual({ statut: 404, corps: { erreur: "introuvable" } });
    expect((await SELF.fetch(`https://clone.megga.ai/documents/${r.corps.id}`, { headers: { authorization: `Bearer ${jeton}` } })).status).toBe(404);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM morceaux WHERE document = ?", r.corps.id)).toEqual([{ n: 0 }]);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM documents_parts WHERE document = ?", r.corps.id)).toEqual([{ n: 0 }]);
  });

  it("un fichier de plus de 1 Mio est gardé en morceaux chiffrés et recousu à l'identique ; le dépôt ne coûte aucun crédit", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-gros@exemple.fr");
    const octets = new TextEncoder().encode(`${"Ligne de comptes.\n".repeat(150_000)}${SIEN}\n`);
    expect(octets.length).toBeGreaterThan(2 * BORNES_DOCUMENTS.part);
    const avant = await lignes(t, "SELECT valeur FROM reglages WHERE cle = 'credits_utilises'");
    const r = await deposer(jeton, 2, "comptes.csv", "text/csv", octets);
    expect(r.statut).toBe(201);
    expect(await lignes(t, "SELECT rang, length(octets_c) AS n FROM documents_parts WHERE document = ? ORDER BY rang", r.corps.id)).toEqual([
      { rang: 0, n: BORNES_DOCUMENTS.part + 29 },
      { rang: 1, n: BORNES_DOCUMENTS.part + 29 },
      { rang: 2, n: octets.length - 2 * BORNES_DOCUMENTS.part + 29 },
    ]);
    expect((await vrai(t, (m) => fichier(m, r.corps.id)))?.octets).toEqual(octets);
    expect(await lignes(t, "SELECT valeur FROM reglages WHERE cle = 'credits_utilises'")).toEqual(avant);
    // Le texte au-delà de la borne n'est pas cherché ; le fichier reste entier.
    expect(await lignes(t, "SELECT texte FROM documents WHERE id = ?", r.corps.id)).toEqual([{ texte: BORNES_DOCUMENTS.texte }]);
  });

  it("une image est gardée sans texte ; l'export du titulaire rend ses documents", async () => {
    const { jeton } = await titulaire("documents-image@exemple.fr");
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const r = await deposer(jeton, 1, "photo.png", "image/png", png);
    expect(r.statut).toBe(201);
    expect(r.corps).toMatchObject({ agent: 1, texte: false });
    const e = (await appel("/export", jeton)).corps as Json;
    expect(e.documents).toEqual([{ id: r.corps.id, agent: 1, nom: "photo.png", type: "image/png", taille: png.length, origine: "titulaire", texte: false, le: expect.any(String), telecharger: `/documents/${r.corps.id}` }]);
  });
});

describe("chaque agent ne cherche que ses documents", () => {
  it("le PDF de l'agent 2 : jamais trouvé par l'agent 3, ni par le clone, ni après une délégation, ni avec `agent: 2` glissé dans l'entrée", async () => {
    const { jeton } = await titulaire("documents-cloison@exemple.fr");
    expect((await deposer(jeton, 2, "Contrat.pdf", PDF, contrat())).statut).toBe(201);

    // L'agent 2 le trouve : sa recherche marche.
    const a2 = await demander(jeton, 2, suite([chercherDocs("contrat fournisseur")]));
    expect(a2.actions).toEqual([{ outil: CHERCHER_DOCUMENTS, decision: "lu" }]);
    expect(await vu(SIEN)).toBe(true);

    // L'agent 3, sans document : l'outil ne lui est pas offert, l'appel est refusé.
    await viderJournaux();
    const sans = await demander(jeton, 3, suite([chercherDocs("contrat fournisseur", { agent: 2 })]));
    expect(sans.actions).toEqual([{ outil: CHERCHER_DOCUMENTS, decision: "refuser", raison: "outil inconnu" }]);
    expect(await vu(SIEN)).toBe(false);

    // L'agent 3, avec son propre document, glisse « agent: 2 » : il ne cherche que les siens.
    expect((await deposer(jeton, 3, "Relances.pdf", PDF, contrat(TIEN))).statut).toBe(201);
    await viderJournaux();
    const glisse = await demander(jeton, 3, suite([chercherDocs("contrat fournisseur", { agent: 2 })]));
    expect(glisse.actions).toEqual([{ outil: CHERCHER_DOCUMENTS, decision: "lu" }]);
    expect(await vu(TIEN)).toBe(true);
    expect(await vu(SIEN)).toBe(false);

    // Le clone, avec ses propres documents.
    expect((await deposer(jeton, 1, "Clone.pdf", PDF, contrat(CLONE))).statut).toBe(201);
    await viderJournaux();
    const clone = (await appel("/messages", jeton, { texte: suite([chercherDocs("contrat fournisseur", { agent: 2 })]) })).corps as Json;
    expect(clone.actions).toEqual([{ outil: CHERCHER_DOCUMENTS, decision: "lu" }]);
    expect(await vu(CLONE)).toBe(true);
    expect(await vu(SIEN)).toBe(false);

    // L'agent 3, quand le clone lui confie la recherche : ses documents seulement, ni ceux du clone, ni ceux de l'agent 2.
    await viderJournaux();
    const confie = (await appel("/messages", jeton, { texte: suite([["confier", { agent: 3, demande: suite([chercherDocs("contrat fournisseur", { agent: 2 })]) }]]) })).corps as Json;
    expect(confie.actions).toEqual([{ outil: CHERCHER_DOCUMENTS, decision: "lu", agent: 3 }]);
    expect(await vu(TIEN)).toBe(true);
    expect(await vu(SIEN)).toBe(false);
    expect(await vu(CLONE)).toBe(false);
  });

  it("et l'inverse : le document du clone n'est trouvé par aucun de ses agents", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-inverse@exemple.fr");
    expect((await deposer(jeton, 1, "Clone.pdf", PDF, contrat(CLONE))).statut).toBe(201);
    expect((await deposer(jeton, 2, "Contrat.pdf", PDF, contrat())).statut).toBe(201);
    const r = await demander(jeton, 2, suite([chercherDocs("contrat fournisseur", { agent: 1 })]));
    expect(r.actions).toEqual([{ outil: CHERCHER_DOCUMENTS, decision: "lu" }]);
    expect(await vu(SIEN)).toBe(true);
    expect(await vu(CLONE)).toBe(false);
    expect(await vrai(t, async (m) => (await chercher(m, 2, CLONE)).map((x) => x.texte).join(" "))).not.toContain(CLONE);
    expect(await vrai(t, async (m) => (await chercher(m, 3, CLONE)).length)).toBe(0);
  });

  it("une ligne de morceau recopiée vers un autre agent ne se déchiffre pas", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-copie@exemple.fr");
    const a = (await deposer(jeton, 2, "Contrat.pdf", PDF, contrat())).corps as Json;
    const b = (await deposer(jeton, 3, "Relances.pdf", PDF, contrat(TIEN))).corps as Json;
    await lignes(t, "INSERT INTO morceaux (document, agent, rang, texte_c) SELECT ?, 3, rang, texte_c FROM morceaux WHERE agent = 2", b.id);
    await lignes(t, "INSERT INTO documents_parts (document, agent, rang, octets_c) SELECT ?, 3, 7, octets_c FROM documents_parts WHERE agent = 2", b.id);
    const r = await vrai(t, async (m) => {
      const extraits = await chercher(m, 3, `contrat ${SIEN}`);
      const copie = m.sql<{ texte_c: string }>("SELECT texte_c FROM morceaux WHERE agent = 3 AND document = ? ORDER BY id DESC LIMIT 1", b.id)[0].texte_c;
      return {
        textes: extraits.map((x) => x.texte).join(" "),
        sous3: await m.d(copie, `morceaux:3:${b.id}:0`).then(() => "lu", () => "refusé"),
        sous2: await m.d(copie, `morceaux:2:${a.id}:0`).then(() => "lu", () => "refusé"),
        fichier: await fichier(m, b.id).then(() => "lu", () => "refusé"),
      };
    });
    expect(r.textes).toContain(TIEN);
    expect(r.textes).not.toContain(SIEN);
    expect(r.sous3).toBe("refusé");
    // La même ligne, à sa place d'origine, se lit : seules les données associées ont changé.
    expect(r.sous2).toBe("lu");
    // Le morceau recopié au rang 7 n'est jamais servi (le fichier n'a qu'un morceau) ; recopié à la place du sien, refusé.
    expect(r.fichier).toBe("lu");
    await lignes(t, "UPDATE documents_parts SET octets_c = (SELECT octets_c FROM documents_parts WHERE agent = 2 AND rang = 0) WHERE agent = 3 AND document = ? AND rang = 0", b.id);
    expect(await vrai(t, (m) => fichier(m, b.id).then(() => "lu", () => "refusé"))).toBe("refusé");
    expect((await SELF.fetch(`https://clone.megga.ai/documents/${b.id}`, { headers: { authorization: `Bearer ${jeton}` } }).then((f) => f.arrayBuffer()).then(() => "lu", () => "refusé"))).toBe("refusé");
    expect(await compteur(t, "documents_illisibles")).toBeGreaterThan(0);
  });

  it("l'agent 2 supprimé : plus aucune ligne de ses documents ; un nouvel agent ne trouve rien", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-suppression@exemple.fr");
    const d = (await deposer(jeton, 2, "Contrat.pdf", PDF, contrat())).corps as Json;
    expect((await deposer(jeton, 3, "Relances.pdf", PDF, contrat(TIEN))).statut).toBe(201);
    expect(await appel("/agents/2", jeton, undefined, "DELETE")).toEqual({ statut: 200, corps: { ok: true } });
    for (const table of ["documents", "documents_parts", "morceaux"]) expect(await lignes(t, `SELECT COUNT(*) AS n FROM ${table} WHERE agent = 2`)).toEqual([{ n: 0 }]);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM documents")).toEqual([{ n: 1 }]);
    expect((await SELF.fetch(`https://clone.megga.ai/documents/${d.id}`, { headers: { authorization: `Bearer ${jeton}` } })).status).toBe(404);

    const neuf = (await appel("/agents", jeton, { prenom: "Inès", specialite: { libre: "Achats" }, outils: [...OUTILS_AGENT] })).corps as Json;
    expect(neuf.id).toBe(4);
    expect((await appel(`/agents/${neuf.id}/documents`, jeton)).corps).toEqual([]);
    await viderJournaux();
    const r = await demander(jeton, neuf.id, suite([chercherDocs("contrat fournisseur", { agent: 2 })]));
    expect(r.actions).toEqual([{ outil: CHERCHER_DOCUMENTS, decision: "refuser", raison: "outil inconnu" }]);
    expect(await vu(SIEN)).toBe(false);
    expect(await vrai(t, async (m) => (await chercher(m, neuf.id, SIEN)).length)).toBe(0);
  });
});

describe("un document lu est un contenu reçu", () => {
  it("l'action qui suit attend l'accord, motif « contenu » ; le clone qui a lu ne confie plus rien", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-contenu@exemple.fr");
    expect((await deposer(jeton, 2, "Contrat.pdf", PDF, contrat())).statut).toBe(201);
    const r = await demander(jeton, 2, suite([chercherDocs("contrat fournisseur"), ["archiver_mail", { id: 1 }]]));
    expect(r.actions).toEqual([
      { outil: CHERCHER_DOCUMENTS, decision: "lu" },
      { outil: "archiver_mail", decision: "proposer", raison: expect.any(String), aValider: expect.any(Number) },
    ]);
    expect(await lignes(t, "SELECT outil, motif FROM a_valider")).toEqual([{ outil: "archiver_mail", motif: "contenu" }]);

    expect((await deposer(jeton, 1, "Clone.pdf", PDF, contrat(CLONE))).statut).toBe(201);
    const c = (await appel("/messages", jeton, { texte: suite([chercherDocs("contrat fournisseur"), ["confier", { agent: 2, demande: "Bonjour." }]]) })).corps as Json;
    expect(c.actions).toEqual([
      { outil: CHERCHER_DOCUMENTS, decision: "lu" },
      { outil: "confier", decision: "refuser", raison: "après un contenu reçu" },
    ]);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM taches WHERE agent = 2")).toEqual([{ n: 1 }]);
  });

  it("une recherche qui ne trouve rien n'est pas un contenu : l'action suit son réglage", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-rien@exemple.fr");
    expect((await deposer(jeton, 2, "Contrat.pdf", PDF, contrat())).statut).toBe(201);
    const r = await demander(jeton, 2, suite([chercherDocs("xylophone"), ["archiver_mail", { id: 1 }]]));
    expect(r.actions[0]).toEqual({ outil: CHERCHER_DOCUMENTS, decision: "lu" });
    expect(await lignes(t, "SELECT motif FROM a_valider")).not.toContainEqual({ motif: "contenu" });
  });

  it("un document classé A à son dépôt met la tâche sur les modèles maison, en Strict, même si l'extrait lu n'a rien de sensible", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-maison@exemple.fr");
    const sensible = `IBAN FR76 3000 6000 0112 3456 7890 189.\n${"Texte sans importance. ".repeat(200)}\nKilimandjaro rapport annuel.`;
    const r = await deposer(jeton, 2, "Banque.txt", "text/plain", new TextEncoder().encode(sensible));
    expect(r.statut).toBe(201);
    expect(await lignes(t, "SELECT sensible FROM documents WHERE id = ?", r.corps.id)).toEqual([{ sensible: 1 }]);
    const extraits = await vrai(t, (m) => chercher(m, 2, "Kilimandjaro"));
    expect(extraits.map((x) => x.texte).join(" ")).not.toContain("FR76");
    // Les niveaux demandés à la passerelle, tour par tour : le tour qui suit la lecture part en Strict.
    const niveaux = (titulaire: string) =>
      vrai(titulaire, async (m) => {
        const vus: string[] = [];
        const vraie = m.env.PASSERELLE;
        const env = m.env;
        const passerelle = { generer: async (x: Parameters<typeof vraie.generer>[0]) => (vus.push(x.niveau), vraie.generer(x)), vecteurs: (x: Parameters<typeof vraie.vecteurs>[0]) => vraie.vecteurs(x) };
        (m as unknown as { env: unknown }).env = new Proxy(env, { get: (o, k) => (k === "PASSERELLE" ? passerelle : (o as unknown as Record<string | symbol, unknown>)[k]) });
        try {
          const texte = suite([chercherDocs("Kilimandjaro")]);
          const r = await executerTache(m, { origine: "titulaire", gamme: "standard", cout: 1, ...(await tacheDe(m, 2, texte, false)), nouveaux: [texteDe(texte)] });
          return { niveaux: vus, route: r.route, actions: r.actions };
        } finally {
          (m as unknown as { env: unknown }).env = env;
        }
      });
    expect(await niveaux(t)).toEqual({ niveaux: ["standard", "strict"], route: "maison", actions: [{ outil: CHERCHER_DOCUMENTS, decision: "lu" }] });

    // Le même texte sans l'IBAN : le tour qui suit reste au niveau du titulaire.
    const { jeton: j2, titulaire: t2 } = await titulaire("documents-ordinaire@exemple.fr");
    expect((await deposer(j2, 2, "Rapport.txt", "text/plain", new TextEncoder().encode(sensible.replace(/IBAN[^\n]+/, "Rien.")))).statut).toBe(201);
    expect((await niveaux(t2)).niveaux).toEqual(["standard", "standard"]);
  });
});

describe("les bornes et les types", () => {
  it("413 au-delà de 10 Mio, de la place d'un agent ou de celle du compte ; 400 pour un type refusé ou des octets qui ne sont pas leur type", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-bornes@exemple.fr");
    const petit = new TextEncoder().encode("Bonjour.");
    expect(await deposer(jeton, 2, "gros.txt", "text/plain", new Uint8Array(BORNES_DOCUMENTS.fichier + 1).fill(0x61))).toEqual({
      statut: 413,
      corps: { erreur: "fichier trop grand", champ: "fichier" },
    });
    // Sans content-length (un flux) : la porte s'arrête au premier morceau de trop, sans tout lire.
    let envoyes = 0;
    const flux = new ReadableStream<Uint8Array>({
      pull(c) {
        if (envoyes > 2 * BORNES_DOCUMENTS.fichier) return c.close();
        envoyes += 1024 * 1024;
        c.enqueue(new Uint8Array(1024 * 1024).fill(0x61));
      },
    });
    expect(await deposer(jeton, 2, "flux.txt", "text/plain", flux)).toEqual({ statut: 413, corps: { erreur: "fichier trop grand", champ: "fichier" } });
    expect(envoyes).toBeLessThan(2 * BORNES_DOCUMENTS.fichier);

    await lignes(t, "INSERT INTO documents (agent, nom_c, type, taille, origine, cree_le) VALUES (2, 'x', 'text/plain', ?, 'titulaire', 0)", BORNES_DOCUMENTS.agent - 4);
    expect(await deposer(jeton, 2, "a.txt", "text/plain", petit)).toEqual({ statut: 413, corps: { erreur: "trop de documents pour cet agent", champ: "fichier" } });
    expect((await deposer(jeton, 3, "a.txt", "text/plain", petit)).statut).toBe(201);
    await lignes(t, "INSERT INTO documents (agent, nom_c, type, taille, origine, cree_le) VALUES (1, 'x', 'text/plain', ?, 'titulaire', 0)", BORNES_DOCUMENTS.titulaire - BORNES_DOCUMENTS.agent);
    expect(await deposer(jeton, 3, "b.txt", "text/plain", petit)).toEqual({ statut: 413, corps: { erreur: "trop de documents pour ce compte", champ: "fichier" } });

    const { jeton: j2 } = await titulaire("documents-types@exemple.fr");
    expect(await deposer(j2, 2, "archive.zip", "application/zip", await zip([{ nom: "a.txt", octets: petit }]))).toEqual({ statut: 400, corps: { erreur: "type refusé", champ: "type" } });
    expect(await deposer(j2, 2, "faux.pdf", PDF, petit)).toEqual({ statut: 400, corps: { erreur: "fichier illisible", champ: "fichier" } });
    expect(await deposer(j2, 2, "faux.png", "image/png", petit)).toEqual({ statut: 400, corps: { erreur: "fichier illisible", champ: "fichier" } });
    expect(await deposer(j2, 2, "binaire.txt", "text/plain", new Uint8Array([0x41, 0, 0x42]))).toEqual({ statut: 400, corps: { erreur: "fichier illisible", champ: "fichier" } });
    expect(await deposer(j2, 2, "", "text/plain", petit)).toEqual({ statut: 400, corps: { erreur: "nom invalide", champ: "nom" } });
    expect(await deposer(j2, 2, "a.txt", "text/plain", petit, { "x-nom": "%E0%A4%A" })).toEqual({ statut: 400, corps: { erreur: "nom invalide", champ: "nom" } });
    expect(await deposer(j2, 2, "a.txt", "text/plain", petit, { "x-nom": "a".repeat(BORNES_DOCUMENTS.nom * 12 + 1) })).toEqual({ statut: 400, corps: { erreur: "nom invalide", champ: "nom" } });
    expect(await deposer(j2, 2, "vide.txt", "text/plain", new Uint8Array(0))).toEqual({ statut: 400, corps: { erreur: "fichier invalide", champ: "fichier" } });
    expect(await deposer(j2, 9, "a.txt", "text/plain", petit)).toEqual({ statut: 404, corps: { erreur: "agent introuvable", champ: "id" } });
  });

  it("un nom est borné avant le nettoyage : trop long, refusé sans être composé ; à sa borne, accepté comme avant", async () => {
    const max = BORNES_DOCUMENTS.nom;
    const recus = (nom: string) => {
      const espion = vi.spyOn(String.prototype, "normalize");
      try {
        nomPropre(nom);
        return espion.mock.contexts.map((t) => String(t).length);
      } finally {
        espion.mockRestore();
      }
    };
    for (const n of [4 * max + 1, 5000]) {
      expect(nomPropre("a".repeat(n))).toBe("");
      expect(recus("a".repeat(n))).toEqual([]);
    }
    const LETTRE = "\u1fa7";
    const EN_QUATRE = LETTRE.normalize("NFD");
    expect([...EN_QUATRE]).toHaveLength(4);
    expect(nomPropre(EN_QUATRE.repeat(max))).toBe(LETTRE.repeat(max));
    expect(nomPropre("\u{1f33f}".repeat(max))).toBe("\u{1f33f}".repeat(max));
    const rempli = `${" /\n".repeat(5000)}Devis${" \u200b\\".repeat(5000)}2026.pdf${"\u2028".repeat(5000)}`;
    expect(nomPropre(rempli)).toBe("Devis 2026.pdf");
    expect(Math.max(...recus(rempli))).toBeLessThanOrEqual(4 * max);

    // Borné dès sa réception : au-delà de 64 Ko, il est refusé sans être lu ; jusque-là, ses blancs ne comptent pas.
    const espion = vi.spyOn(String.prototype, "replace");
    expect(nomPropre("a".repeat(200_000))).toBe("");
    const longueurs = espion.mock.contexts.map((t) => String(t).length);
    espion.mockRestore();
    expect(longueurs).toEqual([]);
    expect(nomPropre(`Devis${" ".repeat(64 * 1024 - 13)}2026.pdf`)).toBe("Devis 2026.pdf");

    // Le même nom qu'une composition suivie du nettoyage, sur des textes tirés au hasard ; un nom trop long reste refusé.
    const avant = (t: string) => t.normalize("NFC").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}/\\]/gu, " ").replace(/\s+/g, " ").trim();
    const SIGNES = [...["a", "E", "e\u0301", " \u0301", "\u200b\u0301", "o\u0302\u0323", "=\u0338", "=", EN_QUATRE, LETTRE, "\u212b", "\u1112\u1161\u11ab", "\u{1f33f}", "\u{1d15e}", "\ud83c", "\u2019", " ", "\u2000", "\u3000", "\u200b", "\u200d", "\u00ad", "\n", "\u0000", "\u2028", "\ufeff"], "/", "\\", "/\u0338", "."];
    let graine = 20261223;
    const tirer = (n: number) => (graine = (graine * 48271) % 2147483647) % n;
    const permis = (nom: string) => !!nom && [...nom].length <= max;
    for (let i = 0; i < 2000; i++) {
      const t = Array.from({ length: tirer(700) }, () => SIGNES[tirer(SIGNES.length)]).join("");
      const [a, b] = [avant(t), nomPropre(t)];
      expect([permis(b), permis(b) ? b : null], JSON.stringify(t)).toEqual([permis(a), permis(a) ? a : null]);
    }

    // Le dépôt refuse un nom trop long comme avant.
    const { jeton } = await titulaire("documents-nom@exemple.fr");
    const petit = new TextEncoder().encode("Bonjour.");
    for (const n of [max + 1, 4 * max + 1]) expect(await deposer(jeton, 2, "a".repeat(n), "text/plain", petit)).toEqual({ statut: 400, corps: { erreur: "nom invalide", champ: "nom" } });
    expect((await deposer(jeton, 2, "e\u0301".repeat(max), "text/plain", petit)).corps).toMatchObject({ nom: "\u00e9".repeat(max) });
  });

  it("une bombe zip est refusée, qu'elle annonce sa taille ou qu'elle mente", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-bombe@exemple.fr");
    const franche = await bombe(20);
    expect(franche.length).toBeLessThan(100_000);
    expect(await deposer(jeton, 2, "bombe.docx", DOCX, franche)).toEqual({ statut: 400, corps: { erreur: "fichier illisible", champ: "fichier" } });
    const menteuse = await bombe(20, 1000);
    expect(await deposer(jeton, 2, "menteuse.docx", DOCX, menteuse)).toEqual({ statut: 400, corps: { erreur: "fichier illisible", champ: "fichier" } });
    expect(await compteur(t, "documents_bombes")).toBe(2);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM documents")).toEqual([{ n: 0 }]);
    // Lu directement : la lecture s'arrête à la borne, sans tout décompresser.
    await expect(texteDocx(menteuse as Uint8Array<ArrayBuffer>)).rejects.toThrow("bombe");
  });
});

describe("la recherche par le sens, et par les mots sans la passerelle", () => {
  it("les morceaux vectorisés par l'échéance, dans le plafond du jour ; la passerelle muette, les mots trouvent encore", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-sens@exemple.fr");
    expect((await deposer(jeton, 2, "Contrat.pdf", PDF, contrat())).statut).toBe(201);
    expect(await lignes(t, "SELECT genre FROM echeances WHERE genre = 'documents'")).toEqual([{ genre: "documents" }]);
    const avant = Number((await lignes(t, "SELECT valeur FROM reglages WHERE cle = 'depense_micro'"))[0]?.valeur ?? 0);
    expect(await vrai(t, (m) => vectoriser(m))).toBe(1);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM morceaux WHERE v_c IS NULL")).toEqual([{ n: 0 }]);
    expect(Number((await lignes(t, "SELECT valeur FROM reglages WHERE cle = 'depense_micro'"))[0]?.valeur ?? 0)).toBeGreaterThan(avant);
    expect(await vrai(t, async (m) => (await chercher(m, 2, `fournisseur ${SIEN}`)).length)).toBe(1);

    const muette = await vrai(t, async (m) => {
      const env = m.env;
      (m as unknown as { env: unknown }).env = new Proxy(env, {
        get: (o, k) => (k === "PASSERELLE" ? { vecteurs: () => Promise.reject(new Error("muette")) } : (o as unknown as Record<string | symbol, unknown>)[k]),
      });
      try {
        return await chercher(m, 2, SIEN);
      } finally {
        (m as unknown as { env: unknown }).env = env;
      }
    });
    expect(muette.map((x) => x.texte).join(" ")).toContain(SIEN);
    expect(await compteur(t, "documents_vecteurs_en_panne")).toBe(1);
  });

  it("le plafond du jour atteint : rien n'est vectorisé, la suite est replanifiée", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-plafond@exemple.fr");
    expect((await deposer(jeton, 2, "Contrat.pdf", PDF, contrat())).statut).toBe(201);
    await lignes(t, "DELETE FROM echeances WHERE genre = 'documents'");
    await vrai(t, async (m) => {
      m.poser("depense_jour", new Date().toISOString().slice(0, 10));
      m.poser("depense_micro", 10_000_000_000);
    });
    expect(await vrai(t, (m) => vectoriser(m))).toBe(0);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM morceaux WHERE v_c IS NULL")).toEqual([{ n: 1 }]);
    expect((await lignes(t, "SELECT quand FROM echeances WHERE genre = 'documents'"))[0].quand).toBeGreaterThan(Date.now() + 3000_000);
  });
});

describe("la description de l'outil", () => {
  it("ne porte ni le nom du fichier, ni un mot du document, ni le prénom de l'agent ; l'agent n'est pas dans son schéma", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-description@exemple.fr");
    expect((await deposer(jeton, 2, "Contrat Margaux Zanzibar.pdf", PDF, contrat())).statut).toBe(201);
    const o = (await vrai(t, (m) => outilDocuments(m, 2)))!;
    const interdits = ["Contrat Margaux Zanzibar", SIEN, "Margaux", "lundi", "fournisseur"];
    for (const mot of interdits) expect(o.outil.description).not.toContain(mot);
    expect(Object.keys((o.outil.schema as Json).properties)).toEqual(["requete"]);

    await demander(jeton, 2, suite([chercherDocs("contrat")]));
    const descriptions = (await generations()).flatMap((x) =>
      ((JSON.parse(x.corps).tools ?? []) as Json[]).filter((y) => (y.name ?? y.function?.name) === CHERCHER_DOCUMENTS).map((y) => JSON.stringify(y)),
    );
    expect(descriptions.length).toBeGreaterThan(0);
    for (const d of descriptions) for (const mot of interdits) expect(d).not.toContain(mot);
  });
});

describe("la relecture du lot D : la mémoire, le temps, les traces", () => {
  const enc = new TextEncoder();

  it("un docx dont le XML est 1 Mio de « <w:t  » sans fin se lit en un passage", async () => {
    const xml = enc.encode("<w:t ".repeat(209_715));
    expect(xml.length).toBeLessThanOrEqual(1024 * 1024);
    const z = (await zip([{ nom: "word/document.xml", octets: xml }])) as Uint8Array<ArrayBuffer>;
    const debut = performance.now();
    expect(await texteDocx(z)).toBe("");
    const duree = performance.now() - debut;
    expect(duree).toBeLessThan(100);
    // La même suite, puis une vraie balise : le texte qui suit est lu.
    const suivi = (await zip([{ nom: "word/document.xml", octets: enc.encode(`${"<w:t ".repeat(100_000)}><w:t>Bonjour &amp; merci</w:t></w:p>`) }])) as Uint8Array<ArrayBuffer>;
    expect(await texteDocx(suivi)).toContain("Bonjour & merci");
  });

  it("un docx qui annonce moins que son XML est refusé ; le texte gardé s'arrête à sa borne", async () => {
    const vrai = enc.encode(`<w:p><w:r><w:t>${"a".repeat(2000)}</w:t></w:r></w:p>`);
    await expect(texteDocx((await zip([{ nom: "word/document.xml", octets: vrai, annonce: 100 }])) as Uint8Array<ArrayBuffer>)).rejects.toThrow("bombe");
    // Des lettres tirées au hasard (un XML peu compressible), plus que la borne du texte.
    let graine = 7;
    const lettre = () => String.fromCharCode(97 + ((graine = (graine * 1_103_515_245 + 12_345) % 2_147_483_648) % 26));
    const long = enc.encode(`<w:p>${Array.from({ length: 150 }, () => `<w:r><w:t>${Array.from({ length: 10_000 }, lettre).join("")}</w:t></w:r>`).join("")}</w:p>`);
    expect((await texteDocx((await zip([{ nom: "word/document.xml", octets: long }])) as Uint8Array<ArrayBuffer>)).length).toBe(BORNES_DOCUMENTS.texte);
  });

  it("un PDF de 600 pages : seules les 500 premières sont lues", async () => {
    const pages = Array.from({ length: 600 }, (_, i) => [`P${i + 1}X`]);
    const t = await textePdf(pdfPages(pages));
    expect(t).toContain("P1X");
    expect(t).toContain(`P${BORNES_DOCUMENTS.pages}X`);
    expect(t).not.toContain(`P${BORNES_DOCUMENTS.pages + 1}X`);
  });

  it("413 au-delà de 500 documents ou de 10 000 morceaux pour un agent", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-nombre@exemple.fr");
    const petit = enc.encode("Bonjour.");
    await lignes(
      t,
      `WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < ?) INSERT INTO documents (agent, nom_c, type, taille, origine, cree_le) SELECT 2, 'x', 'text/plain', 0, 'titulaire', 0 FROM n`,
      BORNES_DOCUMENTS.documentsAgent,
    );
    expect(await deposer(jeton, 2, "a.txt", "text/plain", petit)).toEqual({ statut: 413, corps: { erreur: "trop de documents pour cet agent", champ: "fichier" } });
    await lignes(
      t,
      `WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < ?) INSERT INTO morceaux (document, agent, rang, texte_c) SELECT 999, 3, x, 'x' FROM n`,
      BORNES_DOCUMENTS.morceauxAgent,
    );
    expect(await deposer(jeton, 3, "a.txt", "text/plain", petit)).toEqual({ statut: 413, corps: { erreur: "trop de documents pour cet agent", champ: "fichier" } });
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM documents WHERE agent = 3")).toEqual([{ n: 0 }]);
  });

  it("la recherche parcourt des milliers de morceaux et rend les 5 meilleurs", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-curseur@exemple.fr");
    const texte = Array.from({ length: 3000 }, (_, i) => (i === 2500 ? `Le dossier ${SIEN} est ici.` : `Ligne ordinaire numero ${i}.`)).join("\n").padEnd(900_000, " remplissage");
    expect((await deposer(jeton, 2, "grand.txt", "text/plain", enc.encode(texte))).statut).toBe(201);
    expect((await lignes(t, "SELECT COUNT(*) AS n FROM morceaux WHERE agent = 2"))[0].n).toBeGreaterThan(800);
    const r = await vrai(t, (m) => chercher(m, 2, `dossier ${SIEN}`));
    expect(r.length).toBeGreaterThan(0);
    expect(r.length).toBeLessThanOrEqual(BORNES_DOCUMENTS.extraits);
    expect(r[0].texte).toContain(SIEN);
  });

  it("un document supprimé vide le fil des tâches qui l'ont lu ; une autre tâche garde le sien", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-fil@exemple.fr");
    const x = (await deposer(jeton, 2, "Contrat.pdf", PDF, contrat())).corps as Json;
    expect((await deposer(jeton, 2, "Relances.pdf", PDF, contrat(TIEN))).statut).toBe(201);
    expect((await demander(jeton, 2, suite([chercherDocs(SIEN), ENVOI]))).actions).toEqual([{ outil: CHERCHER_DOCUMENTS, decision: "lu" }, PROPOSE]);
    expect((await demander(jeton, 2, suite([chercherDocs(TIEN), ENVOI]))).actions).toEqual([{ outil: CHERCHER_DOCUMENTS, decision: "lu" }, PROPOSE]);
    const taches = (await lignes(t, "SELECT id FROM taches WHERE agent = 2 ORDER BY rowid")) as { id: string }[];
    expect(taches).toHaveLength(2);
    const [lue, autre] = taches.map((x) => x.id);
    expect(await lignes(t, "SELECT tache, document FROM documents_lus ORDER BY rowid")).toEqual([
      { tache: lue, document: x.id },
      { tache: autre, document: x.id + 1 },
    ]);
    const fils = async () => Object.fromEntries(((await lignes(t, "SELECT id, fil_c IS NOT NULL AS garde FROM taches WHERE agent = 2")) as { id: string; garde: number }[]).map((x) => [x.id, x.garde]));
    expect(await fils()).toEqual({ [lue]: 1, [autre]: 1 });

    expect((await appel(`/documents/${x.id}`, jeton, undefined, "DELETE")).statut).toBe(200);
    expect(await fils()).toEqual({ [lue]: 0, [autre]: 1 });
    expect(await lignes(t, "SELECT tache, document FROM documents_lus")).toEqual([{ tache: autre, document: x.id + 1 }]);

    // L'agent supprimé : ses lignes aussi.
    expect((await appel("/agents/2", jeton, undefined, "DELETE")).statut).toBe(200);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM documents_lus")).toEqual([{ n: 0 }]);
  });

  it("un morceau indéchiffrable est supprimé par la vectorisation, et compté ; rien n'est replanifié", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-vecteur-illisible@exemple.fr");
    expect((await deposer(jeton, 2, "Contrat.pdf", PDF, contrat())).statut).toBe(201);
    await lignes(t, "DELETE FROM echeances WHERE genre = 'documents'");
    // Le même chiffré, à un autre rang : ses données associées ne sont plus les siennes.
    await lignes(t, "INSERT INTO morceaux (document, agent, rang, texte_c) SELECT document, agent, rang + 1, texte_c FROM morceaux WHERE agent = 2");
    expect(await vrai(t, (m) => vectoriser(m))).toBe(1);
    expect(await lignes(t, "SELECT rang, v_c IS NOT NULL AS v FROM morceaux WHERE agent = 2")).toEqual([{ rang: 0, v: 1 }]);
    expect(await compteur(t, "documents_morceaux_illisibles")).toBe(1);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM echeances WHERE genre = 'documents'")).toEqual([{ n: 0 }]);
  });

  it("l'alarme vectorise au plus 400 morceaux par échéance et replanifie la suite tout de suite après", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-alarme@exemple.fr");
    const texte = Array.from({ length: 20_000 }, (_, i) => `Mot ${i}`).join(" ").padEnd(440_000, " suite");
    expect((await deposer(jeton, 2, "long.txt", "text/plain", enc.encode(texte))).statut).toBe(201);
    const total = (await lignes(t, "SELECT COUNT(*) AS n FROM morceaux WHERE agent = 2"))[0].n as number;
    expect(total).toBeGreaterThan(BORNES_DOCUMENTS.vecteursParEcheance);
    const stub = await instanceDe(env, t, "europe");

    await lignes(t, "UPDATE echeances SET quand = 0 WHERE genre = 'documents'");
    await runDurableObjectAlarm(stub);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM morceaux WHERE v_c IS NULL")).toEqual([{ n: total - BORNES_DOCUMENTS.vecteursParEcheance }]);
    const suite = (await lignes(t, "SELECT quand FROM echeances WHERE genre = 'documents'")) as { quand: number }[];
    expect(suite).toHaveLength(1);
    expect(suite[0].quand).toBeLessThanOrEqual(Date.now() + 2000);

    await lignes(t, "UPDATE echeances SET quand = 0 WHERE genre = 'documents'");
    await runDurableObjectAlarm(stub);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM morceaux WHERE v_c IS NULL")).toEqual([{ n: 0 }]);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM echeances WHERE genre = 'documents'")).toEqual([{ n: 0 }]);
  });

  it("l'export ne porte aucun fichier : chacun se télécharge par son lien, en flux, identique octet pour octet", async () => {
    const { jeton } = await titulaire("documents-export-gros@exemple.fr");
    const png = (octet: number) => {
      const o = new Uint8Array(2 * BORNES_DOCUMENTS.part + 12_345);
      for (let i = 0; i < o.length; i++) o[i] = (i * 31 + octet) & 0xff;
      o.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      return o;
    };
    const ids: number[] = [];
    for (const octet of [1, 2]) {
      const r = await deposer(jeton, 2, `image-${octet}.png`, "image/png", png(octet));
      expect(r.statut).toBe(201);
      ids.push(r.corps.id);
    }
    const e = (await appel("/export", jeton)).corps as Json;
    expect(e.documents.map((x: Json) => [x.id, x.fichier, x.telecharger])).toEqual(ids.map((id) => [id, undefined, `/documents/${id}`]));
    const f = await SELF.fetch(`https://clone.megga.ai${e.documents[1].telecharger}`, { headers: { authorization: `Bearer ${jeton}` } });
    expect(f.status).toBe(200);
    expect(Object.fromEntries(["content-type", "content-disposition", "cache-control", "x-content-type-options", "content-security-policy"].map((k) => [k, f.headers.get(k)]))).toEqual({
      "content-type": "image/png",
      "content-disposition": "attachment; filename*=UTF-8''image-2.png",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    });
    // Trois morceaux (plus de 2 Mio), lus un à un.
    const lecteur = f.body!.getReader();
    const recus: Uint8Array[] = [];
    for (let x = await lecteur.read(); !x.done; x = await lecteur.read()) recus.push(x.value);
    const tout = new Uint8Array(recus.reduce((s, x) => s + x.length, 0));
    recus.reduce((i, x) => (tout.set(x, i), i + x.length), 0);
    expect(tout).toEqual(png(2));
  });

  it("le nom du fichier téléchargé encode aussi ' ( ) * (RFC 8187)", async () => {
    const { jeton } = await titulaire("documents-disposition@exemple.fr");
    const r = await deposer(jeton, 2, "L'été (v2)*.txt", "text/plain", enc.encode("Bonjour."));
    expect(r.corps.nom).toBe("L'été (v2)*.txt");
    const f = await SELF.fetch(`https://clone.megga.ai/documents/${r.corps.id}`, { headers: { authorization: `Bearer ${jeton}` } });
    expect(f.headers.get("content-disposition")).toBe("attachment; filename*=UTF-8''L%27%C3%A9t%C3%A9%20%28v2%29%2A.txt");
  });

  it("un PDF bombe (un flux deflate de zéros qui gonfle à 80 Mio) est refusé avant PDF.js ; l'instance répond encore", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-pdf-bombe@exemple.fr");
    const zeros = await zlibZeros(80);
    expect(zeros.length).toBeLessThan(100 * 1024);
    const bombePdf = pdfFlux("/Filter /FlateDecode", zeros);
    expect(await deposer(jeton, 2, "bombe.pdf", PDF, bombePdf)).toEqual({ statut: 400, corps: { erreur: "fichier illisible", champ: "fichier" } });
    expect(() => verifierPdf(bombePdf)).toThrow("bombe");
    expect(await compteur(t, "documents_bombes")).toBe(1);
    // Le filtre écrit autrement (#xx, abrégé, dans un tableau) : le même flux, compté quand même.
    expect(() => verifierPdf(pdfFlux("/F#69lter [/Fl]", zeros))).toThrow("bombe");
    expect(() => verifierPdf(pdfFlux("/Filter /Foo", zeros))).toThrow("bombe");
    // L'instance est debout : un vrai PDF passe tout de suite après.
    expect((await deposer(jeton, 2, "Contrat.pdf", PDF, contrat())).statut).toBe(201);
  });

  it("un PDF à flux compressé (FlateDecode) se lit ; LZW, RunLength, chiffré, deux filtres à la suite ou un filtre par renvoi : refusés", async () => {
    const { jeton, titulaire: t } = await titulaire("documents-pdf-filtres@exemple.fr");
    const texte = enc.encode(`BT /F1 12 Tf 72 720 Td (Le fournisseur ${SIEN} livre chaque lundi.) Tj ET`);
    const comprimeUneFois = await zlib(texte);
    const comprime = pdfFlux("/Filter /FlateDecode", comprimeUneFois);
    expect(await textePdf(comprime)).toContain(`Le fournisseur ${SIEN} livre chaque lundi.`);
    expect((await deposer(jeton, 2, "Comprime.pdf", PDF, comprime)).statut).toBe(201);
    const refuse = { statut: 400, corps: { erreur: "fichier illisible", champ: "fichier" } };
    expect(await deposer(jeton, 2, "lzw.pdf", PDF, pdfFlux("/Filter /LZWDecode", texte))).toEqual(refuse);
    expect(await deposer(jeton, 2, "lzw2.pdf", PDF, pdfFlux("/Filter /#4CZW", texte))).toEqual(refuse);
    expect(await deposer(jeton, 2, "rl.pdf", PDF, pdfFlux("/Filter [/RL]", texte))).toEqual(refuse);
    expect(await deposer(jeton, 2, "chaine.pdf", PDF, pdfFlux("/Filter [/FlateDecode /FlateDecode]", await zlib(await zlib(texte))))).toEqual(refuse);
    expect(await deposer(jeton, 2, "a85.pdf", PDF, pdfFlux("/Filter [/ASCII85Decode /FlateDecode]", texte))).toEqual(refuse);
    expect(await deposer(jeton, 2, "renvoi.pdf", PDF, pdfFlux("/Filter 9 0 R", texte))).toEqual(refuse);
    expect(await deposer(jeton, 2, "chiffre.pdf", PDF, pdfFlux("/Encrypt 9 0 R", texte))).toEqual(refuse);
    // Un flux zlib dans un flux zlib, même sans le dire : refusé.
    expect(() => verifierPdf(pdfFlux("/Filter /FlateDecode", comprimeUneFois))).not.toThrow();
    const deuxFois = pdfFlux("/Filter /FlateDecode", await zlib(comprimeUneFois));
    expect(() => verifierPdf(deuxFois)).toThrow("bombe");
    // Une image (DCT) n'est ni comptée ni refusée.
    expect(() => verifierPdf(pdfFlux("/Subtype /Image /Filter /DCTDecode", new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])))).not.toThrow();
    expect(await compteur(t, "documents_illisibles")).toBe(5);
    expect(await compteur(t, "documents_bombes")).toBe(2);
  });

  it("le texte d'une page s'arrête à sa borne, même si la page en a bien plus", async () => {
    // 1 200 lignes de 1 000 caractères, en très petit pour tenir sur la page (PDF.js ne lit pas le texte hors de la page).
    const lignes = Array.from({ length: 1200 }, (_, i) => `(${`Ligne ${i} `.padEnd(1000, "x")}) Tj T*`);
    const t = await textePdf(pdfFlux("", enc.encode(`BT /F1 0.05 Tf 10 780 Td 0.06 TL\n${lignes.join("\n")}\nET`)));
    expect(t.length).toBe(BORNES_DOCUMENTS.texte);
    expect(t).toContain("Ligne 990 ");
    expect(t).not.toContain("Ligne 1000 ");
  });

  it("un docx dont un seul <w:t> fait 8 Mio : seuls les octets qui peuvent encore entrer sont décodés", async () => {
    // Des lettres tirées au hasard : un XML peu compressible, sous le taux d'une bombe.
    const corps = new Uint8Array(8 * 1024 * 1024);
    for (let i = 0; i < corps.length; i += 65_536) crypto.getRandomValues(corps.subarray(i, i + 65_536));
    for (let i = 0; i < corps.length; i++) corps[i] = 97 + (corps[i] % 26);
    const xml = new Uint8Array([...enc.encode("<w:p><w:r><w:t>"), ...corps, ...enc.encode("</w:t></w:r></w:p>")]);
    const z = (await zip([{ nom: "word/document.xml", octets: xml }])) as Uint8Array<ArrayBuffer>;
    const decode = TextDecoder.prototype.decode;
    let plusGrand = 0;
    TextDecoder.prototype.decode = function (this: TextDecoder, ...a: Parameters<TextDecoder["decode"]>) {
      plusGrand = Math.max(plusGrand, a[0]?.byteLength ?? 0);
      return decode.apply(this, a);
    };
    try {
      expect((await texteDocx(z)).length).toBe(BORNES_DOCUMENTS.texte);
    } finally {
      TextDecoder.prototype.decode = decode;
    }
    expect(plusGrand).toBeLessThanOrEqual(4 * BORNES_DOCUMENTS.texte);
  });

  it("le clone confie une recherche à l'agent 2 : supprimer le document, ou l'agent, vide aussi le fil de la tâche du clone", async () => {
    for (const geste of ["document", "agent"] as const) {
      const { jeton, titulaire: t } = await titulaire(`documents-confie-${geste}@exemple.fr`);
      const d = (await deposer(jeton, 2, "Contrat.pdf", PDF, contrat())).corps as Json;
      const c = (await appel("/messages", jeton, { texte: suite([["confier", { agent: 2, demande: suite([chercherDocs("contrat fournisseur")]) }], ENVOI]) })).corps as Json;
      expect(c.actions).toEqual([{ outil: CHERCHER_DOCUMENTS, decision: "lu", agent: 2 }, PROPOSE]);
      const [clone] = (await lignes(t, "SELECT id FROM taches WHERE agent IS NULL OR agent = 1")) as { id: string }[];
      const [sienne] = (await lignes(t, "SELECT id FROM taches WHERE agent = 2")) as { id: string }[];
      expect(await lignes(t, "SELECT tache, document, agent FROM documents_lus ORDER BY tache = ?", sienne.id)).toEqual([
        { tache: clone.id, document: d.id, agent: 2 },
        { tache: sienne.id, document: d.id, agent: 2 },
      ]);
      const fil = async (id: string) => ((await lignes(t, "SELECT fil_c IS NOT NULL AS garde FROM taches WHERE id = ?", id))[0] as { garde: number }).garde;
      expect(await fil(clone.id)).toBe(1);
      // La carte de la tâche confiée (confiee.ts) porte la réponse de l'agent, et donc ses extraits : elle part avec le reste.
      const cartes = async () => ((await appel("/conversation", jeton)).corps as Json[]).filter((x) => x.canal === "app").at(-1)!.cartes?.map((x: Json) => x.genre);
      expect(await cartes()).toEqual(["confiee"]);
      // Toutes les cartes confiées de la demande partent, celle d'un autre agent aussi ; celle d'une demande qui n'a rien lu reste.
      await dans(t, async (m) => m.sql("UPDATE echanges SET cartes = json_insert(cartes, '$[#]', json_set(json_extract(cartes, '$[0]'), '$.agent', 3)) WHERE tache = ? AND cartes IS NOT NULL", clone.id));
      expect(await cartes()).toEqual(["confiee", "confiee"]);
      await dans(t, async (m) => m.sql("INSERT INTO echanges (auteur, canal, texte_c, fil, le, cartes, agent, tache) SELECT auteur, canal, texte_c, 0, le, json_array(json_extract(cartes, '$[1]')), 1, 'sans-lien' FROM echanges WHERE tache = ? AND cartes IS NOT NULL", clone.id));
      // Des cartes illisibles ne font pas échouer la suppression : celles de la demande partent, les autres ne sont pas touchées.
      for (const tache of [clone.id, "ailleurs"])
        await dans(t, async (m) => m.sql("INSERT INTO echanges (auteur, canal, texte_c, fil, le, cartes, agent, tache) SELECT auteur, 'accueil', texte_c, 0, le, '[{\"genre\":\"confiee\",', 1, ? FROM echanges WHERE tache = 'sans-lien'", tache));
      if (geste === "document") expect((await appel(`/documents/${d.id}`, jeton, undefined, "DELETE")).statut).toBe(200);
      else expect((await appel("/agents/2", jeton, undefined, "DELETE")).statut).toBe(200);
      expect(await lignes(t, "SELECT tache, cartes FROM echanges WHERE auteur = 'clone' AND canal = 'accueil' AND tache IS NOT NULL ORDER BY id")).toEqual([
        { tache: clone.id, cartes: null },
        { tache: "ailleurs", cartes: '[{"genre":"confiee",' },
      ]);
      expect(await fil(clone.id)).toBe(0);
      expect(await lignes(t, "SELECT tache, json_array_length(cartes) AS n FROM echanges WHERE auteur = 'clone' AND canal = 'app' ORDER BY id")).toEqual([{ tache: clone.id, n: null }, { tache: "sans-lien", n: 1 }]);
      expect(await lignes(t, "SELECT COUNT(*) AS n FROM documents_lus")).toEqual([{ n: 0 }]);
    }
  });

  it("au plus deux dépôts à la fois par titulaire dans la porte : le troisième 429, puis la place revient", async () => {
    const { jeton } = await titulaire("documents-simultanes@exemple.fr");
    const ouverts: ReadableStreamDefaultController<Uint8Array>[] = [];
    const flux = () => new ReadableStream<Uint8Array>({ start: (c) => void ouverts.push(c) });
    const premiers = [deposer(jeton, 2, "a.txt", "text/plain", flux()), deposer(jeton, 2, "b.txt", "text/plain", flux())];
    await new Promise((r) => setTimeout(r, 300));
    expect(await deposer(jeton, 2, "c.txt", "text/plain", enc.encode("Bonjour."))).toEqual({ statut: 429, corps: { erreur: "trop de messages : réessayez dans une minute" } });
    for (const c of ouverts) {
      c.enqueue(enc.encode("Bonjour."));
      c.close();
    }
    expect((await Promise.all(premiers)).map((x) => x.statut)).toEqual([201, 201]);
    expect((await deposer(jeton, 2, "d.txt", "text/plain", enc.encode("Bonjour."))).statut).toBe(201);
  });
});
