"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BoutonsFournisseurs, Ou } from "@/components/connexion/fournisseurs";
import { EntreeClone } from "@/components/clone/entree";
import { Actions, BOUTON, BOUTON2, CHAMP, CONTOUR, ETIQUETTE, Erreur, LIEN } from "@/components/clone/entree-styles";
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

/** La clé, l'icône de la toile (A. Connexion), à la couleur du texte. */
function IconeCle() {
  return (
    <svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" className="size-[18px]">
      <path d="M232,98.36C230.73,136.92,198.67,168,160.09,168a71.68,71.68,0,0,1-26.92-5.17h0L120,176H96v24H72v24H40a8,8,0,0,1-8-8V187.31a8,8,0,0,1,2.34-5.65l58.83-58.83h0A71.68,71.68,0,0,1,88,95.91c0-38.58,31.08-70.64,69.64-71.87A72,72,0,0,1,232,98.36Z" opacity="0.2" />
      <path d="M216.57,39.43A80,80,0,0,0,83.91,120.78L28.69,176A15.86,15.86,0,0,0,24,187.31V216a16,16,0,0,0,16,16H72a8,8,0,0,0,8-8V208H96a8,8,0,0,0,8-8V184h16a8,8,0,0,0,5.66-2.34l9.56-9.57A79.73,79.73,0,0,0,160,176h.1A80,80,0,0,0,216.57,39.43ZM224,98.1c-1.09,34.09-29.75,61.86-63.89,61.9H160a63.7,63.7,0,0,1-23.65-4.51,8,8,0,0,0-8.84,1.68L116.69,168H96a8,8,0,0,0-8,8v16H72a8,8,0,0,0-8,8v16H40V187.31l58.83-58.82a8,8,0,0,0,1.68-8.84A63.72,63.72,0,0,1,96,95.92c0-34.14,27.81-62.8,61.9-63.89A64,64,0,0,1,224,98.1ZM192,76a12,12,0,1,1-12-12A12,12,0,0,1,192,76Z" />
    </svg>
  );
}
export { retourSur } from "./retour";

/**
 * Le champ aux mesures de la toile (.champ) : 15 px à toutes les largeurs (le champ commun passe à 14 px sur un ordinateur), et
 * aucun liseré (la classe « trait » du composant Input l'emportait sur le border-0 du champ commun).
 */
const CHAMP_15 = `${CHAMP} border-0! md:text-[15px]`;
/**
 * Le contour au clavier des deux boutons (la toile, .btn:focus-visible : 2 px, clair, à 2 px). Le composant Button retire tout
 * contour (outline-none) : sans cette classe, ces boutons n'en avaient aucun au clavier.
 */
const CONTOUR_BOUTON = `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid ${CONTOUR}`;
/** L'étiquette à l'interligne de la toile (.lbl : celui de la police, 22,5 px). */
const ETIQUETTE_TOILE = `${ETIQUETTE} leading-[22.5px]`;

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
      <a href="/clone/inscription" className={`font-medium text-ink no-underline hover:underline ${CONTOUR}`}>{TC.titre}</a>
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
          <Input
            id="mot-de-passe"
            type="password"
            required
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
