// Le jeu « Qui a écrit ça ? » (lot C3.5, docs/clone-agent/03, « Le jeu », et 04, « Mesurer la ressemblance ») : le clone
// montre deux réponses à un vrai mail reçu, celle que le titulaire a envoyée et celle qu'il aurait écrite. Le titulaire dit
// laquelle est la sienne, et ce qui cloche dans l'autre. Cinq tours.
//
// Ce que le jeu garde : le résultat de chaque tour (des nombres), ce que le titulaire dit qui cloche (une préférence de
// style, dite par lui, liée au registre du tour et proposée : elle s'applique à son « oui », la nuit, comme une préférence
// tirée des retouches, apprendre.ts), et sa vraie réponse quand il l'a reconnue (un exemple de son style, tel quel, dans le
// registre du tour). Les textes d'un tour
// (le mail reçu, les deux réponses) ne vivent que le temps du tour : relus chez Gmail en lecture seule, gardés chiffrés,
// effacés dès la réponse. Rien n'est jamais envoyé.

import { classer, contientA } from "../../passerelle/src/classes";
import { adresseExpediteur } from "../../commun/expediteur";
import type { RechercheMail } from "../../commun/relais";
import * as boite from "./boite";
import { brancheDe, jetonsBoite } from "./comptes";
import { sansCitations } from "./lectures";
import type { Magasin } from "./magasin";
import { duClone } from "./mains";
import { rediger } from "./premier";
import { contientSecret } from "./secrets";
import { secretDOrigine } from "./secret-origine";
import { ADRESSE_OU_LIEN, injonction, normal, normalCourriel } from "./extraction";
import { arrete } from "./abonnement";
import { preferenceConnue } from "./apprendre";
import { nommeUneOubliee } from "./reparler";
import { annuaire, contact } from "./validation";

export const TOURS = 5;
/** Les parties qu'on peut commencer par jour (chacune fait écrire cinq réponses au clone, offertes). */
export const PARTIES_PAR_JOUR = 3;
/** Où chercher des paires : les réponses du titulaire de l'année. */
export const RECHERCHE: RechercheMail = { dossier: "envoyes", jours: 365 };
/** Un mail lu et effacé aussitôt : jamais plus long que ceci à l'écran. */
const EXTRAIT = 1500;
/** Une réponse plus longue se reconnaît à sa longueur, pas à son style : le fil n'est pas joué. */
const REPONSE_MAX = 1200;
/** Un tour que le clone n'arrive pas à écrire est passé après tant d'essais. */
const ESSAIS = 2;
/** Les recherches de fils par jour (une partie trouvée ou non) : la boîte n'est pas relue sans fin. */
const RECHERCHES_PAR_JOUR = 6;
/** Les textes d'un tour prêt et jamais joué s'effacent après ce délai. */
export const TOUR_EXPIRE = 24 * 3600_000;
/**
 * Les remarques du jeu qui attendent leur question, au plus (quinze par jour possibles, trois places de questions) : au-delà,
 * la plus ancienne tombe. Une remarque du jeu est la seule préférence qui a un registre.
 */
export const REMARQUES_EN_ATTENTE = 10;

function bornerRemarques(m: Magasin): void {
  m.sql(
    "DELETE FROM regles WHERE id IN (SELECT id FROM regles WHERE dure = 0 AND active = 0 AND registre IS NOT NULL AND id NOT IN (SELECT ref FROM questions WHERE genre = 'preference') ORDER BY id DESC LIMIT -1 OFFSET ?)",
    REMARQUES_EN_ATTENTE,
  );
}

type Raison = "compte" | "aucun" | "panne" | "pause" | "plafond" | "limite";

/**
 * numero : le tour, parmi ceux qui se jouent vraiment (un fil passé ne compte pas) ; total, dans partie. de et nom : comme
 * un brouillon (premier.Brouillon).
 */
export type TourMontre = { id: number; rang: number; numero: number; de: string; nom: string | null; sujet: string; recu: string; a: string; b: string };
export type EtatJeu = {
  partie: { id: number; tours: number; trompes: number; finie: boolean; total: number } | null;
  tour: TourMontre | null;
  historique: { le: string; tours: number; trompes: number }[];
};

const jour = () => new Date().toISOString().slice(0, 10);

/** Les parties qu'on peut encore commencer aujourd'hui (le prochain pas du mode Learning ne propose pas un jeu fermé). */
export function partiesRestantes(m: Magasin): number {
  const [j, n, r] = (m.reglage("jeu_parties_jour") ?? "").split(":");
  if (j !== jour()) return PARTIES_PAR_JOUR;
  if ((Number(r) || 0) >= RECHERCHES_PAR_JOUR) return 0;
  return Math.max(0, PARTIES_PAR_JOUR - (Number(n) || 0));
}

/** Une boîte mail que le jeu peut lire : branchée, avec le courrier (pas l'agenda seul, pas « à rebrancher »). */
export async function boiteJouable(m: Magasin): Promise<boolean> {
  return brancheDe(await jetonsBoite(m), "mail");
}

/** Sans ce qui est cité, sans la signature (« -- » et ce qui suit) : les deux réponses ont la même forme. */
export const propre = (t: string) =>
  sansCitations(t)
    .split(/^--\s*$/m)[0]
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/**
 * Les textes des tours prêts et jamais joués depuis un jour s'effacent (la partie abandonnée) ; avec tout, les textes de
 * tous les tours, et les parties se closent (une source effacée, Google débranché).
 */
export function expirer(m: Magasin, tout = false): void {
  const ou = tout ? "1 = 1" : "etat = 'pret' AND pret_le < ?";
  const p = tout ? [] : [Date.now() - TOUR_EXPIRE];
  m.sql(`UPDATE jeu_tours SET de_c = NULL, sujet_c = NULL, recu_c = NULL, a_c = NULL, b_c = NULL, etat = CASE WHEN etat = 'pret' THEN 'passe' ELSE etat END WHERE ${ou}`, ...p);
  if (tout) m.sql("UPDATE jeu_parties SET finie = 1 WHERE finie = 0");
}

/** Le titulaire, dans un fil : l'adresse du compte Google, et celle de l'inscription. */
async function moi(m: Magasin): Promise<Set<string>> {
  const s = new Set<string>([(await m.courriel()).toLowerCase()]);
  const g = (await jetonsBoite(m))?.courriel;
  if (g) s.add(g.toLowerCase());
  return s;
}

/**
 * Commencer une partie : chercher chez Gmail des réponses du titulaire à un mail reçu (cinq paires au plus), sans rien en
 * garder que leur identifiant. Une partie en cours est close.
 */
export async function commencer(m: Magasin): Promise<{ tours: number; raison?: Raison }> {
  if (arrete(m)) return { tours: 0, raison: "pause" };
  if (m.depenseDuJour().atteint) return { tours: 0, raison: "plafond" };
  expirer(m);
  const [jourParties, n, r] = (m.reglage("jeu_parties_jour") ?? "").split(":");
  const aujourdhui = jourParties === jour() ? Number(n) : 0;
  const recherches = jourParties === jour() ? Number(r) || 0 : 0;
  if (aujourdhui >= PARTIES_PAR_JOUR || recherches >= RECHERCHES_PAR_JOUR) return { tours: 0, raison: "limite" };
  m.poser("jeu_parties_jour", `${jour()}:${aujourdhui}:${recherches + 1}`);
  if (!brancheDe(await jetonsBoite(m), "mail")) return { tours: 0, raison: "compte" };
  let acces: boite.Acces | null;
  try {
    acces = await boite.ouvrir(m, "mail");
  } catch {
    return { tours: 0, raison: "panne" };
  }
  if (!acces) return { tours: 0, raison: "compte" };
  const paires: { fil: string; envoye: string }[] = [];
  try {
    const r = await boite.lot(m, acces, RECHERCHE, { nombre: 20, corps: false });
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
  m.poser("jeu_parties_jour", `${jour()}:${aujourdhui + 1}:${recherches + 1}`);
  m.compter("jeu_parties");
  return { tours: paires.length };
}

/**
 * Une paire jouable dans un fil : la réponse du titulaire (le mail envoyé) et le mail reçu juste avant, d'un autre que lui ;
 * assez longues, sans donnée sensible (classe A : jamais vers un modèle extérieur, jamais dans le jeu). Un mail
 * reçu dont l'adresse ne se lit pas : rien ne dit de qui il vient, le fil n'est pas joué.
 */
export async function paire(m: Magasin, acces: boite.Acces, fil: string, envoye: string): Promise<{ recu: { de: string; sujet: string; corps: string }; reponse: string } | null> {
  // Un fil supprimé chez Gmail rend [] : il n'est plus jouable.
  const mails = await boite.fil(m, acces, fil);
  const i = mails.findIndex((x) => x.id === envoye);
  if (i <= 0) return null;
  // Un mail envoyé par le clone n'est jamais sa réponse, ni un exemple de son style.
  if (duClone(mails[i].messageId) || m.sql("SELECT 1 FROM sorties WHERE genre = 'mail' AND externe = ?", envoye).length) return null;
  const nous = await moi(m);
  // Le mail reçu : d'un autre que le titulaire (ni un envoi, d'après sa boîte ; ni ses adresses, ni celle d'où part sa
  // réponse, un alias compris).
  const sienne = adresseExpediteur(mails[i].de);
  if (sienne) nous.add(sienne);
  const avant = mails.slice(0, i).filter((x) => x.sens === "recu").reverse().map((mail) => ({ mail, de: adresseExpediteur(mail.de) }));
  const { mail: recu, de } = avant.find((x) => !x.de || !nous.has(x.de)) ?? {};
  if (!recu || !de) return null;
  const corpsRecu = propre(recu.corps).slice(0, 4000);
  const reponse = propre(mails[i].corps);
  if (corpsRecu.length < 20 || reponse.length < 20 || reponse.length > REPONSE_MAX) return null;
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
  expirer(m);
  const partie = m.sql<{ id: number }>("SELECT id FROM jeu_parties WHERE finie = 0 ORDER BY id DESC LIMIT 1")[0];
  if (!partie) return { tour: null, raison: "aucun" };
  const pret = m.sql<{ id: number }>("SELECT id FROM jeu_tours WHERE partie = ? AND etat = 'pret' ORDER BY rang LIMIT 1", partie.id)[0];
  if (pret) return { tour: await montrer(m, pret.id) };
  if (arrete(m)) return { tour: null, raison: "pause" };
  if (m.depenseDuJour().atteint) return { tour: null, raison: "plafond" };
  let acces: boite.Acces | null;
  try {
    acces = await boite.ouvrir(m, "mail");
  } catch {
    return { tour: null, raison: "panne" };
  }
  if (!acces) return { tour: null, raison: "compte" };
  for (const t of m.sql<{ id: number; fil: string; envoye: string; essais: number }>("SELECT id, fil, envoye, essais FROM jeu_tours WHERE partie = ? AND etat = 'a_jouer' ORDER BY rang", partie.id)) {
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
    // Le clone ne voit jamais la vraie réponse de ce tour parmi ses exemples (déjà lue par l'ingestion) : il la recopierait.
    const exclure = new Set(
      m.sql<{ id: number }>("SELECT e.id FROM exemples e JOIN mails x ON x.id = e.ref WHERE x.externe = ?", t.envoye).map((x) => x.id),
    );
    const clone = await rediger(m, p.recu, 0, exclure);
    if (!clone) {
      if (arrete(m)) return { tour: null, raison: "pause" };
      if (m.depenseDuJour().atteint) return { tour: null, raison: "plafond" };
      // Un mail que le clone n'arrive pas à traiter (un refus, une panne qui dure) : passé au bout de deux essais.
      m.sql("UPDATE jeu_tours SET essais = essais + 1, etat = CASE WHEN essais + 1 >= ? THEN 'passe' ELSE etat END WHERE id = ?", ESSAIS, t.id);
      return { tour: null, raison: "panne" };
    }
    const vrai = crypto.getRandomValues(new Uint8Array(1))[0] % 2 ? "a" : "b";
    m.sql(
      "UPDATE jeu_tours SET etat = 'pret', pret_le = ?, de_c = ?, sujet_c = ?, recu_c = ?, a_c = ?, b_c = ?, vrai = ? WHERE id = ?",
      Date.now(),
      await m.c(p.recu.de, "jeu:de"),
      await m.c(p.recu.sujet, "jeu:sujet"),
      await m.c(p.recu.corps.slice(0, EXTRAIT), "jeu:recu"),
      await m.c(vrai === "a" ? p.reponse : propre(clone), "jeu:a"),
      await m.c(vrai === "a" ? propre(clone) : p.reponse, "jeu:b"),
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
  const t = m.sql<{ rang: number; partie: number; de_c: string; sujet_c: string; recu_c: string; a_c: string; b_c: string }>(
    "SELECT rang, partie, de_c, sujet_c, recu_c, a_c, b_c FROM jeu_tours WHERE id = ?",
    id,
  )[0];
  const de = contact(await m.d(t.de_c, "jeu:de"), await annuaire(m));
  return {
    id,
    rang: t.rang,
    numero: m.compte("SELECT COUNT(*) AS n FROM jeu_tours WHERE partie = ? AND etat = 'joue'", t.partie) + 1,
    de: de.adresse,
    nom: de.nom,
    sujet: await m.d(t.sujet_c, "jeu:sujet"),
    recu: await m.d(t.recu_c, "jeu:recu"),
    a: await m.d(t.a_c, "jeu:a"),
    b: await m.d(t.b_c, "jeu:b"),
  };
}

/**
 * Les mots d'un lien qui nomment un proche (la famille, un ami), sans accents ni casse, en français, allemand, italien et
 * anglais : le registre « proche » d'un mail. Un mot qui, dans un lien, dit souvent autre chose n'en est pas : parent,
 * partenaire, parrain, filleul, mémé (« même » sans accent), l'anglais « son » (le français « son comptable »).
 */
const PROCHES = new Set([
  // Français
  "famille", "proche", "proches", "ami", "amie", "amis", "amies", "copain", "copine", "copains", "copines", "pote", "potes",
  "mere", "pere", "maman", "papa", "frere", "soeur", "sœur", "fils", "fille", "enfant", "enfants", "oncle", "tante",
  "cousin", "cousine", "neveu", "niece", "grandmere", "grandpere", "mamie", "mamy", "papi", "papy", "mari", "femme",
  "epoux", "epouse", "conjoint", "conjointe", "compagnon", "compagne", "fiance", "fiancee", "gendre", "bru",
  // Allemand
  "familie", "freund", "freundin", "freunde", "kumpel", "mutter", "vater", "mama", "mutti", "vati", "bruder", "schwester",
  "geschwister", "sohn", "tochter", "kind", "kinder", "onkel", "neffe", "nichte", "oma", "opa", "großmutter", "grossmutter",
  "großvater", "grossvater", "großeltern", "grosseltern", "enkel", "enkelin", "mann", "frau", "ehemann", "ehefrau", "gatte",
  "gattin", "verlobter", "verlobte", "schwiegermutter", "schwiegervater", "schwiegersohn", "schwiegertochter", "schwager",
  "schwagerin",
  // Italien
  "famiglia", "amico", "amica", "amici", "amiche", "madre", "padre", "mamma", "babbo", "fratello", "fratelli", "sorella",
  "sorelle", "figlio", "figlia", "figli", "figlie", "zio", "zia", "zii", "cugino", "cugina", "cugini", "nipote", "nipoti",
  "nonno", "nonna", "nonni", "marito", "moglie", "coniuge", "fidanzato", "fidanzata", "suocero", "suocera", "cognato",
  "cognata", "genero", "nuora",
  // Anglais
  "family", "friend", "friends", "buddy", "mother", "mom", "mum", "mommy", "mummy", "father", "dad", "daddy", "brother",
  "sister", "sibling", "siblings", "daughter", "child", "children", "kid", "kids", "uncle", "aunt", "auntie", "nephew",
  "grandmother", "grandfather", "grandma", "grandpa", "granny", "grandson", "granddaughter", "grandchild", "grandparents",
  "husband", "wife", "spouse", "boyfriend", "girlfriend", "stepmother", "stepfather", "stepson", "stepdaughter",
  "stepbrother", "stepsister",
]);

/** Un lien d'un proche : un de ses mots l'est (« ma sœur », « Schwester », « un ami d'enfance »). */
const proche = (lien: string) => normal(lien).split(/[^\p{L}]+/u).some((w) => PROCHES.has(w));

/**
 * Le registre d'un tour (pro, proche) : celui de la personne à qui le titulaire répondait, d'après son lien dans le portrait
 * (la famille ou un ami : proche) ; pro sinon, ou sans personne connue. L'adresse du mail reçu se lit comme pour la paire.
 */
async function registreDe(m: Magasin, de_c: string | null): Promise<"pro" | "proche"> {
  const a = de_c ? adresseExpediteur(await m.d(de_c, "jeu:de").catch(() => "")) : null;
  // Sans adresse (un nom seul), aucune personne du portrait ne peut être la sienne.
  if (!a) return "pro";
  for (const p of m.sql<{ courriel_c: string; lien_c: string }>("SELECT courriel_c, lien_c FROM personnes WHERE courriel_c IS NOT NULL AND lien_c IS NOT NULL ORDER BY confirme DESC, id"))
    if (normalCourriel(await m.d(p.courriel_c, "personnes:courriel")) === normalCourriel(a)) return proche(await m.d(p.lien_c, "personnes:lien")) ? "proche" : "pro";
  return "pro";
}

/**
 * Répondre à un tour : « a » ou « b » est la sienne. Reconnue, sa vraie réponse devient un exemple de son style dans le
 * registre du tour (sans ce qu'elle cite, bornée, sans adresse ni lien). Ce qui cloche dans l'autre, dit par lui, devient une
 * préférence d'écriture proposée, du même registre : elle s'applique à son « oui ». Les textes du tour s'effacent ; rend la
 * bonne réponse.
 */
export async function repondre(m: Magasin, id: number, choix: "a" | "b", remarque?: string): Promise<{ juste: boolean; vrai: "a" | "b"; finie: boolean }> {
  const t = m.sql<{ partie: number; etat: string; vrai: "a" | "b"; a_c: string; b_c: string; de_c: string | null }>(
    "SELECT partie, etat, vrai, a_c, b_c, de_c FROM jeu_tours WHERE id = ?",
    id,
  )[0];
  if (!t || t.etat !== "pret") throw new Error("tour introuvable");
  const r = (remarque ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  // Le secret se cherche aussi dans le texte d'origine.
  if (r && (contientSecret(r) || secretDOrigine(remarque ?? ""))) throw new Error("valeur invalide : un secret n'est jamais retenu");
  const juste = choix === t.vrai;
  // Préparer d'abord tout ce qui se chiffre, puis écrire d'un coup : jamais un tour à moitié répondu.
  let exemple: string | null = null;
  let sienne = "";
  // Sa réponse reconnue : un exemple de son style, seulement s'il a choisi de faire lire ses mails envoyés (Mes sources).
  if (juste && m.sql("SELECT 1 FROM sources WHERE genre = 'gmail_envoyes'").length) {
    sienne = propre(await m.d(t.vrai === "a" ? t.a_c : t.b_c, t.vrai === "a" ? "jeu:a" : "jeu:b"));
    if (sienne.length >= 20 && sienne.length <= 600 && !contientA(sienne) && !contientSecret(sienne) && !ADRESSE_OU_LIEN.test(sienne) && !injonction(sienne)) exemple = await m.c(sienne, "exemples:texte");
  }
  // Ce qui cloche dans l'autre : seulement s'il a reconnu la sienne (sinon « l'autre » est la sienne, et sa critique
  // apprendrait le contraire de son style).
  const preference = juste ? await preferenceDe(m, r) : null;
  // Le registre du tour, lu avant que ses textes s'effacent.
  const registre = await registreDe(m, t.de_c);
  // Une personne oubliée depuis que ce tour est prêt ne revient pas par un exemple. En dernier : plus rien ne s'attend ensuite ;
  // sans réponse sûre (des refus illisibles), rien ne s'apprend, et le tour compte.
  if (exemple && (await nommeUneOubliee(m, sienne).catch(() => true))) exemple = null;
  m.ctx.storage.transactionSync(() => {
    if (exemple) m.sql("INSERT INTO exemples (contexte, texte_c, source, cree_le, qualite) VALUES (?, ?, 'jeu', ?, 0.6)", `mail:${registre}`, exemple, Date.now());
    if (preference) {
      m.sql("INSERT INTO regles (texte_c, domaine, motif_c, dure, active, registre, cree_le) VALUES (?, 'mails', ?, 0, 0, ?, ?)", preference.texte, preference.motif, registre, Date.now());
      bornerRemarques(m);
    }
    m.sql("UPDATE jeu_tours SET etat = 'joue', choix = ?, de_c = NULL, sujet_c = NULL, recu_c = NULL, a_c = NULL, b_c = NULL WHERE id = ?", choix, id);
    m.sql("UPDATE jeu_parties SET tours = tours + 1, trompes = trompes + ? WHERE id = ?", juste ? 0 : 1, t.partie);
  });
  if (preference) m.compter("jeu_remarques");
  m.compter("jeu_tours");
  if (!juste) m.compter("jeu_trompes");
  const reste = m.compte("SELECT COUNT(*) AS n FROM jeu_tours WHERE partie = ? AND etat IN ('a_jouer', 'pret')", t.partie);
  if (!reste) m.sql("UPDATE jeu_parties SET finie = 1 WHERE id = ?", t.partie);
  // Reconnue sans remarque : il peut encore dire ce qui cloche, une fois, sur ce tour seulement (remarquer, plus bas), avec
  // le registre du tour.
  if (juste && !r) m.poser(DERNIER_RECONNU, `${id}:${registre}`);
  else m.sql("DELETE FROM reglages WHERE cle = ?", DERNIER_RECONNU);
  return { juste, vrai: t.vrai, finie: !reste };
}

/** Le dernier tour où le titulaire a reconnu sa réponse sans rien dire de l'autre. */
const DERNIER_RECONNU = "jeu_dernier_reconnu";

/**
 * Ce qui cloche dans l'autre, dit par lui : une préférence d'écriture (pas une règle dure), jamais deux fois la même ni une
 * qu'il a refusée (comparée aux 30 que portent les consignes, à celles qui attendent sa réponse et aux refusées).
 */
async function preferenceDe(m: Magasin, r: string): Promise<{ texte: string; motif: string } | null> {
  if (!r || contientA(r) || (await preferenceConnue(m, r))) return null;
  return { texte: await m.c(r, "regles:texte"), motif: await m.c("jeu", "regles:motif") };
}

/**
 * Ce qui cloche dans l'autre, dit après le verdict (l'écran Apprendre le demande une fois la sienne reconnue) : seulement pour
 * le dernier tour reconnu, une seule fois, dans le registre de ce tour (une valeur d'avant le registre vaut « pro »). Rend si
 * une préférence est retenue, proposée au titulaire la nuit.
 */
export async function remarquer(m: Magasin, id: number, remarque: string): Promise<{ retenue: boolean }> {
  const [tour, registreLu] = (m.reglage(DERNIER_RECONNU) ?? "").split(":");
  if (tour !== String(id)) throw new Error("tour introuvable");
  const registre = registreLu === "proche" ? "proche" : "pro";
  const r = remarque.replace(/\s+/g, " ").trim().slice(0, 300);
  // Le secret se cherche aussi dans le texte d'origine.
  if (r && (contientSecret(r) || secretDOrigine(remarque))) throw new Error("valeur invalide : un secret n'est jamais retenu");
  m.sql("DELETE FROM reglages WHERE cle = ?", DERNIER_RECONNU);
  const preference = await preferenceDe(m, r);
  if (!preference) return { retenue: false };
  m.sql("INSERT INTO regles (texte_c, domaine, motif_c, dure, active, registre, cree_le) VALUES (?, 'mails', ?, 0, 0, ?, ?)", preference.texte, preference.motif, registre, Date.now());
  bornerRemarques(m);
  m.compter("jeu_remarques");
  return { retenue: true };
}

/** Où en est le jeu : la partie en cours (ou la dernière), son tour prêt, et les parties d'avant (des nombres). */
export async function etat(m: Magasin): Promise<EtatJeu> {
  expirer(m);
  const p = m.sql<{ id: number; tours: number; trompes: number; finie: number }>("SELECT id, tours, trompes, finie FROM jeu_parties ORDER BY id DESC LIMIT 1")[0];
  const pret = p && !p.finie ? m.sql<{ id: number }>("SELECT id FROM jeu_tours WHERE partie = ? AND etat = 'pret' ORDER BY rang LIMIT 1", p.id)[0] : undefined;
  return {
    partie: p ? { id: p.id, tours: p.tours, trompes: p.trompes, finie: !!p.finie, total: m.compte("SELECT COUNT(*) AS n FROM jeu_tours WHERE partie = ? AND etat <> 'passe'", p.id) } : null,
    tour: pret ? await montrer(m, pret.id) : null,
    historique: m
      // Les parties d'avant la dernière : la dernière se montre à part (jamais deux fois).
      .sql<{ cree_le: number; tours: number; trompes: number }>("SELECT cree_le, tours, trompes FROM jeu_parties WHERE finie = 1 AND tours > 0 AND id <> ? ORDER BY id DESC LIMIT 20", p?.id ?? 0)
      .map((x) => ({ le: new Date(x.cree_le).toISOString().slice(0, 10), tours: x.tours, trompes: x.trompes })),
  };
}
