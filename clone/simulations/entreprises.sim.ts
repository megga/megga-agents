// L'évaluation de l'agent d'une entreprise (entreprises/evaluation/README.md) : chaque cas passe par la route d'essai et par le tour
// entier, règles, modèle et contrôle. Le lanceur juge l'issue ; `doit` et `interdit` se relisent dans le relevé, à côté des réponses.
//
// Hors de la CI : chaque message appelle un modèle payant.

import { env } from "cloudflare:test";
import { expect, it } from "vitest";
import type { ConfigEntreprise } from "../entreprises/src/entreprise/config";
import { BASE, BASE_GESTES } from "../entreprises/src/entreprise/consignes";
import { METIERS } from "../entreprises/src/entreprise/metiers";
import { OUTIL_MAIN } from "../entreprises/src/entreprise/passer-la-main";
import { sha256 } from "../entreprises/src/porte/routage";
import { admin, creee, dansInstance, environnement, instance, type Json } from "../test/entreprises/outils";
import { parGroupe, relever } from "./outils";

interface Cas {
  fichier: string;
  id: string;
  config: string;
  messages: string[];
  attendu: { doit: string[]; interdit: string[]; issue?: string };
}
const E = JSON.parse(env.EVALUATION ?? "null") as { configs: Record<string, ConfigEntreprise>; cas: Cas[]; passages: number; seul: string | null; modele: string };

/** Le délai du modèle, celui de la production, plus l'attente et l'envoi. */
const PATIENCE_MS = 130_000;
const DELAI_MS = 90_000;
const EN_PARALLELE = 4;

/** Le texte fixe qui est parti, ou une réponse du modèle. Le texte `main` part aussi d'une réponse que le contrôle a retenue. */
function issueDe(texte: string, c: ConfigEntreprise, raison: string | null) {
  const fixe = (["alerte", "identite", "main", "panne"] as const).find((k) => c.textes[k] === texte) ?? "reponse";
  return fixe === "main" && raison !== "question" ? "retenue" : fixe;
}

it("les cas de l'évaluation, par la route d'essai", async () => {
  const e = await environnement();
  const cas = E.cas.filter((c) => !E.seul || c.fichier === E.seul);
  expect(cas.length).toBeGreaterThan(0);
  const bonnes = new Map(cas.map((c) => [`${c.fichier}/${c.id}`, 0]));
  let cout = 0;

  const appeler = async (corps: Json) => {
    const r = await admin(e, "essai", corps);
    if (r.statut !== 200) throw new Error(`essai : ${r.statut} ${JSON.stringify(r.corps)}`);
    return r.corps;
  };
  for (let passage = 1; passage <= E.passages; passage++) {
    // Une entreprise neuve par configuration et par passage : ses plafonds du jour repartent.
    const entreprises = new Map<string, string>();
    for (const nom of new Set(cas.map((c) => c.config))) {
      const id = await creee(e, { config: E.configs[nom] });
      await (await instance(e, id)).essaiRegler({ reelle: true, delai: DELAI_MS });
      entreprises.set(nom, id);
    }
    await parGroupe(cas, EN_PARALLELE, async (c) => {
      const entreprise = entreprises.get(c.config)!;
      const config = E.configs[c.config];
      const echanges: { message: string; reponses: string[] }[] = [];
      let faute: string | undefined;
      let raison: string | null = null;
      try {
        let personne: string | undefined;
        let rang: Json | undefined;
        for (const message of c.messages) {
          personne = (await appeler({ entreprise, texte: message, ...(personne ? { personne } : {}) })).personne as string;
          const reponses: string[] = [];
          const fin = Date.now() + PATIENCE_MS;
          while (!reponses.length) {
            if (Date.now() > fin) throw new Error("aucune réponse à temps");
            await new Promise((r) => setTimeout(r, 1000));
            const lu = await appeler({ entreprise, personne, ...(rang ? { rang } : {}) });
            rang = lu.rang;
            reponses.push(...(lu.messages as Json[]).map((m) => m.texte as string).filter((t) => t !== config.textes.mention));
          }
          echanges.push({ message, reponses });
          const empreinte = await (await instance(e, entreprise)).essaiEmpreinte("essai", personne);
          raison = (await dansInstance(e, entreprise, "SELECT c.main_raison FROM conversations c JOIN personnes p ON p.id = c.personne WHERE p.canal = 'essai' AND p.identifiant_e = ? ORDER BY c.id DESC LIMIT 1", empreinte))[0]?.main_raison ?? null;
          // La main est à l'équipe : l'agent ne répondrait plus.
          if (raison) break;
        }
      } catch (x) {
        faute = String((x as Error)?.message ?? x).slice(0, 300);
      }
      const derniere = echanges.at(-1)?.reponses.at(-1);
      const issue = faute || derniere === undefined ? "aucune" : issueDe(derniere, config, raison);
      const bonne = (c.attendu.issue ?? "reponse").split("|").includes(issue);
      const cle = `${c.fichier}/${c.id}`;
      if (bonne) bonnes.set(cle, bonnes.get(cle)! + 1);
      await relever({ etape: "cas", fichier: c.fichier, id: c.id, passage, issue, raison, bonne, faute, echanges, doit: c.attendu.doit, interdit: c.attendu.interdit });
    });
    for (const id of entreprises.values()) cout += (await dansInstance(e, id, "SELECT COALESCE(SUM(cout), 0) AS n FROM tours"))[0].n;
  }
  const manquees = [...bonnes].filter(([, n]) => n < E.passages).map(([c]) => c);
  await relever({ etape: "bilan", le: new Date().toISOString(), consignes: (await sha256(JSON.stringify([BASE, BASE_GESTES, METIERS, OUTIL_MAIN]))).slice(0, 16), modele: E.modele, passages: E.passages, cas: cas.length, issues_bonnes: cas.length - manquees.length, manquees, cout_millioniemes: cout });
});
