"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { type Facteurs, PREUVE_MS, ROUTE_PREUVE_EQUIPE } from "@/lib/preuve";

// La preuve d'identité de Mon compte (toile Console MEGGA, Reglages.dc.html, exiger et finirPreuve) : chaque geste sur le compte
// (la photo, le nom, l'e-mail, le mot de passe, une clé d'accès, la double authentification) attend une preuve de moins de
// 10 minutes (lib/admin/preuve-equipe.ts, lib/auth.ts). Quand elle manque, « Confirmez votre identité » s'ouvre d'abord, puis
// la fenêtre du geste (exiger) ; si le serveur la demande quand même (les 10 minutes passées en chemin), la fenêtre du geste
// s'efface sous elle, et le geste repart une fois la preuve donnée (apresRefus). La preuve passe par la clé d'accès ou
// l'application du compte ; sans l'une ni l'autre, par un code reçu à son e-mail (api/admin/compte/preuve). Les Réglages de
// l'admin et Mon compte de l'espace d'un client (components/admin/mon-compte.tsx, pour un membre interne ou un externe qui a
// aussi un clone) s'en servent.

type PreuveCompte = {
  /** Vrai sous <PreuveCompte> : hors de lui (un externe sans clone), un refus du serveur se dit comme un autre. */
  actif: boolean;
  facteurs: Facteurs;
  /** Le geste tout de suite si la preuve vaut encore, sinon après elle. */
  exiger: (geste: () => unknown) => void;
  /** Le serveur a demandé la preuve : elle d'abord, puis le geste de nouveau. */
  apresRefus: (refaire: () => unknown) => void;
  /** La fenêtre de la preuve est ouverte : celle du geste s'efface en attendant (la toile, sansConf). */
  preuveOuverte: boolean;
};

const Contexte = createContext<PreuveCompte>({ actif: false, facteurs: { cle: false, code: false }, exiger: (g) => void g(), apresRefus: () => {}, preuveOuverte: false });

export const usePreuveCompte = () => useContext(Contexte);

/**
 * La fenêtre de la preuve et le client d'authentification qu'elle tire (Better Auth, WebAuthn) ne viennent qu'à sa première
 * ouverture : rien de plus au premier affichage des Réglages. L'appel de la clé d'accès part ensuite d'un clic dans la fenêtre
 * déjà chargée, comme Safari l'exige.
 */
type Fenetre = typeof import("@/components/compte/preuve").FenetrePreuve;
const chargerFenetre = () => import("@/components/compte/preuve").then((m) => m.FenetrePreuve);

/** Une marge, pour ne pas ouvrir un geste qu'une preuve sur le point d'expirer laisserait refuser. */
const MARGE_MS = 15_000;

export function PreuveCompte({ facteurs, prouveJusqua, secours = true, children }: {
  facteurs: Facteurs;
  prouveJusqua: number | null;
  /** Un code de secours vaut-il ici ? Pas quand la route attend l'authentification forte, qu'il ne pose jamais. */
  secours?: boolean;
  children: React.ReactNode;
}) {
  const jusqua = useRef(prouveJusqua ?? 0);
  // La session relue par le serveur (router.refresh) dit jusqu'à quand la preuve vaut : elle fait foi.
  useEffect(() => {
    jusqua.current = prouveJusqua ?? 0;
  }, [prouveJusqua]);
  const [apres, setApres] = useState<(() => unknown) | null>(null);
  const [FenetrePreuve, setFenetre] = useState<Fenetre | null>(null);
  const ouverte = apres !== null;
  useEffect(() => {
    if (!ouverte || FenetrePreuve) return;
    let vivant = true;
    chargerFenetre().then(
      (F) => vivant && setFenetre(() => F),
      // Le code n'est pas venu (le réseau) : la demande se referme, le geste se refait.
      () => vivant && setApres(null),
    );
    return () => {
      vivant = false;
    };
  }, [ouverte, FenetrePreuve]);

  const apresRefus = useCallback((refaire: () => unknown) => {
    jusqua.current = 0;
    setApres(() => refaire);
  }, []);
  const exiger = useCallback((geste: () => unknown) => {
    if (Date.now() < jusqua.current - MARGE_MS) return void geste();
    setApres(() => geste);
  }, []);

  return (
    <Contexte.Provider value={{ actif: true, facteurs, exiger, apresRefus, preuveOuverte: ouverte && FenetrePreuve !== null }}>
      {children}
      {FenetrePreuve && (
        <FenetrePreuve
          facteurs={facteurs}
          secours={secours}
          parCourriel={!facteurs.cle && !facteurs.code}
          route={ROUTE_PREUVE_EQUIPE}
          ouvert={ouverte}
          fermer={() => setApres(null)}
          fait={async () => {
            const f = apres;
            jusqua.current = Date.now() + PREUVE_MS;
            setApres(null);
            await f?.();
          }}
        />
      )}
    </Contexte.Provider>
  );
}

