"use client";

import { useState } from "react";
import { flechesRadio, Glisse } from "@/components/clone/glisse";
import { IconeClone } from "@/components/clone/icones";
import { BULLES, type Bulle, changerBulles, changerOrthographe, changerTheme, NOMS_BULLES, THEMES, type Theme, useOrthographe, usePreference } from "@/components/clone/preferences";
import { GROUPE, GROUPE_TITRE, R_CARTE, R_LIGNE, R_PETIT, R_TXT, R_VAL } from "@/components/clone/styles";
import type { EtatPause } from "@/lib/clone-pause";
import { TC } from "@/lib/textes-clone";
import { FenetreDeconnexion } from "../deconnexion";
import { poster } from "../gestes";
import { LignePause } from "../pause";

// Réglages, Général (la toile) : le compte (initiale, prénom, e-mail à copier, se déconnecter), la pause du clone (pause.tsx), l'apparence (le thème, vos
// bulles) et l'orthographe. Un choix s'applique dès le geste, sans confirmation ; se déconnecter se confirme. Ce qui n'a pas
// encore de moteur (la photo, l'accent, les aperçus des documents, la langue, le fuseau, l'import de mémoire) attend (Q10).

/** Un interrupteur (la toile, .r-inter) : il s'applique dès le geste. `decritPar` : l'identifiant du texte qui l'explique. */
export function Inter({ libelle, coche, basculer, decritPar }: { libelle: string; coche: boolean; basculer: () => void; decritPar?: string }) {
  return (
    <button type="button" role="switch" aria-checked={coche} aria-label={libelle} aria-describedby={decritPar} onClick={basculer} className={`relative h-7 w-[46px] flex-none rounded-[20px] transition-colors duration-[250ms] motion-reduce:transition-none ${coche ? "bg-c-accent" : "bg-c-piste"}`}>
      <i className={`absolute top-[3px] left-[3px] size-[22px] rounded-full bg-white transition-transform duration-[350ms] ease-[cubic-bezier(.34,1.3,.64,1)] motion-reduce:transition-none ${coche ? "translate-x-[18px]" : ""}`} />
    </button>
  );
}

/**
 * « Recevoir les questions de l'agent de mon entreprise » (docs/pont-agent-clone.md) : il se montre changé dès le clic, puis dit
 * ce que la porte garde ; un échec le ramène où il était, et le dit sous la ligne. Un seul envoi à la fois.
 */
function QuestionsEntreprise({ actif }: { actif: boolean }) {
  const [montre, setMontre] = useState(actif);
  const [enRoute, setEnRoute] = useState(false);
  const [echec, setEchec] = useState(false);
  const basculer = async () => {
    if (enRoute) return;
    setEnRoute(true);
    setEchec(false);
    setMontre(!montre);
    const r = await poster("/api/clone/entreprise", { actif: !montre });
    const garde = r.ok && typeof r.corps.actif === "boolean" ? r.corps.actif : null;
    setMontre(garde ?? montre);
    setEchec(garde === null);
    setEnRoute(false);
  };
  return (
    <section className={GROUPE} aria-labelledby="g-entreprise">
      <h3 id="g-entreprise" className={GROUPE_TITRE}>{TC.votreEntreprise}</h3>
      <div className={R_CARTE}>
        <div className={R_LIGNE}>
          <span className={R_TXT}>
            {TC.questionsEntreprise}
            <span className={R_VAL}>{TC.questionsEntrepriseSous}</span>
          </span>
          <Inter libelle={TC.questionsEntreprise} coche={montre} basculer={() => void basculer()} />
          <span role="status" className={echec ? "basis-full text-[14px] text-c-texte-2" : "sr-only"}>{echec ? TC.erreurGenerale : null}</span>
        </div>
      </div>
    </section>
  );
}

/** `questions` : le lien avec l'agent de l'entreprise, allumé ou non ; null (pas d'entreprise, ou la porte muette) : pas de ligne. */
export function ReglagesGeneral({ prenom, courriel, pause, questions = null }: { prenom: string; courriel: string; pause: EtatPause | null; questions?: boolean | null }) {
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
            <span aria-hidden className="grid size-12 flex-none place-items-center rounded-full bg-c-creux text-[16px] font-medium tracking-[0.3px] text-c-texte">{(prenom.trim()[0] ?? "").toUpperCase()}</span>
            <span className={`${R_TXT} @max-[700px]:basis-[calc(100%-62px)]`}>
              {prenom}
              <span className={`${R_VAL} flex items-center gap-1.5`}>
                <span className="min-w-0 truncate">{courriel}</span>
                <button
                  type="button"
                  aria-label={copie ? TC.adresseCopiee : TC.copierAdresse}
                  onClick={() => void navigator.clipboard.writeText(courriel).then(() => setCopie(true), () => undefined)}
                  className="grid size-[26px] flex-none place-items-center rounded-lg text-c-texte-3 hover:bg-c-creux hover:text-c-texte"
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
      <LignePause initial={pause} />
      <section className={GROUPE} aria-labelledby="g-apparence">
        <h3 id="g-apparence" className={GROUPE_TITRE}>{TC.apparence}</h3>
        <div className={R_CARTE}>
          <div className={R_LIGNE}>
            <span className={R_TXT}>{TC.theme}</span>
            <Glisse libelle={TC.theme} valeurs={THEMES} nom={(v) => TC.themes[v]} valeur={theme} choisir={changerTheme} className="flex-none @max-[700px]:flex-[1_1_100%]" />
          </div>
          <div className={R_LIGNE}>
            <span className={R_TXT}>
              {TC.vosBulles}
              <span className={R_VAL}>{TC.couleursBulles[bulle]}</span>
            </span>
            <div
              role="radiogroup"
              aria-label={TC.vosBulles}
              className="flex flex-none flex-wrap gap-2 @max-[700px]:basis-full"
              onKeyDown={(e) => flechesRadio(e, NOMS_BULLES, NOMS_BULLES.indexOf(bulle), changerBulles)}
            >
              {BULLES.map(([nom, couleur]) => (
                <button
                  key={nom}
                  type="button"
                  role="radio"
                  aria-checked={nom === bulle}
                  tabIndex={nom === bulle ? 0 : -1}
                  aria-label={TC.couleursBulles[nom]}
                  title={TC.couleursBulles[nom]}
                  onClick={() => changerBulles(nom)}
                  style={couleur ? { background: couleur } : undefined}
                  className={`grid size-7 place-items-center rounded-full transition-transform hover:scale-110 motion-reduce:transition-none ${couleur ? "text-white" : "bg-[var(--c-bulle-moi)] text-c-texte shadow-[inset_0_0_0_var(--fin)_var(--c-trait)]"}`}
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
      {questions !== null && <QuestionsEntreprise key={String(questions)} actif={questions} />}
      <FenetreDeconnexion ouvert={sortie} fermer={() => setSortie(false)} />
    </>
  );
}
