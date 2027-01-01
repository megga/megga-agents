// L'effacement d'une entreprise coupée (plan 26.E, section 6), en quatre étapes notées dans `efface_etape`.
//
//   1. un lot dans la base de routage : ses canaux et ses clés partent, la ligne passe à `efface`, étape `garde` ;
//   2. une durée de garde plus tard, plus aucune porte ne tient une table qui mène à elle : étape `instance` ;
//   3. l'instance est vidée : étape `listes` ;
//   4. MEGGA la retire de ses deux listes fermées, tenues à la main, puis rejoue la route pour le dire : l'étape est vide.
//
// Chaque écriture porte en condition l'état et l'étape d'avant : rejoué, un passage ne refait rien. Chacun va aussi loin que
// possible. Rien ne finit seul un effacement : GET /interne/admin/effacements rend ceux qui attendent.

import type { Env } from "../env";
import { accorder, type Acte, DUREE_GARDE_MS, type Etat, instanceDe, lireEntreprise } from "../porte/routage";

export type Issue =
  | { refus: "inconnue" | "pas_coupee" }
  | { etape: "garde"; reste_ms: number }
  | { etape: "listes" }
  /** Fini : plus rien à faire. */
  | { etape: null };

export async function effacer(env: Env, e: { entreprise: string; operateur: string; listesVidees: boolean; maintenant: number }): Promise<Issue> {
  const { entreprise: id, maintenant } = e;
  const r = env.ROUTAGE;
  /** L'acte d'une étape, écrit seulement à l'état et à l'étape que son lot exige : il passe donc avant l'écriture qui les change. */
  const acte = (nom: Acte, etat: Etat, etape: string | null) =>
    r.prepare("INSERT INTO actes (entreprise, acte, operateur, le) SELECT id, ?2, ?3, ?4 FROM entreprises WHERE id = ?1 AND etat = ?5 AND efface_etape IS ?6").bind(id, nom, e.operateur, maintenant, etat, etape);

  let ligne = await lireEntreprise(env, id);
  if (!ligne) return { refus: "inconnue" };
  const i = await instanceDe(env, id, ligne.zone);

  if (ligne.etat === "coupe") {
    // La coupure fait foi dans l'instance : reposée ici, rien n'en part pendant la durée de garde.
    await i.couper();
    await r.batch([
      r.prepare("DELETE FROM canaux WHERE entreprise = ?1 AND (SELECT etat FROM entreprises WHERE id = ?1) = 'coupe'").bind(id),
      r.prepare("DELETE FROM cles WHERE entreprise = ?1 AND (SELECT etat FROM entreprises WHERE id = ?1) = 'coupe'").bind(id),
      acte("effacer", "coupe", null),
      r.prepare("UPDATE entreprises SET etat = 'efface', avant = NULL, efface_le = ?, efface_etape = 'garde' WHERE id = ? AND etat = 'coupe'").bind(maintenant, id),
    ]);
    // Une relance croisée a pu passer avant le lot, ou lever la marque après : l'instance suit l'état relu.
    ligne = await accorder(env, id, ligne.zone);
  }
  // Ni coupée au départ, ni restée coupée jusqu'au lot : rien n'est parti.
  if (ligne.etat !== "efface") return { refus: "pas_coupee" };

  if (ligne.efface_etape === "garde") {
    await i.couper();
    await r.prepare("UPDATE entreprises SET efface_etape = 'instance' WHERE id = ? AND etat = 'efface' AND efface_etape = 'garde' AND efface_le <= ?").bind(id, maintenant - DUREE_GARDE_MS).run();
    ligne = (await lireEntreprise(env, id)) ?? ligne;
    if (ligne.efface_etape === "garde") return { etape: "garde", reste_ms: reste(ligne.efface_le, maintenant) };
  }

  if (ligne.efface_etape === "instance") {
    await i.effacer();
    await r.batch([
      acte("effacer_instance", "efface", "instance"),
      r.prepare("UPDATE entreprises SET efface_etape = 'listes' WHERE id = ? AND etat = 'efface' AND efface_etape = 'instance'").bind(id),
    ]);
    // Le passage s'arrête ici, même s'il dit les listes vidées : l'opérateur le confirme après avoir su qu'elles étaient à vider.
    return { etape: "listes" };
  }

  // Une création croisée a pu faire naître l'instance après son vidage, puis se casser : elle est revidée à chaque passage.
  await i.effacer();
  if (ligne.efface_etape === "listes") {
    if (!e.listesVidees) return { etape: "listes" };
    await r.batch([
      acte("effacer_listes", "efface", "listes"),
      r.prepare("UPDATE entreprises SET efface_etape = NULL WHERE id = ? AND etat = 'efface' AND efface_etape = 'listes'").bind(id),
    ]);
  }
  return { etape: null };
}

const reste = (efface_le: number | null, maintenant: number) => Math.max(0, (efface_le ?? maintenant) + DUREE_GARDE_MS - maintenant);

/** Les effacements à finir, avec leur étape : une lecture, qui n'en avance aucun. */
export async function effacements(env: Env, maintenant: number) {
  const { results } = await env.ROUTAGE.prepare("SELECT id, zone, efface_le, efface_etape FROM entreprises WHERE efface_etape IS NOT NULL").all<{ id: string; zone: string; efface_le: number; efface_etape: string }>();
  return results.map((l) => ({
    entreprise: l.id,
    zone: l.zone,
    efface_le: l.efface_le,
    etape: l.efface_etape,
    ...(l.efface_etape === "garde" ? { reste_ms: reste(l.efface_le, maintenant) } : {}),
  }));
}
