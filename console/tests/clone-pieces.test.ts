import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as ecrireAgent } from "@/app/api/clone/agents/[id]/messages/route";
import { GET as lireConversation } from "@/app/api/clone/conversation/route";
import { GET as lireDocument } from "@/app/api/clone/documents/[id]/route";
import { CORPS_MAX, EN_TETE_MAX, ENVOIS_EN_VOL, ENVOIS_SIMULTANES, PARTIES_MAX, SILENCE_MAX_MS } from "@/app/api/clone/messages/envoi";
import { POST as ecrire } from "@/app/api/clone/messages/route";
import { oublierSessions } from "@/lib/clone";
import { ACCEPTE, BORNES_PIECES, CODES_PIECES, codesDuPlateau, estPhoto, extensionDe, idDocument, metaDe, nomPiece, piecesDe, statutDuRefus, texteDuRefus, typeLu, verifierPiece, verifierPieces } from "@/lib/clone-pieces";
import { direSessionExpiree, EVENEMENT_SESSION_EXPIREE } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { RESTE_MAX } from "../amorce/interne.mjs";
import { BORNES_PIECES as BORNES_DU_MOTEUR, ERREURS_PIECES } from "../../clone/commun/pieces";

// Les pièces jointes d'un message (lot H) : ce que la console borne avant d'envoyer, ce qu'elle remet au clone (le formulaire
// tel quel, sans rien en garder), les refus de la porte qu'elle traduit, et les pièces relues dans la conversation. La porte est
// simulée ; la garde du compte est la vraie (lib/clone-session.ts), sur une session simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/auth", () => ({
  sessionDe: async () => (etat.titulaire ? { user: { id: "u1" }, session: {} } : null),
  facteursDe: async () => ({}),
}));
vi.mock("@/lib/base", () => ({ pret: async () => ({}) }));
vi.mock("@/lib/clone", async (original) => ({
  ...(await original<typeof import("@/lib/clone")>()),
  cloneDe: async () => (etat.titulaire ? { titulaire: etat.titulaire, zone: "europe" } : undefined),
  facteurExige: async () => false,
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));

/** Ce que la porte a reçu : le chemin, le type annoncé, et le corps relu (JSON, ou le formulaire champ par champ). */
type Recu = {
  chemin: string;
  type: string | null;
  json?: unknown;
  texte?: unknown;
  pieces?: { nom: string; type: string; taille: number; octets: string }[];
  autres?: string[];
};
const porte = { appels: [] as Recu[], statut: 200, reponse: {} as unknown, refus401: 0, document: null as (() => Response) | null, retenue: null as Promise<void> | null };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = { reponse: "Bien reçu." };
  porte.refus401 = 0;
  porte.document = null;
  porte.retenue = null;
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      const entetes = new Headers(init.headers);
      const recu: Recu = { chemin: `${u.pathname}${u.search}`, type: entetes.get("content-type") };
      if (init.body instanceof FormData) {
        const f = init.body;
        recu.texte = f.get("texte");
        recu.pieces = await Promise.all(
          f.getAll("pieces").map(async (p) => {
            const x = p as File;
            return { nom: x.name, type: x.type, taille: x.size, octets: x.size <= 64 ? await x.text() : "" };
          }),
        );
        recu.autres = [...f.keys()].filter((k) => k !== "texte" && k !== "pieces");
      } else if (init.body !== undefined) recu.json = JSON.parse(String(init.body));
      porte.appels.push(recu);
      if (porte.retenue) await porte.retenue;
      if (porte.refus401 > 0) {
        porte.refus401--;
        return Response.json({ erreur: "session" }, { status: 401 });
      }
      if (porte.document && u.pathname.startsWith("/documents/")) return porte.document();
      return Response.json(porte.reponse, { status: porte.statut });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const fichier = (nom: string, contenu: string | Uint8Array, type = "") => new File([contenu as BlobPart], nom, { type });
const octets = (n: number) => new Uint8Array(n).fill(97);
const MO = 1024 * 1024;
/** Le refus d'une pièce trop lourde, tel que l'écran le lit : la borne en Mo. */
const tropLourde = () => TC.pieces.tropLourde(BORNES_PIECES.piece / MO);

/** Un formulaire comme l'écran l'envoie : le texte, puis une pièce par champ « pieces ». */
function formulaire(texte: string | null, pieces: File[], extra?: (f: FormData) => void): FormData {
  const f = new FormData();
  if (texte !== null) f.set("texte", texte);
  for (const p of pieces) f.append("pieces", p);
  extra?.(f);
  return f;
}

const multipart = (chemin: string, f: FormData, origine = "https://app.megga.ai") =>
  new Request(`https://app.megga.ai${chemin}`, { method: "POST", headers: { origin: origine, "x-megga-compte": "u1" }, body: f });
const json = (chemin: string, corps: unknown, origine = "https://app.megga.ai") =>
  new Request(`https://app.megga.ai${chemin}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: origine, "x-megga-compte": "u1" },
    body: JSON.stringify(corps),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
/** La plus longue chaîne donnée à `replace` pendant `f`. */
async function plusLongue(f: () => unknown): Promise<number> {
  const espion = vi.spyOn(String.prototype, "replace");
  try {
    await f();
    return Math.max(0, ...espion.mock.contexts.map((t) => String(t).length));
  } finally {
    espion.mockRestore();
  }
}
const versLaPorte = () => porte.appels.filter((a) => a.chemin !== "/interne/session");
type Refus = { erreur: string; code?: string; piece?: number };

describe("les pièces, relues avant l'envoi", () => {
  it("accepte pdf, docx, txt, md, csv, png, jpeg, webp, sous le type que reçoit le moteur ; l'extension décide quand le navigateur ne sait pas", () => {
    const cas: [string, string, string][] = [
      ["devis.pdf", "application/pdf", "application/pdf"],
      ["devis.PDF", "application/x-pdf", "application/pdf"],
      ["lettre.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
      ["notes.txt", "text/plain", "text/plain"],
      ["notes.md", "", "text/markdown"],
      ["notes.md", "text/plain", "text/markdown"],
      ["notes.md", "application/octet-stream", "text/markdown"],
      ["ventes.csv", "application/vnd.ms-excel", "text/csv"],
      ["ventes.csv", "text/csv; charset=utf-8", "text/csv"],
      ["logo.png", "image/png", "image/png"],
      ["photo.JPG", "image/jpeg", "image/jpeg"],
      ["photo.jpeg", "", "image/jpeg"],
      ["chantier.webp", "image/webp", "image/webp"],
    ];
    for (const [nom, type, attendu] of cas) expect(verifierPiece({ nom, taille: 10, type }), `${nom} ${type}`).toEqual({ piece: { nom, taille: 10, type: attendu } });
  });

  it("refuse une pièce trop lourde, une image d'un autre format, un autre type, un type qui ne va pas avec l'extension, un nom vide, un fichier vide", () => {
    expect(verifierPiece({ nom: "gros.pdf", taille: BORNES_PIECES.piece + 1, type: "application/pdf" })).toEqual({ code: CODES_PIECES.tropLourde });
    expect(verifierPiece({ nom: "juste.pdf", taille: BORNES_PIECES.piece, type: "application/pdf" })).toHaveProperty("piece");
    expect(verifierPiece({ nom: "photo", taille: 10, type: "image/jpeg" })).toEqual({ code: CODES_PIECES.type });
    expect(verifierPiece({ nom: "photo.HEIC", taille: 10, type: "" })).toEqual({ code: CODES_PIECES.type });
    expect(verifierPiece({ nom: "anime.gif", taille: 10, type: "image/gif" })).toEqual({ code: CODES_PIECES.type });
    expect(verifierPiece({ nom: "photo.png", taille: 10, type: "image/jpeg" })).toEqual({ code: CODES_PIECES.type });
    expect(verifierPiece({ nom: "outil.exe", taille: 10, type: "application/x-msdownload" })).toEqual({ code: CODES_PIECES.type });
    expect(verifierPiece({ nom: "page.pdf", taille: 10, type: "text/html" })).toEqual({ code: CODES_PIECES.type });
    expect(verifierPiece({ nom: "sans-extension", taille: 10, type: "text/plain" })).toEqual({ code: CODES_PIECES.type });
    expect(verifierPiece({ nom: "   ", taille: 10, type: "text/plain" })).toEqual({ code: CODES_PIECES.nom });
    expect(verifierPiece({ nom: "vide.txt", taille: 0, type: "text/plain" })).toEqual({ code: CODES_PIECES.vide });
  });

  it("borne le nombre et le total, avec le rang de la pièce en cause", () => {
    const p = (taille: number) => ({ nom: "a.txt", taille, type: "text/plain" });
    expect(verifierPieces(Array.from({ length: BORNES_PIECES.nombre + 1 }, () => p(1)))).toEqual({ code: CODES_PIECES.nombre });
    const reste = BORNES_PIECES.total - 2 * BORNES_PIECES.piece;
    expect(verifierPieces([p(BORNES_PIECES.piece), p(BORNES_PIECES.piece), p(reste + 1)])).toEqual({ code: CODES_PIECES.total, piece: 2 });
    expect("pieces" in verifierPieces([p(BORNES_PIECES.piece), p(BORNES_PIECES.piece), p(reste)])).toBe(true);
    expect(verifierPieces([p(1), { nom: "b.gif", taille: 1, type: "image/gif" }])).toEqual({ code: CODES_PIECES.type, piece: 1 });
    expect(verifierPieces([p(1), p(2)])).toEqual({ pieces: [{ nom: "a.txt", taille: 1, type: "text/plain" }, { nom: "a.txt", taille: 2, type: "text/plain" }] });
  });

  it("le plateau : chaque refus à sa pièce, le nombre et le total recalculés quand une pièce s'en va", () => {
    const l = [
      { taille: BORNES_PIECES.piece, code: null },
      { taille: 1, code: CODES_PIECES.type },
      { taille: BORNES_PIECES.piece, code: null },
      { taille: BORNES_PIECES.piece, code: null },
    ];
    expect(codesDuPlateau(l)).toEqual([null, CODES_PIECES.type, null, CODES_PIECES.total]);
    expect(codesDuPlateau(l.filter((_, i) => i !== 0))).toEqual([CODES_PIECES.type, null, null]);
    expect(codesDuPlateau(Array.from({ length: 6 }, () => ({ taille: 1, code: null }))).at(-1)).toBe(CODES_PIECES.nombre);
  });

  it("les bornes, les codes et leurs statuts sont ceux du moteur (clone/commun/pieces.ts), son « corps_invalide » à part", () => {
    // Une pièce : 10 Mo, comme la toile et un document du moteur (src/titulaire/documents.ts, BORNES_DOCUMENTS.fichier).
    expect([BORNES_PIECES.piece, BORNES_PIECES.total, BORNES_PIECES.nombre]).toEqual([10 * MO, BORNES_DU_MOTEUR.total, BORNES_DU_MOTEUR.nombre]);
    const codes = Object.keys(ERREURS_PIECES).filter((c) => c !== "corps_invalide");
    expect([...Object.values(CODES_PIECES)].sort()).toEqual(codes.sort());
    for (const c of Object.values(CODES_PIECES)) expect(statutDuRefus(c), c).toBe(ERREURS_PIECES[c]);
  });

  it("un nom propre, d'une ligne, raccourci en gardant son extension", () => {
    expect(nomPiece("  Devis\u0000 \n2026​.pdf ")).toBe("Devis 2026 .pdf");
    const long = nomPiece(`${"a".repeat(300)}.pdf`)!;
    expect([...long].length).toBe(BORNES_PIECES.nom);
    expect(long.endsWith(".pdf")).toBe(true);
    expect(nomPiece("\u0000​")).toBeNull();
    expect(nomPiece(42)).toBeNull();
  });

  it("un nom trop long est coupé avant le nettoyage : son début et son extension restent ceux d'avant", () => {
    // Le nom tel qu'il se lisait : composé en entier, puis nettoyé et raccourci.
    const avant = (v: string): string | null => {
      const n = v.normalize("NFC").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim();
      if (!n) return null;
      const lettres = [...n];
      if (lettres.length <= BORNES_PIECES.nom) return n;
      const ext = extensionDe(n);
      const suite = ext && ext.length < 10 ? `.${ext}` : "";
      return lettres.slice(0, BORNES_PIECES.nom - suite.length).join("").trimEnd() + suite;
    };
    const recus = (nom: string) => {
      const espion = vi.spyOn(String.prototype, "normalize");
      try {
        nomPiece(nom);
        return espion.mock.contexts.map((t) => String(t).length);
      } finally {
        espion.mockRestore();
      }
    };
    const bout = 8 * BORNES_PIECES.nom;
    for (const nom of [`${"a".repeat(5000)}.pdf`, "a".repeat(5000), `a.${"b".repeat(5000)}`]) expect(Math.max(...recus(nom)), nom.slice(0, 5)).toBeLessThanOrEqual(bout);
    // Des blancs et des invisibles resserrés avant lui : ils ne comptent pas.
    expect(Math.max(...recus(`Devis${" \u200b\n".repeat(5000)}2026.pdf`))).toBeLessThanOrEqual(bout);
    expect(nomPiece(`${" \n".repeat(5000)}Devis${" \u200b\n".repeat(5000)}2026.pdf`)).toBe("Devis 2026.pdf");

    // Des lettres décomposées en quatre points de code, des émojis : à la borne, puis au-delà.
    const quatre = "\u1fa7".normalize("NFD");
    expect([...quatre]).toHaveLength(4);
    expect(nomPiece(quatre.repeat(BORNES_PIECES.nom))).toBe("\u1fa7".repeat(BORNES_PIECES.nom));
    expect(nomPiece("\u{1f33f}".repeat(BORNES_PIECES.nom))).toBe("\u{1f33f}".repeat(BORNES_PIECES.nom));
    const debuts = ["", "a", "Devis ", "e\u0301", quatre, "\u{1f33f}", "\u1112\u1161\u11ab"];
    const fins = ["", ".pdf", ".PDF", ".pd\u200bf", ".e\u0301te\u0301", ".\u0130\u0130\u0130\u0130", ".neufsigne", ".dixsignesx", ` .${"x".repeat(1598)}`, `.${"x".repeat(1599)}`, `.${"x".repeat(1600)}`, `.${"x".repeat(5000)}`, `.${quatre.repeat(9)}`, `.${quatre.repeat(10)}`, ".", ".pdf.", " ."];
    for (const d of debuts)
      for (const fin of fins)
        for (const n of [1, 199, 200, 201, 800, 801, 1601]) expect(nomPiece(d.repeat(n) + fin), JSON.stringify([d, n, fin.slice(0, 12)])).toBe(avant(d.repeat(n) + fin));

    // Des textes tirés au hasard, courts et longs.
    const SIGNES = ["a", "E", "e\u0301", " \u0301", "\u200b\u0301", ".\u0301", "o\u0302\u0323", quatre, "\u212b", "\u1112\u1161\u11ab", "\u{1f33f}", "\ud83c", " ", "\u2000", "\u200b", "\n", "\u0000", ".", ".p", "\u0130"];
    let graine = 20261223;
    const tirer = (n: number) => (graine = (graine * 48271) % 2147483647) % n;
    for (let i = 0; i < 300; i++) {
      const nom = Array.from({ length: tirer(2400) }, () => SIGNES[tirer(SIGNES.length)]).join("") + fins[tirer(fins.length)];
      expect(nomPiece(nom), JSON.stringify(nom)).toBe(avant(nom));
    }
  });

  it("un nom et un type sont bornés dès leur réception : un long nom n'est lu que par ses deux bouts", async () => {
    const long = `Devis ${"a".repeat(200_000)}.pdf`;
    expect(await plusLongue(() => nomPiece(long))).toBeLessThanOrEqual(64 * 1024);
    expect(nomPiece(long)).toBe(`Devis ${"a".repeat(BORNES_PIECES.nom - 10)}.pdf`);
    // Jusqu'à 64 Ko, tout est lu, blancs compris.
    const rempli = (n: number) => `Devis${" ".repeat(n - 13)}2026.pdf`.slice(0, n);
    expect(nomPiece(rempli(64 * 1024))).toBe("Devis 2026.pdf");

    const espion = vi.spyOn(String.prototype, "split");
    const v = verifierPiece({ nom: "a.pdf", taille: 1, type: `application/pdf${";".repeat(1000)}` });
    const morceaux = espion.mock.results.map((x) => (x.value as string[]).length);
    espion.mockRestore();
    expect(v).toEqual({ piece: { nom: "a.pdf", taille: 1, type: "application/pdf" } });
    expect(Math.max(...morceaux)).toBe(1);
  });

  it("les textes de l'écran viennent de TC ; le filtre du choix de fichier n'admet que les types acceptés", () => {
    expect(texteDuRefus(CODES_PIECES.tropLourde)).toBe(tropLourde());
    expect(texteDuRefus(CODES_PIECES.type)).toBe(TC.pieces.typeRefuse);
    for (const c of [CODES_PIECES.illisible, CODES_PIECES.sansTexte, CODES_PIECES.imageIllisible, CODES_PIECES.vide]) expect(texteDuRefus(c)).toBe(TC.pieces.illisible);
    for (const c of [CODES_PIECES.documentsAgent, CODES_PIECES.documentsCompte]) expect(texteDuRefus(c)).toBe(TC.pieces.documentsPleins);
    expect(texteDuRefus(CODES_PIECES.plafond)).toBe(TC.limiteDuJour);
    expect(texteDuRefus(CODES_PIECES.indisponible)).toBe(TC.erreurGenerale);
    expect(metaDe({ nom: "devis.pdf", taille: 180 * 1024 })).toBe(TC.pieces.meta("PDF", "180 Ko"));
    expect(metaDe({ nom: "ventes.csv", taille: Math.round(2.4 * MO) })).toBe(TC.pieces.meta("XLS", "2,4 Mo"));
    expect(metaDe({ nom: "notes.md", taille: 12 })).toBe(TC.pieces.meta("MD", "12 o"));
    expect(metaDe({ nom: "logo.png", taille: 128 * 1024 })).toBe(TC.pieces.meta("PNG", "128 Ko"));
    expect(metaDe({ nom: "chantier.webp", taille: 2048 })).toBe(TC.pieces.meta("JPG", "2 Ko"));
    // Une photo (la toile, typeDoc : JPG ou PNG) remplit sa vignette ; un document, non.
    expect(["a.png", "a.jpg", "a.jpeg", "a.webp", "a.pdf", "a.csv"].map(estPhoto)).toEqual([true, true, true, true, false, false]);
    expect(ACCEPTE.split(",").sort()).toEqual(
      [
        ...[".pdf", ".docx", ".txt", ".md", ".csv", ".png", ".jpg", ".jpeg", ".webp"],
        ...["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain", "text/markdown", "text/csv"],
        ...["image/png", "image/jpeg", "image/webp"],
      ].sort(),
    );
  });
});

describe("un message avec ses pièces, au clone", () => {
  it("remet le formulaire au clone, au nom du titulaire : le texte, les pièces avec leurs octets, leur nom et leur type", async () => {
    const r = await ecrire(multipart("/api/clone/messages", formulaire(" Voici le devis ", [fichier("devis.pdf", "%PDF-1.7 essai", "application/pdf"), fichier("notes.md", "# Titre")])));
    expect([r.status, await r.json()]).toEqual([200, { reponse: "Bien reçu." }]);
    const [a] = versLaPorte();
    expect(a.chemin).toBe("/messages");
    // fetch écrit le type avec sa frontière : jamais du JSON.
    expect(a.type ?? "").not.toContain("json");
    expect(a.texte).toBe("Voici le devis");
    expect(a.pieces).toEqual([
      { nom: "devis.pdf", type: "application/pdf", taille: 14, octets: "%PDF-1.7 essai" },
      { nom: "notes.md", type: "text/markdown", taille: 7, octets: "# Titre" },
    ]);
    expect(a.autres).toEqual([]);
  });

  it("des pièces seules partent avec un texte vide ; un champ inconnu ne part pas ; la session redemandée renvoie le même formulaire", async () => {
    porte.refus401 = 1;
    const f = formulaire(null, [fichier("ventes.csv", "a;b\n1;2", "text/csv")], (x) => x.set("titulaire", "t_autre"));
    const r = await ecrire(multipart("/api/clone/messages", f));
    expect(r.status).toBe(200);
    const l = versLaPorte();
    expect(l).toHaveLength(2);
    for (const a of l) {
      expect(a.texte).toBe("");
      expect(a.pieces).toEqual([{ nom: "ventes.csv", type: "text/csv", taille: 7, octets: "a;b\n1;2" }]);
      expect(a.autres).toEqual([]);
    }
  });

  it("un formulaire sans pièce part comme un message en JSON ; sans texte ni pièce, ou mal formé, il est refusé", async () => {
    expect((await ecrire(multipart("/api/clone/messages", formulaire("Bonjour", [])))).status).toBe(200);
    expect(versLaPorte().at(-1)).toMatchObject({ chemin: "/messages", json: { texte: "Bonjour" } });
    porte.appels.length = 0;
    for (const f of [
      formulaire("   ", []),
      formulaire(null, []),
      formulaire("x".repeat(BORNES_PIECES.texte + 1), [fichier("a.txt", "a", "text/plain")]),
      formulaire("Deux", [fichier("a.txt", "a", "text/plain")], (x) => x.append("texte", "fois")),
      formulaire("Texte", [], (x) => x.append("pieces", "pas un fichier")),
    ]) {
      const r = await ecrire(multipart("/api/clone/messages", f));
      expect([r.status, ((await r.json()) as Refus).erreur]).toEqual([400, TC.erreurChamps]);
    }
    expect(versLaPorte()).toEqual([]);
  });

  it("le texte est borné dès sa réception ; à sa borne, ses fins de ligne et ses blancs ne comptent pas plus qu'avant", async () => {
    const max = BORNES_PIECES.texte;
    const trop = multipart("/api/clone/messages", formulaire("x".repeat(200_000), []));
    let r: Response | undefined;
    expect(await plusLongue(async () => (r = await ecrire(trop)))).toBeLessThanOrEqual(2 * max);
    expect([r!.status, ((await r!.json()) as Refus).erreur]).toEqual([400, TC.erreurChamps]);
    expect(versLaPorte()).toEqual([]);

    // Une saisie de `max` signes, presque toute en sauts de ligne : le formulaire les porte en CRLF, deux signes chacun.
    const saisie = (n: number) => `a${"\n".repeat(n - 2)}b`;
    expect((await ecrire(multipart("/api/clone/messages", formulaire(`${" \r\n".repeat(20_000)}${saisie(max)}${"\n ".repeat(20_000)}`, [])))).status).toBe(200);
    expect(versLaPorte().at(-1)).toMatchObject({ json: { texte: saisie(max) } });
    expect((await ecrire(multipart("/api/clone/messages", formulaire(saisie(max + 1), [])))).status).toBe(400);
  });

  it("une pièce trop lourde est refusée avant l'envoi : 413, son code et son rang ; rien ne part", async () => {
    const r = await ecrire(multipart("/api/clone/messages", formulaire("Le gros", [fichier("a.txt", "a", "text/plain"), fichier("gros.pdf", octets(BORNES_PIECES.piece + 1), "application/pdf")])));
    expect([r.status, await r.json()]).toEqual([413, { erreur: tropLourde(), code: CODES_PIECES.tropLourde, piece: 1 }]);
    expect(versLaPorte()).toEqual([]);
  });

  it("un type refusé, une image d'un autre format, un fichier vide, trop de pièces : refusés avant l'envoi, chacun son code", async () => {
    const cas: [File[], number, Refus][] = [
      [[fichier("outil.exe", "MZ", "application/x-msdownload")], 415, { erreur: TC.pieces.typeRefuse, code: CODES_PIECES.type, piece: 0 }],
      [[fichier("a.txt", "a", "text/plain"), fichier("anime.gif", "GIF8", "image/gif")], 415, { erreur: TC.pieces.typeRefuse, code: CODES_PIECES.type, piece: 1 }],
      [[fichier("vide.txt", "", "text/plain")], 400, { erreur: TC.pieces.illisible, code: CODES_PIECES.vide, piece: 0 }],
      [Array.from({ length: BORNES_PIECES.nombre + 1 }, (_, i) => fichier(`${i}.txt`, "a", "text/plain")), 400, { erreur: TC.pieces.tropDePieces, code: CODES_PIECES.nombre }],
    ];
    for (const [pieces, statut, corps] of cas) {
      const r = await ecrire(multipart("/api/clone/messages", formulaire("Avec pièces", pieces)));
      expect([r.status, await r.json()], corps.code).toEqual([statut, corps]);
    }
    expect(versLaPorte()).toEqual([]);
  });

  it("les pièces trop lourdes ensemble : refusées avant l'envoi, qu'elles tiennent dans le corps lu ou non", async () => {
    // Le total juste au-dessus de la borne : le corps est lu, la troisième pièce est en cause.
    const juste = formulaire("Trois", [
      fichier("a.txt", octets(BORNES_PIECES.piece), "text/plain"),
      fichier("b.txt", octets(BORNES_PIECES.piece), "text/plain"),
      fichier("c.txt", octets(BORNES_PIECES.total - 2 * BORNES_PIECES.piece + 1), "text/plain"),
    ]);
    const r = await ecrire(multipart("/api/clone/messages", juste));
    expect([r.status, await r.json()]).toEqual([413, { erreur: TC.pieces.tropLourdes, code: CODES_PIECES.total, piece: 2 }]);
    // Bien au-delà : la lecture s'arrête à la borne, sans rang.
    const loin = formulaire("Trois", [0, 1, 2].map((i) => fichier(`${i}.txt`, octets(BORNES_PIECES.piece), "text/plain")));
    const r2 = await ecrire(multipart("/api/clone/messages", loin));
    expect([r2.status, await r2.json()]).toEqual([413, { erreur: TC.pieces.tropLourdes, code: CODES_PIECES.total }]);
    expect(versLaPorte()).toEqual([]);
  });

  it("même origine et session, avant de lire le corps", async () => {
    const f = () => formulaire("Bonjour", [fichier("a.txt", "a", "text/plain")]);
    expect((await ecrire(multipart("/api/clone/messages", f(), "https://ailleurs.test"))).status).toBe(403);
    etat.titulaire = null;
    expect((await ecrire(multipart("/api/clone/messages", f()))).status).toBe(401);
    expect(versLaPorte()).toEqual([]);
  });

  it("les refus du moteur ({ erreur: <code>, champ: \"pieces\", rang }) : son code passe tel quel avec le rang, sinon le statut décide", async () => {
    const envoyer = async () => {
      const r = await ecrire(multipart("/api/clone/messages", formulaire("Pièces", [fichier("a.txt", "a", "text/plain"), fichier("b.pdf", "%PDF", "application/pdf")])));
      return [r.status, await r.json()];
    };
    porte.statut = 422;
    porte.reponse = { erreur: CODES_PIECES.sansTexte, champ: "pieces", rang: 1 };
    expect(await envoyer()).toEqual([422, { erreur: TC.pieces.illisible, code: CODES_PIECES.sansTexte, piece: 1 }]);
    porte.reponse = { erreur: CODES_PIECES.imageIllisible, champ: "pieces", rang: 1 };
    expect(await envoyer()).toEqual([422, { erreur: TC.pieces.illisible, code: CODES_PIECES.imageIllisible, piece: 1 }]);
    porte.statut = 415;
    porte.reponse = { erreur: CODES_PIECES.type, champ: "pieces", rang: 0 };
    expect(await envoyer()).toEqual([415, { erreur: TC.pieces.typeRefuse, code: CODES_PIECES.type, piece: 0 }]);
    // Un code que la console ne connaît pas : le statut décide.
    porte.reponse = { erreur: "code_inconnu", champ: "pieces", rang: 0 };
    expect(await envoyer()).toEqual([415, { erreur: TC.pieces.typeRefuse, code: CODES_PIECES.type, piece: 0 }]);
    porte.reponse = { erreur: "type" };
    expect(await envoyer()).toEqual([415, { erreur: TC.pieces.typeRefuse, code: CODES_PIECES.type }]);
    // Les documents pleins, le plafond du jour, le modèle de vision en panne : un refus du message, aucune pièce marquée.
    porte.statut = 413;
    for (const code of [CODES_PIECES.documentsAgent, CODES_PIECES.documentsCompte]) {
      porte.reponse = { erreur: code, champ: "pieces", rang: 0 };
      expect(await envoyer()).toEqual([413, { erreur: TC.pieces.documentsPleins, code }]);
    }
    porte.statut = 429;
    porte.reponse = { erreur: CODES_PIECES.plafond, champ: "pieces", rang: 1 };
    expect(await envoyer()).toEqual([429, { erreur: TC.limiteDuJour, code: CODES_PIECES.plafond }]);
    porte.statut = 503;
    porte.reponse = { erreur: CODES_PIECES.indisponible, champ: "pieces", rang: 1 };
    expect(await envoyer()).toEqual([503, { erreur: TC.erreurGenerale, code: CODES_PIECES.indisponible }]);
    porte.statut = 413;
    porte.reponse = { erreur: CODES_PIECES.total, champ: "pieces" };
    expect(await envoyer()).toEqual([413, { erreur: TC.pieces.tropLourdes, code: CODES_PIECES.total }]);
    porte.reponse = { erreur: "lourd", rang: 7 };
    expect(await envoyer()).toEqual([413, { erreur: tropLourde(), code: CODES_PIECES.tropLourde }]);
    porte.statut = 422;
    porte.reponse = { erreur: "inconnu", champ: "pieces", rang: 0 };
    expect(await envoyer()).toEqual([422, { erreur: TC.pieces.illisible, code: CODES_PIECES.illisible, piece: 0 }]);
    // Un corps que le moteur juge mal formé : un refus simple, comme un message refusé.
    porte.statut = 400;
    porte.reponse = { erreur: "corps_invalide", champ: "pieces" };
    expect(await envoyer()).toEqual([400, { erreur: TC.erreurGenerale }]);
    porte.statut = 429;
    porte.reponse = { erreur: "vite" };
    expect(await envoyer()).toEqual([429, { erreur: TC.erreurTropVite }]);
    porte.statut = 400;
    expect(await envoyer()).toEqual([400, { erreur: TC.erreurGenerale }]);
    porte.statut = 500;
    expect(await envoyer()).toEqual([503, { erreur: TC.erreurGenerale }]);
    // Sans pièce, un 413 du moteur n'est pas un refus de pièce.
    porte.statut = 413;
    const r = await ecrire(json("/api/clone/messages", { texte: "Bonjour" }));
    expect(r.status).toBe(503);
  });

  it("le message en JSON est inchangé : même corps à la porte, même réponse", async () => {
    porte.reponse = { reponse: "Bonjour.", attente: "credits", cartes: [{ genre: "connexion", service: "notion", nom: "Notion" }] };
    const r = await ecrire(json("/api/clone/messages", { texte: "  Bonjour  ", pieces: ["x"] }));
    expect([r.status, await r.json()]).toEqual([200, { reponse: "Bonjour.", cartes: [{ genre: "connexion", service: "notion", nom: "Notion" }], attente: "credits" }]);
    expect(versLaPorte()).toEqual([{ chemin: "/messages", type: "application/json", json: { texte: "Bonjour" } }]);
  });
});

describe("un formulaire borné avant son analyse", () => {
  const b = "frontiere-des-essais";
  /** Un corps multipart écrit à la main : `n` parties de texte, séparées par `fin` (CRLF, ou LF seul), envoyé en morceaux de `pas` octets. */
  const brut = (n: number, fin: string, pas?: number) => ecrit(`--${b}${fin}Content-Disposition: form-data; name="texte"${fin}${fin}a${fin}`.repeat(n) + `--${b}--${fin}`, pas);
  function ecrit(corps: string, pas = 1 << 16) {
    const octets = new TextEncoder().encode(corps);
    return enMorceaux(Array.from({ length: Math.ceil(octets.length / pas) }, (_, i) => octets.slice(i * pas, (i + 1) * pas)));
  }
  /** Le même envoi, découpé là où l'essai le veut. */
  function enMorceaux(morceaux: Uint8Array[]) {
    const flux = new ReadableStream<Uint8Array>({
      start(c) {
        for (const m of morceaux) c.enqueue(m);
        c.close();
      },
    });
    return new Request("https://app.megga.ai/api/clone/messages", {
      method: "POST",
      headers: { origin: "https://app.megga.ai", "x-megga-compte": "u1", "content-type": `multipart/form-data; boundary=${b}` },
      body: flux,
      duplex: "half",
    } as RequestInit);
  }

  afterEach(() => vi.restoreAllMocks());

  it("trop de parties : refusé avant l'analyse, les délimiteurs après CRLF comme après LF, même coupés entre deux morceaux", async () => {
    const analyse = vi.spyOn(Response.prototype, "formData");
    for (const [fin, pas] of [["\r\n", 1 << 16], ["\n", 1 << 16], ["\r\n", 3], ["\n", 5]] as const) {
      const r = await ecrire(brut(PARTIES_MAX + 1, fin, pas));
      expect([r.status, await r.json()], JSON.stringify([fin, pas])).toEqual([400, { erreur: TC.pieces.tropDePieces, code: CODES_PIECES.nombre }]);
    }
    expect(analyse).not.toHaveBeenCalled();
    expect(versLaPorte()).toEqual([]);
  });

  it("autant de parties que de pièces et le texte : le formulaire est analysé", async () => {
    const analyse = vi.spyOn(Response.prototype, "formData");
    // Autant de champs « texte » : lus, puis refusés pour le texte répété, pas pour leur nombre.
    const r = await ecrire(brut(PARTIES_MAX, "\r\n", 7));
    expect([r.status, await r.json()]).toEqual([400, { erreur: TC.erreurChamps }]);
    expect(analyse).toHaveBeenCalledTimes(1);
    expect(versLaPorte()).toEqual([]);
  });

  it("l'en-tête d'une partie est borné avant l'analyse, coupé ou non entre deux morceaux", async () => {
    const analyse = vi.spyOn(Response.prototype, "formData");
    const texte = `--${b}\r\nContent-Disposition: form-data; name="texte"\r\n\r\nBonjour\r\n`;
    const long = "a".repeat(EN_TETE_MAX);
    const enTetes = [
      `Content-Disposition: form-data; name="pieces"; filename="${long}.txt"\r\nContent-Type: text/plain`,
      `Content-Disposition: form-data; name="${long}"`,
      `Content-Disposition: form-data; name="autre"; ${long}=a`,
      `Content-Disposition: form-data; name="pieces"; filename="a.txt"\r\nContent-Type: text/plain;${long}`,
      `Content-Disposition: form-data; name="autre"${"\r\na:".repeat(EN_TETE_MAX / 4)}`,
    ];
    for (const [i, e] of enTetes.entries())
      for (const pas of [1 << 16, 4099]) {
        const r = await ecrire(ecrit(`${texte}--${b}\r\n${e}\r\n\r\na\r\n--${b}--\r\n`, pas));
        expect([r.status, await r.json()], `${i}, ${pas}`).toEqual([400, { erreur: TC.erreurChamps }]);
      }
    expect(analyse).not.toHaveBeenCalled();
    expect(versLaPorte()).toEqual([]);
  });

  it.each([
    ["sans fin", [`--${b}\r\nContent-Disposition: form-data; name="`, ""]],
    ["après un délimiteur coupé entre deux morceaux", [`--${b.slice(0, 4)}`, `${b.slice(4)}\r\nContent-Disposition: form-data; name="`]],
    ["coupé après deux tirets", [`--${b}\r\nContent-Disposition: form-data; name="a--b`, ""]],
  ])("l'en-tête d'une partie est borné avant l'analyse : %s", async (cas, [debut, suite]) => {
    const analyse = vi.spyOn(Response.prototype, "formData");
    const texte = `--${b}\r\nContent-Disposition: form-data; name="texte"\r\n\r\nBonjour\r\n`;
    const fin = cas === "sans fin" ? "" : `"\r\n\r\na\r\n--${b}--\r\n`;
    const morceaux = [texte + debut, `${suite}${"a".repeat(EN_TETE_MAX)}${fin}`];
    const r = await ecrire(enMorceaux(morceaux.map((m) => new TextEncoder().encode(m))));
    expect([r.status, await r.json()]).toEqual([400, { erreur: TC.erreurChamps }]);
    expect(analyse).not.toHaveBeenCalled();
    expect(versLaPorte()).toEqual([]);
  });

  it("le nombre d'en-têtes est borné avant l'analyse, où que soient les délimiteurs", async () => {
    const analyse = vi.spyOn(Response.prototype, "formData");
    const colles = (n: number) => `--${b}\r\n\r\na`.repeat(n);
    for (const pas of [1 << 16, 5]) {
      const r = await ecrire(ecrit(colles(PARTIES_MAX + 3), pas));
      expect([r.status, await r.json()], String(pas)).toEqual([400, { erreur: TC.erreurChamps }]);
    }
    expect(analyse).not.toHaveBeenCalled();
    // Sous la borne, l'analyse tranche, comme avant.
    const r = await ecrire(ecrit(colles(PARTIES_MAX + 2)));
    expect([r.status, await r.json()]).toEqual([400, { erreur: TC.erreurChamps }]);
    expect(analyse).toHaveBeenCalledTimes(1);
    expect(versLaPorte()).toEqual([]);
  });

  it("un en-tête sous sa borne ne change rien : un nom de 64 Ko, la frontière dans un nom, des octets après la fin", async () => {
    const envoi = (nom: string, suite = "") =>
      `--${b}\r\nContent-Disposition: form-data; name="pieces"; filename="${nom}"\r\nContent-Type: text/plain\r\n\r\nnote\r\n--${b}--\r\n${suite}`;
    const nom = `${"\u65e5".repeat(64 * 1024 - 4)}.txt`;
    for (const pas of [1 << 16, 7]) {
      expect((await ecrire(ecrit(envoi(nom), pas))).status).toBe(200);
      expect(versLaPorte().at(-1)!.pieces).toMatchObject([{ nom: `${"\u65e5".repeat(BORNES_PIECES.nom - 4)}.txt`, taille: 4 }]);
      expect((await ecrire(ecrit(envoi(`a--${b}.txt`, "\n".repeat(2 * EN_TETE_MAX)), pas))).status).toBe(200);
      expect(versLaPorte().at(-1)!.pieces).toMatchObject([{ nom: `a--${b}.txt`, taille: 4 }]);
    }
  });

  it("les délimiteurs sont comptés, quel que soit le contenu", async () => {
    const recherche = vi.spyOn(Uint8Array.prototype, "indexOf");
    const r = await ecrire(ecrit(`--${b}\r\nContent-Disposition: form-data; name="autre"\r\n\r\n${"\n".repeat(50_000)}\r\n--${b}--\r\n`));
    expect(recherche.mock.calls.length).toBeLessThan(100);
    expect([r.status, await r.json()]).toEqual([400, { erreur: TC.erreurChamps }]);
  });

  it("une pièce arrive au clone avec tous ses octets, quel que soit le découpage reçu", async () => {
    const contenu = Uint8Array.from({ length: 150_000 }, (_, i) => (i * 31 + (i >> 8)) % 251);
    const envoi = new Response(formulaire("Bonjour", [fichier("a.txt", contenu, "text/plain")]));
    const corps = new Uint8Array(await envoi.arrayBuffer());
    for (const pas of [7, 1 << 16, corps.length]) {
      const flux = new ReadableStream<Uint8Array>({
        start(c) {
          for (let i = 0; i < corps.length; i += pas) c.enqueue(corps.slice(i, i + pas));
          c.close();
        },
      });
      const entetes = { origin: "https://app.megga.ai", "x-megga-compte": "u1", "content-type": envoi.headers.get("content-type")! };
      expect((await ecrire(new Request("https://app.megga.ai/api/clone/messages", { method: "POST", headers: entetes, body: flux, duplex: "half" } as RequestInit))).status).toBe(200);
      const remis = (vi.mocked(fetch).mock.calls.at(-1)![1]!.body as FormData).get("pieces") as File;
      expect(Buffer.from(await remis.arrayBuffer()).equals(contenu), String(pas)).toBe(true);
    }
  });

  it("refusé, le plus gros envoi admis tient dans le reste que l'amorce lit encore", () => {
    expect(RESTE_MAX).toBeGreaterThan(CORPS_MAX);
  });

  it("une frontière hors des caractères admis : refusée sans lire le corps", async () => {
    const f = formulaire("Bonjour", [fichier("a.txt", "a", "text/plain")]);
    const corps = await new Response(f).arrayBuffer();
    const r = await ecrire(
      new Request("https://app.megga.ai/api/clone/messages", {
        method: "POST",
        headers: { origin: "https://app.megga.ai", "x-megga-compte": "u1", "content-type": 'multipart/form-data; boundary="a\\b"' },
        body: corps,
      }),
    );
    expect([r.status, await r.json()]).toEqual([400, { erreur: TC.erreurChamps }]);
    expect(versLaPorte()).toEqual([]);
  });

  it(`${ENVOIS_SIMULTANES} envois avec pièces à la fois par titulaire : le suivant est refusé (429), la place rendue à la fin`, async () => {
    let lacher = () => {};
    porte.retenue = new Promise<void>((r) => (lacher = r));
    // Leur taille annoncée, petite : la réserve commune (plus bas) a de la place, seule celle du titulaire manque.
    const envoi = () => {
      const q = multipart("/api/clone/messages", formulaire("Pièce", [fichier("a.txt", "a", "text/plain")]));
      q.headers.set("content-length", "1000");
      return ecrire(q);
    };
    const enCours = Array.from({ length: ENVOIS_SIMULTANES }, envoi);
    await vi.waitFor(() => expect(versLaPorte()).toHaveLength(ENVOIS_SIMULTANES));
    const refuse = await envoi();
    expect([refuse.status, await refuse.json()]).toEqual([429, { erreur: TC.erreurTropVite }]);
    // Un message sans pièce ne prend pas de place ; un autre titulaire a les siennes.
    const texte = ecrire(json("/api/clone/messages", { texte: "Bonjour" }));
    await vi.waitFor(() => expect(versLaPorte()).toHaveLength(ENVOIS_SIMULTANES + 1));
    etat.titulaire = "t_autre";
    const autre = envoi();
    await vi.waitFor(() => expect(versLaPorte()).toHaveLength(ENVOIS_SIMULTANES + 2));
    etat.titulaire = "t_essai";
    lacher();
    for (const r of await Promise.all([...enCours, texte, autre])) expect(r.status).toBe(200);
    porte.retenue = null;
    expect((await envoi()).status).toBe(200);
  });

  it("un refus avant l'envoi rend aussi sa place", async () => {
    for (let i = 0; i < ENVOIS_SIMULTANES + 1; i++) expect((await ecrire(brut(PARTIES_MAX + 1, "\r\n"))).status).toBe(400);
    expect((await ecrire(multipart("/api/clone/messages", formulaire("Pièce", [fichier("a.txt", "a", "text/plain")])))).status).toBe(200);
  });
});

describe("la réserve commune aux envois avec pièces", () => {
  const b = "frontiere-des-essais";
  const complet = `--${b}\r\nContent-Disposition: form-data; name="pieces"; filename="a.txt"\r\nContent-Type: text/plain\r\n\r\na\r\n--${b}--\r\n`;
  const PLACES = Math.floor(ENVOIS_EN_VOL / CORPS_MAX);
  let ouverts: ReadableStreamDefaultController<Uint8Array>[] = [];

  /** Un envoi d'un compte à lui, ou de `de` ; sa taille annoncée (`null` : aucune) ; son corps reste ouvert, ou arrive par `corps`. */
  let compte = 0;
  function requete(annonce: string | null, corps?: (c: ReadableStreamDefaultController<Uint8Array>) => void, de = `t_reserve_${++compte}`) {
    etat.titulaire = de;
    const flux = new ReadableStream<Uint8Array>({ start: (c) => (corps ? corps(c) : void ouverts.push(c)) });
    const headers = { origin: "https://app.megga.ai", "x-megga-compte": "u1", "content-type": `multipart/form-data; boundary=${b}`, ...(annonce === null ? {} : { "content-length": annonce }) };
    return new Request("https://app.megga.ai/api/clone/messages", { method: "POST", headers, body: flux, duplex: "half" } as RequestInit);
  }
  const ecrit = (texte: string) => (c: ReadableStreamDefaultController<Uint8Array>) => {
    c.enqueue(new TextEncoder().encode(texte));
    c.close();
  };
  /** Des envois dont le corps reste ouvert, jusqu'à remplir la réserve : leurs réponses, et de quoi les finir. */
  async function remplir(annonce: string | null = String(CORPS_MAX)) {
    ouverts = [];
    const reponses: Promise<Response>[] = [];
    for (let i = 0; i < PLACES; i++) {
      const q = requete(annonce);
      reponses.push(ecrire(q));
      await vi.waitFor(() => expect(q.bodyUsed).toBe(true));
    }
    return { reponses, finir: () => ouverts.forEach((c) => ecrit(complet)(c)) };
  }
  /** Ce que devient un envoi : son statut et son refus ; « lu » si son corps l'a été sans réponse. */
  async function issue(q: Request, envoi = ecrire(q)): Promise<unknown> {
    let r: Response | undefined;
    void envoi.then((x) => (r = x));
    await vi.waitFor(() => expect(r !== undefined || q.bodyUsed).toBe(true));
    return r ? [r.status, await r.json(), q.bodyUsed] : "lu";
  }
  const refusee = [429, { erreur: TC.erreurTropVite }, false];

  it("pleine, elle refuse l'envoi suivant sans le lire, quel que soit son compte ; la place revient à la fin", async () => {
    const { reponses, finir } = await remplir();
    expect(await issue(requete(String(CORPS_MAX)))).toEqual(refusee);
    // À un agent, la même réserve ; sans pièce, un message n'y prend rien.
    const q = requete(String(CORPS_MAX));
    expect(await issue(q, ecrireAgent(q, params("2")))).toEqual(refusee);
    expect((await ecrire(json("/api/clone/messages", { texte: "Bonjour" }))).status).toBe(200);
    finir();
    for (const x of await Promise.all(reponses)) expect(x.status).toBe(200);
    expect((await ecrire(requete(String(CORPS_MAX), ecrit(complet)))).status).toBe(200);
  });

  it("un envoi y prend la taille qu'il annonce ; sans annonce lisible, la plus grande admise", async () => {
    ouverts = [];
    const petits: Promise<Response>[] = [];
    for (let i = 0; i < PLACES + 2; i++) {
      const q = requete("1000");
      petits.push(ecrire(q));
      await vi.waitFor(() => expect(q.bodyUsed).toBe(true));
    }
    for (const c of ouverts) ecrit(complet)(c);
    expect((await Promise.all(petits)).map((x) => x.status)).toEqual(petits.map(() => 200));
    for (const annonce of [null, "0", "-1", "1.5", "abc"]) {
      const { reponses, finir } = await remplir(annonce);
      expect(await issue(requete(null)), String(annonce)).toEqual(refusee);
      finir();
      expect((await Promise.all(reponses)).map((x) => x.status), String(annonce)).toEqual(reponses.map(() => 200));
    }
  });

  it("un corps plus long que sa taille annoncée est refusé comme trop lourd", async () => {
    const r = await ecrire(requete("10", ecrit(complet)));
    expect([r.status, ((await r.json()) as Refus).code]).toEqual([statutDuRefus(CODES_PIECES.total), CODES_PIECES.total]);
    expect(versLaPorte()).toEqual([]);
  });

  it("annoncé trop lourd, un envoi garde son refus, même la réserve pleine", async () => {
    const { reponses, finir } = await remplir();
    const r = await ecrire(requete(String(CORPS_MAX + 1)));
    expect([r.status, ((await r.json()) as Refus).code]).toEqual([statutDuRefus(CODES_PIECES.total), CODES_PIECES.total]);
    finir();
    await Promise.all(reponses);
  });

  it("la place revient après chaque issue : accepté, refusé, coupé en route, le clone en panne", async () => {
    const issues: [string, number, (c: ReadableStreamDefaultController<Uint8Array>) => void, number][] = [
      ["accepté", 200, ecrit(complet), 200],
      ["refusé", 200, ecrit("illisible"), 400],
      ["coupé en route", 200, (c) => c.error(new Error("coupé")), 400],
      ["le clone en panne", 500, ecrit(complet), 503],
    ];
    for (const [nom, statut, corps, attendu] of issues) {
      porte.statut = statut;
      for (let i = 0; i < PLACES + 1; i++) expect((await ecrire(requete(String(CORPS_MAX), corps))).status, `${nom}, ${i}`).toBe(attendu);
    }
  });

  it("un compte y prend un message plein au plus : le reste va aux autres, et sa place lui revient à la fin", async () => {
    ouverts = [];
    const entier = requete(String(CORPS_MAX), undefined, "t_seul");
    const premier = ecrire(entier);
    expect(await issue(entier, premier)).toBe("lu");
    for (const annonce of [String(CORPS_MAX), "300"]) expect(await issue(requete(annonce, undefined, "t_seul")), annonce).toEqual(refusee);
    const voisin = requete(String(CORPS_MAX));
    const second = ecrire(voisin);
    expect(await issue(voisin, second)).toBe("lu");
    ecrit(complet)(ouverts[0]);
    ecrit(complet)(ouverts.at(-1)!);
    expect((await Promise.all([premier, second])).map((x) => x.status)).toEqual([200, 200]);
    // Deux envois d'un demi-message : ses deux places, sa part entière.
    ouverts = [];
    const moities: Promise<Response>[] = [];
    for (let i = 0; i < 2; i++) {
      const q = requete(String(CORPS_MAX / 2), undefined, "t_seul");
      moities.push(ecrire(q));
      expect(await issue(q, moities[i])).toBe("lu");
    }
    for (const c of ouverts) ecrit(complet)(c);
    expect((await Promise.all(moities)).map((x) => x.status)).toEqual([200, 200]);
    expect((await ecrire(requete(String(CORPS_MAX), ecrit(complet), "t_seul"))).status).toBe(200);
  });

  it("la place est tenue pendant que le clone répond", async () => {
    let lacher = () => {};
    porte.retenue = new Promise<void>((r) => (lacher = r));
    const enCours: Promise<Response>[] = [];
    for (let i = 0; i < PLACES; i++) {
      enCours.push(ecrire(requete(String(CORPS_MAX), ecrit(complet))));
      await vi.waitFor(() => expect(versLaPorte()).toHaveLength(i + 1));
    }
    expect(await issue(requete(String(CORPS_MAX)))).toEqual(refusee);
    lacher();
    for (const r of await Promise.all(enCours)) expect(r.status).toBe(200);
    porte.retenue = null;
    expect((await ecrire(requete(String(CORPS_MAX), ecrit(complet)))).status).toBe(200);
  });

  it("un envoi qui n'avance plus est refusé, et rend sa place", async () => {
    const { reponses } = await remplir();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      // Le délai court depuis le début de la lecture, en temps réel : relancé par un morceau, il court en temps simulé.
      for (const c of ouverts) c.enqueue(new TextEncoder().encode("--"));
      await new Promise((r) => setImmediate(r));
      const rendus: number[] = [];
      for (const x of reponses) void x.then((r) => rendus.push(r.status));
      await vi.advanceTimersByTimeAsync(SILENCE_MAX_MS - 1);
      expect(rendus).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(rendus).toEqual(reponses.map(() => 400));
    } finally {
      vi.useRealTimers();
    }
    expect(await (await reponses[0]).json()).toEqual({ erreur: TC.erreurGenerale });
    expect(versLaPorte()).toEqual([]);
    expect((await ecrire(requete(String(CORPS_MAX), ecrit(complet)))).status).toBe(200);
  });

  it("pleine, elle le dit au journal, sans nommer le compte ; la limite d'un compte n'y est pas", async () => {
    const journal = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { reponses, finir } = await remplir();
      expect(await issue(requete("300", undefined, etat.titulaire!))).toEqual(refusee);
      expect(journal.mock.calls).toEqual([]);
      expect(await issue(requete("300000"))).toEqual(refusee);
      expect(journal.mock.calls).toEqual([["envois avec pièces : réserve pleine"]]);
      finir();
      await Promise.all(reponses);
    } finally {
      journal.mockRestore();
    }
  });

  it("elle est la même pour tous les exemplaires du module", async () => {
    const { reponses, finir } = await remplir();
    vi.resetModules();
    const autre = await import("@/app/api/clone/agents/[id]/messages/route");
    const q = requete(String(CORPS_MAX));
    expect(await issue(q, autre.POST(q, params("2")))).toEqual(refusee);
    finir();
    await Promise.all(reponses);
  });
});

describe("la session expirée, vue par un envoi en XHR", () => {
  it("un 401 ouvre la fenêtre « Session expirée » par son événement ; un autre statut, non", () => {
    const fenetre = new EventTarget();
    vi.stubGlobal("window", fenetre);
    const vus: boolean[] = [];
    fenetre.addEventListener(EVENEMENT_SESSION_EXPIREE, (e) => vus.push(e.cancelable));
    for (const s of [200, 400, 403, 429, 503]) direSessionExpiree(s);
    expect(vus).toEqual([]);
    direSessionExpiree(401);
    expect(vus).toEqual([true]);
  });
});

describe("un message à un agent", () => {
  it("son identifiant vérifié avant tout : invalide, 404 sans appel à la porte", async () => {
    for (const id of ["0", "-1", "abc", "1.5", "01", "1234567890", "../messages"]) {
      const r = await ecrireAgent(json(`/api/clone/agents/${id}/messages`, { texte: "Bonjour" }), params(id));
      expect(r.status, id).toBe(404);
    }
    expect(versLaPorte()).toEqual([]);
  });

  it("le JSON et le formulaire partent à /agents/:id/messages, comme au clone", async () => {
    const r = await ecrireAgent(json("/api/clone/agents/2/messages", { texte: "Bonjour Nilo" }), params("2"));
    expect([r.status, await r.json()]).toEqual([200, { reponse: "Bien reçu." }]);
    const r2 = await ecrireAgent(multipart("/api/clone/agents/2/messages", formulaire("Le devis", [fichier("devis.pdf", "%PDF", "application/pdf")])), params("2"));
    expect(r2.status).toBe(200);
    expect(versLaPorte()).toEqual([
      { chemin: "/agents/2/messages", type: "application/json", json: { texte: "Bonjour Nilo" } },
      expect.objectContaining({ chemin: "/agents/2/messages", texte: "Le devis", pieces: [{ nom: "devis.pdf", type: "application/pdf", taille: 4, octets: "%PDF" }], autres: [] }),
    ]);
  });

  it("un agent inconnu de la porte : 404 ; indisponible : 409 ; les pièces bornées de même ; origine et session", async () => {
    porte.statut = 404;
    porte.reponse = { erreur: "agent inconnu" };
    // Le refus dit pourquoi : supprimé ailleurs, ou son métier retiré du catalogue. Jamais « Réessayez », qui échouerait de même.
    const inconnu = await ecrireAgent(json("/api/clone/agents/9/messages", { texte: "Bonjour" }), params("9"));
    expect([inconnu.status, await inconnu.json()]).toEqual([404, { erreur: TC.agents.introuvable }]);
    porte.statut = 409;
    const indisponible = await ecrireAgent(json("/api/clone/agents/9/messages", { texte: "Bonjour" }), params("9"));
    expect([indisponible.status, await indisponible.json()]).toEqual([409, { erreur: TC.routine.agentIndisponible }]);
    expect(TC.routine.agentIndisponible).not.toBe(TC.erreurGenerale);
    // En pause depuis l'envoi (un nouvel essai lève la pause), ou archivé (lot M1 de la barre) : 409, et lequel.
    for (const [refuse, erreur, repos] of [["agent en pause", TC.erreurGenerale, "pause"], ["agent archivé", TC.routine.agentIndisponible, "archive"]]) {
      porte.reponse = { erreur: refuse };
      const r = await ecrireAgent(json("/api/clone/agents/2/messages", { texte: "Bonjour" }), params("2"));
      expect([r.status, await r.json()]).toEqual([409, { erreur, repos }]);
    }
    porte.appels.length = 0;
    const gros = await ecrireAgent(multipart("/api/clone/agents/2/messages", formulaire("", [fichier("gros.pdf", octets(BORNES_PIECES.piece + 1), "application/pdf")])), params("2"));
    expect([gros.status, ((await gros.json()) as Refus).code]).toEqual([413, CODES_PIECES.tropLourde]);
    expect((await ecrireAgent(json("/api/clone/agents/2/messages", { texte: "Bonjour" }, "https://ailleurs.test"), params("2"))).status).toBe(403);
    etat.titulaire = null;
    expect((await ecrireAgent(json("/api/clone/agents/2/messages", { texte: "Bonjour" }), params("2"))).status).toBe(401);
    expect(versLaPorte()).toEqual([]);
  });
});

describe("les pièces dans la conversation", () => {
  it("relues champ par champ : document, nom, taille, type connu ; jamais rien d'autre ; sans pièce, pas de champ", async () => {
    porte.reponse = [
      {
        id: 1,
        auteur: "titulaire",
        canal: "app",
        texte: "Le devis",
        le: "2026-12-06",
        pieces: [
          { id: 12, nom: "devis.pdf", taille: 1200, type: "application/pdf", url: "https://ailleurs.test/x", contenu: "secret" },
          { id: 13, nom: "logo.png", taille: 400, type: "image/png" },
        ],
      },
      {
        id: 2,
        auteur: "titulaire",
        canal: "app",
        texte: "",
        le: "2026-12-06",
        pieces: [{ id: "../14", nom: "a.exe", taille: 3, type: "application/x-msdownload" }, { nom: "", taille: 1 }, { nom: "b.md", taille: -1 }, "bruit"],
      },
      { id: 3, auteur: "clone", canal: "app", texte: "Bien reçu.", le: "2026-12-06" },
      { id: 4, auteur: "titulaire", canal: "app", texte: "Rien", le: "2026-12-06", pieces: "x" },
    ];
    const r = await lireConversation(new Request("https://app.megga.ai/api/clone/conversation", { headers: { "x-megga-compte": "u1" } }));
    const { echanges } = (await r.json()) as { echanges: Record<string, unknown>[] };
    expect(echanges[0].pieces).toEqual([
      { id: 12, nom: "devis.pdf", taille: 1200, type: "application/pdf" },
      { id: 13, nom: "logo.png", taille: 400, type: "image/png" },
    ]);
    expect(echanges[1].pieces).toEqual([{ nom: "a.exe", taille: 3, type: "" }]);
    expect(echanges[2]).not.toHaveProperty("pieces");
    expect(echanges[3]).not.toHaveProperty("pieces");
  });

  it("bornées en nombre, et une réponse illisible de la porte devient une conversation vide", async () => {
    expect(piecesDe(Array.from({ length: 30 }, (_, i) => ({ nom: `${i}.txt`, taille: 1, type: "text/plain" })))).toHaveLength(BORNES_PIECES.lues);
    expect(piecesDe({ nom: "a.txt", taille: 1 })).toEqual([]);
    porte.reponse = { pas: "un tableau" };
    const r = await lireConversation(new Request("https://app.megga.ai/api/clone/conversation", { headers: { "x-megga-compte": "u1" } }));
    expect(await r.json()).toEqual({ echanges: [] });
  });
});

describe("un document du clone, relayé", () => {
  const lire = (id: string, entetes: Record<string, string> = { "x-megga-compte": "u1" }) =>
    lireDocument(new Request(`https://app.megga.ai/api/clone/documents/${id}`, { headers: entetes }), params(id));
  const flux = (morceaux: Uint8Array[]) =>
    new ReadableStream<Uint8Array>({
      start(c) {
        for (const m of morceaux) c.enqueue(m);
        c.close();
      },
    });
  const PDF = new TextEncoder().encode("%PDF-1.7 essai");
  const ENTETES_PORTE = {
    "content-type": "application/pdf",
    "content-disposition": "attachment; filename*=UTF-8''Devis%20Rossi.pdf",
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
  };

  it("son identifiant vérifié avant tout : invalide, 404 sans appel à la porte ; sans session, 401", async () => {
    for (const id of ["0", "-3", "abc", "1.5", "01", "9999999999999999", "../export"]) expect((await lire(id)).status, id).toBe(404);
    etat.titulaire = null;
    expect((await lire("7")).status).toBe(401);
    expect(versLaPorte()).toEqual([]);
    expect([idDocument(7), idDocument("7"), idDocument(0), idDocument("07"), idDocument(1.5)]).toEqual([7, 7, null, null, null]);
  });

  it("relayé en flux au nom du titulaire, avec les en-têtes de la porte : jamais gardé, jamais deviné, jamais exécutable", async () => {
    porte.document = () => new Response(flux([PDF.slice(0, 5), PDF.slice(5)]), { headers: ENTETES_PORTE });
    const r = await lire("7");
    expect(r.status).toBe(200);
    expect(versLaPorte().map((a) => a.chemin)).toEqual(["/documents/7"]);
    expect(Object.fromEntries(["content-type", "content-disposition", "cache-control", "x-content-type-options", "content-security-policy"].map((k) => [k, r.headers.get(k)]))).toEqual(ENTETES_PORTE);
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(PDF);
  });

  it("répond avant d'avoir tout reçu : le flux passe morceau par morceau", async () => {
    let suite: () => void = () => {};
    const attendre = new Promise<void>((ok) => (suite = ok));
    porte.document = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          async start(c) {
            c.enqueue(PDF.slice(0, 5));
            await attendre;
            c.enqueue(PDF.slice(5));
            c.close();
          },
        }),
        { headers: ENTETES_PORTE },
      );
    const r = await lire("7");
    const lecteur = r.body!.getReader();
    expect(new TextDecoder().decode((await lecteur.read()).value)).toBe("%PDF-");
    suite();
    expect(new TextDecoder().decode((await lecteur.read()).value)).toBe("1.7 essai");
    expect((await lecteur.read()).done).toBe(true);
  });

  it("un type inconnu part en octets ; un nom de fichier douteux n'est pas relayé", async () => {
    porte.document = () => new Response(flux([PDF]), { headers: { "content-type": "text/html", "content-disposition": 'inline; filename="x.html"' } });
    const r = await lire("7");
    expect([r.headers.get("content-type"), r.headers.get("content-disposition")]).toEqual(["application/octet-stream", "attachment"]);
    expect(typeLu("image/png")).toBe("image/png");
    expect(typeLu("image/svg+xml")).toBe("application/octet-stream");
  });

  it("introuvable : 404 ; la porte en panne : 503 ; plus lourd qu'une pièce : jamais relayé en entier", async () => {
    porte.statut = 404;
    porte.reponse = { erreur: "introuvable" };
    expect((await lire("7")).status).toBe(404);
    porte.statut = 500;
    expect((await lire("7")).status).toBe(503);
    // Annoncé trop lourd : pas relayé du tout.
    porte.document = () => new Response(flux([PDF]), { headers: { ...ENTETES_PORTE, "content-length": String(BORNES_PIECES.piece + 1) } });
    expect((await lire("7")).status).toBe(503);
    // Sans taille annoncée, coupé en erreur passé la borne.
    const morceau = new Uint8Array(1024 * 1024);
    porte.document = () => new Response(flux([...Array.from({ length: BORNES_PIECES.piece / morceau.length }, () => morceau), new Uint8Array(1)]), { headers: ENTETES_PORTE });
    const r = await lire("7");
    expect(r.status).toBe(200);
    await expect(r.arrayBuffer()).rejects.toThrow();
  });
});
