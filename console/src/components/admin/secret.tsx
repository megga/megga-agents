"use client";

import { useState } from "react";
import { ETIQUETTE, FENETRE, GRIS, PLEIN, RANGEE_BAS, SOUS_TITRE, TITRE, useStyleDossiers } from "@/components/admin/gestes-dossier";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { TA } from "@/lib/admin/textes";

/** Le style d'avant, gardé hors de l'admin (le clone, l'espace client). */
const ANCIEN = {
  fenetre: "gap-3 rounded-[22px] bg-bg p-5 shadow-doux sm:max-w-[480px]",
  titre: "text-[17px] font-extrabold",
  sous: "text-[14px] text-muted-ink",
  valeur: "trait m-0 rounded-xl bg-side px-3.5 py-2.5 text-[13.5px] font-semibold break-all text-ink select-all",
  bas: "mt-1 flex justify-end gap-2",
  copier: "trait rounded-full bg-bg px-4 py-2 text-[14px] font-semibold text-ink hover:bg-hover",
  fermer: "rounded-full bg-ink px-4 py-2 text-[14px] font-bold text-bg",
};
/** Dans l'admin, la fenêtre de la toile (.fen) : le secret sur un aplat, Copier et Fermer à droite (lot D6). */
const TOILE = {
  fenetre: FENETRE,
  titre: TITRE,
  sous: SOUS_TITRE,
  valeur: "m-0 rounded-2xl bg-champ-5 px-[18px] py-3 text-[14px] leading-[22px] font-[500] break-all text-ink select-all",
  bas: RANGEE_BAS,
  copier: GRIS,
  fermer: PLEIN,
};

/**
 * Un secret montré une fois (un lien d'invitation, un jeton, une clé). Le parent tient la valeur et la remet à null dans
 * onFermer : fermée, la fenêtre l'oublie, et rien ne la remontre. Elle ne se ferme que par « Fermer » : ni un clic au-dehors
 * ni Échap ne font perdre un secret qu'on ne reverra plus.
 */
export function SecretUnique({ valeur, onFermer, etiquette, phrase = TA.secretUneFois }: {
  valeur: string | null;
  onFermer: () => void;
  /** Le nom du secret, au-dessus de lui (la clé de signature d'une destination, R-Dest-Secret) : la fenêtre de la toile, sans phrase. */
  etiquette?: string;
  /** Ce que dit la fenêtre, quand le secret a son propre nom (une clé). */
  phrase?: string;
}) {
  const [copie, setCopie] = useState(false);
  const s = useStyleDossiers() ? TOILE : ANCIEN;

  async function copier() {
    if (!valeur) return;
    try {
      await navigator.clipboard.writeText(valeur);
      setCopie(true);
    } catch {
      // Sans presse-papiers (adresse non sécurisée), le secret reste à sélectionner à la main.
    }
  }

  return (
    <Dialog open={valeur !== null} disablePointerDismissal onOpenChange={() => {}}>
      <DialogContent showCloseButton={false} className={s.fenetre}>
        <DialogTitle className={s.titre}>{TA.secretTitre}</DialogTitle>
        {etiquette ? (
          <div className="flex flex-col gap-1.5">
            <span id="secret-etiquette" className={ETIQUETTE}>{etiquette}</span>
            <code aria-labelledby="secret-etiquette" className="m-0 block rounded-xl bg-champ-5 px-3.5 py-3 font-mono text-[13.5px] leading-5 font-[500] break-all text-ink select-all">{valeur}</code>
          </div>
        ) : (
          <>
            <DialogDescription className={s.sous}>{phrase}</DialogDescription>
            <p className={s.valeur}>{valeur}</p>
          </>
        )}
        <div className={s.bas}>
          <button type="button" onClick={copier} className={s.copier}>
            {copie ? TA.copie : TA.copier}
          </button>
          <button
            type="button"
            onClick={() => {
              setCopie(false);
              onFermer();
            }}
            className={s.fermer}
          >
            {TA.fermer}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
