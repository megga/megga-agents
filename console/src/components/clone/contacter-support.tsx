"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type Demandeur, ouvrirSupport } from "./support-en-ligne";

/**
 * « Contacter le support », dans l'Aide d'un clone et dans celle de l'espace d'une entreprise (`de`) : le panneau du support
 * par-dessus l'écran s'il est branché ; sinon, ou s'il ne s'ouvre pas, le même bouton est le lien de l'e-mail. Le navigateur
 * peut refuser un e-mail ouvert trop longtemps après le clic : le lien est alors là pour le clic suivant. Avec `surEchec`
 * (l'espace d'une entreprise), l'écran montre l'adresse lui-même : aucun e-mail ne s'ouvre, et le bouton se retente.
 */
export function ContacterSupport({ contact, enLigne, de, className, surEchec, children }: {
  contact: string | null;
  enLigne: boolean;
  de?: Demandeur;
  className: string;
  surEchec?: () => void;
  children: React.ReactNode;
}) {
  const [attente, setAttente] = useState(false);
  const [echec, setEchec] = useState(false);
  const lien = useRef<HTMLAnchorElement>(null);

  async function ouvrir(bouton: HTMLElement) {
    if (attente) return;
    setAttente(true);
    const ouvert = await ouvrirSupport(bouton, de);
    setAttente(false);
    if (ouvert || !contact) return;
    if (surEchec) return surEchec();
    flushSync(() => setEchec(true));
    lien.current?.focus();
    lien.current?.click();
  }

  if (enLigne && !echec)
    return (
      <button type="button" className={className} aria-disabled={attente || undefined} aria-busy={attente || undefined} onClick={(e) => void ouvrir(e.currentTarget)}>
        {children}
      </button>
    );
  return (
    contact && (
      <a ref={lien} href={`mailto:${contact}`} className={className}>
        {children}
      </a>
    )
  );
}
