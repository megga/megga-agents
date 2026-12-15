"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import type { Fournisseur } from "@/lib/fournisseurs";
import { T } from "@/lib/textes";

// Google, Microsoft et Apple sur l'espace client (décisions de Julien du 29.11.2026 ; toile Connexion) : trois boutons en
// pilule de 36 px, en fond blanc comme la toile (.fz-btn : #FFFFFF, texte #1F1F1F, #F2F2F2 au survol ; le style clair des trois
// marques, celui qu'Apple demande sur fond sombre ; issue #457, Julien, 13.12.2026), avec les logos officiels en couleurs et la
// pomme noire. « Continuer avec … » sert à se connecter comme à créer son clone : un nouveau compte passe par « Presque fini ».

/** Les logos officiels : le G de Google en quatre couleurs, les quatre carrés de Microsoft, la pomme d'Apple à la couleur du texte (noire sur les boutons blancs). */
export function LogoFournisseur({ fournisseur, className = "size-[18px]" }: { fournisseur: Fournisseur; className?: string }) {
  if (fournisseur === "google")
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true" className={className}>
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      </svg>
    );
  if (fournisseur === "microsoft")
    return (
      <svg viewBox="0 0 19 19" aria-hidden="true" className={className}>
        <rect width="9" height="9" fill="#F25022" />
        <rect x="10" width="9" height="9" fill="#7FBA00" />
        <rect y="10" width="9" height="9" fill="#00A4EF" />
        <rect x="10" y="10" width="9" height="9" fill="#FFB900" />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path
        fill="currentColor"
        d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"
      />
    </svg>
  );
}

const TEXTE: Record<Fournisseur, string> = { google: T.avecGoogle, microsoft: T.avecMicrosoft, apple: T.avecApple };

/**
 * Le bouton d'un fournisseur, blanc comme la toile (.fz-btn) ; aux mesures des boutons MEGGA (36 px, Poppins 500 en 14 px) ;
 * au clavier, le contour clair de la toile (2 px, à 2 px).
 */
export const BOUTON_FOURNISSEUR =
  "flex h-9 w-full cursor-pointer items-center justify-center gap-2.5 rounded-full border-0 bg-[#FFFFFF] px-3 text-[14px] leading-[17.5px] font-medium whitespace-nowrap text-[#1F1F1F] enabled:hover:bg-[#F2F2F2] focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ink disabled:cursor-default disabled:bg-eteint-fond disabled:text-eteint-texte";

/**
 * Les boutons des fournisseurs allumés. Un départ à la fois : les boutons restent pris le temps que la page parte. `retour` :
 * la page où revient une erreur (?error=<code>, dite par une phrase). Un compte neuf va à « Presque fini ».
 */
export function BoutonsFournisseurs({ fournisseurs, retour, desactive = false }: { fournisseurs: Fournisseur[]; retour: string; desactive?: boolean }) {
  const [part, setPart] = useState(false);
  if (!fournisseurs.length) return null;
  const partir = (provider: Fournisseur) => {
    setPart(true);
    void authClient.signIn
      .social({ provider, callbackURL: "/", newUserCallbackURL: "/clone/inscription", errorCallbackURL: retour, requestSignUp: true })
      .then(({ error }) => {
        if (error) setPart(false);
      });
  };
  return (
    <div className="flex flex-col gap-2">
      {fournisseurs.map((f) => (
        <button key={f} type="button" disabled={desactive || part} className={BOUTON_FOURNISSEUR} onClick={() => partir(f)}>
          {/* La pomme noire de la toile (fill #000) ; ailleurs (Comptes liés), elle garde la couleur du texte. */}
          <LogoFournisseur fournisseur={f} className={f === "apple" ? "size-[18px] text-[#000000]" : undefined} />
          {TEXTE[f]}
        </button>
      ))}
    </div>
  );
}

/** « ou », entre les fournisseurs et l'e-mail : le mot seul, sans trait. */
export function Ou() {
  return <p className="m-0 text-center text-[13px] leading-[18px] text-faint">{T.ou}</p>;
}
