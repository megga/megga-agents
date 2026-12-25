"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAgents } from "@/components/clone/agents";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { AvisHorsLigne } from "@/components/clone/etats";
import { ActionsFenetre, BOUTON, BOUTON2_FEN, Fenetre } from "@/components/clone/fenetre";
import { IconeClone } from "@/components/clone/icones";
import { GROUPE, GROUPE_TITRE, R_CARTE, R_LIGNE, R_PETIT, R_TXT, R_VAL } from "@/components/clone/styles";
import { PREMIER } from "@/lib/clone-agents";
import { type EtatPause, estEtatPause } from "@/lib/clone-pause";
import { TC } from "@/lib/textes-clone";
import { lireJson, OCCUPE } from "./gestes";

// La pause du clone par son titulaire : sa ligne dans Réglages, Général, sa confirmation, qui dit ce qui s'arrête et ce qui
// continue (lu dans le moteur : autonomie.ts, mains.ts, routines.ts, reprise.ts, validation.ts), et son bandeau dans les
// conversations. Mettre en pause se confirme ; reprendre se fait au clic. Arrêté par MEGGA, rien ne se reprend d'ici : la porte
// le refuse, et l'écran ne le propose pas.

const P = TC.pause;

/** La pause posée ou levée à la porte ; un refus rend son souci, et l'état relu quand la porte le donne. */
async function changer(pause: boolean): Promise<{ etat: EtatPause } | { souci: string; etat: EtatPause | null }> {
  const r = await fetch(`/api/clone/agents/${PREMIER}/etat`, {
    method: "PUT",
    headers: { "content-type": "application/json", ...enteteCompte() },
    body: JSON.stringify({ pause }),
  }).catch(() => null);
  if (r?.ok) return { etat: pause ? "pause" : "marche" };
  const c = (await r?.json().catch(() => null)) as { erreur?: unknown } | null | undefined;
  const lu = await lireJson<{ etat?: unknown }>("/api/clone/pause");
  return { souci: typeof c?.erreur === "string" ? c.erreur : TC.erreurGenerale, etat: estEtatPause(lu?.etat) ? lu.etat : null };
}

/** Une liste de la confirmation : son titre, puis une phrase par ligne. */
function Liste({ titre, lignes }: { titre: string; lignes: readonly string[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <b className="text-[14.5px] leading-[21px] font-medium text-c-texte">{titre}</b>
      <ul className="m-0 flex list-disc flex-col gap-1.5 pl-[18px] text-[14px] leading-5 text-c-texte-2">
        {lignes.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </div>
  );
}

/** Ce que dit la confirmation, à part pour les essais. */
export function CeQuiChange() {
  return (
    <>
      <Liste titre={P.sArrete} lignes={P.arrets} />
      <Liste titre={P.continue} lignes={P.suites} />
    </>
  );
}

/** Réglages, Général : l'état du clone et son geste. initial : lu avec la page ; null, la porte n'a pas répondu, il est relu. */
export function LignePause({ initial }: { initial: EtatPause | null }) {
  const router = useRouter();
  const { relire } = useAgents();
  const [etat, setEtat] = useState(initial);
  // La page relue (router.refresh) rend un nouvel état : il remplace celui montré, sans remonter la ligne, qui garderait mal le focus.
  const [vu, setVu] = useState(initial);
  if (initial !== vu) {
    setVu(initial);
    if (initial) setEtat(initial);
  }
  const [ouvert, setOuvert] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  useEffect(() => {
    if (initial) return;
    void lireJson<{ etat?: unknown }>("/api/clone/pause").then((c) => estEtatPause(c?.etat) && setEtat(c.etat));
  }, [initial]);

  async function faire(pause: boolean) {
    if (occupe) return;
    setOccupe(true);
    setSouci(null);
    const r = await changer(pause);
    if (r.etat) setEtat(r.etat);
    setSouci("souci" in r ? r.souci : null);
    setOccupe(false);
    setOuvert(false);
    // La barre et le bandeau des conversations disent le nouvel état.
    void relire();
    router.refresh();
  }

  return (
    <section className={GROUPE} aria-labelledby="g-clone">
      <h3 id="g-clone" className={GROUPE_TITRE}>{TC.votreClone}</h3>
      <div className={R_CARTE}>
        <div className={R_LIGNE} data-testid="pause-clone" data-etat={etat ?? "inconnu"}>
          <span className={R_TXT}>
            {P.ligne}
            <span className={R_VAL} role="status">{souci ?? (etat ? P.etats[etat] : P.inconnu)}</span>
          </span>
          {etat === "megga" ? (
            <Link href="/clone/reglages/aide" className={`${R_PETIT} inline-flex items-center no-underline`}>{TC.sectionsReglages.aide}</Link>
          ) : etat === "pause" ? (
            <button type="button" aria-disabled={occupe} className={`${R_PETIT} ${OCCUPE}`} onClick={() => void faire(false)}>{P.reprendre}</button>
          ) : (
            <button type="button" aria-disabled={occupe} className={`${R_PETIT} ${OCCUPE}`} onClick={() => !occupe && setOuvert(true)}>{P.mettre}</button>
          )}
        </div>
      </div>
      <Fenetre large ouvert={ouvert} fermer={() => !occupe && setOuvert(false)} titre={P.question} classe="max-h-[calc(100dvh-32px)] overflow-y-auto">
        <CeQuiChange />
        <ActionsFenetre>
          <button type="button" className={BOUTON2_FEN} disabled={occupe} onClick={() => setOuvert(false)}>{TC.annuler}</button>
          <button type="button" className={BOUTON} disabled={occupe} onClick={() => void faire(true)}>{P.mettre}</button>
        </ActionsFenetre>
      </Fenetre>
    </section>
  );
}

/**
 * Le bandeau des conversations (la toile, Main, .avis) : le clone en pause, avec « Reprendre » ; arrêté par MEGGA, avec le chemin
 * de l'aide. La pause arrête aussi les actions des agents : il est dans leurs conversations.
 */
export function AvisPause({ etat }: { etat: Exclude<EtatPause, "marche"> }) {
  const router = useRouter();
  const { relire } = useAgents();
  const [occupe, setOccupe] = useState(false);
  const [repris, setRepris] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  if (repris) return <AvisHorsLigne />;

  async function reprendre() {
    if (occupe) return;
    setOccupe(true);
    setSouci(null);
    const r = await changer(false);
    setOccupe(false);
    if ("souci" in r) setSouci(r.souci);
    else setRepris(true);
    void relire();
    router.refresh();
  }

  return (
    <div className="flex-none px-6 pt-3 @max-[700px]:px-3 @max-[700px]:pt-2" data-testid="avis-pause">
      <div className="mx-auto flex max-w-[720px] flex-wrap items-center gap-x-3.5 gap-y-2 rounded-[16px] bg-c-souci py-3 pr-3 pl-[18px] text-c-texte @max-[700px]:gap-y-1.5 @max-[700px]:pr-2.5 @max-[700px]:pb-2.5 @max-[700px]:pl-3.5">
        <div className="flex min-w-0 flex-[1_1_260px] items-center gap-3.5">
          <IconeClone nom="avis" className="size-[22px] flex-none text-c-avis" />
          <p role="status" className="m-0 min-w-0 flex-1 text-[14.5px] leading-[21px]">{souci ?? P.avis[etat]}</p>
        </div>
        {etat === "pause" ? (
          <button type="button" aria-disabled={occupe} onClick={() => void reprendre()} className={`${BOUTON} ml-auto ${OCCUPE}`}>{P.reprendre}</button>
        ) : (
          <Link href="/clone/reglages/aide" className={`${BOUTON} ml-auto inline-flex items-center no-underline`}>{TC.sectionsReglages.aide}</Link>
        )}
      </div>
    </div>
  );
}
