import { voitPropositions, voitReglesAlertes } from "@/lib/admin/acces";
import { gardePage } from "@/lib/admin/garde";
import { imageDe } from "@/lib/admin/photo";
import { pret } from "@/lib/base";
import { CadreReglages, PrechargeReglages } from "./cadre";

// Les Réglages en Dossiers (toile Console MEGGA, C-Reglages, lot D5), ouverts à tout membre : la liste (Mon compte, Apparence,
// Alertes, Destinations, Voix et applications, Se déconnecter) et le dossier choisi (/admin/reglages/compte, /apparence,
// /alertes, /destinations, /propositions). Les alertes, leurs destinations et ce qui est proposé aux clients valent pour tous :
// seul un périmètre complet les voit (voitReglesAlertes, voitPropositions). Les
// lignes n'ont pas de sous-titre (Julien, 06.12.2026) : la liste ne lit rien à l'atelier ; chaque dossier lit le sien.
// Le préchargement de la barre ne voit que ce qui se rend avant la garde : PrechargeReglages y fait venir le code de l'écran, rien d'autre.
// La garde et les données restent dans ReglagesGardes, rendu à chaque requête (gardePage revérifie la session et le droit).
export default function ListeReglages({ children }: LayoutProps<"/admin/reglages">) {
  return (
    <>
      <PrechargeReglages />
      <ReglagesGardes>{children}</ReglagesGardes>
    </>
  );
}

async function ReglagesGardes({ children }: { children: React.ReactNode }) {
  const a = await gardePage();
  return (
    <CadreReglages compte={{ nom: a.nom || a.courriel, image: await imageDe(await pret(), a.utilisateur) }} alertes={voitReglesAlertes(a)} propositions={voitPropositions(a)}>
      {children}
    </CadreReglages>
  );
}

export const instant = false;
