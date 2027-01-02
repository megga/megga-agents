import { ExternalLink } from "lucide-react";
import { ContacterSupport } from "@/components/clone/contacter-support";
import { BOUTON_LIGNE, LigneEspace } from "@/components/console/ligne";
import { gardeEspace } from "@/lib/accueil";
import { contactSecurite } from "@/lib/courriel";
import { LIENS_LEGAUX } from "@/lib/liens-legaux";
import { supportBranche } from "@/lib/support-en-ligne";
import { T } from "@/lib/textes";

// L'aide de l'espace du client, ouverte par le menu du compte : le support en ligne, comme dans l'Aide d'un clone, ou l'adresse
// de MEGGA (CONTACT_SECURITE) tant qu'il n'est pas branché et pour l'équipe de MEGGA ; ni l'un ni l'autre, la ligne ne paraît
// pas. Puis les textes légaux, qui vivent sur le site (lib/liens-legaux.ts).
export default async function AideEspace({ params }: PageProps<"/accueil/[client]/aide">) {
  const { client } = await params;
  const a = await gardeEspace(client);
  const contact = contactSecurite();
  const enLigne = a.externe && supportBranche();
  const legaux = [[T.conditionsUtilisation, LIENS_LEGAUX.conditions], [T.politiqueConfidentialite, LIENS_LEGAUX.confidentialite]] as const;
  return (
    <>
      <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{T.aide}</h1>
      {(contact || enLigne) && (
        <LigneEspace nom={T.contacterSupport} sous={!enLigne && <span className="select-all">{contact}</span>}>
          <ContacterSupport
            contact={contact}
            enLigne={enLigne}
            de={{ compte: a.utilisateur, route: `/api/accueil/${encodeURIComponent(client)}/support` }}
            className={`${BOUTON_LIGNE} aria-disabled:bg-eteint-fond aria-disabled:text-eteint-texte`}
            nom={`${T.ecrire}, ${T.contacterSupport}`}
          >
            {T.ecrire}
          </ContacterSupport>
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
