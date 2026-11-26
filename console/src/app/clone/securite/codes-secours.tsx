"use client";

import { useState } from "react";
import { useAvecPreuve } from "@/components/clone/avec-preuve";
import { useDemande } from "@/components/admin/demande";
import { ErreursChamps } from "@/components/admin/erreurs";
import { cadre, champ, etiquette, titreBloc } from "@/components/admin/formulaire";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TS } from "@/lib/admin/textes-securite";
import { authClient } from "@/lib/auth-client";
import { type Facteurs, PREUVE_ATTENDUE } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

// Les codes de secours d'un clone (docs/clone-agent/24, étape 1), avec la double authentification : les voir (ceux encore
// valables, api/clone/codes-secours) ou les renouveler (Better Auth, le mot de passe à l'appui ; les anciens ne valent
// plus). L'un et l'autre attendent la preuve d'identité ; renouveler se confirme.

const bouton = "rounded-full bg-marque px-4 py-2 text-[14px] font-bold text-on-marque disabled:opacity-60";
const secondaire = "rounded-full px-4 py-2 text-[14px] font-semibold text-ink hover:bg-hover disabled:opacity-60";

export function CodesSecours({ facteurs }: { facteurs: Facteurs }) {
  const { avant, fenetre: confirmation } = useDemande();
  const { poster, demanderPreuve, fenetre } = useAvecPreuve(facteurs);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [motDePasse, setMotDePasse] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const geste = async (f: () => Promise<void>) => {
    setEnvoi(true);
    setErreur(null);
    try {
      await f();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : TC.erreurGenerale);
    } finally {
      setEnvoi(false);
    }
  };

  const voir = (): Promise<void> =>
    geste(async () => {
      const r = await poster("/api/clone/codes-secours", {}, voir);
      if (r) setCodes(((await r.json()) as { codes: string[] }).codes);
    });

  const renouveler = (): Promise<void> =>
    geste(async () => {
      const { data, error } = await authClient.twoFactor.generateBackupCodes({ password: motDePasse });
      if (error?.code === PREUVE_ATTENDUE) return demanderPreuve(renouveler);
      if (error || !data) throw new Error(TS.erreurMotDePasse);
      setMotDePasse("");
      setCodes(data.backupCodes);
    });

  return (
    <section className={cadre} data-testid="codes-secours">
      {confirmation}
      {fenetre}
      <h2 className={titreBloc}>{TC.secoursTitre}</h2>
      {codes ? (
        <>
          <p className="m-0 text-[14px] text-muted-ink">{TC.secoursRestants(codes.length)}</p>
          {codes.length > 0 && (
            <ul className="trait m-0 grid max-w-[360px] list-none grid-cols-2 gap-x-4 gap-y-1.5 rounded-2xl p-4 font-mono text-[14px] text-ink select-all">
              {codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
          <div>
            <button type="button" className={secondaire} onClick={() => setCodes(null)}>{TC.secoursMasquer}</button>
          </div>
        </>
      ) : (
        <div>
          <button type="button" disabled={envoi} className={secondaire} onClick={() => void voir()}>{TC.secoursVoir}</button>
        </div>
      )}
      <form onSubmit={avant(TC.secoursRenouvelerConfirmer, TC.secoursRenouveler, renouveler)} className="flex flex-col gap-3">
        <div className="flex max-w-[360px] flex-col gap-1.5">
          <Label htmlFor="secours-mot-de-passe" className={etiquette}>{TS.motDePasse}</Label>
          <Input id="secours-mot-de-passe" type="password" required autoComplete="current-password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} className={champ} />
        </div>
        <ErreursChamps erreur={erreur} />
        <div>
          <button type="submit" disabled={envoi || !motDePasse} className={bouton}>{TC.secoursRenouveler}</button>
        </div>
      </form>
    </section>
  );
}
