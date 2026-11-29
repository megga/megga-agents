import { poppins } from "@/app/admin/police";
import { FenetresDossiers } from "@/components/admin/gestes-dossier";
import { ActiverDossiers, RailDossiers, SousPages } from "@/components/admin/rail-dossiers";
import { sectionsRail } from "@/lib/admin/acces";
import { gardePage } from "@/lib/admin/garde";
import { imageDe } from "@/lib/admin/photo";
import { pret } from "@/lib/base";

// La coquille de l'admin, modèle Dossiers (toile Console MEGGA, 27.11.2026) : le rail à gauche, la page à droite, aux couleurs
// du logiciel du clone (.dossiers dans globals.css). Sous 700 de large (le cadre, @container), le rail passe en bas. Elle vérifie le membre pour
// dessiner le rail ; chaque page le revérifie elle-même avec son droit (une mise en page ne se rejoue pas à la navigation).
// Une page qui prend toute la place (la liste et le dossier des clients) le dit par sa marque (MarquePagePleine, retirée d'une
// page quittée que la console garde cachée) : la colonne centrée s'efface.
// Ses fenêtres partagées (questions, confirmations, secrets) prennent le style de la toile (FenetresDossiers, lot D6).
export default async function CoquilleAdmin({ children }: LayoutProps<"/admin">) {
  const a = await gardePage(); // un client d'une seule entreprise : renvoyé à son espace (gardePage), avant le rail
  const entrees = sectionsRail(a);
  return (
    <div className={`dossiers ${poppins.variable} @container h-dvh bg-bg text-ink`}>
      <div className="relative flex h-full @max-[700px]:flex-col-reverse">
        <ActiverDossiers classes={poppins.variable} />
        <RailDossiers entrees={entrees} nom={a.nom || a.courriel} image={await imageDe(await pret(), a.utilisateur)} />
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto has-[[data-page-pleine]]:overflow-hidden">
          <SousPages entrees={entrees} />
          <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-5 px-8 pt-7 pb-14 @max-[700px]:px-4 @max-[700px]:pt-5 has-[[data-page-pleine]]:min-h-0 has-[[data-page-pleine]]:max-w-none has-[[data-page-pleine]]:flex-1 has-[[data-page-pleine]]:p-0">
            <FenetresDossiers>{children}</FenetresDossiers>
          </div>
        </main>
      </div>
    </div>
  );
}

// Propre à chaque membre : rendue à la demande, après la vérification de la session.
export const instant = false;
