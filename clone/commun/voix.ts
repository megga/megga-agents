// Les voix des agents, et la règle qui choisit laquelle parle selon la langue. Changer, ajouter ou retirer une voix se fait
// ici seulement : l'instance garde une clé, l'écran reçoit VOIX_MONTREES. Un identifiant ne sort jamais vers l'écran.

import type { Mascotte } from "../src/titulaire/onboarding";

/** Les langues parlées, dans l'ordre de la liste à l'écran. */
export const LANGUES_VOIX = ["fr", "en", "de", "it", "es"] as const;
export type LangueVoix = (typeof LANGUES_VOIX)[number];

/** Les bornes de la jauge de la fiche et la vitesse normale ; en appel, une voix ne va pas plus vite que 1,2. */
export const VITESSE = { min: 0.75, max: 1.2, normale: 1 } as const;

/** Une voix : un identifiant par langue ; l'anglais, toujours là, sert aux langues qui n'en ont pas. */
export interface VoixAgent {
  cle: string;
  nom: string;
  caractere: string;
  ids: { en: string } & Partial<Record<LangueVoix, string>>;
}

/** L'ordre, les noms et les caractères de la maquette, puis Alix. */
export const VOIX: readonly VoixAgent[] = [
  {
    cle: "douce", nom: "Douce", caractere: "Féminine, chaleureuse",
    ids: { fr: "mNu8EQcIlFZdOJs7yfhe", en: "OZ0L6eISlOejga3XjDFt", de: "SJJe86Va82zRzg6zi2dX", it: "rBvFGN2xzwk9odGDuw0q", es: "kvVjNZvtnCv3Sl1Hr70T" },
  },
  {
    cle: "posee", nom: "Posée", caractere: "Masculine, rassurante",
    ids: { fr: "1l3rmH0Phi1EyzL60937", en: "AaOhDHYJ1XLZk74lXhdE", de: "2QhwfRSog8ArO9AfgYMU", it: "PSp7S6ST9fDNXDwEzX0m", es: "MW0LBphjVXELkIY7lnfu" },
  },
  {
    cle: "souriante", nom: "Souriante", caractere: "Féminine, enjouée",
    ids: { fr: "d3AXX0BlgJHYFCuH9X88", en: "QtY3JBOUKEB5xzrRfOKc", de: "QXHnki3JKYlV5gTqZISB", it: "MuTiG4dbrEGYEy3XP4iP", es: "nH81SxhcPaX89XdDlp2m" },
  },
  {
    cle: "grave", nom: "Grave", caractere: "Masculine, profonde",
    ids: { fr: "wQjKP9DkO6pDLKdaqFn6", en: "gOupLcAkjEnguROwi4oS", de: "vYm4B0DErmDBF04R0grX", it: "5fDjMuPE3Z6zAsF10vGu", es: "BPoDAH7n4gFrnGY27Jkj" },
  },
  {
    cle: "dynamique", nom: "Dynamique", caractere: "Féminine, rapide",
    ids: { fr: "qaBJ6hBx6hjpiLFDX16U", en: "dvbL7qkNGZY1IqPGZAjM", de: "SiMvlSW9cKKHDYT4BzOp", it: "7gpyIxKR4btmRCm20etG", es: "f18RlRJGEw0TaGYwmk8B" },
  },
  {
    cle: "neutre", nom: "Neutre", caractere: "Mixte, équilibrée",
    ids: { fr: "2EuzZ3s05snGYhNj8uRM", en: "l7kNoIfnJKPg7779LI2t", de: "MbbPUteESkJWr4IAaW35", it: "ct77mfOQ3LaEnW2uIMWA", es: "m8dLaNJTf2Faapk51VKn" },
  },
  {
    cle: "claire", nom: "Claire", caractere: "Féminine, nette",
    ids: { fr: "NEjemlRxgWmL5ZGJetsB", en: "WQP7cQUF5aAS6Axh5yaa", de: "wUrj2qIfmBZAz9x7k6yN", it: "3LTv5xMEHTJYUIMl1jBR", es: "2BJPFS2QZRUEpfkbclGy" },
  },
  {
    cle: "calme", nom: "Calme", caractere: "Masculine, apaisante",
    ids: { fr: "YV28ox2c5Cuh5rim0LrW", en: "7QN34D2r3hCNwbOYIeK0", de: "MMwckqU477oQxnAk1SgA", it: "ERE9g4sDsfBwzFT0GvPh", es: "JngPf0lmRkKhY3qSJz0f" },
  },
  {
    cle: "elegante", nom: "Élégante", caractere: "Féminine, raffinée",
    ids: { fr: "g8Df8xsOA7LEfODjjIiL", en: "BFd5oBc2DDna33pSi4Gf", de: "zLd785CYtzW2Wndqs0Wx", it: "yFIyzPMCVx0YH40nkloP", es: "Sp57wugtIMQc3lhms94f" },
  },
  {
    cle: "energique", nom: "Énergique", caractere: "Masculine, enthousiaste",
    ids: { fr: "Plzju78RSY0L8LE5GEyH", en: "ktkP7Nsj67dw2zcplQYt", de: "GpMEuRGYD0oLjmn4ptQZ", it: "GXzylzeKEOD0MXHodIiM", es: "tomkxGQGz4b1kE0EM722" },
  },
  {
    cle: "assuree", nom: "Assurée", caractere: "Masculine, professionnelle",
    ids: { fr: "Xy5q4w05TJGcKXPWeWoz", en: "v32airczvHKOKNkTzmTI", de: "A4Yn8VXRxdefW577r0SK", it: "2OoHspMHbpIu5oiMaqDy", es: "ZmOvXLYy49UISWCUznMW" },
  },
  {
    cle: "expressive", nom: "Expressive", caractere: "Féminine, vivante",
    ids: { fr: "F1toM6PcP54s45kOOAyV", en: "g7LVvkPWALzPxOQbF6OE", de: "ssAtxnrElSw3BUSLNszL", it: "uC9VI5XrTxXRNlCzGSKR", es: "FM3ChNOHGKKULNhmx5m2" },
  },
  // Caractère provisoire : Julien doit le fixer.
  {
    cle: "alix", nom: "Alix", caractere: "Féminine, naturelle",
    ids: { fr: "EST9Ui6982FZPSi7gCHi", en: "EST9Ui6982FZPSi7gCHi", de: "EST9Ui6982FZPSi7gCHi", it: "EST9Ui6982FZPSi7gCHi", es: "EST9Ui6982FZPSi7gCHi" },
  },
];

/** La voix d'un agent qui n'en a pas choisi, d'après sa mascotte. */
export const VOIX_DE_DEPART: Record<Mascotte, string> = {
  Nilo: "energique",
  Mimo: "douce",
  Lumo: "posee",
  Brio: "assuree",
  Kumo: "calme",
  Tilo: "expressive",
  Ouma: "grave",
  Zephi: "neutre",
};
/** Sans mascotte (une photo importée, ou rien). */
const SANS_MASCOTTE = "neutre";

/** Ce que l'instance garde d'un agent ; null : pas choisi. */
export interface ReglageVoix {
  cle: string | null;
  vitesse: number | null;
  langue: string | null;
}

/** La voix de cette clé ; absente, inconnue ou retirée de la liste : celle de la mascotte, puis neutre, puis la première. */
export function voixDe(cle: string | null, mascotte: Mascotte | null, liste: readonly VoixAgent[] = VOIX): VoixAgent {
  for (const c of [cle, mascotte && VOIX_DE_DEPART[mascotte], SANS_MASCOTTE]) {
    const voix = liste.find((v) => v.cle === c);
    if (voix) return voix;
  }
  return liste[0];
}

/** Une vitesse gardée ; hors bornes : la borne la plus proche ; absente ou illisible : la normale. */
export function vitesseDe(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(VITESSE.max, Math.max(VITESSE.min, v)) : VITESSE.normale;
}

const connue = (l: string | null | undefined): LangueVoix | undefined => LANGUES_VOIX.find((x) => x === l);

/**
 * Ce qui parle : la langue réglée si elle est connue, sinon (« auto », null, une valeur invalide) celle de la conversation,
 * quelle que soit l'écriture de son code (« FR », « fr-CH », « de_AT ») ; hors de la liste, l'anglais. Une voix qui n'a pas la
 * langue retenue parle avec son identifiant anglais.
 */
export function voixPour(
  r: ReglageVoix,
  mascotte: Mascotte | null,
  conversation: string | null | undefined,
  liste: readonly VoixAgent[] = VOIX,
): { id: string; vitesse: number; langue: LangueVoix } {
  const { ids } = voixDe(r.cle, mascotte, liste);
  const voulue = connue(r.langue) ?? connue(conversation?.trim().toLowerCase().split(/[-_]/)[0]) ?? "en";
  const langue = ids[voulue] ? voulue : "en";
  return { id: ids[langue]!, vitesse: vitesseDe(r.vitesse), langue };
}

/** La liste telle que l'écran la montre : jamais les identifiants. */
export const VOIX_MONTREES: { cle: string; nom: string; caractere: string }[] = VOIX.map(({ cle, nom, caractere }) => ({ cle, nom, caractere }));
