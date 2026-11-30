"use client";

import { useEffect, useRef, useState } from "react";
import { BOUTON2_FEN } from "@/components/clone/styles";
import { type Brouillon, nomDe } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";
import { cadre, Confirmer, PLEIN, poster } from "../gestes";

// Les brouillons du premier service (lot C3.4, docs/clone-agent/03), dans À valider (Q12 de l'audit) : des réponses à des
// mails qui attendent, écrites par le clone. Le texte se corrige sur place. Rien ne part : le titulaire copie le brouillon et
// répond lui-même, depuis Gmail. Garder (corrigé ou non) apprend au clone ; écarter le retire. Chaque geste se confirme.

/** Préparer des réponses aux mails qui attendent : le premier service, à la suite de la file. */
export function PreparerBrouillons({ relire }: { relire: () => Promise<unknown> }) {
  const [preparer, setPreparer] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className={cadre(false)} data-testid="preparer">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <b className="min-w-0 text-[15px] font-medium">{TC.premierService}</b>
        <button type="button" className={PLEIN} disabled={occupe} onClick={() => setPreparer(true)}>{occupe ? TC.preparation : TC.preparer}</button>
      </div>
      {note && (
        <span role="status" className="text-[14px] text-c-texte-2">
          {note}
        </span>
      )}
      <Confirmer
        question={TC.preparerConfirmer}
        action={TC.preparer}
        ouvert={preparer}
        fermer={() => setPreparer(false)}
        faire={async () => {
          // La fenêtre se ferme tout de suite : l'attente se voit sur le bouton (« Préparation en cours »).
          setNote(null);
          setOccupe(true);
          void (async () => {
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
          })();
        }}
      />
    </div>
  );
}

/** Un brouillon : le mail auquel il répond, son texte à corriger, et ses gestes (le geste à droite, Écarter discret à gauche). */
export function CarteBrouillon({ brouillon: b, relire }: { brouillon: Brouillon; relire: () => Promise<unknown> }) {
  const [texte, setTexte] = useState(b.texte);
  const [geste, setGeste] = useState<"garde" | "ecarte" | null>(null);
  const [copie, setCopie] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (minuteur.current && clearTimeout(minuteur.current)), []);
  // Un lien vers Gmail, et rien d'autre.
  const lien = b.lien?.startsWith("https://mail.google.com/") ? b.lien : null;
  return (
    <div className={cadre(false)} data-testid={`brouillon-${b.id}`}>
      <div className="flex flex-col gap-0.5">
        <b className="min-w-0 truncate text-[15px] font-medium">{b.sujet}</b>
        {nomDe(b.de) && (
          <span className="min-w-0 truncate text-[14px] text-c-texte-2" data-testid="expediteur">
            {nomDe(b.de)}
          </span>
        )}
      </div>
      <textarea
        value={texte}
        aria-label={b.sujet}
        maxLength={8000}
        rows={Math.min(14, Math.max(5, texte.split("\n").length + 1))}
        onChange={(e) => setTexte(e.target.value)}
        className="w-full resize-y rounded-[10px] border-0 bg-c-fond px-3.5 py-3 text-[15px] leading-6 text-c-texte outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--c-texte-3)]"
      />
      {souci && (
        <span role="status" className="text-[14px] text-c-texte-2">
          {souci}
        </span>
      )}
      <div className="flex flex-wrap-reverse items-center justify-end gap-2.5">
        <button type="button" className="mr-auto text-[14px] font-medium text-c-texte-2 hover:text-c-texte" onClick={() => setGeste("ecarte")}>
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
          <button type="button" className={PLEIN} disabled={!texte.trim()} onClick={() => setGeste("garde")}>
            {TC.garder}
          </button>
        )}
      </div>
      <Confirmer
        question={geste === "ecarte" ? TC.ecarterConfirmer : TC.garderConfirmer}
        action={geste === "ecarte" ? TC.ecarter : TC.garder}
        ouvert={geste !== null}
        fermer={() => setGeste(null)}
        faire={async () => {
          setSouci(null);
          const r = await poster("/api/clone/brouillons", { geste, id: b.id, ...(geste === "garde" ? { texte } : {}) });
          if (!r.ok) setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
          await relire();
        }}
      />
    </div>
  );
}
