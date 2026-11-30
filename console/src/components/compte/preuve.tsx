"use client";

import { useEffect, useRef, useState } from "react";
import { FENETRE, RANGEE_BAS, TITRE } from "@/components/admin/gestes-dossier";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { TS } from "@/lib/admin/textes-securite";
import { authClient } from "@/lib/auth-client";
import { type Facteurs, masquerAdresse } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { useHabitsCompte } from "./habits";

// La preuve d'identité (décision de Thomas du 26.11.2026, docs/clone-agent/05 ; la fenêtre de la toile, « Confirmez votre
// identité »), dans une session déjà ouverte. D'abord le choix d'une méthode, en lignes : la clé d'accès, l'application
// d'authentification, un code de secours (jamais au plancher : `secours` à false, la ligne n'y est pas). L'application seule
// mène droit à son code. Puis le code, « Code reçu », avec « Autre méthode » à gauche quand il y en a une autre, « Annuler »
// et « Valider » à droite ; un mauvais code fait trembler le champ, sans phrase (dite aux lecteurs d'écran) ; une panne se
// dit en clair. Better Auth marque alors la session (lib/auth.ts) : la clé ou le code de l'application la marquent forte (le
// plancher du clone), un code de secours seulement prouvée. Un compte de clone sans clé ni application (`parCourriel`)
// reçoit un code à son courriel dès l'ouverture (api/clone/preuve, docs/clone-agent/24), l'adresse masquée, et peut le
// renvoyer : au plancher aussi, sa seule preuve (décision de Julien du 29.11.2026, Q6 de l'audit ; lib/clone-session.ts,
// preuvePlancher). Chaque ouverture repart de zéro ; un code encore valable n'est jamais renvoyé seul, quelle que soit la
// fenêtre qui s'ouvre. `fait` suit une preuve réussie (refaire le geste, relire la page).

/** L'habit de l'admin (les fenêtres de la coquille Dossiers) ; le logiciel du clone donne le sien (components/clone/styles.ts). */
const CONSOLE = {
  fenetrePreuve: `${FENETRE} flex flex-col gap-3`,
  titreFenetre: TITRE,
  sous: "m-0 -mt-1.5 mb-0.5 min-h-5 text-[14px] leading-5 text-muted-ink [overflow-wrap:anywhere]",
  etiquette: "text-[13px] font-semibold text-muted-ink",
  champCode: "h-[58px] w-full rounded-xl bg-champ pl-[0.5em] text-center text-[26px] leading-none font-medium tracking-[0.5em] text-ink outline-none aria-invalid:shadow-[inset_0_0_0_var(--fin)_var(--color-rouge)]",
  methode: "flex min-h-[68px] w-full items-center gap-3.5 rounded-[18px] bg-champ px-3.5 py-3 text-left text-ink transition-[background-color,transform] duration-200 hover:bg-champ-survol active:scale-[0.985]",
  methodeAttente: "bg-champ-survol cursor-default",
  methodeSous: "min-h-[18px] text-[13px] leading-[18px] font-normal text-muted-ink [overflow-wrap:anywhere]",
  chevron: "text-faint",
  autre: "mr-auto h-9 px-0.5 text-[14px] font-[500] whitespace-nowrap text-muted-ink hover:text-ink",
  /** Le bouton plein : le bleu de la toile, jamais le rouge d'avant (règle de Julien du 29.11.2026) ; aux mesures communes. */
  bouton: "flex h-9 flex-none items-center justify-center rounded-full bg-bleu px-3 text-[14px] font-[500] text-on-bleu hover:bg-[color-mix(in_srgb,var(--bleu)_86%,#000)]",
  bouton2: "flex h-9 flex-none items-center justify-center rounded-full bg-champ-5 px-3 text-[14px] font-[500] text-ink hover:bg-trait-plein",
  bas: RANGEE_BAS,
  erreur: "m-0 text-[14px] leading-5 text-rouge",
};

/** Un bouton qui attend son geste : grisé, et le focus y reste (aria-disabled, jamais disabled). */
const OCCUPE = "aria-disabled:cursor-default aria-disabled:opacity-60";

type Etape = "choix" | "cle" | "appli" | "secours" | "mail" | "aucun";
/** Le dernier code envoyé au courriel : où, quand, et s'il en remplaçait un autre. Il vaut 10 minutes, une seule fois. */
type Envoi = { courriel: string; le: number; renvoye: boolean };
const CODE_MS = 10 * 60_000;
/** Les essais d'un code par courriel : au-delà, il ne vaut plus (lib/clone-code.ts). */
const ESSAIS_CODE = 5;

/**
 * Le dernier code envoyé, partagé par toutes les fenêtres de la page : la porte n'en garde qu'un par compte, et un envoi de
 * plus annulerait le précédent et userait la limite des envois. Oublié une fois consommé ou mort.
 */
let dernierEnvoi: Envoi | null = null;
const valable = (e: Envoi | null): e is Envoi => !!e && Date.now() - e.le < CODE_MS;

export function FenetrePreuve({ facteurs, ouvert, fermer, fait, sansFacteur = TS.sansFacteur, secours = true, parCourriel = false, sous }: {
  facteurs: Facteurs;
  ouvert: boolean;
  fermer: () => void;
  fait: () => void | Promise<void>;
  /** Ce qui se dit à un compte sans clé ni code. */
  sansFacteur?: React.ReactNode;
  /** Un code de secours vaut-il ici ? Pas au plancher : il ne pose jamais l'authentification forte. */
  secours?: boolean;
  /** Un compte de clone sans clé ni application : un code reçu à son courriel. */
  parCourriel?: boolean;
  /** Ce que la preuve permet (le nom de l'action), sous le titre du choix. */
  sous?: string;
}) {
  const h = useHabitsCompte(CONSOLE);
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

function Corps({ h, facteurs, secoursPermis, parCourriel, sansFacteur, sous, occupe, setOccupe, fermer, reussie }: {
  h: typeof CONSOLE;
  facteurs: Facteurs;
  secoursPermis: boolean;
  parCourriel: boolean;
  sansFacteur: React.ReactNode;
  sous?: string;
  occupe: boolean;
  setOccupe: (o: boolean) => void;
  fermer: () => void;
  reussie: () => Promise<void>;
}) {
  const methodes: Etape[] = [...(facteurs.cle ? (["cle"] as const) : []), ...(facteurs.code ? (["appli"] as const) : []), ...(facteurs.code && secoursPermis ? (["secours"] as const) : [])];
  const depart: Etape = methodes.length === 0 ? (parCourriel ? "mail" : "aucun") : methodes.length === 1 && methodes[0] === "appli" ? "appli" : "choix";
  const [etape, setEtape] = useState<Etape>(depart);
  // Une étape atteinte par un geste glisse depuis la droite (la toile) ; la première non.
  const [bouge, setBouge] = useState(false);
  const [code, setCode] = useState("");
  // Un mauvais code : le champ tremble, sans phrase ; la raison reste dite aux lecteurs d'écran.
  const [raison, setRaison] = useState<string | null>(null);
  // Une panne (la clé qui ne répond pas, un envoi refusé, le réseau) : dite en clair.
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState<Envoi | null>(() => (valable(dernierEnvoi) ? dernierEnvoi : null));
  const [envoiEnRoute, setEnvoiEnRoute] = useState(false);
  const essais = useRef(0);
  // Le nom de la clé, sous sa ligne (comme la toile), quand le compte n'en a qu'une : avec plusieurs, il tromperait.
  const [nomCle, setNomCle] = useState<string | null>(null);
  const champ = useRef<HTMLInputElement>(null);
  const liste = useRef<HTMLDivElement>(null);
  const retourAuChoix = useRef(false);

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

  // Revenu au choix par « Autre méthode » : le clavier reprend à la première ligne.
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
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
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

  function aller(e: Etape) {
    setBouge(true);
    setEtape(e);
    setCode("");
    setRaison(null);
    setErreur(null);
  }

  async function envoyerCode() {
    if (envoiEnRoute) return;
    const renvoi = envoi !== null;
    setErreur(null);
    setRaison(null);
    setEnvoiEnRoute(true);
    try {
      const r = await fetch("/api/clone/preuve", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ geste: "envoyer" }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!r.ok) return setErreur(((await r.json().catch(() => ({}))) as { erreur?: string }).erreur ?? TC.erreurGenerale);
      const e = { courriel: ((await r.json()) as { courriel: string }).courriel, le: Date.now(), renvoye: renvoi };
      dernierEnvoi = e;
      essais.current = 0;
      setEnvoi(e);
      setCode("");
      champ.current?.focus();
    } catch {
      setErreur(TC.erreurGenerale);
    } finally {
      setEnvoiEnRoute(false);
    }
  }

  // Un compte sans clé ni application : le code part dès l'ouverture, sauf s'il en a reçu un encore valable.
  useEffect(() => {
    if (depart !== "mail" || valable(dernierEnvoi)) return;
    // Hors du rendu, une fois : une ouverture montée deux fois n'envoie qu'un code.
    const t = setTimeout(() => void envoyerCode(), 0);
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
    const v = code.replace(/\s/g, "");
    setRaison(null);
    if (!v) return rate(null);
    setErreur(null);
    setOccupe(true);
    let issue: "bon" | "faux" | "panne" = "panne";
    let texte: string | null = null;
    try {
      if (etape === "mail") {
        const r = await fetch("/api/clone/preuve", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ geste: "verifier", code: v }),
          signal: AbortSignal.timeout(20_000),
        });
        texte = r.ok ? null : (((await r.json().catch(() => ({}))) as { erreur?: string }).erreur ?? TC.erreurGenerale);
        issue = r.ok ? "bon" : r.status === 400 ? "faux" : "panne";
      } else {
        const { error } = etape === "secours" ? await authClient.twoFactor.verifyBackupCode({ code: code.trim() }) : await authClient.twoFactor.verifyTotp({ code: v });
        issue = !error ? "bon" : /INVALID/.test(error.code ?? "") ? "faux" : "panne";
      }
    } catch {
      issue = "panne";
    } finally {
      setOccupe(false);
    }
    if (issue === "bon") {
      // Le code par courriel est consommé : la prochaine preuve en demande un neuf.
      if (etape === "mail") dernierEnvoi = null;
      return reussie();
    }
    if (issue === "faux") {
      if (etape === "mail" && ++essais.current >= ESSAIS_CODE) {
        // Mort après ses essais : le prochain envoi n'est plus retenu.
        dernierEnvoi = null;
        setEnvoi(null);
      }
      return rate(texte ?? TS.erreurCode);
    }
    setErreur(texte ?? TC.erreurGenerale);
  }

  const sousEtape =
    etape === "appli"
      ? TS.sousAppli
      : etape === "secours"
        ? TS.codeSecoursChamp
        : etape === "mail"
          ? valable(envoi)
            ? `${envoi.renvoye ? TC.nouveauCodeEnvoyeA : TC.codeEnvoyeA} ${masquerAdresse(envoi.courriel)}`
            : ""
          : (sous ?? null);
  const aCode = etape === "appli" || etape === "secours" || etape === "mail";
  const autres = methodes.length > 1 && (etape === "appli" || etape === "secours");
  const long = etape === "secours";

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
            {facteurs.code && secoursPermis && <Methode h={h} genre="secours" titre={TS.codeSecoursChamp} sousTitre={TS.methodeSecoursSous} agir={() => !occupe && aller("secours")} />}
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
              inputMode={etape === "secours" ? "text" : "numeric"}
              maxLength={etape === "secours" ? 20 : 9}
              value={code}
              aria-invalid={!!raison}
              onChange={(e) => {
                setCode(e.target.value);
                setRaison(null);
              }}
              className={`${h.champCode} ${long ? "pl-[0.16em] text-[22px] tracking-[0.16em]" : ""}`}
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
            onClick={() => {
              if (occupe) return;
              retourAuChoix.current = true;
              aller("choix");
            }}
          >
            {TS.autreMethode}
          </button>
        )}
        {etape === "mail" && (
          <button type="button" className={`${h.autre} ${OCCUPE}`} aria-disabled={envoiEnRoute || occupe} onClick={() => !occupe && void envoyerCode()}>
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
function Methode({ h, genre, titre, sousTitre, attente = false, agir }: { h: typeof CONSOLE; genre: "cle" | "appli" | "secours"; titre: string; sousTitre: string; attente?: boolean; agir: () => void }) {
  return (
    <button type="button" className={`${h.methode} ${attente ? h.methodeAttente : ""}`} aria-busy={attente || undefined} onClick={agir}>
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
