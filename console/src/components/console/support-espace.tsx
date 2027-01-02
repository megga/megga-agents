"use client";

import { useEffect, useRef, useState } from "react";
import { ContacterSupport } from "@/components/clone/contacter-support";
import type { Demandeur } from "@/components/clone/support-en-ligne";
import { TA } from "@/lib/admin/textes";
import { T } from "@/lib/textes";

/**
 * La tête de l'Aide d'une entreprise : son titre et « Contacter le support ». Le support pas branché, ou qui ne s'ouvre pas :
 * son adresse paraît dessous, à copier.
 */
export function SupportEspace({ titre, contact, enLigne, de }: { titre: string; contact: string | null; enLigne: boolean; de: Demandeur }) {
  const [echec, setEchec] = useState(false);
  const [copie, setCopie] = useState(false);
  const minuteur = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(minuteur.current), []);

  async function copier(adresse: string) {
    // Sans presse-papiers (refusé, ou absent d'une adresse non sécurisée), l'adresse se sélectionne.
    const fait = await Promise.resolve().then(() => navigator.clipboard.writeText(adresse)).then(() => true, () => false);
    if (!fait) return;
    setCopie(true);
    clearTimeout(minuteur.current);
    minuteur.current = setTimeout(() => setCopie(false), 1500);
  }

  return (
    <div>
      <div className="esp-tete">
        <h1 className="esp-h1">{titre}</h1>
        {(contact || enLigne) && (
          <ContacterSupport contact={contact} enLigne={enLigne} de={de} className="esp-btn" surEchec={() => setEchec(true)}>
            {T.contacterSupport}
          </ContacterSupport>
        )}
      </div>
      {/* Toujours là, vide : un lecteur d'écran lit alors l'adresse quand elle paraît. */}
      <div role="status">
        {contact && (!enLigne || echec) && (
          <div className="esp-carte esp-secours">
            <div className="esp-ligne">
              <span className="esp-txt esp-adresse">{contact}</span>
              <button type="button" className="esp-petit" onClick={() => void copier(contact)}>
                {copie ? TA.copie : TA.copier}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
