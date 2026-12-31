"use client";

import { CheckIcon } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { ActionsFenetre, BOUTON, BOUTON2, BOUTON2_FEN, Fenetre } from "@/components/clone/fenetre";
import { Glisse } from "@/components/clone/glisse";
import { CARTE } from "@/components/clone/styles";
import { NIVEAUX, type Niveau, type Portrait } from "@/lib/clone-accueil";
import { domaineRegle, etatRegle } from "@/lib/clone-regles";
import { LIENS_LEGAUX } from "@/lib/liens-legaux";
import { TC } from "@/lib/textes-clone";
import { AjouterRegle, SuiteRegle } from "./regles";

// Les gestes de l'espace du clone (lots C2.3 et C2.4), sur les écrans Portrait, Applications (l'ancienne Mes comptes) et
// Autonomie : brancher un compte, accepter une mission, corriger le portrait, régler un curseur. La règle de Julien
// (26.11.2026, comme la toile) : un choix, une correction ou une réponse s'applique au clic ; ce qui retire, déconnecte ou
// connecte passe par une confirmation.

/** Une lecture qui ne lève jamais : null sur une panne, un refus ou un corps illisible. */
export async function lireJson<T>(chemin: string): Promise<T | null> {
  const r = await fetch(chemin, { cache: "no-store", headers: enteteCompte() }).catch(() => null);
  return r?.ok ? ((await r.json().catch(() => null)) as T | null) : null;
}

export async function poster(chemin: string, corps: unknown): Promise<{ ok: boolean; corps: Record<string, unknown> }> {
  const r = await fetch(chemin, { method: "POST", headers: { "content-type": "application/json", ...enteteCompte() }, body: JSON.stringify(corps) }).catch(() => null);
  return { ok: !!r?.ok, corps: ((await r?.json().catch(() => null)) ?? {}) as Record<string, unknown> };
}

/**
 * Une relecture qui ne revient jamais en arrière : des gestes au clic peuvent se croiser, et une réponse partie plus tôt,
 * arrivée après une plus récente, ne ramène pas un état dépassé (une relecture en panne laisse la précédente en place).
 * `vaut` est demandé à l'arrivée de la réponse ; s'il dit non, elle est laissée de côté.
 */
export function useRelecture<T>(chemin: string, appliquer: (v: T) => void): (vaut?: () => boolean) => Promise<void> {
  const demandee = useRef(0);
  const appliquee = useRef(0);
  return useCallback(async (vaut = () => true) => {
    const n = ++demandee.current;
    const v = await lireJson<T>(chemin);
    if (v && n > appliquee.current && vaut()) {
      appliquee.current = n;
      appliquer(v);
    }
  }, [chemin, appliquer]);
}

/** Un bouton occupé par son geste : aria-disabled, pas disabled, pour que le focus y reste pendant l'attente et après un refus. */
export const OCCUPE = "aria-disabled:cursor-default aria-disabled:bg-eteint-fond aria-disabled:text-eteint-texte";
/** Un lien occupé par son geste : le texte éteint, sans fond. */
export const OCCUPE_LIEN = "aria-disabled:cursor-default aria-disabled:text-eteint-texte";
/** Un bouton éteint parce que le geste n'est pas permis (le clone attend) : plus pâle qu'un bouton occupé (la toile, .eteint). */
export const ETEINT = "pointer-events-none cursor-default bg-eteint-fond! text-eteint-texte!";

/**
 * Une confirmation avant un geste qui retire, déconnecte, connecte, annule ou engage : la question, Annuler (ou un autre mot
 * pour renoncer), et le geste, à droite. Avec un accord (la toile v250 : celui d'une boîte mail), une case au-dessus des
 * actions, centrée sur sa ligne : le geste attend qu'elle soit cochée, et la case se vide à la fermeture.
 */
export function Confirmer({
  question,
  action,
  ouvert,
  fermer,
  faire,
  renoncer = TC.annuler,
  accord,
  planche = false,
}: {
  question: string;
  action: string;
  ouvert: boolean;
  fermer: () => void;
  faire: () => Promise<void>;
  renoncer?: string;
  /** Gardé pour les appels d'avant : tout bouton plein est désormais au bleu de la toile. */
  bleu?: boolean;
  /** Le texte d'une case à cocher avant le geste (ses liens compris). */
  accord?: React.ReactNode;
  /** La fenêtre de confirmation de la planche Applications (.ap-fiche) : 420 px, 26 px de marge, 18 px entre le titre et les
   *  actions ; au téléphone, les deux boutons se partagent la largeur (.ap-tel .ap-actions). Les autres confirmations gardent la leur. */
  planche?: boolean;
}) {
  const [occupe, setOccupe] = useState(false);
  const large = planche ? "max-sm:flex-1" : "";
  const [coche, setCoche] = useState(false);
  const clore = () => {
    setCoche(false);
    fermer();
  };
  return (
    <Fenetre ouvert={ouvert} fermer={() => !occupe && clore()} titre={question} classe={planche ? "max-w-[420px] gap-[18px] rounded-[26px] p-[26px] sm:max-w-[420px] [&>h2]:tracking-[-0.5px]" : ""}>
      {accord && (
        <label className="flex cursor-pointer items-center gap-2.5 text-[14px] leading-5 text-c-texte">
          <input type="checkbox" checked={coche} disabled={occupe} onChange={(e) => setCoche(e.target.checked)} className="peer sr-only" />
          <span className="grid size-5 flex-none place-items-center rounded-[6px] bg-c-carte shadow-[inset_0_0_0_var(--fin)_var(--c-case)] peer-checked:bg-c-coche peer-checked:shadow-none peer-focus-visible:outline-1 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-c-accent [&>svg]:hidden peer-checked:[&>svg]:block">
            <CheckIcon className="size-3 text-c-sur-coche" strokeWidth={3} aria-hidden />
          </span>
          <span>{accord}</span>
        </label>
      )}
      <ActionsFenetre>
        <button type="button" className={`${BOUTON2_FEN} ${large}`} disabled={occupe} onClick={clore}>{renoncer}</button>
        <button
          type="button"
          className={`${BOUTON} ${large}`}
          disabled={occupe || (!!accord && !coche)}
          onClick={async () => {
            setOccupe(true);
            try {
              await faire();
            } finally {
              setOccupe(false);
              clore();
            }
          }}
        >
          {action}
        </button>
      </ActionsFenetre>
    </Fenetre>
  );
}

/** Le cadre d'une carte (la toile, .r-carte : un aplat, sans liseré), pleine largeur sur son écran. */
export const cadre = CARTE;
/** Le bouton plein : toujours au bleu de la toile (Julien, 29.11.2026, Q15) ; le rouge des anciens boutons a disparu. */
export const PLEIN = BOUTON;
export const PLEIN_BLEU = BOUTON;
/** Le bouton second : le gris des champs, sans liseré. */
export const CONTOUR = BOUTON2;
const SOUCI = "text-[14px] text-c-texte-2";

/** Brancher un compte : le lien du fournisseur, puis son écran de consentement ; le retour mène aux Applications. */
export function BrancherCompte({
  service,
  libelle,
  ecriture = false,
}: {
  service: string;
  libelle?: string;
  /** L'autorisation d'agir (lot C4.2), en plus de la lecture. */
  ecriture?: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const nom = TC.services[service] ?? service;
  const action = libelle ?? TC.brancher(nom);
  // Une boîte mail (Gmail, Outlook) : l'accord exprès pour les données sensibles avant d'aller chez le fournisseur (toile v250,
  // politique de confidentialité, § 3), gardé par la console (lib/accords.ts), aussi quand on autorise le clone à agir (la
  // boîte est rouverte chez le fournisseur). Pas pour l'agenda.
  const boite = service === "gmail" || service === "outlook";
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className={PLEIN_BLEU} onClick={() => setOuvert(true)}>{action}</button>
      {souci && <span className={`${SOUCI} basis-full [overflow-wrap:anywhere]`}>{souci}</span>}
      <Confirmer
        question={ecriture ? TC.autoriserConfirmer(nom) : libelle ? TC.rebrancherConfirmer(nom) : TC.brancherConfirmer(nom)}
        action={action}
        bleu
        ouvert={ouvert}
        fermer={() => setOuvert(false)}
        accord={
          boite ? (
            <>
              {TC.accordBoite}{" "}
              <a href={LIENS_LEGAUX.confidentialite} target="_blank" rel="noopener noreferrer" className="text-c-texte underline underline-offset-[3px]">
                {TC.politiqueConfidentialite}
              </a>
            </>
          ) : undefined
        }
        faire={async () => {
          setSouci(null);
          const r = await poster("/api/clone/comptes/lien", { service, ...(ecriture ? { ecriture: true } : {}), ...(boite ? { accord: true } : {}) });
          if (r.ok && typeof r.corps.url === "string") window.location.assign(r.corps.url);
          else setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
        }}
      />
    </div>
  );
}

/**
 * Une mission proposée : l'accepter ou la refuser, d'un clic (le bouton poussé est la réponse). Comme dans À valider :
 * Accepter à droite, Refuser discret à gauche.
 */
function GesteMission({ mission, relire }: { mission: Portrait["missions"][number]; relire: () => Promise<unknown> }) {
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const decider = async (valeur: "acceptee" | "refusee") => {
    if (occupe) return;
    setOccupe(true);
    setSouci(null);
    try {
      if (!(await poster("/api/clone/portrait", { genre: "mission", id: mission.id, valeur })).ok) setSouci(TC.erreurGenerale);
      await relire();
    } finally {
      setOccupe(false);
    }
  };
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap-reverse items-center justify-end gap-2.5">
        <button type="button" aria-disabled={occupe} className={`mr-auto text-[14px] font-medium text-c-texte-2 hover:text-c-texte ${OCCUPE_LIEN}`} onClick={() => void decider("refusee")}>
          {TC.refuser}
        </button>
        <button type="button" aria-disabled={occupe} className={`${PLEIN} ${OCCUPE}`} onClick={() => void decider("acceptee")}>
          {TC.accepter}
        </button>
      </div>
      <span role="status" className={souci ? SOUCI : "sr-only"}>
        {souci}
      </span>
    </div>
  );
}

type Ligne = {
  genre: "fait" | "personne" | "regle" | "mission";
  id: number;
  texte: string;
  /** Ce qui se corrige : la valeur d'un fait, le lien d'une personne, le texte d'une règle ; rien pour une mission. */
  valeur: string | null;
  source: string | null;
  aConfirmer: boolean;
  /** La règle elle-même : ce qu'elle bloque et ce qui reste à confirmer (regles.tsx). */
  regle?: Portrait["regles"][number];
};

/** D'où vient une ligne (docs/clone-agent/04, « Tout est sourcé ») : « Lu dans 14 mails » quand plusieurs mails le disent. */
function sourceDe(s: string, vu?: number): string | null {
  if (vu && vu > 1 && s.startsWith("gmail_")) return TC.luDans(vu, s === "gmail_recus");
  return TC.sources[s] ?? null;
}

/** Une règle dont les mots viennent de son texte : le corriger la désarme jusqu'aux nouveaux mots, et la correction le dit. */
export function avantDeCorriger(l: Pick<Ligne, "regle">): string | null {
  const etat = l.regle ? etatRegle(l.regle).etat : null;
  return etat === "active" || etat === "proposee" ? TC.regles.corriger[etat] : null;
}

function lignes(p: Portrait): { titre: string; l: Ligne[] }[] {
  return [
    {
      titre: TC.sections.faits,
      l: p.faits.map((f) => ({ genre: "fait" as const, id: f.id, texte: `${f.attribut} : ${f.valeur}`, valeur: f.valeur, source: sourceDe(f.source, f.vu), aConfirmer: !f.confirme })),
    },
    {
      titre: TC.sections.personnes,
      l: p.personnes.map((x) => ({ genre: "personne" as const, id: x.id, texte: x.lien ? `${x.nom}, ${x.lien}` : x.nom, valeur: x.lien ?? "", source: sourceDe(x.source, x.vu), aConfirmer: !x.confirme })),
    },
    {
      titre: TC.sections.regles,
      l: p.regles
        .filter((r) => r.active)
        .map((r) => {
          const ou = domaineRegle(r);
          return { genre: "regle" as const, id: r.id, texte: r.texte, valeur: r.texte, source: ou && TC.domaines[ou], aConfirmer: etatRegle(r).etat === "proposee", regle: r };
        }),
    },
    {
      titre: TC.sections.missions,
      l: p.missions
        .filter((x) => x.etat !== "refusee")
        .map((x) => ({ genre: "mission" as const, id: x.id, texte: x.description, valeur: null, source: null, aConfirmer: false })),
    },
    // Les règles restent, même vides : on en ajoute ici.
  ].filter((s) => s.l.length || s.titre === TC.sections.regles);
}

/**
 * Le portrait, par section, avec d'où vient chaque ligne et ce qui reste à confirmer. Corriger et Retirer apparaissent au
 * survol (toujours avec un pointeur grossier : un écran tactile). Une seule correction à la fois, enregistrée au clic
 * (comme la toile) ; retirer une ligne se confirme. Toutes les missions, sauf les refusées, avec les gestes de celles
 * proposées.
 */
export function PortraitVue({ portrait, relire }: { portrait: Portrait | null; relire: () => Promise<unknown> }) {
  const [retirer, setRetirer] = useState<Ligne | null>(null);
  const [edition, setEdition] = useState<{ ligne: Ligne; valeur: string } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  if (!portrait) return null;
  const sections = lignes(portrait);
  const missionDe = (id: number) => portrait.missions.find((m) => m.id === id);
  const enregistrer = async (e: { ligne: Ligne; valeur: string }) => {
    const valeur = e.valeur.trim();
    if (!valeur || envoi) return;
    setEnvoi(true);
    setSouci(null);
    try {
      const r = await poster("/api/clone/portrait", { genre: e.ligne.genre, id: e.ligne.id, valeur });
      // Gardée : la correction se ferme (elle seule ; aucune autre ne s'ouvre pendant l'envoi).
      if (r.ok) setEdition((cur) => (cur && cur.ligne.id === e.ligne.id && cur.ligne.genre === e.ligne.genre ? null : cur));
      else setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
      await relire();
    } finally {
      setEnvoi(false);
    }
  };
  return (
    <div className={cadre} data-testid="portrait">
      {sections.every((s) => !s.l.length) && <span className={SOUCI}>{TC.portraitVide}</span>}
      {sections.map((s) => (
        <div key={s.titre} className="flex flex-col gap-1 [--c-eleve:var(--c-survol)]">
          <span className="ml-2 text-[13px] leading-[18px] font-medium text-c-texte-3">{s.titre}</span>
          {s.l.map((l) =>
            edition?.ligne.id === l.id && edition.ligne.genre === l.genre ? (
              <form
                key={`${l.genre}-${l.id}`}
                data-portrait={`${l.genre}-${l.id}`}
                className="flex flex-wrap items-center gap-2 px-2 py-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  void enregistrer(edition);
                }}
              >
                <input
                  autoFocus
                  value={edition.valeur}
                  readOnly={envoi}
                  maxLength={l.genre === "personne" ? 80 : 500}
                  aria-label={l.texte}
                  aria-describedby={avantDeCorriger(l) ? "avant-de-corriger" : undefined}
                  onChange={(e) => setEdition({ ...edition, valeur: e.target.value })}
                  className="h-11 min-w-0 flex-1 rounded-[10px] bg-c-creux px-3.5 text-[14.5px] text-c-texte outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--c-accent)]"
                />
                <button
                  type="button"
                  aria-disabled={envoi}
                  className={`${CONTOUR} ${OCCUPE}`}
                  onClick={() => {
                    if (envoi) return;
                    setEdition(null);
                    setSouci(null);
                  }}
                >
                  {TC.annuler}
                </button>
                <button type="submit" aria-disabled={envoi} className={`${PLEIN} ${OCCUPE}`} disabled={!edition.valeur.trim()}>
                  {TC.enregistrer}
                </button>
                {avantDeCorriger(l) && (
                  <span id="avant-de-corriger" className="w-full text-[13px] leading-[18px] text-c-texte-2">
                    {avantDeCorriger(l)}
                  </span>
                )}
                <span role="status" className={souci ? "w-full " + SOUCI : "sr-only"}>
                  {souci}
                </span>
              </form>
            ) : (
              <div key={`${l.genre}-${l.id}`} data-portrait={`${l.genre}-${l.id}`} className="group flex flex-wrap items-start gap-x-2 gap-y-1 rounded-xl px-2 py-1.5 hover:bg-c-eleve">
                {/* Une règle est une phrase : au téléphone, elle prend la ligne, et ses gestes passent dessous. */}
                <span className={`min-w-0 flex-1 ${l.regle ? "[overflow-wrap:anywhere] @max-[700px]:basis-full" : ""}`}>{l.texte}</span>
                {l.source && <span className="flex-none text-[12.5px] text-c-texte-3">{l.source}</span>}
                {l.aConfirmer && <span className="flex-none text-[12.5px] font-medium text-c-texte-2">{TC.aConfirmer}</span>}
                {l.genre === "mission" && missionDe(l.id)?.etat === "acceptee" && <span className="flex-none text-[12.5px] font-semibold">{TC.acceptee}</span>}
                <span className={`flex flex-none gap-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100 ${envoi ? "invisible" : ""}`}>
                  {l.valeur !== null && (
                    <button
                      type="button"
                      className="text-[13px] font-medium text-c-texte-2 hover:text-c-texte"
                      onClick={() => {
                        setSouci(null);
                        setEdition({ ligne: l, valeur: l.valeur ?? "" });
                      }}
                    >
                      {TC.corriger}
                    </button>
                  )}
                  {/* Une mission proposée se refuse sur ses boutons : pas de Retirer, qui ferait presque la même chose. */}
                  {!(l.genre === "mission" && missionDe(l.id)?.etat === "proposee") && (
                    <button type="button" className="text-[13px] font-medium text-c-rouge hover:underline" onClick={() => setRetirer(l)}>{TC.retirer}</button>
                  )}
                </span>
                {l.genre === "mission" && missionDe(l.id)?.etat === "proposee" && (
                  <div className="w-full pt-1">
                    <GesteMission mission={missionDe(l.id)!} relire={relire} />
                  </div>
                )}
                {l.regle && <SuiteRegle regle={l.regle} relire={relire} />}
              </div>
            ),
          )}
          {s.titre === TC.sections.regles && <AjouterRegle relire={relire} />}
        </div>
      ))}
      <span role="status" className={souci && !edition ? SOUCI : "sr-only"}>
        {edition ? null : souci}
      </span>
      <Confirmer
        question={TC.retirerConfirmer}
        action={TC.retirer}
        ouvert={retirer !== null}
        fermer={() => setRetirer(null)}
        faire={async () => {
          setSouci(null);
          if (retirer && !(await poster("/api/clone/portrait", { genre: retirer.genre, id: retirer.id, supprimer: true })).ok) setSouci(TC.erreurGenerale);
          await relire();
        }}
      />
    </div>
  );
}

/**
 * Le curseur d'un domaine : une jauge à trois positions, sans rond, qui glisse. Un choix s'applique au clic, sans
 * confirmation (règle de Julien du 26.11.2026 pour l'autonomie). Un seul envoi à la fois : un choix fait pendant l'envoi
 * part à sa suite (seul le dernier d'une rafale part). Au clavier, les flèches s'arrêtent aux bouts : jamais d'« Observer »
 * à « Agir » d'une flèche. La jauge montre le réglage gardé par la porte ; un refus l'y ramène et le dit.
 */
export function Jauge({ domaine, enregistre, garder, lire }: {
  domaine: string;
  /** Le réglage gardé par la porte. */
  enregistre: Niveau | null;
  /** Le réglage de ce domaine, tel que la porte le garde (les autres jauges gardent le leur). */
  garder: (domaine: string, niveau: Niveau | null) => void;
  /** Relire ce que la porte garde pour ce domaine, quand la réponse ne le dit pas (une panne, un refus) ; undefined en panne. */
  lire: (domaine: string) => Promise<Niveau | null | undefined>;
}) {
  // Le choix montré tant que la porte ne l'a pas gardé.
  const [attente, setAttente] = useState<Niveau | null>(null);
  const [souci, setSouci] = useState<string | null>(null);
  // Le dernier choix voulu, pas encore parti ; et l'envoi en route.
  const voulu = useRef<Niveau | null>(null);
  const enRoute = useRef(false);
  const nomDomaine = TC.domaines[domaine] ?? domaine;
  const montre = attente ?? enregistre;
  const envoyer = async () => {
    enRoute.current = true;
    try {
      while (voulu.current !== null) {
        const niveau = voulu.current;
        const r = await poster("/api/clone/autonomie", { domaine, niveau });
        const garde = (r.corps.autonomie as Record<string, unknown> | undefined)?.[domaine];
        const gardee = r.ok && (NIVEAUX as readonly unknown[]).includes(garde) ? (garde as Niveau) : null;
        // Un choix plus récent attend : il part à son tour, et dit ce que la porte garde ; celle-ci, gardée dès maintenant,
        // reste sue s'il échoue.
        if (voulu.current !== niveau) {
          if (gardee) garder(domaine, gardee);
          continue;
        }
        voulu.current = null;
        if (gardee) garder(domaine, gardee);
        else {
          if (!r.ok) setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
          const lu = await lire(domaine);
          // Un choix fait pendant la relecture part à son tour : il dira lui-même ce que la porte garde.
          if (lu !== undefined && voulu.current === null) garder(domaine, lu);
        }
        if (voulu.current === null) setAttente(null);
      }
    } finally {
      enRoute.current = false;
    }
  };
  const choisir = (niveau: Niveau) => {
    if (niveau === montre) return;
    setSouci(null);
    setAttente(niveau);
    voulu.current = niveau;
    if (!enRoute.current) void envoyer();
  };
  return (
    <div className={cadre} data-testid={`jauge-${domaine}`}>
      <b className="font-medium">{nomDomaine}</b>
      <Glisse libelle={nomDomaine} valeurs={NIVEAUX} nom={(n) => TC.niveaux[n]} valeur={montre} choisir={choisir} boucle={false} />
      <span role="status" className={souci ? SOUCI : "sr-only"}>
        {souci}
      </span>
    </div>
  );
}
