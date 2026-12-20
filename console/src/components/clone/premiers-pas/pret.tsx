"use client";

import { useEffect, useRef, useState } from "react";
import { IconeClone } from "@/components/clone/icones";
import type { Construction, Mascotte, MissionPrete } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { appeler } from "./garde";
import { chargerCatalogue, type Integration, Logo } from "./outils";
import { Bouton, Ecran, Pied } from "../onboarding/coquille";
import { CHOIX } from "./scenes";

// Portrait, ensuite : votre clone est prêt (toile O8-Pret ; dans la coquille de l'onboarding K, en attendant le lot O3) : sa scène et son nom, « Ce qu'il fera pour vous » (les missions que le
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

  const ligne = (m: MissionPrete) => (
    <li key={m.id} data-mission={m.id} className="group flex items-center gap-2.5 py-1.5 text-[15px] leading-6 text-(--ob-encre) max-[600px]:py-[5px] max-[600px]:text-[14px] max-[600px]:leading-[22px]">
      <span className="min-w-0 flex-1">{m.description}</span>
      <button
        type="button"
        aria-label={P.retirer(m.description)}
        // aria-disabled, pas disabled : le focus reste sur la croix pendant le retrait, et après un échec.
        aria-disabled={retrait !== null}
        onClick={() => void retirer(m.id)}
        className="grid size-7 flex-none place-items-center rounded-[8px] text-(--ob-texte-2) opacity-0 transition-opacity duration-150 group-hover:opacity-100 hover:bg-(--ob-survol) hover:text-(--ob-encre) focus-visible:opacity-100 max-[600px]:opacity-100 [@media(hover:none)]:opacity-100"
      >
        <IconeClone nom="retirer" className="size-[14px]" />
      </button>
    </li>
  );

  return (
    <Ecran
      titre={P.voici(prenom, nom)}
      pied={
        <Pied>
          <Bouton
            occupe={envoi || missions === null}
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
          </Bouton>
        </Pied>
      }
    >
      <div className="flex flex-none items-center gap-3">
        {/* Le visage du clone : sa mascotte, ou son avatar ; sans image, la vignette et son icône. Décoratif : le titre le nomme. */}
        <span aria-hidden className="grid size-14 flex-none place-items-center overflow-hidden rounded-[14px] bg-(--ob-place) text-(--ob-texte-2)">
          {mascotte ? (
            // eslint-disable-next-line @next/next/no-img-element -- une petite image fixe, décorative
            <img src={CHOIX[mascotte].src} alt="" draggable={false} className="block size-[80%] object-contain" />
          ) : avatar ? (
            // eslint-disable-next-line @next/next/no-img-element -- l'avatar choisi (dans le navigateur, ou servi par la console)
            <img src={avatar} alt="" className="block size-full object-cover" />
          ) : (
            <IconeClone nom="portrait" className="size-7" />
          )}
        </span>
      </div>
      {(seul.length > 0 || accord.length > 0) && (
        <section ref={liste} className="flex flex-none flex-col gap-2">
          <h2 className="ob-lib outline-none">{P.cequIlFera}</h2>
          {seul.length > 0 && <ul className="m-0 flex list-none flex-col gap-0.5 p-0">{seul.map(ligne)}</ul>}
          {accord.length > 0 && (
            <>
              <h3 className="ob-lib pt-2.5">{P.avecVotreAccord}</h3>
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">{accord.map(ligne)}</ul>
            </>
          )}
        </section>
      )}
      {logos.length > 0 && (
        <section className="flex flex-none flex-col gap-2">
          <h2 className="ob-lib">{P.outilsAConnecter}</h2>
          <div className="flex flex-wrap gap-2 max-[600px]:gap-1.5">
            {logos.map((e) => (
              <span key={e.s} role="img" aria-label={e.n} title={e.n} className="grid size-11 place-items-center rounded-[12px] bg-(--ob-fond) max-[600px]:size-[38px] max-[600px]:rounded-[10px] max-[600px]:[&_i]:scale-[.85] [&_b]:text-[15px] [&>span]:rounded-none">
                <Logo e={e} />
              </span>
            ))}
          </div>
        </section>
      )}
      {erreur && (
        <p role="alert" className="ob-msg-err">
          {erreur}
        </p>
      )}
    </Ecran>
  );
}

/** L'état de la construction à la porte, tel que la console le rend ; null en panne. */
async function lireEtat(utilisateur: string): Promise<{ termine?: boolean; construction?: Construction | null; missions: MissionPrete[] } | null> {
  const r = await appeler(utilisateur, "/api/clone/premiers-pas");
  const e = r?.ok ? ((await r.json().catch(() => null)) as { termine?: boolean; construction?: Construction | null; missions?: MissionPrete[] } | null) : null;
  return e ? { ...e, missions: e.missions ?? [] } : null;
}
