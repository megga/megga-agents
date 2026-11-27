"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { messageErreur } from "@/app/connexion/erreurs";
import { BasEquipe, BOUTON2_EQUIPE, BOUTON_EQUIPE, CHAMP_EQUIPE, ErreurEquipe, ETIQUETTE_EQUIPE, Ou, TITRE_EQUIPE } from "@/components/admin/cadre-equipe";
import { Label } from "@/components/ui/label";
import { authEquipe } from "@/lib/admin/auth-equipe";
import { T } from "@/lib/textes";

/** L'adresse où Google ou Microsoft renvoient une erreur (?error=<code>, dite par messageErreur dans page.tsx). */
const RETOUR_ERREUR = "/admin/connexion";

/**
 * La connexion de l'équipe : la clé d'accès d'abord, puis l'e-mail et le mot de passe. Ni inscription (un membre arrive par
 * une invitation), ni mot de passe oublié. retour : déjà passé par retourSur (page.tsx), /admin ou la page d'une invitation.
 */
export function EntreeEquipe({ fournisseurs, retour, erreur: erreurInitiale = null }: {
  fournisseurs: ("google" | "microsoft")[];
  retour: string;
  erreur?: string | null;
}) {
  const [courriel, setCourriel] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [erreur, setErreur] = useState<string | null>(erreurInitiale);
  // repos, puis envoi (« Connexion en cours »), puis connecte (« Connecté ») le temps que la page suivante arrive.
  const [etape, setEtape] = useState<"repos" | "envoi" | "connecte">("repos");
  const router = useRouter();
  // Next garde la page quittée, cachée, avec son état : revenue à l'écran, ses boutons ne restent pas pris.
  useEffect(() => () => setEtape("repos"), []);

  /** La clé d'accès : sans mot de passe ni code. Renoncer dans le navigateur ne dit rien. */
  async function avecCle() {
    setErreur(null);
    setEtape("envoi");
    const { error } = await authEquipe.signIn.passkey();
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
    setEtape("envoi");
    const { data, error } = await authEquipe.signIn.email({ email: courriel.trim(), password: motDePasse });
    if (error) {
      setErreur(messageErreur(error.code));
      setEtape("repos");
      return;
    }
    // La double authentification : la connexion finit sur le code de l'équipe, avec le même retour.
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      router.replace(retour === "/admin/invitation" ? "/admin/connexion/code?retour=/admin/invitation" : "/admin/connexion/code");
      return;
    }
    setEtape("connecte");
    // Une seule navigation : la page suivante est rendue à la demande, avec la nouvelle session.
    router.replace(retour);
  }

  /** Google ou Microsoft : un seul départ, le bouton reste pris le temps que la page parte. */
  function social(provider: "google" | "microsoft") {
    setErreur(null);
    setEtape("envoi");
    void authEquipe.signIn.social({ provider, callbackURL: retour, errorCallbackURL: RETOUR_ERREUR });
  }

  return (
    <>
      <h1 className={TITRE_EQUIPE}>{T.connexionTitre}</h1>
      <button type="button" disabled={etape !== "repos"} className={BOUTON2_EQUIPE + " w-full"} onClick={avecCle}>
        {T.avecCle}
      </button>
      {fournisseurs.includes("google") && (
        <button type="button" disabled={etape !== "repos"} className={BOUTON2_EQUIPE + " -mt-3 w-full"} onClick={() => social("google")}>
          {T.avecGoogle}
        </button>
      )}
      {fournisseurs.includes("microsoft") && (
        <button type="button" disabled={etape !== "repos"} className={BOUTON2_EQUIPE + " -mt-3 w-full"} onClick={() => social("microsoft")}>
          {T.avecMicrosoft}
        </button>
      )}
      <Ou texte={T.ou} />

      <form onSubmit={valider} className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="entree-courriel" className={ETIQUETTE_EQUIPE}>{T.courriel}</Label>
          <input id="entree-courriel" type="email" required autoComplete="email" value={courriel} onChange={(e) => setCourriel(e.target.value)} className={CHAMP_EQUIPE} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="entree-mot-de-passe" className={ETIQUETTE_EQUIPE}>{T.motDePasse}</Label>
          <input
            id="entree-mot-de-passe"
            type="password"
            required
            autoComplete="current-password"
            value={motDePasse}
            onChange={(e) => setMotDePasse(e.target.value)}
            className={CHAMP_EQUIPE}
          />
        </div>
        <ErreurEquipe texte={erreur} />
        <div className="mt-2">
          <BasEquipe>
            <button type="submit" disabled={etape !== "repos"} aria-live="polite" className={BOUTON_EQUIPE}>
              {etape === "connecte" ? T.connecte : etape === "envoi" ? T.connexionEnCours : T.seConnecter}
            </button>
          </BasEquipe>
        </div>
      </form>
    </>
  );
}
