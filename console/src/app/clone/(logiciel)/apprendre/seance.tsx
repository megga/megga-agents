"use client";

import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { VisageClone } from "@/components/clone/mascotte";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { type Dimension, type EtatApprentissage, ecart, fine, fr, type QuestionSeance, questionsPossibles, signe } from "@/lib/clone-apprentissage";
import { TC } from "@/lib/textes-clone";
import { CONTOUR, PLEIN } from "../gestes";
import { useCompte } from "./compte";

// La séance de questions d'Apprendre (la toile, Apprendre.dc.html) : cinq questions au plus, choisies par le clone (les
// dimensions les moins connues d'abord). La question arrive de la droite ; une réponse envoyée laisse un retour (la coche, la
// dimension qui avance, le gain au-dessus du score), puis la suivante vient seule. La fin montre le score de la séance.

const A = TC.apprendre;
/** Sur un téléphone, les boutons d'une rangée d'actions se partagent la largeur (la toile, .actions) ; l'écran, pas le bento. */
const ACTIONS_TEL = "max-[700px]:*:flex-1";
/** Le corps du bento (la toile, .ap-corps) : il défile dans sa hauteur, sous une barre fine. */
export const CORPS = "flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin]";
/** Le champ d'une réponse (la toile, .ap-champ) ; court : ce qui cloche dans l'autre. */
export const CHAMP = "w-full flex-none resize-none rounded-xl bg-c-fond px-3.5 py-3 text-[15px] leading-[22px] text-c-texte outline-none";
/** L'étiquette d'une étape (la toile, .a-tag) : la dimension d'une question, le nom du jeu. */
export const TAG = "self-start rounded-full bg-c-champ px-2.5 py-1 text-[12px] leading-4 font-medium";

/** Un appel qui rend aussi le statut : 409, la question n'est plus ouverte (répondue ailleurs). */
async function envoyer(corps: unknown): Promise<{ statut: number; corps: Record<string, unknown> }> {
  const r = await fetch("/api/clone/apprentissage/questions", { method: "POST", headers: { "content-type": "application/json", ...enteteCompte() }, body: JSON.stringify(corps) }).catch(() => null);
  return { statut: r?.status ?? 0, corps: ((await r?.json().catch(() => null)) ?? {}) as Record<string, unknown> };
}

/** Les cinq prochaines questions (vide sur une panne : la séance montre sa fin). */
async function lireQuestions(): Promise<QuestionSeance[]> {
  const r = await fetch("/api/clone/apprentissage/questions", { cache: "no-store", headers: enteteCompte() }).catch(() => null);
  return r?.ok ? (((await r.json().catch(() => null)) as { questions?: QuestionSeance[] } | null)?.questions ?? []) : [];
}

export function BoutonFermer({ fermer }: { fermer: () => void }) {
  return (
    <button type="button" aria-label={A.fermer} onClick={fermer} className="-mr-2.5 grid size-10 flex-none place-items-center rounded-xl text-c-texte-3 hover:bg-c-champ hover:text-c-texte">
      <svg width="20" height="20" viewBox="-128 -64 640 640" aria-hidden="true">
        <path
          fill="currentColor"
          d="M342.6 150.6c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L192 210.7L86.6 105.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3L146.7 256L41.4 361.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L192 301.3l105.4 105.3c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L237.3 256z"
        />
      </svg>
    </button>
  );
}

export function Segments({ total, faits }: { total: number; faits: number }) {
  return (
    <div className="flex flex-1 gap-1.5" aria-hidden="true">
      {Array.from({ length: total }, (_, j) => (
        <i key={j} className="h-1 flex-1 overflow-hidden rounded bg-c-champ">
          <b className="block h-full rounded bg-c-accent transition-[width] duration-[550ms] ease-[cubic-bezier(.22,1,.36,1)]" style={{ width: j < faits ? "100%" : "0%" }} />
        </i>
      ))}
    </div>
  );
}

/** La fin d'une séance ou d'une partie : la mascotte, le score qui compte depuis le début, son gain, et la suite. */
export function Fin({ avant, apres, phrase, suite }: { avant: number; apres: number; phrase?: string; suite: React.ReactNode }) {
  const affiche = useCompte(apres, avant);
  const x = ecart(avant, apres);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-center" data-testid="fin">
      <VisageClone className="ap-pop size-[88px]" />
      {phrase && <h2 className="ap-entre m-0 max-w-[420px] text-[20px] leading-[27px] font-medium tracking-[-0.4px] [animation-delay:.08s] [overflow-wrap:anywhere]">{fine(phrase)}</h2>}
      <div className="ap-entre flex flex-col items-center [animation-delay:.14s]">
        <span className="text-[48px] leading-[52px] font-bold tracking-[-1.5px] tabular-nums max-[700px]:text-[44px] max-[700px]:leading-[48px]">
          {fr(affiche, Math.abs(affiche - apres) < 0.05)}
          <small className="text-[24px] tracking-normal"> %</small>
        </span>
        <span className="text-[13px] leading-[18px] font-medium text-c-texte-2">{A.libelle}</span>
      </div>
      {x !== 0 && <span className={`ap-pop rounded-full bg-c-champ px-3 py-1.5 text-[13px] leading-[18px] font-medium tabular-nums [animation-delay:.5s] ${x > 0 ? "text-c-vert-vif" : "text-c-ambre"}`}>{signe(x)}</span>}
      <div className={`ap-entre mt-3.5 flex justify-center gap-2.5 [animation-delay:.2s] ${ACTIONS_TEL}`}>{suite}</div>
    </div>
  );
}

/**
 * Le bento : il grandit depuis le bouton (cx-fen), plein écran sur téléphone, et sa taille ne bouge pas d'une étape à l'autre.
 * Son fond est celui d'une carte (ap-bento, la toile : .ap-bento), pas le blanc des autres fenêtres.
 * Porté hors de l'écran, il suit la largeur de la fenêtre du navigateur, et ce qu'il contient aussi (max-[700px]).
 */
export const BENTO =
  "cx-fen ap-bento flex w-full border-0! flex-col gap-4 rounded-[26px] px-[26px] pt-[22px] pb-[26px] max-[700px]:h-dvh max-[700px]:max-w-none! max-[700px]:rounded-none max-[700px]:px-[18px] max-[700px]:pt-3.5 max-[700px]:pb-[22px]";

export function Seance({ etat, depart, fermer, relire }: { etat: EtatApprentissage; depart: string; fermer: () => void; relire: () => Promise<EtatApprentissage | null> }) {
  const [ouvert, setOuvert] = useState(true);
  const [questions, setQuestions] = useState<QuestionSeance[] | null>(null);
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<"question" | "retour" | "fin">("question");
  const [rep, setRep] = useState("");
  const [secousse, setSecousse] = useState(0);
  // Le liseré rouge d'une réponse refusée ou trop courte : la première frappe l'efface.
  const [faux, setFaux] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [score, setScore] = useState(etat.score);
  const [avant, setAvant] = useState(etat.score);
  const [dims, setDims] = useState<Record<Dimension, number>>(etat.dimensions);
  const [retour, setRetour] = useState<{ d: Dimension; de: number; a: number } | null>(null);
  const [gain, setGain] = useState<{ cle: number; x: number } | null>(null);
  const [encore, setEncore] = useState(0);
  const suite = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const affiche = useCompte(score);

  const quitter = useCallback(() => {
    clearTimeout(suite.current);
    setOuvert(false);
    setTimeout(fermer, 400);
  }, [fermer]);

  const montrer = useCallback((l: QuestionSeance[]) => {
    setQuestions(l);
    setI(0);
    setRep("");
    setRefus(null);
    setSecousse(0);
    setFaux(false);
    setRetour(null);
    setPhase(l.length ? "question" : "fin");
  }, []);
  const charger = useCallback(async () => montrer(await lireQuestions()), [montrer]);

  useEffect(() => {
    let vivant = true;
    void (async () => {
      const l = await lireQuestions();
      if (vivant) montrer(l);
    })();
    return () => {
      vivant = false;
      clearTimeout(suite.current);
    };
  }, [montrer]);

  const finir = (e: EtatApprentissage | null) => {
    setEncore(e ? questionsPossibles(e) : 0);
    setPhase("fin");
  };

  const suivante = (n: number, e: EtatApprentissage | null) => {
    if (!questions || n >= questions.length || (e && e.questions.aujourdhui >= e.questions.parJour)) return finir(e);
    setI(n);
    setRep("");
    setRefus(null);
    setSecousse(0);
    setFaux(false);
    setRetour(null);
    setPhase("question");
  };

  const q = questions?.[i];

  // Une réponse (ou « Toujours vrai » pour un rappel) : le score avant et après, la dimension relue, puis le retour.
  const repondre = async (corps: Record<string, unknown>) => {
    if (!q || occupe) return;
    setOccupe(true);
    setRefus(null);
    const r = await envoyer({ id: q.id, ...corps });
    if (r.statut === 409) {
      setOccupe(false);
      return suivante(i + 1, null);
    }
    if (r.statut !== 200) {
      setOccupe(false);
      setSecousse((s) => s + 1);
      setFaux(true);
      setRefus(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
      if (r.corps.erreur === A.plafondJour) finir(await relire());
      return;
    }
    const e = await relire();
    setOccupe(false);
    const apres = typeof r.corps.apres === "number" ? r.corps.apres : score;
    const x = ecart(typeof r.corps.avant === "number" ? r.corps.avant : score, apres);
    if (x > 0) setGain({ cle: Date.now(), x });
    setScore(apres);
    setRetour({ d: q.dimension, de: dims[q.dimension], a: e ? e.dimensions[q.dimension] : dims[q.dimension] });
    if (e) setDims(e.dimensions);
    setPhase("retour");
    clearTimeout(suite.current);
    suite.current = setTimeout(() => suivante(i + 1, e), 1500);
  };

  const envoyerReponse = () => {
    if (!q) return;
    if (rep.trim().length < q.minimum) {
      setSecousse((s) => s + 1);
      setFaux(true);
      return;
    }
    void repondre({ reponse: rep.trim() });
  };

  const passer = () => {
    if (!q || occupe) return;
    // Passée, elle revient en fin de file (le clone le retient) ; l'écran n'attend pas.
    void envoyer({ id: q.id, passer: true });
    suivante(i + 1, null);
  };

  const total = questions?.length ?? 5;
  const faits = phase === "fin" ? total : i + (phase === "retour" ? 1 : 0);
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && quitter()}>
      <DialogContent
        showCloseButton={false}
        className={`${BENTO} h-[min(470px,calc(100dvh-2rem))] max-w-[520px] sm:max-w-[520px]`}
        style={depart ? ({ "--depart": depart } as CSSProperties) : undefined}
        data-testid="seance"
      >
        <DialogTitle className="sr-only">{A.questions}</DialogTitle>
        <div className="flex min-h-10 flex-none items-center gap-4">
          <Segments total={total} faits={faits} />
          {phase !== "fin" && (
            <span className="relative text-[15px] leading-5 font-bold tabular-nums">
              {gain && (
                <span key={gain.cle} className="ap-gain pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 text-[14px] leading-[22px] whitespace-nowrap text-c-vert-vif">
                  {signe(gain.x)}
                </span>
              )}
              {fr(affiche, Math.abs(affiche - score) < 0.05)} %
            </span>
          )}
          <BoutonFermer fermer={quitter} />
        </div>
        <div className={CORPS}>
          {!questions ? (
            <div className="flex flex-col gap-3.5" aria-hidden="true">
              <i className="ap-luit block h-6 w-28 rounded-full" />
              <i className="ap-luit block h-14 rounded-2xl" />
              <i className="ap-luit block h-[120px] rounded-xl" />
            </div>
          ) : phase === "question" && q ? (
            <div key={`q-${i}`} className="ap-etape flex min-h-full flex-col gap-3.5">
              <span className={TAG}>{A.noms[q.dimension]}</span>
              <h2 className="m-0 text-[20px] font-medium leading-[27px] tracking-[-0.4px] [overflow-wrap:anywhere]">{fine(q.texte)}</h2>
              <label className="sr-only" htmlFor={`q-${i}`}>
                {A.votreReponse}
              </label>
              <textarea
                key={`r-${secousse}`}
                id={`q-${i}`}
                autoFocus
                maxLength={1000}
                value={rep}
                onChange={(e) => {
                  setRep(e.target.value);
                  setRefus(null);
                  setFaux(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    envoyerReponse();
                  }
                }}
                className={`${CHAMP} min-h-[120px] ${secousse ? "ap-faux" : ""}`}
                style={faux ? { boxShadow: "inset 0 0 0 var(--fin) #d2372d" } : undefined}
              />
              {refus && (
                <span role="alert" className="-mt-1.5 text-[13px] leading-[18px] font-medium text-c-rouge">
                  {refus}
                </span>
              )}
              <div className={`mt-auto flex justify-end gap-2.5 ${ACTIONS_TEL}`}>
                <button type="button" className={CONTOUR} onClick={passer} disabled={occupe}>
                  {A.passer}
                </button>
                {q.origine === "rappel" && q.ancienne !== undefined && (
                  <button type="button" className={CONTOUR} onClick={() => void repondre({ garder: true })} disabled={occupe}>
                    {A.toujoursVrai}
                  </button>
                )}
                <button type="button" className={`${PLEIN} ${rep.trim().length >= q.minimum ? "" : "opacity-45"}`} onClick={envoyerReponse} disabled={occupe}>
                  {A.envoyer}
                </button>
              </div>
            </div>
          ) : phase === "retour" && retour ? (
            <div role="status" className="flex flex-1 flex-col items-center justify-center gap-[18px]">
              <svg className="size-[72px]" viewBox="0 0 72 72" aria-hidden="true">
                <circle className="ap-pop origin-center" cx="36" cy="36" r="34" fill="var(--c-accent-doux)" />
                <path className="ap-trace" d="M24 37l8 8 16-17" fill="none" stroke="var(--c-accent)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <div className="ap-entre w-full max-w-[300px] [animation-delay:.12s]">
                <div className="flex items-center justify-between gap-3.5 text-[14px] leading-5">
                  <span>{A.noms[retour.d]}</span>
                  <span className="text-c-texte-2 tabular-nums">{retour.a} %</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-c-champ">
                  <i className="ap-de block h-full rounded-full bg-c-accent" style={{ "--de": `${retour.de}%`, "--a": `${retour.a}%`, width: `${retour.a}%` } as CSSProperties} />
                </div>
              </div>
            </div>
          ) : (
            <Fin
              avant={avant}
              apres={score}
              suite={
                <>
                  <button type="button" className={CONTOUR} onClick={quitter}>
                    {A.terminer}
                  </button>
                  {encore > 0 && (
                    <button
                      type="button"
                      className={PLEIN}
                      onClick={() => {
                        setAvant(score);
                        setQuestions(null);
                        void charger();
                      }}
                    >
                      {A.encore(encore)}
                    </button>
                  )}
                </>
              }
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
