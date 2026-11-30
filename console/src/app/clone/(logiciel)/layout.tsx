import { poppins } from "@/app/admin/police";
import { Coquille } from "@/components/clone/coquille";
import { gardeClone } from "@/lib/clone-garde";
import { profilDuClone } from "@/lib/clone-profil";

// La coquille du logiciel du titulaire (toile « Logiciel du clone », lot 5 de l'audit) : la barre à gauche (en bas sur un
// téléphone), l'écran à droite, aux couleurs de la toile (.logiciel-clone dans globals.css). Elle vérifie le titulaire pour
// dessiner la barre ; chaque page le revérifie elle-même (une mise en page ne se rejoue pas à la navigation). L'inscription et
// la première protection, hors de ce groupe, gardent la DA de l'entrée. Les Réglages (@reglages) s'ouvrent par-dessus l'écran.
export default async function CoquilleLogiciel({ children, reglages }: LayoutProps<"/clone">) {
  const e = await gardeClone();
  const profil = await profilDuClone(e.lien.titulaire);
  return (
    <Coquille prenom={e.prenom} utilisateur={e.utilisateur} profil={profil} police={poppins.variable} reglages={reglages}>
      {children}
    </Coquille>
  );
}

// Propre à chaque titulaire : rendue à la demande, après la vérification de la session.
export const instant = false;
