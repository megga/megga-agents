"use client";

import { useState } from "react";
import { useAvecPreuve } from "@/components/clone/avec-preuve";
import { useDemande } from "@/components/admin/demande";
import { ErreursChamps } from "@/components/admin/erreurs";
import { CARTE as cadre, TITRE_BLOC as titreBloc } from "@/components/clone/styles";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

// Les codes de secours d'un clone (docs/clone-agent/24, étape 1), avec la double authentification, comme la toile (Réglages,
// Compte et sécurité) : les voir (ceux encore valables), les copier, ou en demander de nouveaux (les anciens ne valent plus).
// Voir et renouveler passent par api/clone/codes-secours et attendent la preuve d'identité, jamais le mot de passe, qu'un
// compte né de Google, Microsoft ou Apple n'a pas (lot 4 de l'audit, B4) ; renouveler se confirme.

const secondaire = "rounded-full px-4 py-2 text-[14px] font-semibold text-ink hover:bg-hover disabled:opacity-60";

export function CodesSecours({ facteurs }: { facteurs: Facteurs }) {
  const { demander, fenetre: confirmation } = useDemande();
  const { poster, fenetre } = useAvecPreuve(facteurs);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [copies, setCopies] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  /** Voir (sans geste) ou renouveler : la preuve d'abord si la dernière a plus de 10 minutes, puis le geste repart de lui-même. */
  const demande = async (corps: Record<string, unknown>): Promise<void> => {
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await poster("/api/clone/codes-secours", corps, () => demande(corps));
      if (!r) return;
      setCodes(((await r.json()) as { codes: string[] }).codes);
      setCopies(false);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : TC.erreurGenerale);
    } finally {
      setEnvoi(false);
    }
  };

  async function copier(liste: string[]) {
    try {
      await navigator.clipboard.writeText(liste.join("\n"));
      setCopies(true);
    } catch {
      setErreur(TC.erreurGenerale);
    }
  }

  return (
    <section className={cadre} data-testid="codes-secours">
      {confirmation}
      {fenetre}
      <h2 className={titreBloc}>{TC.secoursTitre}</h2>
      {codes ? (
        <>
          <p className="m-0 text-[14px] text-muted-ink">{TC.secoursRestants(codes.length)}</p>
          {codes.length > 0 && (
            <ul className="m-0 grid max-w-[360px] list-none grid-cols-2 gap-x-4 gap-y-1.5 rounded-2xl p-4 font-mono text-[14px] text-ink select-all">
              {codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-1">
            {codes.length > 0 && (
              <button type="button" className={secondaire} onClick={() => void copier(codes)}>
                {copies ? TC.secoursCopies : TC.copier}
              </button>
            )}
            <button type="button" disabled={envoi} className={secondaire} onClick={() => demander(TC.secoursRemplacerConfirmer, TC.secoursRemplacer, () => void demande({ geste: "renouveler" }))}>
              {TC.secoursNouveaux}
            </button>
            <button type="button" className={secondaire} onClick={() => setCodes(null)}>{TC.secoursMasquer}</button>
          </div>
        </>
      ) : (
        <div>
          <button type="button" disabled={envoi} className={secondaire} onClick={() => void demande({})}>{TC.secoursVoir}</button>
        </div>
      )}
      <ErreursChamps erreur={erreur} />
    </section>
  );
}
