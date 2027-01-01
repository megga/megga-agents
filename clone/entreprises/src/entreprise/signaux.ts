// Les signaux d'une entreprise (plan 26.E, E4) : ce qu'elle doit savoir sans le demander. L'alarme les remet à son serveur par le relais,
// l'équipe peut aussi les lire. Un signal dit un fait et désigne sa conversation et son message par leur rang, jamais un texte ; il a la
// même forme dans les deux cas. Il part au moins une fois : l'entreprise reconnaît par son rang celui qu'elle a déjà.
//
// Une remise à la fois. Un signal que le serveur refuse se repousse seul ; un serveur qui ne répond pas repousse toute la file d'un coup.

import { empreintesDe } from "../porte/routage";
import { CANAUX, epoqueDe, type Rang } from "./arrivee";
import { REPLI_MAX_MS, REPLI_MS } from "./delai";
import { aUneCle, signerAppel } from "./enveloppe";
import type { Contexte } from "./envoi";
import { GESTE_DELAI_MS, joindre } from "./gestes";
import { nomDe, noter } from "./journal";
import { Depasse, type Magasin } from "./magasin";
import { echoir } from "./main";
import { compter } from "./plafonds";

/** Les essais d'un signal avant qu'il soit abandonné ; une main à prendre ne l'est jamais. */
export const ESSAIS_SIGNAL = 20;
/** La route des signaux, sous l'adresse déclarée de l'entreprise. */
const ROUTE = "/signaux";
export const SIGNAUX_MAX = 50;
const HEURE = 3_600_000;

export interface Signal {
  rang: Rang;
  genre: string;
  /** L'heure du fait. */
  le: number;
  canal: string | null;
  personne: string | null;
  conversation: Rang | null;
  message: Rang | null;
  details: Record<string, unknown>;
}
interface Ligne extends Record<string, SqlStorageValue> {
  id: number;
  genre: string;
  personne: number | null;
  conversation: number | null;
  message: number | null;
  donnees_c: string | null;
  cree_le: number;
}

/** Un signal tel que l'entreprise le lit. Lève s'il ne se déchiffre pas. */
async function signalDe(m: Magasin, l: Ligne): Promise<Signal> {
  const epoque = epoqueDe(m);
  const rang = (numero: number | null) => (numero === null ? null : { epoque, numero });
  const p = l.personne === null ? undefined : m.sql<{ canal: string; identifiant_e: string; identifiant_c: string }>("SELECT canal, identifiant_e, identifiant_c, nom_c, langue FROM personnes WHERE id = ?", l.personne)[0];
  const { canal: _, personne: __, ...details } = l.donnees_c === null ? {} : (JSON.parse(await m.d(l.donnees_c, `signaux:${l.id}:donnees`)) as Record<string, unknown>);
  return {
    rang: rang(l.id)!, genre: l.genre, le: l.cree_le,
    canal: p?.canal ?? null, personne: p ? await m.d(p.identifiant_c, `personnes:${p.canal}:${p.identifiant_e}:identifiant`) : null,
    conversation: rang(l.conversation), message: rang(l.message), details,
  };
}

/** Les signaux depuis un rang. Le présenter clôt ceux qui le précèdent : une réponse perdue ne perd donc aucun signal. */
export async function lireSignaux(x: Contexte, depuis: Rang | null): Promise<{ signaux: Signal[]; rang: Rang }> {
  const { m } = x;
  const epoque = epoqueDe(m);
  const numero = depuis?.epoque === epoque ? Math.min(depuis.numero, m.dernierRang("signaux")) : 0;
  const lignes = m.ctx.storage.transactionSync(() => {
    if (numero) m.sql("UPDATE signaux SET etat = 'lu', prochain_le = NULL, clos_le = ? WHERE etat = 'a_remettre' AND +id <= ?", x.horloge(), numero);
    return m.sql<Ligne>("SELECT id, genre, personne, conversation, message, donnees_c, cree_le FROM signaux WHERE id > ? ORDER BY id LIMIT ?", numero, SIGNAUX_MAX);
  });
  const signaux = await Promise.all(
    lignes.map((l) =>
      signalDe(m, l).catch(async (e) => {
        // Un signal abîmé ne cache pas les suivants : il garde ce qui se lit sans sa clé.
        await noter(x, "signal-illisible", { erreur: nomDe(e) });
        const rang = (n: number | null) => (n === null ? null : { epoque, numero: n });
        return { rang: { epoque, numero: l.id }, genre: l.genre, le: l.cree_le, canal: null, personne: null, conversation: rang(l.conversation), message: rang(l.message), details: {} };
      }),
    ),
  );
  return { signaux, rang: { epoque, numero: lignes.at(-1)?.id ?? numero } };
}

// ---------- La remise ----------

/** L'heure du prochain essai, ou null si rien n'attend. */
export const prochainSignal = (m: Magasin): number | null => m.sql<Record<"MIN(prochain_le)", number | null>>("SELECT MIN(prochain_le) FROM signaux WHERE etat = 'a_remettre'")[0]["MIN(prochain_le)"];

const delaiRepli = async (m: Magasin): Promise<number> => (await m.config()).durees.repli_heures * HEURE;

/**
 * Un essai manqué : pour ce signal, ou pour tous ceux qui sont dus. Chacun revient plus tard que la fois d'avant ; au dernier essai, il
 * est abandonné et reste lisible. Une main à prendre revient au plus tard à l'heure de son alerte.
 */
function repousser(m: Magasin, maintenant: number, repli: number, signal: number | null = null): void {
  m.ctx.storage.transactionSync(() => {
    m.sql(
      "UPDATE signaux SET etat = 'abandonne', essais = essais + 1, prochain_le = NULL, clos_le = ?1 WHERE etat = 'a_remettre' AND prochain_le <= ?1 AND genre <> 'main_a_prendre' AND essais + 1 >= ?2 AND (?3 IS NULL OR id = ?3)",
      maintenant, ESSAIS_SIGNAL, signal,
    );
    m.sql(
      "UPDATE signaux SET essais = essais + 1, prochain_le = MIN(?1 + MIN(?2 << MIN(essais, 20), ?3), CASE WHEN genre = 'main_a_prendre' AND alerte_le IS NULL AND cree_le + ?4 > ?1 THEN cree_le + ?4 ELSE ?1 + ?3 END) WHERE etat = 'a_remettre' AND prochain_le <= ?1 AND (?5 IS NULL OR id = ?5)",
      maintenant, REPLI_MS, REPLI_MAX_MS, repli, signal,
    );
  });
}

/** Le signal dont la remise n'a pas eu de réponse la dernière fois : les autres passent avant lui. */
const MUET = "signal_muet";

/** Remettre ce qui est dû, un signal après l'autre, puis dire les mains à prendre que personne n'a reçues. */
export async function remettre(x: Contexte, ouvert: () => boolean): Promise<void> {
  const { m, env, horloge } = x;
  const repli = await delaiRepli(m);
  let adresse: string | null = null;
  const compte: Record<string, number> = {};
  const manquer = (refus: string, signal: number | null = null) => {
    compte[refus] = (compte[refus] ?? 0) + 1;
    repousser(m, horloge(), repli, signal);
  };
  while (ouvert() && !m.coupee()) {
    const dus = m.sql<Ligne>("SELECT id, genre, personne, conversation, message, donnees_c, cree_le FROM signaux WHERE etat = 'a_remettre' AND prochain_le <= ? ORDER BY prochain_le, id LIMIT ?", horloge(), 2);
    const l = dus.find((d) => String(d.id) !== m.reglage(MUET)) ?? dus[0];
    if (!l) break;
    if (!aUneCle(m)) {
      manquer("sans_cle");
      break;
    }
    if (adresse === null) {
      const { relais } = await empreintesDe(env, m.entreprise);
      const d = await joindre(x, GESTE_DELAI_MS, () => env.RELAIS.destination({ entreprise: relais }));
      if ("refus" in d) {
        manquer(d.refus);
        break;
      }
      ({ adresse } = d);
      continue;
    }
    let corps: string;
    try {
      corps = JSON.stringify(await signalDe(m, l));
    } catch {
      // Le sien seul : il ne se déchiffre pas.
      manquer("abime", l.id);
      continue;
    }
    const signe = await signerAppel(x, { adresse, route: ROUTE, role: "", corps });
    // Rien n'attend entre cette relecture et le départ : coupée, lue par l'équipe ou effacée entre-temps, rien ne part.
    if (m.coupee()) break;
    if (!m.sql("SELECT id FROM signaux WHERE id = ? AND etat = 'a_remettre'", l.id).length) continue;
    const r = await joindre(x, GESTE_DELAI_MS, () => env.RELAIS.remettreSignal(signe));
    if (!m.prete()) return;
    if (!("refus" in r)) m.sql("UPDATE signaux SET etat = 'remis', prochain_le = NULL, clos_le = ? WHERE id = ? AND etat = 'a_remettre'", horloge(), l.id);
    else if (r.refus === "statut") manquer("statut", l.id);
    else {
      m.poser(MUET, l.id);
      manquer(r.refus);
      break;
    }
  }
  for (const [refus, n] of Object.entries(compte)) await noter(x, "signal-non-remis", { refus, n });
  if (!m.coupee()) await alerter(x, repli);
}

/** Une remise tombée en panne elle-même : tout ce qui est dû revient plus tard, comme après un échec. */
export async function remettreTombee({ m, horloge }: Contexte): Promise<void> {
  if (m.prete()) repousser(m, horloge(), await delaiRepli(m).catch(() => 2 * HEURE));
}

// ---------- L'alerte d'une main à prendre ----------

/**
 * Les mains à prendre que l'entreprise n'a ni reçues ni lues à temps : MEGGA l'apprend par son journal, et la personne reçoit le texte de
 * l'entreprise si sa conversation attend toujours, pour ce même passage de main. Une seule fois par signal.
 */
async function alerter(x: Contexte, repli: number): Promise<void> {
  const { m, horloge } = x;
  const { textes } = await m.config();
  for (const s of m.sql<{ id: number; conversation: number; cree_le: number }>("SELECT id, conversation, cree_le FROM signaux WHERE etat = 'a_remettre' AND genre = 'main_a_prendre' AND alerte_le IS NULL AND cree_le < ?", horloge() - repli + 1)) {
    const situer = () => {
      const c = m.sql<{ personne: number; etat: string; main_le: number | null; mention_due: number; canal: string; role: string }>(
        "SELECT c.personne, c.etat, c.main_le, c.mention_due, p.canal, p.role FROM conversations c JOIN personnes p ON p.id = c.personne WHERE c.id = ?",
        s.conversation,
      )[0];
      const attend = !!c && !!textes.repli && c.etat === "a_repondre" && c.main_le !== null && c.main_le <= s.cree_le && c.role !== "bloque" && Object.hasOwn(CANAUX, c.canal) && (!c.mention_due || !!textes.mention);
      return { c, coupee: m.coupee(), regles: !attend ? [] : c.mention_due ? (["mention", "repli"] as const) : (["repli"] as const) };
    };
    let vu: ReturnType<typeof situer>;
    const dite = await m.ecrire(
      () => {
        vu = situer();
        return vu.coupee ? [] : vu.regles.map((r) => ({ table: "messages" as const, texte: textes[r]! }));
      },
      (scelles) => {
        if (JSON.stringify(situer()) !== JSON.stringify(vu)) throw new Depasse();
        const maintenant = horloge();
        if (vu.coupee || !m.ecrites("UPDATE signaux SET alerte_le = ? WHERE id = ? AND alerte_le IS NULL AND etat = 'a_remettre'", maintenant, s.id)) return false;
        const { c, regles } = vu;
        compter(m, maintenant, "main_non_prise", c?.canal ?? "");
        scelles.forEach((scelle, n) =>
          m.rang(
            m.sql<{ id: number }>(
              "INSERT INTO messages (conversation, personne, canal, sens, auteur, regle, texte_c, etat, motif, tour, le) VALUES (?, ?, ?, 'sortant', ?, ?, ?, ?, ?, ?, ?) RETURNING id",
              s.conversation, c.personne, c.canal, "regle", regles[n], scelle.c, "a_envoyer", null, null, maintenant,
            ),
            scelle,
          ),
        );
        if (scelles.length) {
          m.sql("UPDATE conversations SET mention_due = 0, dernier_le = ? WHERE id = ?", maintenant, s.conversation);
          echoir(m, s.conversation, "envoi", maintenant, maintenant);
        }
        return true;
      },
    );
    if (dite) await noter(x, "main-non-prise", { alerte: 1 });
  }
}
