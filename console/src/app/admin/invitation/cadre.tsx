import { CadreEquipe, TITRE_EQUIPE } from "@/components/admin/cadre-equipe";
import { Tete } from "@/components/console/tete";
import { TA } from "@/lib/admin/textes";

/**
 * Le cadre de la page d'une invitation, avec son titre. equipe : la DA de la console, pour un membre de MEGGA (son lien est sur
 * l'admin) ; sinon celle de l'espace client, pour un client (son lien est sur app.megga.ai).
 */
export function CadreInvitation({ equipe, children }: { equipe: boolean; children: React.ReactNode }) {
  if (equipe)
    return (
      <CadreEquipe>
        <h1 className={TITRE_EQUIPE}>{TA.invitationTitre}</h1>
        {children}
      </CadreEquipe>
    );
  return (
    <main className="flex min-h-dvh items-center justify-center bg-side px-4 py-10">
      <div className="trait w-full max-w-[400px] rounded-[28px] bg-bg px-7 pt-6 pb-7 shadow-doux">
        <Tete couleur={0} yeux={0} className="flotte mx-auto w-[120px]" />
        <h1 className="mt-3 mb-2 text-center text-[24px] font-extrabold tracking-[-0.02em]">{TA.invitationTitre}</h1>
        {children}
      </div>
    </main>
  );
}
