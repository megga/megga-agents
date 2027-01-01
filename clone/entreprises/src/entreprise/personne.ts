// Ce que l'entreprise décide d'une personne (plan 26.E, E4) : la bloquer, la débloquer, l'effacer. Chaque geste est une transaction, et
// se rejoue. L'effacement d'une entreprise entière est dans effacement.ts.

import type { Magasin } from "./magasin";
import { fermer, marquerAttente, retenir } from "./main";

/** Les conversations encore ouvertes d'une personne, sur tous ses comptes. */
const ouvertes = (m: Magasin, personne: number): number[] => m.sql<{ id: number }>("SELECT id FROM conversations WHERE personne = ? AND etat <> 'close'", personne).map((c) => c.id);

interface Visee {
  id: number;
  canal: string;
  role: string;
}

/** Bloquer un visiteur : rien ne part plus vers lui de l'agent, et ses messages ne se gardent plus. Faux pour un rôle de l'équipe. */
export function bloquer(m: Magasin, p: Visee, maintenant: number): boolean {
  return m.ctx.storage.transactionSync(() => {
    if (!m.ecrites("UPDATE personnes SET role = 'bloque' WHERE id = ? AND role = 'visiteur'", p.id)) return p.role === "bloque";
    for (const conversation of ouvertes(m, p.id)) {
      marquerAttente(m, conversation, "bloquee");
      fermer(m, conversation, "bloquee", p.canal, maintenant);
      retenir(m, conversation, "bloquee", maintenant);
    }
    return true;
  });
}

export const debloquer = (m: Magasin, p: Visee): void => void m.sql("UPDATE personnes SET role = 'visiteur' WHERE id = ? AND role = 'bloque'", p.id);

/**
 * Effacer une personne et tout ce qui la nomme, d'un bloc. Sa trace, d'abord, fait refuser un événement d'avant que son canal relivre
 * encore. Son « stop » reste, pour que rien ne lui reparte, et les compteurs aussi : ils ne nomment personne.
 */
export function effacerPersonne(m: Magasin, p: Visee, maintenant: number): void {
  m.ctx.storage.transactionSync(() => {
    for (const conversation of ouvertes(m, p.id)) fermer(m, conversation, "effacee", p.canal, maintenant);
    m.sql("INSERT INTO effacements (canal, identifiant_e, le) SELECT canal, identifiant_e, ?2 FROM personnes WHERE id = ?1 ON CONFLICT (canal, identifiant_e) DO UPDATE SET le = MAX(le, excluded.le)", p.id, maintenant);
    for (const requete of [
      "DELETE FROM appels_gestes WHERE tour IN (SELECT id FROM tours WHERE personne = ?)",
      "DELETE FROM tours WHERE personne = ?",
      "DELETE FROM signaux WHERE personne = ?",
      "DELETE FROM echeances WHERE conversation IN (SELECT id FROM conversations WHERE personne = ?)",
      "DELETE FROM passages WHERE conversation IN (SELECT id FROM conversations WHERE personne = ?)",
      "DELETE FROM messages WHERE conversation IN (SELECT id FROM conversations WHERE personne = ?)",
      "DELETE FROM envois_programmes WHERE personne = ?",
      "DELETE FROM conversations WHERE personne = ?",
      "DELETE FROM personnes WHERE id = ?",
    ])
      m.sql(requete, p.id);
  });
}
