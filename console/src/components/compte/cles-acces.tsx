"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErreursChamps, Fait } from "@/components/admin/erreurs";
import { oublierSaisie } from "@/components/clone/etats";
import { cadre, champ, etiquette, titreBloc } from "@/components/admin/formulaire";
import { TS } from "@/lib/admin/textes-securite";
import { authClient } from "@/lib/auth-client";
import { navigateurDe } from "@/lib/navigateur";
import { type Facteurs, DERNIER_FACTEUR, PREUVE_ATTENDUE } from "@/lib/preuve";
import { useHabitsCompte } from "./habits";
import { FenetrePreuve } from "./preuve";

// Les clés d'accès d'un compte (WebAuthn, l'extension passkey de Better Auth) : la connexion préférée, sans mot de passe ni
// code, et la preuve d'identité au plancher du clone. Ajouter : le navigateur demande la clé (empreinte, visage, code de
// l'appareil) ; retirer se confirme. Un compte qui a déjà une clé ou un code les redonne d'abord (lib/auth.ts, exigerPreuve) ;
// un compte sans facteur fort ajoute sa première clé dans les 10 minutes qui suivent sa connexion, sinon il se reconnecte.
// Mon compte (entreprises) et Sécurité (clone) s'en servent ; la liste vient du serveur, relue après chaque geste. Une clé se
// renomme aussi (docs/clone-agent/24, étape 1), après confirmation et, pour un clone, la preuve d'identité ; un clone sans
// clé ni application la donne par un code reçu à son courriel (parCourriel).

export type Cle = { id: string; nom: string | null; creeLe: string };

/** L'habit de la console ; le logiciel du clone donne le sien (habits.tsx). */
const CONSOLE = {
  cadre,
  titre: titreBloc,
  etiquette,
  champ,
  bouton: "rounded-full bg-bleu px-4 py-2 text-[14px] font-bold text-on-bleu disabled:bg-eteint-fond disabled:text-eteint-texte",
  bouton2: "rounded-full px-4 py-2 text-[14px] font-semibold text-ink hover:bg-hover",
  petit: "rounded-full px-3 py-1.5 text-[13.5px] font-semibold text-muted-ink hover:bg-hover hover:text-ink",
  lien: "font-bold text-ink hover:underline",
  ligne: "trait flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-2.5",
};

export function ClesAcces({ cles, facteurs, sansFacteur, parCourriel = false, routePreuve }: {
  cles: Cle[];
  facteurs: Facteurs;
  sansFacteur?: React.ReactNode;
  parCourriel?: boolean;
  /** La route du code par e-mail : celle du clone par défaut, celle de l'équipe pour un membre interne (Mon compte). */
  routePreuve?: string;
}) {
  const router = useRouter();
  const h = useHabitsCompte(CONSOLE);
  const { demander, fenetre } = useDemande();
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [reconnecter, setReconnecter] = useState(false);
  // La clé en cours de renommage, et son nouveau nom.
  const [renommee, setRenommee] = useState<{ id: string; nom: string } | null>(null);
  // Le geste à refaire après la preuve d'identité.
  const [apresPreuve, setApresPreuve] = useState<(() => Promise<void>) | null>(null);

  /** Un refus de Better Auth : la preuve à donner, la reconnexion, ou une phrase. */
  const refus = (e: object, refaire: () => Promise<void>, sinon: string) => {
    const code = "code" in e ? e.code : undefined;
    if (code === PREUVE_ATTENDUE && (facteurs.cle || facteurs.code || parCourriel)) return setApresPreuve(() => refaire);
    if (code === PREUVE_ATTENDUE || code === "SESSION_NOT_FRESH") return setReconnecter(true);
    if (code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") return setErreur(TS.cleDejaPosee);
    if (code === DERNIER_FACTEUR) return setErreur(TS.sansFacteur);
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

  const renommer = (id: string, nom: string): Promise<void> =>
    geste(async () => {
      const { error } = await authClient.passkey.updatePasskey({ id, name: nom });
      if (error) return refus(error, () => renommer(id, nom), TS.erreurCle);
      setRenommee(null);
      setFait(TS.cleRenommee);
      router.refresh();
    });

  return (
    <section className={h.cadre} data-testid="cles-acces">
      {fenetre}
      <h2 className={h.titre}>{TS.cles}</h2>
      {cles.length ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {cles.map((c) => (
            <li key={c.id} className={h.ligne}>
              <span className="flex min-w-0 flex-col">
                <b className="truncate text-[14.5px] font-bold">{c.nom || TS.cleSansNom}</b>
                <span className="text-[12.5px] text-muted-ink" suppressHydrationWarning>
                  {TS.ajouteeLe(new Date(c.creeLe).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }))}
                </span>
              </span>
              <span className="flex flex-none gap-1">
                <button
                  type="button"
                  disabled={envoi}
                  className={h.petit}
                  onClick={() => setRenommee({ id: c.id, nom: c.nom || "" })}
                >
                  {TS.renommerCle}
                </button>
                <button
                  type="button"
                  disabled={envoi}
                  className={h.petit}
                  onClick={() => demander(TS.retirerCleConfirmer(c.nom || TS.cleSansNom), TS.retirerCle, () => void retirer(c.id))}
                >
                  {TS.retirerCle}
                </button>
              </span>
              {renommee?.id === c.id && (
                <form
                  className="flex w-full flex-wrap items-end gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const nom = renommee.nom.trim();
                    if (nom) demander(TS.renommerCleConfirmer(nom), TS.renommerCle, () => void renommer(c.id, nom));
                  }}
                >
                  <span className="flex min-w-[200px] flex-1 flex-col gap-1.5">
                    <Label htmlFor={`cle-nom-${c.id}`} className={h.etiquette}>{TS.cleNom}</Label>
                    <Input
                      id={`cle-nom-${c.id}`}
                      required
                      autoFocus
                      maxLength={60}
                      value={renommee.nom}
                      onChange={(e) => setRenommee({ id: c.id, nom: e.target.value })}
                      className={h.champ}
                    />
                  </span>
                  <button type="button" className={h.bouton2} onClick={() => setRenommee(null)}>
                    {TS.annuler}
                  </button>
                  <button type="submit" disabled={envoi || !renommee.nom.trim()} className={h.bouton}>{TS.renommerCle}</button>
                </form>
              )}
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
            className={h.lien}
            onClick={async () => {
              await authClient.signOut();
              oublierSaisie();
              // Une vraie navigation : Next garderait sinon les écrans du titulaire, cachés, dans la page (cacheComponents).
              window.location.replace("/connexion");
            }}
          >
            {TS.seReconnecter}
          </button>
        </p>
      )}
      <div>
        <button type="button" disabled={envoi} className={h.bouton} onClick={() => void ajouter()}>
          {TS.ajouterCle}
        </button>
      </div>
      <FenetrePreuve
        facteurs={facteurs}
        sansFacteur={sansFacteur}
        parCourriel={parCourriel}
        route={routePreuve}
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
