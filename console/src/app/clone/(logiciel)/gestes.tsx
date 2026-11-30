"use client";

import { useRef, useState } from "react";
import { ActionsFenetre, BOUTON, BOUTON2, BOUTON2_FEN, Fenetre } from "@/components/clone/fenetre";
import { Glisse } from "@/components/clone/glisse";
import { CARTE } from "@/components/clone/styles";
import { type EtatAccueil, NIVEAUX, type Niveau, type Portrait } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";

// Les gestes de l'espace du clone (lots C2.3 et C2.4), sur les écrans Portrait, Applications (l'ancienne Mes comptes) et
// Autonomie : brancher un compte, accepter une mission, corriger le portrait, régler un curseur. La règle de Julien
// (26.11.2026, comme la toile) : un choix, une correction ou une réponse s'applique au clic ; ce qui retire, déconnecte ou
// connecte passe par une confirmation.

/** Une lecture qui ne lève jamais : null sur une panne, un refus ou un corps illisible. */
export async function lireJson<T>(chemin: string): Promise<T | null> {
  const r = await fetch(chemin, { cache: "no-store" }).catch(() => null);
  return r?.ok ? ((await r.json().catch(() => null)) as T | null) : null;
}

export async function poster(chemin: string, corps: unknown): Promise<{ ok: boolean; corps: Record<string, unknown> }> {
  const r = await fetch(chemin, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) }).catch(() => null);
  return { ok: !!r?.ok, corps: ((await r?.json().catch(() => null)) ?? {}) as Record<string, unknown> };
}

/** Une confirmation avant chaque geste : la question, Annuler (ou un autre mot pour renoncer), et le geste, à droite. */
export function Confirmer({
  question,
  action,
  ouvert,
  fermer,
  faire,
  renoncer = TC.annuler,
}: {
  question: string;
  action: string;
  ouvert: boolean;
  fermer: () => void;
  faire: () => Promise<void>;
  renoncer?: string;
  /** Gardé pour les appels d'avant : tout bouton plein est désormais au bleu de la toile. */
  bleu?: boolean;
}) {
  const [occupe, setOccupe] = useState(false);
  return (
    <Fenetre ouvert={ouvert} fermer={() => !occupe && fermer()} titre={question}>
      <ActionsFenetre>
        <button type="button" className={BOUTON2_FEN} disabled={occupe} onClick={fermer}>{renoncer}</button>
        <button
          type="button"
          className={BOUTON}
          disabled={occupe}
          onClick={async () => {
            setOccupe(true);
            try {
              await faire();
            } finally {
              setOccupe(false);
              fermer();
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
/** Les classes d'un bouton plein bleu, pour un Button déjà dessiné ailleurs. */
export const BLEU = "bg-c-accent text-white transition-colors duration-200 hover:bg-[color-mix(in_srgb,var(--c-accent)_86%,#000)]";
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
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className={PLEIN_BLEU} onClick={() => setOuvert(true)}>{action}</button>
      {souci && <span className={SOUCI}>{souci}</span>}
      <Confirmer
        question={ecriture ? TC.autoriserConfirmer(nom) : libelle ? TC.rebrancherConfirmer(nom) : TC.brancherConfirmer(nom)}
        action={action}
        bleu
        ouvert={ouvert}
        fermer={() => setOuvert(false)}
        faire={async () => {
          setSouci(null);
          const r = await poster("/api/clone/comptes/lien", { service, ...(ecriture ? { ecriture: true } : {}) });
          if (r.ok && typeof r.corps.url === "string") window.location.assign(r.corps.url);
          else setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
        }}
      />
    </div>
  );
}

/** Une mission proposée : l'accepter ou la refuser, d'un clic (le bouton poussé est la réponse). */
function GesteMission({ mission, relire }: { mission: Portrait["missions"][number]; relire: () => Promise<unknown> }) {
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const decider = async (valeur: "acceptee" | "refusee") => {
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
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={CONTOUR} disabled={occupe} onClick={() => void decider("refusee")}>{TC.refuser}</button>
      <button type="button" className={PLEIN} disabled={occupe} onClick={() => void decider("acceptee")}>{TC.accepter}</button>
      {souci && <span className={SOUCI}>{souci}</span>}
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
};

/** D'où vient une ligne (docs/clone-agent/04, « Tout est sourcé ») : « Lu dans 14 mails » quand plusieurs mails le disent. */
function sourceDe(s: string, vu?: number): string | null {
  if (vu && vu > 1 && s.startsWith("gmail_")) return TC.luDans(vu, s === "gmail_recus");
  return TC.sources[s] ?? null;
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
    { titre: TC.sections.regles, l: p.regles.filter((r) => r.active).map((r) => ({ genre: "regle" as const, id: r.id, texte: r.texte, valeur: r.texte, source: null, aConfirmer: false })) },
    {
      titre: TC.sections.missions,
      l: p.missions
        .filter((x) => x.etat !== "refusee")
        .map((x) => ({ genre: "mission" as const, id: x.id, texte: x.description, valeur: null, source: null, aConfirmer: false })),
    },
  ].filter((s) => s.l.length);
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
      if (r.ok) setEdition(null);
      else setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
      await relire();
    } finally {
      setEnvoi(false);
    }
  };
  return (
    <div className={cadre} data-testid="portrait">
      {!sections.length && <span className={SOUCI}>{TC.portraitVide}</span>}
      {sections.map((s) => (
        <div key={s.titre} className="flex flex-col gap-1">
          <span className="ml-2 text-[13px] leading-[18px] font-medium text-c-texte-3">{s.titre}</span>
          {s.l.map((l) =>
            edition?.ligne.id === l.id && edition.ligne.genre === l.genre ? (
              <form
                key={`${l.genre}-${l.id}`}
                className="flex flex-wrap items-center gap-2 px-2 py-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  void enregistrer(edition);
                }}
              >
                <input
                  autoFocus
                  value={edition.valeur}
                  maxLength={l.genre === "personne" ? 80 : 500}
                  aria-label={l.texte}
                  onChange={(e) => setEdition({ ...edition, valeur: e.target.value })}
                  className="h-11 min-w-0 flex-1 rounded-[10px] bg-c-fond px-3.5 text-[14.5px] text-c-texte outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--c-texte-3)]"
                />
                <button type="button" className={CONTOUR} disabled={envoi} onClick={() => setEdition(null)}>{TC.annuler}</button>
                <button type="submit" className={PLEIN} disabled={envoi || !edition.valeur.trim()}>{TC.enregistrer}</button>
                {souci && <span className={"w-full " + SOUCI}>{souci}</span>}
              </form>
            ) : (
              <div key={`${l.genre}-${l.id}`} className="group flex flex-wrap items-start gap-x-2 gap-y-1 rounded-xl px-2 py-1.5 hover:bg-c-eleve">
                <span className="min-w-0 flex-1">{l.texte}</span>
                {l.source && <span className="flex-none text-[12.5px] text-c-texte-3">{l.source}</span>}
                {l.aConfirmer && <span className="flex-none text-[12.5px] font-medium text-c-texte-2">{TC.aConfirmer}</span>}
                {l.genre === "mission" && missionDe(l.id)?.etat === "acceptee" && <span className="flex-none text-[12.5px] font-semibold">{TC.acceptee}</span>}
                <span className="flex flex-none gap-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100">
                  {l.valeur !== null && (
                    <button type="button" className="text-[13px] font-medium text-c-texte-2 hover:text-c-texte" onClick={() => setEdition({ ligne: l, valeur: l.valeur ?? "" })}>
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
              </div>
            ),
          )}
        </div>
      ))}
      {souci && !edition && <span className={SOUCI}>{souci}</span>}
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
 * confirmation (règle de Julien du 26.11.2026 pour l'autonomie) ; les choix partent l'un après l'autre, dans l'ordre. Un
 * refus de la porte ramène la jauge au dernier réglage gardé et le dit. Elle part du réglage enregistré.
 */
export function Jauge({ domaine, etat, relire }: {
  domaine: string;
  etat: EtatAccueil;
  relire: () => Promise<unknown>;
}) {
  const enregistre = etat.autonomie[domaine] ?? null;
  const [choix, setChoix] = useState<Niveau | null>(enregistre);
  const [souci, setSouci] = useState<string | null>(null);
  // Le dernier réglage que la porte a gardé, les choix encore en route, et leur file.
  const garde = useRef<Niveau | null>(enregistre);
  const enRoute = useRef(0);
  const file = useRef<Promise<void>>(Promise.resolve());
  const nomDomaine = TC.domaines[domaine] ?? domaine;
  const choisir = (niveau: Niveau) => {
    if (niveau === choix) return;
    setSouci(null);
    setChoix(niveau);
    enRoute.current += 1;
    file.current = file.current.then(async () => {
      const r = await poster("/api/clone/autonomie", { domaine, niveau });
      if (r.ok) garde.current = niveau;
      enRoute.current -= 1;
      if (enRoute.current) return;
      // La file vidée : la jauge dit ce que la porte garde.
      if (!r.ok) {
        setChoix(garde.current);
        setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
      }
      await relire();
    });
  };
  return (
    <div className={cadre} data-testid={`jauge-${domaine}`}>
      <b className="font-medium">{nomDomaine}</b>
      <Glisse libelle={nomDomaine} valeurs={NIVEAUX} nom={(n) => TC.niveaux[n]} valeur={choix} choisir={choisir} />
      {souci && (
        <span role="status" className={SOUCI}>
          {souci}
        </span>
      )}
    </div>
  );
}
