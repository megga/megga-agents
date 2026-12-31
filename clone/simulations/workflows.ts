// Joue les cas de .essai/sim/cas.json (cas.mjs), chacun relevé dans .essai/sim/ ; juger.mjs les lit ensuite.

import { expect, it } from "vitest";
import tous from "../.essai/sim/cas.json";
import { type Cas, jouer } from "./jouer-workflow";
import { parGroupe, relever, viderJournaux } from "./outils";

export function jouerPart(part: number, parts: number): void {
  it(`les workflows, part ${part} sur ${parts}`, async () => {
    const cas = (tous as unknown as Cas[]).filter((_, i) => i % parts === part - 1);
    let faits = 0;
    await parGroupe(cas, 8, async (c) => {
      const r = await jouer(c).catch((e) => ({ cle: c.cle, nom: c.nom, langue: c.langue, variante: c.variante, applications: c.applications, issue: "erreur du banc", erreur: String(e?.stack ?? e).slice(0, 600) }));
      await relever(r);
      if (++faits % 10 === 0) await viderJournaux();
    });
    expect(faits).toBe(cas.length);
  });
}
