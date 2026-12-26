import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { poppins } from "@/app/admin/police";
import { Coquille } from "@/components/clone/coquille";
import { pret } from "@/lib/base";
import { aUnePlaceEnCours } from "@/lib/clone";
import { gardeClone } from "@/lib/clone-garde";
import { ENTETE_CONVERSATION } from "@/lib/clone-premiers-pas";
import { espaceDuCompte } from "@/lib/deux-espaces";
import { ADRESSE_PLACE, placeDuTitulaire, termineDe } from "@/lib/clone-paiement";
import { etatDuClone, paiementDuClone, profilDuClone } from "@/lib/clone-profil";
import { OublierOffreVoulue } from "../inscription/offre-voulue";

// La coquille du logiciel du titulaire (toile « Logiciel du clone », lot 5 de l'audit) : la barre à gauche (en bas sur un
// téléphone), l'écran à droite, aux couleurs de la toile (.logiciel-clone dans globals.css). Elle vérifie le titulaire pour
// dessiner la barre ; chaque page le revérifie elle-même (une mise en page ne se rejoue pas à la navigation). L'inscription et
// la première protection, hors de ce groupe, gardent la DA de l'entrée. Les Réglages (@reglages) s'ouvrent par-dessus l'écran.
export default async function CoquilleLogiciel({ children, reglages }: LayoutProps<"/clone">) {
  const e = await gardeClone();
  // La conversation (/clone, dite par le proxy) : l'onboarding pas fini, puis « Votre essai » (lot O6), passent avant, décidés
  // ici, avant la page, pour que rien du logiciel ne s'affiche avant eux ; la page le redit pour une navigation dans l'app. Le
  // profil, l'état et le paiement se lisent en même temps, chacun borné dans le temps.
  const conversation = (await headers()).get(ENTETE_CONVERSATION) === "1";
  const [profil, entreprise, cloneSeul, etat, paiement] = await Promise.all([
    profilDuClone(e.lien.titulaire),
    // L'espace de son entreprise, s'il en a un : le lien de la barre (lib/deux-espaces.ts). Une panne de sa lecture ne ferme
    // pas le logiciel : le lien manque, c'est tout.
    espaceDuCompte().catch(() => null),
    // Le nom de la suppression dans la recherche ; une panne laisse celui du compte.
    pret().then((b) => aUnePlaceEnCours(b, e.utilisateur)).catch(() => false),
    conversation ? etatDuClone(e.lien.titulaire) : null,
    conversation ? paiementDuClone(e.lien.titulaire) : null,
  ]);
  // La porte muette (l'onboarding inconnu) n'impose rien : le logiciel s'ouvre, la page dit la panne.
  const place = conversation ? placeDuTitulaire(termineDe(etat), paiement) : null;
  if (place && place !== "logiciel") redirect(ADRESSE_PLACE[place]);
  // La conversation atteinte, la place lue : l'offre venue du site a servi (ou n'avait rien à choisir), elle part de ce
  // navigateur. Un autre écran du logiciel ouvert pendant l'onboarding, ou la porte muette, la gardent pour l'écran 8.
  return (
    <>
      {place === "logiciel" && <OublierOffreVoulue />}
      <Coquille key={e.utilisateur} prenom={e.prenom} utilisateur={e.utilisateur} profil={profil} police={poppins.variable} reglages={reglages} entreprise={entreprise} cloneSeul={cloneSeul}>
        {children}
      </Coquille>
    </>
  );
}

// Propre à chaque titulaire : rendue à la demande, après la vérification de la session.
export const instant = false;
