"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { TS } from "@/lib/admin/textes-securite";
import { authClient } from "@/lib/auth-client";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { useHabitsCompte } from "./habits";

// La preuve d'identité (décision de Thomas du 26.11.2026, docs/clone-agent/05 ; la fenêtre de la toile, « Confirmez votre
// identité »), dans une session déjà ouverte. D'abord le choix d'une méthode, en lignes : la clé d'accès, l'application
// d'authentification, un code de secours (jamais au plancher : `secours` à false, la ligne n'y est pas). L'application seule
// mène droit à son code. Puis le code, « Code reçu », avec « Autre méthode » à gauche quand il y en a une autre, « Annuler »
// et « Valider » à droite ; un mauvais code fait trembler le champ, sans phrase. Better Auth marque alors la session
// (lib/auth.ts) : la clé ou le code de l'application la marquent forte (le plancher du clone), un code de secours seulement
// prouvée. Un compte de clone sans clé ni application (`parCourriel`) reçoit un code à son courriel dès l'ouverture
// (api/clone/preuve, docs/clone-agent/24), l'adresse masquée, et peut le renvoyer : au plancher aussi, sa seule preuve
// (décision de Julien du 29.11.2026, Q6 de l'audit ; lib/clone-session.ts, preuvePlancher). Chaque ouverture repart de zéro ;
// un code par courriel encore valable n'est pas renvoyé seul. `fait` suit une preuve réussie (refaire le geste, relire la page).

/** L'habit de la console ; le logiciel du clone donne le sien (habits.tsx, components/clone/styles.ts). */
const CONSOLE = {
  fenetre: "max-w-[400px] rounded-[24px]",
  titreFenetre: "text-[17px] font-bold",
  sous: "m-0 -mt-1 text-[14px] leading-5 text-muted-ink [overflow-wrap:anywhere]",
  etiquette: "text-[13px] font-semibold text-muted-ink",
  champCode: "h-[58px] w-full rounded-xl bg-bg pl-[0.5em] text-center text-[26px] font-medium tracking-[0.5em] text-ink outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--muted-ink)]",
  methode: "flex min-h-[68px] w-full items-center gap-3.5 rounded-[18px] bg-bg px-3.5 py-3 text-left text-ink transition-colors hover:bg-[color-mix(in_srgb,var(--bg)_92%,#000)]",
  methodeSous: "text-[13px] leading-[18px] font-normal text-muted-ink [overflow-wrap:anywhere]",
  autre: "mr-auto h-9 px-0.5 text-[14px] font-semibold text-muted-ink hover:text-ink",
  /** Le bouton plein : le bleu de la toile, jamais le rouge d'avant (règle de Julien du 29.11.2026). */
  bouton: "h-9 rounded-full bg-bleu px-3 text-[14px] font-bold text-on-bleu hover:bg-[color-mix(in_srgb,var(--bleu)_86%,#000)]",
  bouton2: "h-9 rounded-full px-3 text-[14px] font-bold",
  bas: "mt-1.5 flex flex-wrap items-center justify-end gap-2.5",
  erreur: "m-0 text-[13.5px] font-semibold text-c-rouge-texte",
};

type Etape = "choix" | "cle" | "appli" | "secours" | "mail" | "aucun";
/** Le dernier code envoyé au courriel : où, quand, et s'il a été renvoyé. Il vaut 10 minutes. */
type Envoi = { courriel: string; le: number; renvoye: boolean };
const CODE_MS = 10 * 60_000;

/** L'adresse masquée de la toile : la première lettre, des points, la dernière (au-delà de deux), puis le domaine. */
export function masquer(courriel: string): string {
  const i = courriel.indexOf("@");
  if (i < 1) return courriel;
  const nom = courriel.slice(0, i);
  return `${nom.charAt(0)}•••••${nom.length > 2 ? nom.slice(-1) : ""}${courriel.slice(i)}`;
}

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
  // Le geste en route (une clé, un envoi, une vérification) : la fenêtre ne se ferme pas sous lui.
  const [occupe, setOccupe] = useState(false);
  // Gardé d'une ouverture à l'autre : un code par courriel encore valable n'est pas renvoyé seul.
  const [envoi, setEnvoi] = useState<Envoi | null>(null);
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && !occupe && fermer()}>
      <DialogContent className={h.fenetre} showCloseButton={false}>
        {/* Monté à chaque ouverture : le choix, le code, l'erreur repartent de zéro. */}
        <Corps
          h={h}
          facteurs={facteurs}
          secoursPermis={secours}
          parCourriel={parCourriel}
          sansFacteur={sansFacteur}
          sous={sous}
          envoi={envoi}
          setEnvoi={setEnvoi}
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

function Corps({ h, facteurs, secoursPermis, parCourriel, sansFacteur, sous, envoi, setEnvoi, occupe, setOccupe, fermer, reussie }: {
  h: typeof CONSOLE;
  facteurs: Facteurs;
  secoursPermis: boolean;
  parCourriel: boolean;
  sansFacteur: React.ReactNode;
  sous?: string;
  envoi: Envoi | null;
  setEnvoi: (e: Envoi) => void;
  occupe: boolean;
  setOccupe: (o: boolean) => void;
  fermer: () => void;
  reussie: () => Promise<void>;
}) {
  const methodes: Etape[] = [...(facteurs.cle ? (["cle"] as const) : []), ...(facteurs.code ? (["appli"] as const) : []), ...(facteurs.code && secoursPermis ? (["secours"] as const) : [])];
  const depart: Etape = methodes.length === 0 ? (parCourriel ? "mail" : "aucun") : methodes.length === 1 && methodes[0] === "appli" ? "appli" : "choix";
  const [etape, setEtape] = useState<Etape>(depart);
  const [code, setCode] = useState("");
  // Un mauvais code : le champ tremble (le compte change la clé du champ), sans phrase ; la raison reste dite aux lecteurs d'écran.
  const [faux, setFaux] = useState(0);
  const [raison, setRaison] = useState<string | null>(null);
  // Une panne (la clé qui ne répond pas, un envoi refusé) : dite en clair.
  const [erreur, setErreur] = useState<string | null>(null);
  const [nomCle, setNomCle] = useState<string | null>(null);
  const champ = useRef<HTMLInputElement>(null);

  // Le nom de la clé, sous sa ligne (comme la toile) ; sans lui, la ligne reste.
  useEffect(() => {
    if (!facteurs.cle) return;
    let vivant = true;
    void authClient.passkey
      .listUserPasskeys()
      .then(({ data }) => vivant && setNomCle(data?.[0]?.name ?? null))
      .catch(() => undefined);
    return () => {
      vivant = false;
    };
  }, [facteurs.cle]);

  /** Le code de la preuve par courriel : l'envoyer, ou le vérifier. */
  async function courriel(corps: Record<string, unknown>): Promise<Response | null> {
    setErreur(null);
    setOccupe(true);
    try {
      const r = await fetch("/api/clone/preuve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
      if (r.ok) return r;
      const texte = ((await r.json().catch(() => ({}))) as { erreur?: string }).erreur ?? TC.erreurGenerale;
      if (corps.geste === "verifier") rate(texte);
      else setErreur(texte);
      return null;
    } catch {
      setErreur(TC.erreurGenerale);
      return null;
    } finally {
      setOccupe(false);
    }
  }

  async function envoyerCode(renvoi: boolean) {
    const r = await courriel({ geste: "envoyer" });
    if (!r) return;
    setEnvoi({ courriel: ((await r.json()) as { courriel: string }).courriel, le: Date.now(), renvoye: renvoi });
    setCode("");
    champ.current?.focus();
  }

  // Un compte sans clé ni application : le code part dès l'ouverture, sauf s'il en a reçu un encore valable.
  const valable = !!envoi && Date.now() - envoi.le < CODE_MS;
  useEffect(() => {
    if (depart !== "mail" || valable) return;
    // Une fois, à l'ouverture (hors du rendu : une ouverture montée deux fois n'envoie qu'un code).
    const t = setTimeout(() => void envoyerCode(false), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function rate(texte: string = TS.erreurCode) {
    setFaux((n) => n + 1);
    setRaison(texte);
    champ.current?.focus();
  }

  function aller(e: Etape) {
    setEtape(e);
    setCode("");
    setFaux(0);
    setRaison(null);
    setErreur(null);
  }

  async function avecCle() {
    if (occupe) return;
    setErreur(null);
    setEtape("cle");
    setOccupe(true);
    const { error } = await authClient.signIn.passkey().catch(() => ({ error: true as const }));
    setOccupe(false);
    if (error) {
      setEtape("choix");
      return setErreur(TS.erreurCle);
    }
    await reussie();
  }

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    if (occupe) return;
    const v = code.trim();
    if (!v) return rate();
    if (etape === "mail") {
      if (await courriel({ geste: "verifier", code: v.replace(/\s/g, "") })) await reussie();
      return;
    }
    setRaison(null);
    setOccupe(true);
    const { error } =
      etape === "secours"
        ? await authClient.twoFactor.verifyBackupCode({ code: v })
        : await authClient.twoFactor.verifyTotp({ code: v.replace(/\s/g, "") });
    setOccupe(false);
    if (error) return rate();
    await reussie();
  }

  const sousEtape =
    etape === "appli"
      ? TS.sousAppli
      : etape === "secours"
        ? TS.codeSecoursChamp
        : etape === "mail"
          ? envoi && valable
            ? `${envoi.renvoye ? TS.nouveauCodeEnvoyeA : TC.codeEnvoyeA} ${masquer(envoi.courriel)}`
            : null
          : (sous ?? null);
  const aCode = etape === "appli" || etape === "secours" || etape === "mail";
  const autres = methodes.length > 1 && (etape === "appli" || etape === "secours");

  return (
    <form onSubmit={valider} className="flex flex-col gap-3">
      <DialogTitle className={h.titreFenetre}>{TS.preuveTitre}</DialogTitle>
      {sousEtape && <p className={h.sous}>{sousEtape}</p>}
      {(etape === "choix" || etape === "cle") && (
        <div className="mt-1 flex flex-col gap-2">
          {facteurs.cle && <Methode h={h} genre="cle" titre={TS.methodeCle} sousTitre={nomCle} attente={etape === "cle"} agir={() => void avecCle()} />}
          {facteurs.code && <Methode h={h} genre="appli" titre={TS.methodeAppli} sousTitre={TS.code} agir={() => !occupe && aller("appli")} />}
          {facteurs.code && secoursPermis && <Methode h={h} genre="secours" titre={TS.codeSecoursChamp} sousTitre={TS.methodeSecoursSous} agir={() => !occupe && aller("secours")} />}
        </div>
      )}
      {etape === "aucun" && <p className="m-0 text-[14px] text-muted-ink">{sansFacteur}</p>}
      {aCode && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="preuve-code" className={h.etiquette}>
            {etape === "secours" ? TS.codeSecoursChamp : TS.codeRecu}
          </label>
          <input
            key={faux}
            ref={champ}
            id="preuve-code"
            autoFocus
            autoComplete={etape === "secours" ? "off" : "one-time-code"}
            inputMode={etape === "secours" ? "text" : "numeric"}
            maxLength={etape === "secours" ? 20 : 9}
            value={code}
            aria-invalid={faux > 0 && !!raison}
            onChange={(e) => {
              setCode(e.target.value);
              setRaison(null);
            }}
            className={`${h.champCode} ${faux > 0 && raison ? "secoue shadow-[inset_0_0_0_1px_#D2372D]" : ""}`}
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
      <div className={h.bas}>
        {autres && (
          <button type="button" className={h.autre} onClick={() => !occupe && aller("choix")}>
            {TS.autreMethode}
          </button>
        )}
        {etape === "mail" && (
          <button type="button" className={h.autre} aria-disabled={occupe} onClick={() => !occupe && void envoyerCode(true)}>
            {TC.renvoyer}
          </button>
        )}
        <button type="button" className={h.bouton2} aria-disabled={occupe} onClick={() => !occupe && fermer()}>
          {TS.annuler}
        </button>
        {aCode && (
          <button type="submit" className={h.bouton} aria-disabled={occupe}>
            {TS.valider}
          </button>
        )}
      </div>
    </form>
  );
}

/** Une méthode, en ligne (la toile, .c-meth) : son icône en couleur, son nom, ce qu'elle demande, puis le chevron. */
function Methode({ h, genre, titre, sousTitre, attente = false, agir }: { h: typeof CONSOLE; genre: "cle" | "appli" | "secours"; titre: string; sousTitre: string | null; attente?: boolean; agir: () => void }) {
  return (
    <button type="button" className={h.methode} aria-busy={attente || undefined} onClick={agir}>
      <span className={`grid size-[42px] flex-none place-items-center rounded-[13px] text-white ${FOND[genre]} ${attente ? "animate-pulse" : ""}`}>
        <IconeMethode genre={genre} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col text-[14.5px] leading-5 font-medium">
        {titre}
        {sousTitre && <span className={h.methodeSous}>{sousTitre}</span>}
      </span>
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" className="flex-none opacity-50">
        <path d="M9.5 5l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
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
      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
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
      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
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
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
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
