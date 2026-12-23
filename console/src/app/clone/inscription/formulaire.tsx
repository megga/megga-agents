"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { estAnnulation, messageErreur } from "@/app/connexion/erreurs";
import { usePreuveCompte } from "@/components/admin/preuve-compte";
import { ChampMotDePasse } from "@/components/clone/champ-mot-de-passe";
import { Bouton, Coquille, Ecran, Fa, LienDiscret, type Panneau, Pied, usePouce } from "@/components/clone/onboarding/coquille";
import { prevenir, suivre } from "@/components/clone/premiers-pas/garde";
import { LogoFournisseur } from "@/components/connexion/fournisseurs";
import { authClient } from "@/lib/auth-client";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import type { Fournisseur } from "@/lib/fournisseurs";
import { LIENS_LEGAUX } from "@/lib/liens-legaux";
import { normaliserCode } from "@/lib/parrainage";
import { filtrerPays } from "@/lib/pays-clone";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

// L'inscription d'un clone (lot C1.4b), dans la coquille de l'onboarding K (pré-production validée le 20.12.2026). Chaque
// temps a son adresse et sa place dans l'historique (le bouton Précédent du navigateur revient au temps d'avant, ses champs
// remplis) :
// 1. /clone/inscription : « Créer mon compte », Google et Microsoft côte à côte, Apple dessous, « ou », puis « E-mail » (sans
//    fournisseur allumé, le repli directement) ;
// 2. /clone/inscription/accords : « Presque fini », pour un compte né de Google, Microsoft ou Apple : le pays et les deux
//    accords (le prénom vient du fournisseur ; son champ ne paraît que s'il n'en a pas donné, les routes en exigent un) ; et
//    pour le client d'une entreprise qui ouvre son clone depuis son compte, le prénom proposé et, à gauche, le retour vers son espace ;
// R1. /clone/inscription/email : le repli, « Créer mon compte » en une colonne : prénom, e-mail, mot de passe, pays, les deux
//    accords ; « Continuer » demande le code ;
// R2. /clone/inscription/code : « Vérification », le code reçu à l'adresse (l'e-mail, le compte d'une entreprise, ou un compte
//    né d'un fournisseur dont l'adresse n'est pas garantie), puis la naissance du clone.
// Les accords (lot 1 de l'audit) : les conditions acceptées, la politique lue, chacune avec le lien vers son texte sur
// megga.ai, qui s'ouvre sans cocher la case. « Continuer » reste éteint (aria-disabled) tant que l'écran n'est pas rempli.
// Une adresse qui saute un temps (le code sans l'avoir demandé) revient au temps qui manque. Le code de parrainage
// (docs/parrainage.md) n'a pas de champ : lu dans le lien d'un parrain (?parrain=CODE), gardé le temps de l'aller-retour chez
// le fournisseur (l'onglet seulement), il part avec l'inscription ; la porte décide.

const CLE_PARRAIN = "megga-parrain";
// Le fournisseur choisi, gardé le temps de l'aller-retour : au retour d'une erreur, son bouton la porte.
const CLE_FOURNISSEUR = "megga-fournisseur";
// Le prénom, avec la règle des routes d'inscription.
const PRENOM = /^[\p{L}][\p{L}' -]{0,39}$/u;
const BASE = "/clone/inscription";

type Pays = { code: string; nom: string };
type Vue = "fournisseurs" | "email" | "accords" | "code";
const ADRESSES: Record<Vue, string> = { fournisseurs: BASE, email: `${BASE}/email`, accords: `${BASE}/accords`, code: `${BASE}/code` };
const vueDe = (chemin: string | null | undefined): Vue =>
  chemin === ADRESSES.email ? "email" : chemin === ADRESSES.accords ? "accords" : chemin === ADRESSES.code ? "code" : "fournisseurs";
/** L'adresse lue comme une source extérieure (Précédent, Suivant) ; au rendu du serveur, celle que Next connaît. */
const useChemin = () => useSyncExternalStore(suivre, () => window.location.pathname, () => null);

/** Les retours de fournisseur qui disent un compte déjà là : l'écran 1 propose alors « Se connecter ». */
const estCompteExistant = (code: string) => code.startsWith("USER_ALREADY_EXISTS") || code === "account_not_linked";

/**
 * Une liste ouverte se montre entière (pré-production, montrerListes) : la carte défile juste assez pour la faire voir, rien
 * d'autre ne bouge.
 */
function montrerEntiere(el: HTMLElement | null) {
  const carte = el?.closest<HTMLElement>(".ob-contenu");
  if (!el || !carte) return;
  const d = el.getBoundingClientRect().bottom - carte.getBoundingClientRect().bottom + parseFloat(getComputedStyle(carte).paddingBottom);
  if (d > 0.5) carte.scrollTop += Math.ceil(d);
}

/**
 * Le choix du pays (pré-production, C.pays) : le modèle combobox de l'APG. Le bouton, puis la liste dessinée sous lui, dans la
 * carte, la recherche en haut. La liste est ouverte en arrivant et le reste quand on choisit (pré-production) ; le bouton la
 * ferme et la rouvre. Bas depuis le bouton active un pays ; dans la recherche, Haut et Bas l'activent (aria-activedescendant),
 * Entrée le choisit, Échap rend le focus au bouton. Jamais la liste déroulante du système.
 */
function ChoixPays({ pays, choix, onChoix, ouvert, onOuvert }: {
  pays: readonly Pays[];
  choix: Pays | null;
  onChoix: (p: Pays) => void;
  ouvert: boolean;
  onOuvert: (v: boolean) => void;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const [actif, setActif] = useState<string | null>(null);
  const champ = useRef<HTMLInputElement | null>(null);
  const bouton = useRef<HTMLButtonElement | null>(null);
  const liste = useRef<HTMLDivElement | null>(null);
  const vus = filtrerPays(pays, q);
  const vise = vus.find((p) => p.code === actif) ?? null;
  // Ouverte par un geste (le bouton, Bas) : la recherche prend le focus, la liste se montre entière.
  const [aOuvrir, setAOuvrir] = useState(false);

  useEffect(() => {
    if (!ouvert || !aOuvrir) return;
    champ.current?.focus({ preventScroll: true });
    montrerEntiere(liste.current);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- le geste est consommé une fois la liste montrée
    setAOuvrir(false);
  }, [ouvert, aOuvrir]);
  useEffect(() => {
    if (vise) liste.current?.querySelector(`[data-pays="${vise.code}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [vise]);

  const ouvrir = (activer: string | null) => {
    setActif(activer);
    setAOuvrir(true);
    onOuvert(true);
  };
  function clavier(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      setActif(null);
      return bouton.current?.focus();
    }
    if (e.key === "Enter") {
      // Entrée dans la recherche ne soumet jamais le formulaire : elle choisit le pays actif, s'il y en a un.
      e.preventDefault();
      if (vise) onChoix(vise);
      return;
    }
    const pas = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!pas) return;
    e.preventDefault();
    if (!vus.length) return;
    const i = vise ? vus.indexOf(vise) : -1;
    setActif(vus[i < 0 ? (pas > 0 ? 0 : vus.length - 1) : Math.max(0, Math.min(vus.length - 1, i + pas))].code);
  }

  return (
    // Le focus qui arrive au pays (Tab, un clic) : la liste ouverte se montre entière.
    <div className="ob-ch" onFocus={() => ouvert && montrerEntiere(liste.current)}>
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
        onClick={() => (ouvert ? onOuvert(false) : ouvrir(null))}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown") return;
          e.preventDefault();
          const depart = (vus.find((p) => p.code === choix?.code) ?? vus[0])?.code ?? null;
          if (!ouvert) return ouvrir(depart);
          champ.current?.focus();
          setActif(depart);
        }}
        className={`ob-in${ouvert ? " ob-ouvert" : ""}`}
      >
        <span id={`${id}-v`} className={choix ? "" : "ob-indice"}>
          {choix?.nom ?? TC.choisirPays}
        </span>
        <Fa nom="chevronBas" className="ob-chev size-3 fill-current" />
      </button>
      {ouvert && (
        <div ref={liste} className="ob-liste-d">
          <label className="ob-in ob-chercher">
            <Fa nom="loupe" className="size-[13px] flex-none fill-current text-(--ob-texte-2)" />
            <input
              ref={champ}
              type="search"
              role="combobox"
              aria-required="true"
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
              onBlur={() => setActif(null)}
            />
          </label>
          <OptionsPays id={id} vus={vus} choix={choix} vise={vise} onChoix={onChoix} />
        </div>
      )}
    </div>
  );
}

/** Les options, à hauteur fixe (112 px, 164 px au téléphone), qui défilent dedans avec le pouce dessiné. */
function OptionsPays({ id, vus, choix, vise, onChoix }: { id: string; vus: readonly Pays[]; choix: Pays | null; vise: Pays | null; onChoix: (p: Pays) => void }) {
  const { zone, pouce } = usePouce();
  return (
    <div className="ob-opts-w">
      <div ref={zone} id={`${id}-o`} role="listbox" aria-labelledby={`${id}-l`} className="ob-opts">
        {vus.map((p) => (
          <div
            key={p.code}
            id={`${id}-${p.code}`}
            data-pays={p.code}
            role="option"
            aria-selected={choix?.code === p.code}
            className={vise?.code === p.code ? "ob-actif" : undefined}
            // Le clic choisit sans prendre le focus : il reste où il était (la recherche, le bouton).
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChoix(p)}
          >
            <span>{p.nom}</span>
            <b className="ob-o-coche" aria-hidden="true">
              <Fa nom="coche" className="size-[11px] fill-current" />
            </b>
          </div>
        ))}
      </div>
      {/* Toujours rendue, remplie quand rien ne répond : une zone live créée avec son texte n'est pas toujours lue. */}
      <p className={vus.length === 0 ? "ob-vide-res" : "ob-cache"} role="status">
        {vus.length === 0 ? TC.recherche.aucun : ""}
      </p>
      <span ref={pouce} className="ob-pouce" aria-hidden="true" />
    </div>
  );
}

/**
 * Un compte né de Google, Microsoft ou Apple, qui attend « Presque fini ». `utilisateur` : son identifiant, que ses gestes
 * portent (ENTETE_COMPTE) pour n'agir jamais sur un autre compte connecté depuis dans un autre onglet. `entreprise` : ce n'est
 * pas un compte en attente mais celui d'un client d'une entreprise, entier, qui ouvre son clone ; il ne s'efface jamais d'ici.
 * `espace` : l'adresse de son espace, où il peut revenir.
 */
export type CompteEnAttente = {
  utilisateur: string;
  courriel: string;
  fournisseur: Fournisseur | null;
  prenom: string;
  /** L'adresse que le fournisseur garantit ; sans objet pour le compte d'une entreprise, qui reçoit toujours le code. */
  garantie?: boolean;
  entreprise?: { espace: string | null };
};

/** La case de la pré-production (.case) : 20 px, liseré de 1 px, noire une fois cochée. Un lien du libellé s'ouvre sans la cocher. */
function Case({ coche, onChange, occupe = false, children }: { coche: boolean; onChange: (v: boolean) => void; occupe?: boolean; children: React.ReactNode }) {
  return (
    <label className="ob-case">
      <input type="checkbox" aria-required="true" checked={coche} disabled={occupe} onChange={(e) => onChange(e.target.checked)} />
      <b>
        <Fa nom="coche" className="size-[11px] fill-current" />
      </b>
      <span>{children}</span>
    </label>
  );
}

/**
 * Le lien vers un texte légal, sur le site (jamais une page du logiciel) : un nouvel onglet, souligné. Son clic ne coche pas
 * la case de son libellé (pré-production, data-lien).
 */
function LienLegal({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
      {children}
    </a>
  );
}

/** Les deux accords, séparés d'un trait. */
function Accords({ conditions, confidentialite, setConditions, setConfidentialite, occupe }: {
  conditions: boolean;
  confidentialite: boolean;
  setConditions: (v: boolean) => void;
  setConfidentialite: (v: boolean) => void;
  occupe: boolean;
}) {
  return (
    <div className="ob-lignes">
      <Case coche={conditions} onChange={setConditions} occupe={occupe}>
        {TC.accordConditions.avant}
        <LienLegal href={LIENS_LEGAUX.conditions}>{TC.accordConditions.lien}</LienLegal>
      </Case>
      <Case coche={confidentialite} onChange={setConfidentialite} occupe={occupe}>
        {TC.accordConfidentialite.avant}
        <LienLegal href={LIENS_LEGAUX.confidentialite}>{TC.accordConfidentialite.lien}</LienLegal>
      </Case>
    </div>
  );
}

/**
 * Les boutons des fournisseurs (pré-production, .fourn) : deux par ligne, le dernier sur toute la largeur quand ils sont en
 * nombre impair ; le logo officiel en couleurs et le nom. Le bouton cliqué montre le mouvement (.mvt) à la place de son logo
 * et de son nom, qu'il garde pour les lecteurs d'écran ; un départ à la fois. Le bouton d'un retour en erreur porte un
 * contour rouge (.err).
 */
function Fournisseurs({ fournisseurs, part, enErreur, partir }: {
  fournisseurs: Fournisseur[];
  part: Fournisseur | null;
  enErreur: Fournisseur | null;
  partir: (f: Fournisseur) => void;
}) {
  return (
    <div className="ob-fourn">
      {fournisseurs.map((f, i) => {
        const nom = TC.onboarding.fournisseurs[f];
        const classes = [fournisseurs.length % 2 === 1 && i === fournisseurs.length - 1 ? "ob-tout" : "", enErreur === f && part !== f ? "ob-err" : ""].filter(Boolean).join(" ");
        return (
          <Bouton key={f} second occupe={part === f} aria-label={part === f ? nom : undefined} className={classes || undefined} onClick={() => partir(f)}>
            {part === f ? (
              <span className="ob-mvt" aria-hidden="true">
                <i />
              </span>
            ) : (
              <>
                <LogoFournisseur fournisseur={f} className="size-[18px] flex-none" />
                {nom}
              </>
            )}
          </Bouton>
        );
      })}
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
  // Un compte déjà là : la phrase de la pré-production, et « Se connecter ». Une erreur sans phrase propre : « Connexion
  // impossible. », sur le bouton du fournisseur choisi.
  const codeErreur = recherche.get("error");
  const depuisLien = normaliserCode(recherche.get("parrain") ?? "");
  const erreurRetour = (): string | null => {
    if (!codeErreur || estAnnulation(codeErreur)) return null;
    if (estCompteExistant(codeErreur)) return TC.erreurDejaInscrit;
    const m = messageErreur(codeErreur);
    return m === T.erreurGenerale ? TC.erreurBranchement : m;
  };
  // Le prénom : celui du fournisseur ; son champ ne paraît que s'il n'en a pas donné (les routes en exigent un).
  // Le nom d'un compte d'entreprise peut être celui d'une société : le prénom proposé se voit et se corrige.
  const prenomDemande = !compte || !!compte.entreprise || compte.prenom === "";
  const [prenom, setPrenom] = useState(compte?.prenom ?? "");
  const [courriel, setCourriel] = useState(compte?.courriel ?? "");
  const [parrain, setParrain] = useState(depuisLien);
  const [motDePasse, setMotDePasse] = useState("");
  const [choix, setChoix] = useState<Pays | null>(null);
  // La liste des pays, ouverte en arrivant (pré-production) ; fermée quand un champ est en erreur.
  const [paysOuvert, setPaysOuvert] = useState(true);
  const [conditions, setConditions] = useState(false);
  const [confidentialite, setConfidentialite] = useState(false);
  const [erreur, setErreur] = useState<string | null>(erreurRetour);
  const [envoi, setEnvoi] = useState(false);
  // L'adresse (normalisée) à laquelle le code a été envoyé : son écran s'ouvre pour elle seule ; sinon son adresse revient au
  // temps d'avant.
  const [codePour, setCodePour] = useState<string | null>(null);
  // Un code renvoyé : « Nouveau code envoyé à », comme ailleurs dans la console.
  const [renvoye, setRenvoye] = useState(false);
  const [code, setCode] = useState("");
  // Le fournisseur en partance (son bouton montre le mouvement), et celui d'un retour en erreur.
  const [part, setPart] = useState<Fournisseur | null>(null);
  const [enErreur, setEnErreur] = useState<Fournisseur | null>(null);
  // Le compte créé : l'adresse d'après. Le formulaire revu ensuite (Précédent, la page gardée par Next) y renvoie aussitôt.
  const [cree, setCree] = useState<string | null>(null);
  const preuve = usePreuveCompte();
  const router = useRouter();
  const cheminServeur = usePathname();
  const chemin = useChemin() ?? cheminServeur;
  const ids = useId();
  // Le code MEGGA : toujours par e-mail et pour le compte d'une entreprise ; après un fournisseur, seulement si l'adresse n'est
  // pas garantie.
  const avecCode = !compte || !!compte.entreprise || !compte.garantie;
  const accordsDonnes = choix !== null && conditions && confidentialite;
  // « Continuer » s'allume quand l'écran est rempli (pré-production, verifier) : à « Presque fini », le pays et les deux
  // accords (et le prénom quand il est demandé) ; au repli, en plus, l'e-mail et le mot de passe. Leur forme se vérifie à
  // l'envoi : l'adresse par le navigateur, la longueur du mot de passe par la phrase sous son champ.
  const pret = accordsDonnes && (!prenomDemande || prenom.trim() !== "");
  const pretRepli = pret && courriel.trim() !== "" && motDePasse !== "";
  const adresse = courriel.trim().toLowerCase();
  // L'écran du code ne vaut que pour l'adresse du code envoyé et un formulaire encore valable (Suivant du navigateur).
  const pretCode = compte ? pret : pretRepli && motDePasse.length >= 8;
  const codeValable = codePour === adresse && pretCode;

  // L'écran : celui de l'adresse, sauf un temps sauté, qui revient au temps qui manque.
  const demandee = vueDe(chemin);
  let vue: Vue = demandee;
  if (compte) {
    if (vue === "fournisseurs" || vue === "email" || (vue === "code" && !codeValable)) vue = "accords";
  } else {
    if (vue === "fournisseurs" && fournisseurs.length === 0) vue = "email";
    if (vue === "accords" || (vue === "code" && !codeValable)) vue = "email";
  }
  // Une erreur se lit à son écran seulement : un autre écran (un geste, Précédent ou Suivant du navigateur) l'efface.
  const [vueVue, setVueVue] = useState(vue);
  if (vue !== vueVue) {
    setVueVue(vue);
    setErreur(null);
    setEnErreur(null);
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
  // Le bouton du fournisseur choisi porte l'erreur, sauf pour un compte déjà là.
  // Le fournisseur gardé s'efface à chaque arrivée, erreur ou non.
  useEffect(() => {
    let choisi: string | null = null;
    try {
      choisi = sessionStorage.getItem(CLE_FOURNISSEUR);
      sessionStorage.removeItem(CLE_FOURNISSEUR);
    } catch {
      // stockage refusé : l'erreur se dit sans désigner de bouton
    }
    const u = new URL(window.location.href);
    if (!u.searchParams.has("error")) return;
    const code = u.searchParams.get("error") ?? "";
    u.searchParams.delete("error");
    window.history.replaceState(null, "", u.pathname + u.search + u.hash);
    const f = fournisseurs.find((x) => x === choisi);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lu une fois au retour du fournisseur, après l'hydratation
    if (f && !estAnnulation(code) && !estCompteExistant(code)) setEnErreur(f);
  }, [fournisseurs]);

  // Revenu du fournisseur par Précédent (la page sortie du cache du navigateur) : le mouvement s'arrête, les boutons repartent.
  useEffect(() => {
    const revenir = (e: PageTransitionEvent) => e.persisted && setPart(null);
    window.addEventListener("pageshow", revenir);
    return () => window.removeEventListener("pageshow", revenir);
  }, []);

  // Le compte créé, le formulaire ne se remontre plus : revu (Précédent depuis la page d'après, ou Next qui le rend de
  // nouveau visible), il renvoie à l'adresse d'après, sans entrée de plus.
  useEffect(() => {
    if (!cree) return;
    router.replace(cree);
    router.refresh();
  }, [cree, chemin, router]);

  // Le code du lien survit au départ chez Google, Microsoft ou Apple : gardé dans l'onglet, repris au retour.
  useEffect(() => {
    try {
      if (depuisLien) sessionStorage.setItem(CLE_PARRAIN, depuisLien);
      else {
        const garde = normaliserCode(sessionStorage.getItem(CLE_PARRAIN) ?? "");
        // eslint-disable-next-line react-hooks/set-state-in-effect -- lu une fois au retour du fournisseur, après l'hydratation
        if (garde) setParrain(garde);
      }
    } catch {
      // stockage refusé : l'inscription part sans parrain
    }
  }, [depuisLien]);

  /** Le départ chez un fournisseur : un à la fois ; un compte neuf revient à /clone/inscription, une erreur avec ?error=. */
  function partir(provider: Fournisseur) {
    if (part) return;
    setPart(provider);
    setEnErreur(null);
    setErreur(null);
    try {
      sessionStorage.setItem(CLE_FOURNISSEUR, provider);
    } catch {
      // stockage refusé : un retour en erreur ne désignera pas de bouton
    }
    void authClient.signIn.social({ provider, callbackURL: "/", newUserCallbackURL: BASE, errorCallbackURL: BASE, requestSignUp: true }).then(({ error }) => {
      if (error) setPart(null);
    });
  }

  async function suite(e: React.FormEvent) {
    e.preventDefault();
    // Le bouton éteint ne soumet rien (son clic est annulé, Entrée dans un champ aussi) ; ce garde le double.
    if (!pretRepli) return;
    setErreur(null);
    if (!PRENOM.test(prenom.trim())) return setErreur(TC.erreurChamps);
    if (motDePasse.length < 8) {
      // Le champ en erreur, la phrase sous lui ; la liste des pays se ferme (pré-production) et le curseur revient au champ.
      setPaysOuvert(false);
      setErreur(TC.erreurMotDePasseCourt);
      requestAnimationFrame(() => document.getElementById("mot-de-passe")?.focus());
      return;
    }
    // Revenu du code par Précédent, la même adresse : son écran, sans renvoyer de code.
    if (codePour === adresse) return aller("code");
    if (await demanderCode()) aller("code");
  }

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    if (!pret) return;
    setErreur(null);
    if (!PRENOM.test(prenom.trim())) return setErreur(TC.erreurChamps);
    // Un simple choix ne se confirme pas (règle de Julien) : « Continuer » envoie le code, ou crée le compte.
    if (!avecCode) return creer();
    if (codePour === adresse) return aller("code");
    if (await demanderCode()) aller("code");
  }

  /** Le code de vérification, envoyé à l'adresse ; la réponse ne dit rien de plus. */
  async function demanderCode(): Promise<boolean> {
    if (envoi) return false;
    // L'adresse de l'envoi : le champ est en lecture seule pendant l'envoi.
    const pour = adresse;
    setErreur(null);
    setEnvoi(true);
    const r = await fetch("/api/clone/code", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ courriel }) }).catch(() => null);
    setEnvoi(false);
    if (r?.status === 204) {
      setCodePour(pour);
      setCode("");
      return true;
    }
    const corps = (await r?.json().catch(() => ({}))) as { erreur?: string };
    setErreur(corps.erreur ?? TC.erreurGenerale);
    return false;
  }

  async function renvoyer() {
    if (await demanderCode()) setRenvoye(true);
  }

  async function creer(e?: React.FormEvent): Promise<void> {
    e?.preventDefault();
    if (!choix || envoi || !pretCode) return;
    setErreur(null);
    setEnvoi(true);
    const accords = { pays: choix.code, accordConditions: conditions, accordConfidentialite: confidentialite, ...(parrain ? { parrain } : {}) };
    const r = await fetch(compte?.entreprise ? "/api/clone/inscription/compte" : compte ? "/api/clone/inscription/fournisseur" : "/api/clone/inscription", {
      method: "POST",
      headers: { "content-type": "application/json", ...(compte ? { [ENTETE_COMPTE]: compte.utilisateur } : {}) },
      body: JSON.stringify(compte ? { prenom, code, ...accords } : { prenom, courriel, motDePasse, code, ...accords }),
    }).catch(() => null);
    const corps = (await r?.json().catch(() => ({}))) as { suite?: string; erreur?: string; preuve?: boolean };
    // Un compte d'entreprise qui a une clé d'accès ou l'application : « Confirmez votre identité », puis le même envoi repart, le
    // code reçu compris (la route ne l'a pas dépensé).
    if (r?.status === 403 && corps.preuve && preuve.actif) {
      setEnvoi(false);
      return preuve.apresRefus(() => creer());
    }
    if (!r?.ok || !corps.suite) {
      setErreur(corps.erreur ?? TC.erreurGenerale);
      setEnvoi(false);
      // Un code refusé : le curseur revient au champ, qui porte la phrase.
      if (corps.erreur === TC.erreurCode) requestAnimationFrame(() => document.getElementById("code-courriel")?.focus());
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

  /**
   * « Changer d'adresse » : par e-mail, retour au repli (l'entrée d'avant dans l'historique), le code saisi oublié ; un compte né d'un fournisseur (« Changer de
   * compte ») est effacé (aucun accord n'a été donné) et la page repart au premier écran. Jamais un compte d'entreprise.
   */
  async function changerDAdresse() {
    if (compte?.entreprise) return;
    setErreur(null);
    if (!compte) {
      // Le code envoyé reste valable pour cette adresse ; une autre adresse l'oublie (changerCourriel).
      setCode("");
      setRenvoye(false);
      return window.history.back();
    }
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

  /** L'adresse changée dans le champ : le code demandé et le code saisi valaient pour l'adresse d'avant. */
  function changerCourriel(v: string) {
    setCourriel(v);
    if (v.trim() === courriel.trim()) return;
    setCodePour(null);
    setCode("");
    setRenvoye(false);
  }

  // La liste et le dégradé de la pré-production : K pour un compte né d'un fournisseur et pour le premier écran ; le repli
  // (R) pour l'e-mail. Dans le repli, « Connexion » mène au formulaire (R1) tant que le compte n'existe pas.
  const repli = !compte && vue !== "fournisseurs";
  const liste = repli ? TC.onboarding.listeR : TC.onboarding.listeK;
  const place: { ici: number; panneau: Panneau } =
    vue === "code" ? { ici: 1, panneau: "eau" } : vue === "accords" ? { ici: 1, panneau: "rose" } : { ici: 0, panneau: "rose" };
  // Depuis le code, « Connexion » revient par l'entrée d'avant (l'e-mail), comme « Changer d'adresse ».
  const versConnexion = repli && place.ici > 0 ? () => window.history.back() : null;
  const dejaUnCompte = <LienDiscret href="/connexion">{TC.dejaUnCompte}</LienDiscret>;
  // Le compte d'une entreprise : la sortie est son espace, jamais « Changer de compte » (qui efface un compte pas fini).
  const versEntreprise = compte?.entreprise?.espace ? <LienDiscret href={compte.entreprise.espace}>{TC.votreEntreprise}</LienDiscret> : undefined;
  // Les erreurs d'un champ se disent sous lui (aria-describedby) ; les autres en bas de la carte.
  const erreurMotDePasse = erreur === TC.erreurMotDePasseCourt;
  const erreurCode = erreur === TC.erreurCode;
  // Sur l'écran du code, le champ du mot de passe n'est pas là : sa phrase se dit en bas de la carte.
  const enChamp = vue === "code" ? erreurCode : erreurMotDePasse || erreurCode;
  // Un compte suspendu : « le support » de la phrase devient le lien vers son adresse, quand elle est posée.
  const lienSupport = erreur === T.compteSuspendu && contact ? erreur.lastIndexOf(T.leSupport) : -1;
  const message = erreur && !enChamp && (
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
  // L'erreur en bas d'une carte qui défile se montre (la liste des pays ouverte peut la cacher).
  const messageRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (erreur && !enChamp) messageRef.current?.querySelector(".ob-msg-err")?.scrollIntoView({ block: "nearest" });
  }, [erreur, enChamp]);

  const choixPays = <ChoixPays pays={pays} choix={choix} onChoix={setChoix} ouvert={paysOuvert} onOuvert={setPaysOuvert} />;
  const accords = (
    <Accords conditions={conditions} confidentialite={confidentialite} setConditions={setConditions} setConfidentialite={setConfidentialite} occupe={envoi} />
  );
  const champPrenom = (
    <label className="ob-ch">
      <span className="ob-lib">{TC.prenom}</span>
      <input id="prenom" required maxLength={40} autoComplete="given-name" value={prenom} onChange={(e) => setPrenom(e.target.value)} className="ob-in" />
    </label>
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
              compte?.entreprise ? (
                versEntreprise
              ) : (
                <LienDiscret disabled={envoi} onClick={() => void changerDAdresse()}>
                  {compte ? TC.changerDeCompte : TC.changerAdresse}
                </LienDiscret>
              )
            }
            passer={
              <LienDiscret disabled={envoi} onClick={() => void renvoyer()}>
                {TC.renvoyer}
              </LienDiscret>
            }
          >
            <Bouton type="submit" occupe={envoi}>
              {TC.verifier}
            </Bouton>
          </Pied>
        }
      >
        <p id={`${ids}-envoye`} role="status" className="ob-lib">
          {renvoye ? TC.nouveauCodeEnvoyeA : TC.codeEnvoyeA} <span className="break-all text-(--ob-encre)">{courriel}</span>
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
            className={`ob-in ob-code${erreurCode ? " ob-err" : ""}`}
            aria-invalid={erreurCode || undefined}
            aria-describedby={erreurCode ? `${ids}-envoye ${ids}-code` : `${ids}-envoye`}
          />
        </label>
        {erreurCode && (
          <p id={`${ids}-code`} role="alert" className="ob-msg-err">
            {erreur}
          </p>
        )}
        <div ref={messageRef} className="contents">
          {message}
        </div>
      </Ecran>
    );
  else if (vue === "accords")
    ecran = (
      <Ecran
        key="accords"
        titre={TC.presqueFini}
        envoyer={valider}
        pied={
          <Pied gauche={versEntreprise}>
            {/* Éteint, et non désactivé (pré-production, .btn.off) : atteignable au clavier, son clic ne fait rien, ni Entrée. */}
            <Bouton type="submit" occupe={envoi} eteint={!pret}>
              {TC.continuer}
            </Bouton>
          </Pied>
        }
      >
        {prenomDemande && champPrenom}
        {choixPays}
        {accords}
        <div ref={messageRef} className="contents">
          {message}
        </div>
      </Ecran>
    );
  else if (vue === "email")
    // La longueur du mot de passe n'est pas vérifiée par le navigateur (minLength) : sa bulle, dans la langue du navigateur,
    // passerait avant la phrase de la pré-production, que `suite` dit sous le champ. Une adresse mal formée garde la bulle.
    ecran = (
      <Ecran
        key="email"
        titre={TC.titre}
        envoyer={suite}
        pied={
          <Pied gauche={dejaUnCompte}>
            <Bouton type="submit" occupe={envoi} eteint={!pretRepli}>
              {TC.continuer}
            </Bouton>
          </Pied>
        }
      >
        {champPrenom}
        <label className="ob-ch">
          <span className="ob-lib">{TC.courriel}</span>
          <input
            id="courriel"
            type="email"
            required
            autoComplete="email"
            readOnly={envoi}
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
            maxLength={128}
            value={motDePasse}
            onChange={(e) => {
              setMotDePasse(e.target.value);
              if (erreurMotDePasse) setErreur(null);
            }}
            aria-invalid={erreurMotDePasse || undefined}
            aria-describedby={erreurMotDePasse ? `${ids}-mdp` : undefined}
            className={`ob-in${erreurMotDePasse ? " ob-err" : ""}`}
            // La place de l'œil, à droite du champ (le cadre .ob-in fixe son propre retrait).
            style={{ paddingRight: 52 }}
          />
        </div>
        {erreurMotDePasse && (
          <p id={`${ids}-mdp`} role="alert" className="ob-msg-err">
            {erreur}
          </p>
        )}
        {choixPays}
        {accords}
        <div ref={messageRef} className="contents">
          {message}
        </div>
      </Ecran>
    );
  else {
    // Un compte déjà là : « Se connecter » remplace « Déjà un compte ? » (pré-production, Compte qui existe déjà).
    const existe = erreur === TC.erreurDejaInscrit;
    ecran = (
      <Ecran
        key="fournisseurs"
        titre={TC.titre}
        pied={
          existe ? (
            <Pied>
              <a href="/connexion" className="ob-btn">
                {TC.seConnecter}
              </a>
            </Pied>
          ) : (
            <Pied gauche={dejaUnCompte} />
          )
        }
      >
        <Fournisseurs fournisseurs={fournisseurs} part={part} enErreur={enErreur} partir={partir} />
        {message}
        <div className="ob-ou">{TC.onboarding.ou}</div>
        <Bouton second large onClick={() => aller("email")}>
          <Fa nom="enveloppe" className="ob-fa" />
          {TC.courriel}
        </Bouton>
      </Ecran>
    );
  }

  return (
    <Coquille liste={liste} ici={place.ici} panneau={place.panneau} aller={(k) => (k === 0 ? versConnexion : null)}>
      {ecran}
    </Coquille>
  );
}
