"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { IconeClone } from "@/components/clone/icones";
import { reagir } from "@/components/nilo/vivant";
import type { Construction, Etape, EtapeConstruction, Mascotte, MissionPrete } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { appeler, enSortie } from "./garde";
import { Bouton, Ecran, LienDiscret, Pied } from "../onboarding/coquille";
import { CHOIX } from "./scenes";

// Portrait, d'abord : le clone se construit (toile O7-Analyse ; dans la coquille de l'onboarding K, en attendant le lot O3) ;
// la construction échoue (O7b-Echec) : les étapes que la porte dit, au fil de la construction (Q10 : rien que ce que le clone
// fait vraiment ; une étape que l'écran ne connaît pas ne s'affiche pas), l'étape en cours qui tourne, l'échec sur sa ligne et
// « Réessayer ». Tout fait, l'onboarding se termine (« Votre essai » ou le logiciel) ; la fin qui échoue se dit, « Réessayer »
// la reprend.

const P = TC.premiersPas;
/** La porte relue toutes les secondes, deux minutes au plus. */
const PAS_MS = 1000;
const ESSAIS = 120;
/** Les réponses dites parties, mais aucune construction à la porte après ces relectures : elles se renvoient. */
const SANS_CONSTRUCTION = 5;

export type EtatConstruction = { termine?: boolean; construction: Construction | null; missions: MissionPrete[] };
/**
 * L'envoi des réponses : l'état rendu, ou un refus (une réponse que le clone ne prend pas : sa question), une panne, ou un
 * autre compte (l'onglet part vers le logiciel : rien à montrer).
 */
export type Envoi = { etat: EtatConstruction } | { refus: string; etape: Etape } | { panne: true } | { ailleurs: true };

/** La valeur au bout d'une ligne : le compte des réponses, des outils, ou l'échec. */
function valeur(e: EtapeConstruction): string {
  if (e.etat === "echec") return P.echec;
  if (e.cle === "reponses" && e.etat === "fait" && e.nombre !== undefined && e.sur !== undefined) return P.sur(e.nombre, e.sur);
  if ((e.cle === "outils" || e.cle === "agents") && e.etat === "fait" && e.nombre !== undefined) return e.nombre ? String(e.nombre) : P.aucun;
  if ((e.cle === "outils" || e.cle === "agents") && e.etat === "en_cours" && e.nombre !== undefined && e.sur) return P.sur(e.nombre, e.sur);
  return "";
}

export function Construire({ utilisateur, nom, mascotte, avatar, dejaParties, envoyer, terminer, revenir, ailleurs }: {
  /** Le compte de l'onglet : chaque appel le dit. */
  utilisateur: string;
  /** Le nom du clone (sa mascotte, ou le prénom de son avatar). */
  nom: string;
  mascotte: Mascotte | null;
  /** L'image de l'avatar (data URL, ou son adresse à la console), quand le clone en a un. */
  avatar: string | null;
  /** Les réponses déjà parties (la porte construit, ou ce navigateur les a envoyées) : l'écran suit, sans renvoyer. */
  dejaParties: boolean;
  /** Envoyer les réponses (« Créer mon clone ») ; la console ne renvoie rien à un clone déjà construit. */
  envoyer: () => Promise<Envoi>;
  /** Tout est fait : l'onboarding se termine ; false s'il n'a pas pu se terminer. */
  terminer: () => Promise<boolean>;
  /** Un refus du clone : revenir à la question en cause pour la corriger. */
  revenir: (etape: Etape) => void;
  /** L'onboarding fini ailleurs (un autre onglet est entré) : le logiciel. */
  ailleurs: () => void;
}) {
  const [construction, setConstruction] = useState<Construction | null>(null);
  // Les réponses qui ne sont pas parties : la porte injoignable (« Réessayer »), ou un refus (le texte, et sa question).
  const [nonEnvoyees, setNonEnvoyees] = useState(false);
  const [refus, setRefus] = useState<{ texte: string; etape: Etape } | null>(null);
  const [attente, setAttente] = useState(false);
  const [occupe, setOccupe] = useState(false);
  // « Réessayer » qui n'a pas pu reprendre : un souci, dit sous les étapes.
  const [souci, setSouci] = useState(false);
  // La construction finie, mais l'onboarding pas terminé (la porte injoignable) : l'erreur se dit, « Réessayer » reprend.
  const [nonTermine, setNonTermine] = useState(false);
  const essais = useRef(0);
  const vides = useRef(0);
  const fini = useRef(false);
  /** Les étapes finies, à la dernière lecture : la mascotte donne le départ de la suivante. */
  const faites = useRef(0);
  // L'écran monté : rien ne continue après lui (Précédent, ou l'écran gardé caché par Next).
  const vivant = useRef(true);
  const tic = useRef<ReturnType<typeof setTimeout>>(undefined);

  const finir = useCallback(async () => {
    const ok = await terminer();
    if (vivant.current && !ok) setNonTermine(true);
  }, [terminer]);

  const suivre = useCallback(
    async function lire() {
      clearTimeout(tic.current);
      const r = await appeler(utilisateur, "/api/clone/premiers-pas");
      // L'onglet s'en va (un autre compte, la session perdue, l'onboarding fini) : plus rien à relire.
      if (r?.status === 401 || enSortie()) return;
      const e = r?.ok ? ((await r.json().catch(() => null)) as EtatConstruction | null) : null;
      if (!vivant.current) return;
      if (e?.termine) return ailleurs();
      // Aucune construction à la porte, plusieurs fois de suite : les réponses ne sont pas arrivées, « Réessayer » les renvoie.
      if (e && !e.construction && ++vides.current >= SANS_CONSTRUCTION) return setNonEnvoyees(true);
      if (e?.construction) setConstruction(e.construction);
      if (e?.construction?.finie && !fini.current) {
        fini.current = true;
        reagir("trouve");
        tic.current = setTimeout(() => vivant.current && void finir(), 700);
        return;
      }
      if (e?.construction?.echec) return;
      // Une lecture ratée ne dit rien des étapes : les compter à zéro lui ferait saluer deux fois les mêmes.
      if (e?.construction) {
        const n = e.construction.etapes.filter((x) => x.etat === "fait").length;
        if (n > faites.current) reagir("etape");
        faites.current = n;
      }
      if (++essais.current >= ESSAIS) return setAttente(true);
      tic.current = setTimeout(() => void lire(), PAS_MS);
    },
    [utilisateur, finir, ailleurs],
  );

  /** Envoyer (ou non) puis suivre la porte ; rend false quand les réponses ne sont pas parties (une panne). */
  const partir = useCallback(
    async (renvoyer: boolean): Promise<boolean> => {
      // L'échec reste affiché pendant un renvoi (« Réessayer » garde sa place et le focus) ; il part avec la réponse.
      setRefus(null);
      setAttente(false);
      essais.current = 0;
      vides.current = 0;
      if (renvoyer) {
        const e = await envoyer();
        if (!vivant.current) return true;
        if ("refus" in e) {
          setNonEnvoyees(false);
          setRefus({ texte: e.refus, etape: e.etape });
          return true;
        }
        if ("ailleurs" in e) return true;
        if ("panne" in e) {
          setNonEnvoyees(true);
          return false;
        }
        if (e.etat.termine) {
          ailleurs();
          return true;
        }
        setNonEnvoyees(false);
        if (e.etat.construction) setConstruction(e.etat.construction);
      }
      void suivre();
      return true;
    },
    [envoyer, suivre, ailleurs],
  );

  // Les réponses partent une fois, à l'arrivée sur l'écran (sauf déjà parties) ; puis la porte est relue jusqu'à la fin.
  const depart = useRef(() => partir(!dejaParties));
  useEffect(() => {
    depart.current = () => partir(!dejaParties);
  });
  useEffect(() => {
    vivant.current = true;
    const t = setTimeout(() => void depart.current(), 0);
    return () => {
      vivant.current = false;
      clearTimeout(t);
      clearTimeout(tic.current);
    };
  }, []);

  async function reessayer() {
    if (occupe) return;
    setOccupe(true);
    setSouci(false);
    try {
      // La fin reprise : « Réessayer » et l'erreur restent jusqu'au départ.
      if (nonTermine) return await finir();
      // Un renvoi qui ne part toujours pas : le souci se dit sous les étapes ; « Réessayer » garde le focus.
      if (nonEnvoyees) {
        const parties = await partir(true);
        if (!vivant.current) return;
        if (!parties) return setSouci(true);
      } else {
        if (construction?.echec) {
          const r = await appeler(utilisateur, "/api/clone/premiers-pas/reprendre", { method: "POST" });
          if (!vivant.current) return;
          if (!r?.ok) return setSouci(true);
          setConstruction((c) => (c ? { ...c, echec: false, etapes: c.etapes.map((x) => (x.etat === "echec" ? { ...x, etat: "en_cours" } : x)) } : c));
        }
        setAttente(false);
        essais.current = 0;
        void suivre();
      }
      // Le bouton s'en va : le titre reprend la main, pour le clavier et le lecteur d'écran.
      document.querySelector<HTMLElement>("[data-premiers-pas] h1")?.focus({ preventScroll: true });
    } finally {
      if (vivant.current) setOccupe(false);
    }
  }

  // Avant la première réponse de la porte : les réponses partent ; l'échec, quand elles ne sont pas parties.
  const etapes: EtapeConstruction[] = construction?.etapes.length
    ? construction.etapes
    : [{ cle: "reponses", etat: nonEnvoyees || refus ? "echec" : "en_cours" }];
  // Trop long : la première étape pas encore faite le dit comme un échec, et « Réessayer » relit la porte.
  const bloquee = attente ? etapes.findIndex((x) => x.etat !== "fait") : -1;
  const lignes = etapes.map((x, i) => (i === bloquee ? { ...x, etat: "echec" as const } : x));
  const echoue = !refus && (nonEnvoyees || attente || !!construction?.echec || lignes.some((x) => x.etat === "echec"));
  return (
    <Ecran
      titre={P.seConstruit(nom)}
      pied={
        echoue || refus || nonTermine ? (
          <Pied
            // Un refus : la question en cause, pour la corriger (un lien du pied, sans flèche dessinée ; Précédent aussi).
            gauche={refus && <LienDiscret onClick={() => revenir(refus.etape)}>{TC.retour}</LienDiscret>}
          >
            {(echoue || nonTermine) && (
              // aria-disabled, pas disabled : le focus reste sur le bouton pendant l'essai, et après un échec.
              <Bouton eteint={occupe} onClick={() => void reessayer()}>
                {TC.reessayer}
              </Bouton>
            )}
          </Pied>
        ) : undefined
      }
    >
      <div className="flex flex-none items-center gap-3">
        {/* Le visage du clone : sa mascotte, ou son avatar ; sans image, la vignette et son icône. Décoratif : le titre le nomme. */}
        <span aria-hidden className="grid size-14 flex-none place-items-center overflow-hidden rounded-[14px] bg-(--ob-place) text-(--ob-texte-2)">
          {mascotte ? (
            // eslint-disable-next-line @next/next/no-img-element -- une petite image fixe, décorative
            <img src={CHOIX[mascotte].src} alt="" draggable={false} className="block size-[80%] object-contain" />
          ) : avatar ? (
            // eslint-disable-next-line @next/next/no-img-element -- l'avatar du clone
            <img src={avatar} alt="" className="block size-full object-cover" />
          ) : (
            <IconeClone nom="portrait" className="size-7" />
          )}
        </span>
      </div>
      <ul className="m-0 flex flex-none list-none flex-col gap-1 p-0" aria-live="polite">
        {lignes.map((e) => {
          const v = valeur(e);
          return (
            <li
              key={e.cle}
              className={`flex items-center gap-3 rounded-[12px] px-3 py-2.5 text-[15px] leading-6 ${e.etat === "fait" ? "text-(--ob-texte-2)" : e.etat === "attente" ? "text-(--ob-texte-2)" : "bg-(--ob-fond) font-medium text-(--ob-encre)"}`}
            >
              {e.etat === "fait" ? (
                <IconeClone nom="coche" className="size-4" />
              ) : e.etat === "echec" ? (
                <IconeClone nom="echec" className="size-4 flex-none text-(--ob-rouge-texte)" />
              ) : (
                <i
                  aria-hidden
                  className={`block size-4 flex-none rounded-full ${e.etat === "en_cours" ? "animate-spin border-t-2 border-(--ob-encre) shadow-[inset_0_0_0_2px_var(--ob-trait)] [animation-duration:.8s] motion-reduce:animate-none" : ""}`}
                />
              )}
              {e.cle === "agents" ? P.portrait.etapeAgents : P.construction[e.cle]}
              {e.etat !== "echec" && <span className="sr-only">, {P.etatEtape[e.etat]}</span>}
              {v && <b className={`ml-auto ${e.etat === "echec" ? "font-medium text-(--ob-rouge-texte)" : "font-normal text-(--ob-texte-2)"}`}>{v}</b>}
            </li>
          );
        })}
      </ul>
      {refus && (
        <p role="alert" className="ob-msg-err">
          {refus.texte}
        </p>
      )}
      {nonTermine && (
        <p role="alert" className="ob-msg-err">
          {TC.erreurGenerale}
        </p>
      )}
      {souci && (
        <p role="alert" className="ob-msg-err">
          {TC.souci}
        </p>
      )}
    </Ecran>
  );
}
