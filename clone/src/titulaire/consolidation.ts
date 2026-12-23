// La consolidation de nuit, v1 (lot C3.2, docs/clone-agent/04, « Comment on le remplit ») : dans l'instance, sans aucun
// modèle (rien ne sort). Elle fond les doublons, recalcule les certitudes, garde les meilleurs exemples et prépare au plus
// trois questions pour le point du jour. Ce que le titulaire a dit ou confirmé gagne toujours.

import { certitudeDe, cleFait, cleLien, clePersonne, ecrireQuestion, normal, normalCourriel, refuser } from "./extraction";
import type { Magasin } from "./magasin";
import { expirer as expirerJeu } from "./jeu";
import { oublierVecteurs, vectoriser } from "./sens";
import { repondreApprentissage } from "./apprendre";
import { expirerMoment } from "./apprentissage";

/** Les exemples gardés par contexte, au plus. */
export const EXEMPLES_PAR_CONTEXTE = 5;
/**
 * Les questions en attente, au plus, par genre (personne, décision, préférence, autonomie) : une question d'un genre ne prend
 * jamais la place d'une autre. Un fait lu qui contredit le titulaire (conflit) passe outre.
 */
export const QUESTIONS_MAX = 3;
/** Une personne lue dans tant de mails mérite une question. */
const VU_POUR_QUESTION = 3;
/** Une question posée sans réponse s'efface après ce délai : elle laisse la place à d'autres. */
const QUESTION_EXPIRE = 14 * 86_400_000;

export async function consolider(m: Magasin): Promise<void> {
  // Les réponses du moment dont la semaine ou le mois est passé (banque.ts) : effacées d'abord.
  expirerMoment(m);
  // Les personnes : une adresse, une personne. Une personne déduite qui a la même adresse (ou, sans adresse, le même nom)
  // qu'une autre se fond dans la plus ancienne, ou dans celle que le titulaire a confirmée.
  const personnes = [];
  for (const p of m.sql<{ id: number; nom_c: string; courriel_c: string | null; lien_c: string | null; lien_dit: number; confirme: number; vu: number; source: string }>(
    "SELECT id, nom_c, courriel_c, lien_c, lien_dit, confirme, vu, source FROM personnes ORDER BY confirme DESC, id",
  ))
    personnes.push({ ...p, cle: p.courriel_c ? `@${normalCourriel(await m.d(p.courriel_c, "personnes:courriel"))}` : `#${normal(await m.d(p.nom_c, "personnes:nom"))}` });
  const gardees = new Map<string, Omit<(typeof personnes)[number], "nom_c" | "courriel_c" | "cle">>();
  const desRecus = (x: { source: string }) => x.source === "gmail_recus";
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
      // Vue dans les envoyés par l'une ou l'autre, la personne gardée tient aux envoyés ; ses reçus ne comptent plus
      // (extraction.ts, noterPersonne).
      if (desRecus(g) && !desRecus(p)) {
        g.vu = p.vu;
        g.source = p.source;
      } else if (desRecus(g) || !desRecus(p)) {
        g.vu += p.vu;
        if (p.source === "gmail_envoyes") g.source = p.source;
      }
    }
    // Un lien dit par le titulaire l'emporte sur un lien lu, même sur une fiche confirmée. Sinon, une fiche pas confirmée sans
    // lien prend celui de l'autre. Sa question, posée sans lui, s'efface.
    if ((p.lien_dit && !g.lien_dit) || (!g.confirme && !g.lien_c && p.lien_c)) {
      g.lien_c = p.lien_c;
      g.lien_dit = p.lien_dit;
      oublierQuestions(m, "personne", g.id);
    }
    m.sql("UPDATE personnes SET vu = ?, source = ?, lien_c = ?, lien_dit = ? WHERE id = ?", g.vu, g.source, g.lien_c, g.lien_dit, g.id);
    m.sql("UPDATE faits SET personne = ? WHERE personne = ?", g.id, p.id);
    m.sql("DELETE FROM personnes WHERE id = ?", p.id);
    // Sa question la nomme, elle : elle s'efface. Une personne gardée pas encore confirmée aura la sienne, dès qu'une place est libre.
    m.sql("DELETE FROM questions WHERE genre = 'personne' AND ref = ?", p.id);
    fondues++;
  }

  // Les faits déduits : le même attribut et la même valeur, un seul fait, vu autant de fois, sensible si l'un l'est.
  const faits = new Map<string, { id: number; vu: number; sensible: number }>();
  for (const f of m.sql<{ id: number; attribut_c: string; valeur_c: string; vu: number; sensible: number }>("SELECT id, attribut_c, valeur_c, vu, sensible FROM faits WHERE confirme = 0 ORDER BY id")) {
    const cle = `${normal(await m.d(f.attribut_c, "faits:attribut"))}|${normal(await m.d(f.valeur_c, "faits:valeur"))}`;
    const g = faits.get(cle);
    if (!g) {
      faits.set(cle, f);
      continue;
    }
    g.vu += f.vu;
    g.sensible = Math.max(g.sensible, f.sensible);
    m.sql("UPDATE faits SET vu = ?, sensible = ? WHERE id = ?", g.vu, g.sensible, g.id);
    m.sql("DELETE FROM faits WHERE id = ?", f.id);
    // Sa question passe au fait gardé (s'il n'en a pas déjà une) avec la valeur qu'elle cite : le « oui » confirme celle-là.
    if (m.sql("UPDATE OR IGNORE questions SET ref = ? WHERE genre = 'conflit' AND ref = ? RETURNING id", g.id, f.id).length)
      m.sql("UPDATE faits SET attribut_c = ?, valeur_c = ? WHERE id = ? AND confirme = 0", f.attribut_c, f.valeur_c, g.id);
    m.sql("DELETE FROM questions WHERE genre = 'conflit' AND ref = ?", f.id);
    fondues++;
  }

  // Les certitudes : ce qui est tiré des mails, d'après le nombre de mails ; ce que le titulaire a confirmé vaut 1, toujours.
  for (const table of ["personnes", "faits"] as const) {
    m.sql(`UPDATE ${table} SET certitude = 1 WHERE confirme = 1 AND certitude <> 1`);
    for (const x of m.sql<{ id: number; vu: number; certitude: number }>(`SELECT id, vu, certitude FROM ${table} WHERE confirme = 0 AND source LIKE 'gmail_%'`))
      if (x.certitude !== certitudeDe(x.vu)) m.sql(`UPDATE ${table} SET certitude = ? WHERE id = ?`, certitudeDe(x.vu), x.id);
  }
  // Une décision dite par le titulaire (une séance, sa réponse à une contradiction) garde sa certitude : ce sont ses mots.
  for (const x of m.sql<{ id: number; vu: number; certitude: number }>("SELECT id, vu, certitude FROM decisions WHERE dit = 0"))
    if (x.certitude !== certitudeDe(x.vu)) m.sql("UPDATE decisions SET certitude = ? WHERE id = ?", certitudeDe(x.vu), x.id);

  // Les exemples tirés des mails : les meilleurs de chaque contexte (la qualité, puis les plus récents).
  // Les corrections de brouillons (retouche) aussi : elles ne s'accumulent pas sans fin.
  for (const { contexte } of m.sql<{ contexte: string }>("SELECT DISTINCT contexte FROM exemples WHERE source LIKE 'gmail_%' OR source = 'retouche'")) {
    const trop = m.sql<{ id: number }>(
      "SELECT id FROM exemples WHERE (source LIKE 'gmail_%' OR source = 'retouche') AND contexte = ? ORDER BY qualite DESC, id DESC LIMIT -1 OFFSET ?",
      contexte,
      EXEMPLES_PAR_CONTEXTE,
    );
    for (const x of trop) m.sql("DELETE FROM exemples WHERE id = ?", x.id);
  }

  // Les questions posées sans réponse depuis longtemps laissent la place ; une préférence proposée part avec la sienne (elle
  // pourra revenir de nouvelles retouches).
  const expire = Date.now() - QUESTION_EXPIRE;
  m.sql("DELETE FROM regles WHERE dure = 0 AND active = 0 AND id IN (SELECT ref FROM questions WHERE genre = 'preference' AND etat = 'posee' AND cree_le < ?)", expire);
  m.sql("DELETE FROM questions WHERE etat = 'posee' AND cree_le < ?", expire);
  // De même celles dont la ligne n'est plus, ou n'est plus à confirmer.
  m.sql("DELETE FROM questions WHERE genre = 'personne' AND ref NOT IN (SELECT id FROM personnes WHERE confirme = 0)");
  m.sql("DELETE FROM questions WHERE genre = 'conflit' AND (ref NOT IN (SELECT id FROM faits WHERE confirme = 0) OR autre NOT IN (SELECT id FROM faits))");
  // Les questions : une personne à qui le titulaire écrit souvent (lue dans ses mails envoyés, jamais seulement dans des
  // reçus : un expéditeur ne devient pas un contact sur une question), qu'il n'a pas confirmée, et pas encore demandée.
  // Trois personnes en attente au plus.
  const enAttente = m.compte("SELECT COUNT(*) AS n FROM questions WHERE genre = 'personne'");
  if (enAttente < QUESTIONS_MAX)
    for (const p of m.sql<{ id: number; nom_c: string; courriel_c: string | null; lien_c: string | null; vu: number; source: string }>(
      "SELECT id, nom_c, courriel_c, lien_c, vu, source FROM personnes WHERE confirme = 0 AND source = 'gmail_envoyes' AND vu >= ? AND id NOT IN (SELECT ref FROM questions WHERE genre = 'personne') ORDER BY vu DESC LIMIT ?",
      VU_POUR_QUESTION,
      QUESTIONS_MAX - enAttente,
    )) {
      const nom = await m.d(p.nom_c, "personnes:nom");
      const courriel = p.courriel_c ? ` (${await m.d(p.courriel_c, "personnes:courriel")})` : "";
      // Un lien dit par le titulaire est repris avec ses mots.
      const lu = p.lien_c ? await m.d(p.lien_c, "personnes:lien") : "";
      const lien = lu ? `, ${LIENS_FR[lu] ?? lu}` : "";
      const texte = `${nom}${courriel}${lien} : je l'ai lu dans ${p.vu} de vos mails. C'est juste ?`;
      await ecrireQuestion(m, { genre: "personne", ref: p.id, texte, source: p.source });
      m.compter("questions_personne");
    }
  // Les vecteurs de ce qui n'en a pas encore (un lot en panne, un fait confirmé dans la journée), et plus d'orphelins.
  await vectoriser(m, 1000);
  // Les tours du jeu abandonnés : leurs textes s'effacent.
  expirerJeu(m);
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
 * Répondre à une question du point du jour ; la question s'efface ensuite. Une personne : oui, elle est confirmée ; non,
 * elle est oubliée et ne reviendra pas. Un fait qui contredit ce que le titulaire a dit : oui, il remplace l'ancien ; non,
 * le fait lu s'efface et ne reviendra pas.
 */
export async function repondre(m: Magasin, id: number, oui: boolean): Promise<void> {
  const q = m.sql<{ genre: string; ref: number; autre: number | null }>("SELECT genre, ref, autre FROM questions WHERE id = ?", id)[0];
  if (!q) throw new Error("question introuvable");
  // Les questions de l'apprentissage (lot C5) : une décision, une préférence, une autonomie.
  if (await repondreApprentissage(m, q, oui)) {
    m.sql("DELETE FROM questions WHERE id = ?", id);
    m.compter(oui ? "questions_oui" : "questions_non");
    return;
  }
  if (q.genre === "personne") {
    const p = m.sql<{ nom_c: string; courriel_c: string | null }>("SELECT nom_c, courriel_c FROM personnes WHERE id = ? AND confirme = 0", q.ref)[0];
    if (!p) {
      m.sql("DELETE FROM questions WHERE id = ?", id);
      throw new Error("question introuvable");
    }
    if (oui) m.sql("UPDATE personnes SET confirme = 1, certitude = 1 WHERE id = ?", q.ref);
    else {
      const nom = await m.d(p.nom_c, "personnes:nom");
      const courriel = p.courriel_c ? await m.d(p.courriel_c, "personnes:courriel") : null;
      await refuser(m, clePersonne(nom, courriel), ...(courriel ? [cleLien(nom, courriel)] : []));
      m.sql("DELETE FROM personnes WHERE id = ?", q.ref);
    }
  } else if (q.genre === "conflit") {
    const f = m.sql<{ attribut_c: string; valeur_c: string }>("SELECT attribut_c, valeur_c FROM faits WHERE id = ? AND confirme = 0", q.ref)[0];
    if (!f) {
      m.sql("DELETE FROM questions WHERE id = ?", id);
      throw new Error("question introuvable");
    }
    if (oui) {
      if (q.autre !== null) {
        m.sql("DELETE FROM faits WHERE id = ?", q.autre);
        // Les autres questions sur ce même fait citent une valeur qui n'est plus : elles s'effacent.
        m.sql("DELETE FROM questions WHERE genre = 'conflit' AND autre = ? AND id <> ?", q.autre, id);
      }
      // Confirmé, il prend la date du jour, comme un fait corrigé (faire.ts) : le dossier date chaque fait.
      m.sql("UPDATE faits SET confirme = 1, certitude = 1, source = 'dit', cree_le = ? WHERE id = ?", Date.now(), q.ref);
    } else {
      await refuser(m, cleFait(await m.d(f.attribut_c, "faits:attribut"), await m.d(f.valeur_c, "faits:valeur")));
      m.sql("DELETE FROM faits WHERE id = ?", q.ref);
    }
  }
  m.sql("DELETE FROM questions WHERE id = ?", id);
  oublierVecteurs(m);
  m.compter(oui ? "questions_oui" : "questions_non");
}

/** Une ligne effacée (par le titulaire, ou avec sa source) emporte les questions qui la visent. */
export function oublierQuestions(m: Magasin, genre: "personne" | "fait", id: number): void {
  if (genre === "personne") m.sql("DELETE FROM questions WHERE genre = 'personne' AND ref = ?", id);
  else m.sql("DELETE FROM questions WHERE genre = 'conflit' AND (ref = ? OR autre = ?)", id, id);
}
