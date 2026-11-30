"use client";

import { useEffect } from "react";
import { poppins } from "@/app/admin/police";
import { LogoMegga } from "@/components/admin/logo-megga";
import { Panne } from "@/components/clone/etats";

// Une erreur imprévue avant la coquille (la base injoignable pendant la vérification du titulaire, l'inscription) : la phrase
// et « Réessayer », dans la DA du logiciel, avec le logo ; jamais la page d'erreur de Next, en anglais.
export default function ErreurClone({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <div className={`logiciel-clone ${poppins.variable} @container flex min-h-dvh flex-col bg-c-fond`}>
      <header className="flex h-[78px] flex-none items-center px-8 max-[700px]:h-16 max-[700px]:px-5">
        <LogoMegga className="h-5 w-auto text-c-texte" />
      </header>
      <main className="flex-1">
        <Panne reessayer={retry} />
      </main>
    </div>
  );
}
