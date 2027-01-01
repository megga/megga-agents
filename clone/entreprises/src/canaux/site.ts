// Le canal du site (plan 26.E, E6) : ce qu'il a de propre. Le serveur du site écrit au nom d'un visiteur et attend la réponse dans la
// même requête ; il lit aussi depuis un rang. Ce qui vaut pour tous les canaux reste où il est : l'arrivée d'un message, le tour, l'envoi.
//
// L'attente ne fait qu'accélérer. Elle vit en mémoire, et chaque réveil relit la base : une instance qui tombe perd des attentes, jamais
// un message. Qui attend s'inscrit avant de lire, pour ne manquer aucun réveil. L'alarme sonne quand une étape ou une composition finit,
// pour la seule personne de cette conversation.

import { arriver, personneDe, type Rang, type RefusArrivee } from "../entreprise/arrivee";
import { PLAFONDS_TUS } from "../entreprise/config";
import type { Contexte } from "../entreprise/envoi";
import { debutDe, dechiffreur, type Lecture, lisibles, type Page } from "../entreprise/lectures";
import type { Magasin } from "../entreprise/magasin";
import { noter } from "../entreprise/journal";
import { premierRefusSite, totalDuJour } from "../entreprise/plafonds";

const CANAL = "site";
/** L'identifiant que le site donne à un visiteur : trop long pour être un numéro de téléphone, ou se deviner. */
export const VISITEUR = /^[A-Za-z0-9_-]{32,128}$/;

// Des valeurs de départ, à revoir à la mesure.
/** Ce qu'une requête attend au plus. */
export const ATTENTE_MS = 20_000;
/** Les attentes ensemble : la plus ancienne d'une personne cède sa place ; au-delà de celles de l'entreprise, on répond sans attendre. */
export const ATTENTES_PERSONNE = 5;
export const ATTENTES_ENTREPRISE = 200;
/** Par minute. Les appels qui lisent et ceux qui écrivent se comptent à part : `appelsPersonne` vaut pour chacun. */
export const DEBITS = { appelsPersonne: 60, messagesPersonne: 10, messagesEntreprise: 120, personnesNeuves: 30 } as const;
/** Les personnes comptées dans une minute. Le débit de la porte n'en laisse pas passer autant. */
const PERSONNES_COMPTEES = 1_000;
/** Ce qu'on laisse à une lecture avant de dire à l'entreprise qu'un message attend. */
const A_LIRE_MS = 10_000;
const MINUTE = 60_000;
const HEURE = 60 * MINUTE;

// ---------- Les attentes ----------

class Attente {
  /** Arrivée à sa borne, ou remplacée : elle rend ce qu'il y a. */
  finie = false;
  #sonner: () => void = () => {};
  constructor(readonly personne: number) {}

  /** Le prochain réveil : à prendre avant de lire. */
  reveil(): Promise<void> {
    return new Promise((r) => (this.#sonner = r));
  }
  reveiller(): void {
    this.#sonner();
  }
  finir(): void {
    this.finie = true;
    this.#sonner();
  }
}

export class Attentes {
  /** De la plus ancienne à la plus récente. */
  readonly #toutes = new Set<Attente>();

  get aucune(): boolean {
    return this.#toutes.size === 0;
  }
  #de(personne: number): Attente[] {
    return [...this.#toutes].filter((a) => a.personne === personne);
  }

  /** Nulle quand l'entreprise en a déjà trop. */
  inscrire(personne: number): Attente | null {
    const siennes = this.#de(personne);
    if (siennes.length >= ATTENTES_PERSONNE) {
      this.retirer(siennes[0]);
      siennes[0].finir();
    }
    if (this.#toutes.size >= ATTENTES_ENTREPRISE) return null;
    const a = new Attente(personne);
    this.#toutes.add(a);
    return a;
  }
  retirer(a: Attente): void {
    this.#toutes.delete(a);
  }
  reveiller(personne: number): void {
    for (const a of this.#de(personne)) a.reveiller();
  }
}

// ---------- Le débit ----------

/** `plafond_messages` : celui du jour, que la base compte (config.ts). */
export type RefusDebit = "debit_personne" | "debit_entreprise" | "plafond_messages";
export type Geste = "lire" | "ecrire";

/** Ce que l'entreprise a reçu dans la minute en cours. En mémoire : une instance qui tombe recompte de zéro. */
export class Debits {
  #minute = -1;
  #messages = 0;
  #neuves = 0;
  #heureDite = -1;
  readonly #personnes = new Map<string, Record<Geste, number> & { messages: number }>();

  #compte(personne: string, maintenant: number) {
    const minute = Math.floor(maintenant / MINUTE);
    if (minute !== this.#minute) {
      this.#minute = minute;
      this.#messages = this.#neuves = 0;
      this.#personnes.clear();
    }
    return this.#personnes.get(personne) ?? { lire: 0, ecrire: 0, messages: 0 };
  }

  /** Un appel de plus de cette personne, compté s'il passe. */
  appeler(personne: string, geste: Geste, maintenant: number): RefusDebit | null {
    const c = this.#compte(personne, maintenant);
    if (c[geste] >= DEBITS.appelsPersonne) return "debit_personne";
    if (this.#personnes.size >= PERSONNES_COMPTEES && !this.#personnes.has(personne)) return "debit_entreprise";
    this.#personnes.set(personne, { ...c, [geste]: c[geste] + 1 });
    return null;
  }

  /** Un message de plus passerait-il ? Il ne se compte qu'une fois écrit. */
  refuse(personne: string, neuve: boolean, maintenant: number): RefusDebit | null {
    if (this.#compte(personne, maintenant).messages >= DEBITS.messagesPersonne) return "debit_personne";
    return this.#messages >= DEBITS.messagesEntreprise || (neuve && this.#neuves >= DEBITS.personnesNeuves) ? "debit_entreprise" : null;
  }
  ecrit(personne: string, neuve: boolean, maintenant: number): void {
    const c = this.#compte(personne, maintenant);
    this.#personnes.set(personne, { ...c, messages: c.messages + 1 });
    this.#messages++;
    if (neuve) this.#neuves++;
  }

  /** Le premier refus de l'entreprise dans l'heure pleine en cours est à dire au journal. */
  premierRefus(maintenant: number): boolean {
    const heure = Math.floor(maintenant / HEURE);
    const premier = heure !== this.#heureDite;
    this.#heureDite = heure;
    return premier;
  }
}

// ---------- Écrire et lire ----------

/** Lire ce qui suit `depuis`, en attendant que `fini` soit vrai, au plus la borne. Nulle : la personne n'est plus là. */
async function suivre(x: Contexte, personne: number, depuis: number, attendre: boolean, fini: (p: Page) => boolean): Promise<Lecture | null> {
  const { m, attentes } = x;
  const attente = attendre ? attentes.inscrire(personne) : null;
  const minuteur = attente && setTimeout(() => attente.finir(), x.attente);
  let page: Page | null;
  try {
    for (;;) {
      const reveil = attente?.reveil();
      // Coupée pendant l'attente, rien n'est rendu (appels.ts).
      page = m.coupee() ? null : lisibles(m, personne, depuis);
      if (!page || !attente || attente.finie || fini(page)) break;
      await reveil;
    }
  } finally {
    if (attente) attentes.retirer(attente);
    if (minuteur) clearTimeout(minuteur);
  }
  if (!page) return null;
  const { clair, noterIllisibles } = dechiffreur(x);
  const lecture = await page.rendre(clair);
  await noterIllisibles();
  return lecture;
}

const INCONNUE = { refus: "personne_inconnue" } as const;

export interface Ecrit {
  personne: string;
  message: string;
  texte: string;
  /** L'heure que le site a signée. */
  le: number;
  depuis: Rang | null;
  attendre: boolean;
}

/** Garder le message d'un visiteur, puis attendre que sa conversation n'ait plus rien en cours. Rejoué, le même message attend de même. */
export async function ecrire(x: Contexte, e: Ecrit): Promise<({ message: Rang } & Lecture) | { refus: RefusArrivee | "coupee" }> {
  const { m, horloge, debits } = x;
  const { messages_site_jour = PLAFONDS_TUS.messages_site_jour, alertes_site_jour = PLAFONDS_TUS.alertes_site_jour } = (await m.config()).plafonds;
  const recus = () => totalDuJour(m, horloge(), "recu", CANAL);
  // Au-delà du plafond des messages, seuls des mots d'alerte passent : le même compte sert aux deux.
  const alertePasse = () => recus() < messages_site_jour + alertes_site_jour;
  const connue = await personneDe(m, CANAL, e.personne);
  if (m.coupee()) return { refus: "coupee" };
  // L'accusé d'abord : il ne vise que ce qui était parti quand le visiteur a écrit.
  const depuis = (connue && debutDe(m, connue.id, e.depuis, "accuse", horloge())) ?? 0;
  let auDela = false;
  const garde = await arriver(
    m, CANAL,
    {
      texte: e.texte, personne: e.personne, canal_le: e.le, externe: e.message,
      // Ce que le jour a gardé se compte dans l'écriture du message (arrivee.ts).
      debit: {
        refuse: (neuve) => {
          auDela = recus() >= messages_site_jour;
          return debits.refuse(e.personne, neuve, horloge()) ?? (auDela ? "plafond_messages" : null);
        },
        alertePasse,
        ecrit: (neuve) => debits.ecrit(e.personne, neuve, horloge()),
      },
    },
    horloge,
  );
  if ("refus" in garde) return garde;
  // Un mot d'alerte est passé au-delà du plafond du jour : MEGGA l'apprend comme d'un refus (appels.ts).
  if (auDela && premierRefusSite(m, horloge())) await noter(x, "plafond-messages", { alerte: 1 });
  if (auDela && !alertePasse() && premierRefusSite(m, horloge(), "plafond_alertes")) await noter(x, "plafond-alertes", { alerte: 1 });
  // Son tour part pendant que la requête attend.
  await x.lancer();
  const p = await personneDe(m, CANAL, e.personne);
  const lecture = p && (await suivre(x, p.id, depuis, e.attendre, (page) => !page.en_cours));
  return lecture ? { message: garde.rang, ...lecture } : INCONNUE;
}

/** Ce que le visiteur n'a pas encore lu ; sans rien de neuf, attendre : un humain peut répondre même quand rien n'est en cours. */
export async function lire(x: Contexte, l: { personne: string; depuis: Rang | null; attendre: boolean }): Promise<Lecture | { refus: "personne_inconnue" | "coupee" }> {
  const { m, horloge } = x;
  const p = await personneDe(m, CANAL, l.personne);
  if (m.coupee()) return { refus: "coupee" };
  // Fixé une fois pour toute l'attente : le relire accuserait le message qui vient d'arriver.
  const depuis = p && debutDe(m, p.id, l.depuis, "debut", horloge());
  const lecture = p && depuis !== null && (await suivre(x, p.id, depuis, l.attendre, (page) => page.nombre > 0));
  return lecture || INCONNUE;
}

/** Une étape de cette conversation vient de finir : sa personne relit, si elle attend. */
export function reveillerPersonne({ m, attentes }: Contexte, conversation: number): void {
  if (attentes.aucune || !m.prete()) return;
  const c = m.sql<{ personne: number }>("SELECT personne, etat, mention_due FROM conversations WHERE id = ?", conversation)[0];
  if (c) attentes.reveiller(c.personne);
}

// ---------- Le signal ----------

/**
 * Un message est parti, que le visiteur n'a peut-être plus la page ouverte pour lire : l'entreprise l'apprend si aucune lecture ne
 * l'accuse d'ici là (lectures.ts). Un seul signal attend par conversation. Le neuf remplace celui qui attendait, sous un rang neuf, et
 * désigne le dernier message parti ; il garde son âge, ses essais et l'heure de sa remise.
 */
export function signalerALire(m: Magasin, s: { conversation: number; personne: number; message: number }, maintenant: number): void {
  const attend = m.sql<{ essais: number; prochain_le: number; cree_le: number }>(
    "DELETE FROM signaux WHERE personne = ? AND conversation = ? AND genre = 'message_a_lire' AND etat = 'a_remettre' RETURNING essais, prochain_le, cree_le",
    s.personne, s.conversation,
  )[0];
  const { essais, prochain_le, cree_le } = attend ?? { essais: 0, prochain_le: maintenant + A_LIRE_MS, cree_le: maintenant };
  m.sql("INSERT INTO signaux (genre, personne, conversation, message, essais, prochain_le, cree_le) VALUES ('message_a_lire', ?, ?, ?, ?, ?, ?)", s.personne, s.conversation, s.message, essais, prochain_le, cree_le);
}
