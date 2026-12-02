import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { poppins } from "@/app/admin/police";
import { Coquille } from "@/components/clone/coquille";
import { gardeClone } from "@/lib/clone-garde";
import { ENTETE_CONVERSATION } from "@/lib/clone-premiers-pas";
import { doitChoisir } from "@/lib/clone-paiement";
import { etatDuClone, paiementDuClone, profilDuClone } from "@/lib/clone-profil";

// La coquille du logiciel du titulaire (toile « Logiciel du clone », lot 5 de l'audit) : la barre à gauche (en bas sur un
// téléphone), l'écran à droite, aux couleurs de la toile (.logiciel-clone dans globals.css). Elle vérifie le titulaire pour
// dessiner la barre ; chaque page le revérifie elle-même (une mise en page ne se rejoue pas à la navigation). L'inscription et
// la première protection, hors de ce groupe, gardent la DA de l'entrée. Les Réglages (@reglages) s'ouvrent par-dessus l'écran.
// Une clé par compte : relue pour un autre compte (le cookie a changé), la coquille repart de zéro, jamais avec l'état du
// précédent.
export default async function CoquilleLogiciel({ children, reglages }: LayoutProps<"/clone">) {
  const e = await gardeClone();
  // La conversation (/clone, dite par le proxy) : l'onboarding pas fini passe avant, décidé ici, avant la page, pour que rien
  // du logiciel ne s'affiche avant lui (lot 6) ; la page le redit pour une navigation dans l'app. Le profil et l'état se lisent
  // en même temps, chacun borné dans le temps.
  const conversation = (await headers()).get(ENTETE_CONVERSATION) === "1";
  const [profil, etat, paiement] = await Promise.all([
    profilDuClone(e.lien.titulaire),
    conversation ? etatDuClone(e.lien.titulaire) : null,
    conversation ? paiementDuClone(e.lien.titulaire) : null,
  ]);
  // « Votre essai » passe avant tout (lot 3 de l'audit) : paiement ouvert, ni essai ni abonnement.
  if (doitChoisir(paiement)) redirect("/clone/essai");
  if (etat && etat.termine !== true) redirect("/clone/premiers-pas");
  return (
    <Coquille key={e.utilisateur} prenom={e.prenom} utilisateur={e.utilisateur} profil={profil} police={poppins.variable} reglages={reglages}>
      {children}
    </Coquille>
  );
}

// Propre à chaque titulaire : rendue à la demande, après la vérification de la session.
export const instant = false;
