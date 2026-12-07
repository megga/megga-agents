import { TA } from "@/lib/admin/textes";
import { Drapeau, type PaysVu } from "../choix-pays";

// Le pays de l'entreprise, en puce dans l'en-tête de son dossier (toile, .ken-puce), en lecture : il se change dans l'onglet
// Identité.
export function PuceLue({ pays }: { pays: PaysVu | null }) {
  return (
    <span className="ken-puce" data-sans={pays ? undefined : ""}>
      {pays && <Drapeau src={pays.drap} />}
      {pays?.nom ?? TA.aucunPays}
    </span>
  );
}
