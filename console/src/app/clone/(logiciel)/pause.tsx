"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { useAgents } from "@/components/clone/agents";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { AvisHorsLigne } from "@/components/clone/etats";
import { BOUTON } from "@/components/clone/fenetre";
import { IconeClone } from "@/components/clone/icones";
import { GROUPE, GROUPE_TITRE, R_CARTE, R_LIGNE, R_PETIT, R_TXT, R_VAL } from "@/components/clone/styles";
import { PREMIER } from "@/lib/clone-agents";
import { type EtatPause, estEtatPause } from "@/lib/clone-pause";
import { TC } from "@/lib/textes-clone";
import { lireJson, OCCUPE } from "./gestes";

// La pause du clone par son titulaire : sa ligne dans Réglages, Général, avec ce qui s'arrête, ce qui est perdu et ce qui
// continue (lu dans le moteur : autonomie.ts, mains.ts, arret.ts, routines.ts, reprise.ts, validation.ts), et son bandeau dans les
// conversations. Mettre en pause et reprendre se font au clic, sans confirmation (choix de Julien du 29.11.2026, écrit dans
// api/clone/agents/[id]/etat/route.ts) : ce que la pause fait perdre se lit donc avant le geste, sur la ligne. Arrêté par MEGGA,
// rien ne se reprend d'ici : la porte le refuse, et l'écran ne le propose pas.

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

/** Ce que la pause arrête, ce qu'elle fait perdre et ce qui continue : toujours sous le geste, qui ne demande rien de plus. */
function CeQuiChange({ id }: { id: string }) {
  return (
    <div id={id} className="flex flex-col gap-2.5 px-3 pt-0.5 pb-2.5">
      {P.details.map((d) => (
        <p key={d.titre} className="m-0 text-[13px] leading-[19px] text-c-texte-2">
          <b className="block font-medium text-c-texte">{d.titre}</b>
          {d.texte}
        </p>
      ))}
    </div>
  );
}

/** L'état que cet écran vient de lire, dit à la barre : elle et le bandeau ne se contredisent pas. Pas lu : elle garde le sien. */
export function DireEtatClone({ etat }: { etat: EtatPause | null }) {
  const { direEtatClone } = useAgents();
  useEffect(() => {
    if (etat) direEtatClone(etat);
  }, [direEtatClone, etat]);
  return null;
}

/** Réglages, Général : l'état du clone et son geste. initial : lu avec la page ; null, la porte n'a pas répondu, il est relu. */
export function LignePause({ initial }: { initial: EtatPause | null }) {
  const router = useRouter();
  const { relire } = useAgents();
  const details = useId();
  const [etat, setEtat] = useState(initial);
  // La page relue (router.refresh) rend un nouvel état : il remplace celui montré, sans remonter la ligne, qui garderait mal le focus.
  const [vu, setVu] = useState(initial);
  if (initial !== vu) {
    setVu(initial);
    if (initial) setEtat(initial);
  }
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
    // La barre et le bandeau des conversations disent le nouvel état.
    void relire();
    router.refresh();
  }

  return (
    <section className={GROUPE} aria-labelledby="g-clone">
      <h3 id="g-clone" className={GROUPE_TITRE}>{TC.votreClone}</h3>
      <DireEtatClone etat={etat} />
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
            <button type="button" aria-disabled={occupe} aria-describedby={details} className={`${R_PETIT} ${OCCUPE}`} onClick={() => void faire(true)}>{P.mettre}</button>
          )}
        </div>
        {etat !== "megga" && <CeQuiChange id={details} />}
      </div>
    </section>
  );
}

/**
 * Le bandeau des conversations (la toile, Main, .avis) : le clone en pause, avec « Reprendre » ; arrêté par MEGGA, avec le chemin
 * de l'aide. La pause arrête aussi les actions des agents : il est dans leurs conversations.
 */
export function AvisPause({ etat }: { etat: Exclude<EtatPause, "marche"> }) {
  const router = useRouter();
  const { relire, direEtatClone } = useAgents();
  const [occupe, setOccupe] = useState(false);
  const [repris, setRepris] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  // Quittée, la conversation garde ses états (cacheComponents) : une pause remise ailleurs doit retrouver son bandeau au retour.
  useEffect(() => () => setRepris(false), []);
  if (repris) return <AvisHorsLigne />;

  async function reprendre() {
    if (occupe) return;
    setOccupe(true);
    setSouci(null);
    const r = await changer(false);
    setOccupe(false);
    if (r.etat) direEtatClone(r.etat);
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
