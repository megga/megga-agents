import { redirect } from "next/navigation";
import { EntreeClone } from "@/components/clone/entree";
import { facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { etapeClone } from "@/lib/clone-garde";
import { aUnMotDePasse } from "@/lib/fournisseurs";
import { TC } from "@/lib/textes-clone";
import { PremiereFois } from "./premiere-fois";

// Juste après l'inscription, sans clé ni code : la carte les propose, la clé d'abord ; facultatives, on peut passer (décision
// de Julien du 22.11.2026). Un compte qui en a déjà une va à Sécurité. ?parrainage=ignore : l'inscription avait un code de
// parrainage que la porte n'a pas reconnu (docs/parrainage.md) ; la carte le dit en un mot.
export default async function PagePremiereFois({ searchParams }: PageProps<"/clone/securite/premiere">) {
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  const b = await pret();
  const facteurs = await facteursDe(b, e.utilisateur);
  if (facteurs.cle || facteurs.code) redirect("/clone/securite");
  const ignore = (await searchParams).parrainage === "ignore";
  return (
    // Le titre est rendu par PremiereFois : il change avec le temps de la mise en place (la toile, E ter).
    <EntreeClone scene="securite">
      <PremiereFois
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
