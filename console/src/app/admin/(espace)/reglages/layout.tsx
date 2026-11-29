import { voitReglesAlertes } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { gardePage } from "@/lib/admin/garde";
import { imageDe } from "@/lib/admin/photo";
import { genresDe } from "@/lib/admin/reglages-vue";
import { TA } from "@/lib/admin/textes";
import { pret } from "@/lib/base";
import { CadreReglages } from "./cadre";

// Les Réglages en Dossiers (toile Console MEGGA, C-Reglages, lot D5), ouverts à tout membre : la liste (Mon compte, Apparence,
// Alertes, Destinations, Se déconnecter) et le dossier choisi (/admin/reglages/compte, /apparence, /alertes, /destinations).
// Les alertes et leurs destinations valent pour tous les clients : seul un périmètre complet les voit (voitReglesAlertes).
export default async function ListeReglages({ children }: LayoutProps<"/admin/reglages">) {
  const a = await gardePage();
  const nom = a.nom || a.courriel;
  const alertes = voitReglesAlertes(a) ? await ouRefus(atelier.alertesEnvoyees()) : null;
  // L'atelier muet : les lignes restent, sans précision ; leur dossier dit pourquoi.
  const lu = alertes && !(alertes instanceof RefusChamps) ? alertes : null;
  return (
    <CadreReglages
      compte={{ nom, sous: TA.nomEtRole(nom, a.role.nom), image: await imageDe(await pret(), a.utilisateur) }}
      alertes={alertes ? { sous: lu ? TA.nombreRegles(lu.regles.length) : "" } : null}
      destinations={alertes ? { sous: lu ? genresDe(lu.destinations) : "" } : null}
    >
      {children}
    </CadreReglages>
  );
}

export const instant = false;
