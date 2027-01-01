// Ce que l'entreprise décide d'une personne (plan 26.E, E4) : la bloquer, la débloquer, l'effacer. Chaque geste est une transaction, et
// se rejoue. L'effacement d'une entreprise entière est dans effacement.ts.

import type { Contexte } from "./envoi";
import { Depasse, type Magasin } from "./magasin";
import { fermer, marquerAttente, retenir } from "./main";
import { compter } from "./plafonds";
import { retirerPersonne } from "./purges";
import { signalCompte } from "./signaux";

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

/** Débloquer. Seul son blocage gardait la personne qui n'a plus ni conversation ni envoi programmé : elle part, comme la nuit (purges.ts). */
export function debloquer(m: Magasin, p: Visee): void {
  m.ctx.storage.transactionSync(() => {
    if (m.ecrites("UPDATE personnes SET role = 'visiteur' WHERE id = ? AND role = 'bloque'", p.id)) retirerPersonne(m.ctx.storage, {}, p.id);
  });
}

/**
 * Effacer une personne et tout ce qui la nomme, d'un bloc. Sa trace, d'abord, fait refuser un événement d'avant que son canal relivre
 * encore. Son « stop » reste, pour que rien ne lui reparte, et les compteurs aussi : ils ne nomment personne. L'entreprise l'apprend par un
 * signal qui ne dit pas de qui. Rejoué tant que sa trace reste, l'effacement est déjà fait : ni compte ni signal.
 */
export async function effacerPersonne(x: Contexte, p: { canal: string; personne: string }, a: { appel: string; cle: number }): Promise<"effacee" | "personne_inconnue" | "coupee"> {
  const { m, horloge } = x;
  const empreinte = await m.empreinte(p.canal, p.personne);
  const lire = () => m.sql<{ id: number; role: string }>("SELECT id, role FROM personnes WHERE canal = ? AND identifiant_e = ?", p.canal, empreinte)[0];
  const signal = signalCompte(x, "personne_effacee", a);
  let vue: ReturnType<typeof lire>;
  return m.ecrire(
    async () => ((vue = lire()) ? [await signal.preparer()] : []),
    ([scelle]) => {
      if (m.coupee()) return "coupee";
      if (lire()?.id !== vue?.id) throw new Depasse();
      if (!vue) return m.sql("SELECT le FROM effacements WHERE canal = ? AND identifiant_e = ? AND le >= ?", p.canal, empreinte, 0).length ? "effacee" : "personne_inconnue";
      const maintenant = horloge();
      retirerTout(m, { ...vue, canal: p.canal }, maintenant);
      signal.poser(scelle, maintenant);
      compter(m, maintenant, "effacement", "");
      return "effacee";
    },
  );
}

/** Dans la transaction de l'effacement. */
function retirerTout(m: Magasin, p: Visee, maintenant: number): void {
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
}
