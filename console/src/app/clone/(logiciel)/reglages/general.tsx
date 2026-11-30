"use client";

import { useState } from "react";
import { IconeClone } from "@/components/clone/icones";
import { BULLES, type Bulle, changerBulles, changerOrthographe, changerTheme, NOMS_BULLES, THEMES, type Theme, useOrthographe, usePreference } from "@/components/clone/preferences";
import { GROUPE, GROUPE_TITRE, R_CARTE, R_LIGNE, R_PETIT, R_TXT, R_VAL } from "@/components/clone/styles";
import { TC } from "@/lib/textes-clone";
import { FenetreDeconnexion } from "../deconnexion";

// Réglages, Général (la toile) : le compte (initiale, prénom, e-mail à copier, se déconnecter), l'apparence (le thème, vos
// bulles) et l'orthographe. Un choix s'applique dès le geste, sans confirmation ; se déconnecter se confirme. Ce qui n'a pas
// encore de moteur (la photo, l'accent, les aperçus des documents, la langue, le fuseau, l'import de mémoire) attend (Q10).

/** Des choix qui glissent (la toile, .glisse) : le fond bleu glisse sous le choix ; un groupe de radios, aux flèches aussi. */
export function Glisse<T extends string>({ libelle, valeurs, noms, valeur, choisir }: { libelle: string; valeurs: readonly T[]; noms: Record<string, string>; valeur: T; choisir: (v: T) => void }) {
  const i = Math.max(0, valeurs.indexOf(valeur));
  return (
    <div
      role="radiogroup"
      aria-label={libelle}
      className="relative grid flex-none auto-cols-fr grid-flow-col rounded-[80px] bg-c-fond p-1 @max-[700px]:flex-[1_1_100%]"
      onKeyDown={(e) => {
        const pas = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
        if (!pas) return;
        e.preventDefault();
        const suivant = valeurs[(i + pas + valeurs.length) % valeurs.length];
        choisir(suivant);
        (e.currentTarget.querySelectorAll("button")[valeurs.indexOf(suivant)] as HTMLButtonElement | undefined)?.focus();
      }}
    >
      <span
        aria-hidden
        className="absolute top-1 bottom-1 left-1 rounded-[50px] bg-c-accent transition-transform duration-[350ms] ease-[cubic-bezier(.34,1.3,.64,1)] motion-reduce:transition-none"
        style={{ width: `calc((100% - 8px) / ${valeurs.length})`, transform: `translateX(${i * 100}%)` }}
      />
      {valeurs.map((v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={v === valeur}
          tabIndex={v === valeur ? 0 : -1}
          onClick={() => choisir(v)}
          className={`relative z-[1] h-9 rounded-[50px] px-3 text-[14px] font-medium whitespace-nowrap transition-colors duration-[250ms] @max-[700px]:px-1.5 ${v === valeur ? "text-white" : "text-c-texte-2 hover:text-c-texte"}`}
        >
          {noms[v]}
        </button>
      ))}
    </div>
  );
}

/** Un interrupteur (la toile, .r-inter) : il s'applique dès le geste. */
export function Inter({ libelle, coche, basculer }: { libelle: string; coche: boolean; basculer: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={coche} aria-label={libelle} onClick={basculer} className={`relative h-7 w-[46px] flex-none rounded-[20px] transition-colors duration-[250ms] ${coche ? "bg-c-accent" : "bg-c-trait"}`}>
      <i className={`absolute top-[3px] left-[3px] size-[22px] rounded-full bg-white transition-transform duration-[350ms] ease-[cubic-bezier(.34,1.3,.64,1)] ${coche ? "translate-x-[18px]" : ""}`} />
    </button>
  );
}

export function ReglagesGeneral({ prenom, courriel }: { prenom: string; courriel: string }) {
  const theme = usePreference<Theme>("clone-theme", THEMES, "clair");
  const bulle = usePreference<Bulle>("clone-bulle-moi", NOMS_BULLES, "neutre");
  const orthographe = useOrthographe();
  const [copie, setCopie] = useState(false);
  const [sortie, setSortie] = useState(false);
  return (
    <>
      <section className={GROUPE} aria-labelledby="g-compte">
        <h3 id="g-compte" className={GROUPE_TITRE}>{TC.groupeCompte}</h3>
        <div className={R_CARTE}>
          <div className={`${R_LIGNE} gap-x-3.5`}>
            <span aria-hidden className="grid size-12 flex-none place-items-center rounded-full bg-c-champ text-[16px] font-medium tracking-[0.3px] text-c-texte">{(prenom.trim()[0] ?? "").toUpperCase()}</span>
            <span className={`${R_TXT} @max-[700px]:basis-[calc(100%-62px)]`}>
              {prenom}
              <span className={`${R_VAL} flex items-center gap-1.5`}>
                <span className="min-w-0 truncate">{courriel}</span>
                <button
                  type="button"
                  aria-label={copie ? TC.adresseCopiee : TC.copierAdresse}
                  onClick={() => void navigator.clipboard.writeText(courriel).then(() => setCopie(true), () => undefined)}
                  className="grid size-[26px] flex-none place-items-center rounded-lg text-c-texte-3 hover:bg-c-champ hover:text-c-texte"
                >
                  <IconeClone nom={copie ? "coche" : "copier"} className="size-4" />
                </button>
              </span>
            </span>
            <button type="button" className={`${R_PETIT} @max-[700px]:ml-[62px]`} onClick={() => setSortie(true)}>
              {TC.seDeconnecter}
            </button>
          </div>
        </div>
      </section>
      <section className={GROUPE} aria-labelledby="g-apparence">
        <h3 id="g-apparence" className={GROUPE_TITRE}>{TC.apparence}</h3>
        <div className={R_CARTE}>
          <div className={R_LIGNE}>
            <span className={R_TXT}>{TC.theme}</span>
            <Glisse libelle={TC.theme} valeurs={THEMES} noms={TC.themes} valeur={theme} choisir={changerTheme} />
          </div>
          <div className={R_LIGNE}>
            <span className={R_TXT}>
              {TC.vosBulles}
              <span className={R_VAL}>{TC.couleursBulles[bulle]}</span>
            </span>
            <div role="radiogroup" aria-label={TC.vosBulles} className="flex flex-none flex-wrap gap-2 @max-[700px]:basis-full">
              {BULLES.map(([nom, couleur]) => (
                <button
                  key={nom}
                  type="button"
                  role="radio"
                  aria-checked={nom === bulle}
                  aria-label={TC.couleursBulles[nom]}
                  title={TC.couleursBulles[nom]}
                  onClick={() => changerBulles(nom)}
                  style={couleur ? { background: couleur } : undefined}
                  className={`grid size-7 place-items-center rounded-full text-white transition-transform hover:scale-110 motion-reduce:transition-none ${couleur ? "" : "bg-c-champ text-c-texte shadow-[inset_0_0_0_1px_var(--c-trait)]"}`}
                >
                  <IconeClone nom="coche" className={`size-4 transition-opacity ${nom === bulle ? "opacity-100" : "opacity-0"}`} />
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
      <section className={GROUPE} aria-labelledby="g-langue">
        <h3 id="g-langue" className={GROUPE_TITRE}>{TC.langueRegion}</h3>
        <div className={R_CARTE}>
          <div className={R_LIGNE}>
            <span className={R_TXT}>{TC.orthographe}</span>
            <Inter libelle={TC.orthographe} coche={orthographe} basculer={() => changerOrthographe(!orthographe)} />
          </div>
        </div>
      </section>
      <FenetreDeconnexion ouvert={sortie} fermer={() => setSortie(false)} />
    </>
  );
}
