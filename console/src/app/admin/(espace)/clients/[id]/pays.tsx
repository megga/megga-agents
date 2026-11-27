"use client";

import { useDemande } from "@/components/admin/demande";
import { Icone } from "@/components/admin/icones";
import { useGeste } from "@/components/admin/gestes-dossier";
import { TA } from "@/lib/admin/textes";

// Le pays du client, sur sa ligne de l'onglet Accès (clients.creer ; toile, C-Clients : « Changer » et sa flèche fine). Chaque
// choix se confirme avant de partir. La liste et ses noms viennent du serveur : le navigateur ne les recalcule pas (son Intl
// pourrait nommer un pays autrement). Pour l'instant la liste du système, posée invisible sur le bouton : la liste dessinée
// vient au lot D6, avec les autres.
export function ChoixPays({ id, pays, liste }: { id: string; pays: string | null; liste: readonly { code: string; nom: string }[] }) {
  const { erreur, faire } = useGeste();
  const { demander, fenetre } = useDemande();
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="relative flex-none">
        <select
          aria-label={TA.choisirPays}
          value={pays ?? ""}
          onChange={(e) => {
            const code = e.target.value || null;
            demander(TA.paysQuestion(liste.find((p) => p.code === code)?.nom ?? null), code ? TA.enregistrer : TA.retirer, () => {
              void faire(`/api/admin/clients/${encodeURIComponent(id)}/pays`, "PUT", { pays: code });
            });
          }}
          className="peer absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
        >
          <option value="">{TA.aucunPays}</option>
          {liste.map((p) => (
            <option key={p.code} value={p.code}>{p.nom}</option>
          ))}
        </select>
        <span aria-hidden className="pointer-events-none flex h-9 items-center gap-1.5 rounded-full bg-carte pr-2.5 pl-3.5 text-[13px] font-[500] text-ink peer-hover:bg-champ peer-focus-visible:outline-2 peer-focus-visible:outline-ink">
          {TA.changer}
          <Icone nom="droite" className="size-4 text-faint" />
        </span>
      </div>
      {erreur && <p role="alert" className="m-0 text-[13px] font-[500] text-rouge">{erreur}</p>}
      {fenetre}
    </div>
  );
}
