"use client";

import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { VisageClone } from "@/components/clone/mascotte";
import { CREUX } from "@/components/clone/styles";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { type EtatJeu, expediteur, type TourJeu } from "@/lib/clone-accueil";
import { type EtatApprentissage, fine } from "@/lib/clone-apprentissage";
import { TC } from "@/lib/textes-clone";
import { CONTOUR, PLEIN } from "../gestes";
import { BENTO, BoutonFermer, CHAMP, CORPS, Fin, Segments, TAG } from "./seance";

// La partie « Qui a écrit ça ? » (lot C3.5) dans Apprendre, comme la toile : deux réponses à un vrai mail reçu, la sienne et
// celle du clone. On dit laquelle est la sienne ; le verdict la montre, et, la sienne reconnue, on peut dire ce qui cloche
// dans l'autre. Pas de confirmation : un choix s'applique dès le geste (règle de Julien du 26.11.2026). Le clone cherche les
// fils puis écrit chaque réponse : la préparation luit pendant ce temps.

const A = TC.apprendre;
type Verdict = { juste: boolean; vrai: "a" | "b"; finie: boolean };
type Phase = "prepa" | "tour" | "revele" | "fin" | "souci";

/** Le souci d'une partie, dit tel qu'il est. */
const souciDe = (raison: unknown) =>
  raison === "compte" ? TC.aucuneBoite : raison === "pause" ? TC.enPause : raison === "plafond" ? TC.limiteDuJour : raison === "limite" ? TC.jeuLimite : raison === "aucun" ? TC.jeuAucun : TC.erreurGenerale;

async function geste(corps: unknown): Promise<{ statut: number; corps: Record<string, unknown> }> {
  const r = await fetch("/api/clone/jeu", { method: "POST", headers: { "content-type": "application/json", ...enteteCompte() }, body: JSON.stringify(corps) }).catch(() => null);
  return { statut: r?.status ?? 0, corps: ((await r?.json().catch(() => null)) ?? {}) as Record<string, unknown> };
}

/** Le mail reçu d'un tour : son sujet, son expéditeur, entier, et son texte. */
export function MailRecu({ tour }: { tour: TourJeu }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-2xl bg-c-creux px-4 py-3.5">
      <b className="text-[15px] font-medium leading-[21px]">{fine(tour.sujet)}</b>
      {expediteur(tour) && (
        <span className="text-[13px] leading-[18px] [overflow-wrap:anywhere] text-c-texte-3" data-testid="expediteur">
          {expediteur(tour)}
        </span>
      )}
      <p className="m-0 mt-1.5 text-[14.5px] leading-[22px] whitespace-pre-line">{fine(tour.recu)}</p>
    </div>
  );
}

export function Partie({ etat, depart, fermer, relire }: { etat: EtatApprentissage; depart: string; fermer: () => void; relire: () => Promise<EtatApprentissage | null> }) {
  const [ouvert, setOuvert] = useState(true);
  const [phase, setPhase] = useState<Phase>("prepa");
  const [tour, setTour] = useState<TourJeu | null>(null);
  const [total, setTotal] = useState(5);
  const [joues, setJoues] = useState(0);
  const [trompes, setTrompes] = useState(0);
  const [choix, setChoix] = useState<"a" | "b" | null>(null);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [remarque, setRemarque] = useState("");
  const [souci, setSouci] = useState<string | null>(null);
  const [avant, setAvant] = useState(etat.score);
  // Le score au début de la partie, lu par finir sans le recréer (sinon l'effet de chargement repartirait).
  const depuis = useRef(etat.score);
  // Une partie demandée et pas encore répondue : jamais deux à la fois (chacune compte dans les trois du jour).
  const demande = useRef(false);
  const [apres, setApres] = useState(etat.score);
  const [rejouer, setRejouer] = useState(false);
  const enCours = useRef(false);
  const vivant = useRef(true);

  const quitter = useCallback(() => {
    vivant.current = false;
    setOuvert(false);
    // Les tours répondus sont gardés par le clone : la page relit le score.
    void relire();
    setTimeout(fermer, 400);
  }, [fermer, relire]);

  const finir = useCallback(async () => {
    const e = await relire();
    if (!vivant.current) return;
    setApres(e?.score ?? depuis.current);
    setRejouer(!!e && e.jeu.boite && e.jeu.restantes > 0);
    setPhase("fin");
  }, [relire]);

  /** Le tour suivant, écrit par le clone : une demande à la fois. */
  const preparer = useCallback(async () => {
    if (enCours.current) return;
    enCours.current = true;
    setPhase("prepa");
    setSouci(null);
    try {
      const r = await geste({ geste: "tour" });
      if (!vivant.current) return;
      const t = r.statut === 200 ? (r.corps.tour as TourJeu | null) : null;
      if (t) {
        setTour(t);
        setChoix(null);
        setVerdict(null);
        setRemarque("");
        setPhase("tour");
      } else if (r.statut === 200 && (r.corps.raison === "aucun" || !r.corps.raison)) await finir();
      else {
        setSouci(souciDe(r.statut === 200 ? r.corps.raison : null));
        setPhase("souci");
      }
    } finally {
      enCours.current = false;
    }
  }, [finir]);

  /** Une partie neuve : le clone cherche des fils où le titulaire a répondu (jusqu'à cinq). */
  const commencer = useCallback(async () => {
    if (demande.current) return;
    demande.current = true;
    setPhase("prepa");
    setJoues(0);
    setTrompes(0);
    const r = await geste({ geste: "commencer" }).finally(() => {
      demande.current = false;
    });
    if (!vivant.current) return;
    const n = Number(r.corps.tours) || 0;
    if (r.statut !== 200 || !n) {
      setSouci(souciDe(r.statut === 200 ? r.corps.raison : null));
      setPhase("souci");
      return;
    }
    setTotal(n);
    await preparer();
  }, [preparer]);

  // Une partie en cours (un autre onglet, une fenêtre fermée) reprend où elle en était ; sinon une partie neuve commence.
  useEffect(() => {
    vivant.current = true;
    // Ce passage de l'effet seulement : un second passage (le mode strict de React) ne laisse pas le premier continuer.
    let actif = true;
    void (async () => {
      const r = await fetch("/api/clone/jeu", { cache: "no-store", headers: enteteCompte() }).catch(() => null);
      const e = r?.ok ? ((await r.json().catch(() => null)) as EtatJeu | null) : null;
      if (!actif || !vivant.current) return;
      if (e?.partie && !e.partie.finie) {
        setTotal(e.partie.total || 5);
        setJoues(e.partie.tours);
        setTrompes(e.partie.trompes);
        if (e.tour) {
          setTour(e.tour);
          setPhase("tour");
        } else await preparer();
      } else await commencer();
    })();
    return () => {
      actif = false;
      vivant.current = false;
    };
  }, [commencer, preparer]);

  const repondre = async (x: "a" | "b") => {
    if (!tour || phase !== "tour" || choix) return;
    setChoix(x);
    const r = await geste({ geste: "repondre", tour: tour.id, choix: x });
    if (!vivant.current) return;
    if (r.statut === 409) return preparer();
    if (r.statut !== 200) {
      setChoix(null);
      setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
      return;
    }
    const v = r.corps as unknown as Verdict;
    setVerdict(v);
    setJoues((n) => n + 1);
    if (!v.juste) setTrompes((n) => n + 1);
    setSouci(null);
    setPhase("revele");
  };

  const suivant = async () => {
    if (!tour || !verdict) return;
    const rq = remarque.trim();
    if (verdict.juste && rq) {
      const r = await geste({ geste: "remarque", tour: tour.id, remarque: rq });
      // Un secret est refusé : la remarque se corrige, la partie attend.
      if (r.statut === 400) {
        setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
        return;
      }
    }
    if (verdict.finie) await finir();
    else await preparer();
  };

  const nom = (x: "a" | "b") => (x === "a" ? TC.reponseA : TC.reponseB);
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && quitter()}>
      <DialogContent
        showCloseButton={false}
        className={`${BENTO} h-[min(700px,calc(100dvh-2rem))] max-w-[860px] sm:max-w-[860px]`}
        style={depart ? ({ "--depart": depart } as CSSProperties) : undefined}
        data-testid="partie"
      >
        <DialogTitle className="sr-only">{TC.jeu}</DialogTitle>
        <div className="flex min-h-10 flex-none items-center gap-4">
          <Segments total={total} faits={phase === "fin" ? total : joues} />
          <BoutonFermer fermer={quitter} />
        </div>
        <div className={CORPS}>
          {phase === "prepa" ? (
            <div className="ap-apparait flex flex-col gap-3.5" aria-hidden="true">
              <i className="ap-luit block h-[104px] rounded-2xl" />
              <div className="grid grid-cols-2 gap-3 max-[700px]:grid-cols-1">
                <i className="ap-luit block h-[190px] rounded-2xl max-[700px]:h-[120px]" />
                <i className="ap-luit block h-[190px] rounded-2xl max-[700px]:h-[120px]" />
              </div>
            </div>
          ) : (phase === "tour" || phase === "revele") && tour ? (
            <div key={`t-${tour.id}`} className="ap-etape flex min-h-full flex-col gap-3.5" data-testid={`tour-${joues + (phase === "tour" ? 1 : 0)}`}>
              <span className={TAG}>{TC.jeu}</span>
              <MailRecu tour={tour} />
              <div className="grid grid-cols-2 gap-3 max-[700px]:grid-cols-1">
                {(["a", "b"] as const).map((x) => {
                  const vraie = verdict?.vrai === x;
                  return (
                    <div
                      key={x}
                      data-testid={`reponse-${x}`}
                      className={`flex flex-col gap-2.5 rounded-2xl px-4 py-3.5 [transition:opacity_.4s_ease,scale_.5s_cubic-bezier(.34,1.3,.64,1),background-color_.35s_ease] motion-reduce:transition-none ${
                        verdict ? (vraie ? "bg-c-accent-doux" : "bg-c-creux opacity-50") : CREUX
                      } ${choix === x ? (verdict && !vraie ? "scale-[.985]" : "scale-[1.015]") : ""}`}
                    >
                      <span className={`text-[13px] leading-[18px] font-medium transition-colors duration-300 ${verdict && vraie ? "text-c-texte" : "text-c-texte-3"}`}>
                        {verdict && vraie ? `${nom(x)}, ${TC.laVotre.toLowerCase()}` : nom(x)}
                      </span>
                      <p className="m-0 flex-1 text-[14.5px] leading-[22px] whitespace-pre-line">{fine(x === "a" ? tour.a : tour.b)}</p>
                      {!verdict && (
                        <button type="button" className={`${CONTOUR} self-start`} aria-label={TC.laMienneDe(nom(x))} disabled={!!choix} onClick={() => void repondre(x)}>
                          {TC.laMienne}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              {verdict && (
                <div role="status" className="ap-entre flex flex-wrap items-center gap-3.5">
                  <b className="ap-pop min-w-40 flex-1 origin-left text-[18px] leading-6 font-bold">{verdict.juste ? TC.bienVu : TC.rate}</b>
                  <button type="button" className={PLEIN} autoFocus onClick={() => void suivant()}>
                    {verdict.finie ? TC.voirResultat : TC.suivant}
                  </button>
                  {verdict.juste && (
                    <textarea
                      value={remarque}
                      maxLength={300}
                      aria-label={TC.cloche}
                      placeholder={TC.cloche}
                      onChange={(e) => {
                        setRemarque(e.target.value);
                        setSouci(null);
                      }}
                      className={`${CHAMP} order-3 h-[76px] basis-full`}
                    />
                  )}
                </div>
              )}
              {souci && (
                <span role="alert" className="text-[13px] leading-[18px] font-medium text-c-rouge">
                  {souci}
                </span>
              )}
            </div>
          ) : phase === "fin" ? (
            <Fin
              avant={avant}
              apres={apres}
              phrase={joues ? TC.resultat(trompes, joues) : undefined}
              suite={
                <>
                  <button type="button" className={CONTOUR} onClick={quitter}>
                    {A.terminer}
                  </button>
                  {rejouer && (
                    <button
                      type="button"
                      className={PLEIN}
                      onClick={() => {
                        depuis.current = apres;
                        setAvant(apres);
                        void commencer();
                      }}
                    >
                      {TC.rejouer}
                    </button>
                  )}
                </>
              }
            />
          ) : (
            <div role="status" className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
              <VisageClone className="ap-pop size-[72px]" />
              <p className="m-0 text-[15px]">{souci ?? TC.erreurGenerale}</p>
              <button type="button" className={`${CONTOUR} mt-2`} onClick={quitter}>
                {A.terminer}
              </button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
