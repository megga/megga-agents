"use client";

import { BASCULE, BASCULE_PASTILLE, basculeChoix } from "./styles";

// Les choix du logiciel au clavier comme à la souris (lot 5 de l'audit, I22) : un groupe de radios ne prend qu'un arrêt de
// tabulation (le choix en cours), et les flèches passent d'un choix à l'autre en le choisissant, comme le veut ARIA.

/**
 * Les flèches dans un groupe de radios : le choix d'à côté, choisi et pris par le focus (en boucle, sauf boucle = false :
 * arrivées au bout, les flèches s'arrêtent).
 */
export function flechesRadio<T>(e: React.KeyboardEvent<HTMLElement>, valeurs: readonly T[], actuel: number, choisir: (v: T) => void, boucle = true) {
  // Alt, Ctrl ou Cmd avec une flèche restent au navigateur (Précédent, Suivant).
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const pas = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
  if (!pas || !valeurs.length) return;
  e.preventDefault();
  // Au clavier, l'anneau du focus revient même après un clic (la classe « souris » de l'onboarding ne part qu'avec Tab).
  document.documentElement.classList.remove("souris");
  const depart = Math.max(0, actuel);
  const i = boucle ? (depart + pas + valeurs.length) % valeurs.length : Math.min(valeurs.length - 1, Math.max(0, depart + pas));
  if (i !== actuel) choisir(valeurs[i]);
  (e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[i] ?? null)?.focus();
}

/**
 * Des choix qui glissent (la toile, .glisse) : la pastille glisse sous le choix, d'un ressort ; aux mesures communes (36 px,
 * 14 px). valeur nulle : rien n'est encore choisi (le premier choix prend alors l'arrêt de tabulation). boucle = false : les
 * flèches s'arrêtent aux bouts (un réglage qui s'applique au clic, comme l'autonomie : jamais d'un bout à l'autre).
 */
export function Glisse<T extends string | number>({ libelle, valeurs, nom, valeur, choisir, className = "", boucle = true }: {
  libelle: string;
  valeurs: readonly T[];
  nom: (v: T) => string;
  valeur: T | null;
  choisir: (v: T) => void;
  className?: string;
  boucle?: boolean;
}) {
  const i = valeur === null ? -1 : valeurs.indexOf(valeur);
  return (
    <div role="radiogroup" aria-label={libelle} className={`${BASCULE} ${className}`} onKeyDown={(e) => flechesRadio(e, valeurs, i, choisir, boucle)}>
      {i >= 0 && (
        <span
          aria-hidden
          className={BASCULE_PASTILLE}
          style={{ width: `calc((100% - 6px) / ${valeurs.length})`, transform: `translateX(${i * 100}%)` }}
        />
      )}
      {valeurs.map((v, j) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={j === i}
          tabIndex={j === Math.max(0, i) ? 0 : -1}
          onClick={() => choisir(v)}
          className={`${basculeChoix(j === i)} @max-[700px]:px-1.5`}
        >
          {nom(v)}
        </button>
      ))}
    </div>
  );
}
