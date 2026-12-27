"use client";

import { useState } from "react";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { FenetrePreuve } from "@/components/compte/preuve";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

/**
 * Un geste de Sécurité d'un clone (docs/clone-agent/24, étape 1) qui attend la preuve d'identité : la route répond 403 avec
 * preuve: true, la fenêtre « Confirmez votre identité » s'ouvre (la clé, le code de l'application ou de secours, ou un code
 * reçu par courriel pour un compte sans l'une ni l'autre), puis le geste repart de lui-même. poster rend la réponse réussie,
 * null quand la preuve est demandée, et lève l'erreur dite par la route sinon.
 */
export function useAvecPreuve(facteurs: Facteurs) {
  const { apres, setApres, poster, demanderPreuve } = useAttentePreuve();
  const fenetre = (
    <FenetrePreuve
      facteurs={facteurs}
      parCourriel
      ouvert={apres !== null}
      fermer={() => setApres(null)}
      fait={async () => {
        const f = apres;
        setApres(null);
        await f?.();
      }}
    />
  );
  return { poster, demanderPreuve, fenetre };
}

/** Le geste qui attend sa preuve (`apres`), sans la fenêtre : l'étape de sécurité la demande dans sa carte. */
export function useAttentePreuve() {
  const [apres, setApres] = useState<(() => Promise<void>) | null>(null);

  async function poster(url: string, corps: unknown, refaire: () => Promise<void>): Promise<Response | null> {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...enteteCompte() }, body: JSON.stringify(corps) });
    if (r.ok) return r;
    const c = (await r.json().catch(() => ({}))) as { erreur?: string; preuve?: boolean };
    if (r.status === 403 && c.preuve) {
      setApres(() => refaire);
      return null;
    }
    throw new Error(c.erreur ?? TC.erreurGenerale);
  }

  /** Un refus de Better Auth (son client) qui demande la preuve : la fenêtre s'ouvre, puis `refaire`. */
  const demanderPreuve = (refaire: () => Promise<void>) => setApres(() => refaire);

  return { apres, setApres, poster, demanderPreuve };
}
