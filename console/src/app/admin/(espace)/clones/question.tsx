"use client";

import { useId, useState } from "react";
import { refusDe } from "@/components/admin/envoyer";
import { Bas, CHAMP, ETIQUETTE, Fenetre } from "@/components/admin/gestes-dossier";
import { TA } from "@/lib/admin/textes";

// La question avant un geste de l'écran Clones (toile, .ko-fen role="alertdialog") : le titre au milieu, ce que le geste
// entraîne (.ko-apercu) quand la toile le dit, un motif quand le geste en demande un (suspendre), puis Annuler et le geste à
// droite. Un refus garde sa phrase dans la fenêtre, qui reste ouverte ; une réussite la ferme.

export type Question = {
  titre: string;
  oui: string;
  apercu?: string;
  /** Le geste demande un motif (de 1 à 200 caractères) avant de partir. */
  motif?: boolean;
  faire: (motif: string) => Promise<void>;
};

export function FenetreQuestion({ question, onFermer }: { question: Question | null; onFermer: () => void }) {
  const [motif, setMotif] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const id = useId();
  const fermer = () => {
    if (envoi) return;
    setMotif("");
    setErreur(null);
    onFermer();
  };
  async function confirmer(e: React.FormEvent) {
    e.preventDefault();
    if (!question || envoi || (question.motif && !motif.trim())) return;
    setEnvoi(true);
    setErreur(null);
    try {
      await question.faire(motif.trim());
      setMotif("");
      onFermer();
    } catch (x) {
      setErreur(refusDe(x).erreur);
    } finally {
      setEnvoi(false);
    }
  }
  return (
    <Fenetre ouvert={!!question} onFermer={fermer} titre={question?.titre ?? ""} fige={envoi}>
      {question && (
        <form onSubmit={confirmer} className="flex flex-col gap-5">
          {question.apercu && <p className="m-0 rounded-[14px] bg-champ-5 px-3.5 py-3 text-[13.5px] leading-[21px] whitespace-pre-line text-ink">{question.apercu}</p>}
          {question.motif && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={id} className={ETIQUETTE}>{TA.motif}</label>
              <input id={id} value={motif} maxLength={200} autoComplete="off" onChange={(x) => setMotif(x.target.value)} className={CHAMP} />
            </div>
          )}
          {erreur && <p role="alert" className="m-0 text-[13.5px] font-[500] text-rouge">{erreur}</p>}
          <Bas onAnnuler={fermer} bouton={question.oui} pret={!question.motif || !!motif.trim()} envoi={envoi} />
        </form>
      )}
    </Fenetre>
  );
}
