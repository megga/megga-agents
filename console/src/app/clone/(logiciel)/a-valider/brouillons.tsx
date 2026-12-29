"use client";

import { useEffect, useRef, useState } from "react";
import { BOUTON2_FEN } from "@/components/clone/styles";
import { type Brouillon, expediteur } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";
import { cadre, ETEINT, OCCUPE, OCCUPE_LIEN, PLEIN, poster } from "../gestes";

// Les brouillons du premier service (lot C3.4, docs/clone-agent/03), dans À valider (Q12 de l'audit) : des réponses à des
// mails qui attendent, écrites par le clone. Le texte se corrige sur place. Rien ne part : le titulaire copie le brouillon et
// répond lui-même, depuis Gmail. Garder (corrigé ou non) apprend au clone ; écarter le retire. Chaque geste s'applique au
// clic (règle de Julien du 26.11.2026 : le bouton poussé est la réponse).

/** Préparer des réponses aux mails qui attendent : le premier service, à la suite de la file. */
/** eteint : le clone attend (lot 3 de l'audit, 3.5) ; préparer ferait appel aux modèles, le bouton s'éteint. */
export function PreparerBrouillons({ relire, eteint = false }: { relire: () => Promise<unknown>; eteint?: boolean }) {
  const [occupe, setOccupe] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const preparer = async () => {
    if (occupe || eteint) return;
    // L'attente se voit sur le bouton (« Préparation en cours »).
    setNote(null);
    setOccupe(true);
    try {
      const r = await poster("/api/clone/brouillons", { geste: "preparer" });
      if (!r.ok) setNote(TC.erreurGenerale);
      else if (r.corps.raison === "aucun") setNote(TC.aucunBrouillon);
      else if (r.corps.raison === "compte") setNote(TC.aucuneBoite);
      else if (r.corps.raison) setNote(TC.erreurGenerale);
      await relire();
    } finally {
      setOccupe(false);
    }
  };
  return (
    <div className={cadre} data-testid="preparer">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <b className="min-w-0 text-[15px] font-medium">{TC.premierService}</b>
        <button type="button" aria-disabled={occupe || eteint} className={`${PLEIN} ${eteint ? ETEINT : OCCUPE}`} onClick={() => void preparer()}>
          {occupe ? TC.preparation : TC.preparer}
        </button>
      </div>
      <span role="status" className={note ? "text-[14px] text-c-texte-2" : "sr-only"}>
        {note}
      </span>
    </div>
  );
}

/** Un brouillon : le mail auquel il répond, son texte à corriger, et ses gestes (le geste à droite, Écarter discret à gauche). */
export function CarteBrouillon({ brouillon: b, relire }: { brouillon: Brouillon; relire: () => Promise<unknown> }) {
  const [texte, setTexte] = useState(b.texte);
  // Le geste en route : Garder et Écarter attendent la réponse de la porte.
  const [occupe, setOccupe] = useState(false);
  const [copie, setCopie] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (minuteur.current && clearTimeout(minuteur.current)), []);
  const agir = async (geste: "garde" | "ecarte") => {
    if (occupe) return;
    setSouci(null);
    setOccupe(true);
    try {
      const r = await poster("/api/clone/brouillons", { geste, id: b.id, ...(geste === "garde" ? { texte } : {}) });
      if (!r.ok) setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
      await relire();
    } finally {
      setOccupe(false);
    }
  };
  // Un lien vers Gmail, et rien d'autre.
  const lien = b.lien?.startsWith("https://mail.google.com/") ? b.lien : null;
  return (
    <div className={cadre} data-testid={`brouillon-${b.id}`}>
      <div className="flex flex-col gap-0.5">
        <b className="min-w-0 truncate text-[15px] font-medium">{b.sujet}</b>
        {expediteur(b) && (
          <span className="min-w-0 text-[14px] [overflow-wrap:anywhere] text-c-texte-2" data-testid="expediteur">
            {expediteur(b)}
          </span>
        )}
      </div>
      <textarea
        value={texte}
        readOnly={occupe}
        aria-label={b.sujet}
        maxLength={8000}
        rows={Math.min(14, Math.max(5, texte.split("\n").length + 1))}
        onChange={(e) => setTexte(e.target.value)}
        className="w-full resize-y rounded-[10px] border-0 bg-c-creux px-3.5 py-3 text-[15px] leading-6 text-c-texte outline-none focus-visible:shadow-[inset_0_0_0_var(--fin)_var(--c-texte-3)]"
      />
      <span role="status" className={souci ? "text-[14px] text-c-texte-2" : "sr-only"}>
        {souci}
      </span>
      <div className="flex flex-wrap-reverse items-center justify-end gap-2.5">
        <button type="button" aria-disabled={occupe} className={`mr-auto text-[14px] font-medium text-c-texte-2 hover:text-c-texte ${OCCUPE_LIEN}`} onClick={() => void agir("ecarte")}>
          {TC.ecarter}
        </button>
        <button
          type="button"
          className={BOUTON2_FEN}
          onClick={async () => {
            const ok = await navigator.clipboard.writeText(texte).then(
              () => true,
              () => false,
            );
            if (!ok) return setSouci(TC.erreurGenerale);
            setCopie(true);
            if (minuteur.current) clearTimeout(minuteur.current);
            minuteur.current = setTimeout(() => setCopie(false), 1500);
          }}
        >
          <span role="status">{copie ? TC.copie : TC.copier}</span>
        </button>
        {lien && (
          <a href={lien} target="_blank" rel="noopener noreferrer" className={BOUTON2_FEN}>
            {TC.ouvrirGmail}
          </a>
        )}
        {b.etat === "garde" && texte.trim() === b.texte.trim() ? (
          <span className="inline-flex h-9 items-center px-1 text-[14px] font-medium text-c-texte-2">{TC.garde}</span>
        ) : (
          <button type="button" aria-disabled={occupe} className={`${PLEIN} ${OCCUPE}`} disabled={!texte.trim()} onClick={() => void agir("garde")}>
            {TC.garder}
          </button>
        )}
      </div>
    </div>
  );
}
