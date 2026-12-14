// L'essai jumeau du lot S2e (clone/test/applications-cle-s2e.test.ts) : la console garde sa copie des formes des clés
// (src/lib/clone-cle.ts, champValide), qui doit rester celle du clone quand APPLICATIONS_CLE passe dans les fichiers des
// applications. Le module de la console ne se lit pas dans le tsconfig du clone : cet essai lit ici les mêmes sondes
// (clone/test/applications-cle-s2e-sondes.ts) et l'attendu du clone, dont il prend la fenêtre de chaque application (les
// champs que GET /outils rend), et fige, avant le déplacement :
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

describe("S2e : les formes des clés de la console figées avant le déplacement", () => {
  it("champValide accepte et refuse les mêmes sondes pour chaque champ de chaque application", async () => {
    const sondes = { nombre: SONDES.length, empreinte: empreinte(SONDES.join("\u0000")) };
    expect(sondes).toEqual(clone.sondes);
    expect(clone.ordre.length).toBe(15);

    const applications = clone.ordre.map((id) => {
      const fenetre = clone.fenetre[`k-${id}`];
      expect(fenetre, id).toBeTruthy();
      const vus = champsVus(fenetre?.champs) ?? [];
      return {
        id,
        champsVus: vus,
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
