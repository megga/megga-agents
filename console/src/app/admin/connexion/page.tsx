import { redirect } from "next/navigation";
import { messageErreur } from "@/app/connexion/erreurs";
import { retourSur } from "@/app/connexion/retour";
import { CadreEquipe } from "@/components/admin/cadre-equipe";
import { codeMailAttendu, session } from "@/lib/auth";
import { erreurDuCode } from "@/lib/admin/entree";
import { entetes, surApp, versConsole } from "@/lib/hotes";
import { EntreeEquipe } from "./entree";

// L'entrée de l'équipe de MEGGA (Julien, 27.11.2026) : sur l'adresse de l'admin (console.megga.ai), dans la DA de la console,
// tout droit vers /admin, ou vers la page d'une invitation (?retour=/admin/invitation) : retourSur ne laisse passer qu'eux. Rien
// de l'admin sur l'espace client : l'adresse de l'admin. Ni Google, ni Microsoft, ni Apple : ils sont réservés aux clients
// (Julien, 29.11.2026). ?error= : une erreur de l'étape du code, dite par une phrase de T.
export default async function PageEntreeEquipe({ searchParams }: PageProps<"/admin/connexion">) {
  const p = await searchParams;
  const h = await entetes();
  if (surApp(h)) redirect(versConsole("/admin/connexion", h));
  const retour = retourSur(p.retour, "/admin");
  // Une session qui attend encore le code reçu par e-mail ne compte pas : on peut se reconnecter, avec un autre compte aussi.
  const s = await session();
  if (s && !codeMailAttendu(s)) redirect(retour);
  // ?error= vide : comme sans paramètre. Le refus de l'étape du code (code.tsx).
  const erreur = p.error === undefined || p.error === "" ? null : (erreurDuCode(p.error) ?? messageErreur(p.error));
  return (
    <CadreEquipe>
      {/* Une erreur nouvelle, une entrée neuve : Next pourrait sinon reprendre l'entrée quittée, avec son état. */}
      <EntreeEquipe key={typeof p.error === "string" ? p.error : ""} retour={retour} erreur={erreur} />
    </CadreEquipe>
  );
}

// Rendue à la demande, après la vérification de la session.
export const instant = false;
