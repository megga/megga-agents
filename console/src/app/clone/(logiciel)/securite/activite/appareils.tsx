"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Confirmation } from "@/components/admin/confirmation";
import { Fait } from "@/components/admin/erreurs";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { CARTE as cadre, TITRE_BLOC as titreBloc } from "@/components/clone/styles";
import { Pastille } from "@/components/admin/pastille";
import { TA } from "@/lib/admin/textes";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { ChangerMotDePasse } from "../mot-de-passe";

// Les appareils connectés d'un clone (docs/clone-agent/24, étapes 1 et 3), par api/clone/activite : déconnecter un autre
// appareil, ou tous les autres ; « Ce n'était pas moi » le déconnecte tout de suite, puis le changement de mot de passe
// s'ouvre ici même, après la preuve d'identité (api/clone/mot-de-passe). Un compte né de Google, Microsoft ou Apple, sans mot
// de passe (motDePasse à false), en crée un : jamais de « mot de passe actuel » qu'il n'a pas (lot 4 de l'audit, B4). Chaque
// geste se confirme.

export type AppareilClone = { id: string; nom: string; ville: string | null; depuis: string; courant: boolean };

async function poster(corps: Record<string, unknown>): Promise<void> {
  const r = await fetch("/api/clone/activite", { method: "POST", headers: { "content-type": "application/json", ...enteteCompte() }, body: JSON.stringify(corps) });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { erreur?: string }).erreur ?? TC.erreurGenerale);
}

export function AppareilsClone({ appareils, facteurs, motDePasse = true }: { appareils: AppareilClone[]; facteurs: Facteurs; motDePasse?: boolean }) {
  const router = useRouter();
  // Après « Ce n'était pas moi » : le formulaire du mot de passe, tel qu'il faut à ce moment-là (le créer, ou le changer), même
  // une fois la page relue après sa création.
  const [securiser, setSecuriser] = useState<{ existe: boolean } | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const geste = async (corps: Record<string, unknown>, texte: string | null) => {
    setFait(null);
    await poster(corps);
    setFait(texte);
    router.refresh();
  };
  const autres = appareils.filter((a) => !a.courant).length;
  return (
    <>
      <section className={cadre} data-testid="appareils">
        <h2 className={titreBloc}>{TA.appareilsConnectes}</h2>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {appareils.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <b className="text-[14.5px] font-medium">{a.nom}</b>
                  {a.courant && <Pastille etat="ok" texte={TA.cetAppareil} />}
                </span>
                <span className="text-[13px] text-muted-ink">{[a.ville ? TC.presDe(a.ville) : null, a.depuis].filter(Boolean).join(", ")}</span>
              </span>
              {!a.courant && (
                <span className="flex flex-wrap gap-1.5">
                  <Confirmation
                    titre={TC.deconnecterConfirmer(a.nom)}
                    effet={TC.deconnecterEffet}
                    bouton={TC.deconnecter}
                    onConfirmer={() => geste({ geste: "deconnecter", session: a.id }, TC.appareilDeconnecte)}
                  >
                    {TC.deconnecter}
                  </Confirmation>
                  <Confirmation
                    titre={TC.pasMoiConfirmer(a.nom)}
                    effet={motDePasse ? TC.pasMoiEffet : TC.pasMoiEffetCreer}
                    bouton={TC.pasMoi}
                    onConfirmer={async () => {
                      await geste({ geste: "pas-moi", session: a.id }, null);
                      setSecuriser({ existe: motDePasse });
                    }}
                  >
                    {TC.pasMoi}
                  </Confirmation>
                </span>
              )}
            </li>
          ))}
        </ul>
        <Fait texte={fait} />
        {autres > 1 && (
          <div>
            <Confirmation
              titre={TC.deconnecterAutresConfirmer}
              effet={TC.deconnecterAutresEffet}
              bouton={TC.deconnecterAutres}
              onConfirmer={() => geste({ geste: "deconnecter-autres" }, TC.autresDeconnectes)}
            >
              {TC.deconnecterAutres}
            </Confirmation>
          </div>
        )}
      </section>
      {securiser && (
        <ChangerMotDePasse facteurs={facteurs} intro={securiser.existe ? TC.pasMoiFait : TC.pasMoiFaitCreer} id="nouveau-mot-de-passe" existe={securiser.existe} />
      )}
    </>
  );
}
