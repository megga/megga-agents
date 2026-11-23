// La file « À valider » et le journal, tels que le titulaire les lit (lot C4.1) : chaque action dite par ses éléments
// (la console en fait une phrase), ce qui l'a provoquée, l'aperçu exact de ce qui partira, et le lot pour un genre déjà sûr.
// Repris du lot 9.1 : une proposition ne se tranche qu'une fois, son entrée est vidée dès qu'elle est close, son expiration
// est écrite au journal. Rien de tout cela ne sort de l'instance : MEGGA n'en voit que des nombres.

import type { Magasin } from "./magasin";
import type { Cause, Motif } from "./moteur";
import { adresseSeule } from "./moteur";

/** Le nombre de décisions du titulaire, toutes « oui » sans retouche, qui rendent un genre d'action sûr pour le lot. */
export const LOT_APRES = 5;

export type Contact = { adresse: string; nom: string | null };
export type MailVu = { de: Contact; sujet: string } | null;

export type Apercu =
  | { outil: "envoyer_mail"; a: Contact; sujet: string; corps: string; reponseA: MailVu }
  | { outil: "archiver_mail"; mail: MailVu }
  | { outil: "creer_evenement"; titre: string; debut: string; fin: string; avec: Contact[] }
  | { outil: string };

export type CauseLisible =
  | { genre: "demande"; texte: string }
  | { genre: "mail"; de: Contact; sujet: string }
  | { genre: "mail" }
  | { genre: "mission" }
  | { genre: "regle" };

/** Le nom de chaque adresse confirmée du portrait. */
async function annuaire(m: Magasin): Promise<Map<string, string>> {
  const a = new Map<string, string>();
  // Les personnes confirmées seulement : un nom tiré d'un mail reçu est écrit par son expéditeur. La première gagne.
  for (const p of m.sql<{ nom_c: string; courriel_c: string | null }>("SELECT nom_c, courriel_c FROM personnes WHERE courriel_c IS NOT NULL AND confirme = 1 ORDER BY id")) {
    const courriel = (await m.d(p.courriel_c as string, "personnes:courriel")).trim().toLowerCase();
    if (courriel && !a.has(courriel)) a.set(courriel, await m.d(p.nom_c, "personnes:nom"));
  }
  return a;
}

/** « Julie Martin <julie@x.fr> » ou « julie@x.fr » : l'adresse, et le nom du portrait, à défaut celui du champ. */
function contact(champ: string, annu: Map<string, string>): Contact {
  const adresse = adresseSeule(champ) ?? champ.trim();
  const affiche = champ.match(/^\s*"?([^"<]+?)"?\s*</)?.[1]?.trim();
  return { adresse, nom: annu.get(adresse.toLowerCase()) ?? (affiche || null) };
}

async function mailVu(m: Magasin, id: unknown, annu: Map<string, string>): Promise<MailVu> {
  const x = m.sql<{ de_c: string; sujet_c: string }>("SELECT de_c, sujet_c FROM mails WHERE id = ?", Number(id))[0];
  if (!x) return null;
  return { de: contact(await m.d(x.de_c, "mails:de"), annu), sujet: await m.d(x.sujet_c, "mails:sujet") };
}

const s = (v: unknown) => (typeof v === "string" ? v : "");

/** Un objet JSON, ou {} pour tout le reste (illisible, null, tableau, texte). */
function objet(t: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(t);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Ce que le journal garde d'une action qui n'est pas partie (refusée, expirée) : à qui et quoi, jamais le texte (repris du
 * lot 9.1 : l'entrée d'une demande close est vidée).
 */
export function sansTexte(e: Record<string, unknown>): Record<string, unknown> {
  const { corps: _corps, ...reste } = e;
  return reste;
}

/** Ce qui partira, tel quel : pour un mail, l'adresse, le sujet et le texte entiers. */
export async function apercu(m: Magasin, outil: string, e: Record<string, unknown>, annu: Map<string, string>): Promise<Apercu> {
  switch (outil) {
    case "envoyer_mail":
      return { outil, a: contact(s(e.a), annu), sujet: s(e.sujet), corps: s(e.corps), reponseA: e.en_reponse_a === undefined ? null : await mailVu(m, e.en_reponse_a, annu) };
    case "archiver_mail":
      return { outil, mail: await mailVu(m, e.id, annu) };
    case "creer_evenement":
      return { outil, titre: s(e.titre), debut: s(e.debut), fin: s(e.fin), avec: Array.isArray(e.avec) ? e.avec.map((x) => contact(s(x), annu)) : [] };
    default:
      return { outil };
  }
}

/** Ce qui a provoqué une tâche, lisible. */
async function causeDe(m: Magasin, tache: string | null, annu: Map<string, string>): Promise<CauseLisible | null> {
  if (!tache) return null;
  const t = m.sql<{ origine: string; cause_c: string | null }>("SELECT origine, cause_c FROM taches WHERE id = ?", tache)[0];
  if (!t) return null;
  let c: Cause | null = null;
  try {
    c = t.cause_c ? (JSON.parse(await m.d(t.cause_c, "taches:cause")) as Cause) : null;
  } catch {
    // Illisible : la carte se montre sans sa cause.
  }
  if (c?.genre === "demande") return { genre: "demande", texte: c.texte };
  if (c?.genre === "mail") {
    const v = await mailVu(m, c.ref, annu);
    return v ? { genre: "mail", ...v } : { genre: "mail" };
  }
  if (t.origine === "mission" || c?.genre === "mission") return { genre: "mission" };
  if (t.origine === "contenu") return { genre: "mail" };
  return null;
}

const groupe = (domaine: string, genre: string) => `${domaine}:${genre}`;

/**
 * Un genre d'action est sûr quand les LOT_APRES dernières décisions du titulaire sur lui, prises une à une, ont toutes été
 * « oui » sans retouche. Un « oui » en lot (valide_lot) ne compte pas : les lots ne se nourrissent pas d'eux-mêmes.
 */
export function sur(m: Magasin, domaine: string, genre: string): boolean {
  const l = m.sql<{ resultat: string }>(
    "SELECT resultat FROM episodes WHERE domaine = ? AND genre = ? AND resultat IN ('valide','retouche','refuse') ORDER BY id DESC LIMIT ?",
    domaine,
    genre,
    LOT_APRES,
  );
  return l.length === LOT_APRES && l.every((x) => x.resultat === "valide");
}

/** Une proposition peut-elle partir en lot : son motif est un réglage du titulaire, et son genre est sûr. */
export const enLot = (m: Magasin, v: { domaine: string; genre: string; motif: string | null }) => v.motif === ("reglage" satisfies Motif) && sur(m, v.domaine, v.genre);

/** La file : les propositions qui attendent encore (une proposition échue n'y est plus, même avant son alarme). */
export async function attente(m: Magasin) {
  const annu = await annuaire(m);
  const surs = new Map<string, boolean>();
  const l = [];
  for (const v of m.sql<{ id: number; tache: string; domaine: string; genre: string; outil: string; entree_c: string; raison: string; motif: string | null; cree_le: number; expire_le: number }>(
    "SELECT * FROM a_valider WHERE etat = 'en_attente' AND expire_le > ? ORDER BY id",
    Date.now(),
  )) {
    const entree = objet(await m.d(v.entree_c, "a_valider:entree").catch(() => ""));
    const g = groupe(v.domaine, v.genre);
    if (!surs.has(g)) surs.set(g, sur(m, v.domaine, v.genre));
    const apercuLu = await apercu(m, v.outil, entree, annu).catch((): Apercu => ({ outil: v.outil }));
    l.push({
      id: v.id,
      domaine: v.domaine,
      genre: v.genre,
      outil: v.outil,
      entree,
      apercu: apercuLu,
      cause: await causeDe(m, v.tache, annu).catch(() => null),
      motif: v.motif,
      raison: v.raison,
      lot: v.motif === "reglage" && !!surs.get(g),
      cree: new Date(v.cree_le).toISOString(),
      expire: new Date(v.expire_le).toISOString(),
    });
  }
  return l;
}

/** Le journal lisible, du plus récent au plus ancien : chaque action, ce qui l'a provoquée, son résultat. */
export async function journal(m: Magasin, limite = 100) {
  const annu = await annuaire(m);
  const l = [];
  for (const e of m.sql<{ id: number; tache: string | null; domaine: string; genre: string; resume_c: string; resultat: string; distance: number | null; le: number }>(
    "SELECT * FROM episodes ORDER BY id DESC LIMIT ?",
    limite,
  )) {
    // Le résumé d'un épisode : le nom de l'outil, puis son entrée en JSON (moteur.ts).
    const resume = await m.d(e.resume_c, "episodes:resume").catch(() => "");
    const blanc = resume.indexOf(" ");
    const outil = blanc < 0 ? resume : resume.slice(0, blanc);
    // Un résumé d'une autre forme : l'outil seul.
    const entree = blanc < 0 ? {} : objet(resume.slice(blanc + 1));
    l.push({
      id: e.id,
      domaine: e.domaine,
      genre: e.genre,
      apercu: await apercu(m, outil, entree, annu).catch((): Apercu => ({ outil })),
      cause: await causeDe(m, e.tache, annu).catch(() => null),
      resultat: e.resultat,
      distance: e.distance,
      le: new Date(e.le).toISOString(),
    });
  }
  return l;
}

/** Close une proposition : son état, et son entrée vidée (ce qui est parti reste au journal, chiffré). */
export function clore(m: Magasin, id: number, etat: string): void {
  m.sql("UPDATE a_valider SET etat = ?, entree_c = '' WHERE id = ?", etat, id);
}

/** Une proposition échue : rien ne part ; elle est écrite au journal, puis close. Sans effet si elle n'attend plus. */
export async function expirer(m: Magasin, id: number): Promise<boolean> {
  const v = m.sql<{ tache: string; domaine: string; genre: string; outil: string; entree_c: string; etat: string }>("SELECT * FROM a_valider WHERE id = ?", id)[0];
  if (!v || v.etat !== "en_attente") return false;
  const entree = sansTexte(objet(await m.d(v.entree_c, "a_valider:entree").catch(() => "")));
  m.sql(
    "INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, ?, ?, ?, 'expire', ?)",
    v.tache,
    v.domaine,
    v.genre,
    await m.c(`${v.outil} ${JSON.stringify(entree)}`, "episodes:resume"),
    Date.now(),
  );
  clore(m, id, "expire");
  m.compter("propositions_expirees");
  return true;
}
