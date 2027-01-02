// Une photo réduite à ce qui s'affiche (src/titulaire/photo-propre.ts) : ce qui reste, ce qui disparaît, ce qui est refusé, et le
// temps tenu par la taille.

import { describe, expect, it } from "vitest";
import { nettoyerPhoto, PhotoIllisible } from "../src/titulaire/photo-propre";
import { balayage, bloc, contient, entete, exif, ihdr, jpeg, LONGITUDE, png, POSITION, PROFIL, segment, signes, SIGNATURE_PNG, TABLE } from "./photos-fichiers";

const CACHES = ["APPAREIL-ESSAI-1", "LEGENDE-ESSAI", "SECONDE-IMAGE", "AUTEUR-ESSAI", "COMMENTAIRE-ESSAI", "COLLE-APRES-LA-FIN", POSITION, LONGITUDE];
const SOI = [0xff, 0xd8];
const EOI = [0xff, 0xd9];
const o = (...l: number[][]) => Uint8Array.from(l.flat());
const illisible = (x: Uint8Array, quoi: string) => expect(() => nettoyerPhoto(x), quoi).toThrow(PhotoIllisible);

describe("un JPEG", () => {
  it("garde l'image, son profil et son orientation ; la position, l'appareil, les légendes et ce qui suit la fin disparaissent", () => {
    const brut = jpeg({ orientation: 6 });
    for (const x of CACHES) expect(contient(brut, x), String(x)).toBe(true);
    const p = nettoyerPhoto(brut)!;
    for (const x of CACHES) expect(contient(p.octets, x), String(x)).toBe(false);
    for (const x of [PROFIL, TABLE, entete(400, 300), balayage()]) expect(contient(p.octets, x)).toBe(true);
    expect([...p.octets.slice(-2)]).toEqual(EOI);
    // Tournée d'un quart : on la voit debout.
    expect(p).toMatchObject({ type: "image/jpeg", largeur: 300, hauteur: 400 });
    // Nettoyée deux fois : la même, orientation comprise.
    expect(nettoyerPhoto(p.octets)).toEqual(p);
  });

  it("chaque orientation : les côtés de la photo vue ; une orientation inconnue n'est pas suivie", () => {
    for (let n = 1; n <= 8; n++) expect(nettoyerPhoto(jpeg({ orientation: n })), String(n)).toMatchObject(n >= 5 ? { largeur: 300, hauteur: 400 } : { largeur: 400, hauteur: 300 });
    for (const n of [0, 9, 200]) expect(nettoyerPhoto(jpeg({ orientation: n }))).toMatchObject({ largeur: 400, hauteur: 300 });
  });

  it("un Exif tronqué ou qui pointe hors de lui-même ne fait rien lire ailleurs", () => {
    for (const x of [exif(6).slice(0, 9), exif(6).slice(0, 15), [...signes("Exif\0\0MM"), 0, 42, 255, 255, 255, 255], [...signes("Exif\0\0MM"), 0, 42, 0, 0, 0, 8, 255, 255]])
      expect(nettoyerPhoto(o(SOI, segment(0xe1, x), TABLE, entete(400, 300), balayage(), EOI))).toMatchObject({ largeur: 400, hauteur: 300 });
  });

  it("le segment qui dit la façon d'écrire les couleurs reste, réécrit", () => {
    const adobe = segment(0xee, [...signes("Adobe"), 0, 100, 1, 2, 3, 4, 2]);
    const p = nettoyerPhoto(o(SOI, adobe, TABLE, entete(40, 30), balayage(), EOI))!;
    expect(contient(p.octets, segment(0xee, [...signes("Adobe"), 0, 100, 0, 0, 0, 0, 2]))).toBe(true);
  });

  it("refuse une photo coupée, deux images, des dimensions nulles, un marqueur inconnu, aucune image", () => {
    const entier = o(SOI, TABLE, entete(400, 300), balayage(), EOI);
    for (let n = 3; n < entier.length; n++) illisible(entier.slice(0, n), `coupée à ${n}`);
    illisible(o(SOI, TABLE, entete(400, 300), entete(400, 300), balayage(), EOI), "deux en-têtes");
    illisible(o(SOI, TABLE, entete(0, 300), balayage(), EOI), "largeur nulle");
    illisible(o(SOI, TABLE, entete(400, 0), balayage(), EOI), "hauteur nulle");
    illisible(o(SOI, TABLE, balayage(), EOI), "balayage sans en-tête");
    illisible(o(SOI, TABLE, entete(400, 300), EOI), "sans balayage");
    illisible(o(SOI, segment(0xc8, [1]), TABLE, entete(400, 300), balayage(), EOI), "marqueur inconnu");
    illisible(o(SOI, [0xff, 0xdb, 0xff, 0xff], [1, 2, 3]), "segment hors du fichier");
  });
});

describe("un PNG", () => {
  it("garde l'image et ses couleurs ; les textes, l'Exif, la date et ce qui suit la fin disparaissent", () => {
    const p = nettoyerPhoto(png())!;
    expect(p).toMatchObject({ type: "image/png", largeur: 400, hauteur: 300 });
    for (const x of ["AUTEUR-ESSAI", "APPAREIL-ESSAI-1", "COLLE-APRES-LA-FIN", "tEXt", "eXIf", "tIME", POSITION]) expect(contient(p.octets, x), String(x)).toBe(false);
    for (const x of ["IHDR", "gAMA", "IDAT", "IEND"]) expect(contient(p.octets, x), x).toBe(true);
    expect(nettoyerPhoto(p.octets)).toEqual(p);
  });

  it("chaque bloc de couleur a la longueur que dit le format, une seule fois ; un profil, quatre mébioctets au plus", () => {
    const avec = (...l: number[][]) => o(SIGNATURE_PNG, ihdr(4, 3), ...l, bloc("IDAT", [1, 2, 3]), bloc("IEND", []));
    const plein = (n: number) => Array.from({ length: n }, (_, i) => i & 127);
    const bornes: [string, number, number][] = [["gAMA", 4, 4], ["cHRM", 32, 32], ["sRGB", 1, 1], ["cICP", 4, 4], ["mDCV", 24, 24], ["cLLI", 8, 8], ["sBIT", 1, 4], ["tRNS", 0, 256], ["iCCP", 0, 4 * 1024 * 1024]];
    for (const [nom, min, max] of bornes) {
      for (const n of new Set([min, max])) expect(contient(nettoyerPhoto(avec(bloc(nom, plein(n))))!.octets, nom), `${nom} de ${n}`).toBe(true);
      if (min) illisible(avec(bloc(nom, plein(min - 1))), `${nom} trop court`);
      illisible(avec(bloc(nom, plein(max + 1))), `${nom} trop long`);
      illisible(avec(bloc(nom, plein(min)), bloc(nom, plein(min))), `${nom} deux fois`);
    }
    illisible(avec(bloc("gAMA", signes("UN TEXTE CACHÉ"))), "un texte");
    // Tous ensemble, chacun une fois.
    expect(nettoyerPhoto(avec(...bornes.map(([nom, min]) => bloc(nom, plein(min)))))).toMatchObject({ largeur: 4, hauteur: 3 });
  });

  it("refuse une somme fausse, un bloc nécessaire inconnu, une image en deux fois, coupée ou absente", () => {
    const S = SIGNATURE_PNG;
    const IDAT = bloc("IDAT", [1, 2, 3]);
    const FIN = bloc("IEND", []);
    const entier = o(S, ihdr(4, 3), IDAT, FIN);
    expect(nettoyerPhoto(entier)).toMatchObject({ largeur: 4, hauteur: 3 });
    for (let n = 8; n < entier.length; n++) illisible(entier.slice(0, n), `coupée à ${n}`);
    illisible(Uint8Array.from(entier, (x, i) => (i === 18 ? x ^ 1 : x)), "somme fausse");
    illisible(o(S, ihdr(4, 3), bloc("XXXX", []), IDAT, FIN), "bloc inconnu");
    illisible(o(S, ihdr(4, 3), IDAT, bloc("tEXt", [1]), IDAT, FIN), "image en deux fois");
    illisible(o(S, ihdr(4, 3), FIN), "sans image");
    illisible(o(S, ihdr(0, 3), IDAT, FIN), "largeur nulle");
    illisible(o(S, IDAT, ihdr(4, 3), FIN), "en-tête tardif");
  });
});

describe("ce qui n'est pas une photo", () => {
  it("un autre type n'est pas lu", () => {
    for (const x of ["GIF89a...", "%PDF-1.7", "RIFF....WEBPVP8 ", "<svg/>", ""]) expect(nettoyerPhoto(Uint8Array.from(signes(x))), x).toBeNull();
  });

  it("des octets hostiles se refusent sans que le temps suive le carré de leur taille", () => {
    const plein = (n: number, x: number) => new Uint8Array(n).fill(x);
    const avec = (tete: number[], n: number, x: number) => { const r = plein(n, x); r.set(tete); return r; };
    const T = 4 * 1024 * 1024;
    const debut = performance.now();
    illisible(avec([...SOI, 0xff], T, 0xff), "que des FF");
    illisible(avec([...SOI, ...TABLE, ...entete(400, 300), ...segment(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0])], T, 0xff), "un balayage sans fin");
    // Des segments minuscules, sans fin.
    const petits = new Uint8Array(T);
    for (let i = 0; i < T; i += 4) petits.set([0xff, 0xfe, 0, 2].slice(0, T - i), i);
    petits.set(SOI);
    illisible(o(SOI, [...petits.slice(4, 400_000)]), "trop de segments");
    expect(performance.now() - debut).toBeLessThan(5_000);
  });
});
