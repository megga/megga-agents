"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Tete } from "@/components/console/tete";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

import { messageErreur } from "./erreurs";

export { messageErreur } from "./erreurs";
export { retourSur } from "./retour";

/** L'adresse où Google ou Microsoft renvoient une erreur (?error=<code>, dite par messageErreur dans page.tsx). */
const RETOUR_ERREUR = "/connexion";

/**
 * retour : déjà passé par retourSur (page.tsx) ; on y va après la connexion. erreur : la phrase d'une erreur au retour de
 * Google ou Microsoft (page.tsx), montrée dès l'ouverture. inscription : l'inscription est ouverte (inscriptionOuverte) ;
 * sinon, l'écran ne propose pas de créer un compte (un compte se crée depuis un lien d'invitation).
 */
export function Connexion({ fournisseurs, retour, erreur: erreurInitiale = null, inscription: inscriptionPossible, clone = false }: {
  fournisseurs: ("google" | "microsoft")[];
  retour: string;
  erreur?: string | null;
  inscription: boolean;
  /** Le lien vers l'inscription d'un clone (l'espace client, la porte branchée). */
  clone?: boolean;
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

  const champ = "h-11 rounded-xl bg-bg px-3.5 text-[15px] text-ink placeholder:text-faint";

  return (
    <main className="flex min-h-dvh items-center justify-center bg-side px-4 py-10">
      <div className="trait w-full max-w-[400px] rounded-[28px] bg-bg px-7 pt-6 pb-7 shadow-doux">
        <Tete couleur={0} yeux={0} className="flotte mx-auto w-[120px]" />
        <h1 className="mt-3 mb-5 text-center text-[24px] font-extrabold tracking-[-0.02em]">{inscription ? T.inscriptionTitre : T.connexionTitre}</h1>

        {!inscription && (
          <>
            <Button type="button" variant="outline" disabled={etape !== "repos"} className="h-11 w-full rounded-full text-[14.5px] font-semibold" onClick={avecCle}>
              {T.avecCle}
            </Button>
            <div className="my-4 flex items-center gap-3 text-[12.5px] text-faint">
              <span className="h-(--fin) flex-1 bg-trait" />
              {T.ou}
              <span className="h-(--fin) flex-1 bg-trait" />
            </div>
          </>
        )}

        {fournisseurs.length > 0 && (
          <>
            <div className="flex flex-col gap-2">
              {fournisseurs.includes("google") && (
                <Button type="button" variant="outline" className="h-11 rounded-full text-[14.5px] font-semibold" onClick={() => authClient.signIn.social({ provider: "google", callbackURL: retour, errorCallbackURL: RETOUR_ERREUR })}>
                  {T.avecGoogle}
                </Button>
              )}
              {fournisseurs.includes("microsoft") && (
                <Button type="button" variant="outline" className="h-11 rounded-full text-[14.5px] font-semibold" onClick={() => authClient.signIn.social({ provider: "microsoft", callbackURL: retour, errorCallbackURL: RETOUR_ERREUR })}>
                  {T.avecMicrosoft}
                </Button>
              )}
            </div>
            <div className="my-4 flex items-center gap-3 text-[12.5px] text-faint">
              <span className="h-(--fin) flex-1 bg-trait" />
              {T.ou}
              <span className="h-(--fin) flex-1 bg-trait" />
            </div>
          </>
        )}

        <form onSubmit={valider} className="flex flex-col gap-3.5">
          {inscription && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="entreprise" className="text-[13px] font-semibold text-muted-ink">{T.entreprise}</Label>
              <Input id="entreprise" required maxLength={120} autoComplete="organization" value={entreprise} onChange={(e) => setEntreprise(e.target.value)} className={champ} />
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="courriel" className="text-[13px] font-semibold text-muted-ink">{T.courriel}</Label>
            <Input id="courriel" type="email" required autoComplete="email" value={courriel} onChange={(e) => setCourriel(e.target.value)} className={champ} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="mot-de-passe" className="text-[13px] font-semibold text-muted-ink">{T.motDePasse}</Label>
            <Input
              id="mot-de-passe"
              type="password"
              required
              autoComplete={inscription ? "new-password" : "current-password"}
              value={motDePasse}
              onChange={(e) => setMotDePasse(e.target.value)}
              className={champ}
            />
          </div>
          {clone && !inscription && (
            <a href="/connexion/oublie" className="-mt-1.5 self-end text-[13px] font-semibold text-muted-ink hover:text-ink hover:underline">
              {TC.oubliLien}
            </a>
          )}
          {erreur && (
            <p role="alert" className="m-0 text-[13.5px] font-semibold text-marque">
              {erreur}
            </p>
          )}
          <Button type="submit" disabled={etape !== "repos"} aria-live="polite" className="mt-1 h-11 rounded-full text-[15px] font-bold disabled:opacity-100">
            {etape === "connecte" ? T.connecte : etape === "envoi" ? (inscription ? T.creationEnCours : T.connexionEnCours) : inscription ? T.creerCompte : T.seConnecter}
          </Button>
        </form>

        {clone && !inscription && (
          <p className="mt-5 mb-0 text-center text-[13.5px] text-muted-ink">
            <a href="/clone/inscription" className="font-bold text-ink hover:underline">{TC.titre}</a>
          </p>
        )}
        {inscriptionPossible && (
          <p className="mt-5 mb-0 text-center text-[13.5px] text-muted-ink">
            {inscription ? T.dejaUnCompte : T.pasDeCompte}{" "}
            <button
              type="button"
              className="font-bold text-ink hover:underline"
              onClick={() => {
                setMode(inscription ? "connexion" : "inscription");
                setErreur(null);
              }}
            >
              {inscription ? T.seConnecter : T.inscriptionTitre}
            </button>
          </p>
        )}
      </div>
    </main>
  );
}
