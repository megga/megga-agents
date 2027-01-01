// L'essai jumeau du lot S2e (clone/test/applications-cle-s2e.test.ts) : la console garde sa copie des formes des clés
// (src/lib/clone-cle.ts, champValide), qui doit rester celle du clone quand APPLICATIONS_CLE passe dans les fichiers des
// applications. Le module de la console ne se lit pas dans le tsconfig du clone : cet essai lit ici les mêmes sondes
// (clone/test/applications-cle-s2e-sondes.ts) et l'attendu du clone, dont il prend la fenêtre de chaque application (les
// champs que GET /outils rend), et fige, avant le déplacement :
// Depuis le déplacement (lot S2e, choix de Julien du 14.12.2026), chaque champ porte aussi la déclaration de sa forme, prise
// dans le fichier de son application, comme fenetreCle la rend : les champs vus se comparent sans elle.
// - le jeu de sondes, le même que celui du clone (nombre et empreinte) ;
// - champsVus sur la fenêtre de chaque application ;
// - pour chaque champ de chaque fenêtre, les rangs des sondes que champValide accepte, et l'empreinte de valeurEnvoyee ;
// - APPLICATIONS_ACCORD.
//
// L'attendu (tests/clone-cle-s2e-avant.json) sort de l'exécution de ce code, jamais écrit à la main :
//   npx vitest run tests/clone-cle-s2e.test.ts -u
// Sans « -u », un écart fait échouer l'essai ; en CI, un attendu absent aussi.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { APPLICATIONS_ACCORD, champsVus, champValide, valeurEnvoyee, type ChampCle } from "@/lib/clone-cle";
import { plages, sondesS2e } from "../../clone/test/applications-cle-s2e-sondes";

const SONDES = sondesS2e();
const empreinte = (s: string) => createHash("sha256").update(s).digest("hex");

type AttenduClone = { sondes: { nombre: number; empreinte: string }; ordre: string[]; fenetre: Record<string, { champs: unknown[] } | null> };
const clone = JSON.parse(readFileSync(fileURLToPath(new URL("../../clone/test/applications-cle-s2e-avant.json", import.meta.url)), "utf8")) as AttenduClone;
/** Les déclarations des formes, par champ, dans le fichier de chaque application (section « cle ») : ce que fenetreCle rend. */
const formes = (id: string): Record<string, unknown> => {
  const f = JSON.parse(readFileSync(fileURLToPath(new URL(`../../atelier/gabarits/catalogue/_applications/${id}.json`, import.meta.url)), "utf8")) as {
    cle: { champs: { nom: string; forme?: unknown }[] };
  };
  return Object.fromEntries(f.cle.champs.flatMap((c) => (c.forme ? [[c.nom, c.forme]] : [])));
};

describe("S2e : les formes des clés de la console figées avant le déplacement", () => {
  it("champValide accepte et refuse les mêmes sondes pour chaque champ de chaque application", async () => {
    const sondes = { nombre: SONDES.length, empreinte: empreinte(SONDES.join("\u0000")) };
    expect(sondes).toEqual(clone.sondes);
    // Seize depuis le lot A1 (Coda), dix-sept depuis le lot A3 (Freshservice), dix-huit depuis le lot A5 (Chargebee),
    // dix-neuf depuis le lot A6 (Workable), vingt et un depuis le lot A7 (Formbricks, Ghost), vingt-deux depuis le lot A9
    // (Toggl Track), vingt-trois avec le système de l'agence.
    expect(clone.ordre.length).toBe(23);

    const applications = clone.ordre.map((id) => {
      const fenetre = clone.fenetre[`k-${id}`];
      expect(fenetre, id).toBeTruthy();
      const f = formes(id);
      const vus = champsVus((fenetre?.champs ?? []).map((c) => ({ ...(c as object), ...(Object.hasOwn(f, (c as { nom: string }).nom) ? { forme: f[(c as { nom: string }).nom] } : {}) }))) ?? [];
      expect(vus.filter((c) => c.forme).length, id).toBe(Object.keys(f).length);
      return {
        id,
        // Lot S2e (choix de Julien du 14.12.2026) : les champs vus se comparent sans la déclaration de leur forme.
        champsVus: vus.map((c) => Object.fromEntries(Object.entries(c).filter(([k]) => k !== "forme"))),
        champs: vus.map((c: ChampCle) => ({
          nom: c.nom,
          acceptees: plages(SONDES.flatMap((v, i) => (champValide(id, c, v) ? [i] : []))),
          envoyees: empreinte(SONDES.map((v) => valeurEnvoyee(id, c, v)).join("\u0000")),
        })),
      };
    });
    const o = { sondes, applications, accord: APPLICATIONS_ACCORD };
    await expect(`${JSON.stringify(o, null, 1)}\n`).toMatchFileSnapshot("./clone-cle-s2e-avant.json");
  });
});
