// Le jeu « Qui a écrit ça ? » (lot C3.5, docs/clone-agent/03, « Le jeu », et 04, « Mesurer la ressemblance ») : le clone
// montre deux réponses à un vrai mail reçu, celle que le titulaire a envoyée et celle qu'il aurait écrite. Le titulaire dit
// laquelle est la sienne, et ce qui cloche dans l'autre. Cinq tours.
//
// Ce que le jeu garde : le résultat de chaque tour (des nombres), ce que le titulaire dit qui cloche (une préférence de
// style, dite par lui), et sa vraie réponse quand il l'a reconnue (un exemple de son style, tel quel). Les textes d'un tour
// (le mail reçu, les deux réponses) ne vivent que le temps du tour : relus chez Gmail en lecture seule, gardés chiffrés,
// effacés dès la réponse. Rien n'est jamais envoyé.

import { classer, contientA } from "../../passerelle/src/classes";
import { accesGoogle, jetonsGoogle, servicesDe } from "./comptes";
import { qualiteDe } from "./extraction";
import { sansCitations } from "./lectures";
import type { Magasin } from "./magasin";
import { rediger } from "./premier";
import { contientSecret } from "./secrets";

export const TOURS = 5;
/** Les parties qu'on peut commencer par jour (chacune fait écrire cinq réponses au clone, offertes). */
export const PARTIES_PAR_JOUR = 3;
/** Où chercher des paires : les réponses du titulaire de l'année. */
const RECHERCHE = "in:sent newer_than:365d";
/** Un mail lu et effacé aussitôt : jamais plus long que ceci à l'écran. */
const EXTRAIT = 1500;
const ADRESSE_OU_LIEN = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}|https?:\/\/|www\./iu;

type Raison = "compte" | "aucun" | "panne" | "pause" | "plafond" | "limite";

export type TourMontre = { id: number; rang: number; de: string; sujet: string; recu: string; a: string; b: string };
export type EtatJeu = {
  partie: { id: number; tours: number; trompes: number; finie: boolean } | null;
  tour: TourMontre | null;
  historique: { le: string; tours: number; trompes: number }[];
};

const jour = () => new Date().toISOString().slice(0, 10);
const propre = (t: string) => sansCitations(t).replace(/\n{3,}/g, "\n\n").trim();

/** Le titulaire, dans un fil : l'adresse du compte Google, et celle de l'inscription. */
async function moi(m: Magasin): Promise<Set<string>> {
  const s = new Set<string>([(await m.courriel()).toLowerCase()]);
  const g = (await jetonsGoogle(m))?.courriel;
  if (g) s.add(g.toLowerCase());
  return s;
}

/**
 * Commencer une partie : chercher chez Gmail des réponses du titulaire à un mail reçu (cinq paires au plus), sans rien en
 * garder que leur identifiant. Une partie en cours est close.
 */
export async function commencer(m: Magasin): Promise<{ tours: number; raison?: Raison }> {
  if (m.reglage("coupe_megga") === "1") return { tours: 0, raison: "pause" };
  if (m.depenseDuJour().atteint) return { tours: 0, raison: "plafond" };
  const [jourParties, n] = (m.reglage("jeu_parties_jour") ?? "").split(":");
  const aujourdhui = jourParties === jour() ? Number(n) : 0;
  if (aujourdhui >= PARTIES_PAR_JOUR) return { tours: 0, raison: "limite" };
  if (!(servicesDe(await jetonsGoogle(m)) as string[]).includes("gmail")) return { tours: 0, raison: "compte" };
  let acces: string | null;
  try {
    acces = await accesGoogle(m);
  } catch {
    return { tours: 0, raison: "panne" };
  }
  if (!acces) return { tours: 0, raison: "compte" };
  const paires: { fil: string; envoye: string }[] = [];
  try {
    const r = await m.env.RELAIS.lotGmail({ acces, recherche: RECHERCHE, nombre: 20, corps: false });
    const vus = new Set<string>();
    for (const x of r.mails) {
      if (paires.length >= TOURS) break;
      if (vus.has(x.fil)) continue;
      vus.add(x.fil);
      if (await paire(m, acces, x.fil, x.id)) paires.push({ fil: x.fil, envoye: x.id });
    }
  } catch {
    return { tours: 0, raison: "panne" };
  }
  if (!paires.length) return { tours: 0, raison: "aucun" };
  // La partie d'avant se clôt, et ses textes s'effacent.
  effacerTextes(m);
  m.sql("UPDATE jeu_parties SET finie = 1 WHERE finie = 0");
  m.sql("INSERT INTO jeu_parties (cree_le) VALUES (?)", Date.now());
  const partie = m.dernier();
  for (const [i, p] of paires.entries()) m.sql("INSERT INTO jeu_tours (partie, rang, fil, envoye, cree_le) VALUES (?, ?, ?, ?, ?)", partie, i + 1, p.fil, p.envoye, Date.now());
  m.poser("jeu_parties_jour", `${jour()}:${aujourdhui + 1}`);
  m.compter("jeu_parties");
  return { tours: paires.length };
}

/**
 * Une paire jouable dans un fil : la réponse du titulaire (le mail envoyé) et le mail reçu juste avant, d'un autre que lui ;
 * assez longues, sans donnée sensible (classe A : jamais vers un modèle extérieur, jamais dans le jeu).
 */
async function paire(m: Magasin, acces: string, fil: string, envoye: string): Promise<{ recu: { de: string; sujet: string; corps: string }; reponse: string } | null> {
  const mails = await m.env.RELAIS.filGmail({ acces, fil });
  const i = mails.findIndex((x) => x.id === envoye);
  if (i <= 0) return null;
  const nous = await moi(m);
  const de = (t: string) => (t.match(/<([^>]+)>/)?.[1] ?? t).trim().toLowerCase();
  const recu = [...mails.slice(0, i)].reverse().find((x) => !nous.has(de(x.de)));
  if (!recu) return null;
  const corpsRecu = propre(recu.corps).slice(0, 4000);
  const reponse = propre(mails[i].corps).slice(0, 4000);
  if (corpsRecu.length < 20 || reponse.length < 20) return null;
  if (classer([recu.sujet, corpsRecu, reponse], true).classe === "A") return null;
  return { recu: { de: recu.de, sujet: recu.sujet, corps: corpsRecu }, reponse };
}

/** Effacer les textes de tous les tours qui en ont encore : un tour joué, ou une partie close. */
function effacerTextes(m: Magasin, id?: number): void {
  m.sql(
    `UPDATE jeu_tours SET de_c = NULL, sujet_c = NULL, recu_c = NULL, a_c = NULL, b_c = NULL WHERE ${id === undefined ? "a_c IS NOT NULL OR recu_c IS NOT NULL" : "id = ?"}`,
    ...(id === undefined ? [] : [id]),
  );
}

/**
 * Le tour suivant de la partie en cours, préparé s'il ne l'est pas : le fil relu chez Gmail, la réponse du clone écrite
 * (offerte), les deux réponses placées au hasard. Un fil devenu injouable (supprimé, sensible) est passé.
 */
export async function tourSuivant(m: Magasin): Promise<{ tour: TourMontre | null; raison?: Raison }> {
  const partie = m.sql<{ id: number }>("SELECT id FROM jeu_parties WHERE finie = 0 ORDER BY id DESC LIMIT 1")[0];
  if (!partie) return { tour: null, raison: "aucun" };
  const pret = m.sql<{ id: number }>("SELECT id FROM jeu_tours WHERE partie = ? AND etat = 'pret' ORDER BY rang LIMIT 1", partie.id)[0];
  if (pret) return { tour: await montrer(m, pret.id) };
  if (m.reglage("coupe_megga") === "1") return { tour: null, raison: "pause" };
  if (m.depenseDuJour().atteint) return { tour: null, raison: "plafond" };
  let acces: string | null;
  try {
    acces = await accesGoogle(m);
  } catch {
    return { tour: null, raison: "panne" };
  }
  if (!acces) return { tour: null, raison: "compte" };
  for (const t of m.sql<{ id: number; fil: string; envoye: string }>("SELECT id, fil, envoye FROM jeu_tours WHERE partie = ? AND etat = 'a_jouer' ORDER BY rang", partie.id)) {
    let p: Awaited<ReturnType<typeof paire>>;
    try {
      p = await paire(m, acces, t.fil, t.envoye);
    } catch {
      return { tour: null, raison: "panne" };
    }
    if (!p) {
      m.sql("UPDATE jeu_tours SET etat = 'passe' WHERE id = ?", t.id);
      continue;
    }
    const clone = await rediger(m, p.recu, 0);
    if (!clone) return { tour: null, raison: m.reglage("coupe_megga") === "1" ? "pause" : m.depenseDuJour().atteint ? "plafond" : "panne" };
    const vrai = crypto.getRandomValues(new Uint8Array(1))[0] % 2 ? "a" : "b";
    m.sql(
      "UPDATE jeu_tours SET etat = 'pret', de_c = ?, sujet_c = ?, recu_c = ?, a_c = ?, b_c = ?, vrai = ? WHERE id = ?",
      await m.c(p.recu.de, "jeu:de"),
      await m.c(p.recu.sujet, "jeu:sujet"),
      await m.c(p.recu.corps.slice(0, EXTRAIT), "jeu:recu"),
      await m.c(vrai === "a" ? p.reponse : clone, "jeu:a"),
      await m.c(vrai === "a" ? clone : p.reponse, "jeu:b"),
      vrai,
      t.id,
    );
    return { tour: await montrer(m, t.id) };
  }
  // Plus de tour à jouer : la partie est finie.
  m.sql("UPDATE jeu_parties SET finie = 1 WHERE id = ?", partie.id);
  return { tour: null };
}

async function montrer(m: Magasin, id: number): Promise<TourMontre> {
  const t = m.sql<{ rang: number; de_c: string; sujet_c: string; recu_c: string; a_c: string; b_c: string }>("SELECT rang, de_c, sujet_c, recu_c, a_c, b_c FROM jeu_tours WHERE id = ?", id)[0];
  return {
    id,
    rang: t.rang,
    de: await m.d(t.de_c, "jeu:de"),
    sujet: await m.d(t.sujet_c, "jeu:sujet"),
    recu: await m.d(t.recu_c, "jeu:recu"),
    a: await m.d(t.a_c, "jeu:a"),
    b: await m.d(t.b_c, "jeu:b"),
  };
}

/**
 * Répondre à un tour : « a » ou « b » est la sienne. Reconnue, sa vraie réponse devient un exemple de son style (sans ce
 * qu'elle cite, bornée, sans adresse ni lien). Ce qui cloche dans l'autre, dit par lui, devient une de ses préférences
 * d'écriture. Les textes du tour s'effacent ; rend la bonne réponse.
 */
export async function repondre(m: Magasin, id: number, choix: "a" | "b", remarque?: string): Promise<{ juste: boolean; vrai: "a" | "b"; finie: boolean }> {
  const t = m.sql<{ partie: number; etat: string; vrai: "a" | "b"; a_c: string; b_c: string }>("SELECT partie, etat, vrai, a_c, b_c FROM jeu_tours WHERE id = ?", id)[0];
  if (!t || t.etat !== "pret") throw new Error("tour introuvable");
  const r = (remarque ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (r && contientSecret(r)) throw new Error("valeur invalide : un secret n'est jamais retenu");
  const juste = choix === t.vrai;
  if (juste) {
    const sienne = propre(await m.d(t.vrai === "a" ? t.a_c : t.b_c, t.vrai === "a" ? "jeu:a" : "jeu:b"));
    if (sienne.length >= 20 && sienne.length <= 600 && !contientA(sienne) && !ADRESSE_OU_LIEN.test(sienne))
      m.sql("INSERT INTO exemples (contexte, texte_c, source, cree_le, qualite) VALUES ('mail:pro', ?, 'jeu', ?, ?)", await m.c(sienne, "exemples:texte"), Date.now(), qualiteDe(sienne));
  }
  // Ce qui cloche, dit par le titulaire : une préférence (pas une règle dure), dans le domaine des mails.
  if (r && !contientA(r)) {
    m.sql("INSERT INTO regles (texte_c, domaine, motif_c, dure, cree_le) VALUES (?, 'mails', ?, 0, ?)", await m.c(r, "regles:texte"), await m.c("jeu", "regles:motif"), Date.now());
    m.compter("jeu_remarques");
  }
  m.sql("UPDATE jeu_tours SET etat = 'joue', choix = ? WHERE id = ?", choix, id);
  effacerTextes(m, id);
  m.sql("UPDATE jeu_parties SET tours = tours + 1, trompes = trompes + ? WHERE id = ?", juste ? 0 : 1, t.partie);
  m.compter("jeu_tours");
  if (!juste) m.compter("jeu_trompes");
  const reste = m.compte("SELECT COUNT(*) AS n FROM jeu_tours WHERE partie = ? AND etat IN ('a_jouer', 'pret')", t.partie);
  if (!reste) m.sql("UPDATE jeu_parties SET finie = 1 WHERE id = ?", t.partie);
  return { juste, vrai: t.vrai, finie: !reste };
}

/** Où en est le jeu : la partie en cours (ou la dernière), son tour prêt, et les parties d'avant (des nombres). */
export async function etat(m: Magasin): Promise<EtatJeu> {
  const p = m.sql<{ id: number; tours: number; trompes: number; finie: number }>("SELECT id, tours, trompes, finie FROM jeu_parties ORDER BY id DESC LIMIT 1")[0];
  const pret = p && !p.finie ? m.sql<{ id: number }>("SELECT id FROM jeu_tours WHERE partie = ? AND etat = 'pret' ORDER BY rang LIMIT 1", p.id)[0] : undefined;
  return {
    partie: p ? { id: p.id, tours: p.tours, trompes: p.trompes, finie: !!p.finie } : null,
    tour: pret ? await montrer(m, pret.id) : null,
    historique: m
      .sql<{ cree_le: number; tours: number; trompes: number }>("SELECT cree_le, tours, trompes FROM jeu_parties WHERE finie = 1 AND tours > 0 ORDER BY id DESC LIMIT 20")
      .map((x) => ({ le: new Date(x.cree_le).toISOString().slice(0, 10), tours: x.tours, trompes: x.trompes })),
  };
}
