import { Panne } from "@/components/clone/etats";
import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { auClone } from "@/lib/clone";
import type { Brouillon } from "@/lib/clone-accueil";
import { type Carte, carte } from "@/lib/clone-validation";
import { gardeClone } from "@/lib/clone-garde";
import { cloneEnAttente } from "@/lib/clone-paiement";
import { borne, paiementDuClone } from "@/lib/clone-profil";
import { TC } from "@/lib/textes-clone";
import { EcranAValider } from "./ecran";

// La file « À valider » (lot C4.1) : ce que le clone a préparé et qui attend l'accord du titulaire, puis les brouillons du
// premier service (lot C3.4, Q12 de l'audit). Ses facteurs forts : la preuve d'identité qu'il peut donner quand un
// engagement l'attend (le plancher). Le clone qui attend (lot 3 de l'audit, 3.5 ; crédits épuisés, plafond, essai fini,
// pause) : rien ne part, « Valider » s'éteint (écarter reste possible).
export default async function PageAValider() {
  const e = await gardeClone();
  const facteurs = await facteursDe(await pret(), e.utilisateur);
  const [liste, brouillons, paiement] = await Promise.all([
    auClone<Carte[]>(e.lien.titulaire, "/a-valider")
      .then((l) => l.map(carte))
      .catch(() => null),
    auClone<Brouillon[]>(e.lien.titulaire, "/brouillons").catch(() => null),
    // L'abonnement, sans attendre plus d'une seconde et demie (la porte peut relire Stripe) : sans réponse, « Valider »
    // reste allumé, et la porte refuse au besoin (l'écran le dit et se relit).
    borne(1_500, () => paiementDuClone(e.lien.titulaire), null),
  ]);
  return (
    <>
      <EnTeteEcran titre={TC.aValider} />
      <CorpsEcran>{liste ? <EcranAValider initial={liste} brouillons={brouillons} facteurs={facteurs} cloneAttend={cloneEnAttente(paiement)} /> : <Panne />}</CorpsEcran>
    </>
  );
}

export const metadata = { title: TC.aValider };

export const instant = false;
