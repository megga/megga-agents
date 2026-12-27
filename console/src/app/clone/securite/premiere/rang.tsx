import { Fa, type NomFa } from "@/components/clone/onboarding/coquille";
import { TC } from "@/lib/textes-clone";

/** Un moyen, en ligne. `attente` : la clé d'accès est demandée ; `occupe` : un autre geste est en cours, le clic ne fait rien. */
export function Rang({ icone, recommande = false, attente = false, occupe = false, agir, children }: {
  icone: NomFa;
  recommande?: boolean;
  attente?: boolean;
  occupe?: boolean;
  agir: () => void;
  children: React.ReactNode;
}) {
  return (
    // Pris, il garde le focus (aria-disabled, jamais disabled).
    <button type="button" className="sc-rang" aria-busy={attente || undefined} aria-disabled={occupe || undefined} onClick={() => !occupe && agir()}>
      <Fa nom={icone} />
      <span>{children}</span>
      {recommande && <b className="sc-rec">{TC.recommande}</b>}
    </button>
  );
}

/** Une panne dite sous ce qui précède. */
export const Panne = ({ texte }: { texte: string | null }) =>
  texte && (
    <p role="alert" className="ob-msg-err">
      {texte}
    </p>
  );
