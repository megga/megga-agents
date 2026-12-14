import { redirect } from "next/navigation";
import { PremiersPas } from "@/components/clone/premiers-pas/parcours";
import { auClone } from "@/lib/clone";
import { borne } from "@/lib/clone-profil";
import { etapeClone } from "@/lib/clone-garde";
import { lireConstruction } from "@/lib/clone-premiers-pas";
import { paiementDuClone, profilDeLaPorte } from "@/lib/clone-profil";
import { doitChoisir } from "@/lib/clone-paiement";
import { OublierOffreVoulue } from "../inscription/offre-voulue";

// L'onboarding du clone (lot 6 de l'audit ; toile « Logiciel du clone », page Onboarding) : après l'inscription et la première
// protection, avant le logiciel, hors de sa coquille. Les questions se suivent dans cette page (parcours.tsx). La porte dit où
// en est le clone : l'onboarding fini mène au logiciel ; une construction déjà partie reprend à l'écran 7 (ou 8, finie).
export default async function PagePremiersPas() {
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  // La porte injoignable : les questions restent possibles (elles vivent dans le navigateur) ; l'écran 7 dira l'échec.
  // Bornée dans le temps, session de la porte comprise : l'entrée de tous les nouveaux comptes ne reste jamais blanche. Le
  // paiement est lu en même temps.
  const [p, a] = await Promise.all([
    paiementDuClone(e.lien.titulaire),
    borne(5_000, () => auClone<Record<string, unknown>>(e.lien.titulaire, "/accueil", undefined, process.env, 5_000), null),
  ]);
  // « Votre essai » d'abord (lot 3 de l'audit) : paiement ouvert, ni essai ni abonnement. La porte injoignable n'impose rien.
  if (doitChoisir(p)) redirect("/clone/essai");
  if (a?.termine === true) redirect("/clone");
  const c = lireConstruction(a?.construction);
  // La construction partie : le clone de la porte, pour un navigateur qui n'a pas envoyé lui-même (un autre appareil, des
  // réponses effacées). Rien quand la porte ne le dit pas.
  const profil = c ? await profilDeLaPorte(e.lien.titulaire) : null;
  // Une clé par compte : un écran gardé caché par Next ne passe jamais d'un compte à l'autre.
  return (
    <>
      <OublierOffreVoulue />
      <PremiersPas key={e.utilisateur} prenom={e.prenom} utilisateur={e.utilisateur} construction={c ? (c.finie ? "8" : "7") : null} profil={profil} />
    </>
  );
}

// Propre à chaque titulaire : rendue à la demande, après la vérification de la session.
export const instant = false;
