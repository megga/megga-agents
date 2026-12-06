"use client";

import { Icone } from "@/components/admin/icones";
import { TA } from "@/lib/admin/textes";

// Une page de l'admin qui a échoué (toile Console MEGGA, Coquille, état Erreur) : la barre reste, la page dit « Un souci est
// survenu. » et propose « Réessayer », qui la redemande au serveur et la rend à nouveau (retry, Next 16).
export default function ErreurAdmin({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="ko-ecran">
      <span hidden data-page-pleine="" />
      <div className="ko-centre" role="alert">
        <span className="ko-centre-tuile">
          <Icone nom="alerte" className="ko-ic" />
        </span>
        <h2>{TA.souciSurvenu}</h2>
        <button type="button" className="ko-btn" onClick={() => retry()}>
          {TA.reessayer}
        </button>
      </div>
    </div>
  );
}
