"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { EtatJeu, TourJeu } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";
import { cadre, Confirmer, lireJson, PLEIN, poster } from "../gestes";

// Le jeu « Qui a écrit ça ? » (lot C3.5, docs/clone-agent/03) : deux réponses à un vrai mail reçu, la vôtre et celle du
// clone. On dit laquelle est la sienne, et ce qui cloche dans l'autre. Cinq tours. Commencer une partie et chaque réponse
// passent par une confirmation ; le tour suivant se prépare tout seul.

const TOURS = 5;
type Resultat = { juste: boolean; vrai: "a" | "b"; finie: boolean };

export function EcranJeu({ initial }: { initial: EtatJeu }) {
  const [etat, setEtat] = useState<EtatJeu>(initial);
  const [tour, setTour] = useState<TourJeu | null>(initial.tour);
  const [resultat, setResultat] = useState<Resultat | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [commencer, setCommencer] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const prepare = useRef(false);

  const relire = useCallback(async () => {
    const e = await lireJson<EtatJeu>("/api/clone/jeu");
    if (e) setEtat(e);
    return e;
  }, []);

  /** Le tour suivant : préparé par le clone (une réponse à écrire), une seule demande à la fois. */
  const preparerTour = useCallback(async () => {
    if (prepare.current) return;
    prepare.current = true;
    setOccupe(true);
    setNote(null);
    try {
      const r = await poster("/api/clone/jeu", { geste: "tour" });
      if (r.ok && r.corps.tour) {
        setTour(r.corps.tour as TourJeu);
        setResultat(null);
      } else {
        if (!r.ok || (r.corps.raison && r.corps.raison !== "aucun")) setNote(TC.erreurGenerale);
        setTour(null);
        await relire();
      }
    } finally {
      prepare.current = false;
      setOccupe(false);
    }
  }, [relire]);

  // Une partie en cours sans tour prêt (une page rouverte) : le tour suivant se prépare.
  const enCours = !!etat.partie && !etat.partie.finie;
  useEffect(() => {
    if (enCours && !tour && !resultat) void preparerTour();
  }, [enCours, tour, resultat, preparerTour]);

  const fini = etat.partie?.finie && !tour;
  return (
    <>
      {tour ? (
        <Tour
          key={tour.id}
          tour={tour}
          resultat={resultat}
          repondu={async (r) => {
            setResultat(r);
            await relire();
          }}
          suivant={() => {
            setTour(null);
            setResultat(null);
          }}
        />
      ) : (
        <div className={cadre(false)} data-testid="jeu-accueil">
          {fini && etat.partie && <b className="text-[17px]">{TC.resultat(etat.partie.trompes, etat.partie.tours)}</b>}
          {(!enCours || fini) && (
            <div>
              <button type="button" className={PLEIN} disabled={occupe} onClick={() => setCommencer(true)}>{etat.partie ? TC.rejouer : TC.jouer}</button>
            </div>
          )}
          {enCours && occupe && <span role="status" className="text-[14px] text-muted-ink">{TC.preparationTour}</span>}
          {note && <span role="status" className="text-[14px] text-muted-ink">{note}</span>}
        </div>
      )}
      {etat.historique.length > 0 && !tour && (
        <div className={cadre(false)}>
          <span className="text-[13px] font-semibold text-muted-ink">{TC.partiesPrecedentes}</span>
          {etat.historique.map((h, i) => (
            <div key={i} className="flex items-baseline gap-3 px-2 py-1">
              <span className="min-w-0 flex-1 text-[14px] text-muted-ink">{new Date(h.le).toLocaleDateString("fr-FR")}</span>
              <span className="text-[14px] tabular-nums">{TC.score(h.trompes, h.tours)}</span>
            </div>
          ))}
        </div>
      )}
      <Confirmer
        question={TC.jouerConfirmer}
        action={TC.jouer}
        ouvert={commencer}
        fermer={() => setCommencer(false)}
        faire={async () => {
          setNote(null);
          setOccupe(true);
          // La fenêtre se ferme tout de suite ; la recherche des fils, puis le premier tour, se voient sur l'écran.
          void (async () => {
            try {
              const r = await poster("/api/clone/jeu", { geste: "commencer" });
              if (!r.ok) setNote(TC.erreurGenerale);
              else if (r.corps.raison === "limite") setNote(TC.jeuLimite);
              else if (r.corps.raison === "aucun") setNote(TC.jeuAucun);
              else if (r.corps.raison === "compte") setNote(TC.brancherDabord(TC.services.gmail));
              else if (r.corps.raison) setNote(TC.erreurGenerale);
              setTour(null);
              setResultat(null);
              await relire();
            } finally {
              setOccupe(false);
            }
          })();
        }}
      />
    </>
  );
}

function Tour({ tour, resultat, repondu, suivant }: { tour: TourJeu; resultat: Resultat | null; repondu: (r: Resultat) => Promise<void>; suivant: () => void }) {
  const [choix, setChoix] = useState<"a" | "b" | null>(null);
  const [remarque, setRemarque] = useState("");
  const [souci, setSouci] = useState<string | null>(null);
  const reponse = (x: "a" | "b") => {
    const vrai = resultat?.vrai === x;
    return (
      <div className={"trait flex flex-col gap-3 rounded-[18px] p-3 " + (resultat ? (vrai ? "bg-bg" : "bg-side") : "bg-bg")} data-testid={`reponse-${x}`}>
        <span className="text-[13px] font-semibold text-muted-ink">
          {x === "a" ? TC.reponseA : TC.reponseB}
          {resultat && vrai && <span className="text-ink">{` ${TC.laVotre}`}</span>}
        </span>
        <p className="m-0 whitespace-pre-wrap text-[15px] leading-relaxed">{x === "a" ? tour.a : tour.b}</p>
        {!resultat && (
          <div>
            <button type="button" className={PLEIN} onClick={() => setChoix(x)}>{TC.laMienne}</button>
          </div>
        )}
      </div>
    );
  };
  return (
    <div className={cadre(false)} data-testid={`tour-${tour.rang}`}>
      <span className="text-[13px] font-semibold text-muted-ink">{TC.tour(tour.rang, TOURS)}</span>
      <div className="flex flex-col gap-1 rounded-[18px] bg-side p-3">
        <b className="min-w-0 truncate">{tour.sujet}</b>
        <span className="min-w-0 truncate text-[14px] text-muted-ink">{tour.de}</span>
        <p className="m-0 max-h-48 overflow-y-auto whitespace-pre-wrap text-[14.5px] leading-relaxed">{tour.recu}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 max-[760px]:grid-cols-1">
        {reponse("a")}
        {reponse("b")}
      </div>
      {!resultat && (
        <textarea
          value={remarque}
          maxLength={300}
          rows={2}
          aria-label={TC.cloche}
          placeholder={TC.cloche}
          onChange={(e) => setRemarque(e.target.value)}
          className="trait w-full resize-none rounded-xl bg-bg px-3 py-2.5 text-[15px] outline-none"
        />
      )}
      {resultat && (
        <div className="flex flex-wrap items-center gap-3">
          <b role="status" className="min-w-0 flex-1">{resultat.juste ? TC.bienVu : TC.rate}</b>
          <button type="button" className={PLEIN} onClick={suivant}>{resultat.finie ? TC.voirResultat : TC.suivant}</button>
        </div>
      )}
      {souci && <span role="status" className="text-[14px] text-muted-ink">{souci}</span>}
      <Confirmer
        question={TC.laMienneConfirmer(choix === "b" ? TC.reponseB : TC.reponseA)}
        action={TC.laMienne}
        ouvert={choix !== null}
        fermer={() => setChoix(null)}
        faire={async () => {
          setSouci(null);
          const r = await poster("/api/clone/jeu", { geste: "repondre", tour: tour.id, choix, ...(remarque.trim() ? { remarque: remarque.trim() } : {}) });
          if (r.ok) await repondu(r.corps as unknown as Resultat);
          else setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
        }}
      />
    </div>
  );
}
