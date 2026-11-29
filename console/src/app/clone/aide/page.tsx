import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { pret } from "@/lib/base";
import { gardeClone } from "@/lib/clone-garde";
import { identifiantSupportDe } from "@/lib/clone-support";
import { contactSecurite } from "@/lib/courriel";
import { TC } from "@/lib/textes-clone";
import { EcranAide } from "./ecran";

// Aide (toile « Logiciel du clone », Réglages › Aide ; lot 4 de l'audit, B7) : écrire à MEGGA, à l'adresse de contact quand
// elle est posée (CONTACT_SECURITE, support@megga.ai), et l'identifiant de support à lui donner, que l'équipe cherche tel
// quel dans sa console. Les accès de support ouverts par le titulaire attendent le moteur : rien ne s'en montre encore.
export default async function PageAide() {
  const e = await gardeClone();
  const identifiant = await identifiantSupportDe(await pret(), e.utilisateur);
  return (
    <main className="flex h-dvh flex-col bg-side">
      <EnTeteEcran titre={TC.aide} />
      <CorpsEcran>
        <EcranAide identifiant={identifiant} contact={contactSecurite()} />
      </CorpsEcran>
    </main>
  );
}

export const instant = false;
