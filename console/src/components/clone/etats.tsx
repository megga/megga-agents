"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { oublierRecentes } from "@/lib/clone-recherche";
import { EVENEMENT_SESSION_EXPIREE } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { oublierGarde } from "./premiers-pas/garde";
import { IconeClone } from "./icones";
import { BOUTON } from "./styles";

// Les états communs du logiciel (toile, Main, réglage « Réseau » ; lot 5 de l'audit, I8) : le chargement (des bulles ou des
// cartes qui respirent), la panne avec « Réessayer », « Hors ligne » dit à part, et la session expirée, qui ramène à la
// connexion au lieu de faire croire à une panne.

/** Le squelette d'un écran qui se prépare : la conversation (des bulles), ou un écran (son titre et ses cartes). */
export function Squelette({ conversation = false }: { conversation?: boolean }) {
  const bloc = "block rounded-[18px] bg-c-champ motion-safe:animate-[sq-b_1.4s_ease-in-out_infinite]";
  return (
    <div aria-busy="true" aria-label={TC.chargement} role="status" className="flex min-h-0 flex-1 flex-col">
      {conversation ? (
        <div className="mx-auto flex w-full max-w-[720px] flex-col gap-3.5 px-6 pt-[100px] @max-[700px]:px-4 @max-[700px]:pt-[76px]">
          <span className={`${bloc} ml-11 h-11 w-[58%]`} />
          <span className={`${bloc} h-11 w-[34%] self-end`} />
          <span className={`${bloc} ml-11 h-11 w-[72%]`} />
          <span className={`${bloc} ml-11 h-11 w-[44%]`} />
          <span className={`${bloc} h-11 w-1/2 self-end`} />
        </div>
      ) : (
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-8 pt-8 @max-[700px]:px-4 @max-[700px]:pt-3">
          <span className={`${bloc} h-[35px] w-48 rounded-xl`} />
          <span className={`${bloc} mt-1 h-28`} />
          <span className={`${bloc} h-20`} />
          <span className={`${bloc} h-20`} />
        </div>
      )}
    </div>
  );
}

/**
 * Le message en cours d'écriture dans la conversation, gardé le temps de se reconnecter ou de recharger (sessionStorage, cet
 * onglet seulement), les réponses de l'onboarding et les recherches récentes gardées dans ce navigateur (localStorage) ; oubliés à la
 * déconnexion et à la suppression du compte, pour ne jamais passer au compte suivant.
 */
export const SAISIE_GARDEE = "clone-saisie";
/**
 * La clé du message en cours d'une conversation : celle du clone, ou celle d'un agent (« clone-saisie:12 »). Une par
 * conversation, pour qu'un message commencé pour un agent ne revienne jamais dans la saisie du clone, ni l'inverse.
 */
export const cleSaisie = (agent?: number) => (agent ? `${SAISIE_GARDEE}:${agent}` : SAISIE_GARDEE);
export function oublierSaisie() {
  try {
    // Celle du clone et celles de tous les agents.
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k === SAISIE_GARDEE || k?.startsWith(`${SAISIE_GARDEE}:`)) sessionStorage.removeItem(k);
    }
    sessionStorage.removeItem("clone-cible");
  } catch {
    // le stockage refusé : rien n'y est gardé
  }
  try {
    oublierRecentes(localStorage);
  } catch {
    // le stockage refusé
  }
  oublierGarde();
}

/** Une panne (la porte n'a pas répondu, une erreur imprévue) : la phrase, et « Réessayer », qui relit l'écran. */
export function Panne({ texte = TC.souci, reessayer }: { texte?: string; reessayer?: () => void }) {
  const router = useRouter();
  return (
    <div role="alert" className="flex flex-col items-center gap-4 px-4 pt-[140px] text-center @max-[700px]:pt-[96px]">
      <p className="m-0 text-[16px] leading-6 font-medium text-c-texte">{texte}</p>
      <button type="button" className={BOUTON} onClick={() => (reessayer ? reessayer() : router.refresh())}>
        {TC.reessayer}
      </button>
    </div>
  );
}

const suivreReseau = (f: () => void) => {
  window.addEventListener("online", f);
  window.addEventListener("offline", f);
  return () => {
    window.removeEventListener("online", f);
    window.removeEventListener("offline", f);
  };
};

/** Le navigateur est hors ligne (rien ne part ni n'arrive) ; en ligne au rendu du serveur. */
export const useHorsLigne = () => useSyncExternalStore(suivreReseau, () => !navigator.onLine, () => false);

/** « Hors ligne », dit à part (la toile, .avis) : en haut de l'écran, tant que le réseau manque. */
export function AvisHorsLigne() {
  const horsLigne = useHorsLigne();
  if (!horsLigne) return null;
  return (
    <div className="flex-none px-6 pt-3 @max-[700px]:px-3 @max-[700px]:pt-2">
      <p role="status" className="m-0 mx-auto flex max-w-[720px] items-center gap-3.5 rounded-[16px] bg-c-souci py-3 pr-3 pl-[18px] text-[14.5px] leading-[21px] text-c-texte @max-[700px]:pr-2.5 @max-[700px]:pb-2.5 @max-[700px]:pl-3.5">
        <IconeClone nom="avis" className="size-[22px] text-c-avis" />
        {TC.horsLigne}
      </p>
    </div>
  );
}

/**
 * La session expirée (une route du clone a répondu 401) : une fenêtre « Session expirée » et « Se reconnecter », comme la
 * toile ; rien d'autre ne peut se faire. La conversation garde le message en cours (sessionStorage) jusqu'au retour.
 */
export function SessionExpiree() {
  const [expiree, setExpiree] = useState(false);
  useEffect(() => {
    const avant = window.fetch;
    window.fetch = async (...a: Parameters<typeof fetch>) => {
      const r = await avant(...a);
      const cible = a[0] instanceof Request ? a[0].url : String(a[0]);
      // Pendant l'effacement vers « À bientôt » (components/clone/a-bientot.ts), la session est fermée exprès : rien à dire.
      const partant = document.documentElement.classList.contains("logiciel-sortie");
      if (r.status === 401 && !partant && /^(https?:\/\/[^/]+)?\/api\/clone\//.test(cible)) setExpiree(true);
      return r;
    };
    // La fenêtre de la preuve, qui parle aussi à Better Auth (hors de /api/clone/), dit la session fermée : elle est dite ici,
    // une fois (preventDefault : la fenêtre ne la redit pas).
    const voir = (e: Event) => {
      e.preventDefault();
      setExpiree(true);
    };
    window.addEventListener(EVENEMENT_SESSION_EXPIREE, voir);
    return () => {
      window.fetch = avant;
      window.removeEventListener(EVENEMENT_SESSION_EXPIREE, voir);
    };
  }, []);
  return (
    <Dialog.Root open={expiree}>
      <Dialog.Portal>
        <Dialog.Backdrop data-slot="dialog-overlay" className="fixed inset-0 z-[60]" />
        <Dialog.Popup
          data-slot="dialog-content"
          className="fixed top-1/2 left-1/2 z-[60] flex w-[min(380px,calc(100%-48px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-[22px] rounded-3xl bg-c-fenetre p-7 outline-none max-[700px]:w-[min(380px,calc(100%-24px))]"
        >
          <Dialog.Title className="m-0 text-[22px] leading-7 font-medium tracking-[-0.5px] text-c-texte">{TC.sessionExpiree}</Dialog.Title>
          <div className="flex justify-end">
            <a href="/connexion" className={BOUTON}>
              {TC.seReconnecter}
            </a>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
