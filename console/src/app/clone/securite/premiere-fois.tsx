"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BOUTON, Erreur } from "@/components/clone/carte";
import { Button } from "@/components/ui/button";
import { TS } from "@/lib/admin/textes-securite";
import { authClient } from "@/lib/auth-client";
import { navigateurDe } from "@/lib/navigateur";
import { PREUVE_ATTENDUE } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { MiseEnPlace } from "./mise-en-place";

/**
 * La première fois, sans clé ni code : une clé d'accès d'abord (le navigateur la demande : empreinte, visage, code de
 * l'appareil), ou une application de codes (MiseEnPlace), ou passer. La clé s'ajoute dans les 10 minutes qui suivent la
 * connexion (lib/auth.ts) : juste après l'inscription, rien à redonner ; plus tard, on se reconnecte d'abord.
 */
export function PremiereFois() {
  const [appli, setAppli] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const router = useRouter();
  const allerAuClone = () => {
    router.replace("/clone");
    router.refresh();
  };

  async function ajouter() {
    setErreur(null);
    setEnvoi(true);
    const { error } = await authClient.passkey.addPasskey({ name: navigateurDe(navigator.userAgent) });
    setEnvoi(false);
    if (!error) return allerAuClone();
    const code = "code" in error ? error.code : undefined;
    setErreur(code === PREUVE_ATTENDUE || code === "SESSION_NOT_FRESH" ? TS.reconnecter : TS.erreurCle);
  }

  if (appli) return <MiseEnPlace />;
  return (
    <div className="flex flex-col gap-3.5">
      <Button type="button" disabled={envoi} className={BOUTON} onClick={ajouter}>
        {TS.ajouterCle}
      </Button>
      <Erreur texte={erreur} />
      <Button type="button" variant="outline" className="h-11 rounded-full text-[15px] font-semibold" onClick={() => setAppli(true)}>
        {TC.avecAppli}
      </Button>
      <Button type="button" variant="ghost" className="h-10 rounded-full text-muted-ink" onClick={allerAuClone}>
        {TC.passer}
      </Button>
    </div>
  );
}
