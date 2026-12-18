"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BoutonsFournisseurs, Ou } from "@/components/connexion/fournisseurs";
import { ChampMotDePasse } from "@/components/clone/champ-mot-de-passe";
import { EntreeClone } from "@/components/clone/entree";
import { Actions, BOUTON, BOUTON2, CHAMP_15, CONTOUR, CONTOUR_BOUTON, ETIQUETTE_TOILE, Erreur, LIEN } from "@/components/clone/entree-styles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { purgerPerimees } from "@/lib/clone-premiers-pas";
import type { Fournisseur } from "@/lib/fournisseurs";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

import { messageErreur } from "./erreurs";

export { messageErreur } from "./erreurs";

/** La clé, l'icône de la toile (A. Connexion : key de Font Awesome 6 Solid, 18 px), à la couleur du texte. */
function IconeCle() {
  return (
    <svg viewBox="-64 -64 640 640" aria-hidden="true" className="size-[18px]">
      <path
        fill="currentColor"
        d="M336 352c97.2 0 176-78.8 176-176S433.2 0 336 0S160 78.8 160 176c0 18.7 2.9 36.8 8.3 53.7L7 391c-4.5 4.5-7 10.6-7 17v80c0 13.3 10.7 24 24 24h80c13.3 0 24-10.7 24-24v-40h40c13.3 0 24-10.7 24-24v-40h40c6.4 0 12.5-2.5 17-7l33.3-33.3c16.9 5.4 35 8.3 53.7 8.3m40-256a40 40 0 1 1 0 80a40 40 0 1 1 0-80"
      />
    </svg>
  );
}
export { retourSur } from "./retour";

/** L'adresse où Google, Microsoft ou Apple renvoient une erreur (?error=<code>, dite par messageErreur dans page.tsx). */
const RETOUR_ERREUR = "/connexion";

/**
 * retour : déjà passé par retourSur (page.tsx) ; on y va après la connexion. erreur : la phrase d'une erreur au retour de
 * Google, Microsoft ou Apple (page.tsx), montrée dès l'ouverture. inscription : l'inscription est ouverte (inscriptionOuverte) ;
 * sinon, l'écran ne propose pas de créer un compte (un compte se crée depuis un lien d'invitation).
 */
export function Connexion({ fournisseurs, retour, erreur: erreurInitiale = null, inscription: inscriptionPossible, clone = false, contact = null }: {
  /** Google, Microsoft, Apple : seulement sur l'espace client (page.tsx). */
  fournisseurs: Fournisseur[];
  retour: string;
  erreur?: string | null;
  inscription: boolean;
  /** Le lien vers l'inscription d'un clone (l'espace client, la porte branchée). */
  clone?: boolean;
  /** L'adresse du support (CONTACT_SECURITE) : « le support » d'un compte suspendu y mène ; sans elle, la phrase seule. */
  contact?: string | null;
}) {
  const [mode, setMode] = useState<"connexion" | "inscription">("connexion");
  const [entreprise, setEntreprise] = useState("");
  const [courriel, setCourriel] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [erreur, setErreur] = useState<string | null>(erreurInitiale);
  // repos, puis envoi (« Connexion en cours »), puis connecte (« Connecté ») le temps que la page suivante arrive.
  const [etape, setEtape] = useState<"repos" | "envoi" | "connecte">("repos");
  const inscription = inscriptionPossible && mode === "inscription";
  const router = useRouter();
  // Un onboarding abandonné ne reste pas dans ce navigateur au-delà de trente jours (lot 6).
  useEffect(() => {
    try {
      purgerPerimees(localStorage, Date.now());
    } catch {
      // le stockage refusé : rien n'y est gardé
    }
  }, []);

  /** La clé d'accès : la connexion préférée, sans mot de passe ni code. Renoncer dans le navigateur ne dit rien. */
  async function avecCle() {
    setErreur(null);
    setEtape("envoi");
    const { error } = await authClient.signIn.passkey();
    if (error) {
      const code = "code" in error ? error.code : undefined;
      if (code !== "AUTH_CANCELLED" && code !== "ERROR_CEREMONY_ABORTED") setErreur(code === "BANNED_USER" || code === "MOT_DE_PASSE_ET_CODE" ? messageErreur(code) : T.erreurCle);
      setEtape("repos");
      return;
    }
    setEtape("connecte");
    router.replace(retour);
  }

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    if (inscription && motDePasse.length < 8) return setErreur(T.erreurMotDePasse);
    setEtape("envoi");
    const { data, error } = inscription
      ? await authClient.signUp.email({ name: entreprise.trim(), email: courriel.trim(), password: motDePasse })
      : await authClient.signIn.email({ email: courriel.trim(), password: motDePasse });
    if (error) {
      setErreur(messageErreur(error.code));
      setEtape("repos");
      return;
    }
    // La double authentification : la connexion finit sur /connexion/code (le client de Better Auth y mène).
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) return;
    setEtape("connecte");
    // Une seule navigation : la page suivante est rendue à la demande, avec la nouvelle session (pas de refresh en plus).
    router.replace(retour);
  }

  const titre = inscription ? T.inscriptionTitre : T.connexionTitre;
  const bas = clone && !inscription ? (
    <>
      {TC.pasDeCompte}{" "}
      <Link href="/clone/inscription" className={`font-medium text-ink no-underline hover:underline ${CONTOUR}`}>{TC.titre}</Link>
    </>
  ) : inscriptionPossible ? (
    <>
      {inscription ? T.dejaUnCompte : T.pasDeCompte}{" "}
      <button
        type="button"
        className="font-medium text-ink no-underline hover:underline"
        onClick={() => {
          setMode(inscription ? "connexion" : "inscription");
          setErreur(null);
        }}
      >
        {inscription ? T.seConnecter : T.inscriptionTitre}
      </button>
    </>
  ) : undefined;

  // La nouvelle DA (toile Logiciel du clone, A. Connexion : Nilo et Brio) : Google, Microsoft, Apple d'abord (décisions de Julien
  // du 29.11.2026), puis « ou » et l'e-mail ; « Mot de passe oublié » à gauche, « Se connecter » à droite ; la clé d'accès en bas.
  // La carte serrée de la toile (.carte.serre : 36 px autour, 14 px entre les blocs) : avec une erreur, l'écran tient encore
  // dans 900 px de haut sans défiler.
  return (
    <EntreeClone scene="connexion" serre titre={inscription ? titre : undefined} bas={bas}>
      {!inscription && <h1 className="sr-only">{titre}</h1>}
      {!inscription && fournisseurs.length > 0 && (
        <>
          <BoutonsFournisseurs fournisseurs={fournisseurs} retour={RETOUR_ERREUR} desactive={etape !== "repos"} />
          <Ou />
        </>
      )}

      <form onSubmit={valider} className="flex flex-col gap-3.5">
        {inscription && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="entreprise" className={ETIQUETTE_TOILE}>{T.entreprise}</Label>
            <Input id="entreprise" required maxLength={120} autoComplete="organization" value={entreprise} onChange={(e) => setEntreprise(e.target.value)} className={CHAMP_15} />
          </div>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor="courriel" className={ETIQUETTE_TOILE}>{T.courriel}</Label>
          <Input id="courriel" type="email" required autoComplete="email" value={courriel} onChange={(e) => setCourriel(e.target.value)} className={CHAMP_15} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="mot-de-passe" className={ETIQUETTE_TOILE}>{T.motDePasse}</Label>
          <ChampMotDePasse
            id="mot-de-passe"
            required
            oeilEteint={etape !== "repos"}
            autoComplete={inscription ? "new-password" : "current-password"}
            // Les huit points de la toile, à la connexion seulement (la création d'un compte n'a pas de planche).
            placeholder={inscription ? undefined : "••••••••"}
            value={motDePasse}
            onChange={(e) => setMotDePasse(e.target.value)}
            className={CHAMP_15}
          />
        </div>
        <Erreur texte={erreur} lien={erreur === T.compteSuspendu && contact ? { mot: T.leSupport, href: `mailto:${contact}` } : null} />
        <Actions
          lien={
            // Un compte suspendu : pas de mot de passe à retrouver, seulement le support.
            clone && !inscription && erreur !== T.compteSuspendu ? (
              <a href="/connexion/oublie" className={`${LIEN} ${CONTOUR}`}>
                {TC.oubliLien}
              </a>
            ) : undefined
          }
        >
          <Button type="submit" disabled={etape !== "repos"} aria-live="polite" className={`${BOUTON} ${CONTOUR_BOUTON}`}>
            {etape === "connecte" ? T.connecte : etape === "envoi" ? (inscription ? T.creationEnCours : T.connexionEnCours) : inscription ? T.creerCompte : T.seConnecter}
          </Button>
        </Actions>
      </form>

      {!inscription && (
        <div className="flex justify-center">
          <Button type="button" disabled={etape !== "repos"} className={`${BOUTON2} ${CONTOUR_BOUTON} gap-2`} onClick={avecCle}>
            <IconeCle />
            {T.avecCle}
          </Button>
        </div>
      )}
    </EntreeClone>
  );
}
