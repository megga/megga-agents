"use client";

import "./globals.css";
import { useEffect } from "react";
import { poppins } from "@/app/admin/police";
import { LogoMegga } from "@/components/admin/logo-megga";
import { BOUTON } from "@/components/clone/styles";
import { TC } from "@/lib/textes-clone";

// Le dernier recours : une erreur dans la mise en page racine, ou que rien n'a rattrapée. Elle remplace tout le document, en
// français, aux couleurs claires du logiciel, avec « Réessayer » ; jamais la page d'erreur de Next, en anglais.
export default function ErreurGlobale({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <html lang="fr">
      <body className={`logiciel-clone ${poppins.variable} m-0 flex min-h-dvh flex-col bg-c-fond`}>
        <title>MEGGA</title>
        <header className="flex h-[78px] flex-none items-center px-8 max-[700px]:h-16 max-[700px]:px-5">
          <LogoMegga className="h-5 w-auto text-c-texte" />
        </header>
        <main role="alert" className="flex flex-1 flex-col items-center gap-4 px-4 pt-[140px] text-center">
          <p className="m-0 text-[16px] leading-6 font-medium text-c-texte">{TC.souci}</p>
          <button type="button" className={BOUTON} onClick={() => retry()}>
            {TC.reessayer}
          </button>
        </main>
      </body>
    </html>
  );
}
