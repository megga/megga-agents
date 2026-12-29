import { Panne } from "@/components/clone/etats";
import { facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { auClone } from "@/lib/clone";
import type { Brouillon } from "@/lib/clone-accueil";
import { carte, type CarteLue } from "@/lib/clone-validation";
import { gardeClone } from "@/lib/clone-garde";
import { cloneEnAttente } from "@/lib/clone-paiement";
import { borne, etatDuClone, paiementDuClone } from "@/lib/clone-profil";
import { TC } from "@/lib/textes-clone";
import { EcranAValider } from "./ecran";
import { TITRE_A_VALIDER } from "./styles";

// La file « À valider » (lot C4.1) : ce que le clone a préparé et qui attend l'accord du titulaire, puis les brouillons du
// premier service (lot C3.4, Q12 de l'audit). Ses facteurs forts : la preuve d'identité qu'il peut donner quand un
// engagement l'attend (le plancher). Le clone qui attend (lot 3 de l'audit, 3.5 ; crédits épuisés, plafond, essai fini,
// pause) : rien ne part, « Valider » s'éteint (écarter reste possible). L'écran suit la planche de la toile (À valider) : la
// liste à gauche, le détail de la carte choisie à droite ; les comptes branchés disent le service d'un mail ou d'un événement.
export default async function PageAValider() {
  const e = await gardeClone();
  const facteurs = await facteursDe(await pret(), e.utilisateur);
  const [liste, brouillons, paiement, comptes] = await Promise.all([
    auClone<CarteLue[]>(e.lien.titulaire, "/a-valider")
      .then((l) => l.map(carte))
      .catch(() => null),
    auClone<Brouillon[]>(e.lien.titulaire, "/brouillons").catch(() => null),
    // L'abonnement, sans attendre plus d'une seconde et demie (la porte peut relire Stripe) : sans réponse, « Valider »
    // reste allumé, et la porte refuse au besoin (l'écran le dit et se relit).
    borne(1_500, () => paiementDuClone(e.lien.titulaire), null),
    // Les comptes branchés : le logo et le nom du service de chaque carte ; une panne les tait, la file reste.
    // Lus dans les 5 secondes, une fois par requête (etatDuClone).
    etatDuClone(e.lien.titulaire)
      .then((a) => (Array.isArray(a?.comptes) ? a.comptes.map((c) => c?.service).filter((x): x is string => typeof x === "string") : []))
      .catch((): string[] => []),
  ]);
  if (!liste)
    return (
      <div className="min-h-0 flex-1 overflow-y-auto p-8 @max-[700px]:px-4 @max-[700px]:pt-1 @max-[700px]:pb-4">
        <div className="mx-auto flex w-full max-w-[1160px] flex-col gap-4">
          <h1 className={TITRE_A_VALIDER}>{TC.aValider}</h1>
          <Panne />
        </div>
      </div>
    );
  return <EcranAValider initial={liste} brouillons={brouillons} facteurs={facteurs} cloneAttend={cloneEnAttente(paiement)} comptes={comptes} />;
}

export const metadata = { title: TC.aValider };

export const instant = false;
