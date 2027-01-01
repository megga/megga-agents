"use client";

import { useEffect, useSyncExternalStore } from "react";
import { poppins } from "@/app/admin/police";
import { LogoMegga } from "@/components/admin/logo-megga";
import { prenomDeLaPage } from "@/components/clone/a-bientot";
import { BOUTON } from "@/components/clone/styles";
import { oublierSupport } from "@/components/clone/support-en-ligne";
import { TC } from "@/lib/textes-clone";

// La planche Deconnexion : le logo en haut, puis au milieu « À bientôt, prénom » et « Se reconnecter ». La scène de la planche
// (« On garde la maison ») n'est pas dans la copie de la toile : l'écran va sans elle, comme la planche quand elle manque.
// Sans prénom gardé dans l'onglet (une adresse ouverte à la main, un autre onglet, une page rechargée), la connexion. Le fond
// est là dès le premier rendu, sans fondu : seul le contenu entre (la toile, .lg-adieu sur le fond du logiciel).

const rien = () => () => {};

export function EcranABientot() {
  // undefined au rendu du serveur, puis le prénom de l'onglet, ou null.
  const prenom = useSyncExternalStore<string | null | undefined>(rien, prenomDeLaPage, () => undefined);
  // En s'arrêtant, le support réécrit dans l'onglet le message commencé : effacé de nouveau ici, où il n'est plus chargé.
  useEffect(oublierSupport, []);
  useEffect(() => {
    if (prenom === null) window.location.replace("/connexion");
  }, [prenom]);
  return (
    <div className={`logiciel-clone ${poppins.variable} @container flex h-dvh flex-col overflow-hidden bg-c-fond text-[15px] leading-6 text-c-texte-2 antialiased`}>
      <header className="ab-ecran flex h-[78px] flex-none items-center px-8 @max-[700px]:h-16 @max-[700px]:px-5">
        <LogoMegga className="h-5 w-auto text-c-texte" />
      </header>
      <main className="ab-ecran flex min-h-0 flex-1 flex-col items-center justify-center gap-7 px-6 pb-[78px] text-center @max-[700px]:gap-[22px] @max-[700px]:px-5 @max-[700px]:pb-16">
        {prenom && (
          <>
            <h1 className="ab-titre m-0 text-[40px] leading-12 font-medium tracking-[-1.3px] text-balance text-c-texte @max-[700px]:text-[30px] @max-[700px]:leading-9 @max-[700px]:tracking-[-0.9px]">
              {TC.aBientot(prenom)}
            </h1>
            <a href="/connexion" className={`${BOUTON} ab-bouton`}>
              {TC.seReconnecter}
            </a>
          </>
        )}
      </main>
    </div>
  );
}
