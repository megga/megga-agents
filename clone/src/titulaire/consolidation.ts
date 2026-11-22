// La consolidation de nuit, v1 (lot C3.2, docs/clone-agent/04, « Comment on le remplit ») : dans l'instance, sans aucun
// modèle (rien ne sort). Elle fond les doublons, recalcule les certitudes, garde les meilleurs exemples et prépare au plus
// trois questions pour le point du jour. Ce que le titulaire a dit ou confirmé gagne toujours.

import { certitudeDe, normal } from "./extraction";
import type { Magasin } from "./magasin";

/** Les exemples gardés par contexte, au plus. */
export const EXEMPLES_PAR_CONTEXTE = 5;
/** Les questions en attente, au plus. */
export const QUESTIONS_MAX = 3;
/** Une personne lue dans tant de mails mérite une question. */
const VU_POUR_QUESTION = 3;

export async function consolider(m: Magasin): Promise<void> {
  // Les personnes : une adresse, une personne. Une personne déduite qui a la même adresse (ou, sans adresse, le même nom)
  // qu'une autre se fond dans la plus ancienne, ou dans celle que le titulaire a confirmée.
  const personnes = [];
  for (const p of m.sql<{ id: number; nom_c: string; courriel_c: string | null; confirme: number; vu: number }>("SELECT id, nom_c, courriel_c, confirme, vu FROM personnes ORDER BY confirme DESC, id"))
    personnes.push({ ...p, cle: p.courriel_c ? `@${normal(await m.d(p.courriel_c, "personnes:courriel"))}` : `#${normal(await m.d(p.nom_c, "personnes:nom"))}` });
  const gardees = new Map<string, { id: number; confirme: number; vu: number }>();
  let fondues = 0;
  for (const p of personnes) {
    const g = gardees.get(p.cle);
    if (!g) {
      gardees.set(p.cle, p);
      continue;
    }
    // Deux personnes confirmées restent deux : le titulaire les a voulues.
    if (p.confirme) continue;
    if (!g.confirme) {
      g.vu += p.vu;
      m.sql("UPDATE personnes SET vu = ? WHERE id = ?", g.vu, g.id);
    }
    m.sql("DELETE FROM personnes WHERE id = ?", p.id);
    m.sql("DELETE FROM questions WHERE genre = 'personne' AND ref = ?", p.id);
    fondues++;
  }

  // Les faits déduits : le même attribut et la même valeur, un seul fait, vu autant de fois.
  const faits = new Map<string, { id: number; vu: number }>();
  for (const f of m.sql<{ id: number; attribut_c: string; valeur_c: string; vu: number }>("SELECT id, attribut_c, valeur_c, vu FROM faits WHERE confirme = 0 ORDER BY id")) {
    const cle = `${normal(await m.d(f.attribut_c, "faits:attribut"))}|${normal(await m.d(f.valeur_c, "faits:valeur"))}`;
    const g = faits.get(cle);
    if (!g) {
      faits.set(cle, f);
      continue;
    }
    g.vu += f.vu;
    m.sql("UPDATE faits SET vu = ? WHERE id = ?", g.vu, g.id);
    m.sql("DELETE FROM faits WHERE id = ?", f.id);
    m.sql("DELETE FROM questions WHERE genre = 'conflit' AND ref = ?", f.id);
    fondues++;
  }

  // Les certitudes, recalculées d'après le nombre de mails (un élément confirmé vaut 1, toujours).
  for (const table of ["personnes", "faits", "decisions"] as const) {
    const confirme = table === "decisions" ? "" : "WHERE confirme = 0";
    for (const x of m.sql<{ id: number; vu: number; certitude: number }>(`SELECT id, vu, certitude FROM ${table} ${confirme}`))
      if (x.certitude !== certitudeDe(x.vu)) m.sql(`UPDATE ${table} SET certitude = ? WHERE id = ?`, certitudeDe(x.vu), x.id);
  }

  // Les exemples tirés des mails : les meilleurs de chaque contexte (la qualité, puis les plus récents).
  for (const { contexte } of m.sql<{ contexte: string }>("SELECT DISTINCT contexte FROM exemples WHERE source LIKE 'gmail_%'")) {
    const trop = m.sql<{ id: number }>("SELECT id FROM exemples WHERE source LIKE 'gmail_%' AND contexte = ? ORDER BY qualite DESC, id DESC LIMIT -1 OFFSET ?", contexte, EXEMPLES_PAR_CONTEXTE);
    for (const x of trop) m.sql("DELETE FROM exemples WHERE id = ?", x.id);
  }

  // Les questions : une personne lue souvent, que le titulaire n'a pas confirmée, et pas encore demandée. Trois en attente au plus.
  const enAttente = m.compte("SELECT COUNT(*) AS n FROM questions WHERE etat <> 'repondue'");
  if (enAttente < QUESTIONS_MAX)
    for (const p of m.sql<{ id: number; nom_c: string; courriel_c: string | null; lien_c: string | null; vu: number; source: string }>(
      "SELECT id, nom_c, courriel_c, lien_c, vu, source FROM personnes WHERE confirme = 0 AND vu >= ? AND id NOT IN (SELECT ref FROM questions WHERE genre = 'personne') ORDER BY vu DESC LIMIT ?",
      VU_POUR_QUESTION,
      QUESTIONS_MAX - enAttente,
    )) {
      const nom = await m.d(p.nom_c, "personnes:nom");
      const courriel = p.courriel_c ? ` (${await m.d(p.courriel_c, "personnes:courriel")})` : "";
      const lien = p.lien_c ? `, ${LIENS_FR[await m.d(p.lien_c, "personnes:lien")] ?? "un contact"}` : "";
      const texte = `${nom}${courriel}${lien} : je l'ai lu dans ${p.vu} de vos mails. C'est juste ?`;
      m.sql("INSERT OR IGNORE INTO questions (genre, ref, texte_c, source, cree_le) VALUES ('personne', ?, ?, ?, ?)", p.id, await m.c(texte, "questions:texte"), p.source, Date.now());
      m.compter("questions_personne");
    }
  m.compter("consolidations");
  if (fondues) m.compter("consolidation_fondus", fondues);
}

const LIENS_FR: Record<string, string> = {
  client: "un client",
  supplier: "un fournisseur",
  fournisseur: "un fournisseur",
  family: "de la famille",
  famille: "de la famille",
  friend: "un ami",
  ami: "un ami",
  colleague: "un collègue",
  collegue: "un collègue",
  other: "un contact",
  autre: "un contact",
};

/**
 * Répondre à une question du point du jour. Une personne : oui, elle est confirmée ; non, elle est oubliée. Un fait qui
 * contredit ce que le titulaire a dit : oui, le mail a raison (le fait lu devient confirmé, l'ancien s'efface) ; non, le
 * fait lu s'efface.
 */
export function repondre(m: Magasin, id: number, oui: boolean): void {
  const q = m.sql<{ genre: string; ref: number; autre: number | null; etat: string }>("SELECT genre, ref, autre, etat FROM questions WHERE id = ?", id)[0];
  if (!q || q.etat === "repondue") throw new Error("question introuvable");
  if (q.genre === "personne") {
    if (oui) m.sql("UPDATE personnes SET confirme = 1, certitude = 1 WHERE id = ?", q.ref);
    else m.sql("DELETE FROM personnes WHERE id = ? AND confirme = 0", q.ref);
  } else if (q.genre === "conflit") {
    if (oui && m.sql("SELECT 1 FROM faits WHERE id = ?", q.ref).length) {
      if (q.autre !== null) m.sql("DELETE FROM faits WHERE id = ?", q.autre);
      m.sql("UPDATE faits SET confirme = 1, certitude = 1, source = 'dit' WHERE id = ?", q.ref);
    } else m.sql("DELETE FROM faits WHERE id = ? AND confirme = 0", q.ref);
  }
  m.sql("UPDATE questions SET etat = 'repondue' WHERE id = ?", id);
  m.compter(oui ? "questions_oui" : "questions_non");
}
