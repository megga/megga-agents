"use client";

import { useEffect, useRef, useState } from "react";
import { BOUTON, CONTOUR, Erreur } from "@/components/clone/entree-styles";
import { IconeClone } from "@/components/clone/icones";
import type { Construction, Mascotte, MissionPrete } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { appeler } from "./garde";
import { chargerCatalogue, type Integration, Logo } from "./outils";
import { SCENES_8 } from "./scenes";

// 8. Votre clone est prêt (toile O8-Pret, T8-Pret) : sa scène et son nom, « Ce qu'il fera pour vous » (les missions que le
// clone a tirées des réponses, telles qu'il les écrit ; « Avec votre accord » pour celles qu'une limite touche ; chacune se
// retire), « Ses outils à connecter » (de simples logos : ils se connectent ensuite dans la conversation, toile v270), puis
// « Entrer ». Rien d'autre que ce que la porte renvoie (Q10).

const P = TC.premiersPas;

export function Pret({ utilisateur, prenom, nom, mascotte, avatar, outils, pasFini, ailleurs, entrer }: {
  /** Le compte de l'onglet : chaque appel le dit. */
  utilisateur: string;
  prenom: string;
  nom: string;
  mascotte: Mascotte | null;
  avatar: string | null;
  /** Les intégrations choisies à la question 4 (et parties au clone). */
  outils: string[];
  /** La construction n'est pas finie (une adresse qui menait ici trop tôt) : l'écran 7 reprend. */
  pasFini: () => void;
  /** L'onboarding fini ailleurs (un autre onglet est entré) : le logiciel. */
  ailleurs: () => void;
  /** « Entrer » : l'onboarding fini, le logiciel ; une erreur à dire sinon. */
  entrer: () => Promise<string | null>;
}) {
  const [missions, setMissions] = useState<MissionPrete[] | null>(null);
  const [catalogue, setCatalogue] = useState<Integration[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [retrait, setRetrait] = useState<number | null>(null);
  // Après un retrait, le clavier va à la mission suivante (ou au titre de la liste) : jamais perdu sur la page.
  const suite = useRef<number | "titre" | null>(null);
  const liste = useRef<HTMLElement>(null);

  useEffect(() => {
    let vivant = true;
    void lireEtat(utilisateur).then((e) => {
      if (!vivant) return;
      if (e?.termine) return ailleurs();
      setMissions(e?.missions ?? []);
      // L'écran 8 ne vient qu'une construction finie : sinon, l'écran 7 reprend (une porte en panne laisse l'écran, et « Entrer » le dira).
      if (e && !e.construction?.finie) pasFini();
    });
    if (outils.length)
      chargerCatalogue().then(
        (c) => vivant && setCatalogue(c),
        () => undefined,
      );
    return () => {
      vivant = false;
    };
    // Une fois, à l'arrivée sur l'écran.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const s = suite.current;
    if (s === null) return;
    suite.current = null;
    // La liste vidée s'en va : le titre de l'écran prend la main.
    const cible =
      (s === "titre" ? liste.current?.querySelector<HTMLElement>("h2") : liste.current?.querySelector<HTMLElement>(`[data-mission="${s}"] button`)) ??
      document.querySelector<HTMLElement>("[data-premiers-pas] h1");
    if (cible) {
      if (cible.tagName !== "BUTTON") cible.tabIndex = -1;
      cible.focus({ preventScroll: true });
    }
  }, [missions]);

  async function retirer(id: number) {
    if (retrait !== null) return;
    setRetrait(id);
    setErreur(null);
    const r = await appeler(utilisateur, "/api/clone/portrait", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ genre: "mission", id, supprimer: true }),
    });
    // Un refus : la mission a peut-être déjà été retirée (un autre onglet) ; la porte relue le dit.
    const partie = r?.ok || ((await lireEtat(utilisateur))?.missions.every((m) => m.id !== id) ?? false);
    setRetrait(null);
    if (!partie) return setErreur(TC.erreurGenerale);
    const ordre = [...seul, ...accord].map((m) => m.id);
    const i = ordre.indexOf(id);
    suite.current = ordre[i + 1] ?? ordre[i - 1] ?? "titre";
    setMissions((m) => (m ? m.filter((x) => x.id !== id) : m));
  }

  const parId = new Map(catalogue.map((e) => [e.s, e]));
  const logos = outils.flatMap((s) => parId.get(s) ?? []);
  const seul = (missions ?? []).filter((m) => !m.avecAccord);
  const accord = (missions ?? []).filter((m) => m.avecAccord);
  const s = mascotte ? SCENES_8[mascotte] : null;

  const ligne = (m: MissionPrete) => (
    <li key={m.id} data-mission={m.id} className="group flex items-center gap-2.5 py-1.5 text-[15px] leading-6 text-ink max-[700px]:py-[5px] max-[700px]:text-[14px] max-[700px]:leading-[22px]">
      <span className="min-w-0 flex-1">{m.description}</span>
      <button
        type="button"
        aria-label={P.retirer(m.description)}
        // aria-disabled, pas disabled : le focus reste sur la croix pendant le retrait, et après un échec.
        aria-disabled={retrait !== null}
        onClick={() => void retirer(m.id)}
        className="grid size-7 flex-none place-items-center rounded-full text-muted-ink opacity-0 outline-none transition-opacity duration-150 group-hover:opacity-100 hover:bg-champ hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ink max-[700px]:opacity-100 [@media(hover:none)]:opacity-100"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden>
          <path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
    </li>
  );

  return (
    <div className="flex w-full flex-col items-center gap-[18px] max-[700px]:gap-3.5">
      <div className="flex flex-col items-center gap-2.5">
        {s && (
          // eslint-disable-next-line @next/next/no-img-element -- une image fixe ; décorative, le nom est écrit dessous
          <img
            src={s.image.src}
            alt=""
            aria-hidden
            draggable={false}
            height={210}
            width={Math.round((210 * s.image.width) / s.image.height)}
            style={{ "--ml": `${s.ordi}px`, "--mlt": `${s.tel}px` } as React.CSSProperties}
            className="ml-(--ml) block h-[210px] w-auto select-none max-[700px]:ml-(--mlt) max-[700px]:h-[150px]"
          />
        )}
        {!s && (
          // Sans mascotte : la vignette de l'avatar ; sans image à montrer, la vignette grise et son icône (la toile, .photo-clone).
          <span className="grid h-[210px] w-[168px] place-items-center overflow-hidden rounded-[18px] bg-line text-faint max-[700px]:h-[150px] max-[700px]:w-[120px]">
            {avatar ? (
              // eslint-disable-next-line @next/next/no-img-element -- l'avatar choisi (dans le navigateur, ou servi par la console)
              <img src={avatar} alt="" className="block size-full object-cover" />
            ) : (
              <IconeClone nom="portrait" className="size-14" />
            )}
          </span>
        )}
        <h1 className="m-0 text-center text-[28px] outline-none leading-[35px] font-medium tracking-[-0.84px] text-balance text-ink max-[700px]:text-[24px] max-[700px]:leading-[30px] max-[700px]:tracking-[-0.6px]">
          {P.voici(prenom, nom)}
        </h1>
      </div>
      <div className="flex w-full max-w-[560px] flex-col gap-[22px] rounded-[16px] bg-eleve px-9 pt-7 pb-8 max-[700px]:gap-[18px] max-[700px]:px-5 max-[700px]:pt-[22px] max-[700px]:pb-6">
        {(seul.length > 0 || accord.length > 0) && (
          <section ref={liste} className="flex flex-col gap-2">
            <h2 className="m-0 text-[15px] font-medium text-muted-ink outline-none">{P.cequIlFera}</h2>
            {/* Une hauteur fixe pour les deux listes ensemble : l'écran ne grandit jamais. */}
            <div className="flex max-h-[200px] flex-col gap-0.5 overflow-y-auto [scrollbar-color:#37393E_transparent] [scrollbar-width:thin]">
              {seul.length > 0 && <ul className="m-0 flex list-none flex-col gap-0.5 p-0">{seul.map(ligne)}</ul>}
              {accord.length > 0 && (
                <>
                  <h3 className="m-0 pt-2.5 pb-0.5 text-[13px] leading-[18px] font-medium text-muted-ink">{P.avecVotreAccord}</h3>
                  <ul className="m-0 flex list-none flex-col gap-0.5 p-0">{accord.map(ligne)}</ul>
                </>
              )}
            </div>
          </section>
        )}
        {logos.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="m-0 text-[15px] font-medium text-muted-ink">{P.outilsAConnecter}</h2>
            <div className="flex max-h-24 flex-wrap gap-2 overflow-y-auto [scrollbar-color:#37393E_transparent] [scrollbar-width:thin] max-[700px]:gap-1.5">
              {logos.map((e) => (
                <span key={e.s} role="img" aria-label={e.n} title={e.n} className="grid size-11 place-items-center rounded-[12px] bg-white max-[700px]:size-[38px] max-[700px]:rounded-[10px] max-[700px]:[&_i]:scale-[.85] [&_b]:text-[15px] [&>span]:rounded-none">
                  <Logo e={e} />
                </span>
              ))}
            </div>
          </section>
        )}
        <Erreur texte={erreur} />
        <div className="flex justify-end">
          <button
            type="button"
            disabled={envoi || missions === null}
            className={`${BOUTON} ${CONTOUR}`}
            onClick={async () => {
              setErreur(null);
              setEnvoi(true);
              const e = await entrer();
              if (e) {
                setErreur(e);
                setEnvoi(false);
              }
            }}
          >
            {P.entrer}
          </button>
        </div>
      </div>
    </div>
  );
}

/** L'état de la construction à la porte, tel que la console le rend ; null en panne. */
async function lireEtat(utilisateur: string): Promise<{ termine?: boolean; construction?: Construction | null; missions: MissionPrete[] } | null> {
  const r = await appeler(utilisateur, "/api/clone/premiers-pas");
  const e = r?.ok ? ((await r.json().catch(() => null)) as { termine?: boolean; construction?: Construction | null; missions?: MissionPrete[] } | null) : null;
  return e ? { ...e, missions: e.missions ?? [] } : null;
}
