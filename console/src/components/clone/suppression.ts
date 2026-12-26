"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { partirVersABientot } from "@/components/clone/a-bientot";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { oublierSaisie } from "@/components/clone/etats";
import { TC } from "@/lib/textes-clone";

// La suppression du compte ou du clone seul (api/clone/effacer), sans son habit : la raison, les précisions, l'appel et ses
// refus. Les fenêtres des Réglages (app/clone/(logiciel)/donnees.tsx) et l'étape de sécurité d'un clone
// (app/clone/securite/premiere/suppression.tsx) font la même.

export type Raison = keyof typeof TC.raisonsDepart;
export const RAISONS = Object.entries(TC.raisonsDepart) as [Raison, string][];

/** Le refus d'une route : « preuve » quand elle attend l'identité, sinon la phrase à dire. */
export async function direRefus(r: Response | null): Promise<{ preuve: true } | { erreur: string }> {
  const c = ((await r?.json().catch(() => null)) as { erreur?: string; preuve?: unknown } | null) ?? {};
  return r?.status === 403 && c.preuve === true ? { preuve: true } : { erreur: c.erreur ?? TC.erreurGenerale };
}

/** `demanderPreuve` : l'identité manque ; `partir` : c'est fait, la page s'en va (fermer ce qui est ouvert). */
export function useSuppression({ cloneSeul, demanderPreuve, partir }: { cloneSeul: boolean; demanderPreuve: () => void; partir: () => void }) {
  const router = useRouter();
  const [raison, setRaison] = useState<Raison | null>(null);
  const [precisions, setPrecisions] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  function oublier() {
    setErreur(null);
    setRaison(null);
    setPrecisions("");
  }

  /** Rend vrai quand c'est supprimé. */
  async function supprimer(): Promise<boolean> {
    if (!raison) return false;
    setEnvoi(true);
    setErreur(null);
    const corps = { raison, precisions, ...(cloneSeul ? { cloneSeul } : {}) };
    const r = await fetch("/api/clone/effacer", { method: "POST", headers: { "content-type": "application/json", ...enteteCompte() }, body: JSON.stringify(corps) }).catch(() => null);
    setEnvoi(false);
    // La place n'est plus là : la page se relit, la question redevient celle du compte.
    if (r?.status === 409) router.refresh();
    // Le plancher : la clé d'accès ou le code de l'application, puis la suppression reprend d'elle-même.
    if (!r?.ok) {
      const refus = await direRefus(r);
      if ("preuve" in refus) demanderPreuve();
      else setErreur(refus.erreur);
      return false;
    }
    // Le clone seul : la session reste, une vraie navigation mène à l'espace de l'entreprise.
    if (r.status === 200) {
      const { suite } = ((await r.json().catch(() => null)) as { suite?: string } | null) ?? {};
      oublierSaisie();
      partir();
      window.location.replace(suite ?? "/");
      return true;
    }
    // « À bientôt », comme la toile (Réglages, supprimer), par une vraie navigation : rien du compte effacé ne reste caché
    // dans la page (cacheComponents).
    oublierSaisie();
    partir();
    await partirVersABientot();
    return true;
  }

  return { raison, setRaison, precisions, setPrecisions, erreur, envoi, supprimer, oublier };
}
