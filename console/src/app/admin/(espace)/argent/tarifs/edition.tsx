"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { useNote } from "@/components/admin/note";
import type { Tarifs } from "@/lib/admin/atelier";
import type { ChampErreur } from "@/lib/admin/champs";
import { TA } from "@/lib/admin/textes";
import { TAG } from "@/lib/admin/textes-argent";

// Les tarifs (toile Console MEGGA, Argent.dc.html, états Tarifs et Tarifs en modification) : la carte de tête (« Par million
// de jetons, en CHF », la voix et l'écoute), le tableau par poste (l'entrée, la sortie, le cache lu et écrit). Avec
// tarifs.regler, « Modifier » passe les valeurs en champs ; Annuler à gauche, Enregistrer à droite, derrière « Enregistrer
// les tarifs ? », puis le toast. L'atelier valide le tout (PUT /api/admin/tarifs) et dit ce qui ne va pas, champ par champ.
// L'atelier ne range pas ses modèles en postes (Raisonnement, Rapide…) : chaque ligne garde l'identifiant du modèle.

type Ligne = { modele: string; entree: string; sortie: string; cache_lecture: string; cache_ecriture: string };
type CleTarif = Exclude<keyof Ligne, "modele">;

const COLONNES: { cle: CleTarif; texte: string }[] = [
  { cle: "entree", texte: TAG.entree },
  { cle: "sortie", texte: TAG.sortie },
  { cle: "cache_lecture", texte: TAG.cacheLu },
  { cle: "cache_ecriture", texte: TAG.cacheEcrit },
];

const texte = (n: number | null | undefined) => (n == null ? "" : String(n));
const nombre = (s: string) => (s.trim() === "" ? undefined : Number(s.replace(",", ".")));
const lignesDe = (t: Tarifs): Ligne[] =>
  Object.entries(t.modeles).map(([modele, x]) => ({ modele, entree: texte(x.entree), sortie: texte(x.sortie), cache_lecture: texte(x.cache_lecture), cache_ecriture: texte(x.cache_ecriture) }));
const prix = (n: number | null, devise: string) => (n === null ? TA.sansTarifCourt : TA.montantEn(n, devise));

export function EcranTarifs({ tarifs, proposes, regler }: { tarifs: Tarifs; proposes: string[]; regler: boolean }) {
  const router = useRouter();
  const dire = useNote();
  const { demander, fenetre } = useDemande();
  const [edition, setEdition] = useState(false);
  const [lignes, setLignes] = useState<Ligne[]>(() => lignesDe(tarifs));
  const [voix, setVoix] = useState(texte(tarifs.voix_par_1000_caracteres));
  const [ecoute, setEcoute] = useState(texte(tarifs.par_vocal_entendu));
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const modifier = () => {
    setLignes(lignesDe(tarifs));
    setVoix(texte(tarifs.voix_par_1000_caracteres));
    setEcoute(texte(tarifs.par_vocal_entendu));
    setRefus(null);
    setEdition(true);
  };
  const changer = (i: number, cle: CleTarif, v: string) => setLignes((l) => l.map((x, j) => (j === i ? { ...x, [cle]: v } : x)));

  async function enregistrer() {
    setEnvoi(true);
    setRefus(null);
    try {
      await envoyer<Tarifs>("/api/admin/tarifs", "PUT", {
        devise: tarifs.devise,
        modeles: Object.fromEntries(lignes.map((l) => [l.modele, Object.fromEntries(COLONNES.map((c) => [c.cle, nombre(l[c.cle])]))])),
        voix_par_1000_caracteres: nombre(voix) ?? null,
        par_vocal_entendu: nombre(ecoute) ?? null,
      });
      setEdition(false);
      dire(TAG.tarifsEnregistres);
      router.refresh();
    } catch (e) {
      setRefus(refusDe(e));
    } finally {
      setEnvoi(false);
    }
  }

  const aAjouter = proposes.filter((m) => !lignes.some((l) => l.modele === m));
  const d = tarifs.devise;
  return (
    <>
      <section className="ag-hero" aria-label={TA.tarifs}>
        <div className="ag-ht">
          <h2>{TA.tarifs}</h2>
          {regler && (
            <div className="ag-act">
              {edition ? (
                <>
                  <button type="button" className="ko-lien" onClick={() => setEdition(false)}>{TA.annuler}</button>
                  <button type="button" className="ko-btn" disabled={envoi} onClick={() => demander(TA.confirmerTarifs, TA.enregistrer, () => void enregistrer())}>
                    {TA.enregistrer}
                  </button>
                </>
              ) : (
                <button type="button" className="ko-btn2" onClick={modifier}>{TAG.modifier}</button>
              )}
            </div>
          )}
        </div>
        <span className="ag-lib">{TAG.parMillionEn(d)}</span>
        <div className="ag-kp">
          <div className="ag-k">
            <span className="lib">{TAG.laVoix}</span>
            {edition ? <input className="ag-saisie-note" inputMode="decimal" aria-label={TAG.laVoix} value={voix} onChange={(e) => setVoix(e.target.value)} /> : <b>{prix(tarifs.voix_par_1000_caracteres, d)}</b>}
            <span className="lib">{TAG.pourMilleCaracteres}</span>
          </div>
          <div className="ag-k">
            <span className="lib">{TAG.lEcoute}</span>
            {edition ? <input className="ag-saisie-note" inputMode="decimal" aria-label={TAG.lEcoute} value={ecoute} onChange={(e) => setEcoute(e.target.value)} /> : <b>{prix(tarifs.par_vocal_entendu, d)}</b>}
            <span className="lib">{TAG.parVocal}</span>
          </div>
        </div>
      </section>
      <section className="ag-carte ag-remplit" aria-label={TA.tarifs}>
        <div className="ag-defile">
          <div className="ag-tab2 ag-tr">
            <span className="t">{TAG.poste}</span>
            {COLONNES.map((c) => <span key={c.cle} className="t d">{c.texte}</span>)}
            {(edition ? lignes : lignesDe(tarifs)).map((l, i) => (
              <div key={l.modele} className="contents">
                <b className="ag-modele" title={l.modele}>{l.modele}</b>
                {COLONNES.map((c) => (
                  <span key={c.cle} className="d">
                    {edition ? (
                      <input inputMode="decimal" aria-label={`${l.modele}, ${c.texte}`} value={l[c.cle]} onChange={(e) => changer(i, c.cle, e.target.value)} />
                    ) : l[c.cle] === "" ? TA.sansTarifCourt : TA.montant(Number(l[c.cle]))}
                  </span>
                ))}
              </div>
            ))}
          </div>
          {!Object.keys(tarifs.modeles).length && !edition && <p className="ag-vide">{TA.videTarifs}</p>}
        </div>
        {edition && aAjouter.length > 0 && (
          <div className="ag-fin ag-ajouts">
            {aAjouter.map((m) => (
              <button key={m} type="button" className="ko-btn2" onClick={() => setLignes((l) => [...l, { modele: m, entree: "", sortie: "", cache_lecture: "", cache_ecriture: "" }])}>
                {TAG.ajouterModele(m)}
              </button>
            ))}
          </div>
        )}
        {edition && <ErreursChamps erreur={refus?.erreur ?? null} champs={refus?.champs} />}
      </section>
      {fenetre}
    </>
  );
}
