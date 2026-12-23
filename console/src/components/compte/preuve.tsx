"use client";

import { useEffect, useRef, useState } from "react";
import { FENETRE, RANGEE_BAS, TITRE, useStyleDossiers } from "@/components/admin/gestes-dossier";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { TS } from "@/lib/admin/textes-securite";
import { authClient } from "@/lib/auth-client";
import { codeSecours, EVENEMENT_SESSION_EXPIREE, type Facteurs, masquerAdresse, methodesDe } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { cn } from "@/lib/utils";
import { useHabitsCompte } from "./habits";

// La preuve d'identité (décision de Thomas du 26.11.2026, docs/clone-agent/05 ; la fenêtre de la toile, « Confirmez votre
// identité »), dans une session déjà ouverte. D'abord le choix d'une méthode, en lignes : la clé d'accès, l'application
// d'authentification, un code de secours (jamais au plancher : `secours` à false, la ligne n'y est pas). L'application seule
// mène droit à son code. Puis le code, « Code reçu », avec « Autre méthode » à gauche quand il y en a une autre, « Annuler »
// et « Valider » à droite ; un mauvais code fait trembler le champ, sans phrase (dite aux lecteurs d'écran ; le mouvement
// réduit, la secousse s'efface et le trait rouge reste, comme la toile) ; une panne se dit en clair, comme une session
// fermée. Better Auth marque alors la session (lib/auth.ts) : la clé ou le code de l'application la marquent forte (le
// plancher du clone), un code de secours seulement prouvée. Un compte de clone sans clé ni application (`parCourriel`)
// reçoit un code à son courriel dès l'ouverture (api/clone/preuve, docs/clone-agent/24), l'adresse masquée, et peut le
// renvoyer : au plancher aussi, sa seule preuve (décision de Julien du 29.11.2026, Q6 de l'audit ; lib/clone-session.ts,
// preuvePlancher). La route garde le compte de ses essais : un code qui vaut encore n'est pas renvoyé à l'ouverture, un
// code mort est remplacé. Cinq mauvais codes d'affilée ferment la session, par l'application comme par courriel. Chaque
// ouverture repart de zéro. `fait` suit une preuve réussie (refaire le geste, relire la page).

/**
 * Dans l'admin, l'habit des fenêtres de la coquille Dossiers (la toile, .fen) : ses couleurs n'existent que sous .dossiers.
 * Chaque fenêtre défile en hauteur seulement : l'étape qui glisse depuis la droite n'y fait pas naître de barre.
 */
const TOILE = {
  fenetrePreuve: `${FENETRE} flex flex-col gap-3 overflow-x-hidden`,
  titreFenetre: TITRE,
  sous: "m-0 -mt-1.5 mb-0.5 min-h-5 text-[14px] leading-5 text-muted-ink [overflow-wrap:anywhere]",
  etiquette: "text-[13px] font-semibold text-muted-ink",
  champCode: "h-[58px] w-full rounded-xl bg-champ pl-[0.5em] text-center text-[26px] leading-none font-medium tracking-[0.5em] text-ink outline-none aria-invalid:shadow-[inset_0_0_0_var(--fin)_var(--color-rouge)]",
  // La ligne qui attend la clé (aria-busy) garde le fond du survol.
  methode:
    "flex min-h-[68px] w-full items-center gap-3.5 rounded-[18px] bg-champ px-3.5 py-3 text-left text-ink transition-[background-color,scale] duration-200 hover:bg-champ-survol active:scale-[0.985] aria-busy:cursor-default aria-busy:bg-champ-survol",
  methodeSous: "min-h-[18px] text-[13px] leading-[18px] font-normal text-muted-ink [overflow-wrap:anywhere]",
  chevron: "text-faint",
  autre: "mr-auto h-9 px-0.5 text-[14px] font-[500] whitespace-nowrap text-muted-ink hover:text-ink",
  /** Le bouton plein : le bleu de la toile, jamais le rouge d'avant (règle de Julien du 29.11.2026) ; aux mesures communes. */
  bouton: "flex h-9 flex-none items-center justify-center rounded-full bg-bleu px-3 text-[14px] font-[500] text-on-bleu hover:bg-[color-mix(in_srgb,var(--bleu)_86%,#000)]",
  bouton2: "flex h-9 flex-none items-center justify-center rounded-full bg-champ-5 px-3 text-[14px] font-[500] text-ink hover:bg-trait-plein",
  bas: RANGEE_BAS,
  erreur: "m-0 text-[14px] leading-5 text-rouge",
};
type Habit = typeof TOILE;

/**
 * Ailleurs (l'espace client, la première sécurité d'un clone) : les couleurs qui existent partout (:root comme .entree-clone),
 * sur le fond de la fenêtre de Dialog ; le rouge de la marque, que chaque espace redit (globals.css, .text-marque). Le
 * logiciel du clone donne le sien (components/clone/styles.ts, HABITS_COMPTE).
 */
const ANCIEN: Habit = {
  ...TOILE,
  fenetrePreuve: "flex max-h-[calc(100dvh-2rem)] flex-col gap-3 overflow-x-hidden overflow-y-auto rounded-[24px] p-6 text-[15px] leading-6 shadow-doux sm:max-w-[400px]",
  champCode: "h-[58px] w-full rounded-xl bg-hover pl-[0.5em] text-center text-[26px] leading-none font-medium tracking-[0.5em] text-ink outline-none aria-invalid:shadow-[inset_0_0_0_var(--fin)_var(--rouge,var(--accent))]",
  methode:
    "flex min-h-[68px] w-full items-center gap-3.5 rounded-[18px] bg-hover px-3.5 py-3 text-left text-ink transition-[background-color,scale] duration-200 hover:bg-line active:scale-[0.985] aria-busy:cursor-default aria-busy:bg-line",
  bouton2: "flex h-9 flex-none items-center justify-center rounded-full bg-hover px-3 text-[14px] font-[500] text-ink hover:bg-line",
  erreur: "m-0 text-[14px] leading-5 text-marque",
};

/** Un bouton qui attend son geste : grisé, et le focus y reste (aria-disabled, jamais disabled). */
const OCCUPE = "aria-disabled:cursor-default aria-disabled:bg-eteint-fond aria-disabled:text-eteint-texte";
/** Un lien qui attend son geste : le texte éteint, sans fond. */
const OCCUPE_LIEN = "aria-disabled:cursor-default aria-disabled:text-eteint-texte";

export type EtapePreuve = "choix" | "cle" | "appli" | "secours" | "mail" | "aucun";
type Etape = EtapePreuve;
/** Le code par courriel parti : à quelle adresse (la porte la dit), et s'il en remplaçait un autre. */
type Envoi = { courriel: string; renvoye: boolean };

export function FenetrePreuve({ facteurs, ouvert, fermer, fait, sansFacteur = TS.sansFacteur, secours = true, parCourriel = false, route = "/api/clone/preuve", sous }: {
  facteurs: Facteurs;
  ouvert: boolean;
  fermer: () => void;
  fait: () => void | Promise<void>;
  /** Ce qui se dit à un compte sans clé ni code. */
  sansFacteur?: React.ReactNode;
  /** Un code de secours vaut-il ici ? Pas au plancher : il ne pose jamais l'authentification forte. */
  secours?: boolean;
  /** Un compte sans clé ni application : un code reçu à son courriel. */
  parCourriel?: boolean;
  /** La route du code par courriel : celle du clone, ou celle de l'équipe (/api/admin/compte/preuve), au même contrat. */
  route?: string;
  /** Ce que la preuve permet (le nom de l'action), sous le titre du choix. */
  sous?: string;
}) {
  // L'habit de la coquille de l'admin, celui que donne le logiciel du clone, ou celui d'ailleurs (comme useDemande).
  const ancien = useHabitsCompte(ANCIEN);
  const h: Habit = useStyleDossiers() ? TOILE : ancien;
  // La clé ou une vérification en route : la fenêtre ne se ferme pas sous elles (un envoi, si : il finit seul).
  const [occupe, setOccupe] = useState(false);
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && !occupe && fermer()}>
      <DialogContent className={h.fenetrePreuve} showCloseButton={false}>
        {/* Monté à chaque ouverture (Base UI démonte le contenu fermé) : le choix, le code, l'erreur repartent de zéro. */}
        <Corps
          h={h}
          facteurs={facteurs}
          secoursPermis={secours}
          parCourriel={parCourriel}
          route={route}
          sansFacteur={sansFacteur}
          sous={sous}
          occupe={occupe}
          setOccupe={setOccupe}
          fermer={fermer}
          reussie={async () => {
            fermer();
            await fait();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/**
 * La preuve, sans son habit : les méthodes du compte, l'étape, le code saisi, les appels et leurs refus. La fenêtre (Corps)
 * et la carte de l'étape de sécurité (app/clone/securite/premiere/identite.tsx) dessinent la même. `premiere` : l'étape de
 * départ, quand chaque étape a son adresse ; `secousse` à false : le champ ne tremble pas (l'écran dit la phrase).
 */
export function usePreuve({ facteurs, secoursPermis, parCourriel, route = "/api/clone/preuve", occupe, setOccupe, reussie, premiere, secousse = true }: {
  facteurs: Facteurs;
  secoursPermis: boolean;
  parCourriel: boolean;
  route?: string;
  occupe: boolean;
  setOccupe: (o: boolean) => void;
  reussie: () => Promise<void>;
  premiere?: Etape;
  secousse?: boolean;
}) {
  const methodes: Etape[] = methodesDe(facteurs, secoursPermis);
  const depart: Etape = premiere ?? (methodes.length === 0 ? (parCourriel ? "mail" : "aucun") : methodes.length === 1 && methodes[0] === "appli" ? "appli" : "choix");
  const [etape, setEtape] = useState<Etape>(depart);
  // Une étape atteinte par un geste glisse depuis la droite (la toile) ; la première non.
  const [bouge, setBouge] = useState(false);
  const [code, setCode] = useState("");
  // Un mauvais code : le champ tremble, sans phrase ; la raison reste dite aux lecteurs d'écran.
  const [raison, setRaison] = useState<string | null>(null);
  // Une panne (la clé qui ne répond pas, un envoi refusé, le réseau), une session fermée : dites en clair.
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState<Envoi | null>(null);
  const [envoiEnRoute, setEnvoiEnRoute] = useState(false);
  const champ = useRef<HTMLInputElement>(null);
  const liste = useRef<HTMLDivElement>(null);
  const retourAuChoix = useRef(false);

  // Revenu au choix (« Autre méthode », une clé refusée) : le clavier reprend à la première ligne.
  useEffect(() => {
    if (etape !== "choix" || !retourAuChoix.current) return;
    retourAuChoix.current = false;
    liste.current?.querySelector<HTMLElement>("button")?.focus();
  }, [etape]);

  /** Le champ tremble (la toile) et garde le mauvais code, sélectionné : rien ne se remonte, le clavier du téléphone reste. */
  function secouer() {
    const el = champ.current;
    if (!el) return;
    el.focus();
    el.select();
    if (!secousse || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    el.animate(
      [{ transform: "none" }, { transform: "translateX(-7px)" }, { transform: "translateX(7px)" }, { transform: "translateX(-7px)" }, { transform: "translateX(7px)" }, { transform: "none" }],
      { duration: 420, easing: "ease" },
    );
  }

  /** Un mauvais code : la secousse, et sa raison pour les lecteurs d'écran ; un champ vide tremble sans rien dire. */
  function rate(texte: string | null = TS.erreurCode) {
    setRaison(texte);
    secouer();
  }

  /**
   * La session fermée (expirée, ou close après cinq mauvais codes) : le logiciel du clone l'annonce par-dessus (SessionExpiree,
   * qui le prend à son compte) ; ailleurs, la fenêtre la dit.
   */
  function fermee() {
    if (window.dispatchEvent(new Event(EVENEMENT_SESSION_EXPIREE, { cancelable: true }))) setErreur(TC.sessionExpiree);
  }

  function aller(e: Etape) {
    setBouge(true);
    setEtape(e);
    setCode("");
    setRaison(null);
    setErreur(null);
  }

  /** « Autre méthode » : le choix, le clavier à sa première ligne. */
  function revenirAuChoix() {
    retourAuChoix.current = true;
    aller("choix");
  }

  /**
   * Le code par courriel. À l'ouverture, la route garde celui qui vaut encore, sans rien renvoyer ; « Renvoyer le code », ou
   * un code mort (expiré, ou déjà donné ailleurs), en demandent un neuf, qui remplace l'autre. Parti, le champ repart vide
   * et sans trait rouge ; la ligne sous le titre dit le nouvel envoi.
   */
  async function envoyerCode(motif: "ouverture" | "renvoi" | "mort") {
    if (envoiEnRoute) return;
    setErreur(null);
    if (motif === "renvoi") setRaison(null);
    setEnvoiEnRoute(true);
    try {
      const r = await fetch(route, {
        method: "POST",
        headers: { "content-type": "application/json", ...enteteCompte() },
        body: JSON.stringify({ geste: "envoyer", ...(motif === "ouverture" ? {} : { renvoyer: true }) }),
        signal: AbortSignal.timeout(20_000),
      });
      const c = (await r.json().catch(() => ({}))) as { courriel?: unknown; erreur?: string };
      if (r.status === 401) return fermee();
      if (!r.ok || typeof c.courriel !== "string") return setErreur(c.erreur ?? TC.erreurGenerale);
      setEnvoi({ courriel: c.courriel, renvoye: motif !== "ouverture" });
      setCode("");
      setRaison(null);
      champ.current?.focus();
    } catch {
      setErreur(TC.erreurGenerale);
    } finally {
      setEnvoiEnRoute(false);
    }
  }

  // Un compte sans clé ni application : le code part dès l'ouverture (ou la route garde celui qui vaut encore).
  useEffect(() => {
    if (depart !== "mail") return;
    // Hors du rendu, une fois : une ouverture montée deux fois n'envoie qu'un code.
    const t = setTimeout(() => void envoyerCode("ouverture"), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function avecCle() {
    if (occupe) return;
    setErreur(null);
    setBouge(false);
    setEtape("cle");
    setOccupe(true);
    let ok = false;
    try {
      const { error } = await authClient.signIn.passkey();
      ok = !error;
    } catch {
      ok = false;
    } finally {
      setOccupe(false);
    }
    if (!ok) {
      retourAuChoix.current = true;
      setEtape("choix");
      return setErreur(TS.erreurCle);
    }
    await reussie();
  }

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    // La fenêtre vit dans un portail : sa soumission ne remonte jamais à un formulaire de la page.
    e.stopPropagation();
    if (occupe) return;
    const v = etape === "secours" ? codeSecours(code) : code.replace(/\s/g, "");
    setRaison(null);
    if (!v) return rate(null);
    setErreur(null);
    setOccupe(true);
    let issue: "bon" | "faux" | "mort" | "fermee" | "trop" | "panne" = "panne";
    let texte: string | null = null;
    try {
      if (etape === "mail") {
        const r = await fetch(route, {
          method: "POST",
          headers: { "content-type": "application/json", ...enteteCompte() },
          body: JSON.stringify({ geste: "verifier", code: v }),
          signal: AbortSignal.timeout(20_000),
        });
        const c = r.ok ? {} : ((await r.json().catch(() => ({}))) as { erreur?: string; mort?: boolean });
        texte = c.erreur ?? null;
        issue = r.ok ? "bon" : r.status === 401 ? "fermee" : r.status === 400 ? (c.mort ? "mort" : "faux") : "panne";
      } else {
        const options = { fetchOptions: { signal: AbortSignal.timeout(20_000) } };
        const { error } = etape === "secours" ? await authClient.twoFactor.verifyBackupCode({ code: v, ...options }) : await authClient.twoFactor.verifyTotp({ code: v, ...options });
        // Seuls ces deux codes disent un mauvais code ; sans session (401, faute du cookie de double authentification), la
        // session est fermée ; trop d'essais en peu de temps (429) se disent ; le reste est une panne.
        issue = !error
          ? "bon"
          : error.code === "INVALID_CODE" || error.code === "INVALID_BACKUP_CODE"
            ? "faux"
            : error.status === 401
              ? "fermee"
              : error.status === 429
                ? "trop"
                : "panne";
      }
    } catch {
      issue = "panne";
    } finally {
      setOccupe(false);
    }
    if (issue === "bon") return reussie();
    if (issue === "fermee") return fermee();
    if (issue === "trop") return setErreur(TC.erreurTropDeDemandes);
    if (issue === "faux" || issue === "mort") {
      rate(texte ?? TS.erreurCode);
      // Expiré : un code neuf part (la toile : « Nouveau code envoyé à »).
      if (issue === "mort") return void envoyerCode("mort");
      // Au cinquième mauvais code de l'application ou de secours, Better Auth ferme la session sans que sa réponse le dise
      // (lib/auth.ts) : elle se relit.
      if (etape !== "mail") {
        const { data, error } = await authClient.getSession().catch(() => ({ data: undefined, error: true }));
        if (!error && !data) fermee();
      }
      return;
    }
    setErreur(texte ?? TC.erreurGenerale);
  }

  return { methodes, etape, bouge, code, setCode, raison, setRaison, erreur, envoi, envoiEnRoute, champ, liste, aller, revenirAuChoix, envoyerCode, avecCle, valider };
}

function Corps({ h, sansFacteur, sous, fermer, ...preuve }: {
  h: Habit;
  facteurs: Facteurs;
  secoursPermis: boolean;
  parCourriel: boolean;
  route: string;
  sansFacteur: React.ReactNode;
  sous?: string;
  occupe: boolean;
  setOccupe: (o: boolean) => void;
  fermer: () => void;
  reussie: () => Promise<void>;
}) {
  const { facteurs, occupe } = preuve;
  const { methodes, etape, bouge, code, setCode, raison, setRaison, erreur, envoi, envoiEnRoute, champ, liste, aller, revenirAuChoix, envoyerCode, avecCle, valider } = usePreuve(preuve);
  // Le nom de la clé, sous sa ligne (comme la toile), quand le compte n'en a qu'une : avec plusieurs, il tromperait.
  const [nomCle, setNomCle] = useState<string | null>(null);

  useEffect(() => {
    if (!facteurs.cle) return;
    let vivant = true;
    void authClient.passkey
      .listUserPasskeys()
      .then(({ data }) => vivant && setNomCle(data?.length === 1 ? (data[0].name ?? null) : null))
      .catch(() => undefined);
    return () => {
      vivant = false;
    };
  }, [facteurs.cle]);

  const sousEtape =
    etape === "appli"
      ? TS.sousAppli
      : etape === "secours"
        ? TS.codeSecoursChamp
        : etape === "mail"
          ? envoi
            ? `${envoi.renvoye ? TC.nouveauCodeEnvoyeA : TC.codeEnvoyeA} ${masquerAdresse(envoi.courriel)}`
            : ""
          : (sous ?? null);
  const aCode = etape === "appli" || etape === "secours" || etape === "mail";
  const autres = methodes.length > 1 && (etape === "appli" || etape === "secours");

  return (
    <form onSubmit={valider} className="flex flex-col gap-3">
      <DialogTitle className={h.titreFenetre}>{TS.preuveTitre}</DialogTitle>
      <div key={etape} className={`flex flex-col gap-3 ${bouge ? "etape-preuve" : ""}`}>
        {/* La ligne sous le titre : réservée pendant l'envoi du code (l'écran ne grandit pas), et annoncée quand il part. */}
        {sousEtape !== null && (
          <p className={h.sous} role={etape === "mail" ? "status" : undefined}>
            {sousEtape}
          </p>
        )}
        {(etape === "choix" || etape === "cle") && (
          <div ref={liste} className="mt-1 flex flex-col gap-2">
            {facteurs.cle && <Methode h={h} genre="cle" titre={TS.cleSansNom} sousTitre={nomCle ?? ""} attente={etape === "cle"} agir={() => void avecCle()} />}
            {facteurs.code && <Methode h={h} genre="appli" titre={TS.methodeAppli} sousTitre={TS.code} agir={() => !occupe && aller("appli")} />}
            {methodes.includes("secours") && <Methode h={h} genre="secours" titre={TS.codeSecoursChamp} sousTitre={TS.methodeSecoursSous} agir={() => !occupe && aller("secours")} />}
          </div>
        )}
        {etape === "aucun" && <p className="m-0 text-[14px] text-muted-ink">{sansFacteur}</p>}
        {aCode && (
          <div className="flex flex-col gap-3">
            {/* Le code de secours se nomme déjà sous le titre (la toile) : l'étiquette ne le redit qu'aux lecteurs d'écran. */}
            <label htmlFor="preuve-code" className={etape === "secours" ? "sr-only" : h.etiquette}>
              {etape === "secours" ? TS.codeSecoursChamp : TS.codeRecu}
            </label>
            <input
              ref={champ}
              id="preuve-code"
              autoFocus
              autoComplete={etape === "secours" ? "off" : "one-time-code"}
              // Un code de secours distingue majuscules et minuscules : ni majuscule ni correction du téléphone.
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              inputMode={etape === "secours" ? "text" : "numeric"}
              maxLength={etape === "secours" ? 20 : 9}
              value={code}
              aria-invalid={!!raison}
              onChange={(e) => {
                setCode(e.target.value);
                setRaison(null);
              }}
              // leading-none redit : cn retire une hauteur de ligne suivie d'une taille de texte.
              className={cn(h.champCode, etape === "secours" && "pl-[0.16em] text-[22px] leading-none tracking-[0.16em]")}
            />
            <span role="alert" className="sr-only">
              {raison}
            </span>
          </div>
        )}
        {erreur && (
          <p role="alert" className={h.erreur}>
            {erreur}
          </p>
        )}
      </div>
      <div className={`${h.bas} mt-1.5`}>
        {autres && (
          <button
            type="button"
            className={h.autre}
            onClick={() => !occupe && revenirAuChoix()}
          >
            {TS.autreMethode}
          </button>
        )}
        {etape === "mail" && (
          <button type="button" className={`${h.autre} ${OCCUPE_LIEN}`} aria-disabled={envoiEnRoute || occupe} onClick={() => !occupe && void envoyerCode("renvoi")}>
            {TC.renvoyer}
          </button>
        )}
        <button type="button" className={`${h.bouton2} ${OCCUPE}`} aria-disabled={occupe} onClick={() => !occupe && fermer()}>
          {TS.annuler}
        </button>
        {aCode && (
          <button type="submit" className={`${h.bouton} ${OCCUPE}`} aria-disabled={occupe}>
            {TC.valider}
          </button>
        )}
      </div>
    </form>
  );
}

/** Une méthode, en ligne (la toile, .c-meth) : son icône en couleur, son nom, ce qu'elle demande, puis le chevron. */
function Methode({ h, genre, titre, sousTitre, attente = false, agir }: { h: Habit; genre: "cle" | "appli" | "secours"; titre: string; sousTitre: string; attente?: boolean; agir: () => void }) {
  return (
    <button type="button" className={h.methode} aria-busy={attente || undefined} onClick={agir}>
      <span className={`grid size-[42px] flex-none place-items-center rounded-[13px] text-white ${FOND[genre]}`}>
        <span className={attente ? "pouls-preuve" : undefined}>
          <IconeMethode genre={genre} />
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col text-[14.5px] leading-5 font-medium">
        {titre}
        <span className={h.methodeSous}>{sousTitre}</span>
      </span>
      {/* Le chevron fin de la toile, vers la droite. */}
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" className={`flex-none ${h.chevron}`}>
        <g transform="translate(8.5 19) rotate(-90)">
          <path d="M14,0,7,7,0,0" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeMiterlimit="10" strokeWidth="2" />
        </g>
      </svg>
    </button>
  );
}

/** Les couleurs des méthodes de la toile : la clé en violet, l'application en vert, le secours en orange. */
const FOND = { cle: "bg-[#8E5CF7]", appli: "bg-[#2FA65A]", secours: "bg-[#E8590C]" } as const;

/** Les icônes Iconly Bulk de la toile : la clé, le bouclier coché, la page des codes. */
function IconeMethode({ genre }: { genre: "cle" | "appli" | "secours" }) {
  if (genre === "cle")
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="block">
        <g transform="translate(2 2)">
          <path d="M14.334,0H5.665C2.276,0,0,2.378,0,5.917v8.167C0,17.622,2.276,20,5.665,20h8.668C17.722,20,20,17.622,20,14.084V5.917C20,2.378,17.723,0,14.334,0" opacity="0.4" />
          <path
            d="M10.78,5.2a.743.743,0,0,1-.751-.751V3.35H8.7v1.1A.751.751,0,0,1,7.95,5.2.742.742,0,0,1,7.2,4.45V3.35H5.08A2.567,2.567,0,0,1,2.61,5.2a2.6,2.6,0,1,1,0-5.2A2.566,2.566,0,0,1,5.08,1.85h5.7a.751.751,0,0,1,.75.75V4.45A.751.751,0,0,1,10.78,5.2ZM2.61,1.5a1.1,1.1,0,1,0,1.1,1.1A1.106,1.106,0,0,0,2.61,1.5Z"
            transform="translate(4.234 7.399)"
          />
        </g>
      </svg>
    );
  if (genre === "appli")
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="block">
        <g transform="translate(3.5 2)">
          <path
            d="M8.586,20a.782.782,0,0,1-.359-.086l-3.6-1.864a8.453,8.453,0,0,1-2.445-1.816A8.243,8.243,0,0,1,.042,10.76L0,4.124A1.813,1.813,0,0,1,1.228,2.412L7.841.107A1.882,1.882,0,0,1,9.071.1l6.637,2.227a1.809,1.809,0,0,1,1.249,1.7L17,10.663a8.243,8.243,0,0,1-2.066,5.5A8.423,8.423,0,0,1,12.513,18L8.944,19.909A.764.764,0,0,1,8.586,20"
            opacity="0.4"
          />
          <path
            d="M2.676,5.315A.764.764,0,0,1,2.141,5.1L.224,3.26A.722.722,0,0,1,.218,2.22a.77.77,0,0,1,1.068-.007L2.665,3.539,6.033.219A.77.77,0,0,1,7.1.212a.721.721,0,0,1,.007,1.039L3.209,5.1a.76.76,0,0,1-.533.219"
            transform="translate(5.143 7.006)"
          />
        </g>
      </svg>
    );
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="block">
      <g transform="translate(3 2)">
        <path d="M13.191,0H4.81C1.77,0,0,1.78,0,4.83V15.16C0,18.26,1.77,20,4.81,20h8.381C16.28,20,18,18.26,18,15.16V4.83C18,1.78,16.28,0,13.191,0" opacity="0.4" />
        <path
          d="M.12,10.3a.8.8,0,0,1,0-.84A.785.785,0,0,1,.87,9.09H8.71a.79.79,0,0,1,0,1.57H.87a.732.732,0,0,1-.1.007A.783.783,0,0,1,.12,10.3ZM.87,6.09a.781.781,0,0,1,0-1.562H8.71a.781.781,0,0,1,0,1.562Zm0-4.521A.78.78,0,1,1,.87.01V0H3.859a.785.785,0,0,1,0,1.57Z"
          transform="translate(4.21 4.65)"
        />
      </g>
    </svg>
  );
}
