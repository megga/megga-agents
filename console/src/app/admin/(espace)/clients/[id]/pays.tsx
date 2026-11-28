"use client";

import { useDemande } from "@/components/admin/demande";
import { useGeste } from "@/components/admin/gestes-dossier";
import { Liste } from "@/components/admin/liste";
import { TA } from "@/lib/admin/textes";

// Le pays du client, sur sa ligne de l'onglet Accès (clients.creer ; toile, C-Clients : « Changer » et sa flèche fine, puis
// notre liste dessinée, qui défile). Chaque choix se confirme avant de partir. La liste et ses noms viennent du serveur : le
// navigateur ne les recalcule pas (son Intl pourrait nommer un pays autrement).
export function ChoixPays({ id, pays, liste }: { id: string; pays: string | null; liste: readonly { code: string; nom: string }[] }) {
  const { erreur, faire } = useGeste();
  const { demander, fenetre } = useDemande();
  const choix = [{ valeur: null, nom: TA.aucunPays }, ...liste.map((p) => ({ valeur: p.code, nom: p.nom }))];
  return (
    <div className="flex flex-col items-end gap-1">
      <Liste
        changer
        nom={TA.choisirPays}
        valeur={pays}
        choix={choix}
        onChoix={(code) =>
          demander(TA.paysQuestion(liste.find((p) => p.code === code)?.nom ?? null), code ? TA.enregistrer : TA.retirer, () => {
            void faire(`/api/admin/clients/${encodeURIComponent(id)}/pays`, "PUT", { pays: code });
          })
        }
      />
      {erreur && <p role="alert" className="m-0 text-[13px] font-[500] text-rouge">{erreur}</p>}
      {fenetre}
    </div>
  );
}
