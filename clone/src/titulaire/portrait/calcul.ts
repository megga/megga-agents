// Le calcul du Portrait de l'onboarding K (écran 7, lot O5b), dans l'instance du titulaire. Trois étapes réelles, que les
// jauges de l'écran suivent : l'analyse (le vecteur bge-m3 du métier, comparé à ceux du catalogue : equipe.ts), l'équipe (un
// appel « lecture » au modèle léger, qui garde de 0 à 3 candidats et écrit les tâches : consignes.ts, relecture.ts) et le
// livrable (un appel à part, un exemple court de document du métier). Rien du clone n'est écrit avant « Continuer » : seul le
// dernier Portrait est gardé, chiffré (réglage portrait_c), avec ses compteurs, et s'efface à la fin de la construction.
//
// Le calcul tourne en tâche : POST /accueil/portrait pose une échéance immédiate (genre « portrait »), que alarm() reprend,
// même après une relance de l'instance, et répond tout de suite. Le modèle est appelé hors de la file du titulaire (enSerie) :
// GET /accueil/portrait répond pendant l'appel ; chaque lecture et chaque écriture de l'état passent, elles, par la file. Une
// étape « en cours » sans calcul actif ni échéance se dit en échec, comme la construction (onboarding.ts, vue).
//
// Le coût. Le compte sans abonnement ne peut rien dépenser par les voies du moteur (offre « aucune », plafond du jour 0) : le
// Portrait appelle la passerelle directement, comme le premier service (premier.ts), avec son propre budget de 0,05 $ par
// compte (portrait_cout_micro), 3 lectures par compte, et une passerelle bornée (sansMontee, sortieMax). Un appel dont le pire
// cas dépasse ce qui reste du budget n'est pas fait. Le coût entre au relevé par m.compter, jamais par m.depenser : la dépense
// du jour d'un compte gratuit (et l'essai démarré le même jour) n'en est pas entamée. Les livrables se comptent dans l'annuaire
// (src/porte/quota-portrait.ts) : la porte les réserve, l'instance rend une réservation qui n'a rien coûté.
//
// Les journaux ne portent que des codes et des nombres : jamais le métier, ni un texte du modèle.

import type { Bloc, ReponseModele } from "../../../commun/modele";
import noms from "../../../commun/specialistes-fr.json";
import { contientAMetier } from "../../../passerelle/src/classes";
import { rendreLivrable } from "../../porte/quota-portrait";
import { paiementOuvert } from "../abonnement";
import type { Domaine, Genre } from "../autonomie";
import { oublierQuestions } from "../consolidation";
import type { Magasin } from "../magasin";
import { lireConstruction } from "../onboarding";
import { oublierVecteurs } from "../sens";
import { CANDIDATS_MAX, type Candidat, candidats, equipeParOutils, estBref, repli } from "./equipe";
import { consigneLecture, consigneLivrable, DEMANDE_LECTURE, DEMANDE_LIVRABLE, SORTIE_LECTURE, SORTIE_LIVRABLE, SYSTEME_LECTURE, SYSTEME_LIVRABLE } from "./consignes";
import { relireLecture, relireLivrable } from "./relecture";

/** Le genre de l'échéance du calcul. */
export const GENRE = "portrait";
/** Le genre de l'échéance qui efface le métier d'un compte qui n'a jamais payé (réponse 13 de Julien). */
export const OUBLI = "oubli_metier";
/** Après combien de temps le métier d'un compte qui n'a jamais payé s'efface, en ms. */
export const OUBLI_MS = 30 * 86_400_000;
/** La version du calcul, dans la clé : une consigne ou une relecture changée ne rend jamais un Portrait d'avant. */
export const VERSION_CALCUL = 4;
/**
 * La version du catalogue dans la clé. Restée à 2 : la version 3 (commun/specialistes.ts) n'ajoute que les métiers, que le
 * Portrait ne lit pas, et la suivre recalculerait chaque Portrait en cours. À changer quand un nom, une description, une
 * catégorie ou une famille change la lecture ; un essai le demande à chaque nouvelle version (portrait-vecteurs.test.ts).
 */
export const VERSION_CATALOGUE = 2;
/** Le budget du Portrait d'un compte, en millionièmes de dollar (l'unité de la passerelle) : 0,05 $. */
export const BUDGET_MICRO = 50_000;
/** Les lectures d'un compte au plus : la première, puis deux après un métier changé. */
export const LECTURES_MAX = 3;
/** Les livrables d'un compte au plus (src/porte/quota-portrait.ts, PLAFOND_COMPTE) : ce que l'écran dit qu'il reste. */
export const LIVRABLES_MAX = 2;
/** Le délai avant qu'une échéance de secours reprenne un calcul coupé par une relance de l'instance, en ms. */
export const FILET_MS = 60_000;
/** Les reprises de secours d'un même calcul au plus : un calcul qui fait tomber l'instance ne tourne pas sans fin. */
const FILETS_MAX = 2;

/**
 * Le prix du pire cas d'un appel, en millionièmes de dollar par jeton : l'entrée la plus chère des routes que le Portrait peut
 * prendre sans montée (le grand modèle maison, 0,35 $ le million), la sortie la plus chère (le léger de Google, 2,50 $ le
 * million ; passerelle/wrangler.jsonc). Un jeton compté pour 3 caractères : plus que ce que les modèles en font.
 */
export const PIRE_PRIX = { entree: 0.35, sortie: 2.5 } as const;
const CARACTERES_PAR_JETON = 3;
/** Le pire cas d'un appel, en millionièmes de dollar : ce que la consigne peut faire en entrée, et sa borne de sortie. */
/** La réservation du détecteur d'entités de la passerelle, à chaque appel (environ 2 400 pour un métier court), arrondie au-dessus. */
export const DETECTEUR_MICRO = 3_000;
export const pireCas = (caracteres: number, sortieMax: number) =>
  Math.ceil((caracteres / CARACTERES_PAR_JETON) * PIRE_PRIX.entree + sortieMax * PIRE_PRIX.sortie) + DETECTEUR_MICRO;
/**
 * Le pire cas des deux appels, avant de connaître leurs consignes (la porte demande la réservation avant le calcul) : les
 * consignes fixes, le métier au plus long, 12 candidats de 500 caractères, 100 outils, 3 tâches et la correction.
 */
const PIRE_LECTURE = pireCas(SYSTEME_LECTURE.length + 2000 + CANDIDATS_MAX * 500 + 100 * 62 + 400, SORTIE_LECTURE);
const PIRE_LIVRABLE = pireCas(SYSTEME_LIVRABLE.length + 2000 + 3 * 250 + 3 * 90 + 600 + 400, SORTIE_LIVRABLE);

export type EtatEtape = "attente" | "en_cours" | "fait" | "echec";
export type EtatLivrable = "attente" | "en_cours" | "fait" | "echec" | "plafond" | "absent";
const CLES = ["analyse", "equipe", "livrable"] as const;

/** Le Portrait gardé, chiffré : tout ce qu'il faut pour le montrer, le reprendre, et le construire à « Continuer ». */
export interface Garde {
  v: 1;
  cle: string;
  travail: string;
  outils: string[];
  /** Un métier vide, des outils cochés : l'équipe vient des outils, sans étape, ni tâche, ni livrable. */
  sansEtapes?: true;
  etapes: Record<(typeof CLES)[number], EtatEtape>;
  candidats: Candidat[];
  equipe: { specialiste: string; tache: string }[];
  taches: { texte: string; domaine: Domaine; genre: Genre }[];
  livrable: { etat: EtatLivrable; texte?: string; specialistes: string[] };
  /** La réservation de l'annuaire que le livrable n'a pas encore prise. */
  jeton?: number;
  /** La correction du client, en attente de la dernière génération ; le livrable d'avant, montré si elle échoue. */
  correction?: string;
  precedent?: string;
  /** La correction est faite : c'était la dernière génération. */
  corrige?: true;
  /** Les livrables qu'il reste au compte, d'après ce que l'instance en a vu (l'annuaire fait foi). */
  restantes: number;
}

/** Ce que l'écran reçoit : des données seulement, jamais un texte d'interface. */
export interface VuePortrait {
  cle: string;
  etapes: { cle: (typeof CLES)[number]; etat: EtatEtape }[];
  equipe: { specialiste: string; tache: string }[];
  taches: { rang: number; texte: string }[];
  livrable: { etat: EtatLivrable; texte?: string; specialistes: string[] };
  restantes: number;
}

export type DemandePortrait = { genre: "calcul"; travail: string; outils: string[] } | { genre: "corriger"; correction: string };
/** La réservation que la porte a tentée : prise, refusée, ou sans adresse. */
export type Jeton = { id: number } | { refuse: "adresse" | "compte" } | { absent: true };
export type ReponsePortrait =
  | { statut: "vide" }
  | { statut: "besoin" }
  | { statut: "garde"; vue: VuePortrait }
  | { statut: "lance"; vue: VuePortrait }
  | { statut: "aucun" }
  | { statut: "refus"; http: 403 | 409; code: "coupe" | "accueil_termine" | "corriger"; erreur: string };

/** L'état en mémoire de l'instance : les calculs qui tournent, et ce que leurs appels en vol engagent. Perdu à une relance. */
export class Memoire {
  actifs = new Set<string>();
  engage = 0;
  lectures = 0;
}

// ---------- Les noms du catalogue en français ----------

const NOMS = noms as Record<string, { nom: string; phrase: string }>;
/** Le nom français d'un spécialiste (la même table que la console, console/src/lib/clone-specialistes.json). */
export const nomFrancais = (id: string): string | undefined => (Object.hasOwn(NOMS, id) ? NOMS[id].nom : undefined);
/** La phrase française du catalogue : le sous-titre d'un spécialiste choisi sans modèle. */
export const phraseFrancaise = (id: string): string => (Object.hasOwn(NOMS, id) ? NOMS[id].phrase : "");

// ---------- La clé, l'état gardé ----------

/** Le métier tel qu'il entre dans la clé : NFC, les espaces réduits. */
export const normaliser = (t: string) => t.normalize("NFC").replace(/\s+/g, " ").trim();

/** La clé d'un Portrait : la version du calcul, la langue, la version du catalogue, le métier normalisé, les outils triés. */
export async function cleDe(langue: string, travail: string, outils: string[]): Promise<string> {
  const texte = JSON.stringify([VERSION_CALCUL, langue, VERSION_CATALOGUE, normaliser(travail), [...outils].sort()]);
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte)));
  return `p2_${[...h].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export async function lire(m: Magasin): Promise<Garde | null> {
  const brut = m.reglage("portrait_c");
  if (!brut) return null;
  try {
    return JSON.parse(await m.d(brut, "reglages:portrait")) as Garde;
  } catch {
    return null;
  }
}
const garder = async (m: Magasin, g: Garde) => m.poser("portrait_c", await m.c(JSON.stringify(g), "reglages:portrait"));

/** Le Portrait se ferme : l'onboarding fini, ou la construction commencée (elle a pris ses choix). */
function ferme(m: Magasin): boolean {
  const c = lireConstruction(m);
  return m.reglage("accueil_termine") === "1" || !!c?.finie || !!c?.etapes.some((e) => e.etat === "fait");
}

/** Un calcul est-il en vie pour cette clé : il tourne, ou une échéance le reprendra ? */
function vivant(m: Magasin, mem: Memoire, cle: string): boolean {
  return mem.actifs.has(cle) || m.compte("SELECT COUNT(*) AS n FROM echeances WHERE genre = ? AND json_extract(donnees, '$.cle') = ?", GENRE, cle) > 0;
}

/** Ce que l'écran voit : une étape « en cours » sans calcul en vie se dit en échec ; le livrable aussi. */
export function vue(g: Garde, enVie: boolean): VuePortrait {
  const etat = (e: EtatEtape): EtatEtape => (e === "en_cours" && !enVie ? "echec" : e);
  const livrable = g.livrable.etat === "en_cours" && !enVie ? "echec" : g.livrable.etat;
  // L'étape du livrable suit le livrable : un livrable qui n'aura pas lieu (plafond, sans adresse) est une étape finie.
  const etapeLivrable = (l: EtatLivrable): EtatEtape => (l === "plafond" || l === "absent" ? "fait" : l);
  return {
    cle: g.cle,
    etapes: g.sansEtapes ? [] : [
      { cle: "analyse", etat: etat(g.etapes.analyse) },
      { cle: "equipe", etat: etat(g.etapes.equipe) },
      { cle: "livrable", etat: etapeLivrable(livrable) },
    ],
    equipe: g.equipe,
    taches: g.taches.map((t, rang) => ({ rang, texte: t.texte })),
    // Pendant une correction, le livrable d'avant ne se montre pas ; il revient si elle échoue sans rien coûter.
    livrable: { etat: livrable, ...(g.livrable.texte && livrable !== "en_cours" ? { texte: g.livrable.texte } : {}), specialistes: g.livrable.specialistes },
    restantes: g.restantes,
  };
}

// ---------- Le budget ----------

const coutFait = (m: Magasin) => m.compte("SELECT COALESCE(SUM(valeur), 0) AS n FROM compteurs WHERE nom = 'portrait_cout_micro'");
const lecturesFaites = (m: Magasin) => m.compte("SELECT COALESCE(SUM(valeur), 0) AS n FROM compteurs WHERE nom = 'portrait_lectures'");
/** Le budget tient-il un appel de ce pire cas, avec ce que les appels en vol engagent déjà ? */
const tient = (m: Magasin, mem: Memoire, pire: number) => coutFait(m) + mem.engage + pire <= BUDGET_MICRO;
/** Une lecture est-elle permise : il en reste, et le budget la tient ? */
const lecturePermise = (m: Magasin, mem: Memoire) => lecturesFaites(m) + mem.lectures < LECTURES_MAX && tient(m, mem, PIRE_LECTURE);

/** Le coût d'un appel, au relevé : celui du Portrait et le coût total du compte. Jamais la dépense du jour. */
function compterCout(m: Magasin, cout: number): void {
  if (!Number.isFinite(cout) || cout <= 0) return;
  m.compter("cout_micro", Math.round(cout));
  m.compter("portrait_cout_micro", Math.round(cout));
}

/** Une réservation de l'annuaire rendue ; une panne la laisse compter (elle ne coûte qu'un livrable de moins au compte). */
async function rendre(m: Magasin, id: number | undefined): Promise<void> {
  if (!id) return;
  await rendreLivrable(m.env, id).catch((e) => console.log(JSON.stringify({ portrait: "rendu-en-panne", genre: e instanceof Error ? e.name : "inconnue" })));
}

// ---------- Les demandes de la porte (dans la file du titulaire) ----------

/**
 * Un POST du Portrait, dans la file du titulaire. Sans `jeton` et quand un livrable est en jeu : « besoin », rien n'est
 * écrit ; la porte réserve, puis redemande avec le jeton. Une réservation donnée qui ne sert plus est rendue ici.
 */
export async function demander(m: Magasin, mem: Memoire, d: DemandePortrait, jeton?: Jeton): Promise<ReponsePortrait> {
  m.titulaire;
  const pris = jeton && "id" in jeton ? jeton.id : undefined;
  let utilise = false;
  try {
    if (ferme(m)) return { statut: "refus", http: 403, code: "accueil_termine", erreur: "onboarding terminé" };
    if (m.reglage("coupe_megga") === "1") return { statut: "refus", http: 403, code: "coupe", erreur: "portrait coupé" };
    const avant = await lire(m);
    const restantes = avant?.restantes ?? LIVRABLES_MAX;

    if (d.genre === "corriger") {
      if (!avant || avant.livrable.etat !== "fait" || !avant.livrable.texte || avant.corrige || avant.correction || restantes <= 0)
        return { statut: "refus", http: 409, code: "corriger", erreur: "correction impossible" };
      if (!tient(m, mem, PIRE_LIVRABLE)) {
        avant.livrable.etat = "plafond";
        await garder(m, avant);
        return { statut: "garde", vue: vue(avant, vivant(m, mem, avant.cle)) };
      }
      if (!jeton) return { statut: "besoin" };
      if ("refuse" in jeton || "absent" in jeton) {
        // Le compte ou l'adresse a ses livrables : le dernier reste montré, « Corriger » disparaît.
        avant.livrable.etat = "plafond";
        if ("refuse" in jeton && jeton.refuse === "compte") avant.restantes = 0;
        await garder(m, avant);
        return { statut: "garde", vue: vue(avant, vivant(m, mem, avant.cle)) };
      }
      avant.correction = d.correction;
      avant.precedent = avant.livrable.texte;
      avant.livrable = { etat: "en_cours", specialistes: avant.livrable.specialistes };
      avant.jeton = jeton.id;
      utilise = true;
      await garder(m, avant);
      await m.planifier(GENRE, Date.now(), { cle: avant.cle });
      return { statut: "lance", vue: vue(avant, true) };
    }

    const travail = normaliser(d.travail);
    if (!travail && !d.outils.length) return { statut: "vide" };
    const cle = await cleDe(m.config().langue, travail, d.outils);

    // Même clé : rien n'est recalculé ni compté, sauf une étape restée en échec, qui se reprend.
    const enVie = avant?.cle === cle && vivant(m, mem, cle);
    const reprise = avant?.cle === cle && !enVie && !avant.sansEtapes ? aReprendre(avant) : null;
    if (avant?.cle === cle && !reprise) return { statut: "garde", vue: vue(avant, enVie) };

    // Métier vide, outils cochés (réponse 11 de Julien) : une équipe tirée des familles d'outils, sans modèle, sans tâche ni
    // livrable ; la phrase du catalogue en sous-titre.
    if (!travail) {
      if (avant?.jeton) await rendre(m, avant.jeton);
      const g: Garde = {
        v: 1, cle, travail, outils: d.outils, sansEtapes: true,
        etapes: { analyse: "fait", equipe: "fait", livrable: "fait" },
        candidats: [],
        equipe: equipeParOutils(d.outils).map((id) => ({ specialiste: id, tache: phraseFrancaise(id) })),
        taches: [],
        livrable: { etat: "absent", specialistes: [] },
        restantes,
      };
      await garder(m, g);
      await planifierOubli(m);
      return { statut: "garde", vue: vue(g, false) };
    }

    // Le livrable est-il en jeu ? Il reste des livrables au compte, et le budget tient la lecture (si elle est à faire) et lui.
    const pire = (reprise === "livrable" ? 0 : lecturePermise(m, mem) ? PIRE_LECTURE : 0) + PIRE_LIVRABLE;
    const enJeu = restantes > 0 && tient(m, mem, pire);
    if (enJeu && !jeton) return { statut: "besoin" };

    // Le Portrait d'avant cède sa place : sa réservation que nul appel n'a prise est rendue.
    if (avant?.jeton) await rendre(m, avant.jeton);
    const g: Garde =
      reprise && avant
        ? { ...avant, jeton: undefined, correction: undefined, precedent: undefined }
        : {
            v: 1, cle, travail, outils: d.outils,
            etapes: { analyse: "attente", equipe: "attente", livrable: "attente" },
            candidats: [], equipe: [], taches: [],
            livrable: { etat: "attente", specialistes: [] },
            restantes,
          };
    if (reprise === "analyse" || !reprise) g.etapes = { analyse: "en_cours", equipe: "attente", livrable: "attente" };
    else if (reprise === "equipe") g.etapes = { ...g.etapes, equipe: "en_cours", livrable: "attente" };
    else g.etapes = { ...g.etapes, livrable: "en_cours" };
    if (!enJeu) g.livrable = { etat: "plafond", specialistes: [] };
    else if (jeton && "id" in jeton) {
      g.livrable = { etat: reprise === "livrable" ? "en_cours" : "attente", specialistes: [] };
      g.jeton = jeton.id;
      utilise = true;
    } else if (jeton && "refuse" in jeton) {
      g.livrable = { etat: "plafond", specialistes: [] };
      if (jeton.refuse === "compte") g.restantes = 0;
    } else g.livrable = { etat: "absent", specialistes: [] };
    // Un livrable qui n'aura pas lieu, sur une reprise du livrable seul : rien à calculer.
    if (reprise === "livrable" && g.livrable.etat !== "en_cours") {
      g.etapes.livrable = "fait";
      await garder(m, g);
      return { statut: "garde", vue: vue(g, false) };
    }
    await garder(m, g);
    await m.planifier(GENRE, Date.now(), { cle });
    await planifierOubli(m);
    console.log(JSON.stringify({ portrait: "lance", reprise: reprise ?? "non", livrable: g.livrable.etat }));
    return { statut: "lance", vue: vue(g, true) };
  } finally {
    // Une réservation que ce Portrait n'a pas prise ne compte pas.
    if (pris && !utilise) await rendre(m, pris);
  }
}

/** L'étape d'un Portrait gardé à reprendre (la première en échec, ou restée en cours sans calcul), ou null. */
function aReprendre(g: Garde): "analyse" | "equipe" | "livrable" | null {
  const enPanne = (e: EtatEtape) => e === "echec" || e === "en_cours";
  if (enPanne(g.etapes.analyse)) return "analyse";
  if (enPanne(g.etapes.equipe)) return "equipe";
  if (g.livrable.etat === "echec" || g.livrable.etat === "en_cours" || g.livrable.etat === "attente") return g.corrige ? null : "livrable";
  return null;
}

/** GET /accueil/portrait : l'état gardé, ou « aucun ». */
export async function etat(m: Magasin, mem: Memoire): Promise<ReponsePortrait> {
  m.titulaire;
  const g = await lire(m);
  if (!g) return { statut: "aucun" };
  return { statut: "garde", vue: vue(g, vivant(m, mem, g.cle)) };
}

// ---------- Le calcul (l'échéance, hors de la file du titulaire) ----------

/** Une étape lue puis écrite dans la file du titulaire : rien si le Portrait a changé de clé ou s'est fermé entre-temps. */
type File = <T>(f: () => Promise<T>) => Promise<T>;

/** Une panne : aucune réponse, une erreur de la passerelle, ou un appel qui n'a rien coûté. */
const enPanne = (r: ReponseModele | null) => !r || r.arret === "erreur" || !(r.cout > 0);

/** Le texte d'une réponse du modèle. */
const texteDe = (blocs: Bloc[]) => blocs.flatMap((b) => (b.type === "texte" ? [b.texte] : [])).join("");

/**
 * Le calcul d'un Portrait, depuis sa première étape pas faite : l'échéance « portrait » de alarm(). Une échéance de secours
 * le reprend si l'instance tombe pendant un appel ; elle disparaît quand le calcul finit.
 */
export async function calculer(m: Magasin, mem: Memoire, cle: string, file: File, essai = 0): Promise<void> {
  if (!cle || mem.actifs.has(cle)) return;
  mem.actifs.add(cle);
  const filet = crypto.randomUUID();
  try {
    if (essai < FILETS_MAX) await file(() => m.planifier(GENRE, Date.now() + FILET_MS, { cle, essai: essai + 1, filet }));
    await analyse(m, mem, cle, file);
    await lecture(m, mem, cle, file);
    await livrable(m, mem, cle, file);
  } finally {
    mem.actifs.delete(cle);
    await file(async () => m.sql("DELETE FROM echeances WHERE genre = ? AND json_extract(donnees, '$.filet') = ?", GENRE, filet)).catch(() => undefined);
  }
}

/** Lire l'état pour cette clé, dans la file ; null si le Portrait a changé ou s'est fermé. */
async function relu(m: Magasin, cle: string): Promise<Garde | null> {
  const g = await lire(m);
  return g && g.cle === cle && !ferme(m) ? g : null;
}

/** L'analyse : le vecteur du métier, puis les candidats. Une panne la laisse en échec, sans rien compter ; la suite attend. */
async function analyse(m: Magasin, mem: Memoire, cle: string, file: File): Promise<void> {
  const g0 = await file(async () => {
    const g = await relu(m, cle);
    if (!g || g.etapes.analyse === "fait") return null;
    g.etapes.analyse = "en_cours";
    await garder(m, g);
    return g;
  });
  if (!g0) return;
  let vecteur: number[] | null = null;
  let cout = 0;
  if (m.reglage("coupe_megga") !== "1") {
    try {
      const r = await m.env.PASSERELLE.vecteurs({ titulaire: m.titulaire, textes: [g0.travail], gratuit: true });
      cout = r.cout;
      vecteur = Array.isArray(r.vecteurs?.[0]) && r.vecteurs[0].length ? r.vecteurs[0] : null;
    } catch {
      vecteur = null;
    }
  }
  await file(async () => {
    compterCout(m, cout);
    m.compter("portrait_vecteurs");
    const g = await relu(m, cle);
    if (!g) return;
    if (!vecteur) {
      console.log(JSON.stringify({ portrait: "analyse", issue: "echec", cout }));
      g.etapes.analyse = "echec";
      // Rien d'autre ne se fera sans une reprise : la réservation du livrable est rendue.
      await rendre(m, g.jeton);
      g.jeton = undefined;
      if (g.livrable.etat === "attente") g.livrable = { etat: "echec", specialistes: [] };
    } else {
      g.candidats = candidats(vecteur, g.outils, { bref: estBref(g.travail) });
      g.etapes.analyse = "fait";
      g.etapes.equipe = "en_cours";
      console.log(JSON.stringify({ portrait: "analyse", issue: "fait", candidats: g.candidats.length, cout }));
    }
    await garder(m, g);
  });
}

/** Une génération par la passerelle : bornée, gratuite, sans montée, sur la tâche du Portrait. null : panne avant réponse. */
async function generer(m: Magasin, g: Garde, c: { systeme: string; variable: string }, demande: string, sortieMax: number): Promise<ReponseModele | null> {
  try {
    return await m.env.PASSERELLE.generer({
      titulaire: m.titulaire,
      tache: `portrait-${crypto.randomUUID()}`,
      gamme: "standard",
      niveau: m.config().clone.niveau,
      langue: m.config().langue,
      // Le texte est montré au client : la passerelle y contrôle l'identité, comme pour une réponse.
      lecture: false,
      systeme: c.systeme,
      variable: c.variable,
      // Le métier écrit avec des majuscules n'y passe pas pour un nom (passerelle/src/metiers.ts).
      portrait: true,
      outils: [],
      nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: demande }] }],
      connus: await m.connus(),
      // Un métier qui touche la classe A au-delà du nom du métier (onboarding.ts) reste sur les modèles maison.
      ...(contientAMetier(g.travail) ? { sensibles: [g.travail] } : {}),
      gratuit: true,
      sansMontee: true,
      sortieMax,
    });
  } catch {
    return null;
  }
}

/**
 * La lecture : le modèle garde de 0 à 3 candidats et écrit les tâches. Sans lecture permise (3 faites, ou le budget), les
 * vecteurs seuls choisissent (repli), sans tâche. Une panne laisse l'équipe des vecteurs seuls, l'étape en échec, et le
 * livrable n'est pas tenté.
 */
async function lecture(m: Magasin, mem: Memoire, cle: string, file: File): Promise<void> {
  const prise = await file(async () => {
    const g = await relu(m, cle);
    if (!g || g.etapes.analyse !== "fait" || g.etapes.equipe === "fait") return null;
    const sansModele = (code: string) => {
      g.equipe = repli(g.candidats).map((id) => ({ specialiste: id, tache: phraseFrancaise(id) }));
      g.taches = [];
      g.etapes.equipe = "fait";
      console.log(JSON.stringify({ portrait: "lecture", issue: code, equipe: g.equipe.length }));
    };
    if (m.reglage("coupe_megga") === "1") {
      g.etapes.equipe = "echec";
      await rendre(m, g.jeton);
      g.jeton = undefined;
      if (g.livrable.etat === "attente") g.livrable = { etat: "echec", specialistes: [] };
      await garder(m, g);
      return null;
    }
    if (!lecturePermise(m, mem)) {
      sansModele("plafond");
      await garder(m, g);
      return null;
    }
    g.etapes.equipe = "en_cours";
    await garder(m, g);
    mem.engage += PIRE_LECTURE;
    mem.lectures += 1;
    return g;
  });
  if (!prise) return;
  const ids = prise.candidats.map((c) => c.id);
  let rep: ReponseModele | null = null;
  try {
    rep = await generer(m, prise, consigneLecture({ travail: prise.travail, outils: prise.outils, candidats: ids, bref: estBref(prise.travail) }), DEMANDE_LECTURE, SORTIE_LECTURE);
  } finally {
    mem.engage -= PIRE_LECTURE;
    mem.lectures -= 1;
  }
  await file(async () => {
    const cout = rep?.cout ?? 0;
    compterCout(m, cout);
    // Une lecture compte quand le modèle a répondu : une panne (aucune réponse, une erreur) ne consomme rien au client ; son coût reste au relevé.
    if (!enPanne(rep)) m.compter("portrait_lectures");
    const lue = rep && rep.arret === "fin" ? relireLecture(texteDe(rep.blocs), ids) : null;
    const g = await relu(m, cle);
    if (!g) return;
    if (!lue) {
      console.log(JSON.stringify({ portrait: "lecture", issue: rep ? "illisible" : "panne", arret: rep?.arret ?? "aucun", cout }));
      g.equipe = repli(g.candidats).map((id) => ({ specialiste: id, tache: phraseFrancaise(id) }));
      g.taches = [];
      g.etapes.equipe = "echec";
      await rendre(m, g.jeton);
      g.jeton = undefined;
      if (g.livrable.etat === "attente") g.livrable = { etat: "echec", specialistes: [] };
    } else {
      g.equipe = lue.equipe;
      // Domaine et genre déjà bornés par la relecture (DOMAINES, GENRES, sinon PRUDENT).
      g.taches = lue.taches.map((t) => ({ texte: t.texte, domaine: t.domaine, genre: t.genre }));
      g.etapes.equipe = "fait";
      console.log(JSON.stringify({ portrait: "lecture", issue: "fait", route: rep?.route, equipe: g.equipe.length, taches: g.taches.length, cout }));
    }
    await garder(m, g);
  });
}

/**
 * Le livrable, ou sa correction (la dernière génération) : seulement avec une réservation de l'annuaire. Une réservation qui
 * n'a rien coûté est rendue ; une génération qui a coûté la consomme, même si son texte est refusé.
 */
async function livrable(m: Magasin, mem: Memoire, cle: string, file: File): Promise<void> {
  const prise = await file(async () => {
    const g = await relu(m, cle);
    if (!g || g.etapes.equipe !== "fait" || !g.jeton || (g.livrable.etat !== "attente" && g.livrable.etat !== "en_cours")) return null;
    const jeton = g.jeton;
    if (m.reglage("coupe_megga") === "1" || !tient(m, mem, PIRE_LIVRABLE)) {
      await rendre(m, jeton);
      g.jeton = undefined;
      const coupe = m.reglage("coupe_megga") === "1";
      g.livrable = { etat: coupe ? "echec" : "plafond", ...(g.precedent ? { texte: g.precedent } : {}), specialistes: g.livrable.specialistes };
      g.correction = undefined;
      g.etapes.livrable = coupe ? "echec" : "fait";
      await garder(m, g);
      return null;
    }
    // La réservation passe à l'appel : un Portrait qui change pendant ce temps ne la rend pas deux fois.
    g.jeton = undefined;
    g.livrable = { etat: "en_cours", specialistes: g.livrable.specialistes };
    g.etapes.livrable = "en_cours";
    await garder(m, g);
    mem.engage += PIRE_LIVRABLE;
    return { g, jeton };
  });
  if (!prise) return;
  const { g: g0, jeton } = prise;
  const correction = g0.correction;
  let rep: ReponseModele | null = null;
  try {
    rep = await generer(
      m,
      g0,
      consigneLivrable({ travail: g0.travail, equipe: g0.equipe, taches: g0.taches.map((t) => t.texte), ...(correction ? { correction } : {}) }),
      DEMANDE_LIVRABLE,
      SORTIE_LIVRABLE,
    );
  } finally {
    mem.engage -= PIRE_LIVRABLE;
  }
  const cout = rep?.cout ?? 0;
  // Une panne : la réservation est rendue, le livrable n'est pas pris au compte.
  const pris = !enPanne(rep);
  if (!pris) await rendre(m, jeton);
  await file(async () => {
    compterCout(m, cout);
    if (pris) m.compter("portrait_livrables");
    const texte = rep && rep.arret === "fin" ? relireLivrable(texteDe(rep.blocs)) : null;
    const g = await relu(m, cle);
    if (!g) return;
    if (pris) g.restantes = Math.max(0, g.restantes - 1);
    const specialistes = g.equipe.map((e) => e.specialiste);
    if (texte) {
      g.livrable = { etat: "fait", texte, specialistes };
      g.etapes.livrable = "fait";
      if (correction) g.corrige = true;
    } else if (correction) {
      // Une correction qui échoue : le livrable d'avant reste. Elle n'est reprise que si elle n'a rien coûté.
      g.livrable = { etat: "fait", ...(g.precedent ? { texte: g.precedent } : {}), specialistes };
      g.etapes.livrable = "fait";
      if (pris) g.corrige = true;
    } else {
      g.livrable = { etat: "echec", specialistes: [] };
      g.etapes.livrable = "echec";
    }
    g.correction = undefined;
    g.precedent = undefined;
    console.log(JSON.stringify({ portrait: "livrable", issue: texte ? "fait" : rep ? "illisible" : "panne", correction: !!correction, route: rep?.route, cout }));
    await garder(m, g);
  });
}

// ---------- « Continuer » : les choix relus contre le Portrait gardé ----------

/** Les choix du client, tels que la porte les relit (onboarding.ts, lireReponsesAccueil). */
export interface ChoixPortrait {
  cle: string;
  specialistes: string[];
  taches: number[];
  autre?: string;
  livrable: boolean;
}
/** Ce que la construction écrit : des agents (et la tâche de chacun), des missions, le livrable gardé. Rien du navigateur. */
export interface Retenu {
  agents: { specialiste: string; tache?: string }[];
  missions: { texte: string; domaine: Domaine; genre: Genre }[];
  livrable?: { texte: string };
}

/**
 * Les choix relus contre le Portrait gardé : la clé (celle du Portrait, et celle que redonnent le métier et les outils
 * envoyés), les rangs (dans la liste gardée), les textes (ceux de l'instance, jamais ceux du navigateur). Un spécialiste est
 * déjà relu contre le catalogue (lireReponsesAccueil) : un de l'équipe proposée, ou un ajouté par « Ajouter ».
 */
export async function retenir(
  m: Magasin,
  choix: ChoixPortrait,
  envoye: { travail?: string; outils: string[] },
): Promise<{ retenu: Retenu } | { statut: 409; erreur: string; code: "portrait_perime" } | { statut: 400; erreur: string; champ: string }> {
  const g = await lire(m);
  const perime = { statut: 409 as const, erreur: "portrait périmé", code: "portrait_perime" as const };
  if (!g || g.cle !== choix.cle) return perime;
  if ((await cleDe(m.config().langue, envoye.travail ?? "", envoye.outils)) !== g.cle) return perime;
  if (choix.taches.some((r) => r >= g.taches.length)) return { statut: 400, erreur: "portrait invalide", champ: "portrait" };
  const taches = new Map(g.equipe.map((e) => [e.specialiste, e.tache]));
  return {
    retenu: {
      // La tâche d'un spécialiste proposé devient sa mission ; un spécialiste ajouté n'en a pas. Ni la phrase du catalogue
      // (choisie sans modèle) : elle décrit le spécialiste, pas une tâche du client.
      agents: choix.specialistes.map((id) => {
        const t = taches.get(id);
        const duClient = t && t !== phraseFrancaise(id);
        return { specialiste: id, ...(duClient ? { tache: t } : {}) };
      }),
      missions: choix.taches.map((r) => g.taches[r]),
      ...(choix.livrable && g.livrable.etat === "fait" && g.livrable.texte ? { livrable: { texte: g.livrable.texte } } : {}),
    },
  };
}

/** La proposition s'efface à la fin de la construction : seuls les agents et les missions choisis restent. */
export async function effacer(m: Magasin, mem: Memoire): Promise<void> {
  const g = await lire(m);
  if (g?.jeton) await rendre(m, g.jeton);
  m.sql("DELETE FROM reglages WHERE cle = 'portrait_c'");
  m.sql("DELETE FROM echeances WHERE genre = ?", GENRE);
  mem.actifs.clear();
}

// ---------- Le métier d'un compte qui n'a jamais payé (réponse 13 de Julien) ----------

/** L'échéance de l'oubli, posée une fois, 30 jours après que le métier est rangé (le Portrait, ou la construction). */
export async function planifierOubli(m: Magasin, maintenant = Date.now()): Promise<void> {
  if (m.compte("SELECT COUNT(*) AS n FROM echeances WHERE genre = ?", OUBLI)) return;
  if (jamaisPaye(m) === false) return;
  await m.planifier(OUBLI, maintenant + OUBLI_MS);
}

/**
 * Le compte n'a-t-il jamais eu d'abonnement ? Lu dans l'instance, au moment d'agir : jamais d'abonnement chez Stripe (ni
 * essai, ni payé, ni impayé : abo_id), jamais d'accès offert par MEGGA. Paiement coupé, un compte sert sous l'offre de
 * l'annuaire sans rien payer : « inconnu », l'oubli attend (rien n'est effacé d'un compte qui se sert de son clone).
 */
export function jamaisPaye(m: Magasin): boolean | "inconnu" {
  if (m.reglage("abo_id") || m.reglage("abo_paye") === "1" || m.reglage("abo_essai_pris") || m.reglage("abo_offert_le") !== null) return false;
  const offre = m.reglage("offre");
  // Une offre payante posée par l'annuaire (un compte d'avant le paiement, une offre donnée) : ce n'est pas un compte à effacer.
  if (offre && offre !== "free" && offre !== "aucune") return false;
  return paiementOuvert(m) ? true : "inconnu";
}

/**
 * L'oubli, à son échéance : relu au moment d'agir. Un compte qui a eu un abonnement garde tout, et l'échéance ne revient pas.
 * Paiement coupé : rien n'est effacé, l'échéance revient dans 30 jours. Sinon, ce qui s'efface : le Portrait gardé
 * (portrait_c, qui porte le métier et les outils cochés), les réponses gardées d'une construction pas finie
 * (construction_reponses, qui les portent aussi), et le fait « métier » rangé par l'onboarding (source « accueil »), avec
 * son vecteur. Rien d'autre : ni le clone choisi, ni les limites, ni les agents et missions créés, ni le reste du portrait.
 */
export async function oublier(m: Magasin, maintenant = Date.now()): Promise<void> {
  const j = jamaisPaye(m);
  if (j === false) return;
  if (j === "inconnu") {
    await m.planifier(OUBLI, maintenant + OUBLI_MS);
    return;
  }
  const metiers: number[] = [];
  for (const f of m.sql<{ id: number; attribut_c: string }>("SELECT id, attribut_c FROM faits WHERE source = 'accueil'"))
    if ((await m.d(f.attribut_c, "faits:attribut").catch(() => "")) === "métier") metiers.push(f.id);
  m.ctx.storage.transactionSync(() => {
    m.sql("DELETE FROM reglages WHERE cle IN ('portrait_c', 'construction_reponses')");
    for (const id of metiers) {
      m.sql("DELETE FROM faits WHERE id = ?", id);
      oublierQuestions(m, "fait", id);
    }
    m.sql("DELETE FROM echeances WHERE genre = ?", GENRE);
  });
  oublierVecteurs(m);
  m.compter("metier_oublie");
  console.log(JSON.stringify({ portrait: "oubli", faits: metiers.length }));
}
