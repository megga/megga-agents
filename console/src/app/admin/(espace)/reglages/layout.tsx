import { voitReglesAlertes } from "@/lib/admin/acces";
import { gardePage } from "@/lib/admin/garde";
import { imageDe } from "@/lib/admin/photo";
import { pret } from "@/lib/base";
import { CadreReglages } from "./cadre";

// Les Réglages en Dossiers (toile Console MEGGA, C-Reglages, lot D5), ouverts à tout membre : la liste (Mon compte, Apparence,
// Alertes, Destinations, Se déconnecter) et le dossier choisi (/admin/reglages/compte, /apparence, /alertes, /destinations).
// Les alertes et leurs destinations valent pour tous les clients : seul un périmètre complet les voit (voitReglesAlertes). Les
// lignes n'ont pas de sous-titre (Julien, 06.12.2026) : la liste ne lit rien à l'atelier ; chaque dossier lit le sien.
export default async function ListeReglages({ children }: LayoutProps<"/admin/reglages">) {
  const a = await gardePage();
  return (
    <CadreReglages compte={{ nom: a.nom || a.courriel, image: await imageDe(await pret(), a.utilisateur) }} alertes={voitReglesAlertes(a)}>
      {children}
    </CadreReglages>
  );
}

export const instant = false;
