import { redirect } from "next/navigation";
import { EntreeClone } from "@/components/clone/entree";
import { TS } from "@/lib/admin/textes-securite";
import { facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { aUnePlaceEnCours, cloneDe, facteurExige } from "@/lib/clone";
import { etapeClone } from "@/lib/clone-garde";
import { paiementDuClone } from "@/lib/clone-profil";
import { espaceDuCompte } from "@/lib/deux-espaces";
import type { Base } from "@/lib/donnees/base";
import { aUnMotDePasse } from "@/lib/fournisseurs";
import { TC } from "@/lib/textes-clone";
import { CodesDeLaCle } from "./codes";
import { ConfirmerIdentite, SortiesDuClone } from "./obligatoire";
import { PremiereFois } from "./premiere-fois";

// Juste après l'inscription, sans clé ni code : la carte les propose, la clé d'abord ; facultatives, on peut passer (décision
// de Julien du 22.11.2026). Un compte qui en a déjà une va à Sécurité. ?parrainage=ignore : l'inscription avait un code de
// parrainage que la porte n'a pas reconnu (docs/parrainage.md) ; la carte le dit en un mot.
// Pour un clone ouvert depuis le compte d'une entreprise, l'étape est obligatoire (décision de Julien du 22.12.2026,
// lib/clone-facteur.ts) : pas de « Passer » ; sous la carte, l'espace de l'entreprise et la suppression du clone. Un tel compte
// qui a déjà une clé ou l'application la donne ici quand sa session ne l'a pas fait ; donnée, il va à son clone. Une clé
// sans l'application reçoit ici ses codes de secours, une fois (lib/clone-secours.ts).

/** Ce que dit la confirmation de la suppression : l'abonnement en cours, et si le clone part seul. */
async function suppressionDe(b: Base, utilisateur: string) {
  const lien = await cloneDe(b, utilisateur);
  const [p, cloneSeul] = await Promise.all([lien ? paiementDuClone(lien.titulaire) : null, aUnePlaceEnCours(b, utilisateur)]);
  return { abonnement: p ? { etat: p.etat, offre: p.offre } : null, cloneSeul };
}

export default async function PagePremiereFois({ searchParams }: PageProps<"/clone/securite/premiere">) {
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  const b = await pret();
  const facteurs = await facteursDe(b, e.utilisateur);
  const obligatoire = e.etape === "a-proteger";
  if (facteurs.cle || facteurs.code) {
    // Un clone d'entreprise dont la session vient de donner le facteur (ou rouvert, le facteur déjà donné) : le clone, qui mène à
    // l'onboarding tant qu'il n'est pas fini.
    if (e.etape !== "a-proteger") redirect((await facteurExige(b, e.utilisateur)) ? "/clone" : "/clone/securite");
    if (e.manque === "codes")
      return (
        <EntreeClone scene="securite" bas={<SortiesDuClone espace={await espaceDuCompte().catch(() => null)} supprimer={null} />}>
          <CodesDeLaCle facteurs={facteurs} />
        </EntreeClone>
      );
    return (
      <EntreeClone scene="securite" titre={TS.preuveTitre} titreCentre bas={<SortiesDuClone espace={await espaceDuCompte().catch(() => null)} supprimer={null} />}>
        <ConfirmerIdentite facteurs={facteurs} />
      </EntreeClone>
    );
  }
  const [espace, supprimer] = obligatoire ? await Promise.all([espaceDuCompte().catch(() => null), suppressionDe(b, e.utilisateur)]) : [null, null];
  const ignore = (await searchParams).parrainage === "ignore";
  return (
    // Le titre est rendu par PremiereFois : il change avec le temps de la mise en place (la toile, E ter).
    <EntreeClone scene="securite" bas={supprimer && <SortiesDuClone espace={espace} supprimer={supprimer} />}>
      <PremiereFois
        obligatoire={obligatoire}
        motDePasse={await aUnMotDePasse(b, e.utilisateur)}
        note={
          ignore && (
            <p role="status" className="m-0 mb-4 text-[13.5px] font-semibold text-muted-ink">
              {TC.parrainageIgnore}
            </p>
          )
        }
      />
    </EntreeClone>
  );
}

export const instant = false;
