"use client";

import Link from "next/link";
import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { VisageClone } from "@/components/clone/mascotte";
import { courbe, DIMENSIONS, type EtatApprentissage, ecart, fine, fr, questionsPossibles, signe } from "@/lib/clone-apprentissage";
import { TC } from "@/lib/textes-clone";
import { Confirmer, CONTOUR, lireJson, PLEIN, PLEIN_BLEU, poster } from "../gestes";
import { useCompte } from "./compte";
import { Partie } from "./partie";
import { Seance } from "./seance";

// Apprendre (docs/clone-agent/20-learning.md) : la maquette de Thomas reprise dans la toile du logiciel (Apprendre.dc.html).
// Le learning score dans sa jauge, le prochain pas, ce que le clone sait, les 90 derniers jours, et ce que le mode Learning
// observe. Les deux voies se jouent dans un bento : une séance de questions, ou une partie de « Qui a écrit ça ? ». Les
// interrupteurs s'appliquent dès le geste ; seul l'oubli de l'écran se confirme.

const A = TC.apprendre;
const CARTE = "flex flex-col gap-3.5 rounded-[18px] bg-c-carte p-5 text-c-texte @max-[700px]:p-[18px]";
const H2 = "m-0 text-[16px] font-medium leading-[22px]";
const VAL = "block text-[13px] leading-[18px] text-c-texte-3";
const PUCE = "rounded-full bg-c-champ px-3 py-1.5 text-[13px] leading-[18px] font-medium tabular-nums";

/** Un interrupteur : il s'applique dès le geste (règle de Julien du 26.11.2026). */
export function Interrupteur({ coche, libelle, basculer, occupe = false }: { coche: boolean; libelle: string; basculer: () => void; occupe?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={coche}
      aria-label={libelle}
      disabled={occupe}
      onClick={basculer}
      className={`group/inter relative h-7 w-[46px] flex-none rounded-full transition-colors duration-[250ms] ${coche ? "bg-c-accent" : "bg-c-trait"}`}
    >
      <i
        className={`absolute top-[3px] left-[3px] h-[22px] w-[22px] rounded-full bg-white transition-transform duration-[350ms] ease-[cubic-bezier(.34,1.3,.64,1)] group-active/inter:w-[26px] ${coche ? "translate-x-[18px] group-active/inter:translate-x-[14px]" : ""}`}
      />
    </button>
  );
}

/** D'où grandit un bento : le bouton cliqué, par rapport au centre de l'écran. */
const departDe = (el: Element | null) => {
  if (!el) return "";
  const r = el.getBoundingClientRect();
  return `translate(${Math.round(r.left + r.width / 2 - window.innerWidth / 2)}px, ${Math.round(r.top + r.height / 2 - window.innerHeight / 2)}px)`;
};

export function EcranApprendre({ initial }: { initial: EtatApprentissage }) {
  const [etat, setEtat] = useState(initial);
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const [oubli, setOubli] = useState(false);
  const [bento, setBento] = useState<{ genre: "questions" | "partie"; depart: string } | null>(null);
  // Le gain de la dernière réponse ou partie, qui monte au-dessus du score (une clé neuve le rejoue).
  const [gain, setGain] = useState<{ cle: number; x: number } | null>(null);
  const affiche = useCompte(etat.score);

  // L'état montré, pour comparer le score relu sans attendre le rendu suivant.
  const vu = useRef(etat);
  useEffect(() => {
    vu.current = etat;
  }, [etat]);

  const relire = useCallback(async () => {
    const e = await lireJson<EtatApprentissage>("/api/clone/apprentissage");
    if (e) {
      const x = ecart(vu.current.score, e.score);
      if (x > 0) setGain({ cle: Date.now(), x });
      vu.current = e;
      setEtat(e);
    }
    return e;
  }, []);

  const regler = async (corps: { actif?: boolean; canaux?: { comptes?: boolean; ecran?: boolean } }, provisoire: EtatApprentissage) => {
    setSouci(null);
    setEtat(provisoire);
    setOccupe(true);
    try {
      const r = await fetch("/api/clone/apprentissage", { method: "PUT", headers: { "content-type": "application/json", ...enteteCompte() }, body: JSON.stringify(corps) }).catch(() => null);
      const e = r?.ok ? ((await r.json().catch(() => null)) as EtatApprentissage | null) : null;
      if (e) setEtat(e);
      else {
        setSouci(TC.erreurGenerale);
        await relire();
      }
    } finally {
      setOccupe(false);
    }
  };

  const nQ = questionsPossibles(etat);
  const jeuOuvert = etat.jeu.boite && etat.jeu.restantes > 0;
  const ouvrir = (genre: "questions" | "partie") => (ev: React.MouseEvent) => setBento({ genre, depart: departDe(ev.currentTarget) });
  const dQ = A.noms[etat.prochainPas.dimension];
  // Le prochain pas : là où apprendre rapporte le plus maintenant (le moteur le choisit), en un geste.
  const pas: { val: string; bouton: string; agir?: (ev: React.MouseEvent) => void; lien?: string; bleu?: boolean } = (() => {
    switch (etat.prochainPas.geste) {
      case "jeu":
        return { val: `« ${TC.jeu} »`, bouton: A.jouer, agir: ouvrir("partie") };
      case "questions":
        return { val: dQ, bouton: A.repondre(nQ), agir: ouvrir("questions") };
      case "activer":
        return { val: A.mode, bouton: A.allumer, agir: () => void regler({ actif: true }, { ...etat, actif: true }) };
      case "ecran":
        return { val: A.ecran, bouton: A.allumer, agir: () => void regler({ canaux: { ecran: true } }, { ...etat, canaux: { ...etat.canaux, ecran: true } }) };
      case "valider":
        return { val: dQ, bouton: A.valider, lien: "/clone/a-valider" };
      case "sources":
        return { val: dQ, bouton: A.sources, lien: "/clone/reglages/applications/gmail" };
      default:
        return { val: A.boite, bouton: A.connecter, lien: "/clone/reglages/applications", bleu: true };
    }
  })();
  // L'autre voie, quand elle est ouverte : les questions, ou le jeu.
  const second =
    etat.prochainPas.geste !== "questions" && nQ > 0 ? { bouton: A.repondre(nQ), agir: ouvrir("questions") } : etat.prochainPas.geste === "questions" && jeuOuvert ? { bouton: A.jouer, agir: ouvrir("partie") } : null;

  const { trait, aire } = courbe(etat.historique);
  const ilYa = etat.tendance;
  const c = 2 * Math.PI * 96;
  // La grille de la planche (.a-grille) : deux colonnes, sans courbe l'observation prend sa place. Une seule colonne sous 900 px
  // de large, pas 700 comme la planche : entre les deux, barre ouverte, la colonne de droite n'aurait plus que quelques dizaines de
  // points (la planche n'est dessinée qu'à 1280 et 390).
  const grille = trait
    ? "[grid-template-areas:'score_dims'_'pas_histo'_'obs_obs'] @max-[900px]:[grid-template-areas:'score'_'pas'_'dims'_'histo'_'obs']"
    : "[grid-template-areas:'score_dims'_'pas_obs'] @max-[900px]:[grid-template-areas:'score'_'pas'_'dims'_'obs']";

  return (
    <>
      <div
        className={`grid grid-cols-[360px_minmax(0,1fr)] gap-4 @max-[900px]:grid-cols-[minmax(0,1fr)] ${grille}`}
        data-testid="apprendre"
      >
        <section className={`${CARTE} [grid-area:score]`} aria-label={A.mode}>
          <div className="flex items-center justify-between gap-3.5">
            <div>
              <h2 className={H2}>{A.mode}</h2>
              <span className={VAL}>{etat.actif ? A.jours(etat.joursApprentissage) : A.eteint}</span>
            </div>
            <Interrupteur coche={etat.actif} libelle={A.mode} occupe={occupe} basculer={() => regler({ actif: !etat.actif }, { ...etat, actif: !etat.actif })} />
          </div>
          <div className="relative m-auto grid size-[220px] place-items-center @max-[700px]:size-[200px]">
            <svg className="absolute inset-0 size-full -rotate-90" viewBox="0 0 220 220" aria-hidden="true">
              <circle cx="110" cy="110" r="96" fill="none" strokeWidth="14" stroke="var(--c-champ)" />
              <circle
                className="ap-arc"
                cx="110"
                cy="110"
                r="96"
                fill="none"
                strokeWidth="14"
                strokeLinecap="round"
                stroke={etat.actif ? "var(--c-accent)" : "var(--c-texte-3)"}
                strokeDasharray={c.toFixed(2)}
                strokeDashoffset={(c * (1 - etat.score / 100)).toFixed(2)}
              />
            </svg>
            <div className="relative text-center">
              {gain && (
                <span key={gain.cle} className="ap-gain pointer-events-none absolute -top-4 left-1/2 -translate-x-1/2 text-[18px] leading-[22px] font-bold whitespace-nowrap text-c-vert-vif">
                  {signe(gain.x)}
                </span>
              )}
              <div className="text-[48px] leading-[52px] font-bold tracking-[-1.5px] tabular-nums @max-[700px]:text-[44px] @max-[700px]:leading-[48px]" data-testid="score">
                {fr(affiche, Math.abs(affiche - etat.score) < 0.05)}
                <small className="text-[24px] tracking-normal"> %</small>
              </div>
              <div className="text-[13px] leading-[18px] font-medium text-c-texte-2">{A.libelle}</div>
            </div>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {etat.erosion > 0 ? (
              <span className={`${PUCE} text-c-ambre`}>{A.erosion(fr(etat.erosion), etat.erosion >= 2)}</span>
            ) : ilYa > 0 ? (
              <span className={`${PUCE} text-c-vert-vif`}>{A.semaine(signe(ilYa))}</span>
            ) : null}
            <span className={PUCE}>{A.plafond}</span>
          </div>
        </section>

        <section className={`${CARTE} justify-center [grid-area:pas]`} aria-label={A.prochainPas}>
          <div className="flex items-center gap-3.5">
            <VisageClone className="size-14" />
            <div>
              <h2 className={H2}>{A.prochainPas}</h2>
              <span className="block text-[14px] leading-5 text-c-texte-2">{fine(pas.val)}</span>
            </div>
          </div>
          {pas.lien ? (
            <Link href={pas.lien} className={`${pas.bleu ? PLEIN_BLEU : PLEIN} inline-flex w-full items-center justify-center`}>
              {pas.bouton}
            </Link>
          ) : (
            <button type="button" className={`${PLEIN} w-full`} disabled={occupe} onClick={pas.agir}>
              {pas.bouton}
            </button>
          )}
          {second && (
            <button type="button" className={`${CONTOUR} -mt-1.5 w-full`} onClick={second.agir}>
              {second.bouton}
            </button>
          )}
          {souci && (
            <span role="status" className="text-center text-[14px] text-muted-ink">
              {souci}
            </span>
          )}
        </section>

        <section className={`${CARTE} [grid-area:dims]`} aria-label={A.sait}>
          <h2 className={H2}>{A.sait}</h2>
          <div className="flex flex-col gap-3.5">
            {DIMENSIONS.map((d) => (
              <div key={d}>
                <div className="flex items-center justify-between gap-3.5 text-[14px] leading-5">
                  <span>{A.noms[d]}</span>
                  <span className="text-c-texte-2 tabular-nums">{etat.dimensions[d]} %</span>
                </div>
                <span className={VAL}>{A.aides[d]}</span>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-c-champ">
                  <i className="ap-barre block h-full rounded-full" style={{ width: `${etat.dimensions[d]}%`, background: etat.actif ? "var(--c-accent)" : "var(--c-texte-3)" }} />
                </div>
              </div>
            ))}
          </div>
        </section>

        {trait && (
          <section className={`${CARTE} [grid-area:histo]`} aria-label={A.jours90}>
            <h2 className={H2}>{A.jours90}</h2>
            <svg className="ap-courbe block h-24 w-full" viewBox="0 0 300 96" preserveAspectRatio="none" aria-hidden="true">
              <path d={aire} style={{ d: `path('${aire}')` } as CSSProperties} fill="var(--c-accent-doux)" />
              <path d={trait} style={{ d: `path('${trait}')` } as CSSProperties} fill="none" stroke="var(--c-accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </svg>
          </section>
        )}

        <section className={`${CARTE} [grid-area:obs]`} aria-label={A.observe}>
          <h2 className={H2}>{A.observe}</h2>
          <div className={`grid gap-x-14 gap-y-3.5 ${trait ? "grid-cols-[320px_minmax(0,1fr)] @max-[900px]:grid-cols-[minmax(0,1fr)]" : "grid-cols-[minmax(0,1fr)]"}`}>
            <div className="flex items-center gap-3.5">
              <span className="flex min-w-0 flex-1 flex-col text-[14.5px] leading-[21px]">
                {A.comptes}
                <span className={VAL}>{A.comptesVal}</span>
              </span>
              <Interrupteur
                coche={etat.canaux.comptes}
                libelle={A.comptes}
                occupe={occupe}
                basculer={() => regler({ canaux: { comptes: !etat.canaux.comptes } }, { ...etat, canaux: { ...etat.canaux, comptes: !etat.canaux.comptes } })}
              />
            </div>
            <div className="group flex items-center gap-3.5">
              <span className="flex min-w-0 flex-1 flex-col text-[14.5px] leading-[21px]">
                {A.ecran}
                <span className={VAL}>{A.ecranVal}</span>
              </span>
              {etat.ecranObserve && (
                <button
                  type="button"
                  className={`${CONTOUR} opacity-0 transition-opacity duration-200 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100`}
                  onClick={() => setOubli(true)}
                >
                  {A.oublier}
                </button>
              )}
              <Interrupteur
                coche={etat.canaux.ecran}
                libelle={A.ecran}
                occupe={occupe}
                basculer={() => regler({ canaux: { ecran: !etat.canaux.ecran } }, { ...etat, canaux: { ...etat.canaux, ecran: !etat.canaux.ecran } })}
              />
            </div>
          </div>
        </section>
      </div>

      <Confirmer
        question={A.oublierConfirmer}
        action={A.oublier}
        ouvert={oubli}
        fermer={() => setOubli(false)}
        faire={async () => {
          setSouci(null);
          const r = await poster("/api/clone/apprentissage", { geste: "oublier-ecran" });
          if (r.ok) setEtat(r.corps as unknown as EtatApprentissage);
          else setSouci(TC.erreurGenerale);
        }}
      />

      {bento?.genre === "questions" && <Seance etat={etat} depart={bento.depart} fermer={() => setBento(null)} relire={relire} />}
      {bento?.genre === "partie" && <Partie etat={etat} depart={bento.depart} fermer={() => setBento(null)} relire={relire} />}
    </>
  );
}
