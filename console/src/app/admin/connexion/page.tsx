import { redirect } from "next/navigation";
import { messageErreur } from "@/app/connexion/erreurs";
import { retourSur } from "@/app/connexion/retour";
import { CadreEquipe } from "@/components/admin/cadre-equipe";
import { fournisseursActifs, session } from "@/lib/auth";
import { entetes, surApp, versConsole } from "@/lib/hotes";
import { EntreeEquipe } from "./entree";

// L'entrée de l'équipe de MEGGA (Julien, 27.11.2026) : sur l'adresse de l'admin (console.megga.ai), dans la DA de la console,
// tout droit vers /admin, ou vers la page d'une invitation (?retour=/admin/invitation) : retourSur ne laisse passer qu'eux. Rien
// de l'admin sur l'espace client : l'adresse de l'admin. ?error= : une erreur au retour de Google ou Microsoft, dite par une
// phrase de T.
export default async function PageEntreeEquipe({ searchParams }: PageProps<"/admin/connexion">) {
  const p = await searchParams;
  const h = await entetes();
  if (surApp(h)) redirect(versConsole("/admin/connexion", h));
  const retour = retourSur(p.retour, "/admin");
  if (await session()) redirect(retour);
  const erreur = p.error === undefined || p.error === "" ? null : messageErreur(p.error); // ?error= vide : comme sans paramètre
  return (
    <CadreEquipe>
      <EntreeEquipe fournisseurs={fournisseursActifs()} retour={retour} erreur={erreur} />
    </CadreEquipe>
  );
}

// Rendue à la demande, après la vérification de la session.
export const instant = false;
