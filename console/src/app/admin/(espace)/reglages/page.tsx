import { gardePage } from "@/lib/admin/garde";
import { PrechargeCompte } from "./compte";
import { DossierCompte } from "./dossiers";

// L'arrivée dans les Réglages : sur un grand cadre, Mon compte s'ouvre à côté de la liste (titré h2, la liste porte le h1) ; sur
// un petit, la liste seule (cadre.tsx).
// PrechargeCompte fait venir le code de Mon compte au préchargement de la barre ; CompteGarde revérifie le membre à la requête.
export default function PageReglages() {
  return (
    <>
      <PrechargeCompte />
      <CompteGarde />
    </>
  );
}

async function CompteGarde() {
  return <DossierCompte a={await gardePage()} niveau="h2" />;
}

export const instant = false;
