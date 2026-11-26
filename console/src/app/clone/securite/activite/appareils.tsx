"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Erreur } from "@/components/clone/carte";
import { Confirmation } from "@/components/admin/confirmation";
import { cadre, titreBloc } from "@/components/admin/formulaire";
import { Pastille } from "@/components/admin/pastille";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TA } from "@/lib/admin/textes";
import { TC } from "@/lib/textes-clone";

// Les appareils connectés d'un clone et « Ce n'était pas moi » (docs/clone-agent/24, étape 3) : l'appareil est déconnecté
// tout de suite (api/clone/activite), puis le changement de mot de passe s'ouvre ici même ; il ferme les autres sessions.

export type AppareilClone = { id: string; nom: string; ville: string | null; depuis: string; courant: boolean };

const bouton = "rounded-full bg-marque px-4 py-2 text-[14px] font-bold text-on-marque disabled:opacity-60";
const champ = "h-11 rounded-xl bg-bg px-3.5 text-[15px] text-ink";
const etiquette = "text-[13px] font-semibold text-muted-ink";

async function poster(corps: Record<string, unknown>): Promise<void> {
  const r = await fetch("/api/clone/activite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { erreur?: string }).erreur ?? TC.erreurGenerale);
}

export function AppareilsClone({ appareils }: { appareils: AppareilClone[] }) {
  const router = useRouter();
  const [motDePasse, setMotDePasse] = useState(false);
  return (
    <>
      <section className={cadre} data-testid="appareils">
        <h2 className={titreBloc}>{TA.appareilsConnectes}</h2>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {appareils.map((a) => (
            <li key={a.id} className="trait flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <b className="text-[14.5px] font-bold">{a.nom}</b>
                  {a.courant && <Pastille etat="ok" texte={TA.cetAppareil} />}
                </span>
                <span className="text-[13px] text-muted-ink">{[a.ville ? TC.presDe(a.ville) : null, a.depuis].filter(Boolean).join(", ")}</span>
              </span>
              {!a.courant && (
                <Confirmation
                  titre={TC.pasMoiConfirmer(a.nom)}
                  effet={TC.pasMoiEffet}
                  bouton={TC.pasMoi}
                  onConfirmer={async () => {
                    await poster({ geste: "pas-moi", session: a.id });
                    setMotDePasse(true);
                    router.refresh();
                  }}
                >
                  {TC.pasMoi}
                </Confirmation>
              )}
            </li>
          ))}
        </ul>
      </section>
      {motDePasse && <NouveauMotDePasse fermer={() => setMotDePasse(false)} />}
    </>
  );
}

function NouveauMotDePasse({ fermer }: { fermer: () => void }) {
  const router = useRouter();
  const [actuel, setActuel] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState(false);
  const [envoi, setEnvoi] = useState(false);

  async function changer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    if (nouveau !== confirmation) return setErreur(TA.confirmationDifferente);
    setEnvoi(true);
    try {
      await poster({ geste: "mot-de-passe", actuel, nouveau });
      setFait(true);
      router.refresh();
    } catch (x) {
      setErreur(x instanceof Error ? x.message : TC.erreurGenerale);
    } finally {
      setEnvoi(false);
    }
  }

  if (fait)
    return (
      <section className={cadre}>
        <p role="status" className="m-0 text-[14.5px] font-semibold text-ink">{TC.motDePasseChangeAutres}</p>
        <div>
          <button type="button" className="text-[13.5px] font-bold text-ink hover:underline" onClick={fermer}>{TA.fermer}</button>
        </div>
      </section>
    );

  const champMotDePasse = (id: string, titre: string, valeur: string, changer: (v: string) => void, auto: string) => (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id} className={etiquette}>{titre}</Label>
      <Input id={id} type="password" required value={valeur} autoComplete={auto} onChange={(e) => changer(e.target.value)} className={champ} />
    </div>
  );

  return (
    <form onSubmit={changer} className={cadre} data-testid="nouveau-mot-de-passe">
      <h2 className={titreBloc}>{TA.motDePasse}</h2>
      <p role="status" className="m-0 text-[14px] text-muted-ink">{TC.pasMoiFait}</p>
      <div className="grid gap-3 min-[700px]:grid-cols-3">
        {champMotDePasse("pas-moi-actuel", TA.motDePasseActuel, actuel, setActuel, "current-password")}
        {champMotDePasse("pas-moi-nouveau", TA.nouveauMotDePasse, nouveau, setNouveau, "new-password")}
        {champMotDePasse("pas-moi-confirmation", TA.confirmerMotDePasse, confirmation, setConfirmation, "new-password")}
      </div>
      <Erreur texte={erreur} />
      <div>
        <button type="submit" disabled={envoi || !actuel || !nouveau || !confirmation} className={bouton}>
          {TA.changerMotDePasse}
        </button>
      </div>
    </form>
  );
}
