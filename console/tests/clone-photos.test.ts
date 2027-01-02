import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lireEnvoi } from "@/app/api/clone/a-valider/[id]/photos/route";
import { GET as lireFile, POST as poserFile } from "@/app/api/clone/a-valider/route";
import { POST as deposer } from "@/app/api/clone/agents/[id]/photos/route";
import { GET as lireConversation } from "@/app/api/clone/conversation/route";
import { POST as ecrire } from "@/app/api/clone/messages/route";
import { DELETE as oublier, GET as lirePhoto } from "@/app/api/clone/photos/[id]/route";
import { GET as lireVignette } from "@/app/api/clone/photos/[id]/vignette/route";
import { EcranAValider } from "@/app/clone/(logiciel)/a-valider/ecran";
import { ImagePhoto, PlateauPhotos } from "@/components/clone/photos";
import { oublierSessions } from "@/lib/clone";
import { estLeMessage, envoisRetrouves } from "@/lib/clone-fil";
import {
  aCouverture,
  adressePhoto,
  adresseVignette,
  BORNES_PHOTOS,
  codesDesPhotos,
  deplacer,
  envoiDe,
  estImage,
  idPhoto,
  idsPhotos,
  lirePhotos,
  lirePhotosDuFormulaire,
  memeOrdre,
  motDeRaison,
  photosAValiderDe,
  photosDe,
  PHOTOS_PERDUES,
  placeSous,
  refusDePhoto,
  retirer,
  SERVICE_AGENCE,
  texteDuRefusPhoto,
  voisine,
} from "@/lib/clone-photos";
import { CODES_PIECES } from "@/lib/clone-pieces";
import { type Carte, carte, gesteDeCarte, nombreAValider, titreDeCarte } from "@/lib/clone-validation";
import { TC } from "@/lib/textes-clone";
import { cotesVignette } from "@/lib/vignette-photo";
import { BORNES_PHOTOS as BORNES_DU_MOTEUR, IDENTIFIANT_PHOTO } from "../../clone/commun/photos";
import { APPLICATIONS } from "../../clone/commun/tables-applications";

// Les photos d'une annonce, côté console : ce qu'elle borne avant de déposer une photo, les routes qui la relaient avec la preuve
// d'identité des autres, et la carte d'« À valider » dans chacun de ses états, avec sa croix. La porte est simulée ; la garde du
// compte est la vraie (lib/clone-session.ts), sur une session simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => "/clone/a-valider", useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));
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

type Recu = { chemin: string; methode: string; json?: unknown; champs?: { nom: string; fichier?: string; type?: string; taille?: number; valeur?: string }[] };
const porte = { appels: [] as Recu[], reponse: (() => Response.json({})) as () => Response };
const versLaPorte = () => porte.appels.filter((a) => a.chemin !== "/interne/session");

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.reponse = () => Response.json({});
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      const recu: Recu = { chemin: u.pathname, methode: init.method ?? "GET" };
      if (init.body instanceof FormData)
        recu.champs = [...init.body.entries()].map(([nom, v]) => (v instanceof File ? { nom, fichier: v.name, type: v.type, taille: v.size } : { nom, valeur: v }));
      else if (init.body !== undefined && init.body !== null) recu.json = JSON.parse(String(init.body));
      porte.appels.push(recu);
      return porte.reponse();
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** L'identifiant de la photo `n`, comme le moteur les fait. */
const LETTRES = "bcdfghjklmnpqrstvwxz";
const id = (n: number) => `ph${LETTRES[n % 20]}${LETTRES[Math.floor(n / 20)]}${"b".repeat(22)}`;
const photo = (n: number) => ({ id: id(n), largeur: 4000, hauteur: 3000 });
const suite = (n: number) => Array.from({ length: n }, (_, i) => photo(i));
const fichier = (nom: string, type: string, taille = 12) => new File([new Uint8Array(taille)], nom, { type });
const ORIGINE = { origin: "https://app.megga.ai", "x-megga-compte": "u1" };
const url = (chemin: string) => `https://app.megga.ai${chemin}`;
const de = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });

describe("les bornes et les identifiants, ceux du moteur", () => {
  it("les mêmes bornes, le même identifiant, la même application que le moteur", () => {
    for (const k of ["octets", "vignette", "coteVignette", "nombre", "cote"] as const) expect(BORNES_PHOTOS[k]).toBe(BORNES_DU_MOTEUR[k]);
    expect(IDENTIFIANT_PHOTO.test(id(3))).toBe(true);
    expect(idPhoto(id(3))).toBe(id(3));
    expect(APPLICATIONS.map((a) => `k-${a.application}`)).toContain(SERVICE_AGENCE);
  });

  it("un identifiant mal fait, en double, ou de trop : la liste entière est refusée", () => {
    for (const v of [1, null, "", "ph", `${id(0)}x`, id(0).toUpperCase(), `../${id(0)}`, `ph${"a".repeat(24)}`]) expect(idPhoto(v)).toBeNull();
    expect(idsPhotos([id(0), id(1)])).toEqual([id(0), id(1)]);
    for (const l of [[], [id(0), id(0)], [id(0), "x"], Array.from({ length: 21 }, (_, i) => id(i)), "x", undefined]) expect(idsPhotos(l)).toBeNull();
    expect(idsPhotos(suite(20).map((p) => p.id))).toHaveLength(20);
  });

  it("le champ d'un message : vide s'il manque, une fois au plus dans un formulaire", () => {
    expect(lirePhotos(undefined)).toEqual([]);
    expect(lirePhotos([])).toBeNull();
    expect(lirePhotosDuFormulaire([])).toEqual([]);
    expect(lirePhotosDuFormulaire([JSON.stringify([id(2)])])).toEqual([id(2)]);
    for (const l of [["pas du json"], ["[]", "[]"], ["x".repeat(1001)], [fichier("a", "text/plain")]]) expect(lirePhotosDuFormulaire(l)).toBeNull();
  });

  it("les photos relues une à une : une illisible ou en double est laissée, jamais plus de vingt", () => {
    expect(photosDe([photo(0), { id: id(1), largeur: 0, hauteur: 3 }, { id: "x", largeur: 1, hauteur: 1 }, photo(0), photo(2)])).toEqual([photo(0), photo(2)]);
    expect(photosDe(suite(25))).toHaveLength(20);
    expect(photosDe("x")).toEqual([]);
  });
});

describe("une photo avant son dépôt", () => {
  it("JPEG et PNG partent ; le WebP, un autre type, un fichier vide ou trop lourd sont refusés avant l'envoi", () => {
    expect(refusDePhoto({ name: "a.jpg", type: "image/jpeg", size: 10 })).toBeNull();
    expect(refusDePhoto({ name: "a.PNG", type: "", size: 10 })).toBeNull();
    expect(refusDePhoto({ name: "a.webp", type: "image/webp", size: 10 })).toBe(CODES_PIECES.type);
    expect(refusDePhoto({ name: "a.jpg", type: "image/jpeg", size: 0 })).toBe(CODES_PIECES.vide);
    expect(refusDePhoto({ name: "a.jpg", type: "image/jpeg", size: BORNES_PHOTOS.octets })).toBeNull();
    expect(refusDePhoto({ name: "a.jpg", type: "image/jpeg", size: BORNES_PHOTOS.octets + 1 })).toBe(CODES_PIECES.tropLourde);
    expect(texteDuRefusPhoto(CODES_PIECES.tropLourde)).toBe(TC.pieces.tropLourde(15));
    expect(texteDuRefusPhoto(CODES_PIECES.nombre)).toBe("Limite atteinte");
  });

  it("une image prend la voie des photos, un document jamais", () => {
    expect([{ name: "a.webp", type: "image/webp" }, { name: "a.jpeg", type: "" }].map(estImage)).toEqual([true, true]);
    expect([{ name: "a.pdf", type: "application/pdf" }, { name: "a.csv", type: "" }].map(estImage)).toEqual([false, false]);
  });

  it("la vingt et unième est refusée ; une photo déjà refusée ne prend pas de place, une photo retirée en rend une", () => {
    const l = Array.from({ length: 21 }, () => ({ code: null }));
    expect(codesDesPhotos(l).map((c, i) => c && i)).toEqual([...Array(20).fill(null), 20]);
    expect(codesDesPhotos([{ code: CODES_PIECES.type }, ...l.slice(1)]).filter(Boolean)).toEqual([CODES_PIECES.type]);
    expect(codesDesPhotos(l.slice(1)).every((c) => c === null)).toBe(true);
  });

  it("la petite image tient dans 640 points sans se déformer ni grandir, un panorama compris", () => {
    expect(cotesVignette(4000, 3000)).toEqual({ largeur: 640, hauteur: 480 });
    expect(cotesVignette(3000, 4000)).toEqual({ largeur: 480, hauteur: 640 });
    expect(cotesVignette(300, 200)).toEqual({ largeur: 300, hauteur: 200 });
    expect(cotesVignette(20_000, 10)).toEqual({ largeur: 640, hauteur: 1 });
  });
});

describe("l'ordre des photos", () => {
  const l = suite(4);
  const noms = (x: readonly { id: string }[]) => x.map((p) => l.findIndex((q) => q.id === p.id));

  it("déplacer, borné aux deux bouts ; la même liste quand rien ne bouge", () => {
    expect(noms(deplacer(l, id(2), 0))).toEqual([2, 0, 1, 3]);
    expect(noms(deplacer(l, id(0), 1))).toEqual([1, 0, 2, 3]);
    expect(noms(deplacer(l, id(0), 99))).toEqual([1, 2, 3, 0]);
    expect(deplacer(l, id(0), -1)).toBe(l);
    expect(deplacer(l, "absent", 2)).toBe(l);
  });

  it("retirer choisit la suivante, sinon la dernière ; la seule photo reste", () => {
    expect(retirer(l, id(1)).choisie).toBe(id(2));
    expect(retirer(l, id(3)).choisie).toBe(id(2));
    expect(retirer([l[0]], id(0))).toEqual({ liste: [l[0]], choisie: id(0) });
    expect(memeOrdre(l, [...l])).toBe(true);
    expect(memeOrdre(l, retirer(l, id(1)).liste)).toBe(false);
  });

  it("les flèches suivent la place des photos, la grande couverture comprise", () => {
    // Une grande à gauche sur deux rangées, puis deux colonnes de petites.
    const c = [{ left: 0, top: 0, width: 200, height: 200 }, ...[0, 100].flatMap((top) => [200, 300].map((left) => ({ left, top, width: 100, height: 100 })))];
    c.push({ left: 0, top: 200, width: 100, height: 100 });
    expect(voisine(c, 0, "ArrowRight")).toBe(1);
    expect(voisine(c, 0, "ArrowLeft")).toBe(0);
    expect(voisine(c, 0, "ArrowDown")).toBe(5);
    expect(voisine(c, 5, "ArrowUp")).toBe(0);
    expect(voisine(c, 1, "ArrowDown")).toBe(3);
    expect(voisine(c, 5, "ArrowDown")).toBe(5);
    expect([voisine(c, 2, "Home"), voisine(c, 2, "End")]).toEqual([0, 5]);
    expect([placeSous(c, 250, 150), placeSous(c, 900, 150)]).toEqual([3, -1]);
  });
});

describe("déposer, oublier et montrer une photo", () => {
  const depot = (f: FormData, origine = ORIGINE.origin) => new Request(url("/api/clone/agents/1/photos"), { method: "POST", headers: { ...ORIGINE, origin: origine }, body: f });
  const corps = (p: File | string | null, v: File | null = fichier("v.jpg", "image/jpeg")) => {
    const f = new FormData();
    if (p !== null) f.set("photo", p);
    if (v) f.set("vignette", v);
    return f;
  };
  const poser = (f: FormData, agent = "1", origine?: string) => deposer(depot(f, origine), de({ id: agent }) as never);

  it("la photo et sa petite image partent seules, sans le nom du fichier ; l'identifiant revient", async () => {
    porte.reponse = () => Response.json({ photo: { ...photo(0), nom: "x" } }, { status: 201 });
    const r = await poser(corps(fichier("12 rue des Lilas.jpg", "image/jpeg", 40)), "7");
    expect([r.status, r.headers.get("cache-control"), await r.json()]).toEqual([201, "no-store", { photo: photo(0) }]);
    expect(versLaPorte()).toEqual([
      {
        chemin: "/agents/7/photos",
        methode: "POST",
        champs: [
          { nom: "photo", fichier: "photo", type: "image/jpeg", taille: 40 },
          { nom: "vignette", fichier: "vignette", type: "image/jpeg", taille: 12 },
        ],
      },
    ]);
  });

  it("refusée avant la porte : autre origine, sans session, agent mal fait, type, photo vide, petite image absente ou trop lourde, champ de trop", async () => {
    const bon = () => corps(fichier("a.jpg", "image/jpeg"));
    expect((await poser(bon(), "1", "https://ailleurs.test")).status).toBe(403);
    expect((await poser(bon(), "abc")).status).toBe(404);
    etat.titulaire = null;
    expect((await poser(bon())).status).toBe(401);
    etat.titulaire = "t_essai";
    const webp = await poser(corps(fichier("a.webp", "image/webp")));
    expect([webp.status, (await webp.json()).code]).toEqual([415, CODES_PIECES.type]);
    expect((await poser(corps(fichier("a.jpg", "image/jpeg", 0)))).status).toBe(400);
    expect((await poser(corps(fichier("a.jpg", "image/jpeg"), null))).status).toBe(400);
    expect((await poser(corps("texte"))).status).toBe(400);
    expect((await poser(corps(fichier("a.jpg", "image/jpeg"), fichier("v.jpg", "image/jpeg", BORNES_PHOTOS.vignette + 1)))).status).toBeGreaterThanOrEqual(400);
    const deTrop = bon();
    deTrop.set("autre", "x");
    expect((await poser(deTrop)).status).toBe(400);
    expect(versLaPorte()).toEqual([]);
  });

  it("les refus du moteur gardent leur code ; une réponse illisible est une panne", async () => {
    porte.reponse = () => Response.json({ erreur: "image_illisible", champ: "pieces" }, { status: 422 });
    const r = await poser(corps(fichier("a.jpg", "image/jpeg")));
    expect([r.status, await r.json()]).toEqual([422, { erreur: texteDuRefusPhoto(CODES_PIECES.imageIllisible), code: "image_illisible" }]);
    porte.reponse = () => Response.json({ erreur: "trop vite" }, { status: 429 });
    expect((await poser(corps(fichier("a.jpg", "image/jpeg")))).status).toBe(429);
    porte.reponse = () => Response.json({ photo: { id: "x" } }, { status: 201 });
    expect((await poser(corps(fichier("a.jpg", "image/jpeg")))).status).toBe(503);
  });

  it("une photo se retire du plateau ; l'identifiant est contrôlé avant la porte", async () => {
    const retrait = (i: string, entetes: HeadersInit = ORIGINE) => oublier(new Request(url(`/api/clone/photos/${i}`), { method: "DELETE", headers: entetes }), de({ id: i }) as never);
    porte.reponse = () => Response.json({ ok: true });
    expect((await retrait(id(1))).status).toBe(200);
    expect(versLaPorte()).toMatchObject([{ chemin: `/photos/${id(1)}`, methode: "DELETE" }]);
    expect((await retrait("..%2Fmoi")).status).toBe(404);
    expect((await retrait(id(1), { origin: "https://ailleurs.test" })).status).toBe(403);
    etat.titulaire = null;
    expect((await retrait(id(1))).status).toBe(401);
    expect(versLaPorte()).toHaveLength(1);
  });

  it("les octets viennent en flux, jamais en cache, et seulement un JPEG ou un PNG de bon poids", async () => {
    const lire = (r: typeof lirePhoto | typeof lireVignette, i = id(1)) => r(new Request(url(`/api/clone/photos/${i}`), { headers: ORIGINE }), de({ id: i }) as never);
    porte.reponse = () => new Response("octets", { headers: { "content-type": "image/jpeg", "content-length": "6" } });
    for (const [route, chemin] of [[lirePhoto, `/photos/${id(1)}`], [lireVignette, `/photos/${id(1)}/vignette`]] as const) {
      const r = await lire(route);
      expect([r.status, r.headers.get("cache-control"), r.headers.get("x-content-type-options"), r.headers.get("content-type")]).toEqual([200, "private, no-store", "nosniff", "image/jpeg"]);
      expect(r.headers.get("content-security-policy")).toContain("sandbox");
      expect(await r.text()).toBe("octets");
      expect(versLaPorte().at(-1)?.chemin).toBe(chemin);
    }
    const n = versLaPorte().length;
    expect((await lire(lirePhoto, "x")).status).toBe(404);
    etat.titulaire = null;
    expect((await lire(lirePhoto)).status).toBe(401);
    etat.titulaire = "t_essai";
    expect(versLaPorte()).toHaveLength(n);
    porte.reponse = () => new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } });
    expect((await lire(lirePhoto)).status).toBe(503);
    porte.reponse = () => new Response("x", { headers: { "content-type": "image/jpeg", "content-length": String(BORNES_PHOTOS.vignette + 1) } });
    expect((await lire(lireVignette)).status).toBe(503);
    porte.reponse = () => new Response(null, { status: 404 });
    expect((await lire(lirePhoto)).status).toBe(404);
  });

  it("un flux plus long que sa borne est coupé, même sans taille annoncée", async () => {
    porte.reponse = () => new Response(new Blob([new Uint8Array(BORNES_PHOTOS.vignette + 1)]).stream(), { headers: { "content-type": "image/jpeg" } });
    const r = await lireVignette(new Request(url("/x"), { headers: ORIGINE }), de({ id: id(1) }) as never);
    await expect(r.arrayBuffer()).rejects.toThrow();
  });
});

describe("le message qui porte des photos", () => {
  const json = (corps: unknown) => ecrire(new Request(url("/api/clone/messages"), { method: "POST", headers: { ...ORIGINE, "content-type": "application/json" }, body: JSON.stringify(corps) }));

  it("leurs identifiants partent avec le texte, ou sans texte ; une liste mal faite ne part pas", async () => {
    porte.reponse = () => Response.json({ reponse: "Bien reçu." });
    expect((await json({ texte: "Pour l'annonce.", photos: [id(0), id(1)] })).status).toBe(200);
    expect((await json({ texte: "", photos: [id(0)] })).status).toBe(200);
    expect(versLaPorte().map((a) => a.json)).toMatchObject([{ texte: "Pour l'annonce.", photos: [id(0), id(1)] }, { texte: "", photos: [id(0)] }]);
    expect((await json({ texte: "", photos: [id(0), id(0)] })).status).toBe(400);
    expect((await json({ texte: "" })).status).toBe(400);
    expect(versLaPorte()).toHaveLength(2);
  });

  it("avec un document : un seul champ dans le formulaire", async () => {
    porte.reponse = () => Response.json({ reponse: "Bien reçu." });
    const f = new FormData();
    f.set("texte", "");
    f.set("photos", JSON.stringify([id(4)]));
    f.append("pieces", fichier("plan.pdf", "application/pdf"));
    expect((await ecrire(new Request(url("/api/clone/messages"), { method: "POST", headers: ORIGINE, body: f }))).status).toBe(200);
    expect(versLaPorte()[0].champs?.find((c) => c.nom === "photos")?.valeur).toBe(JSON.stringify([id(4)]));
  });

  it("une photo effacée depuis son dépôt : l'écran sait qu'il doit la déposer de nouveau", async () => {
    porte.reponse = () => Response.json({ erreur: "photo introuvable" }, { status: 404 });
    const r = await json({ texte: "", photos: [id(0)] });
    expect([r.status, (await r.json()).code]).toEqual([409, PHOTOS_PERDUES]);
  });

  it("relue dans la conversation, et reconnue à son envoi", async () => {
    porte.reponse = () => Response.json([{ id: 1, auteur: "titulaire", texte: "", le: "2027-01-01T10:00:00Z", photos: [{ ...photo(0), nom: "x" }, { id: "mal" }] }]);
    const r = await lireConversation(new Request(url("/api/clone/conversation"), { headers: ORIGINE }));
    expect(JSON.stringify(await r.json())).toContain(JSON.stringify([photo(0)]).slice(1, -1));
    const m = { id: 9, auteur: "titulaire", texte: "", photos: [photo(0), photo(1)] };
    expect(estLeMessage(m, { t: "", n: 0, photos: [id(0), id(1)] })).toBe(true);
    expect(estLeMessage(m, { t: "", n: 0, photos: [id(1), id(0)] })).toBe(false);
    expect(estLeMessage(m, { t: "", n: 0 })).toBe(false);
    expect([...envoisRetrouves(new Map([["a", { t: "", n: 0, photos: [id(0), id(1)], connu: 3 }], ["b", { t: "", n: 0, connu: 3 }]]), [m])]).toEqual([["a", 9]]);
  });
});

describe("le plateau de la conversation", () => {
  const rendre = (p: Partial<Parameters<typeof PlateauPhotos>[0]>) => renderToStaticMarkup(createElement(PlateauPhotos, { cartes: [], photos: [], retirerCarte: () => {}, retirer: () => {}, ouvrir: () => {}, rendreFocus: () => {}, ...p }));

  it("chaque photo a son rang, sa croix nommée et, pendant l'envoi, sa barre ; un refus garde sa carte et sa raison", () => {
    const html = rendre({
      photos: [{ k: "a", petite: "blob:a" }, { k: "b", petite: null, envoi: 40 }],
      cartes: [{ k: "c", nom: "plan.webp", taille: 10, refus: TC.pieces.typeRefuse }],
    });
    expect(html).toContain('aria-label="Photo 1 sur 2"');
    expect(html).toContain('aria-label="Retirer la photo 2"');
    expect(html.match(/role="progressbar"/g)).toHaveLength(1);
    expect(html).toContain('aria-valuenow="40"');
    expect(html).toContain("<b>plan</b>");
    expect(html).toContain(TC.pieces.typeRefuse);
  });

  it("une image de la porte n'est demandée qu'en venant à l'écran ; une image locale, tout de suite", () => {
    const image = (src: string, aussitot?: boolean) => renderToStaticMarkup(createElement(ImagePhoto, { src, aussitot }));
    expect(image("/api/clone/photos/x/vignette")).toContain('loading="lazy"');
    expect(image("blob:a")).not.toContain("loading");
    expect(image("/api/clone/photos/x/vignette", true)).not.toContain("loading");
  });

  it("sans photo, le plateau des pièces tel qu'il était ; sans rien, rien", () => {
    expect(rendre({})).toBe("");
    expect(rendre({ cartes: [{ k: "c", nom: "plan.pdf", taille: 10, refus: null }] })).toMatch(/^<div class="pj-plateau"/);
  });
});

/** Une carte de photos telle que la porte la rend. */
const brute = (photos: Record<string, unknown> = {}, plus: Record<string, unknown> = {}) => ({
  id: 7,
  domaine: "outils",
  genre: "agir",
  outil: "utiliser_outil",
  apercu: { outil: "utiliser_outil", serveur: "Agence", nom: "ajouter_photos", arguments: { reference_bien: "REF-1" } },
  cause: { genre: "demande", texte: "Ajoute ces photos." },
  motif: "contenu",
  lot: true,
  cree: "2027-01-01T10:00:00Z",
  expire: "2027-01-08T10:00:00Z",
  photos: { reference: "REF-1", liste: suite(3), deja: 0, envoi: null, ...photos },
  ...plus,
});
const carteLue = (photos?: Record<string, unknown>, plus?: Record<string, unknown>): Carte => carte(brute(photos, plus) as unknown as Parameters<typeof carte>[0]);
const ecran = (...l: Carte[]) => renderToStaticMarkup(createElement(EcranAValider, { initial: l }));
const CROIX = 'aria-label="Écarter" title="Écarter"';
const envoi = (e: string, plus: Record<string, unknown> = {}) => ({ envoi: { etat: e, faites: 1, total: 3, ...plus } });

describe("la carte des photos dans « À valider »", () => {
  it("relue champ par champ ; une carte d'une autre sorte n'en a pas", () => {
    expect(carteLue().photos).toEqual({ reference: "REF-1", liste: suite(3), deja: 0, envoi: null });
    expect(carteLue().lot).toBe(false);
    expect(carte({ ...brute(), photos: undefined } as unknown as Parameters<typeof carte>[0]).photos).toBeUndefined();
    expect(photosAValiderDe({ reference: "R", liste: [] })).toBeUndefined();
    expect(envoiDe({ etat: "en_route", faites: 30, total: 18 })).toEqual({ etat: "en_route", faites: 18, total: 18 });
    for (const e of [null, { etat: "autre", total: 3 }, { etat: "en_route", total: 0 }, { etat: "en_route", total: 21 }]) expect(envoiDe(e)).toBeNull();
    expect([titreDeCarte(carteLue()), gesteDeCarte(carteLue())]).toEqual(["Photos pour REF-1", "Ajouter"]);
  });

  it("en lecture : la grille, la couverture sur la première, « Modifier » et « Ajouter », la croix", () => {
    const html = ecran(carteLue());
    for (const p of suite(3)) expect(html).toContain(adresseVignette(p.id));
    expect(html.match(/>Couverture</g)).toHaveLength(1);
    expect(html).toContain('aria-label="Photo 1 sur 3, Couverture"');
    expect(html).toMatch(/>Modifier</);
    expect(html).toMatch(/>Ajouter</);
    expect(html.match(new RegExp(CROIX, "g"))).toHaveLength(1);
    expect(html).not.toContain("ajouter_photos");
    // La photo entière n'est demandée qu'à l'ouverture.
    expect(html).not.toContain(`"${adressePhoto(id(0))}"`);
  });

  it("l'annonce a déjà des photos, ou personne ne l'a dit : elles vont à la suite, aucune couverture", () => {
    for (const deja of [4, null]) {
      const c = carteLue({ deja });
      expect(aCouverture(c.photos!)).toBe(false);
      expect(ecran(c)).not.toContain("Couverture");
    }
  });

  it("en route : le compte à la place des boutons, ni geste ni croix, « Envoi en cours » dans la liste", () => {
    const html = ecran(carteLue(envoi("en_route")));
    expect(html).toContain("1 sur 3");
    expect(html).toContain(TC.envoiEnCours);
    for (const mot of [">Modifier<", ">Ajouter<", ">Retirer la photo<", CROIX]) expect(html).not.toContain(mot);
  });

  it("refusée : la raison sur la photo, « Retirer la photo » seul, et la croix ; éteint quand il n'y a qu'elle", () => {
    const html = ecran(carteLue(envoi("refusee", { photo: id(1), raison: "illisible" })));
    expect(html).toContain("Illisible");
    expect(html.split(TC.photos.refusee)).toHaveLength(2);
    expect(html).toMatch(/aria-disabled="false"[^>]*>Retirer la photo</);
    expect(html).not.toContain(">Ajouter<");
    expect(html).toContain(CROIX);
    const seule = ecran(carteLue({ liste: [photo(0)], envoi: { etat: "refusee", faites: 0, total: 1, photo: id(0), raison: "type" } }));
    expect(seule).toMatch(/aria-disabled="true"[^>]*>Retirer la photo</);
    expect([motDeRaison("type"), motDeRaison("poids"), motDeRaison(undefined)]).toEqual([TC.pieces.typeRefuse, TC.pieces.tropLourde(15), TC.pieces.illisible]);
  });

  it("refusée pour son poids : la raison sous la grille, jamais sur la photo, et la couverture garde son mot", () => {
    const html = ecran(carteLue(envoi("refusee", { photo: id(0), raison: "poids" })));
    const mot = TC.pieces.tropLourde(15);
    expect(html).toContain(`<p class="m-0 text-[14px] leading-5 text-c-rouge">${mot}</p>`);
    expect(html).toContain('<span class="ph-mot" aria-hidden="true">Couverture</span>');
    expect(html).toContain(`aria-label="Photo 1 sur 3, ${mot}"`);
  });

  it("dans la barre, une carte échue compte encore tant que ses photos sont en route, comme dans la file", () => {
    const passee = { expire: "2026-12-01T10:00:00Z" };
    const file = [carteLue(), carteLue(undefined, passee), carteLue(envoi("en_route"), passee), carteLue(envoi("coupee"), passee)];
    expect(nombreAValider(file, Date.parse("2027-01-02T10:00:00Z"))).toBe(2);
  });

  it("coupée : le compte reste où il en est, « Réessayer », et la croix", () => {
    const html = ecran(carteLue(envoi("coupee", { faites: 2 })));
    expect(html).toContain("2 sur 3");
    expect(html.split(TC.photos.coupee)).toHaveLength(2);
    expect(html).toContain(`>${TC.reessayer}<`);
    expect(html).toContain(CROIX);
    expect(html).not.toContain(">Modifier<");
  });

  it("une photo, et vingt : chacune une fois", () => {
    expect(ecran(carteLue({ liste: suite(1) }))).toContain("Photo 1 sur 1, Couverture");
    const html = ecran(carteLue({ liste: suite(20) }));
    for (const p of suite(20)) expect(html.split(`src="${adresseVignette(p.id)}"`)).toHaveLength(2);
  });
});

describe("la route d'« À valider » pour des photos", () => {
  const geste = async (corps: unknown) => poserFile(new Request(url("/api/clone/a-valider"), { method: "POST", headers: { ...ORIGINE, "content-type": "application/json" }, body: JSON.stringify(corps) }));

  it("« modifier » remet la liste ordonnée, « retirer » la photo refusée ; une liste mal faite ne part pas", async () => {
    porte.reponse = () => Response.json({ etat: "en_route" });
    expect(await (await geste({ geste: "modifier", id: 7, photos: [id(2), id(0)] })).json()).toEqual({ etat: "en_route" });
    porte.reponse = () => Response.json({ etat: "en_attente" });
    expect(await (await geste({ geste: "retirer", id: 7, photo: id(1) })).json()).toEqual({ etat: "en_attente" });
    expect(versLaPorte().map((a) => [a.chemin, a.json])).toEqual([
      ["/a-valider/7", { decision: "modifier", photos: [id(2), id(0)] }],
      ["/a-valider/7", { decision: "retirer", photo: id(1) }],
    ]);
    for (const c of [{ geste: "modifier", id: 7, photos: [] }, { geste: "modifier", id: 7, photos: [id(0), id(0)] }, { geste: "retirer", id: 7 }, { geste: "retirer", id: 7, photo: "x" }]) expect((await geste(c)).status).toBe(400);
    expect(versLaPorte()).toHaveLength(2);
  });

  it("« oui » porte les photos vues, dans leur ordre ; une liste mal faite ne part pas", async () => {
    porte.reponse = () => Response.json({ etat: "en_route" });
    await geste({ geste: "oui", id: 7, photos: [id(1), id(0)] });
    expect(versLaPorte().map((a) => a.json)).toEqual([{ decision: "oui", photos: [id(1), id(0)] }]);
    for (const photos of [[], [id(0), id(0)], ["x"], "x"]) expect((await geste({ geste: "oui", id: 7, photos })).status).toBe(400);
    expect(versLaPorte()).toHaveLength(1);
  });

  it("des photos changées ailleurs : 409, et l'écran sait qu'il doit relire la file", async () => {
    porte.reponse = () => Response.json({ erreur: "photos changées : rien ne part" }, { status: 409 });
    const r = await geste({ geste: "oui", id: 7, photos: [id(0)] });
    expect([r.status, (await r.json()).changees]).toEqual([409, true]);
  });

  it("un envoi déjà en route : 409, avec ses mots", async () => {
    porte.reponse = () => Response.json({ erreur: "envoi en route : rien ne change" }, { status: 409 });
    const r = await geste({ geste: "oui", id: 7 });
    expect([r.status, (await r.json()).erreur]).toEqual([409, TC.envoiEnCours]);
  });

  it("la file rend les photos, et le suivi dit où en est l'envoi, sans cache", async () => {
    porte.reponse = () => Response.json([brute()]);
    const file = await lireFile(new Request(url("/api/clone/a-valider"), { headers: ORIGINE }));
    expect((await file.json())[0].photos.liste).toEqual(suite(3));
    const suivre = (i: string) => lireEnvoi(new Request(url(`/api/clone/a-valider/${i}/photos`), { headers: ORIGINE }), de({ id: i }) as never);
    porte.reponse = () => Response.json({ envoi: { etat: "ajoutees", faites: 3, total: 3, jeton: "x" } });
    const r = await suivre("7");
    expect([r.headers.get("cache-control"), await r.json()]).toEqual(["no-store", { envoi: { etat: "ajoutees", faites: 3, total: 3 } }]);
    expect((await suivre("7x")).status).toBe(404);
    porte.reponse = () => Response.json({ erreur: "introuvable" }, { status: 404 });
    expect((await suivre("8")).status).toBe(404);
    etat.titulaire = null;
    expect((await suivre("7")).status).toBe(401);
  });
});

describe("la croix « Écarter », sur toutes les cartes", () => {
  const autres = [
    { outil: "archiver_mail", domaine: "mails", apercu: { outil: "archiver_mail", mail: { de: { adresse: "a@exemple.test", nom: "Anna" }, sujet: "Bonjour" } } },
    { outil: "envoyer_mail", domaine: "mails", apercu: { outil: "envoyer_mail", a: { adresse: "a@exemple.test", nom: "Anna" }, sujet: "Bonjour", corps: "Oui.", reponseA: null } },
    { outil: "creer_evenement", domaine: "agenda", apercu: { outil: "creer_evenement", titre: "Visite", debut: "2027-01-05T10:00:00Z", fin: "2027-01-05T11:00:00Z", avec: [] } },
  ];
  it("présente une fois, après les boutons dans l'ordre du clavier, et jamais en toutes lettres", () => {
    for (const a of autres) {
      const html = ecran(carteLue(undefined, { ...a, photos: undefined }));
      expect(html.match(new RegExp(CROIX, "g")), a.outil).toHaveLength(1);
      expect(html, a.outil).not.toContain(">Écarter<");
      const detail = html.slice(html.indexOf("<section"), html.indexOf("</section>"));
      expect(detail.slice(detail.indexOf(CROIX)).match(/<button/g), a.outil).toBeNull();
    }
  });
});
