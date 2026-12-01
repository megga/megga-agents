"use client";

import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { retenirCompteOnglet } from "@/components/clone/compte-onglet";
import { lienParrainage, vueClone, type VueParrainageClone } from "@/lib/parrainage";
import { TC } from "@/lib/textes-clone";
import { cadre, Confirmer, CONTOUR, lireJson, PLEIN, poster } from "../(logiciel)/gestes";

// Le parrainage du titulaire (docs/parrainage.md) : ce que chacun gagne, le lien à copier et à partager (le partage du
// téléphone quand le navigateur l'offre), le code, les nombres (jamais qui), et changer de code derrière une confirmation.
// Un code suspendu par MEGGA ne se montre pas : l'écran le dit, sans lien ni geste.

const NOMBRE = new Intl.NumberFormat("fr-CH");
const nombre = (n: number | null) => (n === null ? "-" : NOMBRE.format(n));
const rien = () => () => {};

function Chiffre({ titre, valeur }: { titre: string; valeur: number | null }) {
  return (
    <div className="trait flex min-w-0 flex-col gap-1 rounded-2xl bg-bg px-4 pt-3 pb-3.5">
      <span className="text-[12.5px] font-semibold text-muted-ink">{titre}</span>
      <b className="text-[24px] leading-tight font-extrabold tabular-nums">{nombre(valeur)}</b>
    </div>
  );
}

export function EcranParrainage({ initial, origine, utilisateur }: { initial: VueParrainageClone; origine: string | null; utilisateur: string }) {
  // Hors du logiciel, l'écran dit lui-même le compte de l'onglet : changer de code n'agit que sur lui (compte-onglet.ts).
  useLayoutEffect(() => retenirCompteOnglet(utilisateur), [utilisateur]);
  const [vue, setVue] = useState(initial);
  const [geste, setGeste] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [copie, setCopie] = useState(false);
  // Ce que seul le navigateur sait : le partage du téléphone, et l'adresse de la page quand le serveur n'en connaît pas.
  const peutPartager = useSyncExternalStore(rien, () => typeof navigator.share === "function", () => false);
  const adresse = useSyncExternalStore(rien, () => window.location.origin, () => null);
  const lien = lienParrainage(origine ?? adresse, vue.lien_chemin, vue.code);
  const { parrain, filleul } = vue.credits;

  function copier() {
    if (!lien) return;
    navigator.clipboard.writeText(lien).then(
      () => setCopie(true),
      // Sans presse-papiers (refusé, ou adresse non sécurisée), le lien reste à sélectionner à la main : réessayer n'y changerait rien.
      () => setNote(TC.copierALaMain),
    );
  }

  function partager() {
    if (lien) navigator.share({ text: TC.partageTexte, url: lien }).catch(() => {});
  }

  return (
    <>
      {note && (
        <p role="status" className="m-0 text-[14px] text-muted-ink">
          {note}
        </p>
      )}
      {(parrain !== null || filleul !== null) && (
        <section className={cadre}>
          <b>{TC.parrainageGains}</b>
          {parrain !== null && <span>{TC.gainParrain(nombre(parrain))}</span>}
          {filleul !== null && <span>{TC.gainFilleul(nombre(filleul))}</span>}
          <span className="text-[14px] text-muted-ink">
            {TC.creditsSansFin}
            {vue.plafond !== null && ` ${TC.plafondAnnee(nombre(vue.plafond))}`}
          </span>
        </section>
      )}
      {vue.suspendu ? (
        <p role="status" className={cadre + " m-0 font-semibold"}>
          {TC.parrainageSuspendu}
        </p>
      ) : (
        <section className={cadre} data-testid="lien-parrainage">
          <b>{TC.votreLien}</b>
          {vue.code ? (
            <>
              {lien && <p className="trait m-0 rounded-xl bg-side px-3.5 py-2.5 text-[14px] font-semibold break-all select-all">{lien}</p>}
              <span className="text-[14px] text-muted-ink">{TC.votreCode(vue.code)}</span>
              <div className="flex flex-wrap items-center gap-2">
                {lien && <button type="button" className={PLEIN} onClick={copier}>{copie ? TC.lienCopie : TC.copierLien}</button>}
                {lien && peutPartager && <button type="button" className={CONTOUR} onClick={partager}>{TC.partager}</button>}
                <button type="button" className={CONTOUR} onClick={() => setGeste(true)}>{TC.changerCode}</button>
              </div>
            </>
          ) : (
            <div>
              <button type="button" className={PLEIN} onClick={() => setGeste(true)}>{TC.creerCode}</button>
            </div>
          )}
        </section>
      )}
      <div className="grid grid-cols-3 gap-3 max-[560px]:grid-cols-1">
        <Chiffre titre={TC.parrainageInscrits} valeur={vue.inscrits} />
        <Chiffre titre={TC.parrainageRecompenses} valeur={vue.recompenses} />
        <Chiffre titre={TC.parrainageRestants} valeur={vue.annee.restants} />
      </div>
      <p className="m-0 text-[13.5px] text-muted-ink">{TC.parrainageConfidentialite}</p>
      <Confirmer
        question={vue.code ? TC.changerCodeConfirmer : TC.creerCodeConfirmer}
        action={vue.code ? TC.changerCode : TC.creerCode}
        ouvert={geste}
        fermer={() => setGeste(false)}
        faire={async () => {
          setNote(null);
          const r = await poster("/api/clone/parrainage", { geste: "code" });
          if (r.ok) {
            setVue(vueClone(r.corps));
            setCopie(false);
            setNote(TC.codeChange);
            return;
          }
          setNote(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
          const relu = await lireJson<unknown>("/api/clone/parrainage");
          if (relu) setVue(vueClone(relu));
        }}
      />
    </>
  );
}
