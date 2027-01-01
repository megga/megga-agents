// Le lot S2e du plan 29 : la console bâtit les formes des clés avec une copie du constructeur du clone (src/lib/clone-formes.ts,
// copie de clone/commun/formes.ts). Cet essai les compare, pour chaque déclaration des fichiers des applications (les formes
// des clés, et les identifiants des correspondances), sur les sondes partagées avec l'essai figé du clone ; et il vérifie que
// champsVus garde une déclaration bien formée et écarte les autres.

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { champsVus } from "@/lib/clone-cle";
import { batirForme as batirConsole, type DeclarationForme } from "@/lib/clone-formes";
import { batirForme as batirClone } from "../../clone/commun/formes";
import { sondesS2e } from "../../clone/test/applications-cle-s2e-sondes";

const SONDES = sondesS2e();
const DOSSIER = fileURLToPath(new URL("../../atelier/gabarits/catalogue/_applications/", import.meta.url));
type Fichier = { cle?: { champs: { nom: string; forme?: DeclarationForme }[] }; identifiants?: Record<string, DeclarationForme | { genre: "nommee" }> };
const FICHIERS = readdirSync(DOSSIER)
  .filter((n) => n.endsWith(".json"))
  .sort()
  .map((n) => [n.slice(0, -5), JSON.parse(readFileSync(DOSSIER + n, "utf8")) as Fichier] as const);

/** Chaque déclaration des fichiers, avec son lieu et son usage (une clé, ou un identifiant). */
const DECLARATIONS: [string, DeclarationForme, boolean][] = [
  ...FICHIERS.flatMap(([n, f]) => (f.cle?.champs ?? []).flatMap((c) => (c.forme ? [[`${n}.cle.${c.nom}`, c.forme, true] as [string, DeclarationForme, boolean]] : []))),
  ...FICHIERS.flatMap(([n, f]) =>
    Object.entries(f.identifiants ?? {}).flatMap(([k, d]) => (d.genre === "nommee" ? [] : [[`${n}.identifiants.${k}`, d as DeclarationForme, false] as [string, DeclarationForme, boolean]])),
  ),
  ["forme commune", { genre: "signes", alphabet: ["majuscules", "minuscules", "chiffres"], signes: ["_", "-"], longueur: [8, 500] }, true],
];
const refus = (motif: string): never => {
  throw new Error(motif);
};

describe("S2e : le constructeur des formes de la console et celui du clone", () => {
  it("bâtissent la même expression, qui accepte les mêmes sondes, pour chaque déclaration des fichiers", () => {
    // A7 : les deux moitiés de la clé d'administration de Ghost. Puis la clé du système de l’agence.
    expect(DECLARATIONS.filter(([, , cle]) => cle).length).toBe(13);
    for (const [lieu, d, cle] of DECLARATIONS) {
      const c = batirClone(d, cle, refus);
      const k = batirConsole(d, cle, refus);
      expect(k.source, lieu).toBe(c.source);
      expect(SONDES.flatMap((v, i) => (k.test(v) ? [i] : [])), lieu).toEqual(SONDES.flatMap((v, i) => (c.test(v) ? [i] : [])));
    }
  });

  it("champsVus garde une déclaration bien formée, et écarte une déclaration hors de ses clés ou de ses bornes", () => {
    const forme = (f: unknown) => champsVus([{ nom: "secret_text", secret: true, forme: f }])?.[0].forme;
    for (const [lieu, d, cle] of DECLARATIONS) if (cle) expect(forme(d), lieu).toEqual(d);
    const bonne = { genre: "signes", alphabet: ["minuscules"], longueur: [8, 40] };
    for (const f of [
      { ...bonne, source: "^.*$" },
      { ...bonne, longueur: [8, 2001] },
      { ...bonne, longueur: [40, 8] },
      { ...bonne, alphabet: ["hexa"] },
      { ...bonne, morceaux: { separateur: ".", nombre: [1, 9] } },
      { ...bonne, total: [8] },
      { genre: "nommee", nom: "table_airtable" },
      { genre: "uuid", tirets: false },
      "^.*$",
      null,
    ])
      expect(forme(f), JSON.stringify(f)).toBeUndefined();
    // Une adresse ou un identifiant n'a pas de forme : leur règle est à eux.
    expect(champsVus([{ nom: "base_url", secret: false, sorte: "adresse", forme: bonne }])?.[0].forme).toBeUndefined();
  });
});
