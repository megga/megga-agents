import { headers } from "next/headers";
import { facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { aUnePlaceEnCours, cloneDe } from "@/lib/clone";
import { etapeClone } from "@/lib/clone-garde";
import { ENTETE_ECRAN } from "@/lib/clone-premiers-pas";
import { paiementDuClone } from "@/lib/clone-profil";
import { espaceDuCompte } from "@/lib/deux-espaces";
import type { Base } from "@/lib/donnees/base";
import { aUnMotDePasse } from "@/lib/fournisseurs";
import { EtapeSecurite } from "./etape";

// L'étape de sécurité, juste après l'inscription : facultative (décision de Julien du 22.11.2026), sauf pour un clone ouvert
// depuis le compte d'une entreprise (décision du 22.12.2026, lib/clone-facteur.ts), où l'espace de l'entreprise reste ouvert et
// la suppression du clone à portée tant que le compte n'a pas de facteur. Chaque temps a son adresse (page.tsx) et
// l'écran vit dans cette mise en page, qui reste d'un temps à l'autre : ses champs survivent au bouton Précédent. Un compte qui
// n'a rien à faire ici va plus loin (la page le mène).

/** Ce que dit la confirmation de la suppression : l'abonnement en cours, et si le clone part seul. */
async function suppressionDe(b: Base, utilisateur: string) {
  const lien = await cloneDe(b, utilisateur);
  const [p, cloneSeul] = await Promise.all([lien ? paiementDuClone(lien.titulaire) : null, aUnePlaceEnCours(b, utilisateur)]);
  return { abonnement: p ? { etat: p.etat, offre: p.offre } : null, cloneSeul };
}

export default async function EtapeSecuriteMiseEnPage({ children }: LayoutProps<"/clone/securite/premiere">) {
  const e = await etapeClone();
  if (e.etape === "sans-session" || e.etape === "sans-clone") return children;
  const b = await pret();
  const facteurs = await facteursDe(b, e.utilisateur);
  const obligatoire = e.etape === "a-proteger";
  if (!obligatoire && (facteurs.cle || facteurs.code)) return children;
  const manque = obligatoire ? e.manque : "facteur";
  const [motDePasse, espace, supprimer] = await Promise.all([
    aUnMotDePasse(b, e.utilisateur),
    obligatoire ? espaceDuCompte().catch(() => null) : null,
    obligatoire && manque === "facteur" ? suppressionDe(b, e.utilisateur) : null,
  ]);
  return (
    <>
      {children}
      <EtapeSecurite key={e.utilisateur} utilisateur={e.utilisateur} obligatoire={obligatoire} manque={manque} facteurs={facteurs} motDePasse={motDePasse} espace={espace} supprimer={supprimer} adresse={(await headers()).get(ENTETE_ECRAN)} />
    </>
  );
}

// Propre à chaque visiteur : rendue à la demande, après la vérification de la session.
export const instant = false;
