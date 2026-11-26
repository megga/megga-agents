"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { ErreursChamps, Fait } from "@/components/admin/erreurs";
import { cadre, titreBloc } from "@/components/admin/formulaire";
import { TS } from "@/lib/admin/textes-securite";
import { authClient } from "@/lib/auth-client";
import { navigateurDe } from "@/lib/navigateur";
import { type Facteurs, PREUVE_ATTENDUE } from "@/lib/preuve";
import { FenetrePreuve } from "./preuve";

// Les clés d'accès d'un compte (WebAuthn, l'extension passkey de Better Auth) : la connexion préférée, sans mot de passe ni
// code, et la preuve d'identité au plancher du clone. Ajouter : le navigateur demande la clé (empreinte, visage, code de
// l'appareil) ; retirer se confirme. Un compte qui a déjà une clé ou un code les redonne d'abord (lib/auth.ts, exigerPreuve) ;
// un compte sans facteur fort ajoute sa première clé dans les 10 minutes qui suivent sa connexion, sinon il se reconnecte.
// Mon compte (entreprises) et Sécurité (clone) s'en servent ; la liste vient du serveur, relue après chaque geste.

export type Cle = { id: string; nom: string | null; creeLe: string };

const bouton = "rounded-full bg-marque px-4 py-2 text-[14px] font-bold text-on-marque disabled:opacity-60";

export function ClesAcces({ cles, facteurs, sansFacteur }: { cles: Cle[]; facteurs: Facteurs; sansFacteur?: React.ReactNode }) {
  const router = useRouter();
  const { demander, fenetre } = useDemande();
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [reconnecter, setReconnecter] = useState(false);
  // Le geste à refaire après la preuve d'identité.
  const [apresPreuve, setApresPreuve] = useState<(() => Promise<void>) | null>(null);

  /** Un refus de Better Auth : la preuve à donner, la reconnexion, ou une phrase. */
  const refus = (e: object, refaire: () => Promise<void>, sinon: string) => {
    const code = "code" in e ? e.code : undefined;
    if (code === PREUVE_ATTENDUE && (facteurs.cle || facteurs.code)) return setApresPreuve(() => refaire);
    if (code === PREUVE_ATTENDUE || code === "SESSION_NOT_FRESH") return setReconnecter(true);
    if (code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") return setErreur(TS.cleDejaPosee);
    setErreur(sinon);
  };

  const geste = async (f: () => Promise<void>) => {
    setEnvoi(true);
    setErreur(null);
    setFait(null);
    try {
      await f();
    } finally {
      setEnvoi(false);
    }
  };

  const ajouter = (): Promise<void> =>
    geste(async () => {
      const { error } = await authClient.passkey.addPasskey({ name: navigateurDe(navigator.userAgent) });
      if (error) return refus(error, ajouter, TS.erreurCle);
      setFait(TS.cleAjoutee);
      router.refresh();
    });

  const retirer = (id: string): Promise<void> =>
    geste(async () => {
      const { error } = await authClient.passkey.deletePasskey({ id });
      if (error) return refus(error, () => retirer(id), TS.erreurCle);
      setFait(TS.cleRetiree);
      router.refresh();
    });

  return (
    <section className={cadre} data-testid="cles-acces">
      {fenetre}
      <h2 className={titreBloc}>{TS.cles}</h2>
      {cles.length ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {cles.map((c) => (
            <li key={c.id} className="trait flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5">
              <span className="flex min-w-0 flex-col">
                <b className="truncate text-[14.5px] font-bold">{c.nom || TS.cleSansNom}</b>
                <span className="text-[12.5px] text-muted-ink" suppressHydrationWarning>
                  {TS.ajouteeLe(new Date(c.creeLe).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }))}
                </span>
              </span>
              <button
                type="button"
                disabled={envoi}
                className="rounded-full px-3 py-1.5 text-[13.5px] font-semibold text-muted-ink hover:bg-hover hover:text-ink"
                onClick={() => demander(TS.retirerCleConfirmer(c.nom || TS.cleSansNom), TS.retirerCle, () => void retirer(c.id))}
              >
                {TS.retirerCle}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-[14px] text-muted-ink">{TS.sansCle}</p>
      )}
      <ErreursChamps erreur={erreur} />
      <Fait texte={fait} />
      {reconnecter && (
        <p role="status" className="m-0 flex flex-wrap items-center gap-2 text-[14px] text-muted-ink">
          {TS.reconnecter}
          <button
            type="button"
            className="font-bold text-ink hover:underline"
            onClick={async () => {
              await authClient.signOut();
              router.replace("/connexion");
              router.refresh();
            }}
          >
            {TS.seReconnecter}
          </button>
        </p>
      )}
      <div>
        <button type="button" disabled={envoi} className={bouton} onClick={() => void ajouter()}>
          {TS.ajouterCle}
        </button>
      </div>
      <FenetrePreuve
        facteurs={facteurs}
        sansFacteur={sansFacteur}
        ouvert={apresPreuve !== null}
        fermer={() => setApresPreuve(null)}
        fait={async () => {
          const f = apresPreuve;
          setApresPreuve(null);
          await f?.();
        }}
      />
    </section>
  );
}
