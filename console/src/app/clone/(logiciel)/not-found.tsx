"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { VisageClone } from "@/components/clone/mascotte";
import { EtatReglages, useOuReglages } from "@/components/clone/reglages";
import { BOUTON } from "@/components/clone/styles";
import { T } from "@/lib/textes";

// Une page introuvable du logiciel (une section ou une page des Réglages qui n'existe pas, un notFound()) : sous la coquille
// qui reste en place, ou dans le bento des Réglages ; la mascotte, le titre et le retour à la conversation.
export default function Introuvable() {
  const chemin = usePathname();
  const ou = useOuReglages();
  const corps = (
    <div className="flex flex-col items-center gap-6 px-4 pt-[120px] pb-10 text-center @max-[700px]:pt-[72px]">
      <VisageClone place="milieu" className="flotte size-[96px]" />
      <h1 className="m-0 text-[28px] leading-[35px] font-medium tracking-[-0.84px] text-c-texte">{T.pageIntrouvable}</h1>
      <Link href="/clone" className={BOUTON}>
        {T.retourAccueil}
      </Link>
    </div>
  );
  return ou ? (
    <EtatReglages chemin={chemin} ou={ou}>
      {corps}
    </EtatReglages>
  ) : (
    corps
  );
}
