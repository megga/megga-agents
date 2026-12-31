"use client";

import { useState } from "react";
import { FENETRE, GRIS, PETIT, PETIT_PLEIN, PLEIN, RANGEE_BAS, SOUS_TITRE, TITRE, useStyleDossiers } from "@/components/admin/gestes-dossier";
import { useHabitsCompte } from "@/components/compte/habits";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { TA } from "@/lib/admin/textes";

/** Le style d'avant, gardé hors de l'admin (l'espace client) ; le logiciel du clone donne le sien (components/compte/habits.tsx). */
const ANCIEN = {
  petit: "trait rounded-full bg-bg px-3 py-1 text-[13px] font-semibold whitespace-nowrap text-ink hover:bg-hover disabled:cursor-default disabled:bg-eteint-fond disabled:text-eteint-texte disabled:hover:bg-eteint-fond",
  fenetre: "gap-3 rounded-[22px] bg-bg p-5 shadow-doux sm:max-w-[420px]",
  titreFenetre: "text-[17px] font-extrabold",
  erreur: "m-0 text-[13.5px] font-semibold text-marque",
  bas: "mt-1 flex justify-end gap-2",
  bouton2: "rounded-full px-4 py-2 text-[14px] font-semibold text-ink hover:bg-hover",
  // Le bouton plein en bleu, jamais le rouge d'avant (règle de Julien du 29.11.2026).
  bouton: "rounded-full bg-bleu px-4 py-2 text-[14px] font-bold text-on-bleu disabled:bg-eteint-fond disabled:text-eteint-texte",
};

/**
 * Un geste qui demande confirmation : children est le libellé du bouton qui ouvre la fenêtre ; elle pose la question (titre),
 * puis Annuler ou `bouton`. effet : ce que le geste entraîne, dit sous la question (les gestes d'une version) ; dans l'admin,
 * la question suffit d'ordinaire (choix de Julien, lot D6). Si onConfirmer échoue, sa phrase s'affiche et la fenêtre reste
 * ouverte. desactive : le bouton n'ouvre rien tant que le geste n'est pas prêt (un motif encore vide). Dans l'admin, le bouton
 * qui ouvre la fenêtre est gris ; plein pour le geste principal d'une ligne ou d'un formulaire ; son texte en rouge pour un
 * geste qui coupe ou retire (rouge, comme « Révoquer » sur la toile).
 */
export function Confirmation({ titre, effet, bouton, onConfirmer, desactive = false, plein = false, rouge = false, champ, nom, children }: {
  titre: string;
  effet?: string;
  bouton: string;
  onConfirmer: () => Promise<void>;
  desactive?: boolean;
  plein?: boolean;
  rouge?: boolean;
  /** Une saisie du geste, sous son effet. */
  champ?: React.ReactNode;
  /** Le nom du bouton qui ouvre, quand plusieurs se ressemblent sur la page. */
  nom?: string;
  children: React.ReactNode;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const dossiers = useStyleDossiers();
  const ancien = useHabitsCompte(ANCIEN);
  // Dans l'admin, la fenêtre de la toile (.fen) : le titre en 22, Annuler et le geste à droite (lot D6).
  const s = dossiers
    ? {
        petit: (plein ? PETIT_PLEIN : PETIT + (rouge ? " text-rouge" : "")) + " whitespace-nowrap",
        fenetre: FENETRE,
        titreFenetre: TITRE,
        effet: SOUS_TITRE,
        erreur: "m-0 text-[13.5px] font-[500] text-rouge",
        bas: RANGEE_BAS,
        bouton2: GRIS,
        bouton: PLEIN,
      }
    : { ...ancien, effet: "text-[14px] text-muted-ink" };

  async function confirmer() {
    setEnvoi(true);
    setErreur(null);
    try {
      await onConfirmer();
      setOuvert(false);
    } catch (e) {
      setErreur(e instanceof Error && e.message ? e.message : TA.erreurInterne);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Dialog
      open={ouvert}
      onOpenChange={(o) => {
        setOuvert(o);
        if (o) setErreur(null);
      }}
    >
      <DialogTrigger disabled={desactive} aria-label={nom} className={s.petit}>
        {children}
      </DialogTrigger>
      <DialogContent showCloseButton={false} className={s.fenetre}>
        <DialogTitle className={s.titreFenetre}>{titre}</DialogTitle>
        {effet && <DialogDescription className={s.effet}>{effet}</DialogDescription>}
        {champ}
        {erreur && (
          <p role="alert" className={s.erreur}>
            {erreur}
          </p>
        )}
        <div className={s.bas}>
          <button type="button" onClick={() => setOuvert(false)} className={s.bouton2}>
            {TA.annuler}
          </button>
          <button type="button" onClick={confirmer} disabled={envoi} className={s.bouton}>
            {bouton}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
