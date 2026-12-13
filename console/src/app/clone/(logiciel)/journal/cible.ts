"use client";

import { createContext } from "react";

// Ce que les deux vues du Journal se disent (vues.tsx) : « Fait » publie les tâches de ses lignes, et « Prévu » lui demande
// d'ouvrir celles d'une tâche (« Voir » d'une routine, la toile : `this.setState({ vue: 'fait', ouvert: der.id })`). n change à
// chaque demande : un second « Voir » sur la même tâche la remontre.

export type CibleJournal = { tache: string; n: number } | null;

export const JournalCible = createContext<{
  cible: CibleJournal;
  voir: (tache: string) => void;
  taches: ReadonlySet<string>;
  publier: (taches: ReadonlySet<string>) => void;
}>({ cible: null, voir: () => {}, taches: new Set(), publier: () => {} });
