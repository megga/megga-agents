"use client";

import { createContext } from "react";

// Ce que les deux vues du Journal se disent (vues.tsx) : « Fait » publie les tâches de ses lignes, et « Prévu » lui demande
// d'ouvrir celles d'une tâche (« Voir » d'une routine, la toile : `this.setState({ vue: 'fait', ouvert: der.id })`). n change à
// chaque demande : un second « Voir » sur la même tâche la remontre. La recherche (la planche Recherche, `versEcran('Journal',
// { id, vue })`) vise une ligne de « Fait » (`ligne`, qui ressort aussi) ou une routine de « Prévu » (`routine`).

// t : l'heure de la demande de la recherche ; au-delà de dix secondes, elle est oubliée (une relecture lente ou ratée ne la
// sert pas plus tard, sans qu'on l'ait demandée).
export type CibleJournal = { tache: string; n: number } | { ligne: number; n: number; t: number } | null;
export type CibleRoutine = { routine: number; n: number; t: number } | null;
export const CIBLE_MS = 10_000;

export const JournalCible = createContext<{
  cible: CibleJournal;
  voir: (tache: string) => void;
  taches: ReadonlySet<string>;
  publier: (taches: ReadonlySet<string>) => void;
  routine: CibleRoutine;
}>({ cible: null, voir: () => {}, taches: new Set(), publier: () => {}, routine: null });
