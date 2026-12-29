"use client";

import { useState, useSyncExternalStore } from "react";
import { ActionsFenetre, Fenetre } from "@/components/clone/fenetre";
import { BOUTON, BOUTON2_FEN, GROUPE, GROUPE_TITRE, R_LIGNE, R_TXT, R_VAL } from "@/components/clone/styles";
import { lienParrainage, type VueParrainageClone } from "@/lib/parrainage";
import { TC } from "@/lib/textes-clone";
import { nombre, rien } from "../argent-commun";

// Réglages, Forfait et crédits, le parrainage (la toile, Reglages, .pp-carte ; docs/parrainage.md) : une carte cadeau qui dit
// ce que chacun reçoit, au premier abonnement de la personne invitée ; « Inviter quelqu'un » ; ce que le parrainage a rapporté,
// en nombres, jamais qui. La fenêtre de la toile a aussi une adresse e-mail et « Envoyer l'invitation » : le clone n'envoie
// pas d'invitation (aucune route, aucun texte d'e-mail dans la toile) : la fenêtre garde le lien à copier, devenu son geste.
// Un code suspendu par MEGGA ne s'invite plus : la carte le dit à la place, sans bouton.

const F = TC.forfait;

/** Le paquet emballé de la toile, qui dépasse de la carte (dessin recopié de la planche). */
function Cadeau() {
  return (
    <svg className="pp-cadeau" viewBox="0 0 180 150" aria-hidden>
      <defs>
        <pattern id="pp-motif" width="22" height="22" patternUnits="userSpaceOnUse" patternTransform="rotate(14)">
          <rect width="22" height="22" fill="#D2372D" />
          <path d="M6 1.8l1.2 2.9 2.9 1.2-2.9 1.2L6 10 4.8 7.1 1.9 5.9l2.9-1.2z" fill="#FFFFFF" fillOpacity=".42" />
          <path d="M16.5 12.5v5M14 15h5" stroke="#FFFFFF" strokeOpacity=".26" strokeWidth="1.4" strokeLinecap="round" />
        </pattern>
      </defs>
      <g className="pp-eclats">
        <path className="pp-e1" d="M152 14l2.3 5 5 2.3-5 2.3-2.3 5-2.3-5-5-2.3 5-2.3z" fill="#F6C343" />
        <path className="pp-e2" d="M18 36l1.7 3.6 3.6 1.7-3.6 1.7L18 46.6l-1.7-3.6-3.6-1.7 3.6-1.7z" fill="#F08A80" />
        <path className="pp-e3" d="M168 76l1.4 3 3 1.4-3 1.4-1.4 3-1.4-3-3-1.4 3-1.4z" fill="#F6C343" />
      </g>
      <g className="pp-boite">
        <path d="M28 70h124v61a13 13 0 0 1-13 13H41a13 13 0 0 1-13-13z" fill="url(#pp-motif)" />
        <rect x="28" y="70" width="124" height="9" fill="#000000" fillOpacity=".12" />
        <rect x="81" y="70" width="18" height="74" fill="#F6C343" />
        <rect x="88" y="70" width="4" height="74" fill="#E3A92B" />
        <g className="pp-couvercle">
          <rect x="20" y="48" width="140" height="27" rx="10" fill="url(#pp-motif)" />
          <rect x="20" y="48" width="140" height="27" rx="10" fill="#FFFFFF" fillOpacity=".1" />
          <rect x="81" y="48" width="18" height="27" fill="#F6C343" />
          <rect x="88" y="48" width="4" height="27" fill="#E3A92B" />
          <path d="M90 48C78 30 58 24 54 34c-3.5 8.5 14 15 36 14z" fill="#F6C343" />
          <path d="M90 48c12-18 32-24 36-14 3.5 8.5-14 15-36 14z" fill="#F6C343" />
          <path d="M90 48C81 37 67 33 63.5 37.5c-2.5 3.5 10 9 26.5 10.5z" fill="#E3A92B" fillOpacity=".6" />
          <path d="M90 48c9-11 23-15 26.5-10.5 2.5 3.5-10 9-26.5 10.5z" fill="#E3A92B" fillOpacity=".6" />
          <rect x="83" y="41" width="14" height="13" rx="5" fill="#E3A92B" />
        </g>
      </g>
    </svg>
  );
}

/**
 * Le bloc du parrainage, sous les crédits épuisés (l'ordre de la toile). Rien sans la vue, ou sans ce que chacun reçoit : la
 * carte ne promet pas un nombre qu'elle ne connaît pas.
 */
export function BlocParrainage({ vue, origine }: { vue: VueParrainageClone | null; origine: string | null }) {
  const [ouvert, setOuvert] = useState(false);
  const [copie, setCopie] = useState(false);
  const [aLaMain, setALaMain] = useState(false);
  // L'adresse de la page quand le serveur ne connaît pas celle de l'espace client.
  const adresse = useSyncExternalStore(rien, () => window.location.origin, () => null);
  if (!vue || vue.credits.parrain === null || vue.credits.filleul === null) return null;
  const lien = vue.suspendu ? null : lienParrainage(origine ?? adresse, vue.lien_chemin, vue.code);
  const { parrain, filleul } = vue.credits;
  // Ce que le parrainage a rapporté : un abonnement récompensé vaut les crédits du parrain (constants côté clone).
  const offerts = vue.recompenses === null ? null : vue.recompenses * parrain;

  function ouvrir() {
    setCopie(false);
    setALaMain(false);
    setOuvert(true);
  }

  function copier() {
    if (!lien) return;
    // Sans presse-papiers (refusé, ou adresse non sécurisée : navigator.clipboard absent lève avant toute promesse), le lien se
    // montre, à sélectionner à la main. L'appel part dans le clic même : Safari ne copie que pendant le geste.
    const rate = () => {
      setCopie(false);
      setALaMain(true);
    };
    let ecrit: Promise<void>;
    try {
      ecrit = navigator.clipboard.writeText(lien);
    } catch {
      rate();
      return;
    }
    ecrit.then(() => {
      setCopie(true);
      setALaMain(false);
    }, rate);
  }

  return (
    <section className={GROUPE} aria-labelledby="f-parrainage" data-testid="parrainage">
      <h3 id="f-parrainage" className={GROUPE_TITRE}>{F.parrainage}</h3>
      <div className="pp-carte relative flex flex-col rounded-[18px] bg-c-carte p-1.5 text-c-texte">
        <div className="flex min-h-[140px] flex-col items-start justify-center gap-1 pt-4 pr-[224px] pb-3.5 pl-3 @max-[700px]:min-h-[132px] @max-[700px]:pt-[18px] @max-[700px]:pr-[128px] @max-[700px]:pl-2.5">
          {/* Un code suspendu ne promet plus rien : la phrase de la suspension seule. */}
          {!vue.suspendu && (
            <span className="text-[19px] leading-[26px] font-[600] tracking-[-0.4px] text-balance text-c-texte @max-[700px]:text-[17px] @max-[700px]:leading-[23px]">
              {F.parrainageTitre(nombre(filleul), nombre(parrain))}
            </span>
          )}
          <span className="text-[13.5px] leading-[19px] text-c-texte-2">{vue.suspendu ? TC.parrainageSuspendu : F.parrainageQuand}</span>
          {lien && (
            <button type="button" className={`${BOUTON} mt-3`} onClick={ouvrir}>
              {F.inviter}
            </button>
          )}
        </div>
        <Cadeau />
        <div className={R_LIGNE}>
          <span className={R_TXT}>
            {F.creditsOfferts}
            {vue.inscrits !== null && vue.recompenses !== null && <span className={R_VAL}>{F.parrainageNombres(nombre(vue.inscrits), vue.inscrits, nombre(vue.recompenses), vue.recompenses)}</span>}
          </span>
          <span className="flex-none pr-1 text-[15px] leading-5 font-medium text-c-texte tabular-nums">{offerts === null ? "-" : nombre(offerts)}</span>
        </div>
      </div>

      <Fenetre ouvert={ouvert && !!lien} fermer={() => setOuvert(false)} titre={F.inviter} large>
        {/* Toujours là, vide d'abord : les lecteurs d'écran annoncent ce qui s'y écrit (lien copié, ou copie refusée). */}
        <p role="status" className={aLaMain ? "m-0 -mb-2 text-[14px] leading-5 text-c-texte-2" : "sr-only"}>
          {aLaMain ? TC.copierALaMain : copie ? TC.lienCopie : ""}
        </p>
        {aLaMain && lien && (
          <p className="m-0 rounded-[10px] bg-c-creux px-3.5 py-2.5 text-[14.5px] leading-[21px] break-all text-c-texte select-all">{lien}</p>
        )}
        {/* Sans l'envoi par e-mail, « Copier le lien » prend la place du geste principal (« Envoyer l’invitation » dans la toile). */}
        <ActionsFenetre>
          <button type="button" className={BOUTON2_FEN} onClick={() => setOuvert(false)}>{TC.annuler}</button>
          <button type="button" className={BOUTON} onClick={copier}>
            {copie ? TC.lienCopie : TC.copierLien}
          </button>
        </ActionsFenetre>
      </Fenetre>
    </section>
  );
}
