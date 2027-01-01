// Les compteurs d'une entreprise, poussés chaque nuit dans la base de routage (plan 26.E, E4), où MEGGA lit toutes les entreprises
// ensemble : des nombres sous une issue, jamais une personne. Un jour clos ne change plus. Poussé deux fois, il garde le même total.

import { avantDelai, DELAI } from "./delai";
import type { Contexte } from "./envoi";
import { nomDe, noter } from "./journal";
import { jourDe } from "./plafonds";

/** Ce que l'écriture d'un jour peut durer : la nuit de l'instance n'attend pas davantage cette base. */
const DELAI_MS = 10_000;
/** Le dernier jour poussé. */
const POUSSE = "mesures_jour";

/** Pousser chaque jour clos qui ne l'est pas encore, du plus ancien au plus récent. Une panne s'arrête là : la nuit suivante reprend. */
export async function pousserMesures(x: Contexte): Promise<void> {
  const { m, env } = x;
  try {
    const entreprise = m.entreprise;
    const lignes = m.sql<{ jour: number; issue: string; canal: string; n: number }>("SELECT jour, issue, canal, n FROM compteurs WHERE jour > ? AND jour < ? ORDER BY jour", Number(m.reglage(POUSSE) ?? -1), jourDe(x.horloge()));
    for (const jour of new Set(lignes.map((l) => l.jour))) {
      const ecriture = env.ROUTAGE.prepare("INSERT INTO mesures (jour, entreprise, canal, issue, n) VALUES (?, ?, ?, ?, ?) ON CONFLICT (jour, entreprise, canal, issue) DO UPDATE SET n = MAX(n, excluded.n)");
      const r = await avantDelai(env.ROUTAGE.batch(lignes.filter((l) => l.jour === jour).map((l) => ecriture.bind(jour, entreprise, l.canal, l.issue, l.n))), DELAI_MS);
      if (r === DELAI) throw new Error("délai");
      // Effacée pendant l'écriture, l'instance n'a plus rien à noter ni à pousser.
      if (!m.prete()) return;
      m.poser(POUSSE, jour);
    }
  } catch (e) {
    await noter(x, "mesures-en-panne", { erreur: nomDe(e) });
  }
}
