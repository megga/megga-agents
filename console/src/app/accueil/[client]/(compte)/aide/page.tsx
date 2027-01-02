import { IconeEspace } from "@/components/console/icones-espace";
import { SupportEspace } from "@/components/console/support-espace";
import { gardeEspace } from "@/lib/accueil";
import { contactSecurite } from "@/lib/courriel";
import { LIENS_LEGAUX } from "@/lib/liens-legaux";
import { supportBranche } from "@/lib/support-en-ligne";
import { T } from "@/lib/textes";

// L'aide de l'espace du client, en bas de la barre : le support en ligne, comme dans l'Aide d'un clone, ou l'adresse de MEGGA
// (CONTACT_SECURITE) tant qu'il n'est pas branché et pour l'équipe de MEGGA ; ni l'un ni l'autre, pas de bouton. Puis les
// textes légaux, qui vivent sur le site (lib/liens-legaux.ts).
export default async function AideEspace({ params }: PageProps<"/accueil/[client]/aide">) {
  const { client } = await params;
  const a = await gardeEspace(client);
  const [politique, ...suite] = T.politiqueConfidentialite.split(" ");
  const legaux = [
    [T.conditionsUtilisation, LIENS_LEGAUX.conditions, T.conditionsUtilisation],
    // Coupée, elle l'est après « Politique ».
    [T.politiqueConfidentialite, LIENS_LEGAUX.confidentialite, <span key="politique">{politique} <span className="esp-lie">{suite.join(" ")}</span></span>],
  ] as const;
  return (
    <>
      <SupportEspace
        titre={T.aide}
        contact={contactSecurite()}
        enLigne={a.externe && supportBranche()}
        de={{ compte: a.utilisateur, route: `/api/accueil/${encodeURIComponent(client)}/support` }}
      />
      <div className="esp-carte">
        {legaux.map(([nom, href, texte]) => (
          <div key={href} className="esp-ligne">
            <span className="esp-txt">{texte}</span>
            <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${T.lire}, ${nom}`} className="esp-petit">
              {T.lire}
              <IconeEspace nom="externe" taille={14} />
            </a>
          </div>
        ))}
      </div>
    </>
  );
}

export const instant = false;
