// Les purges d'une entreprise et de la base de routage (plan 26.E, section 6, « Les durées et les purges »), par lots de 500,
// relancés jusqu'au dernier. L'alarme de l'instance appelle la sienne une fois par jour (alarme.ts), le passage planifié celle de la
// base de routage (porte/passage.ts). Les appels vus naissent en E3, et leur purge n'est pas encore appelée.
// L'état d'une ligne passe avant son âge : rien d'ouvert n'est effacé. Les tours, les passages et les actes partent par leurs
// 500 rangs les plus anciens, dont seuls ceux qui ont l'âge s'en vont.
// Chaque purge est à part : la panne de l'une se compte et n'empêche pas les autres. Les requêtes sont celles du tableau des
// index, au signe près (test/entreprises/plans.test.ts les y cherche).

export const LOT_PURGE = 500;
const HEURE = 3_600_000;
const JOUR = 24 * HEURE;

/**
 * Les durées que le plan propose (question 5). Un signal compte depuis sa clôture ; un envoi programmé, depuis la plus tardive
 * de sa clôture et de sa péremption ; les compteurs restent plus longtemps que la fenêtre du Time Travel de la base de routage.
 */
export const GARDE = {
  tours: 400 * JOUR, passages: 400 * JOUR, signaux: 90 * JOUR, envois_programmes: 90 * JOUR, compteurs: 35 * JOUR,
  mesures: 400 * JOUR, refus_porte: 400 * JOUR, actes: 400 * JOUR,
} as const;

/** La durée pendant laquelle chaque canal relivre un événement : sa trace d'effacement reste ce temps, et la marge. */
export const RELIVRAISON = { whatsapp: 7 * JOUR, instagram: 36 * HEURE, site: 0, essai: 0 } as const;
/** Jamais plus courte que la marge de la porte, qui refuse un événement plus vieux que sa relivraison (E5). */
export const MARGE_RELIVRAISON = JOUR;

/** Ce que les purges lisent de l'instance : `ctx.storage`. */
export type Stockage = Pick<DurableObjectStorage, "sql" | "transactionSync">;
/** Les lignes parties, par table, et le nom des purges tombées en panne. */
export interface Bilan {
  lignes: Record<string, number>;
  pannes: string[];
}
type Lignes = Bilan["lignes"];

const noter = (n: Lignes, table: string, k: number): number => {
  n[table] = (n[table] ?? 0) + k;
  return k;
};

function enPanne(bilan: Bilan, purge: string): void {
  bilan.pannes.push(purge);
  console.log(JSON.stringify({ entreprises: "purge-en-panne", purge }));
}

/** Efface, et rend le nombre de lignes parties. */
function effacer(s: Stockage, requete: string, ...p: (string | number)[]): number {
  s.sql.exec(requete, ...p);
  return s.sql.exec<{ n: number }>("SELECT changes() AS n").one().n;
}

/** Des écritures d'un bloc ; leurs lignes ne se comptent qu'une fois gardées. */
function dUnBloc(s: Stockage, n: Lignes, ecrire: (siennes: Lignes) => void): Lignes {
  const siennes: Lignes = {};
  s.transactionSync(() => ecrire(siennes));
  for (const [table, k] of Object.entries(siennes)) noter(n, table, k);
  return siennes;
}

/** Une personne au rôle `visiteur` qui n'a plus ni conversation ni envoi programmé part, avec ses signaux. */
function effacerPersonne(s: Stockage, n: Lignes, personne: number): void {
  const partie = effacer(
    s,
    "DELETE FROM personnes WHERE id = ? AND role = 'visiteur' AND NOT EXISTS (SELECT 1 FROM conversations WHERE personne = personnes.id) AND NOT EXISTS (SELECT 1 FROM envois_programmes WHERE personne = personnes.id)",
    personne,
  );
  if (!partie) return;
  noter(n, "personnes", partie);
  noter(n, "signaux", effacer(s, "DELETE FROM signaux WHERE personne = ?", personne));
}

/** `age` : la durée de garde des conversations, propre à l'entreprise. */
type Nuit = (s: Stockage, maintenant: number, n: Lignes, age: number) => void;

const conversations: Nuit = (s, maintenant, n, age) => {
  let lot: { id: number; personne: number }[];
  do {
    lot = s.sql
      .exec<{ id: number; personne: number }>("SELECT id, personne FROM conversations WHERE close_le < ? ORDER BY close_le LIMIT ?", maintenant - age, LOT_PURGE)
      .toArray();
    for (const { id, personne } of lot) {
      // Coupée entre deux lots de messages, la conversation reste, et la nuit suivante la reprend.
      while (noter(n, "messages", effacer(s, "DELETE FROM messages WHERE id IN (SELECT id FROM messages WHERE conversation = ? LIMIT 500)", id)) === LOT_PURGE);
      // La ligne et la personne d'un bloc : une fois la conversation partie, plus rien ne mènerait à la personne.
      dUnBloc(s, n, (l) => {
        noter(l, "echeances", effacer(s, "DELETE FROM echeances WHERE conversation = ?", id));
        noter(l, "conversations", effacer(s, "DELETE FROM conversations WHERE id = ? AND etat = 'close'", id));
        effacerPersonne(s, l, personne);
      });
    }
  } while (lot.length === LOT_PURGE);
};

const envois: Nuit = (s, maintenant, n) => {
  let bloc: Lignes;
  do {
    // D'un bloc aussi : l'envoi parti, plus rien ne mènerait à une personne qui n'a jamais écrit.
    bloc = dUnBloc(s, n, (l) => {
      const partis = s.sql
        .exec<{ personne: number }>(
          "DELETE FROM envois_programmes WHERE id IN (SELECT id FROM envois_programmes WHERE clos_le < ?1 AND jusqu_a < ?1 ORDER BY clos_le LIMIT 500) RETURNING personne",
          maintenant - GARDE.envois_programmes,
        )
        .toArray();
      noter(l, "envois_programmes", partis.length);
      for (const personne of new Set(partis.map((e) => e.personne))) effacerPersonne(s, l, personne);
    });
  } while (bloc.envois_programmes === LOT_PURGE);
};

const tours: Nuit = (s, maintenant, n) => {
  const avant = maintenant - GARDE.tours;
  let bloc: Lignes;
  do {
    // Les appels d'abord, sous la même borne : ils retrouvent leurs tours dans la table.
    bloc = dUnBloc(s, n, (l) => {
      noter(l, "appels_gestes", effacer(s, "DELETE FROM appels_gestes WHERE tour IN (SELECT id FROM tours WHERE id IN (SELECT id FROM tours ORDER BY id LIMIT 500) AND ouvert_le < ?1 AND clos_le IS NOT NULL)", avant));
      noter(l, "tours", effacer(s, "DELETE FROM tours WHERE id IN (SELECT id FROM tours ORDER BY id LIMIT 500) AND ouvert_le < ? AND clos_le IS NOT NULL", avant));
    });
    // Un tour resté ouvert en tête de table ne part pas et rend tous les lots incomplets : on va jusqu'au lot vide.
  } while (bloc.tours);
};

const passages: Nuit = (s, maintenant, n) => {
  while (noter(n, "passages", effacer(s, "DELETE FROM passages WHERE id IN (SELECT id FROM passages ORDER BY id LIMIT 500) AND le < ?", maintenant - GARDE.passages)) === LOT_PURGE);
};

const signaux: Nuit = (s, maintenant, n) => {
  while (noter(n, "signaux", effacer(s, "DELETE FROM signaux WHERE id IN (SELECT id FROM signaux WHERE clos_le < ? ORDER BY clos_le LIMIT 500)", maintenant - GARDE.signaux)) === LOT_PURGE);
};

const effacements: Nuit = (s, maintenant, n) => {
  for (const [canal, duree] of Object.entries(RELIVRAISON))
    while (
      noter(
        n,
        "effacements",
        effacer(
          s,
          "DELETE FROM effacements WHERE (canal, identifiant_e) IN (SELECT canal, identifiant_e FROM effacements WHERE canal = ?1 AND le < ?2 ORDER BY le LIMIT 500)",
          canal,
          maintenant - duree - MARGE_RELIVRAISON,
        ),
      ) === LOT_PURGE
    );
};

const compteurs: Nuit = (s, maintenant, n) => {
  noter(n, "compteurs", effacer(s, "DELETE FROM compteurs WHERE jour < ?", maintenant - GARDE.compteurs));
};

const NUIT: Record<string, Nuit> = { conversations, envois, tours, passages, signaux, effacements, compteurs };

/**
 * La nuit d'une instance. `dureeConversations` : le réglage de l'entreprise, compté depuis la clôture ; sa liste fermée ne
 * descend pas sous 7 jours et la marge, pour qu'un événement relivré trouve encore son message.
 */
export function purgerInstance(s: Stockage, maintenant: number, dureeConversations: number): Bilan {
  const bilan: Bilan = { lignes: {}, pannes: [] };
  for (const [nom, purge] of Object.entries(NUIT))
    try {
      purge(s, maintenant, bilan.lignes, dureeConversations);
    } catch {
      enPanne(bilan, nom);
    }
  return bilan;
}

/**
 * Les appels signés déjà vus : à chaque passage de l'alarme, pas la nuit, la table prend une ligne par appel. `fenetre` : la
 * fenêtre d'acceptation de l'enveloppe et sa marge (le contrat d'E3).
 */
export function purgerAppelsVus(s: Stockage, maintenant: number, fenetre: number): Bilan {
  const bilan: Bilan = { lignes: {}, pannes: [] };
  try {
    while (noter(bilan.lignes, "appels_vus", effacer(s, "DELETE FROM appels_vus WHERE id IN (SELECT id FROM appels_vus WHERE le < ? ORDER BY le LIMIT 500)", maintenant - fenetre)) === LOT_PURGE);
  } catch {
    enPanne(bilan, "appels_vus");
  }
  return bilan;
}

/** La nuit de la base de routage. Les refus partent par jour, en une écriture. */
export async function purgerRoutage(db: D1Database, maintenant: number): Promise<Bilan> {
  const bilan: Bilan = { lignes: {}, pannes: [] };
  const purges = [
    { table: "mesures", parLots: true, requete: "DELETE FROM mesures WHERE (jour, entreprise, canal, issue) IN (SELECT jour, entreprise, canal, issue FROM mesures WHERE jour < ? ORDER BY jour LIMIT 500)" },
    { table: "refus_porte", parLots: false, requete: "DELETE FROM refus_porte WHERE jour < ?" },
    { table: "actes", parLots: true, requete: "DELETE FROM actes WHERE id IN (SELECT id FROM actes ORDER BY id LIMIT 500) AND le < ?" },
  ] as const;
  for (const { table, parLots, requete } of purges)
    try {
      let k: number;
      do k = noter(bilan.lignes, table, (await db.prepare(requete).bind(maintenant - GARDE[table]).run()).meta.changes);
      while (parLots && k === LOT_PURGE);
    } catch {
      enPanne(bilan, table);
    }
  return bilan;
}
