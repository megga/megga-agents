// La dictée de l'écran 3, « Que faites-vous dans la vie ? » (lot O4 ; pré-production du 20.12.2026, états pret, ecoute,
// transcription, corrige, refuse). Ici, ce qui ne touche ni au micro ni au réseau, pour être essayé seul : la machine d'état
// du bouton « Dicter », la lecture de la réponse de la route du jeton, les messages de la transcription en direct, et le son
// ramené en PCM 16 bits à 16 kHz. Le micro, la socket et l'égaliseur sont dans use-dictee.ts.
//
// Le protocole de la transcription en direct (la référence de l'API speech-to-text realtime et son guide « Transcripts and
// commit strategies », lus le 20.12.2026) : le navigateur envoie { message_type: "input_audio_chunk", audio_base_64,
// commit, sample_rate } ; le service rend partial_transcript (le texte de la phrase en cours, entier, qui remplace le
// précédent) et committed_transcript (la phrase finie, à ajouter) ; un morceau vide avec commit: true termine la phrase en
// cours avant la fermeture. Les réglages (modèle, pcm_16000, commit_strategy vad) sont dans l'adresse que donne la porte.

import { LIMITES } from "@/lib/clone-premiers-pas";

/** Les états du bouton « Dicter ». */
export type Phase = "pret" | "ecoute" | "transcription" | "corrige" | "refuse" | "quota-compte" | "quota-adresse" | "indisponible";
/** Les refus de la porte, tels que la route de la console les rend. */
export type RefusDictee = "compte" | "adresse" | "indisponible";

/** La durée d'une tranche : chaque jeton vaut une minute, une autre est demandée si la personne parle encore. */
export const SECONDES_TRANCHE = 30;
/** La voix entendue depuis moins de 3 s à la fin d'une tranche : la personne parle encore, une autre tranche s'ouvre. */
export const VOIX_RECENTE_MS = 3_000;
/** Au plus 15 tranches de suite (15 minutes) : au-delà, l'écoute s'arrête, comme à la fin d'une tranche silencieuse. */
export const TRANCHES_MAX = 15;
/** Le son, en PCM 16 bits à 16 kHz, part par morceaux de 100 ms (le guide : de 0,1 à 1 s). */
export const TAUX = 16_000;
export const ECHANTILLONS_MORCEAU = 1_600;

export const ecoute = (p: Phase) => p === "ecoute" || p === "transcription";
/** Le bouton éteint : le micro refusé, ou un refus de la porte. */
export const eteint = (p: Phase) => p === "refuse" || p === "quota-compte" || p === "quota-adresse" || p === "indisponible";

export type EtatDictee = {
  phase: Phase;
  /** Le numéro de l'écoute : ce qui arrive d'une écoute finie (une phrase en retard, une socket fermée) est ignoré. */
  session: number;
  /** Le texte du champ : celui d'avant l'écoute et les phrases finies. */
  texte: string;
  /** La phrase en cours, en gris. */
  provisoire: string;
  /**
   * Après un arrêt au bouton, la phrase en cours est écrite telle quelle (`ecrit`) ; la phrase finie que le service rend
   * ensuite la remplace, si le texte n'a pas été touché entre-temps.
   */
  attente: { avant: string; ecrit: string } | null;
};

export type Evenement =
  | { type: "clic" }
  | { type: "saisie"; texte: string }
  | { type: "micro-refuse"; session?: number }
  | { type: "refus"; session: number; refus: RefusDictee }
  | { type: "partiel"; session: number; texte: string }
  | { type: "valide"; session: number; texte: string }
  /** La tranche se ferme et une autre s'ouvre : la phrase en cours entre dans le texte. */
  | { type: "tranche"; session: number }
  /** L'écoute s'arrête sans le bouton (fin d'une tranche silencieuse, panne de la socket) : rien n'arrive plus après. */
  | { type: "arret"; session: number }
  /** L'attente de la dernière phrase finie, après l'arrêt au bouton, est terminée. */
  | { type: "fin-attente"; session: number };

export const etatInitial = (texte = ""): EtatDictee => ({ phase: texte.trim() ? "corrige" : "pret", session: 0, texte, provisoire: "", attente: null });

/** Un texte ajouté au bout d'un autre, séparé d'une espace, et borné à LIMITES.travail. */
export function joindre(a: string, b: string): string {
  return colle(a, b).slice(0, LIMITES.travail);
}
function colle(a: string, b: string): string {
  const ajout = b.trim();
  if (!ajout) return a;
  if (!a.trim()) return ajout;
  return `${a}${/\s$/.test(a) ? "" : " "}${ajout}`;
}

const plein = (t: string) => t.length >= LIMITES.travail;
const apres = (texte: string): Phase => (texte.trim() ? "corrige" : "pret");

/** L'écoute s'arrête : la phrase en cours entre dans le texte ; `attendre` garde la place de la phrase finie à venir. */
function arreter(e: EtatDictee, phase: Phase | null, attendre: boolean): EtatDictee {
  const texte = joindre(e.texte, e.provisoire);
  return { ...e, phase: phase ?? apres(texte), texte, provisoire: "", attente: attendre ? { avant: e.texte, ecrit: texte } : null };
}

const PHASE_DU_REFUS: Record<RefusDictee, Phase> = { compte: "quota-compte", adresse: "quota-adresse", indisponible: "indisponible" };

/** La machine d'état du bouton « Dicter » : pure, sans effet ; le hook (use-dictee.ts) fait ce que ses changements demandent. */
export function transition(e: EtatDictee, ev: Evenement): EtatDictee {
  const enCours = ecoute(e.phase);
  const cette = "session" in ev && ev.session === e.session;
  switch (ev.type) {
    case "clic":
      if (enCours) return arreter(e, null, true);
      // Éteint, ou le champ déjà plein : le clic ne fait rien.
      if (eteint(e.phase) || plein(e.texte)) return e;
      return { ...e, phase: "ecoute", session: e.session + 1, provisoire: "", attente: null };
    case "saisie":
      if (enCours) return e;
      return { ...e, texte: ev.texte, attente: null, phase: eteint(e.phase) ? e.phase : apres(ev.texte) };
    case "micro-refuse":
      if (ev.session !== undefined && !cette) return e;
      return enCours ? arreter(e, "refuse", false) : { ...e, phase: "refuse", attente: null };
    case "refus":
      if (!cette || !enCours) return e;
      return arreter(e, PHASE_DU_REFUS[ev.refus], false);
    case "partiel": {
      if (!cette || !enCours) return e;
      const t = ev.texte.trim();
      // La limite atteinte : l'écoute s'arrête proprement, le texte coupé à 2 000 caractères.
      if (t && plein(colle(e.texte, t))) return { ...e, phase: "corrige", texte: joindre(e.texte, t), provisoire: "", attente: null };
      return { ...e, provisoire: t, phase: t || e.phase === "transcription" ? "transcription" : "ecoute" };
    }
    case "valide": {
      if (!cette) return e;
      if (enCours) {
        const texte = joindre(e.texte, ev.texte);
        if (plein(texte)) return { ...e, phase: "corrige", texte, provisoire: "", attente: null };
        return { ...e, texte, provisoire: "", phase: "transcription" };
      }
      // Après l'arrêt au bouton : la phrase finie remplace la phrase en cours écrite telle quelle, une fois.
      if (!e.attente) return e;
      if (e.texte !== e.attente.ecrit) return { ...e, attente: null };
      const texte = joindre(e.attente.avant, ev.texte);
      return { ...e, texte, attente: null, phase: eteint(e.phase) ? e.phase : apres(texte) };
    }
    case "tranche": {
      if (!cette || !enCours) return e;
      const texte = joindre(e.texte, e.provisoire);
      // Le champ plein à la fin d'une tranche : l'écoute s'arrête, aucune autre tranche n'est demandée.
      if (plein(texte)) return { ...e, phase: "corrige", texte, provisoire: "", attente: null };
      return { ...e, texte, provisoire: "" };
    }
    case "arret":
      if (!cette || !enCours) return e;
      return arreter(e, null, false);
    case "fin-attente":
      if (!cette || !e.attente) return e;
      return { ...e, attente: null };
  }
}

/** À la fermeture d'une tranche : en ouvrir une autre si la personne parle encore et que la limite des tranches n'est pas atteinte. */
export function relancer(o: { phase: Phase; voixRecente: boolean; tranches: number }): boolean {
  return ecoute(o.phase) && o.voixRecente && o.tranches < TRANCHES_MAX;
}

/** Des secondes de session relues : un entier de 10 à 300, la plage de la porte ; null sinon. */
export function secondesSures(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 10 && v <= 300 ? v : null;
}

/** La réponse de la route du jeton (/api/clone/premiers-pas/dictee), relue dans le navigateur. */
export type Jeton = { adresse: string; secondes: number } | { refus: RefusDictee };
export function lireJeton(statut: number, corps: unknown): Jeton {
  const c = (corps && typeof corps === "object" ? corps : {}) as Record<string, unknown>;
  // L'adresse a été relue par la route (lib/clone-dictee.ts) ; ici, seulement une socket chiffrée.
  if (statut === 200 && typeof c.adresse === "string" && c.adresse.length <= 600 && c.adresse.startsWith("wss://")) {
    const secondes = secondesSures(c.secondes);
    if (secondes) return { adresse: c.adresse, secondes };
  }
  if (statut === 429 && (c.refus === "compte" || c.refus === "adresse")) return { refus: c.refus };
  return { refus: "indisponible" };
}

/** Un message de la transcription en direct, réduit à ce que l'écran en fait. */
export type Message = { type: "partiel" | "valide"; texte: string } | { type: "fin" } | { type: "panne" } | { type: "autre" };
/** La fin de la session, par le service : la tranche est finie, une autre peut s'ouvrir. */
const FIN = new Set(["session_time_limit_exceeded"]);
/** Les refus du service : l'écoute s'arrête, la dictée est indisponible. */
const PANNES = new Set([
  "error",
  "auth_error",
  "quota_exceeded",
  "unaccepted_terms",
  "rate_limited",
  "queue_overflow",
  "resource_exhausted",
  "input_error",
  "chunk_size_exceeded",
  "transcriber_error",
  "invalid_request",
]);
export function lireMessage(brut: unknown): Message {
  if (typeof brut !== "string" || brut.length > 100_000) return { type: "autre" };
  let m: { message_type?: unknown; text?: unknown };
  try {
    m = JSON.parse(brut);
  } catch {
    return { type: "autre" };
  }
  if (!m || typeof m !== "object") return { type: "autre" };
  const t = typeof m.message_type === "string" ? m.message_type : "";
  const texte = typeof m.text === "string" ? m.text : "";
  if (t === "partial_transcript") return { type: "partiel", texte };
  if (t === "committed_transcript") return { type: "valide", texte };
  if (FIN.has(t)) return { type: "fin" };
  if (PANNES.has(t)) return { type: "panne" };
  return { type: "autre" };
}

/** Un morceau de son pour le service, ou la fin de la phrase en cours (vide, commit: true). */
export function morceau(pcm: Int16Array | null, commit = false): string {
  return JSON.stringify({ message_type: "input_audio_chunk", audio_base_64: pcm ? base64(pcm) : "", commit, sample_rate: TAUX });
}

/** Les échantillons en octets petit-boutistes, en base64. */
export function base64(pcm: Int16Array): string {
  const octets = new Uint8Array(pcm.length * 2);
  const vue = new DataView(octets.buffer);
  for (let i = 0; i < pcm.length; i++) vue.setInt16(i * 2, pcm[i], true);
  let s = "";
  for (let i = 0; i < octets.length; i += 0x8000) s += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Le son du micro (à la cadence du navigateur, souvent 48 kHz) ramené à 16 kHz en PCM 16 bits : chaque échantillon de sortie
 * est la moyenne des échantillons d'entrée qu'il couvre (un filtre simple contre le repliement), et les morceaux sortent par
 * ECHANTILLONS_MORCEAU. Le reste d'un appel passe au suivant.
 */
export class Reechantillonneur {
  private readonly pas: number;
  private position = 0;
  private somme = 0;
  private nombre = 0;
  private sortie = new Int16Array(ECHANTILLONS_MORCEAU);
  private remplis = 0;

  constructor(taux: number) {
    this.pas = taux / TAUX;
  }

  /** Les échantillons d'entrée (de -1 à 1) ; les morceaux complets qui en sortent. */
  pousser(entree: Float32Array): Int16Array[] {
    const prets: Int16Array[] = [];
    for (let i = 0; i < entree.length; i++) {
      this.somme += entree[i];
      this.nombre++;
      this.position += 1;
      if (this.position >= this.pas) {
        this.position -= this.pas;
        const v = Math.max(-1, Math.min(1, this.somme / this.nombre));
        this.sortie[this.remplis++] = v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7fff);
        this.somme = 0;
        this.nombre = 0;
        if (this.remplis === ECHANTILLONS_MORCEAU) {
          prets.push(this.sortie);
          this.sortie = new Int16Array(ECHANTILLONS_MORCEAU);
          this.remplis = 0;
        }
      }
    }
    return prets;
  }

  /** Ce qui reste, en un dernier morceau plus court ; null s'il ne reste rien. */
  vider(): Int16Array | null {
    if (!this.remplis) return null;
    const reste = this.sortie.slice(0, this.remplis);
    this.remplis = 0;
    return reste;
  }
}

/** Le niveau d'un morceau de son (moyenne quadratique, de 0 à 1). */
export function niveau(entree: Float32Array): number {
  let s = 0;
  for (let i = 0; i < entree.length; i++) s += entree[i] * entree[i];
  return entree.length ? Math.sqrt(s / entree.length) : 0;
}
/** Au-dessus de ce niveau, la voix est entendue (une parole normale près du micro est vers 0,05 à 0,2). */
export const SEUIL_VOIX = 0.015;

/**
 * Les quatre barres de l'égaliseur, de 0,2 à 1, tirées du spectre du micro (AnalyserNode, octets de 0 à 255) : quatre bandes
 * de la voix, de 150 Hz à 4 kHz, chacune sa moyenne. `taux` : la cadence du contexte audio ; `taille` : fftSize.
 */
export function barres(spectre: Uint8Array, taux: number, taille: number): [number, number, number, number] {
  const largeur = taux / taille;
  const bornes = [150, 400, 900, 1800, 4000].map((f) => Math.max(0, Math.min(spectre.length, Math.round(f / largeur))));
  const h = [0, 0, 0, 0] as [number, number, number, number];
  for (let b = 0; b < 4; b++) {
    const [de, a] = [bornes[b], Math.max(bornes[b] + 1, bornes[b + 1])];
    let s = 0;
    for (let i = de; i < a && i < spectre.length; i++) s += spectre[i];
    const moyenne = s / Math.max(1, Math.min(a, spectre.length) - de) / 255;
    h[b] = Math.min(1, 0.2 + moyenne * 1.3);
  }
  return h;
}
