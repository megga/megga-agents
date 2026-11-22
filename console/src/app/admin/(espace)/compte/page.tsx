import { MonCompte } from "@/components/admin/mon-compte";
import { gardePage } from "@/lib/admin/garde";

// Mon compte : ouvert à tout membre en cours, sans droit particulier (components/admin/mon-compte.tsx). Un client d'une seule
// entreprise a le sien dans son espace (/accueil/{client}/compte) : l'admin le renvoie là.
export default async function PageMonCompte() {
  return <MonCompte a={await gardePage()} />;
}

// Propre à chaque membre : rendue à la demande, après la vérification de la session.
export const instant = false;
