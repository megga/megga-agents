"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cheminEspace, entreeActive, entreesEspace } from "@/lib/espace";
import { T } from "@/lib/textes";
import { Avatar } from "./avatar";
import { IconeEspace } from "./icones-espace";

// La barre de l'espace d'une entreprise (espace.css, .esp-barre) : son nom, les écrans livrés (lib/espace.ts), et en bas le nom
// du membre, qui mène à Mon compte, sans menu. Sous 760 px, les icônes seules.
export function RailEspace({ client, entreprise, nom, image, megga }: {
  client: string;
  entreprise: string;
  nom: string;
  image: string | null;
  /** Un membre de l'équipe de MEGGA, pas un compte du client. */
  megga: boolean;
}) {
  const chemin = usePathname();
  const compte = `${cheminEspace(client)}/compte`;
  const surCompte = chemin === compte || chemin.startsWith(compte + "/");
  return (
    <nav aria-label={T.espace} className="esp esp-barre">
      <div className="esp-barre-tete">
        <b className="esp-barre-titre">{entreprise}</b>
      </div>
      <div className="esp-entrees">
        {entreesEspace(client, megga).map((e) => (
          <Link key={e.ecran} href={e.href} aria-current={entreeActive(chemin, e.ecran, e.href) ? "page" : undefined} className="esp-entree">
            <IconeEspace nom={e.ecran} taille={20} />
            <span>{e.texte}</span>
          </Link>
        ))}
      </div>
      <div className="esp-compte">
        <Link href={compte} aria-current={surCompte ? "page" : undefined} className="esp-compte-lien">
          <Avatar nom={nom} image={image} taille={34} rayon={11} habit="esp-initiale" />
          <b className="esp-compte-nom">{nom}</b> <span className="sr-only">{T.monCompte}</span>
          <IconeEspace nom="droite" taille={16} />
        </Link>
      </div>
    </nav>
  );
}
