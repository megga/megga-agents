"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ActionsFenetre, BOUTON, BOUTON2, BOUTON2_FEN, Fenetre } from "@/components/clone/fenetre";
import { flechesRadio } from "@/components/clone/glisse";
import type { Portrait } from "@/lib/clone-accueil";
import { confirmationDe, DOMAINES_REGLE, type DomaineRegle, domaineRegle, etatRegle, lieuRegle, motifDe, REGLE_MAX } from "@/lib/clone-regles";
import { TC } from "@/lib/textes-clone";
import { OCCUPE, OCCUPE_LIEN, poster } from "./gestes";
import { PUCE } from "./journal/fenetre-routine";

// Les règles du titulaire dans le Portrait : ce que chacune fait vraiment (elle bloque, elle attend sa réponse, elle guide), la
// réponse sur les mots que le clone en a tirés, et l'ajout d'une règle à la main. Corriger le texte et retirer une règle restent
// les gestes communs du Portrait (gestes.tsx).

const R = TC.regles;
type Regle = Portrait["regles"][number];
const SOUCI = "text-[14px] leading-5 text-c-texte-2";
const LIB = "text-[13px] leading-[18px] font-medium text-c-texte-2";
const AIDE = "text-[13px] leading-[18px] text-c-texte-2";
const CHAMP =
  "box-border w-full rounded-[14px] border-0 bg-c-champ-5 px-3.5 py-2.5 text-[15px] leading-[22px] text-c-texte outline-none placeholder:text-c-texte-3 [html:not(.souris)_&:focus-visible]:shadow-[inset_0_0_0_var(--fin)_var(--c-texte-3)]";
const LIEUX: readonly (DomaineRegle | null)[] = [null, ...DOMAINES_REGLE];
const RELIRE_MS = 3_000;
const RELIRE_FOIS = 20;

/** Tant que le clone cherche les mots d'une règle, le portrait est relu, une minute au plus par règle nouvelle. */
export function useGuetterRegles(portrait: Portrait, relire: () => Promise<unknown>) {
  const attendues = portrait.regles
    .filter((r) => r.active && etatRegle(r).etat === "attente")
    .map((r) => r.id)
    .join(",");
  useEffect(() => {
    if (!attendues) return;
    let n = 0;
    const t = setInterval(() => {
      if (++n > RELIRE_FOIS) clearInterval(t);
      else if (document.visibilityState === "visible") void relire();
    }, RELIRE_MS);
    return () => clearInterval(t);
  }, [attendues, relire]);
}

/** Sous le texte d'une règle : ce qu'elle fait, et la réponse attendue. Rien pour une façon d'écrire apprise. */
export function SuiteRegle({ regle, relire }: { regle: Regle; relire: () => Promise<unknown> }) {
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const [mots, setMots] = useState(false);
  const e = etatRegle(regle);
  // La réponse retire les boutons : le focus resté sans place va à la règle, pas au début de la page.
  const racine = useRef<HTMLDivElement>(null);
  const repondu = useRef(false);
  useEffect(() => {
    if (!repondu.current || mots) return;
    const t = requestAnimationFrame(() => {
      repondu.current = false;
      if (document.activeElement === document.body) racine.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(t);
  }, [e.etat, mots]);
  if (e.etat === "preference") return null;
  const repondre = async (corps: { decision: "consigne" } | ReturnType<typeof confirmationDe>) => {
    if (occupe) return;
    setOccupe(true);
    setSouci(null);
    try {
      const r = await poster(`/api/clone/regles/${regle.id}`, corps);
      if (!r.ok) setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
      else repondu.current = true;
      await relire();
    } finally {
      setOccupe(false);
    }
  };
  const lieu = R.lieux[lieuRegle(regle)];
  const dit = e.etat === "active" ? lieu.refuse(e.mots.join(", ")) : e.etat === "proposee" ? `${R.trouves(e.mots.join(", "))} ${lieu.attend}` : R[e.etat];
  return (
    <div ref={racine} tabIndex={-1} className="flex w-full flex-col gap-2 outline-none" data-testid={`regle-${regle.id}`} data-etat={e.etat}>
      <span className={`${AIDE} [overflow-wrap:anywhere]`} role="status">{dit}</span>
      {e.etat === "proposee" ? (
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <button type="button" aria-disabled={occupe} className={`mr-auto text-[14px] font-medium text-c-texte-2 hover:text-c-texte ${OCCUPE_LIEN}`} onClick={() => void repondre({ decision: "consigne" })}>{R.rienBloquer}</button>
          <button type="button" aria-disabled={occupe} className={`${BOUTON2} ${OCCUPE}`} onClick={() => !occupe && setMots(true)}>{R.changer}</button>
          <button type="button" aria-disabled={occupe} className={`${BOUTON} ${OCCUPE}`} onClick={() => void repondre(confirmationDe(regle))}>{R.confirmer}</button>
        </div>
      ) : e.etat === "consigne" ? (
        <button type="button" className="self-start text-[13px] font-medium text-c-texte-2 hover:text-c-texte" onClick={() => setMots(true)}>{R.choisir}</button>
      ) : null}
      <span role="alert" className={souci ? SOUCI : "sr-only"}>{souci}</span>
      {mots && <FenetreRegle regle={regle} fermer={() => setMots(false)} relire={() => ((repondu.current = true), relire())} />}
    </div>
  );
}

/** « Ajouter une règle », sous les règles du Portrait. */
export function AjouterRegle({ relire }: { relire: () => Promise<unknown> }) {
  const [ouvert, setOuvert] = useState(false);
  return (
    <>
      <button type="button" className={`${BOUTON2} mt-1 ml-2 self-start`} onClick={() => setOuvert(true)}>{R.ajouter}</button>
      {ouvert && <FenetreRegle regle={null} fermer={() => setOuvert(false)} relire={relire} />}
    </>
  );
}

/** Une règle à ajouter (regle nulle), ou les mots d'une règle déjà dite. Rien n'est gardé avant le bouton. */
export function FenetreRegle({ regle, fermer, relire }: { regle: Regle | null; fermer: () => void; relire: () => Promise<unknown> }) {
  const id = useId();
  const depart = regle ? etatRegle(regle) : null;
  const [texte, setTexte] = useState("");
  const [lieu, setLieu] = useState<DomaineRegle | null>(regle ? domaineRegle(regle) : null);
  const [mots, setMots] = useState(depart && "mots" in depart ? depart.mots.join(", ") : "");
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const envoi = useRef(false);
  // Une règle déjà dite se confirme avec des mots ; une nouvelle peut s'en passer : le clone les cherche.
  const pret = regle ? !!mots.trim() : !!texte.trim();

  async function garder() {
    if (envoi.current || !pret) return;
    if (motifDe(mots) === null) return setSouci(R.motsRefuses);
    envoi.current = true;
    setOccupe(true);
    setSouci(null);
    try {
      const r = await poster(regle ? `/api/clone/regles/${regle.id}` : "/api/clone/regles", regle ? { decision: "accepter", mots, domaine: lieu } : { texte: texte.trim(), mots, domaine: lieu });
      if (!r.ok) return setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
      await relire();
      fermer();
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  }

  return (
    <Fenetre ouvert large fermer={() => !occupe && fermer()} titre={regle ? R.titreMots : R.ajouter} sous={regle?.texte} classe="max-h-[calc(100dvh-64px)] gap-5 overflow-y-auto max-[700px]:p-[22px]">
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          void garder();
        }}
      >
        {!regle && (
          <label className="flex flex-col gap-2">
            <span className={LIB}>{R.texte}</span>
            <textarea value={texte} readOnly={occupe} maxLength={REGLE_MAX} placeholder={R.exemple} onChange={(e) => setTexte(e.target.value)} className={`${CHAMP} max-h-[180px] min-h-[72px] resize-none`} />
          </label>
        )}
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-mots`} className={LIB}>{regle ? R.mots : R.motsFacultatifs}</label>
          <input id={`${id}-mots`} aria-describedby={`${id}-aide`} value={mots} readOnly={occupe} maxLength={300} placeholder={R.exempleMots} onChange={(e) => (setMots(e.target.value), setSouci(null))} className={CHAMP} />
          <span id={`${id}-aide`} className={AIDE}>{regle || mots.trim() ? `${R.separer} ${R.lieux[lieu ?? "partout"].sera}` : R.aideMotsFacultatifs}</span>
        </div>
        <div role="radiogroup" aria-label={R.ou} aria-describedby={`${id}-ou`} className="flex flex-col gap-2" onKeyDown={(e) => !occupe && flechesRadio(e, LIEUX, LIEUX.indexOf(lieu), setLieu)}>
          <span className={LIB} aria-hidden>{R.ou}</span>
          <div className="flex flex-wrap gap-1.5">
            {LIEUX.map((l) => (
              <button
                key={l ?? "partout"}
                type="button"
                role="radio"
                aria-checked={l === lieu}
                tabIndex={l === lieu ? 0 : -1}
                onClick={() => !occupe && setLieu(l)}
                className={`${PUCE} ${l === lieu ? "bg-c-accent text-white" : "bg-c-champ-5 text-c-texte-2 hover:bg-c-trait hover:text-c-texte"}`}
              >
                {l ? TC.domaines[l] : R.partout}
              </button>
            ))}
          </div>
          <span id={`${id}-ou`} className={AIDE}>{R.aideOu}</span>
        </div>
        <span role="alert" className={souci ? SOUCI : "sr-only"}>{souci}</span>
        <ActionsFenetre>
          <button type="button" className={BOUTON2_FEN} disabled={occupe} onClick={fermer}>{TC.annuler}</button>
          <button type="submit" className={BOUTON} disabled={occupe || !pret}>{regle ? R.confirmer : R.ajouterCourt}</button>
        </ActionsFenetre>
      </form>
    </Fenetre>
  );
}
