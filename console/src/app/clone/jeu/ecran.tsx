"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { type EtatJeu, nomDe, type TourJeu } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";
import { cadre, Confirmer, CONTOUR, lireJson, PLEIN, poster } from "../gestes";

// Le jeu « Qui a écrit ça ? » (lot C3.5, docs/clone-agent/03) : deux réponses à un vrai mail reçu, la vôtre et celle du
// clone. On dit laquelle est la sienne, et ce qui cloche dans l'autre. Commencer une partie et chaque réponse passent par
// une confirmation ; le tour suivant se prépare tout seul (une demande à la fois), et se redemande d'un geste après un
// souci.

type Resultat = { juste: boolean; vrai: "a" | "b"; finie: boolean };

/** Le souci d'une préparation, dit tel qu'il est. */
const souciDe = (raison: unknown) =>
  raison === "compte" ? TC.brancherDabord(TC.services.gmail) : raison === "pause" ? TC.enPause : raison === "plafond" ? TC.limiteDuJour : raison === "limite" ? TC.jeuLimite : raison === "aucun" ? TC.jeuAucun : TC.erreurGenerale;

export function EcranJeu({ initial }: { initial: EtatJeu }) {
  const [etat, setEtat] = useState<EtatJeu>(initial);
  const [tour, setTour] = useState<TourJeu | null>(initial.tour);
  const [resultat, setResultat] = useState<Resultat | null>(null);
  const [debut, setDebut] = useState(false);
  const [preparation, setPreparation] = useState(false);
  const [commencer, setCommencer] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // Après un souci, le tour ne se redemande plus tout seul : un geste (Réessayer) le relance.
  const [bloque, setBloque] = useState(false);
  const prepare = useRef(false);

  const relire = useCallback(async () => {
    const e = await lireJson<EtatJeu>("/api/clone/jeu");
    if (e) {
      setEtat(e);
      if (e.tour) setTour(e.tour);
    }
    return e;
  }, []);

  /** Le tour suivant : préparé par le clone (une réponse à écrire), une seule demande à la fois. */
  const preparerTour = useCallback(async () => {
    if (prepare.current) return;
    prepare.current = true;
    setPreparation(true);
    setNote(null);
    setBloque(false);
    try {
      const r = await poster("/api/clone/jeu", { geste: "tour" });
      if (r.ok && r.corps.tour) {
        setTour(r.corps.tour as TourJeu);
        setResultat(null);
      } else {
        // « aucun » sans souci : la partie est finie, l'état relu le montre.
        if (!r.ok || (r.corps.raison && r.corps.raison !== "aucun")) {
          setNote(souciDe(r.ok ? r.corps.raison : null));
          setBloque(true);
        }
        setTour(null);
        await relire();
      }
    } finally {
      prepare.current = false;
      setPreparation(false);
    }
  }, [relire]);

  const enCours = !!etat.partie && !etat.partie.finie;
  useEffect(() => {
    if (enCours && !tour && !resultat && !bloque && !debut) void preparerTour();
  }, [enCours, tour, resultat, bloque, debut, preparerTour]);

  const fini = !!etat.partie?.finie && !tour;
  const occupe = debut || preparation;
  return (
    <>
      {tour ? (
        <Tour
          key={tour.id}
          tour={tour}
          total={Math.max(etat.partie?.total ?? 0, tour.numero)}
          resultat={resultat}
          repondu={async (r) => {
            setResultat(r);
            await relire();
          }}
          perdu={async () => {
            // Déjà répondu ailleurs : l'état relu, puis le tour suivant.
            setTour(null);
            setResultat(null);
            await relire();
          }}
          suivant={() => {
            setTour(null);
            setResultat(null);
          }}
        />
      ) : (
        <div className={cadre(false)} data-testid="jeu-accueil">
          {fini && etat.partie && etat.partie.tours > 0 && <b className="text-[17px]">{TC.resultat(etat.partie.trompes, etat.partie.tours)}</b>}
          {occupe && <span role="status" className="text-[14px] text-muted-ink">{TC.preparationTour}</span>}
          {note && <span role="status" className="text-[14px] text-muted-ink">{note}</span>}
          <div className="flex flex-wrap gap-2">
            {(!enCours || fini) && (
              <button type="button" className={PLEIN} disabled={occupe} onClick={() => setCommencer(true)}>{etat.partie ? TC.rejouer : TC.jouer}</button>
            )}
            {enCours && bloque && !occupe && (
              <button type="button" className={CONTOUR} onClick={() => void preparerTour()}>{TC.reessayer}</button>
            )}
          </div>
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
        question={etat.partie ? TC.rejouerConfirmer : TC.jouerConfirmer}
        action={etat.partie ? TC.rejouer : TC.jouer}
        ouvert={commencer}
        fermer={() => setCommencer(false)}
        faire={async () => {
          // La fenêtre se ferme tout de suite ; la recherche des fils, puis le premier tour, se voient sur l'écran.
          setNote(null);
          setBloque(false);
          setDebut(true);
          void (async () => {
            try {
              const r = await poster("/api/clone/jeu", { geste: "commencer" });
              if (!r.ok || r.corps.raison) setNote(souciDe(r.ok ? r.corps.raison : null));
              setTour(null);
              setResultat(null);
              await relire();
            } finally {
              setDebut(false);
            }
          })();
        }}
      />
    </>
  );
}

function Tour({
  tour,
  total,
  resultat,
  repondu,
  perdu,
  suivant,
}: {
  tour: TourJeu;
  total: number;
  resultat: Resultat | null;
  repondu: (r: Resultat) => Promise<void>;
  perdu: () => Promise<void>;
  suivant: () => void;
}) {
  const [choix, setChoix] = useState<"a" | "b" | null>(null);
  const [remarque, setRemarque] = useState("");
  const [souci, setSouci] = useState<string | null>(null);
  const reponse = (x: "a" | "b") => {
    const nom = x === "a" ? TC.reponseA : TC.reponseB;
    const vraie = resultat?.vrai === x;
    return (
      <div className={"trait flex flex-col gap-3 rounded-[18px] p-3 " + (resultat && !vraie ? "bg-side" : "bg-bg")} data-testid={`reponse-${x}`}>
        <span className="text-[13px] font-semibold text-muted-ink">{resultat && vraie ? `${nom}, ${TC.laVotre.toLowerCase()}` : nom}</span>
        <p className="m-0 whitespace-pre-wrap text-[15px] leading-relaxed">{x === "a" ? tour.a : tour.b}</p>
        {!resultat && (
          <div>
            <button type="button" className={PLEIN} aria-label={TC.laMienneDe(nom)} onClick={() => setChoix(x)}>{TC.laMienne}</button>
          </div>
        )}
      </div>
    );
  };
  return (
    <div className={cadre(false)} data-testid={`tour-${tour.numero}`}>
      <span className="text-[13px] font-semibold text-muted-ink">{TC.tour(tour.numero, total)}</span>
      <div className="flex flex-col gap-1 rounded-[18px] bg-side p-3">
        <b className="min-w-0 truncate">{tour.sujet}</b>
        {nomDe(tour.de) && <span className="min-w-0 truncate text-[14px] text-muted-ink" data-testid="expediteur">{nomDe(tour.de)}</span>}
        <p tabIndex={0} className="m-0 max-h-48 overflow-y-auto whitespace-pre-wrap text-[14.5px] leading-relaxed">{tour.recu}</p>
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
      <div role="status" className="flex flex-wrap items-center gap-3">
        {resultat && (
          <>
            <b className="min-w-0 flex-1">{resultat.juste ? TC.bienVu : TC.rate}</b>
            <button type="button" className={PLEIN} autoFocus onClick={suivant}>{resultat.finie ? TC.voirResultat : TC.suivant}</button>
          </>
        )}
        {souci && <span className="w-full text-[14px] text-muted-ink">{souci}</span>}
      </div>
      <Confirmer
        question={TC.laMienneConfirmer(choix === "b" ? TC.reponseB : TC.reponseA)}
        action={TC.laMienne}
        ouvert={choix !== null}
        fermer={() => setChoix(null)}
        faire={async () => {
          setSouci(null);
          const r = await poster("/api/clone/jeu", { geste: "repondre", tour: tour.id, choix, ...(remarque.trim() ? { remarque: remarque.trim() } : {}) });
          if (r.ok) await repondu(r.corps as unknown as Resultat);
          else if (r.corps.erreur === undefined || r.corps.erreur === TC.erreurGenerale) {
            // 409 : déjà répondu ; sinon, une panne.
            const relu = await fetch("/api/clone/jeu", { cache: "no-store" }).catch(() => null);
            if (relu?.ok && ((await relu.json()) as EtatJeu).tour?.id !== tour.id) await perdu();
            else setSouci(TC.erreurGenerale);
          } else setSouci(String(r.corps.erreur));
        }}
      />
    </div>
  );
}
