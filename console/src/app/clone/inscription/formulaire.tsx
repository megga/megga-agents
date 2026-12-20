"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { estAnnulation, messageErreur } from "@/app/connexion/erreurs";
import { ChampMotDePasse } from "@/components/clone/champ-mot-de-passe";
import { Bouton, Coquille, Ecran, Fa, LienDiscret, type Panneau, Pied } from "@/components/clone/onboarding/coquille";
import { prevenir, suivre } from "@/components/clone/premiers-pas/garde";
import { LogoFournisseur } from "@/components/connexion/fournisseurs";
import { authClient } from "@/lib/auth-client";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import type { Fournisseur } from "@/lib/fournisseurs";
import { LIENS_LEGAUX } from "@/lib/liens-legaux";
import { LONGUEUR_CODE, normaliserCode } from "@/lib/parrainage";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

// L'inscription d'un clone (lot C1.4b), dans la coquille de l'onboarding K (pré-production du 20.12.2026). Chaque temps a son
// adresse et sa place dans l'historique (le bouton Précédent du navigateur revient au temps d'avant, ses champs remplis) :
// 1. /clone/inscription : Google, Microsoft, Apple, puis « E-mail » (sans fournisseur allumé, l'e-mail directement) ;
//    /clone/inscription/email : l'e-mail et le mot de passe (le repli) ;
// 2. /clone/inscription/accords : « Presque fini », le prénom, le pays, le code de parrainage et les deux accords (lot 1 de
//    l'audit : les conditions acceptées, la politique lue, chacune avec le lien vers son texte sur megga.ai ; le bouton éteint
//    tant qu'elles ne sont pas cochées) ;
// 3. /clone/inscription/code : sans fenêtre de confirmation (toile v272), le code reçu à l'adresse quand elle n'est pas garantie
//    (l'e-mail, Microsoft, un compte Google hors Gmail et Workspace), puis la naissance du clone.
// Un compte né d'un fournisseur (compte) commence à « Presque fini », avec son adresse et son prénom ; « Changer de compte »
// l'efface (aucun accord n'a été donné) et ramène au premier temps. Une adresse qui saute un temps (le code sans l'avoir
// demandé, les accords sans e-mail) revient au temps qui manque. Le code de parrainage (docs/parrainage.md), facultatif, est
// prérempli par le lien d'un parrain (?parrain=CODE) et gardé le temps de l'aller-retour chez le fournisseur (l'onglet
// seulement), puis part avec l'inscription ; la porte décide.

const CLE_PARRAIN = "megga-parrain";
const BASE = "/clone/inscription";

type Pays = { code: string; nom: string };
type Vue = "fournisseurs" | "email" | "accords" | "code";
const ADRESSES: Record<Vue, string> = { fournisseurs: BASE, email: `${BASE}/email`, accords: `${BASE}/accords`, code: `${BASE}/code` };
const vueDe = (chemin: string | null | undefined): Vue =>
  chemin === ADRESSES.email ? "email" : chemin === ADRESSES.accords ? "accords" : chemin === ADRESSES.code ? "code" : "fournisseurs";
/** L'adresse lue comme une source extérieure (Précédent, Suivant) ; au rendu du serveur, celle que Next connaît. */
const useChemin = () => useSyncExternalStore(suivre, () => window.location.pathname, () => null);

/** Un nom sans accents ni majuscules, pour la recherche des pays. */
const pourChercher = (t: string) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("fr");

/**
 * Le choix du pays (pré-production, .liste-d) : un bouton, puis la liste dessinée sous lui, dans la carte, la recherche en
 * haut (le modèle combobox de l'APG : les flèches activent un pays, Entrée le choisit). Jamais la liste déroulante du système.
 */
function ChoixPays({ pays, choix, onChoix }: { pays: Pays[]; choix: Pays | null; onChoix: (p: Pays) => void }) {
  const id = useId();
  const [ouvert, setOuvert] = useState(false);
  const [q, setQ] = useState("");
  const [actif, setActif] = useState<string | null>(null);
  const champ = useRef<HTMLInputElement | null>(null);
  const bouton = useRef<HTMLButtonElement | null>(null);
  const liste = useRef<HTMLDivElement | null>(null);
  const t = pourChercher(q.trim());
  const vus = t ? pays.filter((p) => pourChercher(p.nom).includes(t)) : pays;
  const vise = vus.find((p) => p.code === actif) ?? null;

  useEffect(() => {
    if (ouvert) champ.current?.focus({ preventScroll: true });
  }, [ouvert]);
  useEffect(() => {
    if (vise) liste.current?.querySelector(`[data-pays="${vise.code}"]`)?.scrollIntoView({ block: "nearest" });
  }, [vise]);

  const fermer = (rendre = true) => {
    setOuvert(false);
    setQ("");
    if (rendre) bouton.current?.focus({ preventScroll: true });
  };
  const choisir = (p: Pays) => {
    onChoix(p);
    fermer();
  };
  function clavier(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      return fermer();
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (vise) choisir(vise);
      return;
    }
    const pas = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!pas || !vus.length) return;
    e.preventDefault();
    const i = vise ? vus.indexOf(vise) : -1;
    setActif(vus[Math.max(0, Math.min(vus.length - 1, i + pas))].code);
  }

  return (
    <div className="ob-ch">
      <span className="ob-lib" id={`${id}-l`}>
        {TC.pays}
      </span>
      <button
        ref={bouton}
        type="button"
        aria-labelledby={`${id}-l ${id}-v`}
        aria-haspopup="listbox"
        aria-expanded={ouvert}
        aria-controls={`${id}-o`}
        onClick={() => (ouvert ? fermer() : (setActif(choix?.code ?? null), setOuvert(true)))}
        onKeyDown={(e) => {
          if (!ouvert && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setActif(choix?.code ?? pays[0]?.code ?? null);
            setOuvert(true);
          }
        }}
        className={`ob-in${ouvert ? " ob-ouvert" : ""}`}
      >
        <span id={`${id}-v`} className={choix ? "" : "ob-indice"}>
          {choix?.nom ?? TC.choisirPays}
        </span>
        <Fa nom="chevronBas" className="ob-chev size-3 fill-current" />
      </button>
      {ouvert && (
        <div
          className="ob-liste-d"
          onBlur={(e) => {
            // Le focus sort de la liste (Tab, un clic ailleurs) : elle se ferme, sans reprendre le focus.
            if (!e.currentTarget.contains(e.relatedTarget as Node | null) && e.relatedTarget !== bouton.current) fermer(false);
          }}
        >
          <label className="ob-in ob-chercher">
            <Fa nom="loupe" className="size-[13px] flex-none fill-current text-(--ob-texte-2)" />
            <input
              ref={champ}
              type="search"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded="true"
              aria-controls={`${id}-o`}
              aria-activedescendant={vise ? `${id}-${vise.code}` : undefined}
              aria-label={TC.rechercherPays}
              placeholder={TC.rechercherPays}
              autoComplete="off"
              spellCheck={false}
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setActif(null);
              }}
              onKeyDown={clavier}
              className="[&::-webkit-search-cancel-button]:hidden"
            />
          </label>
          <div ref={liste} id={`${id}-o`} role="listbox" aria-labelledby={`${id}-l`} className="ob-opts">
            {vus.map((p) => (
              <div
                key={p.code}
                id={`${id}-${p.code}`}
                data-pays={p.code}
                role="option"
                aria-selected={choix?.code === p.code}
                className={vise?.code === p.code ? "outline-1 -outline-offset-1 outline-(--ob-bouton) outline-solid" : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choisir(p)}
              >
                <span>{p.nom}</span>
                <b className="ob-o-coche" aria-hidden="true">
                  <Fa nom="coche" className="size-[11px] fill-current" />
                </b>
              </div>
            ))}
            {vus.length === 0 && (
              <p className="ob-vide-res" role="status">
                {TC.aucunPays}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Un compte né de Google, Microsoft ou Apple, qui attend « Presque fini ». `utilisateur` : son identifiant, que ses gestes
 * portent (ENTETE_COMPTE) pour n'agir jamais sur un autre compte connecté depuis dans un autre onglet.
 */
export type CompteEnAttente = { utilisateur: string; courriel: string; fournisseur: Fournisseur | null; prenom: string; garantie: boolean };

/** La case de la pré-production (.case) : 20 px, liseré de 1 px, noire une fois cochée. Un lien du libellé s'ouvre sans la cocher. */
function Case({ coche, onChange, occupe = false, children }: { coche: boolean; onChange: (v: boolean) => void; occupe?: boolean; children: React.ReactNode }) {
  return (
    <label className="ob-case">
      <input type="checkbox" checked={coche} disabled={occupe} onChange={(e) => onChange(e.target.checked)} />
      <b>
        <Fa nom="coche" className="size-[11px] fill-current" />
      </b>
      <span>{children}</span>
    </label>
  );
}

/** Le lien vers un texte légal, sur le site (jamais une page du logiciel) : un nouvel onglet, souligné. */
function LienLegal({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

/**
 * Les boutons des fournisseurs (pré-production, .fourn) : deux par ligne, le dernier sur toute la largeur quand ils sont en
 * nombre impair ; le logo officiel en couleurs et le nom. Un départ à la fois : les boutons restent pris le temps que la page
 * parte. Un compte neuf revient à /clone/inscription, puis à « Presque fini » ; une erreur revient avec ?error=<code>.
 */
function Fournisseurs({ fournisseurs }: { fournisseurs: Fournisseur[] }) {
  const [part, setPart] = useState(false);
  const partir = (provider: Fournisseur) => {
    setPart(true);
    void authClient.signIn.social({ provider, callbackURL: "/", newUserCallbackURL: BASE, errorCallbackURL: BASE, requestSignUp: true }).then(({ error }) => {
      if (error) setPart(false);
    });
  };
  return (
    <div className="ob-fourn">
      {fournisseurs.map((f, i) => (
        <Bouton
          key={f}
          second
          occupe={part}
          className={fournisseurs.length % 2 === 1 && i === fournisseurs.length - 1 ? "ob-tout" : undefined}
          onClick={() => partir(f)}
        >
          <LogoFournisseur fournisseur={f} className="size-[18px] flex-none" />
          {TC.onboarding.fournisseurs[f]}
        </Bouton>
      ))}
    </div>
  );
}

export function FormulaireClone({ pays, fournisseurs = [], compte = null, contact = "" }: {
  pays: Pays[];
  /** L'adresse du support, pour le lien d'un compte suspendu au retour d'un fournisseur. */
  contact?: string;
  fournisseurs?: Fournisseur[];
  compte?: CompteEnAttente | null;
}) {
  const recherche = useSearchParams();
  // Au retour d'un fournisseur : une phrase pour le code de l'erreur, jamais le texte reçu ; rien pour une connexion annulée.
  const codeErreur = recherche.get("error");
  const depuisLien = normaliserCode(recherche.get("parrain") ?? "");
  const [prenom, setPrenom] = useState(compte?.prenom ?? "");
  const [courriel, setCourriel] = useState(compte?.courriel ?? "");
  const [parrain, setParrain] = useState(depuisLien);
  const [motDePasse, setMotDePasse] = useState("");
  const [choix, setChoix] = useState<Pays | null>(null);
  const [conditions, setConditions] = useState(false);
  const [confidentialite, setConfidentialite] = useState(false);
  const [erreur, setErreur] = useState<string | null>(codeErreur && !estAnnulation(codeErreur) ? messageErreur(codeErreur) : null);
  const [envoi, setEnvoi] = useState(false);
  // La création seule change le libellé du bouton ; envoi éteint les boutons pendant toute requête.
  const [creation, setCreation] = useState(false);
  // Le code demandé (« Continuer » de « Presque fini ») : son écran s'ouvre ; sinon son adresse revient à « Presque fini ».
  const [codeDemande, setCodeDemande] = useState(false);
  const [code, setCode] = useState("");
  // Le compte créé : l'adresse d'après. Le formulaire revu ensuite (Précédent, la page gardée par Next) y renvoie aussitôt.
  const [cree, setCree] = useState<string | null>(null);
  const router = useRouter();
  const cheminServeur = usePathname();
  const chemin = useChemin() ?? cheminServeur;
  // Le code MEGGA : toujours par e-mail ; après un fournisseur, seulement si l'adresse n'est pas garantie.
  const avecCode = !compte || !compte.garantie;
  // « Presque fini » : prêt quand le pays est choisi et les deux cases cochées.
  const pret = choix !== null && conditions && confidentialite;
  const identifiants = courriel.trim() !== "" && motDePasse.length >= 8;

  // L'écran : celui de l'adresse, sauf un temps sauté, qui revient au temps qui manque.
  const demandee = vueDe(chemin);
  let vue: Vue = demandee;
  if (compte) {
    if (vue === "fournisseurs" || vue === "email" || (vue === "code" && !codeDemande)) vue = "accords";
  } else {
    if (vue === "fournisseurs" && fournisseurs.length === 0) vue = "email";
    if ((vue === "accords" || vue === "code") && !identifiants) vue = "email";
    if (vue === "code" && !codeDemande) vue = "accords";
  }
  // Une erreur se lit à son écran seulement : un autre écran (un geste, Précédent ou Suivant du navigateur) l'efface.
  const [vueVue, setVueVue] = useState(vue);
  if (vue !== vueVue) {
    setVueVue(vue);
    setErreur(null);
  }
  // L'adresse suit l'écran montré (sans entrée de plus dans l'historique) ; la requête reste (?parrain, ?offre).
  useEffect(() => {
    if (chemin && window.location.pathname !== ADRESSES[vue]) window.history.replaceState(null, "", ADRESSES[vue] + window.location.search);
  }, [chemin, vue]);

  /** Un temps de plus dans l'historique : Précédent revient au temps d'avant, ses champs remplis ; l'erreur reste au sien. */
  const aller = (v: Vue) => {
    window.history.pushState(null, "", ADRESSES[v] + window.location.search);
    prevenir();
  };

  // L'erreur d'un retour de fournisseur se dit une fois : ?error= quitte l'adresse (le lien du parrain et l'offre restent).
  useEffect(() => {
    const u = new URL(window.location.href);
    if (!u.searchParams.has("error")) return;
    u.searchParams.delete("error");
    window.history.replaceState(null, "", u.pathname + u.search + u.hash);
  }, []);

  // Le compte créé, le formulaire ne se remontre plus : revu (Précédent depuis la page d'après, ou Next qui le rend de
  // nouveau visible), il renvoie à l'adresse d'après, sans entrée de plus.
  useEffect(() => {
    if (!cree) return;
    router.replace(cree);
    router.refresh();
  }, [cree, chemin, router]);

  // Le code du lien survit au départ chez Google, Microsoft ou Apple : gardé dans l'onglet, repris au retour (« Presque fini »).
  useEffect(() => {
    try {
      if (depuisLien) sessionStorage.setItem(CLE_PARRAIN, depuisLien);
      else if (compte) {
        const garde = normaliserCode(sessionStorage.getItem(CLE_PARRAIN) ?? "");
        // eslint-disable-next-line react-hooks/set-state-in-effect -- lu une fois au retour du fournisseur, après l'hydratation
        if (garde) setParrain(garde);
      }
    } catch {
      // stockage refusé : le champ reste à remplir à la main
    }
  }, [depuisLien, compte]);

  function suite(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    if (motDePasse.length < 8) {
      // Comme le faisait la bulle du navigateur : le curseur revient dans le champ à reprendre.
      document.getElementById("mot-de-passe")?.focus();
      return setErreur(TC.erreurMotDePasseCourt);
    }
    aller("accords");
  }

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    // Le bouton éteint ne soumet rien (son clic est annulé, Entrée dans un champ aussi) ; ce garde le double.
    if (!pret) return;
    setErreur(null);
    // Un simple choix ne se confirme pas (règle de Julien) : « Continuer » envoie le code, ou crée le compte.
    if (!avecCode) return creer();
    if (await demanderCode()) {
      setCodeDemande(true);
      aller("code");
    }
  }

  /** Le code de vérification, envoyé à l'adresse ; la réponse ne dit rien de plus. */
  async function demanderCode(): Promise<boolean> {
    setErreur(null);
    setEnvoi(true);
    const r = await fetch("/api/clone/code", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ courriel }) }).catch(() => null);
    setEnvoi(false);
    if (r?.status === 204) return true;
    const corps = (await r?.json().catch(() => ({}))) as { erreur?: string };
    setErreur(corps.erreur ?? TC.erreurGenerale);
    return false;
  }

  async function creer(e?: React.FormEvent) {
    e?.preventDefault();
    if (!choix) return;
    setErreur(null);
    setEnvoi(true);
    setCreation(true);
    const accords = { pays: choix.code, accordConditions: conditions, accordConfidentialite: confidentialite, ...(parrain ? { parrain } : {}) };
    const r = await fetch(compte ? "/api/clone/inscription/fournisseur" : "/api/clone/inscription", {
      method: "POST",
      headers: { "content-type": "application/json", ...(compte ? { [ENTETE_COMPTE]: compte.utilisateur } : {}) },
      body: JSON.stringify(compte ? { prenom, code, ...accords } : { prenom, courriel, motDePasse, code, ...accords }),
    }).catch(() => null);
    const corps = (await r?.json().catch(() => ({}))) as { suite?: string; erreur?: string };
    if (!r?.ok || !corps.suite) {
      setErreur(corps.erreur ?? TC.erreurGenerale);
      setEnvoi(false);
      setCreation(false);
      // Un autre compte connecté depuis (401) : la page est relue, pour le compte de la session.
      if (r?.status === 401) router.refresh();
      return;
    }
    try {
      sessionStorage.removeItem(CLE_PARRAIN);
    } catch {
      // rien à effacer
    }
    // L'effet plus haut part vers la suite, et y revient si le formulaire se remontre.
    setCree(corps.suite);
  }

  /** « Changer de compte » : un compte né d'un fournisseur est effacé (aucun accord donné) ; sinon, retour à l'e-mail. */
  async function changerDeCompte() {
    if (!compte) {
      setErreur(null);
      setCodeDemande(false);
      return aller("email");
    }
    setErreur(null);
    setEnvoi(true);
    const r = await fetch("/api/clone/inscription/fournisseur", { method: "DELETE", headers: { [ENTETE_COMPTE]: compte.utilisateur } }).catch(() => null);
    // Un refus ou une panne (hors 409, un compte qui n'attend plus : la page le mène ailleurs) : on le dit et on reste, les
    // boutons rallumés. La page est relue : si le compte est encore là elle revient la même, avec l'erreur ; s'il est parti
    // malgré la réponse (l'effacement fait, sa recopie non confirmée), elle repart à neuf.
    if (!r || (r.status !== 204 && r.status !== 409)) {
      setErreur(TC.erreurGenerale);
      setEnvoi(false);
      router.refresh();
      return;
    }
    // La session vient de se fermer : la page se refait à neuf, sans compte.
    router.replace(BASE);
    router.refresh();
  }

  /**
   * « Changer d'adresse » : le chemin de « Changer de compte ». Par e-mail, le code saisi est oublié et les deux accords sont
   * à redonner (ils valaient pour l'adresse d'avant).
   */
  async function changerDAdresse() {
    if (!compte) {
      setCode("");
      setConditions(false);
      setConfidentialite(false);
    }
    await changerDeCompte();
  }

  /**
   * L'adresse changée dans le champ : la même règle que « Changer d'adresse ». Le code demandé et le code saisi valaient pour
   * l'adresse d'avant, les deux accords aussi : ils sont à redonner.
   */
  function changerCourriel(v: string) {
    setCourriel(v);
    if (v.trim() === courriel.trim()) return;
    setCodeDemande(false);
    setCode("");
    setConditions(false);
    setConfidentialite(false);
  }

  // La liste et le dégradé de la pré-production : K pour un compte né d'un fournisseur et pour le premier écran ; le repli
  // (R) pour l'e-mail. Le compte créé, les deux premières étapes ne mènent plus nulle part ; dans le repli, « Connexion » mène
  // au premier écran tant que le compte n'existe pas.
  const repli = !compte && vue !== "fournisseurs";
  const liste = repli ? TC.onboarding.listeR : TC.onboarding.listeK;
  const place: { ici: number; panneau: Panneau } =
    vue === "code" ? { ici: 1, panneau: "eau" } : vue === "accords" && !repli ? { ici: 1, panneau: "rose" } : { ici: 0, panneau: "rose" };
  const versConnexion = repli && fournisseurs.length > 0 && place.ici > 0 ? () => aller("fournisseurs") : null;
  const dejaUnCompte = <LienDiscret href="/connexion">{TC.dejaUnCompte}</LienDiscret>;
  // Un compte suspendu : « le support » de la phrase devient le lien vers son adresse, quand elle est posée.
  const lienSupport = erreur === T.compteSuspendu && contact ? erreur.lastIndexOf(T.leSupport) : -1;
  const message = erreur && (
    <p role="alert" className="ob-msg-err">
      {lienSupport >= 0 ? (
        <>
          {erreur.slice(0, lienSupport)}
          <a href={`mailto:${contact}`} className="underline underline-offset-2">
            {T.leSupport}
          </a>
          {erreur.slice(lienSupport + T.leSupport.length)}
        </>
      ) : (
        erreur
      )}
    </p>
  );

  let ecran: React.ReactNode;
  if (vue === "code")
    ecran = (
      <Ecran
        key="code"
        titre={TC.verificationTitre}
        envoyer={creer}
        pied={
          <Pied
            renvoi
            // Un compte né d'un fournisseur n'a pas d'adresse à changer : le geste efface ce compte, il garde son nom.
            gauche={
              <LienDiscret disabled={envoi} onClick={() => void changerDAdresse()}>
                {compte ? TC.changerDeCompte : TC.changerAdresse}
              </LienDiscret>
            }
            passer={
              <LienDiscret disabled={envoi} onClick={() => void demanderCode()}>
                {TC.renvoyer}
              </LienDiscret>
            }
          >
            <Bouton type="submit" occupe={envoi}>
              {creation ? TC.creation : TC.creer}
            </Bouton>
          </Pied>
        }
      >
        <p className="ob-lib">
          {TC.codeEnvoyeA} <span className="break-all text-(--ob-encre)">{courriel}</span>
        </p>
        <label className="ob-ch">
          <span className="ob-lib">{TC.codeCourrielTitre}</span>
          <input
            id="code-courriel"
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={`ob-in ob-code${erreur ? " ob-err" : ""}`}
            aria-invalid={erreur ? true : undefined}
          />
        </label>
        {message}
      </Ecran>
    );
  else if (vue === "accords")
    ecran = (
      <Ecran
        key="accords"
        titre={TC.presqueFini}
        envoyer={valider}
        pied={
          <Pied>
            {/* Éteint, et non désactivé (pré-production, .btn.off) : atteignable au clavier, son clic ne fait rien, ni Entrée. */}
            <Bouton type="submit" occupe={envoi} eteint={!pret}>
              {avecCode ? TC.continuer : TC.creer}
            </Bouton>
          </Pied>
        }
      >
        <label className="ob-ch">
          <span className="ob-lib">{TC.prenom}</span>
          <input id="prenom" required maxLength={40} autoComplete="given-name" value={prenom} onChange={(e) => setPrenom(e.target.value)} className="ob-in" />
        </label>
        <ChoixPays pays={pays} choix={choix} onChoix={setChoix} />
        <label className="ob-ch">
          <span className="ob-lib">{TC.codeParrainage}</span>
          <input
            id="parrain"
            maxLength={LONGUEUR_CODE}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={parrain}
            onChange={(e) => setParrain(normaliserCode(e.target.value))}
            className="ob-in tracking-[0.12em]"
          />
        </label>
        <div className="ob-lignes">
          <Case coche={conditions} onChange={setConditions} occupe={envoi}>
            {TC.accordConditions.avant}
            <LienLegal href={LIENS_LEGAUX.conditions}>{TC.accordConditions.lien}</LienLegal>
          </Case>
          <Case coche={confidentialite} onChange={setConfidentialite} occupe={envoi}>
            {TC.accordConfidentialite.avant}
            <LienLegal href={LIENS_LEGAUX.confidentialite}>{TC.accordConfidentialite.lien}</LienLegal>
          </Case>
        </div>
        {message}
      </Ecran>
    );
  else if (vue === "email")
    // La longueur du mot de passe n'est pas vérifiée par le navigateur (minLength) : sa bulle, dans la langue du navigateur,
    // passait avant la phrase de la toile (O4-Etats), que `suite` dit. Un champ vide ou une adresse mal formée gardent la bulle.
    ecran = (
      <Ecran
        key="email"
        titre={TC.titre}
        envoyer={suite}
        pied={
          <Pied gauche={dejaUnCompte}>
            <Bouton type="submit">{TC.continuer}</Bouton>
          </Pied>
        }
      >
        <label className="ob-ch">
          <span className="ob-lib">{TC.courriel}</span>
          <input
            id="courriel"
            type="email"
            required
            autoComplete="email"
            value={courriel}
            onChange={(e) => changerCourriel(e.target.value)}
            className="ob-in"
          />
        </label>
        <div className="ob-ch">
          <label htmlFor="mot-de-passe" className="ob-lib">
            {TC.motDePasse}
          </label>
          <ChampMotDePasse
            id="mot-de-passe"
            required
            autoComplete="new-password"
            placeholder={TC.huitCaracteres}
            value={motDePasse}
            onChange={(e) => setMotDePasse(e.target.value)}
            className={`ob-in${erreur === TC.erreurMotDePasseCourt ? " ob-err" : ""}`}
            // La place de l'œil, à droite du champ (le cadre .ob-in fixe son propre retrait).
            style={{ paddingRight: 52 }}
          />
        </div>
        {message}
      </Ecran>
    );
  else
    ecran = (
      <Ecran key="fournisseurs" titre={TC.titre} pied={<Pied gauche={dejaUnCompte} />}>
        <Fournisseurs fournisseurs={fournisseurs} />
        {message}
        <div className="ob-ou">{TC.onboarding.ou}</div>
        <Bouton second large onClick={() => aller("email")}>
          <Fa nom="enveloppe" className="size-[14px] flex-none fill-current" />
          {TC.courriel}
        </Bouton>
      </Ecran>
    );

  return (
    <Coquille liste={liste} ici={place.ici} panneau={place.panneau} aller={(k) => (k === 0 ? versConnexion : null)}>
      {ecran}
    </Coquille>
  );
}
