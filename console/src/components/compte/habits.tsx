"use client";

import { createContext, useContext } from "react";

// L'habit des gestes du compte que la console et le logiciel du clone partagent (clés d'accès, double authentification,
// preuve d'identité, demande de confirmation) : chacun garde le sien par défaut, celui de la console ; le logiciel du clone
// donne le sien, pris de la toile (components/clone/styles.ts, HABITS_COMPTE), sans rien changer à ce que font les gestes.

export type HabitsCompte = {
  /** Une carte, son titre ; l'étiquette d'un champ, le champ. */
  cadre: string;
  titre: string;
  etiquette: string;
  champ: string;
  /** Le bouton plein, le bouton second, le petit bouton d'une ligne, un lien dans le texte. */
  bouton: string;
  bouton2: string;
  petit: string;
  lien: string;
  /** Une ligne d'une liste (une clé d'accès), la grille des codes de secours. */
  ligne: string;
  codes: string;
  /** Une fenêtre, son titre, la rangée de ses actions. */
  fenetre: string;
  titreFenetre: string;
  bas: string;
  /** La fenêtre de la preuve (la toile, « Confirmez votre identité ») : la ligne sous le titre, le champ d'un code, une
   *  méthode en ligne (qui attend la clé : aria-busy) et ce qu'elle demande, le lien discret à gauche des actions, une
   *  panne dite en clair. */
  fenetrePreuve: string;
  sous: string;
  champCode: string;
  methode: string;
  methodeSous: string;
  chevron: string;
  autre: string;
  erreur: string;
};

const Habits = createContext<Partial<HabitsCompte>>({});

export function FournirHabitsCompte({ habits, children }: { habits: Partial<HabitsCompte>; children: React.ReactNode }) {
  return <Habits.Provider value={habits}>{children}</Habits.Provider>;
}

/** L'habit d'un geste : le sien par défaut, remplacé par celui que donne l'espace où il se montre. */
export function useHabitsCompte<K extends keyof HabitsCompte>(defaut: Pick<HabitsCompte, K>): Pick<HabitsCompte, K> {
  const donne = useContext(Habits);
  const h = { ...defaut };
  for (const k of Object.keys(defaut) as K[]) h[k] = donne[k] ?? defaut[k];
  return h;
}
