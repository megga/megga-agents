"use client";

import { Popover } from "@base-ui/react/popover";
import { CheckIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChampMotDePasse } from "@/components/clone/champ-mot-de-passe";
import { EntreeClone } from "@/components/clone/entree";
import { Actions, BOUTON, BOUTON_ETEINT, CHAMP, CHAMP_15, CODE_TOILE, CONTOUR, CONTOUR_BOUTON, ETIQUETTE, ETIQUETTE_TOILE, Erreur, LIEN } from "@/components/clone/entree-styles";
import { BoutonsFournisseurs, Ou } from "@/components/connexion/fournisseurs";
import { HautBas } from "@/components/console/icones";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Fournisseur } from "@/lib/fournisseurs";
import { LIENS_LEGAUX } from "@/lib/liens-legaux";
import { LONGUEUR_CODE, normaliserCode } from "@/lib/parrainage";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

// L'inscription d'un clone (lot C1.4b ; toile Connexion du 29.11.2026), en deux temps :
// 1. Google, Microsoft, Apple, ou l'e-mail et le mot de passe ;
// 2. « Presque fini » : le prénom, le pays et les deux accords (lot 1 de l'audit : les conditions acceptées, la politique lue,
//    chacune avec le lien vers son texte sur megga.ai ; le bouton éteint tant qu'elles ne sont pas cochées) ; puis, sans fenêtre de confirmation (toile v272), le code
//    reçu à l'adresse quand elle n'est pas garantie (l'e-mail, Microsoft, un compte Google hors Gmail et Workspace), et la
//    naissance du clone.
// Un compte né d'un fournisseur (compte) commence au deuxième temps, avec son adresse et son prénom ; « Changer de compte »
// l'efface (aucun accord n'a été donné) et ramène au premier. Le code de parrainage (docs/parrainage.md), facultatif, est au
// deuxième temps, commun aux deux chemins : prérempli par le lien d'un parrain (?parrain=CODE), il est gardé le temps de
// l'aller-retour chez le fournisseur (l'onglet seulement), puis part avec l'inscription ; la porte décide.

const CLE_PARRAIN = "megga-parrain";

type Pays = { code: string; nom: string; drap: string | null };

/** Le drapeau rond d'un pays, à gauche de son nom (maquette connexion, .drap : 20 px) ; décoratif, le nom le dit à côté. */
function Drapeau({ src }: { src: string | null }) {
  return <span aria-hidden className="size-5 flex-none rounded-full bg-[#2F3135] bg-cover bg-center" style={src ? { backgroundImage: `url(${src})` } : undefined} />;
}

/** Un nom sans accents ni majuscules, pour la recherche des pays. */
const pourChercher = (t: string) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("fr");

/**
 * Le choix du pays (maquette connexion, .liste) : un champ, puis la liste dessinée sous lui, la recherche en haut, chaque pays
 * avec son drapeau à gauche. Jamais la liste déroulante du système.
 */
function ChoixPays({ pays, choix, onChoix }: { pays: Pays[]; choix: Pays | null; onChoix: (p: Pays) => void }) {
  const [ouvert, setOuvert] = useState(false);
  const [q, setQ] = useState("");
  const champ = useRef<HTMLInputElement | null>(null);
  const t = pourChercher(q.trim());
  const vus = t ? pays.filter((p) => pourChercher(p.nom).includes(t)) : pays;
  return (
    <Popover.Root open={ouvert} onOpenChange={(o) => { setOuvert(o); if (!o) setQ(""); }}>
      <Popover.Trigger
        aria-labelledby="etiquette-pays valeur-pays"
        className="flex h-[46px] items-center justify-between rounded-full bg-champ pr-3.5 pl-4 text-left text-[15px] text-ink outline-none focus-visible:shadow-[inset_0_0_0_var(--fin)_var(--muted)]"
      >
        <span id="valeur-pays" className={`flex min-w-0 items-center gap-2.5 ${choix ? "" : "text-faint"}`}>
          {choix && <Drapeau src={choix.drap} />}
          <span className="truncate">{choix?.nom ?? TC.choisirPays}</span>
        </span>
        <HautBas className="size-4 text-muted-ink" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} className="z-50">
          <Popover.Popup initialFocus={champ} className="w-(--anchor-width) overflow-hidden rounded-2xl bg-[#232528] text-ink outline-none">
            <input
              ref={champ}
              type="text"
              aria-label={TC.rechercherPays}
              aria-controls="liste-pays"
              placeholder={TC.rechercher}
              autoComplete="off"
              spellCheck={false}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="block h-11 w-full bg-[#2F3135] px-4 text-[15px] text-ink outline-none placeholder:text-faint"
            />
            <div id="liste-pays" role="listbox" aria-labelledby="etiquette-pays" className="max-h-[232px] overflow-y-auto p-1.5">
              {vus.map((p) => (
                <button
                  key={p.code}
                  type="button"
                  role="option"
                  aria-selected={choix?.code === p.code}
                  onClick={() => { onChoix(p); setOuvert(false); setQ(""); }}
                  className={`flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-left text-[15px] text-ink outline-none hover:bg-[#2F3135] focus-visible:bg-[#2F3135] ${choix?.code === p.code ? "bg-[#2F3135]" : ""}`}
                >
                  <Drapeau src={p.drap} />
                  <span className="flex-1">{p.nom}</span>
                  {choix?.code === p.code && <CheckIcon className="size-4" />}
                </button>
              ))}
              {vus.length === 0 && <p className="px-3 py-2.5 text-[15px] text-faint">{TC.aucunPays}</p>}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Un compte né de Google, Microsoft ou Apple, qui attend « Presque fini ». */
export type CompteEnAttente = { courriel: string; fournisseur: Fournisseur | null; prenom: string; garantie: boolean };

/**
 * Une case à cocher de la toile : un carré gris, bleu une fois cochée, avec sa coche, centrée sur sa ligne (toile v252) ; la
 * case et son libellé ensemble. Un lien du libellé s'ouvre sans cocher la case.
 */
function Case({ id, coche, onChange, occupe = false, children }: { id: string; coche: boolean; onChange: (v: boolean) => void; occupe?: boolean; children: React.ReactNode }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-2.5 text-[14px] leading-5 text-ink">
      <input id={id} type="checkbox" checked={coche} disabled={occupe} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span className="grid size-[18px] flex-none place-items-center rounded-[6px] bg-champ peer-checked:bg-bleu peer-focus-visible:outline-1 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink [&>svg]:hidden peer-checked:[&>svg]:block">
        <CheckIcon className="size-[11px] text-white" strokeWidth={3} aria-hidden />
      </span>
      <span>{children}</span>
    </label>
  );
}

/** Le lien vers un texte légal, sur le site (jamais une page du logiciel) : un nouvel onglet, souligné comme la toile. */
function LienLegal({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-ink underline underline-offset-[3px] hover:text-white">
      {children}
    </a>
  );
}

export function FormulaireClone({ pays, fournisseurs = [], compte = null, erreur: erreurInitiale = null, parrain: depuisLien = "", contact = "" }: {
  pays: Pays[];
  /** L'adresse du support, pour le lien d'un compte suspendu au retour d'un fournisseur. */
  contact?: string;
  /** Le code de parrainage venu du lien, déjà normalisé. */
  parrain?: string;
  fournisseurs?: Fournisseur[];
  compte?: CompteEnAttente | null;
  /** La phrase d'une erreur au retour d'un fournisseur. */
  erreur?: string | null;
}) {
  const [prenom, setPrenom] = useState(compte?.prenom ?? "");
  const [courriel, setCourriel] = useState(compte?.courriel ?? "");
  const [parrain, setParrain] = useState(depuisLien);
  const [motDePasse, setMotDePasse] = useState("");
  const [choix, setChoix] = useState<Pays | null>(null);
  const [conditions, setConditions] = useState(false);
  const [confidentialite, setConfidentialite] = useState(false);
  const [erreur, setErreur] = useState<string | null>(erreurInitiale);
  const [envoi, setEnvoi] = useState(false);
  // La création seule change le libellé du bouton ; envoi éteint les boutons pendant toute requête.
  const [creation, setCreation] = useState(false);
  // identifiants, puis presque (« Presque fini »), puis le code reçu par e-mail.
  const [etape, setEtape] = useState<"identifiants" | "presque" | "code">(compte ? "presque" : "identifiants");
  const [code, setCode] = useState("");
  const router = useRouter();
  // Le code MEGGA : toujours par e-mail ; après un fournisseur, seulement si l'adresse n'est pas garantie.
  const avecCode = !compte || !compte.garantie;
  // « Presque fini » : prêt quand le pays est choisi et les deux cases cochées.
  const pret = choix !== null && conditions && confidentialite;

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
    setEtape("presque");
  }

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    // Le bouton éteint ne soumet rien (son clic est annulé, Entrée dans un champ aussi) ; ce garde le double.
    if (!pret) return;
    setErreur(null);
    // Un simple choix ne se confirme pas (règle de Julien) : « Créer mon compte » envoie le code, ou crée le compte.
    if (!avecCode) return creer();
    if (await demanderCode()) setEtape("code");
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
      headers: { "content-type": "application/json" },
      body: JSON.stringify(compte ? { prenom, code, ...accords } : { prenom, courriel, motDePasse, code, ...accords }),
    }).catch(() => null);
    const corps = (await r?.json().catch(() => ({}))) as { suite?: string; erreur?: string };
    if (!r?.ok || !corps.suite) {
      setErreur(corps.erreur ?? TC.erreurGenerale);
      setEnvoi(false);
      setCreation(false);
      return;
    }
    try {
      sessionStorage.removeItem(CLE_PARRAIN);
    } catch {
      // rien à effacer
    }
    router.replace(corps.suite);
    router.refresh();
  }

  /** « Changer de compte » : un compte né d'un fournisseur est effacé (aucun accord donné) ; sinon, retour à l'e-mail. */
  async function changerDeCompte() {
    if (!compte) return (setErreur(null), setEtape("identifiants"));
    setErreur(null);
    setEnvoi(true);
    const r = await fetch("/api/clone/inscription/fournisseur", { method: "DELETE" }).catch(() => null);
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
    router.replace("/clone/inscription");
    router.refresh();
  }

  /**
   * Le lien sous la carte du code : le chemin de « Changer de compte ». Par e-mail, le code saisi est oublié et les deux
   * accords sont à redonner (ils valaient pour l'adresse d'avant).
   */
  async function changerDAdresse() {
    if (!compte) {
      setCode("");
      setConditions(false);
      setConfidentialite(false);
    }
    await changerDeCompte();
  }

  // Le code de l'inscription, aux mesures de la toile (D. Code d'inscription : Zephi et Ouma) : le titre et l'adresse au
  // milieu, le bleu du bouton sur ses 36 px, et « Changer d'adresse » sous la carte, qui ramène au premier temps.
  if (etape === "code")
    return (
      <EntreeClone
        scene="verification"
        titre={TC.verificationTitre}
        titreCentre
        bas={
          // Comme la toile (.lien) : rien ne change au survol.
          // Un compte né d'un fournisseur n'a pas d'adresse à changer : le geste efface ce compte, il garde son nom.
          <button type="button" disabled={envoi} className={`${LIEN} ${CONTOUR} hover:no-underline! disabled:cursor-default`} onClick={() => void changerDAdresse()}>
            {compte ? TC.changerDeCompte : TC.changerAdresse}
          </button>
        }
      >
        <form onSubmit={creer} className="flex flex-col gap-5">
          <p className="m-0 text-center text-[15px] leading-6 text-muted-ink">
            {TC.codeEnvoyeA} <b className="font-medium break-all text-ink">{courriel}</b>
          </p>
          <div className="flex flex-col gap-2">
            <Label htmlFor="code-courriel" className="sr-only">{TC.codeCourrielTitre}</Label>
            <Input id="code-courriel" required autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} className={CODE_TOILE} />
          </div>
          <Erreur texte={erreur} />
          <Actions
            lien={
              <button type="button" disabled={envoi} className={`${LIEN} ${CONTOUR} hover:no-underline!`} onClick={() => void demanderCode()}>
                {TC.renvoyer}
              </button>
            }
          >
            <Button type="submit" disabled={envoi} aria-live="polite" className={`${BOUTON} ${CONTOUR_BOUTON} border-0!`}>{creation ? TC.creation : TC.creer}</Button>
          </Actions>
        </form>
      </EntreeClone>
    );

  // Le premier temps, aux mesures de la toile (O4-Creation, T-Creation) : le titre au milieu, les étiquettes et les champs de
  // la connexion (15 px, sans liseré), l'œil du mot de passe, et le bleu de « Continuer » sur ses 36 px. La longueur du mot de
  // passe n'est plus vérifiée par le navigateur (minLength) : sa bulle, dans la langue du navigateur, passait avant la phrase de
  // la toile (O4-Etats), que `suite` dit. Un champ vide ou une adresse mal formée gardent la bulle (la toile n'a pas ces états).
  if (etape === "identifiants")
    return (
      <EntreeClone
        scene="creation"
        titre={TC.titre}
        titreCentre
        serre
        bas={
          <>
            {TC.dejaUnCompte}{" "}
            {/* Comme la toile (.lien) : rien ne change au survol. */}
            <a href="/connexion" className={`font-medium text-ink no-underline ${CONTOUR}`}>{TC.seConnecter}</a>
          </>
        }
      >
        {fournisseurs.length > 0 && (
          <>
            <BoutonsFournisseurs fournisseurs={fournisseurs} retour="/clone/inscription" />
            <Ou />
          </>
        )}
        <form onSubmit={suite} className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-2">
            <Label htmlFor="courriel" className={ETIQUETTE_TOILE}>{TC.courriel}</Label>
            <Input id="courriel" type="email" required autoComplete="email" value={courriel} onChange={(e) => setCourriel(e.target.value)} className={CHAMP_15} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="mot-de-passe" className={ETIQUETTE_TOILE}>{TC.motDePasse}</Label>
            <ChampMotDePasse
              id="mot-de-passe"
              required
              autoComplete="new-password"
              placeholder={TC.huitCaracteres}
              value={motDePasse}
              onChange={(e) => setMotDePasse(e.target.value)}
              className={CHAMP_15}
            />
          </div>
          <Erreur texte={erreur} lien={erreur === T.compteSuspendu && contact ? { mot: T.leSupport, href: `mailto:${contact}` } : null} />
          <Actions>
            <Button type="submit" className={`${BOUTON} ${CONTOUR_BOUTON} border-0!`}>{TC.continuer}</Button>
          </Actions>
        </form>
      </EntreeClone>
    );

  return (
    <EntreeClone scene="presque" titre={TC.presqueFini} titreCentre serre>
      <form onSubmit={valider} className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-2">
          <Label htmlFor="prenom" className={ETIQUETTE}>{TC.prenom}</Label>
          <Input id="prenom" required maxLength={40} autoComplete="given-name" value={prenom} onChange={(e) => setPrenom(e.target.value)} className={CHAMP} />
        </div>
        <div className="flex flex-col gap-2">
          <span id="etiquette-pays" className={ETIQUETTE}>{TC.pays}</span>
          <ChoixPays pays={pays} choix={choix} onChoix={setChoix} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="parrain" className={ETIQUETTE}>{TC.codeParrainage}</Label>
          <Input
            id="parrain"
            maxLength={LONGUEUR_CODE}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={parrain}
            onChange={(e) => setParrain(normaliserCode(e.target.value))}
            className={CHAMP + " tracking-[0.12em]"}
          />
        </div>
        <div className="mt-1 flex flex-col gap-3">
          <Case id="conditions" coche={conditions} onChange={setConditions} occupe={envoi}>
            {TC.accordConditions.avant}
            <LienLegal href={LIENS_LEGAUX.conditions}>{TC.accordConditions.lien}</LienLegal>
          </Case>
          <Case id="confidentialite" coche={confidentialite} onChange={setConfidentialite} occupe={envoi}>
            {TC.accordConfidentialite.avant}
            <LienLegal href={LIENS_LEGAUX.confidentialite}>{TC.accordConfidentialite.lien}</LienLegal>
          </Case>
        </div>
        <Erreur texte={erreur} />
        <Actions>
          {/* Éteint, et non désactivé (toile, .btn.off) : atteignable au clavier, son clic ne fait rien, ni Entrée dans un champ. */}
          <Button
            type="submit"
            disabled={envoi}
            aria-disabled={!pret}
            onClick={(e) => {
              if (!pret) e.preventDefault();
            }}
            className={pret ? BOUTON : BOUTON_ETEINT}
          >
            {avecCode ? TC.continuer : TC.creer}
          </Button>
        </Actions>
      </form>
    </EntreeClone>
  );
}
