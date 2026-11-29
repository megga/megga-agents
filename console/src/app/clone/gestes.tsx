"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { type EtatAccueil, NIVEAUX, type Niveau, type Portrait } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";

// Les gestes de l'espace du clone (lots C2.3 et C2.4), partagés par l'accueil et par les écrans Portrait, Comptes et
// Autonomie : brancher un compte, accepter une mission, corriger le portrait, régler un curseur. Chaque geste passe par une
// confirmation (règle de Julien).

/** Une lecture qui ne lève jamais : null sur une panne, un refus ou un corps illisible. */
export async function lireJson<T>(chemin: string): Promise<T | null> {
  const r = await fetch(chemin, { cache: "no-store" }).catch(() => null);
  return r?.ok ? ((await r.json().catch(() => null)) as T | null) : null;
}

export async function poster(chemin: string, corps: unknown): Promise<{ ok: boolean; corps: Record<string, unknown> }> {
  const r = await fetch(chemin, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) }).catch(() => null);
  return { ok: !!r?.ok, corps: ((await r?.json().catch(() => null)) ?? {}) as Record<string, unknown> };
}

/** Une confirmation avant chaque geste : la question, Annuler (ou un autre mot pour renoncer), et le geste. */
export function Confirmer({
  question,
  action,
  ouvert,
  fermer,
  faire,
  renoncer = TC.annuler,
  bleu = false,
}: {
  question: string;
  action: string;
  ouvert: boolean;
  fermer: () => void;
  faire: () => Promise<void>;
  renoncer?: string;
  /** Un geste de connexion : son bouton en bleu (voir BLEU). */
  bleu?: boolean;
}) {
  const [occupe, setOccupe] = useState(false);
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && !occupe && fermer()}>
      <DialogContent className="max-w-[360px] rounded-[24px]">
        <DialogTitle className="pr-6 text-[17px] font-bold">{question}</DialogTitle>
        <div className="mt-2 flex gap-2">
          <Button type="button" variant="outline" className="h-10 flex-1 rounded-full" disabled={occupe} onClick={fermer}>{renoncer}</Button>
          <Button
            type="button"
            className={`h-10 flex-1 rounded-full font-bold${bleu ? ` ${BLEU}` : ""}`}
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
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Le cadre d'une carte : dans le fil, en retrait sous la tête du clone ; sur un écran, pleine largeur. */
export const cadre = (dansLeFil: boolean) => "trait flex flex-col gap-3 rounded-[22px] bg-bg p-4 max-[760px]:p-3" + (dansLeFil ? " ml-14 max-[760px]:ml-0" : "");
export const PLEIN = "h-10 rounded-full bg-marque px-5 text-[14.5px] font-bold text-on-marque disabled:opacity-40";
/** Les gestes de connexion (Connecter, Reconnecter, Continuer, et leur confirmation) : le bleu foncé du logiciel du clone, pas
 *  le rouge de la marque (Julien, 27.11.2026 : « le bouton en bleu, peut-être le bleu foncé, pas en rouge »). */
export const BLEU = "bg-bleu text-on-bleu transition-colors duration-200 hover:bg-[color-mix(in_srgb,var(--bleu)_86%,#000)]";
export const PLEIN_BLEU = `h-10 rounded-full px-5 text-[14.5px] font-bold disabled:opacity-40 ${BLEU}`;
export const CONTOUR = "trait h-10 rounded-full bg-bg px-5 text-[14.5px] font-semibold disabled:opacity-40";
const SOUCI = "text-[14px] text-muted-ink";

/** Brancher un compte : le lien de Google, puis l'écran de consentement. depuis : l'écran où revenir après Google. */
export function BrancherCompte({
  service,
  occupe = false,
  depuis,
  libelle,
  ecriture = false,
}: {
  service: string;
  occupe?: boolean;
  depuis?: "comptes";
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
      <button type="button" className={PLEIN_BLEU} disabled={occupe} onClick={() => setOuvert(true)}>{action}</button>
      {souci && <span className={SOUCI}>{souci}</span>}
      <Confirmer
        question={ecriture ? TC.autoriserConfirmer(nom) : libelle ? TC.rebrancherConfirmer(nom) : TC.brancherConfirmer(nom)}
        action={action}
        bleu
        ouvert={ouvert}
        fermer={() => setOuvert(false)}
        faire={async () => {
          setSouci(null);
          const r = await poster("/api/clone/comptes/lien", { service, ...(depuis ? { depuis } : {}), ...(ecriture ? { ecriture: true } : {}) });
          if (r.ok && typeof r.corps.url === "string") window.location.assign(r.corps.url);
          else setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
        }}
      />
    </div>
  );
}

/** Une mission proposée : l'accepter ou la refuser ; sinon, son état. */
export function GesteMission({ mission, relire }: { mission: Portrait["missions"][number]; relire: () => Promise<unknown> }) {
  const [geste, setGeste] = useState<"acceptee" | "refusee" | null>(null);
  const [souci, setSouci] = useState<string | null>(null);
  if (mission.etat === "acceptee") return <b className="text-[14px]">{TC.acceptee}</b>;
  if (mission.etat === "refusee") return <span className={SOUCI}>{TC.refusee}</span>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={PLEIN} onClick={() => setGeste("acceptee")}>{TC.accepter}</button>
      <button type="button" className={CONTOUR} onClick={() => setGeste("refusee")}>{TC.refuser}</button>
      {souci && <span className={SOUCI}>{souci}</span>}
      <Confirmer
        question={geste === "refusee" ? TC.refuserConfirmer : TC.accepterConfirmer}
        action={geste === "refusee" ? TC.refuser : TC.accepter}
        ouvert={geste !== null}
        fermer={() => setGeste(null)}
        faire={async () => {
          setSouci(null);
          if (!(await poster("/api/clone/portrait", { genre: "mission", id: mission.id, valeur: geste })).ok) setSouci(TC.erreurGenerale);
          await relire();
        }}
      />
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

function lignes(p: Portrait, toutesLesMissions: boolean): { titre: string; l: Ligne[] }[] {
  return [
    {
      titre: TC.sections.faits,
      l: p.faits.map((f) => ({ genre: "fait" as const, id: f.id, texte: `${f.attribut} : ${f.valeur}`, valeur: f.valeur, source: sourceDe(f.source, f.vu), aConfirmer: !f.confirme })),
    },
    {
      titre: TC.sections.personnes,
      l: p.personnes.map((x) => ({ genre: "personne" as const, id: x.id, texte: x.lien ? `${x.nom}, ${x.lien}` : x.nom, valeur: x.lien ?? "", source: sourceDe(x.source, x.vu), aConfirmer: !x.confirme })),
    },
    { titre: TC.sections.regles, l: p.regles.filter((r) => r.active).map((r) => ({ genre: "regle" as const, id: r.id, texte: r.texte, valeur: r.texte, source: null, aConfirmer: false })) },
    // Dans le fil de l'accueil, une mission proposée a sa propre carte : le portrait n'y montre que celles acceptées.
    {
      titre: TC.sections.missions,
      l: p.missions
        .filter((x) => (toutesLesMissions ? x.etat !== "refusee" : x.etat === "acceptee"))
        .map((x) => ({ genre: "mission" as const, id: x.id, texte: x.description, valeur: null, source: null, aConfirmer: false })),
    },
  ].filter((s) => s.l.length);
}

/**
 * Le portrait, par section, avec d'où vient chaque ligne et ce qui reste à confirmer. Corriger et Retirer apparaissent au
 * survol (toujours avec un pointeur grossier : un écran tactile). Une seule correction à la fois. surEcran : l'écran Portrait (toutes les missions, avec leurs gestes) ; sinon, la
 * carte du fil de l'accueil.
 */
export function PortraitVue({ portrait, relire, surEcran = false }: { portrait: Portrait | null; relire: () => Promise<unknown>; surEcran?: boolean }) {
  const [retirer, setRetirer] = useState<Ligne | null>(null);
  const [edition, setEdition] = useState<{ ligne: Ligne; valeur: string } | null>(null);
  const [enregistrer, setEnregistrer] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  if (!portrait) return null;
  const sections = lignes(portrait, surEcran);
  const missionDe = (id: number) => portrait.missions.find((m) => m.id === id);
  return (
    <div className={cadre(!surEcran)} data-testid="portrait">
      {!surEcran && <b>{TC.portraitTitre}</b>}
      {!sections.length && surEcran && <span className={SOUCI}>{TC.portraitVide}</span>}
      {sections.map((s) => (
        <div key={s.titre} className="flex flex-col gap-1">
          <span className="text-[13px] font-semibold text-muted-ink">{s.titre}</span>
          {s.l.map((l) =>
            edition?.ligne.id === l.id && edition.ligne.genre === l.genre ? (
              <form
                key={`${l.genre}-${l.id}`}
                className="flex flex-wrap items-center gap-2 px-2 py-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (edition.valeur.trim()) setEnregistrer(true);
                }}
              >
                <input
                  autoFocus
                  value={edition.valeur}
                  maxLength={l.genre === "personne" ? 80 : 500}
                  aria-label={l.texte}
                  onChange={(e) => setEdition({ ...edition, valeur: e.target.value })}
                  className="trait h-10 min-w-0 flex-1 rounded-xl bg-bg px-3 text-[15px] outline-none"
                />
                <button type="submit" className={PLEIN} disabled={!edition.valeur.trim()}>{TC.enregistrer}</button>
                <button type="button" className={CONTOUR} onClick={() => setEdition(null)}>{TC.annuler}</button>
                {souci && <span className={"w-full " + SOUCI}>{souci}</span>}
              </form>
            ) : (
              <div key={`${l.genre}-${l.id}`} className="group flex flex-wrap items-start gap-x-2 gap-y-1 rounded-xl px-2 py-1 hover:bg-hover">
                <span className="min-w-0 flex-1">{l.texte}</span>
                {l.source && <span className="flex-none text-[12.5px] text-muted-ink">{l.source}</span>}
                {l.aConfirmer && <span className="flex-none text-[12.5px] font-semibold text-muted-ink">{TC.aConfirmer}</span>}
                {l.genre === "mission" && missionDe(l.id)?.etat === "acceptee" && <span className="flex-none text-[12.5px] font-semibold">{TC.acceptee}</span>}
                <span className="flex flex-none gap-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100">
                  {l.valeur !== null && (
                    <button type="button" className="text-[13px] font-semibold text-muted-ink" onClick={() => setEdition({ ligne: l, valeur: l.valeur ?? "" })}>
                      {TC.corriger}
                    </button>
                  )}
                  {/* Une mission proposée se refuse sur ses boutons : pas de Retirer, qui ferait presque la même chose. */}
                  {!(l.genre === "mission" && missionDe(l.id)?.etat === "proposee") && (
                    <button type="button" className="text-[13px] font-semibold text-muted-ink" onClick={() => setRetirer(l)}>{TC.retirer}</button>
                  )}
                </span>
                {surEcran && l.genre === "mission" && missionDe(l.id)?.etat === "proposee" && (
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
      <Confirmer
        question={TC.corrigerConfirmer}
        action={TC.enregistrer}
        ouvert={enregistrer}
        fermer={() => setEnregistrer(false)}
        faire={async () => {
          setSouci(null);
          if (edition) {
            const r = await poster("/api/clone/portrait", { genre: edition.ligne.genre, id: edition.ligne.id, valeur: edition.valeur.trim() });
            if (r.ok) setEdition(null);
            else setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
          }
          await relire();
        }}
      />
    </div>
  );
}

/**
 * Le curseur d'un domaine : une jauge à trois positions, sans rond, qui glisse. Rien ne change avant « Enregistrer » et sa
 * confirmation. depart : la position proposée (la suggestion de l'agent, ou le réglage enregistré).
 */
export function Jauge({ domaine, depart, etat, relire, dansLeFil = false }: {
  domaine: string;
  depart: Niveau | null;
  etat: EtatAccueil;
  relire: () => Promise<unknown>;
  dansLeFil?: boolean;
}) {
  const enregistre = etat.autonomie[domaine] ?? null;
  const [choix, setChoix] = useState<Niveau | null>(depart);
  const [ouvert, setOuvert] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const i = choix ? NIVEAUX.indexOf(choix) : -1;
  const nomDomaine = TC.domaines[domaine] ?? domaine;
  return (
    <div className={cadre(dansLeFil)} data-testid={`jauge-${domaine}`}>
      <b>{nomDomaine}</b>
      <div role="radiogroup" aria-label={nomDomaine} className="relative grid grid-cols-3 rounded-full bg-side p-1">
        {i >= 0 && (
          <span
            aria-hidden
            className="absolute top-1 bottom-1 left-1 rounded-full bg-marque transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ width: "calc((100% - 0.5rem) / 3)", transform: `translateX(${i * 100}%)` }}
          />
        )}
        {NIVEAUX.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={choix === n}
            className={"relative z-10 h-10 rounded-full px-2 text-[13.5px] font-semibold transition-colors duration-300 " + (choix === n ? "text-on-marque" : "text-ink")}
            onClick={() => setChoix(n)}
          >
            {TC.niveaux[n]}
          </button>
        ))}
      </div>
      {choix && choix !== enregistre && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={PLEIN} onClick={() => setOuvert(true)}>{TC.enregistrer}</button>
          {souci && <span className={SOUCI}>{souci}</span>}
        </div>
      )}
      <Confirmer
        question={TC.autonomieConfirmer(nomDomaine, choix ? TC.niveaux[choix] : "")}
        action={TC.enregistrer}
        ouvert={ouvert}
        fermer={() => setOuvert(false)}
        faire={async () => {
          setSouci(null);
          if (!(await poster("/api/clone/autonomie", { domaine, niveau: choix })).ok) setSouci(TC.erreurGenerale);
          await relire();
        }}
      />
    </div>
  );
}
