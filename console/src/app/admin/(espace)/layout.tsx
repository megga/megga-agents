import { cookies } from "next/headers";
import { poppins } from "@/app/admin/police";
import { FenetresDossiers } from "@/components/admin/gestes-dossier";
import { ActiverDossiers, RailDossiers } from "@/components/admin/rail-dossiers";
import { initiale } from "@/components/console/avatar";
import { peut, sectionsRail, voitReglesAlertes } from "@/lib/admin/acces";
import { gardePage } from "@/lib/admin/garde";
import { COOKIE_RAIL } from "@/lib/admin/sections";

// La coquille de l'admin (toile Console MEGGA, 06.12.2026) : la barre à gauche (rail-dossiers.tsx), la page à droite, sur le
// fond de la page, aux couleurs de la toile (.dossiers dans globals.css, les pièces ko- dans admin.css). Sous 700 de large (le
// cadre, @container), la barre passe en haut. Elle vérifie le membre pour dessiner la barre ; chaque page le revérifie elle-même
// avec son droit (une mise en page ne se rejoue pas à la navigation). La barre repliée est gardée dans un cookie, lu ici : elle
// s'affiche d'emblée comme on l'a laissée. Rien d'autre n'est lu pour la coquille (ni photo ni atelier) : elle part tout de suite.
// Une page qui prend toute la place (liste et dossier, tableau) le dit par sa marque (MarquePagePleine, retirée d'une page
// quittée que la console garde cachée) : la colonne centrée s'efface ; les pages pas encore migrées gardent la colonne.
// Ses fenêtres partagées (questions, confirmations, secrets) prennent le style de la toile (FenetresDossiers).
// Aucune attente montrée, ni ici ni en loading.tsx : une fois peinte, React retient la page derrière elle au moins 300 ms
// (à l'ouverture comme à un clic), quand le serveur répond en 10 à 20 ms et le trajet en 100 (mesure du 06.12.2026). À un
// clic, la page affichée reste jusqu'à la suivante, l'entrée de la barre allumée tout de suite ; à l'ouverture, la page vient
// d'un seul coup, sans saut. Les lectures de l'atelier des sections sont relancées par gardePage (garde.ts), à l'ouverture
// comme à chaque clic.
export default async function CoquilleAdmin({ children }: LayoutProps<"/admin">) {
  const a = await gardePage(); // un client d'une seule entreprise : renvoyé à son espace (gardePage), avant la barre
  const entrees = sectionsRail(a);
  const replie = (await cookies()).get(COOKIE_RAIL)?.value === "replie";
  const nom = a.nom.trim() || a.courriel.split("@")[0];
  return (
    <div className={`dossiers ${poppins.variable} @container h-dvh bg-bg text-ink`}>
      <div className="ko-coquille">
        <ActiverDossiers classes={poppins.variable} />
        <RailDossiers entrees={entrees} prenom={nom.split(/\s+/)[0]} initiale={initiale(nom)} replie={replie} alertes={voitReglesAlertes(a)} clones={peut(a, "clones.voir")} />
        <main className="ko-page has-[[data-page-pleine]]:overflow-hidden">
          <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-5 px-8 pt-7 pb-14 @max-[700px]:px-4 @max-[700px]:pt-5 has-[[data-page-pleine]]:min-h-0 has-[[data-page-pleine]]:max-w-none has-[[data-page-pleine]]:flex-1 has-[[data-page-pleine]]:p-0">
            <FenetresDossiers>
              {children}
            </FenetresDossiers>
          </div>
        </main>
      </div>
    </div>
  );
}

// Propre à chaque membre : rendue à la demande, après la vérification de la session.
export const instant = false;
