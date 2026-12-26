import { ExternalLink } from "lucide-react";
import { BOUTON_LIGNE, LigneEspace } from "@/components/console/ligne";
import { gardeEspace } from "@/lib/accueil";
import { contactSecurite } from "@/lib/courriel";
import { LIENS_LEGAUX } from "@/lib/liens-legaux";
import { T } from "@/lib/textes";

// L'aide de l'espace du client, ouverte par le menu du compte : l'adresse où écrire à MEGGA (CONTACT_SECURITE, posée au
// déploiement ; sans elle, la ligne ne paraît pas), et les textes légaux, qui vivent sur le site (lib/liens-legaux.ts).
export default async function AideEspace({ params }: PageProps<"/accueil/[client]/aide">) {
  const { client } = await params;
  await gardeEspace(client);
  const contact = contactSecurite();
  const legaux = [[T.conditionsUtilisation, LIENS_LEGAUX.conditions], [T.politiqueConfidentialite, LIENS_LEGAUX.confidentialite]] as const;
  return (
    <>
      <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{T.aide}</h1>
      {contact && (
        <LigneEspace nom={T.ecrireAMegga} sous={<span className="select-all">{contact}</span>}>
          <a href={`mailto:${contact}`} aria-label={T.ecrireAMegga} className={BOUTON_LIGNE}>{T.ecrire}</a>
        </LigneEspace>
      )}
      <div className="flex flex-col gap-2">
        {legaux.map(([nom, href]) => (
          <LigneEspace key={href} nom={nom}>
            <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${T.lire}, ${nom}`} className={BOUTON_LIGNE + " flex items-center gap-2"}>
              {T.lire}
              <ExternalLink aria-hidden className="size-4" />
            </a>
          </LigneEspace>
        ))}
      </div>
    </>
  );
}

export const instant = false;
