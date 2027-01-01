"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { useNote } from "@/components/admin/note";
import type { ChampErreur } from "@/lib/admin/champs";
import { TA } from "@/lib/admin/textes";
import { TAG } from "@/lib/admin/textes-argent";
import type { ReglageDepassement } from "@/lib/depassement";

// Le paiement à l'usage des entreprises (atelier/depassement.py) : la marge sur le coût des modèles de Google, et ce que
// vaut une unité de la devise des tarifs dans chaque devise vendue. Un taux ne s'invente pas : tant qu'il manque, l'option ne
// se propose pas aux entreprises de cette devise.

const DEVISES = ["CHF", "EUR", "USD"] as const;
const nombre = (s: string) => (s.trim() === "" ? undefined : Number(s.replace(",", ".")));

export function ReglerDepassement({ reglage, regler }: { reglage: ReglageDepassement; regler: boolean }) {
  const router = useRouter();
  const dire = useNote();
  const aSaisir = DEVISES.filter((d) => d !== reglage.devise_tarifs);
  // Les taux d'une autre devise des tarifs ne valent plus : ils se ressaisissent.
  const taux = reglage.devise_couts === reglage.devise_tarifs ? reglage.taux : {};
  const [marge, setMarge] = useState(reglage.marge == null ? "" : String(reglage.marge));
  const [saisis, setSaisis] = useState<Record<string, string>>(Object.fromEntries(aSaisir.map((d) => [d, taux[d] == null ? "" : String(taux[d])])));
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);
  const [envoi, setEnvoi] = useState(false);

  async function enregistrer() {
    setEnvoi(true);
    setRefus(null);
    try {
      await envoyer("/api/admin/depassement", "PUT", {
        marge: nombre(marge) ?? null,
        devise_couts: reglage.devise_tarifs,
        taux: Object.fromEntries(aSaisir.flatMap((d) => (nombre(saisis[d]) === undefined ? [] : [[d, nombre(saisis[d])]]))),
      });
      dire(TAG.depassementEnregistre);
      router.refresh();
    } catch (e) {
      setRefus(refusDe(e));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="ag-hero" aria-label={TAG.depassement}>
      <div className="ag-ht">
        <h2>{TAG.depassement}</h2>
        {regler && (
          <div className="ag-act">
            <button type="button" className="ko-btn" disabled={envoi} onClick={() => void enregistrer()}>{TA.enregistrer}</button>
          </div>
        )}
      </div>
      <span className="ag-lib">{TAG.depassementAide}</span>
      <div className="ag-kp">
        <div className="ag-k">
          <span className="lib">{TAG.depassementMarge}</span>
          {regler ? <input className="ag-saisie-note" inputMode="decimal" aria-label={TAG.depassementMarge} value={marge} onChange={(e) => setMarge(e.target.value)} /> : <b>{reglage.marge ?? TA.inconnu}</b>}
        </div>
        {aSaisir.map((d) => (
          <div key={d} className="ag-k">
            <span className="lib">{TAG.unDeviseVaut(reglage.devise_tarifs, d)}</span>
            {regler ? (
              <input className="ag-saisie-note" inputMode="decimal" aria-label={TAG.unDeviseVaut(reglage.devise_tarifs, d)} value={saisis[d]} onChange={(e) => setSaisis((x) => ({ ...x, [d]: e.target.value }))} />
            ) : (
              <b>{taux[d] ?? TA.inconnu}</b>
            )}
          </div>
        ))}
      </div>
      <ErreursChamps erreur={refus?.erreur ?? null} champs={refus?.champs} />
    </section>
  );
}
