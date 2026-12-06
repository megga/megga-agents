"use client";

import { useState } from "react";
import { useGeste } from "@/components/admin/gestes-dossier";
import { useNote } from "@/components/admin/note";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";
import { Drapeau, ListePays, type PaysVu } from "../choix-pays";

// Le pays de l'entreprise, en puce dans l'en-tête de son dossier (toile, .ken-puce ; clients.creer) : la puce ouvre la liste
// dessinée des pays, à chercher. Un simple choix : il part sans question, le toast le dit et garde « Annuler » 6 s, qui remet
// le pays d'avant. La liste et ses noms viennent du serveur : le navigateur ne les recalcule pas (son Intl pourrait nommer un
// pays autrement).
export function PucePays({ id, pays, liste }: { id: string; pays: string | null; liste: readonly PaysVu[] }) {
  const { erreur, faire } = useGeste();
  const dire = useNote();
  const [ouvert, setOuvert] = useState(false);
  const vu = liste.find((p) => p.code === pays) ?? null;
  const url = `/api/admin/clients/${encodeURIComponent(id)}/pays`;
  async function choisir(code: string) {
    setOuvert(false);
    if (code === pays) return;
    if (await faire(url, "PUT", { pays: code })) dire(TE.paysEnregistre, () => void faire(url, "PUT", { pays }));
  }
  return (
    <span className="ko-plus">
      <button type="button" className="ken-puce" data-sans={vu ? undefined : ""} aria-label={TE.paysDuClient} aria-haspopup="listbox" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>
        {vu && <Drapeau src={vu.drap} />}
        {vu?.nom ?? TA.aucunPays}
      </button>
      {ouvert && (
        <>
          <button type="button" className="ko-fond" aria-label={TE.fermerListe} tabIndex={-1} onClick={() => setOuvert(false)} />
          <div className="ken-menu-pays" onKeyDown={(e) => e.key === "Escape" && setOuvert(false)}>
            <ListePays pays={liste} choisis={pays ? [pays] : []} etiquette={{ nom: TA.pays }} focus onChoix={(c) => void choisir(c)} />
          </div>
        </>
      )}
      {erreur && <span role="alert" className="ml-2 text-[13px] font-[500] text-rouge">{erreur}</span>}
    </span>
  );
}

/** Le pays en lecture, sans droit de le changer. */
export function PuceLue({ pays }: { pays: PaysVu | null }) {
  return (
    <span className="ken-puce" data-sans={pays ? undefined : ""}>
      {pays && <Drapeau src={pays.drap} />}
      {pays?.nom ?? TA.aucunPays}
    </span>
  );
}
