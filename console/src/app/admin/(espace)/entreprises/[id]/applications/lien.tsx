"use client";

import { Menu } from "@base-ui/react/menu";
import { useState } from "react";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { Icone, IconeEntreprises } from "@/components/admin/icones";
import { useNote } from "@/components/admin/note";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";

// Les gestes sur une application d'une entreprise (toile, onglet Applications ; acces.gerer) : « Copier le lien de connexion »,
// le lien où le client connecte lui-même l'application (rien ne se connecte sans lui). Le lien est demandé à l'atelier, copié,
// et le toast dit « Copié » ; un refus se dit à côté.
export function GestesApplication({ id, outil, titre }: { id: string; outil: string; titre: string }) {
  const dire = useNote();
  const [erreur, setErreur] = useState<string | null>(null);
  async function copier() {
    setErreur(null);
    try {
      const r = await envoyer<{ lien: string }>(`/api/admin/clients/${encodeURIComponent(id)}/applications/${encodeURIComponent(outil)}/lien`, "POST", {});
      if (!r?.lien) return;
      await navigator.clipboard.writeText(r.lien);
      dire(TA.copie);
    } catch (e) {
      setErreur(refusDe(e).erreur);
    }
  }
  return (
    <>
      {erreur && <span role="alert" className="text-[13px] font-[500] text-rouge">{erreur}</span>}
      <Menu.Root>
        <Menu.Trigger className="ko-rond" aria-label={TE.gestesSur(titre)}>
          <Icone nom="plusDe" className="size-[18px]" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className="z-50 outline-none" align="end" sideOffset={6}>
            <Menu.Popup className="ko-menu">
              <Menu.Item className="ko-menu-geste" onClick={() => void copier()}>
                <IconeEntreprises nom="copier" className="size-[18px]" />
                {TE.copierLienConnexion}
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </>
  );
}
