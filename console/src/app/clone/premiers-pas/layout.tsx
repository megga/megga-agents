import { redirect } from "next/navigation";
import { PremiersPas } from "@/components/clone/premiers-pas/parcours";
import { auClone } from "@/lib/clone";
import { borne } from "@/lib/clone-profil";
import { etapeClone } from "@/lib/clone-garde";
import { lireConstruction } from "@/lib/clone-premiers-pas";
import { paiementDuClone, profilDeLaPorte } from "@/lib/clone-profil";
import { ADRESSE_PLACE, placeDuTitulaire, termineDe } from "@/lib/clone-paiement";
import { pret } from "@/lib/base";
import { neDUnFournisseur } from "@/lib/fournisseurs";

// L'onboarding du clone après l'inscription (onboarding K, pré-production du 20.12.2026) : après la première protection, avant
// le logiciel, hors de sa coquille. Chaque écran a son adresse (/clone/premiers-pas/metier…, la page [[...etape]]) ; le
// parcours (parcours.tsx) vit dans cette mise en page, qui reste d'un écran à l'autre (la page relue ne le refait pas). La
// porte dit où en est le clone : l'onboarding fini mène à « Votre essai » s'il y a à choisir (lot O6 : l'essai à la fin du
// parcours), au logiciel sinon ; une construction déjà partie reprend au portrait. L'offre venue du site reste gardée dans ce
// navigateur jusqu'à « Votre essai » (le logiciel l'oublie).
export default async function PremiersPasMiseEnPage({ children }: LayoutProps<"/clone/premiers-pas">) {
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  // La porte injoignable : les questions restent possibles (elles vivent dans le navigateur) ; l'écran 7 dira l'échec.
  // Bornée dans le temps, session de la porte comprise : l'entrée de tous les nouveaux comptes ne reste jamais blanche. Le
  // paiement est lu en même temps.
  const [p, a, fournisseur] = await Promise.all([
    paiementDuClone(e.lien.titulaire),
    borne(5_000, () => auClone<Record<string, unknown>>(e.lien.titulaire, "/accueil", undefined, process.env, 5_000), null),
    // La liste des étapes : celle de K (un compte né de Google, Microsoft ou Apple), ou celle du repli par e-mail.
    pret().then((b) => neDUnFournisseur(b, e.utilisateur)),
  ]);
  // L'onboarding pas fini reste ici ; fini, « Votre essai » ou le logiciel. La porte injoignable n'impose rien.
  const place = placeDuTitulaire(termineDe(a), p);
  if (place && place !== "premiers-pas") redirect(ADRESSE_PLACE[place]);
  const c = lireConstruction(a?.construction);
  // La construction partie : le clone de la porte, pour un navigateur qui n'a pas envoyé lui-même (un autre appareil, des
  // réponses effacées). Rien quand la porte ne le dit pas.
  const profil = c ? await profilDeLaPorte(e.lien.titulaire) : null;
  // Une clé par compte : un écran gardé caché par Next ne passe jamais d'un compte à l'autre.
  return (
    <>
      {children}
      <PremiersPas key={e.utilisateur} prenom={e.prenom} utilisateur={e.utilisateur} construction={c ? (c.finie ? "pret" : "portrait") : null} profil={profil} repli={!fournisseur} />
    </>
  );
}

// Propre à chaque titulaire : rendue à la demande, après la vérification de la session.
export const instant = false;
