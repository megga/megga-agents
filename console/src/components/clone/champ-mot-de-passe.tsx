"use client";

import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { T } from "@/lib/textes";

/** L'œil de la toile (.oeil svg : eye de Font Awesome 6 Solid, 20 px), à la couleur du bouton. */
function IconeOeil() {
  return (
    <svg viewBox="-32 -64 640 640" aria-hidden="true" className="size-5">
      <path
        fill="currentColor"
        d="M288 32c-80.8 0-145.5 36.8-192.6 80.6C48.6 156 17.3 208 2.5 243.7c-3.3 7.9-3.3 16.7 0 24.6C17.3 304 48.6 356 95.4 399.4C142.5 443.2 207.2 480 288 480s145.5-36.8 192.6-80.6c46.8-43.5 78.1-95.4 93-131.1c3.3-7.9 3.3-16.7 0-24.6c-14.9-35.7-46.2-87.7-93-131.1C433.5 68.8 368.8 32 288 32M144 256a144 144 0 1 1 288 0a144 144 0 1 1-288 0m144-64c0 35.3-28.7 64-64 64c-7.1 0-13.9-1.2-20.3-3.3c-5.5-1.8-11.9 1.6-11.7 7.4c.3 6.9 1.3 13.8 3.2 20.7c13.7 51.2 66.4 81.6 117.6 67.9s81.6-66.4 67.9-117.6c-11.1-41.5-47.8-69.4-88.6-71.1c-5.8-.2-9.2 6.1-7.4 11.7c2.1 6.4 3.3 13.2 3.3 20.3"
      />
    </svg>
  );
}

/**
 * Un champ de mot de passe avec l'œil de la toile (.mdp, .oeil) : un bouton de 36 px dans le champ, à 6 px du bord droit, qui
 * montre le mot de passe ou le cache à chaque appui (une bascule). La toile n'a que « Afficher le mot de passe » : le nom reste le même, l'état
 * se dit par aria-pressed (pas de « Masquer » inventé). `className` : celui du champ (CHAMP_15 sur la connexion).
 */
export function ChampMotDePasse({ className = "", oeilEteint = false, ...props }: Omit<React.ComponentProps<"input">, "type"> & {
  /** Pendant un envoi : l'œil ne rouvre pas le mot de passe. */
  oeilEteint?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const champ = useRef<HTMLInputElement>(null);
  // L'œil éteint (un envoi en cours) cache le mot de passe et oublie le choix d'avant : après l'envoi, par le formulaire comme
  // par la clé d'accès, le champ reste masqué. L'état se remet pendant le rendu (sans effet), `affiche` couvre ce rendu-là.
  if (oeilEteint && visible) setVisible(false);
  const affiche = visible && !oeilEteint;
  // À l'envoi, et quand la page part (un lien, un fournisseur), le champ redevient un mot de passe : il ne reste pas lisible
  // à l'écran, ni au retour arrière depuis le cache du navigateur. Pendant un envoi qui ne passe pas par le formulaire (la clé
  // d'accès, puis sa navigation dans l'application), l'œil éteint masque aussi le champ. Ce code ne vise pas l'historique de
  // saisie (Chromium retient de lui-même qu'un champ a été un mot de passe). Le type est changé à la main, tout de suite, puis
  // l'état suit.
  useEffect(() => {
    const formulaire = champ.current?.form;
    const masquer = () => {
      if (champ.current) champ.current.type = "password";
      setVisible(false);
    };
    formulaire?.addEventListener("submit", masquer, true);
    window.addEventListener("pagehide", masquer);
    return () => {
      formulaire?.removeEventListener("submit", masquer, true);
      window.removeEventListener("pagehide", masquer);
    };
  }, []);
  return (
    <span className="relative block">
      {/* Affiché, le mot de passe n'est ni corrigé, ni complété, ni envoyé au correcteur du navigateur. */}
      <Input
        {...props}
        ref={champ}
        type={affiche ? "text" : "password"}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="none"
        // Le bouton d'Edge (::-ms-reveal) caché : un seul œil, celui de la toile.
        className={`${className} pr-12 [&::-ms-reveal]:hidden`}
      />
      <button
        type="button"
        aria-label={T.afficherMotDePasse}
        aria-pressed={affiche}
        disabled={oeilEteint}
        onClick={() => setVisible((v) => !v)}
        className="absolute top-1/2 right-1.5 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-muted-ink enabled:hover:text-ink disabled:cursor-default disabled:text-eteint-texte focus-visible:outline-1 focus-visible:outline-offset-0 focus-visible:outline-solid focus-visible:outline-ink"
      >
        <IconeOeil />
      </button>
    </span>
  );
}
