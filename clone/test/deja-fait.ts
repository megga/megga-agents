// Un titulaire qui a déjà fait chaque genre d'action : la première fois est toujours proposée (docs/clone-agent/05, décision
// de Thomas du 26.11.2026). Les essais qui regardent autre chose que la première fois partent de là.

import { env, runInDurableObject } from "cloudflare:test";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";

const TOUS: [string, string][] = ["mails", "agenda", "memoire", "administratif"].flatMap((d) => ["agir", "envoyer", "engager"].map((g): [string, string] => [d, g]));

export async function dejaFait(titulaire: string, paires: [string, string][] = TOUS): Promise<void> {
  await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => {
    const m = (o as unknown as { m: Magasin }).m;
    for (const [domaine, genre] of paires)
      m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES ('deja', ?, ?, ?, 'valide', ?)", domaine, genre, await m.c("deja {}", "episodes:resume"), Date.now() - 86_400_000);
  });
}
