"use client";

import { useEffect, useId, useState } from "react";
import { ChampMotDePasse } from "@/components/clone/champ-mot-de-passe";
import { pousser, useChemin } from "@/components/clone/onboarding/chemin";
import { Bouton, Coquille, Ecran, Fa, LienDiscret, Pied } from "@/components/clone/onboarding/coquille";
import { type Depart, Fournisseurs } from "@/components/clone/onboarding/fournisseurs";
import { authClient } from "@/lib/auth-client";
import { purgerPerimees } from "@/lib/clone-premiers-pas";
import type { Fournisseur } from "@/lib/fournisseurs";
import { DEMANDE_ENTREPRISE } from "@/lib/liens-legaux";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

import { messageErreur } from "./erreurs";
import { surPlace, useSuite } from "./suite";

export { messageErreur } from "./erreurs";
export { retourSur } from "./retour";

// La connexion des clients, dans la coquille de l'onboarding (maquette validée par Julien le 22.12.2026). Chaque écran a son
// adresse et sa place dans l'historique (le bouton Précédent du navigateur revient à celui d'avant) :
// - /connexion : Google, Microsoft, Apple (ceux qui sont allumés) et la clé d'accès, « ou », puis « E-mail » ;
// - /connexion/email : l'e-mail et le mot de passe ;
// - /connexion/inscription : le compte d'une entreprise, quand l'inscription est ouverte hors de l'espace des clones.

const BASE = "/connexion";
/** L'adresse où Google, Microsoft ou Apple renvoient une erreur (?error=<code>, dite par messageErreur dans page.tsx). */
const RETOUR_ERREUR = BASE;

type Vue = "moyens" | "email" | "inscription";
const ADRESSES: Record<Vue, string> = { moyens: BASE, email: `${BASE}/email`, inscription: `${BASE}/inscription` };

/** Une erreur, une phrase par ligne ; « le support » d'un compte suspendu mène à son adresse, quand elle est posée. */
export function Message({ id, texte, contact }: { id?: string; texte: string; contact: string | null }) {
  const lignes = texte.replaceAll(". ", ".\n");
  const i = texte === T.compteSuspendu && contact ? lignes.lastIndexOf(T.leSupport) : -1;
  return (
    <p id={id} role="alert" className="ob-msg-err whitespace-pre-line">
      {i >= 0 ? (
        <>
          {lignes.slice(0, i)}
          <a href={`mailto:${contact}`} className="underline underline-offset-2">
            {T.leSupport}
          </a>
          {lignes.slice(i + T.leSupport.length)}
        </>
      ) : (
        lignes
      )}
    </p>
  );
}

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
  /** L'inscription d'un clone (l'espace client, la porte branchée) : « Pas encore de compte ? » y mène. */
  clone?: boolean;
  /** L'adresse du support (CONTACT_SECURITE) : « le support » d'un compte suspendu y mène ; sans elle, la phrase seule. */
  contact?: string | null;
}) {
  const [entreprise, setEntreprise] = useState("");
  const [courriel, setCourriel] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [erreur, setErreur] = useState<string | null>(erreurInitiale);
  // Le bouton en partance (un fournisseur, la clé d'accès) montre le mouvement ; la clé refusée porte le contour rouge.
  const [part, setPart] = useState<Depart | null>(null);
  const [cleRefusee, setCleRefusee] = useState(false);
  // repos, puis envoi (« Connexion en cours »), puis connecte (« Connecté ») le temps que la page suivante arrive.
  const [envoi, setEnvoi] = useState(false);
  const [connecte, accepter] = useSuite(retour);
  const etape = connecte ? "connecte" : envoi ? "envoi" : "repos";
  const chemin = useChemin();
  const ids = useId();

  // L'écran : celui de l'adresse ; l'inscription fermée, ou celle d'un clone (elle a ses pages), revient au premier.
  const inscriptionIci = inscriptionPossible && !clone;
  const vue: Vue = chemin === ADRESSES.email ? "email" : chemin === ADRESSES.inscription && inscriptionIci ? "inscription" : "moyens";
  // Une erreur se lit à son écran seulement : un autre écran (un geste, Précédent ou Suivant du navigateur) l'efface.
  const [vueVue, setVueVue] = useState<Vue>(vue);
  if (vue !== vueVue) {
    setVueVue(vue);
    setErreur(null);
    setCleRefusee(false);
  }
  const inscription = vue === "inscription";
  const occupe = etape !== "repos" || part !== null;

  // Un onboarding abandonné ne reste pas dans ce navigateur au-delà de trente jours (lot 6).
  useEffect(() => {
    try {
      purgerPerimees(localStorage, Date.now());
    } catch {
      // le stockage refusé : rien n'y est gardé
    }
  }, []);

  // Revenu par Précédent d'un fournisseur ou de l'écran du code (la page sortie du cache du navigateur) : les boutons repartent,
  // sans le mot de passe ; la session ouverte entre-temps mène à l'espace.
  useEffect(() => {
    const revenir = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      setPart(null);
      setEnvoi(false);
      setMotDePasse("");
      authClient.getSession().then(({ data }) => data && accepter(), () => {});
    };
    window.addEventListener("pageshow", revenir);
    return () => window.removeEventListener("pageshow", revenir);
  }, [accepter]);

  /** Un écran de plus dans l'historique ; le retour demandé (?retour) reste, l'erreur d'un fournisseur a été dite. */
  function aller(v: Vue) {
    if (occupe) return;
    const p = new URLSearchParams(window.location.search);
    p.delete("error");
    p.delete("error_description");
    pousser(ADRESSES[v] + (p.size ? `?${p}` : ""));
  }

  function partir(provider: Fournisseur) {
    if (occupe) return;
    const ici = surPlace();
    setPart(provider);
    setErreur(null);
    setCleRefusee(false);
    void authClient.signIn
      .social({ provider, callbackURL: "/", newUserCallbackURL: "/clone/inscription", errorCallbackURL: RETOUR_ERREUR, requestSignUp: true })
      .then(
        ({ error }) => {
          if (!error) return;
          setPart(null);
          if (ici()) setErreur(TC.erreurGenerale);
        },
        // Le réseau coupé.
        () => {
          setPart(null);
          if (ici()) setErreur(TC.erreurGenerale);
        },
      );
  }

  /** La clé d'accès : la connexion préférée, sans mot de passe ni code. Renoncer dans le navigateur ne dit rien. */
  async function avecCle() {
    if (occupe) return;
    setErreur(null);
    setCleRefusee(false);
    setPart("cle");
    const ici = surPlace();
    // Le réseau coupé : Better Auth ne le distingue pas d'une clé annulée quand la réponse de la clé ne part pas.
    let coupe = false;
    const customFetchImpl: typeof fetch = (url, options) =>
      fetch(url, options).catch((e) => {
        coupe = true;
        throw e;
      });
    const { error } = await authClient.signIn.passkey({ fetchOptions: { customFetchImpl } }).catch(() => {
      coupe = true;
      return { error: {} };
    });
    if (error) {
      setPart(null);
      if (!ici()) return;
      if (coupe) return setErreur(TC.erreurGenerale);
      const code = "code" in error ? error.code : undefined;
      if (code !== "AUTH_CANCELLED" && code !== "ERROR_CEREMONY_ABORTED") {
        const duCompte = code === "BANNED_USER" || code === "MOT_DE_PASSE_ET_CODE";
        setErreur(duCompte ? messageErreur(code) : T.erreurCle);
        setCleRefusee(!duCompte);
      }
      return;
    }
    setMotDePasse("");
    accepter();
  }

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    if (occupe) return;
    setErreur(null);
    if (inscription && motDePasse.length < 8) return refuser(T.erreurMotDePasse);
    setEnvoi(true);
    const ici = surPlace();
    const { data, error } = await (inscription
      ? authClient.signUp.email({ name: entreprise.trim(), email: courriel.trim(), password: motDePasse })
      : authClient.signIn.email({ email: courriel.trim(), password: motDePasse })
    ).catch(() => ({ data: null, error: { code: undefined } })); // le réseau coupé : la phrase générale
    if (error) {
      setEnvoi(false);
      if (ici()) refuser(messageErreur(error.code));
      return;
    }
    // Acceptée : rien du mot de passe ne reste dans la page.
    setMotDePasse("");
    // La double authentification : la connexion finit sur /connexion/code (le client de Better Auth y mène).
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) return;
    accepter();
  }

  /** Une erreur du formulaire ; celle du mot de passe se dit sous son champ, où le curseur revient. */
  const duMotDePasse = (texte: string | null) => texte === T.erreurIdentifiants || texte === T.erreurMotDePasse;
  function refuser(texte: string) {
    setErreur(texte);
    if (duMotDePasse(texte)) requestAnimationFrame(() => document.getElementById("mot-de-passe")?.focus());
  }

  if (vue === "moyens")
    return (
      <Coquille onglet={T.seConnecter} panneau="rose">
        <Ecran
          key="moyens"
          titre={T.seConnecter}
          pied={
            <Pied
              gauche={
                clone ? (
                  <LienDiscret href="/clone/inscription">{T.creerClone}</LienDiscret>
                ) : inscriptionIci ? (
                  <LienDiscret onClick={() => aller("inscription")}>{T.pasDeCompte}</LienDiscret>
                ) : undefined
              }
              passer={clone ? <LienDiscret href={DEMANDE_ENTREPRISE}>{T.agentPourClients}</LienDiscret> : undefined}
            />
          }
        >
          <Fournisseurs fournisseurs={fournisseurs} part={part} enErreur={cleRefusee ? "cle" : null} partir={partir} cle={() => void avecCle()} />
          {erreur && <Message texte={erreur} contact={contact} />}
          <div className="ob-ou">{T.ou}</div>
          <Bouton second large onClick={() => aller("email")}>
            <Fa nom="enveloppe" className="ob-fa" />
            {T.courriel}
          </Bouton>
        </Ecran>
      </Coquille>
    );

  const enChamp = duMotDePasse(erreur);
  const titre = inscription ? T.inscriptionTitre : T.seConnecter;
  return (
    <Coquille onglet={titre} panneau="rose">
      <Ecran
        key={vue}
        titre={titre}
        envoyer={valider}
        pied={
          <Pied
            gauche={
              inscription ? (
                <LienDiscret disabled={occupe} onClick={() => aller("moyens")}>
                  {T.dejaUnCompte}
                </LienDiscret>
              ) : // Un compte suspendu : pas de mot de passe à retrouver, seulement le support.
              erreur !== T.compteSuspendu ? (
                <LienDiscret href="/connexion/oublie">{TC.oubliLien}</LienDiscret>
              ) : undefined
            }
          >
            <Bouton type="submit" occupe={etape !== "repos"} aria-live="polite">
              {etape === "connecte" ? T.connecte : etape === "envoi" ? (inscription ? T.creationEnCours : T.connexionEnCours) : inscription ? T.creerCompte : TC.continuer}
            </Bouton>
          </Pied>
        }
      >
        {inscription && (
          <label className="ob-ch">
            <span className="ob-lib">{T.entreprise}</span>
            <input id="entreprise" required maxLength={120} autoComplete="organization" value={entreprise} onChange={(e) => setEntreprise(e.target.value)} className="ob-in" />
          </label>
        )}
        <label className="ob-ch">
          <span className="ob-lib">{T.courriel}</span>
          <input id="courriel" type="email" required autoComplete="email" value={courriel} onChange={(e) => setCourriel(e.target.value)} className="ob-in" />
        </label>
        <div className="ob-ch">
          <label htmlFor="mot-de-passe" className="ob-lib">
            {T.motDePasse}
          </label>
          <ChampMotDePasse
            id="mot-de-passe"
            required
            oeilEteint={etape !== "repos"}
            autoComplete={inscription ? "new-password" : "current-password"}
            value={motDePasse}
            onChange={(e) => setMotDePasse(e.target.value)}
            aria-invalid={enChamp || undefined}
            aria-describedby={enChamp ? `${ids}-mdp` : undefined}
            className={`ob-in${enChamp ? " ob-err" : ""}`}
            // La place de l'œil, à droite du champ (le cadre .ob-in fixe son propre retrait).
            style={{ paddingRight: 52 }}
          />
          {erreur && enChamp && <Message id={`${ids}-mdp`} texte={erreur} contact={contact} />}
        </div>
        {erreur && !enChamp && <Message texte={erreur} contact={contact} />}
      </Ecran>
    </Coquille>
  );
}
