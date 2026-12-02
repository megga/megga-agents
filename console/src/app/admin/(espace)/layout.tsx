import { after } from "next/server";
import { Suspense } from "react";
import { poppins } from "@/app/admin/police";
import { AttentePage } from "@/components/admin/attente";
import { FenetresDossiers } from "@/components/admin/gestes-dossier";
import { ActiverDossiers, RailDossiers, SousPages } from "@/components/admin/rail-dossiers";
import { sectionsRail } from "@/lib/admin/acces";
import { gardePage } from "@/lib/admin/garde";
import { entetes } from "@/lib/hotes";
import { imageDe } from "@/lib/admin/photo";
import { prechauffer } from "@/lib/admin/prechauffage";
import { pret } from "@/lib/base";

// La coquille de l'admin, modèle Dossiers (toile Console MEGGA, 27.11.2026) : le rail à gauche, la page à droite, aux couleurs
// du logiciel du clone (.dossiers dans globals.css). Sous 700 de large (le cadre, @container), le rail passe en bas. Elle vérifie le membre pour
// dessiner le rail ; chaque page le revérifie elle-même avec son droit (une mise en page ne se rejoue pas à la navigation).
// Une page qui prend toute la place (la liste et le dossier des clients) le dit par sa marque (MarquePagePleine, retirée d'une
// page quittée que la console garde cachée) : la colonne centrée s'efface.
// Ses fenêtres partagées (questions, confirmations, secrets) prennent le style de la toile (FenetresDossiers, lot D6).
// À l'ouverture, la coquille part tout de suite, la forme de la page à sa place (AttentePage) jusqu'à ce que la page arrive.
// Cette attente est ici, dans la coquille qui reste en place, et non dans un loading.tsx : à un clic, React garde la page
// affichée jusqu'à la suivante au lieu de remontrer l'attente (qu'il retiendrait alors au moins 300 ms). Une fois la réponse
// partie, les lectures de l'atelier que ses sections feront sont lancées (prechauffer), pour les clics suivants ; à une
// ouverture seulement (sans l'en-tête RSC), pas à chaque router.refresh qui suit une écriture.
export default async function CoquilleAdmin({ children }: LayoutProps<"/admin">) {
  const a = await gardePage(); // un client d'une seule entreprise : renvoyé à son espace (gardePage), avant le rail
  const entrees = sectionsRail(a);
  if (!(await entetes()).get("rsc")) after(() => prechauffer(a));
  return (
    <div className={`dossiers ${poppins.variable} @container h-dvh bg-bg text-ink`}>
      <div className="relative flex h-full @max-[700px]:flex-col-reverse">
        <ActiverDossiers classes={poppins.variable} />
        <RailDossiers entrees={entrees} nom={a.nom || a.courriel} image={await imageDe(await pret(), a.utilisateur)} />
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto has-[[data-page-pleine]]:overflow-hidden">
          <SousPages entrees={entrees} />
          <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-5 px-8 pt-7 pb-14 @max-[700px]:px-4 @max-[700px]:pt-5 has-[[data-page-pleine]]:min-h-0 has-[[data-page-pleine]]:max-w-none has-[[data-page-pleine]]:flex-1 has-[[data-page-pleine]]:p-0">
            <FenetresDossiers>
              <Suspense fallback={<AttentePage />}>{children}</Suspense>
            </FenetresDossiers>
          </div>
        </main>
      </div>
    </div>
  );
}

// Propre à chaque membre : rendue à la demande, après la vérification de la session.
export const instant = false;
