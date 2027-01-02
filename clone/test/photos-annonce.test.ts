// Les photos d'une annonce, de la console jusqu'au système de l'agence (commun/photos.ts, src/titulaire/photos.ts,
// photos-envoi.ts) : déposées une à une sans leurs métadonnées, portées par un message, proposées, envoyées après le « oui »
// seulement, une par une, puis rattachées en une fois ; ce qui arrête l'envoi et sa reprise ; ce qui s'efface, et quand.

import { env, evictDurableObject, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BORNES_PHOTOS, IDENTIFIANT_PHOTO } from "../commun/photos";
import { signer } from "../src/porte/session";
import { instanceDe } from "../src/porte/instances";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import { pointDuJour } from "../src/titulaire/echeances";
import { releve as releveDe } from "../src/titulaire/lectures";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { menage } from "../src/titulaire/photos";
import { purger as purgerReprises } from "../src/titulaire/reprise";
import { INDEX, MIGRATIONS, PREUVES, SCHEMA, VERSION_SCHEMA } from "../src/titulaire/schema";
import { identifiantDuOui } from "../src/titulaire/validation";
import { appel, dans, inscrire, jouer, journal, toutDechiffre, viderJournaux } from "./c3-outils";
import { contient, jpeg, png, POSITION, signes, vignetteJpeg } from "./photos-fichiers";

type Json = Record<string, any>;
type Titulaire = { jeton: string; titulaire: string };
type Titulaires = typeof env.TITULAIRES extends DurableObjectNamespace<infer O> ? O : never;

const CLE = { adresse: "https://courtiers.agence-essai.ch/v1", cle: "cle-essai-agence-0123456789-abcdefghij" };
const AJOUTER = "t_k-agence__ajouter_photos";
const REFERENCE = "LUT-1";
const HEURE = 3600_000;
const regler = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const suites = (...l: [string, unknown][]) => regler({ agSuite: l.map(([geste, rend]) => ({ geste, rend })) });
const lignes = (t: Titulaire, q: string, ...p: unknown[]) => dans(t.titulaire, async (m) => m.sql(q, ...p)) as Promise<Json[]>;

async function branche(courriel: string): Promise<Titulaire> {
  const t = (await inscrire(courriel)) as Titulaire;
  expect((await appel("/applications/cle", t.jeton, { application: "agence", cle: CLE })).statut).toBe(201);
  await viderJournaux();
  return t;
}
/** Déposer une photo comme la console : un corps multipart, « photo » et « vignette ». */
async function deposerBrut(jeton: string, champs: [string, Uint8Array<ArrayBuffer> | string][], agent = 1) {
  const f = new FormData();
  for (const [nom, v] of champs) f.append(nom, typeof v === "string" ? v : new File([v], "IMG_0001.jpg", { type: "application/octet-stream" }));
  const r = await SELF.fetch(`https://clone.megga.ai/agents/${agent}/photos`, { method: "POST", headers: { authorization: `Bearer ${jeton}` }, body: f });
  return { statut: r.status, corps: (await r.json()) as Json };
}
const deposer = (jeton: string, photo: Uint8Array<ArrayBuffer>, vignette = vignetteJpeg(), agent = 1) => deposerBrut(jeton, [["photo", photo], ["vignette", vignette]], agent);
/** Plusieurs photos, chacune reconnaissable à un octet de son image. */
async function deposees(t: Titulaire, n: number, agent = 1): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const r = await deposer(t.jeton, jpeg({ marque: 20 + i, orientation: 6 }), vignetteJpeg(48, 64), agent);
    expect(r.statut, JSON.stringify(r.corps)).toBe(201);
    ids.push(r.corps.photo.id);
  }
  return ids;
}
async function octets(jeton: string, chemin: string) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, { headers: { authorization: `Bearer ${jeton}` } });
  return { statut: r.status, entetes: r.headers, octets: new Uint8Array(await r.arrayBuffer()) };
}
const message = (t: Titulaire, corps: Json, chemin = "/messages") => appel(chemin, t.jeton, corps);
const ajouter = (photos: unknown, reference = REFERENCE) => `SUITE ${JSON.stringify([[AJOUTER, { reference_bien: reference, photos }]])}`;
/** Un message avec des photos, et le modèle qui propose de les ajouter : la carte. */
async function proposee(t: Titulaire, n = 2): Promise<{ id: number; photos: string[] }> {
  const photos = await deposees(t, n);
  const r = await message(t, { texte: ajouter(photos), photos });
  expect(r.corps.actions?.map((x: Json) => x.decision), JSON.stringify(r.corps)).toEqual(["proposer"]);
  const [v] = (await appel("/a-valider", t.jeton)).corps as Json[];
  return { id: v.id, photos };
}
const carte = async (t: Titulaire, id: number) => ((await appel("/a-valider", t.jeton)).corps as Json[]).find((v) => v.id === id);
const trancherAvec = async (t: Titulaire, id: number, corps: Json) => appel(`/a-valider/${id}`, await signer(env.CLE_SESSION, t.titulaire, "europe", Date.now(), { f: Date.now() - 60_000 }), corps);
/** Comme la carte : un « oui » porte les photos qu'elle montre. */
const trancher = async (t: Titulaire, id: number, corps: Json) => {
  const [l] = corps.decision === "oui" ? await lignes(t, "SELECT photos FROM photos_envois WHERE proposition = ?", id) : [];
  return trancherAvec(t, id, l ? { ...corps, photos: JSON.parse(l.photos) } : corps);
};
const suivi = async (t: Titulaire, id: number) => (await appel(`/a-valider/${id}/photos`, t.jeton)).corps.envoi as Json | null;
/** Une étape de l'envoi passe par le réseau d'essai : plus d'une seconde sur une machine chargée, moins que la première reprise (5 s). */
const LAISSER_PARTIR = { timeout: 4000 };
/** L'envoi mené jusqu'à ce qu'il s'arrête, sans attendre l'heure de ses reprises. */
async function mener(t: Titulaire, id: number) {
  await jouer(t.titulaire, "photos_envoi");
  return suivi(t, id);
}
/** Ce que le service a reçu : les fichiers, puis les gestes qui écrivent. */
const fichiers = async () => ((await journal()) as unknown as Json[]).filter((x) => x.chemin === "/v1/courtier/fichiers");
const gestes = async () =>
  ((await journal()) as unknown as Json[]).filter((x) => x.chemin === "/v1/courtier").map((x) => ({ ...JSON.parse(x.corps), accord: x.accord })).filter((x) => x.method === "tools/call")
    .map((x) => ({ geste: x.params.name as string, args: x.params.arguments as Json, accord: x.accord as string | undefined }));
const ajouts = async () => (await gestes()).filter((x) => x.geste === "ajouter_photos");
/** La marque de chaque fichier reçu (photos-fichiers.ts, balayage). */
const marques = async () => (await fichiers()).map((x) => Uint8Array.from(atob(x.octets), (c) => c.charCodeAt(0)).at(-4)! - 20);
const reglage = (t: Titulaire, cle: string, valeur: string) => dans(t.titulaire, async (m) => (m as unknown as { poser(c: string, v: string): void }).poser(cle, valeur));
const redemarrer = async (t: Titulaire) => evictDurableObject(await instanceDe(env, t.titulaire, "europe"));
/** Des lignes de photos sans image, d'un coup. */
const garderBeaucoup = (t: Titulaire, n: number, depuis: number) =>
  lignes(
    t,
    `INSERT INTO photos (id, agent, type, taille, largeur, hauteur, vignette, echange, depuis, original, vignette_c)
     WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) SELECT 'essai' || i, 1, 'image/jpeg', 1, 4, 3, 1, 1, ? + i, 1, x'00' FROM n`,
    n, depuis,
  );
/** Du temps passe pour les photos ; le ménage est joué. */
async function vieillir(t: Titulaire, ms: number) {
  await dans(t.titulaire, async (m) => m.sql("UPDATE photos SET depuis = depuis - ?", ms));
  await jouer(t.titulaire, "photos_menage", 1);
}

beforeEach(async () => {
  await viderJournaux();
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
  // Un fichier d'essais n'a que cinquante inscriptions au mois (PLACES_GRATUITES, vitest.config.ts) : chaque essai rend les siennes.
  await env.ANNUAIRE.prepare("UPDATE titulaires SET cree_le = 0").run();
});

describe("déposer une photo", () => {
  it("la position, l'appareil et les légendes disparaissent avant d'être gardés ; l'original et la petite image se relisent, chiffrés au repos", async () => {
    const t = (await inscrire("photos-depot@exemple.fr")) as Titulaire;
    const r = await deposer(t.jeton, jpeg({ orientation: 6 }), vignetteJpeg(48, 64));
    expect(r).toEqual({ statut: 201, corps: { photo: { id: expect.stringMatching(IDENTIFIANT_PHOTO), largeur: 300, hauteur: 400 } } });
    for (const chemin of [`/photos/${r.corps.photo.id}`, `/photos/${r.corps.photo.id}/vignette`]) {
      const o = await octets(t.jeton, chemin);
      expect(o.statut).toBe(200);
      expect(Object.fromEntries(["content-type", "cache-control", "x-content-type-options", "content-security-policy"].map((k) => [k, o.entetes.get(k)]))).toEqual({
        "content-type": "image/jpeg", "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox",
      });
      for (const x of [POSITION, "APPAREIL-ESSAI-1", "LEGENDE-ESSAI", "COLLE-APRES-LA-FIN"]) expect(contient(o.octets, x), String(x)).toBe(false);
      expect(contient(o.octets, "profil-de-couleur-essai")).toBe(true);
    }
    // Ce qui est écrit dans la base ne se lit pas sans la clé.
    const bruts = await dans(t.titulaire, async (m) => m.sql("SELECT octets_c AS o FROM photos_parts UNION ALL SELECT vignette_c FROM photos").map((x) => new Uint8Array(x.o as ArrayBuffer)));
    expect(bruts).toHaveLength(2);
    for (const o of bruts) expect(contient(o, "profil-de-couleur-essai")).toBe(false);
  });

  it("un PNG passe ; une photo de 15 000 000 octets aussi, en morceaux, et revient entière", async () => {
    const t = (await inscrire("photos-tailles@exemple.fr")) as Titulaire;
    expect((await deposer(t.jeton, png(40, 30))).corps.photo).toMatchObject({ largeur: 40, hauteur: 30 });
    const r = await deposer(t.jeton, jpeg({ poids: BORNES_PHOTOS.octets }));
    expect(r.statut).toBe(201);
    const o = await octets(t.jeton, `/photos/${r.corps.photo.id}`);
    expect(o.octets.length).toBeGreaterThan(14_999_000);
    expect([...o.octets.slice(-2)]).toEqual([0xff, 0xd9]);
  });

  it("chaque refus a son code et son statut, et rien n'est gardé", async () => {
    const t = (await inscrire("photos-refus@exemple.fr")) as Titulaire;
    const v = vignetteJpeg();
    const cas: [string, [string, Uint8Array<ArrayBuffer> | string][], number, string][] = [
      ["vide", [["photo", new Uint8Array(0)], ["vignette", v]], 400, "piece_vide"],
      ["un octet de trop", [["photo", jpeg({ poids: BORNES_PHOTOS.octets + 1 })], ["vignette", v]], 413, "piece_trop_grande"],
      ["bien trop lourde", [["photo", jpeg({ poids: BORNES_PHOTOS.octets + 1_000_000 })], ["vignette", v]], 413, "piece_trop_grande"],
      ["trop de points", [["photo", jpeg({ largeur: 10_001, hauteur: 10_000 })], ["vignette", v]], 413, "piece_trop_grande"],
      ["un côté trop long", [["photo", jpeg({ largeur: 20_001, hauteur: 10 })], ["vignette", v]], 413, "piece_trop_grande"],
      ["un autre type", [["photo", Uint8Array.from(signes("GIF89a et la suite"))], ["vignette", v]], 415, "type_refuse"],
      ["illisible", [["photo", jpeg().slice(0, 300)], ["vignette", v]], 422, "image_illisible"],
      ["sans petite image", [["photo", jpeg()]], 400, "corps_invalide"],
      ["petite image trop grande", [["photo", jpeg()], ["vignette", vignetteJpeg(641, 10)]], 400, "corps_invalide"],
      ["petite image trop lourde", [["photo", jpeg()], ["vignette", jpeg({ largeur: 64, hauteur: 48, poids: 200 * 1024 + 1 })]], 400, "corps_invalide"],
      ["petite image en PNG", [["photo", jpeg()], ["vignette", png(64, 48)]], 400, "corps_invalide"],
      ["un champ en trop", [["photo", jpeg()], ["vignette", v], ["texte", "bonjour"]], 400, "corps_invalide"],
      ["deux photos", [["photo", jpeg()], ["photo", jpeg()]], 400, "corps_invalide"],
      ["du texte au lieu d'un fichier", [["photo", "bonjour"], ["vignette", v]], 400, "corps_invalide"],
    ];
    for (const [quoi, champs, statut, code] of cas) expect(await deposerBrut(t.jeton, champs), quoi).toEqual({ statut, corps: { erreur: code, champ: "pieces" } });
    expect((await deposerBrut(t.jeton, [["photo", jpeg()], ["vignette", v]], 99)).statut).toBe(404);
    expect((await appel("/agents/1/photos", t.jeton, { photo: "x" })).statut).toBe(400);
    expect(await lignes(t, "SELECT (SELECT COUNT(*) FROM photos) AS photos, (SELECT COUNT(*) FROM photos_parts) AS parts")).toEqual([{ photos: 0, parts: 0 }]);
  });

  it("la place du compte est partagée avec les documents : pleine, la photo est refusée", async () => {
    const t = (await inscrire("photos-place@exemple.fr")) as Titulaire;
    await deposees(t, 1);
    await dans(t.titulaire, async (m) => m.sql("UPDATE photos SET taille = 10000000000"));
    expect(await deposer(t.jeton, jpeg())).toEqual({ statut: 413, corps: { erreur: "trop_de_documents_compte", champ: "pieces" } });
  });

  it("5 000 photos gardées par compte, au plus ; une effacée rend sa place", async () => {
    const t = (await inscrire("photos-nombre@exemple.fr")) as Titulaire;
    await garderBeaucoup(t, 4999, Date.now());
    const [id] = await deposees(t, 1);
    expect(await deposer(t.jeton, jpeg())).toEqual({ statut: 413, corps: { erreur: "trop_de_documents_compte", champ: "pieces" } });
    expect((await appel(`/photos/${id}`, t.jeton, undefined, "DELETE")).statut).toBe(200);
    await deposees(t, 1);
  });

  it("la petite image a les proportions de la photo vue, à un pixel près de chaque côté", async () => {
    const t = (await inscrire("photos-proportions@exemple.fr")) as Titulaire;
    type Cotes = [number, number];
    const cas: [string, Uint8Array<ArrayBuffer>, Cotes[], Cotes[]][] = [
      ["paysage", jpeg({ largeur: 4032, hauteur: 3024 }), [[640, 480], [640, 479], [640, 481], [320, 240], [160, 120]], [[640, 470], [480, 640], [480, 480]]],
      ["portrait tourné par l'Exif", jpeg({ largeur: 4032, hauteur: 3024, orientation: 6 }), [[480, 640], [479, 640], [481, 640]], [[640, 480], [470, 640]]],
      ["côtés impairs", jpeg({ largeur: 3999, hauteur: 2251 }), [[640, 360], [320, 180]], [[640, 352]]],
      ["panorama", jpeg({ largeur: 20_000, hauteur: 3000 }), [[640, 96], [160, 24]], [[640, 100], [96, 640]]],
      ["panorama d'un pixel de haut une fois réduit", jpeg({ largeur: 20_000, hauteur: 10 }), [[640, 1]], [[640, 3]]],
      ["plus petite que la borne", jpeg({ largeur: 31, hauteur: 17 }), [[31, 17]], [[17, 31]]],
    ];
    for (const [quoi, photo, bonnes, fausses] of cas) {
      for (const c of bonnes) expect((await deposer(t.jeton, photo, vignetteJpeg(...c))).statut, `${quoi} ${c}`).toBe(201);
      for (const c of fausses) expect(await deposer(t.jeton, photo, vignetteJpeg(...c)), `${quoi} ${c}`).toEqual({ statut: 400, corps: { erreur: "corps_invalide", champ: "pieces" } });
    }
    // Un PNG qui porte une orientation : le navigateur a pu l'appliquer à la petite image.
    for (const c of [[64, 48], [48, 64]] as Cotes[]) expect((await deposer(t.jeton, png(400, 300), vignetteJpeg(...c))).statut, `PNG ${c}`).toBe(201);
    expect((await deposer(t.jeton, png(400, 300), vignetteJpeg(64, 64))).statut).toBe(400);
  });

  it("trois dépôts en cours ou en attente au plus : au-delà, 429 et rien n'est écrit ; finis, la place revient", async () => {
    const t = (await inscrire("photos-attente@exemple.fr")) as Titulaire;
    const moi = await instanceDe(env, t.titulaire, "europe");
    const un = (o: Titulaires) => o.deposerPhoto(1, { photo: jpeg(), vignette: vignetteJpeg() }) as Promise<Json>;
    const r = await runInDurableObject(moi, (o) => Promise.all([un(o), un(o), un(o), un(o), un(o)]));
    expect(r.filter((x) => "photo" in x)).toHaveLength(3);
    expect(r.filter((x) => !("photo" in x))).toEqual(Array(2).fill({ statut: 429, erreur: "trop de messages : réessayez dans une minute" }));
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM photos")).toEqual([{ n: 3 }]);
    // Un refus rend sa place aussi.
    for (let i = 0; i < 4; i++) expect(await moi.deposerPhoto(1, { photo: new Uint8Array(0), vignette: vignetteJpeg() })).toMatchObject({ erreur: "piece_vide" });
    expect(await runInDurableObject(moi, un)).toHaveProperty("photo");
  });

  it("retirée tant qu'aucun message ne la porte ; ensuite, 409", async () => {
    const t = (await inscrire("photos-retirer@exemple.fr")) as Titulaire;
    const [a, b] = await deposees(t, 2);
    expect(await appel(`/photos/${a}`, t.jeton, undefined, "DELETE")).toEqual({ statut: 200, corps: { ok: true } });
    expect((await octets(t.jeton, `/photos/${a}/vignette`)).statut).toBe(404);
    expect((await appel(`/photos/${a}`, t.jeton, undefined, "DELETE")).statut).toBe(404);
    expect((await message(t, { texte: "Bonjour", photos: [b] })).statut).toBe(200);
    expect((await appel(`/photos/${b}`, t.jeton, undefined, "DELETE")).statut).toBe(409);
    expect((await octets(t.jeton, `/photos/${b}`)).statut).toBe(200);
  });
});

describe("à un seul titulaire, à un seul agent", () => {
  it("un autre titulaire ne lit, ne retire ni ne joint une photo ; sans session, rien", async () => {
    const t = (await inscrire("photos-a@exemple.fr")) as Titulaire;
    const autre = (await inscrire("photos-b@exemple.fr")) as Titulaire;
    const [id] = await deposees(t, 1);
    for (const chemin of [`/photos/${id}`, `/photos/${id}/vignette`]) {
      expect((await octets(autre.jeton, chemin)).statut).toBe(404);
      expect((await SELF.fetch(`https://clone.megga.ai${chemin}`)).status).toBe(401);
    }
    expect((await appel(`/photos/${id}`, autre.jeton, undefined, "DELETE")).statut).toBe(404);
    expect((await message(autre, { texte: "Bonjour", photos: [id] })).statut).toBe(404);
    expect(await lignes(autre, "SELECT COUNT(*) AS n FROM echanges WHERE auteur = 'titulaire'")).toEqual([{ n: 0 }]);
    expect((await octets(t.jeton, `/photos/${id}`)).statut).toBe(200);
  });

  it("les photos d'un agent ne se joignent ni ne se proposent chez un autre", async () => {
    const t = await branche("photos-agents@exemple.fr");
    const a = (await appel("/agents", t.jeton, { prenom: "Margaux", specialite: { libre: "Annonces" }, outils: [...OUTILS_AGENT] })).corps.id as number;
    const [aElle] = await deposees(t, 1, a);
    const [auClone] = await deposees(t, 1);
    expect((await message(t, { texte: "Bonjour", photos: [aElle] })).statut).toBe(404);
    expect((await message(t, { texte: "Bonjour", photos: [auClone] }, `/agents/${a}/messages`)).statut).toBe(404);
    expect((await message(t, { texte: "Bonjour", photos: [aElle] }, `/agents/${a}/messages`)).statut).toBe(200);
    // Le modèle du clone qui nommerait la photo de l'agent : refusé, rien n'est proposé.
    const r = await message(t, { texte: ajouter([aElle]) });
    expect(r.corps.actions).toEqual([expect.objectContaining({ decision: "refuser" })]);
    expect((await appel("/a-valider", t.jeton)).corps).toEqual([]);
  });
});

describe("le débit des lectures", () => {
  it("les photos et leur suivi ont leur propre borne : des dizaines de lectures ne ferment pas le reste ; au-delà, 429", async () => {
    const t = await branche("photos-debit@exemple.fr");
    const { id, photos } = await proposee(t, 1);
    const chemins = [`/photos/${photos[0]}/vignette`, `/photos/${photos[0]}`, `/a-valider/${id}/photos`];
    for (let i = 0; i < 80; i++) expect((await octets(t.jeton, chemins[i % 3])).statut, `lecture ${i}`).toBe(200);
    expect((await appel("/a-valider", t.jeton)).statut).toBe(200);
    // Seules ces trois lectures : une écriture sur le même chemin compte avec le reste.
    let n = 80;
    while (n < 700 && (await octets(t.jeton, chemins[0])).statut === 200) n++;
    expect(n).toBeGreaterThanOrEqual(300);
    expect(n).toBeLessThan(700);
    expect((await appel("/a-valider", t.jeton)).statut).toBe(200);
    expect((await SELF.fetch(`https://clone.megga.ai${chemins[0]}`)).status).toBe(401);
  });
});

describe("le message", () => {
  it("les photos restent à leur message, avec ou sans texte ; le modèle lit leur nombre et leurs identifiants, jamais une image", async () => {
    const t = (await inscrire("photos-message@exemple.fr")) as Titulaire;
    const ids = await deposees(t, 2);
    expect((await message(t, { texte: "Deux vues du salon", photos: ids })).statut).toBe(200);
    expect((await message(t, { photos: [ids[1]] })).statut).toBe(200);
    const l = ((await appel("/conversation", t.jeton)).corps as Json[]).filter((e) => e.auteur === "titulaire");
    const vue = (id: string) => ({ id, largeur: 300, hauteur: 400 });
    expect(l.map((e) => [e.texte, e.photos])).toEqual([["Deux vues du salon", ids.map(vue)], ["", [vue(ids[1])]]]);
    const vers = ((await journal()) as unknown as Json[]).filter((x) => x.corps.includes("Photos attached by the user"));
    expect(vers.length).toBeGreaterThan(0);
    expect(vers[0].corps).toContain(`Photos attached by the user: 2, in this order: ${ids.join(", ")}.`);
    for (const x of (await journal()) as unknown as Json[]) expect(x.corps).not.toMatch(/"type":"image|inlineData|image_url/);
  });

  it("avec une pièce jointe, dans le même formulaire", async () => {
    const t = (await inscrire("photos-pieces@exemple.fr")) as Titulaire;
    const ids = await deposees(t, 1);
    const f = new FormData();
    f.append("texte", "La note et la photo");
    f.append("photos", JSON.stringify(ids));
    f.append("pieces", new File(["Une note de visite."], "note.txt", { type: "text/plain" }));
    const r = await SELF.fetch("https://clone.megga.ai/messages", { method: "POST", headers: { authorization: `Bearer ${t.jeton}` }, body: f });
    expect(r.status, await r.clone().text()).toBe(200);
    const [e] = ((await appel("/conversation", t.jeton)).corps as Json[]).filter((x) => x.auteur === "titulaire");
    expect(e).toMatchObject({ photos: [{ id: ids[0] }], pieces: [{ nom: "note.txt" }] });
  });

  it("plus de vingt, en double, mal écrites, inconnues, effacées : refusé, rien n'est gardé et les autres restent retirables", async () => {
    const t = (await inscrire("photos-liste@exemple.fr")) as Titulaire;
    const [id] = await deposees(t, 1);
    const inconnue = `ph${"b".repeat(24)}`;
    expect(await message(t, { texte: "a", photos: Array.from({ length: 21 }, () => id) })).toEqual({ statut: 400, corps: { erreur: "trop_de_pieces", champ: "pieces" } });
    for (const photos of [[], [id, id], ["x"], [1], "x", { 0: id }]) expect((await message(t, { texte: "a", photos })).statut, JSON.stringify(photos)).toBe(400);
    expect((await message(t, { texte: "a", photos: [id, inconnue] })).statut).toBe(404);
    expect((await message(t, { texte: "" })).statut).toBe(400);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM echanges WHERE auteur = 'titulaire'")).toEqual([{ n: 0 }]);
    expect((await appel(`/photos/${id}`, t.jeton, undefined, "DELETE")).statut).toBe(200);
  });
});

describe("la proposition", () => {
  it("la carte porte les photos dans l'ordre, la référence et celles de l'annonce ; rien n'est parti ; jamais en lot", async () => {
    const t = await branche("photos-carte@exemple.fr");
    const { id, photos } = await proposee(t, 3);
    const v = (await carte(t, id))!;
    expect(v.photos).toEqual({ reference: REFERENCE, liste: photos.map((x) => ({ id: x, largeur: 300, hauteur: 400 })), deja: 1, envoi: null });
    expect(v.lot).toBe(false);
    expect((await gestes()).map((x) => x.geste)).toEqual(["lister_medias"]);
    expect(await fichiers()).toEqual([]);
    expect(await suivi(t, id)).toBeNull();
    // Le lot, par un client qui le demanderait quand même.
    expect((await appel("/a-valider/lot", t.jeton, { domaine: v.domaine, genre: v.genre, ids: [id] })).corps.valides ?? []).toEqual([]);
    await expect(dans(t.titulaire, async (m) => m.sql("SELECT etat FROM a_valider WHERE id = ?", id))).resolves.toEqual([{ etat: "en_attente" }]);
    expect(await fichiers()).toEqual([]);
  });

  it("une annonce inconnue, celle d'un collègue, ou pleine : rien n'est proposé ; sans réponse du service, la carte ne dit pas le nombre", async () => {
    const t = await branche("photos-annonces@exemple.fr");
    const photos = await deposees(t, 2);
    const media = (n: number, sienne = true) => ({ trouve: true, reference_bien: REFERENCE, version: 3, sienne, photos: Array.from({ length: n }, () => ({ fichier: "f0a1b2c3d4e5f6a7b", octets: 10, largeur: 4, hauteur: 3 })), videos: [], documents: [] });
    for (const r of [{ trouve: false, motif: "introuvable" }, media(1, false), media(79)]) {
      await regler({ agRendus: { lister_medias: r } });
      expect((await message(t, { texte: ajouter(photos), photos })).corps.actions, JSON.stringify(r).slice(0, 60)).toEqual([expect.objectContaining({ decision: "refuser" })]);
    }
    for (const liste of [[...photos, photos[0]], [], ["ph"], "x"]) expect((await message(t, { texte: ajouter(liste) })).corps.actions, JSON.stringify(liste)).toEqual([expect.objectContaining({ decision: "refuser" })]);
    expect((await appel("/a-valider", t.jeton)).corps).toEqual([]);
    await regler({ agRendus: { lister_medias: media(78) } });
    await message(t, { texte: ajouter(photos), photos });
    await regler({ agRendus: {}, agSuite: [{ geste: "lister_medias", rend: 503 }] });
    const autres = await deposees(t, 2);
    await message(t, { texte: ajouter(autres), photos: autres });
    expect(((await appel("/a-valider", t.jeton)).corps as Json[]).map((v) => v.photos.deja)).toEqual([78, null]);
  });
});

describe("deux cartes pour la même annonce", () => {
  it("une photo déjà dans une carte ouverte pour cette annonce ne se propose pas deux fois ; une autre annonce ou d'autres photos, oui", async () => {
    const t = await branche("photos-deux-cartes@exemple.fr");
    const { id, photos } = await proposee(t, 2);
    const [neuve] = await deposees(t, 1);
    await viderJournaux();
    const decisions = async (l: string[], reference = REFERENCE) => (await message(t, { texte: ajouter(l, reference), photos: l })).corps.actions.map((x: Json) => x.decision);
    for (const l of [photos, [neuve, photos[1]], [photos[0]]]) expect(await decisions(l), l.join()).toEqual(["refuser"]);
    expect((await appel("/a-valider", t.jeton)).corps).toHaveLength(1);
    expect(await gestes()).toEqual([]);
    expect(((await journal()) as unknown as Json[]).some((x) => x.corps.includes("Not done, nothing was proposed: some of these photos already wait for the user's approval"))).toBe(true);
    expect(await decisions([neuve])).toEqual(["proposer"]);
    expect(await decisions(photos, "LUT-2")).toEqual(["proposer"]);
    // La première close, ses photos se proposent de nouveau.
    await trancher(t, id, { decision: "non" });
    expect(await decisions(photos)).toEqual(["proposer"]);
  });
});

describe("le « oui » porte les photos vues", () => {
  it("une autre liste, un autre ordre ou aucune : 409, et rien ne change ; la même part", async () => {
    const t = await branche("photos-vues@exemple.fr");
    const { id, photos } = await proposee(t, 3);
    const [autre] = await deposees(t, 1);
    const avant = await carte(t, id);
    const fausses = [undefined, [], "x", photos.slice(0, 2), [...photos].reverse(), [...photos.slice(0, 2), autre], [...photos, autre], [...photos, photos[0]], Array.from({ length: 21 }, () => photos[0])];
    for (const l of fausses) expect(await trancherAvec(t, id, { decision: "oui", ...(l === undefined ? {} : { photos: l }) }), JSON.stringify(l)).toEqual({ statut: 409, corps: { erreur: "photos changées : rien ne part" } });
    await jouer(t.titulaire, "photos_envoi");
    expect(await carte(t, id)).toEqual(avant);
    expect(await fichiers()).toEqual([]);
    await suites(["fichiers", 503]);
    expect(await trancherAvec(t, id, { decision: "oui", photos })).toEqual({ statut: 200, corps: { etat: "en_route" } });
    // En route, un « oui » ne relance rien, quelle que soit sa liste.
    expect(await trancherAvec(t, id, { decision: "oui" })).toEqual({ statut: 200, corps: { etat: "en_route" } });
    expect(await mener(t, id)).toEqual({ etat: "ajoutees", faites: 3, total: 3 });
    expect(await ajouts()).toHaveLength(1);
  });

  it("une photo retirée dans une autre fenêtre : la liste d'avant ne part plus, « Réessayer » compris", async () => {
    const t = await branche("photos-vues-retiree@exemple.fr");
    const { id, photos } = await proposee(t, 3);
    await suites(["fichiers", 415]);
    await trancherAvec(t, id, { decision: "oui", photos });
    expect(await mener(t, id)).toMatchObject({ etat: "refusee", photo: photos[0] });
    expect((await trancherAvec(t, id, { decision: "retirer", photo: photos[0] })).statut).toBe(200);
    expect((await trancherAvec(t, id, { decision: "oui", photos })).statut).toBe(409);
    await suites(...Array.from({ length: 4 }, () => ["fichiers", 503] as [string, unknown]));
    await trancherAvec(t, id, { decision: "oui", photos: photos.slice(1) });
    expect(await mener(t, id)).toMatchObject({ etat: "coupee" });
    expect((await trancherAvec(t, id, { decision: "oui", photos })).statut).toBe(409);
    expect((await carte(t, id))!.photos.envoi).toMatchObject({ etat: "coupee" });
    await trancherAvec(t, id, { decision: "oui", photos: photos.slice(1) });
    expect(await mener(t, id)).toMatchObject({ etat: "ajoutees", total: 2 });
  });

  it("le lot et « Tout valider » d'un workflow ne l'envoient jamais", async () => {
    const t = await branche("photos-vues-groupes@exemple.fr");
    const { id } = await proposee(t, 1);
    const [{ tache }] = await lignes(t, "SELECT tache FROM a_valider WHERE id = ?", id);
    await dans(t.titulaire, async (m) => {
      // Le motif d'un réglage, et la tâche d'un workflow : rien d'autre que les photos ne les retient.
      m.sql("UPDATE a_valider SET motif = 'reglage' WHERE id = ?", id);
      m.sql("INSERT INTO workflows (id, workflow, etat, etat_c, cree_le, maj_le) VALUES (?, 'essai', 'en_pause', '', ?, ?)", tache, Date.now(), Date.now());
    });
    await appel("/a-valider/lot", t.jeton, { domaine: "administratif", genre: "engager", ids: [id] });
    await appel("/a-valider/workflow", t.jeton, { workflow: tache, ids: [id] });
    expect(await lignes(t, "SELECT v.etat AS carte, e.etat AS envoi FROM a_valider v JOIN photos_envois e ON e.proposition = v.id")).toEqual([{ carte: "en_attente", envoi: null }]);
    await jouer(t.titulaire, "photos_envoi");
    expect(await fichiers()).toEqual([]);
  });
});

describe("après le « oui »", () => {
  it("répond aussitôt, dépose chaque photo nettoyée puis les rattache en une fois avec l'identifiant de ce « oui » ; la carte part, les originaux aussi", async () => {
    const t = await branche("photos-oui@exemple.fr");
    const { id, photos } = await proposee(t, 3);
    const cree = (await lignes(t, "SELECT cree_le FROM a_valider WHERE id = ?", id))[0].cree_le;
    const accord = await dans(t.titulaire, (m) => identifiantDuOui(m as unknown as VraiMagasin, id, cree));
    await viderJournaux();
    expect(await trancher(t, id, { decision: "oui" })).toEqual({ statut: 200, corps: { etat: "en_route" } });
    expect(await mener(t, id)).toEqual({ etat: "ajoutees", faites: 3, total: 3 });
    expect(await marques()).toEqual([0, 1, 2]);
    for (const x of await fichiers()) {
      const o = Uint8Array.from(atob(x.octets), (c) => c.charCodeAt(0));
      expect(contient(o, POSITION)).toBe(false);
      expect(contient(o, "APPAREIL-ESSAI-1")).toBe(false);
      expect(x).not.toHaveProperty("accord");
    }
    const [a, ...reste] = await ajouts();
    expect(reste).toEqual([]);
    expect(a).toEqual({ geste: "ajouter_photos", args: { reference_bien: REFERENCE, fichiers: [0, 1, 2].map(() => expect.stringMatching(/^f[0-9a-f]{16}$/)) }, accord });
    expect(await carte(t, id)).toBeUndefined();
    expect(await lignes(t, "SELECT etat FROM a_valider WHERE id = ?", id)).toEqual([{ etat: "valide" }]);
    expect(await lignes(t, "SELECT resultat FROM episodes WHERE genre = 'engager'")).toEqual([{ resultat: "valide" }]);
    for (const x of photos) {
      expect((await octets(t.jeton, `/photos/${x}`)).statut).toBe(404);
      expect((await octets(t.jeton, `/photos/${x}/vignette`)).statut).toBe(200);
    }
    // Le Journal : ni la référence, ni les photos, ni les fichiers.
    const garde = (await toutDechiffre(t.titulaire)).episodes;
    expect(garde).toContain("ajouter_photos {}");
    for (const x of [REFERENCE, ...photos, ...a.args.fichiers, accord]) expect(garde).not.toContain(x);
  });

  it("un PNG part en PNG ; une photo de 15 000 000 octets part entière, seule dans son appel", async () => {
    const t = await branche("photos-lourde@exemple.fr");
    const photos = [(await deposer(t.jeton, png(40, 30))).corps.photo.id, (await deposer(t.jeton, jpeg({ poids: BORNES_PHOTOS.octets }))).corps.photo.id];
    await message(t, { texte: ajouter(photos), photos });
    const [{ id }] = (await appel("/a-valider", t.jeton)).corps as Json[];
    await trancher(t, id, { decision: "oui" });
    expect(await mener(t, id)).toEqual({ etat: "ajoutees", faites: 2, total: 2 });
    const l = await fichiers();
    expect(l.map((x) => x.type)).toEqual(["image/png", "image/jpeg"]);
    expect(l[1].taille).toBeGreaterThan(14_999_000);
  });

  it("deux « oui » rapprochés n'envoient qu'une fois", async () => {
    const t = await branche("photos-deux-oui@exemple.fr");
    const { id } = await proposee(t, 2);
    const r = await Promise.all([trancher(t, id, { decision: "oui" }), trancher(t, id, { decision: "oui" })]);
    expect(r[0]).toEqual({ statut: 200, corps: { etat: "en_route" } });
    expect(await mener(t, id)).toMatchObject({ etat: "ajoutees" });
    expect(await marques()).toEqual([0, 1]);
    expect(await ajouts()).toHaveLength(1);
    expect((await trancher(t, id, { decision: "oui" })).statut).toBe(400);
  });

  it("en route, rien d'autre ne se décide (409) ; l'échéance ne ferme pas la carte", async () => {
    const t = await branche("photos-en-route@exemple.fr");
    const { id, photos } = await proposee(t, 2);
    await suites(["fichiers", 503], ["fichiers", 503]);
    await trancher(t, id, { decision: "oui" });
    await expect.poll(async () => (await fichiers()).length, LAISSER_PARTIR).toBe(1);
    for (const d of [{ decision: "non" }, { decision: "modifier", photos: [photos[0]] }, { decision: "retirer", photo: photos[0] }]) expect((await trancher(t, id, d)).statut, d.decision).toBe(409);
    await dans(t.titulaire, async (m) => { m.sql("UPDATE a_valider SET expire_le = ? WHERE id = ?", Date.now() - 1000, id); });
    await jouer(t.titulaire, "expiration", 1);
    expect((await carte(t, id))!.photos.envoi).toMatchObject({ etat: "en_route", faites: 0, total: 2 });
    expect(await mener(t, id)).toMatchObject({ etat: "ajoutees" });
  });

  it("le nombre à valider compte une carte en route après son échéance, partout comme la file", async () => {
    const t = await branche("photos-nombre-a-valider@exemple.fr");
    const { id } = await proposee(t, 1);
    await suites(["fichiers", 503]);
    await trancher(t, id, { decision: "oui" });
    await expect.poll(async () => (await fichiers()).length, LAISSER_PARTIR).toBe(1);
    await dans(t.titulaire, async (m) => m.sql("UPDATE a_valider SET expire_le = ? WHERE id = ?", Date.now() - 1000, id));
    const nombres = async () => {
      const l = (await appel("/a-valider", t.jeton)).corps.length as number;
      const moi = (await appel("/moi", t.jeton)).corps.aValider as number;
      const [releve, texte] = await dans(t.titulaire, async (x) => {
        const m = x as unknown as VraiMagasin;
        await pointDuJour(m);
        const [{ texte_c }] = m.sql<{ texte_c: string }>("SELECT texte_c FROM notifications ORDER BY id DESC LIMIT 1");
        return [releveDe(m).a_valider, await m.d(texte_c, "notifications:texte")] as const;
      });
      return [l, moi, releve, Number(texte.match(/(\d+) attend/)?.[1])];
    };
    expect(await nombres()).toEqual([1, 1, 1, 1]);
    await dans(t.titulaire, async (m) => m.sql("UPDATE photos_envois SET etat = 'coupee'"));
    expect(await nombres()).toEqual([0, 0, 0, 0]);
  });

  it("« modifier » n'envoie que les photos gardées, dans l'ordre donné ; une liste qui n'en vient pas est refusée", async () => {
    const t = await branche("photos-modifier@exemple.fr");
    const { id, photos } = await proposee(t, 3);
    const [autre] = await deposees(t, 1);
    for (const l of [[], [photos[0], photos[0]], [autre], [...photos, autre], undefined]) expect((await trancher(t, id, { decision: "modifier", ...(l ? { photos: l } : {}) })).statut, JSON.stringify(l)).toBe(400);
    expect((await trancher(t, id, { decision: "modifier", corps: "Un autre texte" })).statut).toBe(400);
    expect(await trancher(t, id, { decision: "modifier", photos: [photos[2], photos[0]] })).toEqual({ statut: 200, corps: { etat: "en_route" } });
    expect(await mener(t, id)).toEqual({ etat: "ajoutees", faites: 2, total: 2 });
    expect(await marques()).toEqual([2, 0]);
    expect(await lignes(t, "SELECT etat FROM a_valider WHERE id = ?", id)).toEqual([{ etat: "retouche" }]);
  });

  it("« non » : rien ne part, les originaux s'effacent, le Journal ne dit ni l'annonce ni les photos", async () => {
    const t = await branche("photos-non@exemple.fr");
    const { id, photos } = await proposee(t, 2);
    expect((await trancher(t, id, { decision: "non" })).corps).toEqual({ etat: "refuse" });
    await jouer(t.titulaire, "photos_envoi");
    expect(await fichiers()).toEqual([]);
    for (const x of photos) expect([(await octets(t.jeton, `/photos/${x}`)).statut, (await octets(t.jeton, `/photos/${x}/vignette`)).statut]).toEqual([404, 200]);
    const garde = (await toutDechiffre(t.titulaire)).episodes;
    for (const x of [REFERENCE, ...photos]) expect(garde).not.toContain(x);
    expect((await appel(`/a-valider/${id}/photos`, t.jeton)).statut).toBe(404);
  });
});

describe("une photo refusée par le service", () => {
  it("tout s'arrête, la carte dit laquelle et pourquoi ; retirée, rien ne part ; « Ajouter » n'envoie que ce qui manque", async () => {
    for (const [statut, raison] of [[400, "illisible"], [413, "poids"], [415, "type"]] as const) {
      await viderJournaux();
      const t = await branche(`photos-refusee-${statut}@exemple.fr`);
      const { id, photos } = await proposee(t, 3);
      await suites(["fichiers", "ordinaire"], ["fichiers", statut]);
      await trancher(t, id, { decision: "oui" });
      expect(await mener(t, id)).toEqual({ etat: "refusee", faites: 1, total: 3, photo: photos[1], raison });
      expect(await marques()).toEqual([0, 1]);
      expect((await trancher(t, id, { decision: "retirer", photo: photos[0] })).statut).toBe(400);
      expect(await trancher(t, id, { decision: "retirer", photo: photos[1] })).toEqual({ statut: 200, corps: { etat: "en_attente" } });
      await jouer(t.titulaire, "photos_envoi");
      expect((await carte(t, id))!.photos).toMatchObject({ liste: [{ id: photos[0] }, { id: photos[2] }], envoi: null });
      expect(await marques()).toEqual([0, 1]);
      expect(await ajouts()).toEqual([]);
      await trancher(t, id, { decision: "oui" });
      expect(await mener(t, id)).toEqual({ etat: "ajoutees", faites: 2, total: 2 });
      expect(await marques()).toEqual([0, 1, 2]);
      expect((await ajouts())[0].args.fichiers).toHaveLength(2);
    }
  });

  it("la seule photo ne se retire pas ; « non » reste permis", async () => {
    const t = await branche("photos-seule@exemple.fr");
    const { id, photos } = await proposee(t, 1);
    expect((await trancher(t, id, { decision: "retirer", photo: photos[0] })).statut).toBe(400);
    await suites(["fichiers", 415]);
    await trancher(t, id, { decision: "oui" });
    expect(await mener(t, id)).toMatchObject({ etat: "refusee" });
    expect((await trancher(t, id, { decision: "retirer", photo: photos[0] })).statut).toBe(400);
    expect((await trancher(t, id, { decision: "non" })).corps).toEqual({ etat: "refuse" });
  });
});

describe("un envoi coupé", () => {
  it("le service muet ou occupé : repris quatre fois, puis coupé ; « Réessayer » ne redépose pas celles qu'il a", async () => {
    const t = await branche("photos-coupee@exemple.fr");
    const { id } = await proposee(t, 3);
    await suites(["fichiers", "ordinaire"], ["fichiers", 429], ["fichiers", 503], ["fichiers", "perdu"], ["fichiers", 500]);
    await trancher(t, id, { decision: "oui" });
    expect(await mener(t, id)).toEqual({ etat: "coupee", faites: 1, total: 3 });
    expect(await marques()).toEqual([0, 1, 1, 1, 1]);
    expect(await trancher(t, id, { decision: "oui" })).toEqual({ statut: 200, corps: { etat: "en_route" } });
    expect(await mener(t, id)).toEqual({ etat: "ajoutees", faites: 3, total: 3 });
    expect(await marques()).toEqual([0, 1, 1, 1, 1, 1, 2]);
    expect(await ajouts()).toHaveLength(1);
  });

  it("une instance redémarrée au milieu reprend où elle en était, sans rien doubler", async () => {
    const t = await branche("photos-redemarrage@exemple.fr");
    const { id } = await proposee(t, 3);
    await suites(["fichiers", "ordinaire"], ["fichiers", 503]);
    await trancher(t, id, { decision: "oui" });
    await expect.poll(async () => (await fichiers()).length, LAISSER_PARTIR).toBe(2);
    await redemarrer(t);
    expect(await suivi(t, id)).toMatchObject({ etat: "en_route", faites: 1, total: 3 });
    expect(await mener(t, id)).toMatchObject({ etat: "ajoutees" });
    expect(await marques()).toEqual([0, 1, 1, 2]);
    expect(await ajouts()).toHaveLength(1);
  });

  it("une échéance perdue se retrouve au suivi", async () => {
    const t = await branche("photos-perdue@exemple.fr");
    const { id } = await proposee(t, 1);
    await suites(["fichiers", 503]);
    await trancher(t, id, { decision: "oui" });
    await expect.poll(async () => (await fichiers()).length, LAISSER_PARTIR).toBe(1);
    await expect.poll(async () => (await lignes(t, "SELECT essais FROM photos_envois"))[0].essais, LAISSER_PARTIR).toBe(1);
    await dans(t.titulaire, async (m) => m.sql("DELETE FROM echeances WHERE genre = 'photos_envoi'"));
    expect(await suivi(t, id)).toMatchObject({ etat: "en_route" });
    expect(await mener(t, id)).toMatchObject({ etat: "ajoutees" });
  });

  it("la réponse du rattachement perdue : la même demande, avec le même accord, jamais deux ajouts", async () => {
    const t = await branche("photos-reponse-perdue@exemple.fr");
    const { id, photos } = await proposee(t, 2);
    const perdus = Array.from({ length: 8 }, () => ["ajouter_photos", "perdu"] as [string, unknown]);
    await suites(...perdus);
    await trancher(t, id, { decision: "oui" });
    expect(await mener(t, id)).toEqual({ etat: "coupee", faites: 2, total: 2 });
    // Le service a pu ajouter : la liste ne change plus, même quand l'heure de ses dépôts est passée.
    expect((await trancher(t, id, { decision: "modifier", photos: [photos[0]] })).statut).toBe(409);
    await redemarrer(t);
    await trancher(t, id, { decision: "oui" });
    expect(await mener(t, id)).toMatchObject({ etat: "ajoutees" });
    const l = await ajouts();
    expect(l.length).toBe(9);
    expect(new Set(l.map((x) => JSON.stringify(x))).size).toBe(1);
    expect(await marques()).toEqual([0, 1]);
  });

  it("« non » après une réponse perdue : incertain au Journal, jamais refusé", async () => {
    const t = await branche("photos-incertain@exemple.fr");
    const { id } = await proposee(t, 1);
    await suites(...Array.from({ length: 8 }, () => ["ajouter_photos", "perdu"] as [string, unknown]));
    await trancher(t, id, { decision: "oui" });
    expect(await mener(t, id)).toMatchObject({ etat: "coupee" });
    expect((await trancher(t, id, { decision: "non" })).corps).toEqual({ etat: "incertain" });
    expect((await lignes(t, "SELECT resultat FROM episodes ORDER BY id DESC LIMIT 1"))[0]).toEqual({ resultat: "incertain" });
  });

  it("une réponse perdue, puis le service occupé : il a pu ajouter, « non » est incertain, la liste ne change plus, « Réessayer » aboutit", async () => {
    const t = await branche("photos-perdu-puis@exemple.fr");
    for (const statut of [503, 429, 400]) {
      const suite = () => suites(...Array.from({ length: 5 }, (_, i) => ["ajouter_photos", i < 2 ? "perdu" : statut] as [string, unknown]));
      await viderJournaux();
      const { id, photos } = await proposee(t, 2);
      await suite();
      await trancher(t, id, { decision: "oui" });
      expect(await mener(t, id), String(statut)).toEqual({ etat: "coupee", faites: 2, total: 2 });
      expect((await trancher(t, id, { decision: "modifier", photos: [photos[0]] })).statut, String(statut)).toBe(409);
      await trancher(t, id, { decision: "oui" });
      expect(await mener(t, id), String(statut)).toMatchObject({ etat: "ajoutees" });
      expect(new Set((await ajouts()).map((x) => JSON.stringify(x))).size).toBe(1);
      expect(await marques()).toEqual([0, 1]);

      const c = await proposee(t, 1);
      await suite();
      await trancher(t, c.id, { decision: "oui" });
      expect(await mener(t, c.id)).toMatchObject({ etat: "coupee" });
      expect((await trancher(t, c.id, { decision: "non" })).corps, String(statut)).toEqual({ etat: "incertain" });
    }
  });

  it("occupé dès le premier rattachement, sans réponse perdue : rien n'est parti, « non » reste un refus", async () => {
    const t = await branche("photos-occupe@exemple.fr");
    const { id } = await proposee(t, 1);
    await suites(...Array.from({ length: 4 }, () => ["ajouter_photos", 503] as [string, unknown]));
    await trancher(t, id, { decision: "oui" });
    expect(await mener(t, id)).toMatchObject({ etat: "coupee" });
    expect((await trancher(t, id, { decision: "non" })).corps).toEqual({ etat: "refuse" });
  });

  /** La liaison de l'instance au relais : chaque rattachement arrive, sa réponse ne revient pas ; rendue avec `null`. */
  const liaisonCoupee = (t: Titulaire, message: string | null) =>
    dans(t.titulaire, async (x) => {
      const m = x as unknown as { env: Json; envDEssai?: Json };
      m.envDEssai ??= m.env;
      const vrai = m.envDEssai;
      const relais = new Proxy({}, { get: (_, k) => async (...a: unknown[]) => {
        const r = await vrai.RELAIS[k as string](...a);
        if (k === "appelerApplication") throw new Error(message!);
        return r;
      } });
      m.env = message === null ? vrai : new Proxy(vrai, { get: (e, k) => (k === "RELAIS" ? relais : e[k as string]) });
    });

  it("la liaison coupée pendant le rattachement : il a pu se faire, il est repris avec la même demande, et « non » est incertain", async () => {
    const t = await branche("photos-liaison@exemple.fr");
    for (const panne of ["Network connection lost.", "application : échec de l'appel"]) {
      await viderJournaux();
      const { id, photos } = await proposee(t, 2);
      await liaisonCoupee(t, panne);
      await trancher(t, id, { decision: "oui" });
      expect(await mener(t, id), panne).toEqual({ etat: "coupee", faites: 2, total: 2 });
      expect(await ajouts(), panne).toHaveLength(4);
      expect((await trancher(t, id, { decision: "modifier", photos: [photos[0]] })).statut, panne).toBe(409);
      await liaisonCoupee(t, null);
      await trancher(t, id, { decision: "oui" });
      expect(await mener(t, id), panne).toMatchObject({ etat: "ajoutees" });
      expect(new Set((await ajouts()).map((x) => JSON.stringify(x))).size).toBe(1);

      const c = await proposee(t, 1);
      await liaisonCoupee(t, panne);
      await trancher(t, c.id, { decision: "oui" });
      await mener(t, c.id);
      expect((await trancher(t, c.id, { decision: "non" })).corps, panne).toEqual({ etat: "incertain" });
      await liaisonCoupee(t, null);
    }
  });

  it("la clé refusée au rattachement : rien n'est fait, « non » reste un refus", async () => {
    const t = await branche("photos-cle-rattachement@exemple.fr");
    const { id } = await proposee(t, 1);
    await suites(["fichiers", "ordinaire"], ["ajouter_photos", 403]);
    await trancher(t, id, { decision: "oui" });
    expect(await mener(t, id)).toMatchObject({ etat: "coupee" });
    expect(await ajouts()).toHaveLength(1);
    expect((await trancher(t, id, { decision: "non" })).corps).toEqual({ etat: "refuse" });
  });

  it("coupé, puis relancé après l'échéance d'origine : la demande qui attendait ces photos reprend", async () => {
    const t = await branche("photos-demande@exemple.fr");
    const { id } = await proposee(t, 1);
    const demande = async () => (await lignes(t, "SELECT etat, expire_le FROM reprises"))[0];
    expect((await demande()).etat).toBe("attend");
    await suites(...Array.from({ length: 4 }, () => ["fichiers", 503] as [string, unknown]));
    await trancher(t, id, { decision: "oui" });
    // L'échéance d'origine est proche quand l'envoi se coupe ; elle passe, et la nuit aussi.
    await dans(t.titulaire, async (m) => { for (const x of ["a_valider", "reprises"]) m.sql(`UPDATE ${x} SET expire_le = ?`, Date.now() + 1000); });
    expect(await mener(t, id)).toMatchObject({ etat: "coupee" });
    await dans(t.titulaire, async (m) => purgerReprises(m as unknown as VraiMagasin, Date.now() + HEURE));
    expect((await demande()).etat).toBe("attend");
    await trancher(t, id, { decision: "oui" });
    expect(await mener(t, id)).toMatchObject({ etat: "ajoutees" });
    expect((await demande()).etat).not.toBe("attend");
    expect((await demande()).etat).not.toBe("abandonnee");
  });

  it("le service qui refuse le rattachement : coupé, un échec au Journal ; des fichiers qu'il n'a plus se redéposent", async () => {
    const t = await branche("photos-refus-final@exemple.fr");
    const { id } = await proposee(t, 2);
    await regler({ agRendus: { ajouter_photos: { fait: false, motif: "introuvable" } } });
    await trancher(t, id, { decision: "oui" });
    expect(await mener(t, id)).toEqual({ etat: "coupee", faites: 0, total: 2 });
    expect((await lignes(t, "SELECT resultat FROM episodes ORDER BY id DESC LIMIT 1"))[0]).toEqual({ resultat: "echec" });
    await regler({ agRendus: {} });
    await trancher(t, id, { decision: "oui" });
    expect(await mener(t, id)).toMatchObject({ etat: "ajoutees" });
    expect(await marques()).toEqual([0, 1, 0, 1]);
  });

  it("un dépôt de plus de 23 heures se refait ; la carte ne le compte plus", async () => {
    const t = await branche("photos-vieux-depot@exemple.fr");
    const { id } = await proposee(t, 2);
    await suites(["fichiers", "ordinaire"], ["fichiers", 404]);
    await trancher(t, id, { decision: "oui" });
    expect(await mener(t, id)).toEqual({ etat: "coupee", faites: 1, total: 2 });
    await dans(t.titulaire, async (m) => {
      const [{ deposees_c }] = m.sql("SELECT deposees_c FROM photos_envois");
      const d = JSON.parse(await m.d(deposees_c, "photos_envois:deposees")) as Json;
      for (const x of Object.values(d)) x.le -= 23 * HEURE;
      m.sql("UPDATE photos_envois SET deposees_c = ?", await m.c(JSON.stringify(d), "photos_envois:deposees"));
    });
    expect(await suivi(t, id)).toMatchObject({ etat: "coupee", faites: 0 });
    await trancher(t, id, { decision: "oui" });
    expect(await mener(t, id)).toMatchObject({ etat: "ajoutees" });
    expect(await marques()).toEqual([0, 1, 0, 1]);
  });

  it("la clé refusée pendant l'envoi : coupé, l'application à rebrancher", async () => {
    const t = await branche("photos-cle@exemple.fr");
    const { id } = await proposee(t, 2);
    await regler({ retiree: true });
    await trancher(t, id, { decision: "oui" });
    expect(await mener(t, id)).toMatchObject({ etat: "coupee", faites: 0 });
    expect(await lignes(t, "SELECT etat FROM serveurs WHERE id = 'k-agence'")).toEqual([{ etat: "a_rebrancher" }]);
  });
});

describe("les gardes du « oui », relues à chaque étape", () => {
  /** Une photo déposée, la suivante en attente de sa reprise. */
  async function auMilieu(courriel: string) {
    const t = await branche(courriel);
    const { id, photos } = await proposee(t, 3);
    await suites(["fichiers", "ordinaire"], ["fichiers", 503]);
    await trancher(t, id, { decision: "oui" });
    await expect.poll(async () => (await lignes(t, "SELECT essais FROM photos_envois"))[0].essais, LAISSER_PARTIR).toBe(1);
    return { t, id, photos };
  }

  it("la pause et la coupure par MEGGA arrêtent l'envoi avant la photo suivante ; levées, il reprend", async () => {
    for (const cle of ["pause", "coupe_megga"]) {
      await viderJournaux();
      const { t, id } = await auMilieu(`photos-garde-${cle.replace("_", "-")}@exemple.fr`);
      await reglage(t, cle, "1");
      expect(await mener(t, id), cle).toEqual({ etat: "coupee", faites: 1, total: 3 });
      expect(await marques()).toEqual([0, 1]);
      expect((await trancher(t, id, { decision: "oui" })).statut, cle).toBe(400);
      await reglage(t, cle, "0");
      await trancher(t, id, { decision: "oui" });
      expect(await mener(t, id), cle).toMatchObject({ etat: "ajoutees" });
      expect(await ajouts()).toHaveLength(1);
    }
  });

  it("une règle du titulaire posée pendant l'envoi l'arrête", async () => {
    const { t, id } = await auMilieu("photos-garde-regle@exemple.fr");
    await dans(t.titulaire, async (x) => {
      const m = x as unknown as VraiMagasin;
      m.sql("INSERT INTO regles (texte_c, domaine, motif_c, active, cree_le) VALUES (?, NULL, ?, 1, ?)", await m.c("Jamais LUT-1", "regles:texte"), await m.c("LUT-1", "regles:motif"), Date.now());
    });
    expect(await mener(t, id)).toMatchObject({ etat: "coupee", faites: 1 });
    expect(await ajouts()).toEqual([]);
  });

  it("l'abonnement qui s'arrête pendant l'envoi le coupe ; rétabli, il reprend", async () => {
    const { t, id } = await auMilieu("photos-garde-abonnement@exemple.fr");
    const paiement = (ouvert: boolean) =>
      dans(t.titulaire, async (x) => {
        const m = x as unknown as { env: Json; envDEssai?: Json };
        m.envDEssai ??= m.env;
        const vrai = m.envDEssai;
        m.env = ouvert ? new Proxy(vrai, { get: (e, k) => ({ PAIEMENT: "test", STRIPE_CLE: "rk_test_photos", PAIEMENT_TEST_TITULAIRES: t.titulaire }) [k as string] ?? e[k as string] }) : vrai;
      });
    await paiement(true);
    expect(await mener(t, id)).toEqual({ etat: "coupee", faites: 1, total: 3 });
    expect(await marques()).toEqual([0, 1]);
    await paiement(false);
    await trancher(t, id, { decision: "oui" });
    expect(await mener(t, id)).toMatchObject({ etat: "ajoutees" });
  });

  it("le workflow de la proposition arrêté : elle devient échue, plus rien ne part, les originaux s'effacent", async () => {
    const { t, id, photos } = await auMilieu("photos-garde-workflow@exemple.fr");
    await dans(t.titulaire, async (m) => {
      const [{ tache }] = m.sql("SELECT tache FROM a_valider WHERE id = ?", id);
      m.sql("INSERT INTO workflows (id, workflow, etat, etat_c, cree_le, maj_le) VALUES (?, 'essai', 'abandonnee', '', ?, ?)", tache, Date.now(), Date.now());
    });
    await jouer(t.titulaire, "photos_envoi");
    expect(await lignes(t, "SELECT etat FROM a_valider WHERE id = ?", id)).toEqual([{ etat: "expire" }]);
    expect(await marques()).toEqual([0, 1]);
    expect(await ajouts()).toEqual([]);
    expect((await octets(t.jeton, `/photos/${photos[0]}`)).statut).toBe(404);
  });

  it("un réglage qui laisse agir seul n'envoie pas de photos sans « oui »", async () => {
    const t = await branche("photos-garde-seul@exemple.fr");
    expect((await appel("/autonomie", t.jeton, { domaine: "administratif", genre: "engager", niveau: "agir" }, "PUT")).statut).toBe(200);
    const { id } = await proposee(t, 1);
    expect(await carte(t, id)).toBeDefined();
    expect(await fichiers()).toEqual([]);
  });

  it("chez un agent, l'archive arrête l'envoi", async () => {
    const t = await branche("photos-garde-archive@exemple.fr");
    const { id, photos } = await proposee(t, 2);
    const a = (await appel("/agents", t.jeton, { prenom: "Margaux", specialite: { libre: "Annonces" }, outils: [...OUTILS_AGENT] })).corps.id as number;
    // La proposition passée à cet agent, comme s'il l'avait faite.
    await dans(t.titulaire, async (m) => {
      const [{ tache }] = m.sql("SELECT tache FROM a_valider WHERE id = ?", id);
      m.sql("UPDATE taches SET agent = ? WHERE id = ?", a, tache);
    });
    await suites(["fichiers", 503]);
    await dans(t.titulaire, async (m) => m.sql("UPDATE agents SET archive_le = ? WHERE id = ?", Date.now(), a));
    expect((await trancher(t, id, { decision: "oui" })).statut).toBe(409);
    await dans(t.titulaire, async (m) => m.sql("UPDATE photos_envois SET etat = 'en_route'"));
    expect(await suivi(t, id)).toMatchObject({ etat: "en_route" });
    expect(await mener(t, id)).toMatchObject({ etat: "coupee" });
    expect(await fichiers()).toEqual([]);
    expect((await octets(t.jeton, `/photos/${photos[0]}`)).statut).toBe(200);
  });
});

describe("ce qui s'efface", () => {
  it("une photo qu'aucun message ne porte part après 24 heures ; l'original d'un message jamais proposé après 48", async () => {
    const t = (await inscrire("photos-menage@exemple.fr")) as Titulaire;
    const [seule, portee] = await deposees(t, 2);
    await message(t, { texte: "Bonjour", photos: [portee] });
    const etat = async (id: string) => [(await octets(t.jeton, `/photos/${id}`)).statut, (await octets(t.jeton, `/photos/${id}/vignette`)).statut];
    await vieillir(t, 23 * HEURE);
    expect([await etat(seule), await etat(portee)]).toEqual([[200, 200], [200, 200]]);
    await vieillir(t, 2 * HEURE);
    expect([await etat(seule), await etat(portee)]).toEqual([[404, 404], [200, 200]]);
    await vieillir(t, 24 * HEURE);
    expect(await etat(portee)).toEqual([404, 200]);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM photos_parts")).toEqual([{ n: 0 }]);
    // Sans original, elle ne se joint plus ; le message garde sa petite image.
    expect((await message(t, { texte: "Encore", photos: [portee] })).statut).toBe(404);
    expect(((await appel("/conversation", t.jeton)).corps as Json[]).find((e) => e.auteur === "titulaire")!.photos).toHaveLength(1);
  });

  it("le prochain ménage se trouve quel que soit le nombre de photos gardées", async () => {
    const t = (await inscrire("photos-menage-nombre@exemple.fr")) as Titulaire;
    const depuis = Date.now() - 40 * HEURE;
    await garderBeaucoup(t, 150_000, depuis);
    // Sans message, une photo est due plus tôt que l'original d'un message du même âge.
    await lignes(t, "UPDATE photos SET echange = NULL, depuis = ? WHERE id = 'essai7'", Date.now() - 20 * HEURE);
    await dans(t.titulaire, async (m) => menage(m as unknown as VraiMagasin));
    const [{ quand }] = await lignes(t, "SELECT quand FROM echeances WHERE genre = 'photos_menage'");
    expect(Math.abs(quand - (Date.now() + 4 * HEURE))).toBeLessThan(60_000);
  });

  it("une proposition ouverte tient ses originaux au-delà ; échue, ils partent", async () => {
    const t = await branche("photos-tenues@exemple.fr");
    const { id, photos } = await proposee(t, 1);
    await vieillir(t, 100 * HEURE);
    expect((await octets(t.jeton, `/photos/${photos[0]}`)).statut).toBe(200);
    await dans(t.titulaire, async (m) => { m.sql("UPDATE a_valider SET expire_le = ? WHERE id = ?", Date.now() - 1000, id); });
    await jouer(t.titulaire, "expiration", 1);
    expect(await lignes(t, "SELECT etat FROM a_valider WHERE id = ?", id)).toEqual([{ etat: "expire" }]);
    expect((await octets(t.jeton, `/photos/${photos[0]}`)).statut).toBe(404);
  });

  it("un message effacé avec le temps emporte ses photos ; un agent supprimé, toutes les siennes ; l'export dit celles qui restent", async () => {
    const t = (await inscrire("photos-suppression@exemple.fr")) as Titulaire;
    const a = (await appel("/agents", t.jeton, { prenom: "Margaux", specialite: { libre: "Annonces" }, outils: [...OUTILS_AGENT] })).corps.id as number;
    const [aElle] = await deposees(t, 1, a);
    const [x, y] = await deposees(t, 2);
    await message(t, { texte: "Bonjour", photos: [x] });
    const exporte = (await appel("/export", t.jeton)).corps.photos as Json[];
    expect(exporte.map((p) => [p.id, p.agent, p.original, p.telecharger]).sort()).toEqual([[x, 1, true, `/photos/${x}`], [y, 1, true, `/photos/${y}`], [aElle, a, true, `/photos/${aElle}`]].sort());
    expect((await appel(`/agents/${a}`, t.jeton, undefined, "DELETE")).statut).toBe(200);
    expect((await octets(t.jeton, `/photos/${aElle}/vignette`)).statut).toBe(404);
    await dans(t.titulaire, async (o) => {
      const { effacerEchanges } = await import("../src/titulaire/photos");
      const m = o as unknown as VraiMagasin;
      effacerEchanges(m, m.sql<{ id: number }>("SELECT id FROM echanges WHERE photos IS NOT NULL").map((e) => e.id));
    });
    expect((await lignes(t, "SELECT id FROM photos")).map((l) => l.id)).toEqual([y]);
  });
});

describe("la migration 44 → 45", () => {
  it("la colonne des photos : posée sur une instance au schéma 44, réveillée deux fois ; la conversation d'avant reste", async () => {
    expect(MIGRATIONS[45]).toHaveLength(1);
    expect(PREUVES).toContainEqual([44, "echanges", "photos"]);
    const t = (await inscrire("photos-migration@exemple.fr")) as Titulaire;
    await message(t, { texte: "Bonjour" });
    const avant = (await appel("/conversation", t.jeton)).corps;
    await dans(t.titulaire, async (m) => {
      for (const x of ["photos", "photos_parts", "photos_envois"]) m.sql(`DROP TABLE ${x}`);
      m.sql("ALTER TABLE echanges DROP COLUMN photos");
      m.sql("UPDATE reglages SET valeur = '44' WHERE cle = 'schema'");
    });
    for (let i = 0; i < 2; i++)
      await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (o, etat) => {
        etat.storage.sql.exec(SCHEMA);
        (o as unknown as { migrer(): void }).migrer();
        etat.storage.sql.exec(INDEX);
      });
    expect(await lignes(t, "SELECT valeur FROM reglages WHERE cle = 'schema'")).toEqual([{ valeur: String(VERSION_SCHEMA) }]);
    expect((await appel("/conversation", t.jeton)).corps).toEqual(avant);
    const [id] = await deposees(t, 1);
    expect((await message(t, { texte: "Et une photo", photos: [id] })).statut).toBe(200);
  });
});
