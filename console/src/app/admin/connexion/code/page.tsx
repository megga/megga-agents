import { redirect } from "next/navigation";
import { retourSur } from "@/app/connexion/retour";
import { CadreEquipe } from "@/components/admin/cadre-equipe";
import { session } from "@/lib/auth";
import { entetes, surApp, versConsole } from "@/lib/hotes";
import { CodeEquipe } from "./code";

// La fin de la connexion d'un membre à double authentification (l'entrée de l'équipe) : le code de son application, ou un
// code de secours, puis /admin ou la page d'une invitation. Better Auth garde l'étape en cours dans un cookie signé : sans
// elle, la connexion est à refaire depuis l'entrée.
export default async function PageCodeEquipe({ searchParams }: PageProps<"/admin/connexion/code">) {
  const p = await searchParams;
  const h = await entetes();
  if (surApp(h)) redirect(versConsole("/admin/connexion", h));
  const retour = retourSur(p.retour, "/admin");
  if (await session()) redirect(retour);
  return (
    <CadreEquipe>
      <CodeEquipe retour={retour} />
    </CadreEquipe>
  );
}

// Rendue à la demande, après la vérification de la session.
export const instant = false;
