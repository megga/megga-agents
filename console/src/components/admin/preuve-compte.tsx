"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { FenetrePreuve } from "@/components/compte/preuve";
import { type Facteurs, PREUVE_MS } from "@/lib/preuve";

// La preuve d'identité de Mon compte (toile Console MEGGA, Reglages.dc.html, exiger et finirPreuve) : chaque geste sur le compte
// (la photo, le nom, l'e-mail, le mot de passe, une clé d'accès, la double authentification) attend une preuve de moins de
// 10 minutes (lib/admin/preuve-equipe.ts, lib/auth.ts). Quand elle manque, « Confirmez votre identité » s'ouvre d'abord, puis
// la fenêtre du geste (exiger) ; si le serveur la demande quand même (les 10 minutes passées en chemin), la fenêtre du geste
// s'efface sous elle, et le geste repart une fois la preuve donnée (apresRefus). La preuve passe par la clé d'accès ou
// l'application du compte ; sans l'une ni l'autre, par un code reçu à son e-mail (api/admin/compte/preuve). Les Réglages de
// l'admin et Mon compte de l'espace d'un client (components/admin/mon-compte.tsx, pour un membre interne) s'en servent.

type PreuveCompte = {
  /** Vrai sous <PreuveCompte> : hors de lui (un externe), un refus du serveur se dit comme un autre. */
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

/** Une marge, pour ne pas ouvrir un geste qu'une preuve sur le point d'expirer laisserait refuser. */
const MARGE_MS = 15_000;

export function PreuveCompte({ facteurs, prouveJusqua, children }: { facteurs: Facteurs; prouveJusqua: number | null; children: React.ReactNode }) {
  const jusqua = useRef(prouveJusqua ?? 0);
  // La session relue par le serveur (router.refresh) dit jusqu'à quand la preuve vaut : elle fait foi.
  useEffect(() => {
    jusqua.current = prouveJusqua ?? 0;
  }, [prouveJusqua]);
  const [apres, setApres] = useState<(() => unknown) | null>(null);

  const apresRefus = useCallback((refaire: () => unknown) => {
    jusqua.current = 0;
    setApres(() => refaire);
  }, []);
  const exiger = useCallback((geste: () => unknown) => {
    if (Date.now() < jusqua.current - MARGE_MS) return void geste();
    setApres(() => geste);
  }, []);

  return (
    <Contexte.Provider value={{ actif: true, facteurs, exiger, apresRefus, preuveOuverte: apres !== null }}>
      {children}
      <FenetrePreuve
        facteurs={facteurs}
        parCourriel={!facteurs.cle && !facteurs.code}
        route={ROUTE_PREUVE_EQUIPE}
        ouvert={apres !== null}
        fermer={() => setApres(null)}
        fait={async () => {
          const f = apres;
          jusqua.current = Date.now() + PREUVE_MS;
          setApres(null);
          await f?.();
        }}
      />
    </Contexte.Provider>
  );
}

/** La route du code par e-mail de l'équipe (au contrat de celle du clone). */
export const ROUTE_PREUVE_EQUIPE = "/api/admin/compte/preuve";
