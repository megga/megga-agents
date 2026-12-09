"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BOUTON, CONTOUR, Erreur } from "@/components/clone/entree-styles";
import { IconeClone } from "@/components/clone/icones";
import type { Construction, Etape, EtapeConstruction, Mascotte, MissionPrete } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { appeler, enSortie } from "./garde";
import { SCENES_7 } from "./scenes";

// 7. Le clone se construit (toile O7-Analyse, T7-Analyse) ; 7 bis, la construction échoue (O7b-Echec) : les étapes que la
// porte dit, au fil de la construction (Q10 : rien que ce que le clone fait vraiment ; une étape que l'écran ne connaît pas ne
// s'affiche pas), l'étape en cours qui tourne, l'échec sur sa ligne et « Réessayer ». L'écran 8 vient seul quand tout est fait.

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
  if (e.cle === "outils" && e.etat === "fait" && e.nombre !== undefined) return e.nombre ? String(e.nombre) : P.aucun;
  if (e.cle === "outils" && e.etat === "en_cours" && e.nombre !== undefined && e.sur) return P.sur(e.nombre, e.sur);
  return "";
}

export function Construire({ utilisateur, nom, mascotte, avatar, dejaParties, envoyer, pret, revenir, ailleurs }: {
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
  /** Tout est fait : l'écran 8. */
  pret: () => void;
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
  const titre = useRef<HTMLHeadingElement>(null);
  const essais = useRef(0);
  const vides = useRef(0);
  const fini = useRef(false);
  // L'écran monté : rien ne continue après lui (Précédent, ou l'écran gardé caché par Next).
  const vivant = useRef(true);
  const tic = useRef<ReturnType<typeof setTimeout>>(undefined);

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
        tic.current = setTimeout(() => vivant.current && pret(), 700);
        return;
      }
      if (e?.construction?.echec) return;
      if (++essais.current >= ESSAIS) return setAttente(true);
      tic.current = setTimeout(() => void lire(), PAS_MS);
    },
    [utilisateur, pret, ailleurs],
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
      titre.current?.focus({ preventScroll: true });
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
  const s = mascotte ? SCENES_7[mascotte] : null;
  // Une scène posée à côté de la carte (Zephi) : sous 1 000 px de large, elle prend la place du téléphone, au-dessus.
  const aCote = !!s && s.ordi.g.startsWith("calc(100%");

  return (
    <div
      // La marge suit la scène : remontée au-dessus de la carte, elle prend sa place du téléphone.
      className={`relative w-full max-w-[560px] mt-(--socle) max-[700px]:mt-(--socle-t) ${aCote ? "max-[1000px]:mt-(--socle-t)" : ""}`}
      style={{ "--socle": `${s ? s.ordi.socle : 110}px`, "--socle-t": `${s ? s.tel.socle : 84}px` } as React.CSSProperties}
    >
      {s && (
        // eslint-disable-next-line @next/next/no-img-element -- une image fixe, déjà à sa taille ; décorative
        <img
          src={s.image.src}
          alt=""
          aria-hidden
          draggable={false}
          width={s.ordi.l}
          height={Math.round((s.ordi.l * s.image.height) / s.image.width)}
          style={
            {
              "--l": `${s.ordi.l}px`,
              "--t": `${s.ordi.t}px`,
              "--g": s.ordi.g,
              "--d": s.ordi.d,
              "--x": s.ordi.centre ? "-50%" : "0",
              "--lt": `${s.tel.l}px`,
              "--tt": `${s.tel.t}px`,
              "--gt": s.tel.g,
              "--dt": s.tel.d,
              "--xt": s.tel.centre ? "-50%" : "0",
            } as React.CSSProperties
          }
          className={`pointer-events-none absolute top-(--t) right-(--d) left-(--g) z-[2] h-auto w-(--l) max-w-none translate-x-(--x) select-none max-[700px]:top-(--tt) max-[700px]:right-(--dt) max-[700px]:left-(--gt) max-[700px]:w-(--lt) max-[700px]:translate-x-(--xt) ${aCote ? "max-[1000px]:top-(--tt) max-[1000px]:right-(--dt) max-[1000px]:left-(--gt) max-[1000px]:w-(--lt) max-[1000px]:translate-x-(--xt)" : ""}`}
        />
      )}
      {!s && (
        // Sans mascotte : la vignette de l'avatar ; sans image à montrer, la vignette grise et son icône (la toile, .photo-clone).
        <span className="absolute top-[-100px] left-1/2 z-[2] grid h-[150px] w-[120px] -translate-x-1/2 place-items-center overflow-hidden rounded-[18px] bg-line text-faint max-[700px]:top-[-76px] max-[700px]:h-[120px] max-[700px]:w-[96px]">
          {avatar ? (
            // eslint-disable-next-line @next/next/no-img-element -- l'avatar du clone
            <img src={avatar} alt="" className="block size-full object-cover" />
          ) : (
            <IconeClone nom="portrait" className="size-11" />
          )}
        </span>
      )}
      <div className="relative flex flex-col gap-[22px] rounded-[16px] bg-eleve px-9 pt-[72px] pb-8 max-[700px]:gap-[18px] max-[700px]:px-5 max-[700px]:pt-[46px] max-[700px]:pb-6">
        {refus && (
          // Sur la ligne du titre, comme la flèche des questions.
          <button
            type="button"
            aria-label={TC.retour}
            onClick={() => revenir(refus.etape)}
            className="absolute top-[71px] left-[22px] grid size-9 place-items-center rounded-full text-ink outline-none hover:bg-champ focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ink max-[700px]:top-[43px] max-[700px]:left-2"
          >
            <IconeClone nom="chevronGauche" className="size-[18px]" />
          </button>
        )}
        <h1
          ref={titre}
          tabIndex={-1}
          className={`m-0 text-[28px] leading-[35px] font-medium tracking-[-0.84px] text-balance text-ink outline-none max-[700px]:text-[24px] max-[700px]:leading-[30px] max-[700px]:tracking-[-0.6px] ${refus ? "pl-[34px] max-[700px]:pl-8" : ""}`}
        >
          {P.seConstruit(nom)}
        </h1>
        <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-live="polite">
          {lignes.map((e) => {
            const v = valeur(e);
            return (
              <li
                key={e.cle}
                className={`flex items-center gap-3 rounded-[12px] px-3 py-2.5 text-[15px] leading-6 ${e.etat === "fait" ? "text-muted-ink" : e.etat === "attente" ? "text-faint" : "bg-champ font-medium text-ink"}`}
              >
                {e.etat === "fait" ? (
                  <IconeClone nom="coche" className="size-4" />
                ) : e.etat === "echec" ? (
                  <svg viewBox="0 0 24 24" aria-hidden className="size-4 flex-none text-rouge">
                    <path d="M22,12A10,10,0,1,1,12,2,10,10,0,0,1,22,12" fill="currentColor" opacity="0.4" />
                    <path d="M12,13.4a.875.875,0,0,1-.875-.875V7.6a.875.875,0,0,1,1.75,0v4.925A.875.875,0,0,1,12,13.4" fill="currentColor" />
                    <path d="M12,17.1a.875.875,0,1,1,.008-1.75h.01a.875.875,0,0,1,0,1.75" fill="currentColor" />
                  </svg>
                ) : (
                  <i
                    aria-hidden
                    className={`block size-4 flex-none rounded-full ${e.etat === "en_cours" ? "animate-spin border-t-2 border-ink shadow-[inset_0_0_0_2px_#37393E] [animation-duration:.8s] motion-reduce:animate-none" : ""}`}
                  />
                )}
                {P.construction[e.cle]}
                {e.etat !== "echec" && <span className="sr-only">, {P.etatEtape[e.etat]}</span>}
                {v && <b className={`ml-auto ${e.etat === "echec" ? "font-medium text-rouge" : "font-normal text-muted-ink"}`}>{v}</b>}
              </li>
            );
          })}
        </ul>
        {refus && <Erreur texte={refus.texte} />}
        {souci && <Erreur texte={TC.souci} />}
        {echoue && (
          <div className="flex justify-end">
            {/* aria-disabled, pas disabled : le focus reste sur le bouton pendant l'essai, et après un échec. */}
            <button type="button" aria-disabled={occupe} className={`${BOUTON} ${CONTOUR} aria-disabled:opacity-60`} onClick={() => void reessayer()}>
              {TC.reessayer}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
