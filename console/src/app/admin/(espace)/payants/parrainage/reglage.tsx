"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps, Fait } from "@/components/admin/erreurs";
import { cadre, champ, etiquette, titreBloc } from "@/components/admin/formulaire";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ChampErreur } from "@/lib/admin/champs";
import { TA } from "@/lib/admin/textes";
import { TP } from "@/lib/admin/textes-parrainage";
import { reglageDe, type ReglageParrainage } from "@/lib/parrainage";

// Le réglage du parrainage des entreprises (tarifs.regler, périmètre complet) : ouvert ou fermé, les conversations de chacun,
// le plafond annuel. L'envoi se confirme ; l'atelier le valide, champ par champ.

type Nombres = Exclude<keyof ReglageParrainage, "actif">;
const CHAMPS: { cle: Nombres; titre: string }[] = [
  { cle: "conversations_parrain", titre: TP.conversationsParrain },
  { cle: "conversations_filleul", titre: TP.conversationsFilleul },
  { cle: "plafond_annuel", titre: TP.plafondAnnuel },
];

export function FormReglage({ reglage }: { reglage: ReglageParrainage }) {
  const router = useRouter();
  const { avant, fenetre } = useDemande();
  const [actif, setActif] = useState(reglage.actif);
  const [nombres, setNombres] = useState<Record<Nombres, string>>(() => ({
    conversations_parrain: String(reglage.conversations_parrain),
    conversations_filleul: String(reglage.conversations_filleul),
    plafond_annuel: String(reglage.plafond_annuel),
  }));
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);
  const [fait, setFait] = useState(false);

  async function enregistrer() {
    setRefus(null);
    setFait(false);
    try {
      const corps = { actif, ...Object.fromEntries(CHAMPS.map((c) => [c.cle, Number(nombres[c.cle])])) };
      const garde = reglageDe(await envoyer(`/api/admin/parrainage`, "PUT", corps));
      setActif(garde.actif);
      setNombres({ conversations_parrain: String(garde.conversations_parrain), conversations_filleul: String(garde.conversations_filleul), plafond_annuel: String(garde.plafond_annuel) });
      setFait(true);
      router.refresh();
    } catch (e) {
      setRefus(refusDe(e));
    }
  }

  return (
    <section className={cadre}>
      <h2 className={titreBloc}>{TP.reglage}</h2>
      <form onSubmit={avant(TP.reglageQuestion, TA.enregistrer, enregistrer)} className="flex flex-col gap-3">
        <label className="flex items-center gap-2 text-[14px] font-semibold">
          <input type="checkbox" checked={actif} onChange={(e) => { setActif(e.target.checked); setFait(false); }} className="size-4 accent-marque" />
          {TP.actif}
        </label>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
          {CHAMPS.map((c) => (
            <div key={c.cle} className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor={`parrainage-${c.cle}`} className={etiquette}>{c.titre}</Label>
              <Input id={`parrainage-${c.cle}`} type="number" inputMode="numeric" min={0} step={1} required value={nombres[c.cle]}
                onChange={(e) => { setNombres({ ...nombres, [c.cle]: e.target.value }); setFait(false); }} className={champ} />
            </div>
          ))}
        </div>
        <ErreursChamps erreur={refus?.erreur ?? null} champs={refus?.champs} />
        <Fait texte={fait ? TP.reglageEnregistre : null} />
        <div>
          <button type="submit" className="rounded-full bg-marque px-4 py-2 text-[14px] font-bold text-on-marque">{TA.enregistrer}</button>
        </div>
      </form>
      {fenetre}
    </section>
  );
}
