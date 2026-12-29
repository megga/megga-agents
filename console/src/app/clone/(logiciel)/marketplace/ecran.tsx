"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAgents } from "@/components/clone/agents";
import { ActionsFenetre, BOUTON, BOUTON2_FEN, Fenetre } from "@/components/clone/fenetre";
import { auSens, FAMILLES, type FicheMarketplace, familleConnue, ficheDe, metiersMontres, nomCommePrenom, pourVous, questionAjout, rayonDe } from "@/lib/clone-marketplace";
import { TC } from "@/lib/textes-clone";
import { Fiche, useDerniere } from "./fiche";
import { Carte, type Equipe, Icone, icone, Ligne } from "./metier";

// La Marketplace (toile « Logiciel du clone », planche Marketplace allégée, 20.12.2026) : l'en-tête (titre, « Chercher un
// métier »), « Pour vous », puis un rayon par famille. « Tout voir » ouvre une famille, avec les puces. L'adresse dit la famille
// et la fiche ouvertes (?famille=, ?fiche=), chacune avec son pas en arrière. « Ajouter » crée l'agent par la route des agents
// (POST /api/clone/agents) : son prénom est le nom du métier, sa spécialité le spécialiste du catalogue, son image l'icône du
// métier, comme la planche. Un spécialiste déjà parmi les agents (un agent qui porte son identifiant de catalogue) montre
// « Ouvrir » : sa conversation (docs/clones-et-agents.md, lot 2). La liste des agents est celle de la coquille, relue par la
// route.
//
// Écarts voulus. « Ajouter » se voit toujours sur les trois cartes (la planche le cache jusqu'au survol). La recherche porte sur
// tout le catalogue et cache les puces (la planche filtre dans la famille ouverte). La fiche dit la famille, pas la catégorie du
// catalogue. Un nom de métier qui ne peut pas être un prénom (trois sur 283) ouvre « Nouvel agent », la spécialité déjà
// choisie. Un refus de la route se dit dans la fenêtre (la planche n'en a pas).

const T = TC.marketplace;
const CHEMIN = "/clone/marketplace";
/** La fiche que nomme une adresse ; un identifiant inconnu n'en nomme aucune. */
const ficheNommee = (p: { get(cle: string): string | null } | null) => ficheDe(p?.get("fiche") ?? "") ?? null;

/** L'icône du métier, envoyée comme image importée de l'agent (WebP, quelques Ko). */
async function imageDuMetier(id: string): Promise<{ type: string; image: string } | null> {
  const src = icone(id);
  if (!src) return null;
  try {
    const r = await fetch(src);
    if (!r.ok) return null;
    const b = await r.blob();
    if (b.type !== "image/webp") return null;
    const d = await new Promise<string>((ok, ko) => {
      const f = new FileReader();
      f.onload = () => ok(String(f.result));
      f.onerror = () => ko(f.error);
      f.readAsDataURL(b);
    });
    const image = d.slice(d.indexOf(",") + 1);
    return image ? { type: "image/webp", image } : null;
  } catch {
    return null;
  }
}

/** Un titre et ses métiers (la toile, .mpl-rayon) ; le rayon d'une famille porte « Tout voir ». */
function Rayon({ titre, famille, toutVoir, children }: { titre: string; famille?: string; toutVoir?: () => void; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}titre`} data-rayon={famille} className="mb-8">
      <div className="mb-2 flex min-h-9 items-center justify-between gap-4 pl-3">
        <h2 id={`${id}titre`} className="m-0 min-w-0 text-[18px] leading-6 font-[600] text-c-texte">
          {titre}
        </h2>
        {toutVoir && (
          <button
            id={`${id}voir`}
            type="button"
            aria-labelledby={`${id}voir ${id}titre`}
            onClick={toutVoir}
            className="h-9 flex-none rounded-[10px] border-0 bg-transparent px-3 text-[14px] font-medium text-c-texte-2 transition-colors duration-150 hover:bg-c-carte hover:text-c-texte focus-visible:-outline-offset-2 motion-reduce:transition-none"
          >
            {T.toutVoir}
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

/** La question de l'ajout : le nom du métier reste entier tant qu'une ligne lui suffit. */
function Question({ nom }: { nom: string }) {
  const [geste, metier, suite] = questionAjout(nom);
  return (
    <>
      {geste} <span className="inline-block">{auSens(metier, "nom")}</span> <span className="inline-block">{suite}</span>
    </>
  );
}

/** Deux colonnes, et les trois cartes de front, seulement si la liste a la place : 720 px. */
const LIGNES = "m-0 grid list-none grid-cols-1 gap-x-2 gap-y-1 p-0 @min-[720px]/liste:grid-cols-2";
const CARTES = "m-0 grid list-none grid-cols-1 gap-2 px-3 py-0 @min-[720px]/liste:grid-cols-3 @min-[720px]/liste:gap-3";

export function EcranMarketplace({ profession }: { /** Ce que fait le titulaire, pour « Pour vous » : sa clé, ou null. */ profession: string | null }) {
  const { agents, relire, creer, ouvrirCreation } = useAgents();
  const [q, setQ] = useState("");
  const [ouverte, setOuverte] = useState<FicheMarketplace | null>(null);
  const [demande, setDemande] = useState<FicheMarketplace | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  // Les spécialistes dont l'ajout est parti sans réponse claire (l'agent a pu naître) : pas de second envoi tant que la page
  // n'est pas rechargée ; dès que la liste relue le montre, il n'est plus douteux.
  const [douteux, setDouteux] = useState<ReadonlySet<string>>(() => new Set());
  const champ = useRef<HTMLInputElement>(null);
  const puces = useRef<HTMLDivElement>(null);
  const zone = useRef<HTMLDivElement>(null);
  const lue = agents !== null;

  // La liste des agents pas encore lue (ou en panne) : relue, « Ajouter » attend qu'elle arrive.
  useEffect(() => {
    if (!lue) void relire();
  }, [lue, relire]);

  // Les spécialistes déjà dans l'équipe : un agent qui porte son identifiant de catalogue (le premier trouvé).
  const pris = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of agents ?? []) if (a.specialite && "catalogue" in a.specialite && !m.has(a.specialite.catalogue)) m.set(a.specialite.catalogue, a.id);
    return m;
  }, [agents]);

  // La famille ouverte est celle de l'adresse. Les Réglages, qui passent devant l'écran, ont la leur : la dernière famille reste.
  const params = useSearchParams();
  const demandee = familleConnue(params?.get("famille"));
  const ici = usePathname() === CHEMIN;
  const [famille, setFamille] = useState(demandee);
  if (ici && demandee !== famille) {
    setFamille(demandee);
    setQ("");
  }
  // La fiche aussi. Un geste l'ouvre ou la ferme tout de suite, et Next suit l'adresse un instant après : seule une adresse qui
  // change compte alors. Pendant l'envoi d'un ajout, rien ne se ferme.
  const nommee = ici ? ficheNommee(params) : null;
  const [suivie, setSuivie] = useState<FicheMarketplace | null>(null);
  if (nommee !== suivie && !(ici && envoi)) {
    setSuivie(nommee);
    setOuverte(nommee);
  }
  // L'écran quitté (Next le garde, caché, avec son état) : ses fenêtres se ferment.
  if (!ici && (ouverte || demande)) {
    setOuverte(null);
    setDemande(null);
  }

  // « Pour vous » : choisis une fois les agents lus, les trois restent les mêmes tant qu'on ne quitte pas l'écran.
  const [trois, setTrois] = useState<readonly FicheMarketplace[] | null>(null);
  if (ici && lue && !trois) setTrois(pourVous(pris, profession));
  const une = trois ?? pourVous(pris, profession);

  // Le spécialiste demandé est entré dans l'équipe (la liste relue après un délai dépassé le montre) : la demande tombe, et la
  // fenêtre ne se rouvre pas si l'agent est supprimé plus tard (un état ajusté pendant le rendu, sans effet).
  if (demande && pris.has(demande.id)) {
    setDemande(null);
    setSouci(null);
  }
  // Un ajout douteux qui a abouti (la liste relue le montre) n'est plus douteux : s'il est supprimé plus tard, il se rajoute.
  if ([...douteux].some((id) => pris.has(id))) setDouteux(new Set([...douteux].filter((id) => !pris.has(id))));

  const motif = q.trim();
  // Ce que la liste montrait, et la hauteur où l'on en était quand le champ s'est rempli.
  const vu = useRef({ famille, motif });
  const hauteur = useRef(0);
  // L'écran vient de paraître, ou de reparaître.
  const arrivee = useRef(true);
  useLayoutEffect(() => {
    const z = zone.current;
    const p = puces.current;
    const avant = vu.current;
    const arrive = arrivee.current;
    const autre = avant.famille !== famille || avant.motif !== motif;
    vu.current = { famille, motif };
    arrivee.current = false;
    if (!z || !(arrive || autre)) return;
    const puce = p?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (p && puce) p.scrollLeft = puce.offsetLeft - (p.clientWidth - puce.offsetWidth) / 2;
    if (!autre) return;
    if (avant.famille === famille) {
      // La recherche commence en haut ; le champ vidé, on retrouve sa place.
      z.scrollTop = motif ? 0 : hauteur.current;
      return;
    }
    // « Tous » revient au rayon de la famille quittée.
    const rayon = famille || arrive ? null : z.querySelector(`[data-rayon="${avant.famille}"]`);
    z.scrollTop = rayon ? z.scrollTop + rayon.getBoundingClientRect().top - z.getBoundingClientRect().top : 0;
    // Une fiche ouverte du même pas (un saut dans l'historique) garde le focus.
    if (!arrive && !ouverte) (rayon?.querySelector("button") ?? puce)?.focus({ preventScroll: true });
  }, [famille, motif, ouverte]);

  /** « Tout voir » ajoute un pas en arrière ; d'une puce à l'autre, l'adresse est remplacée. */
  const ouvrirFamille = (cle: string) => {
    const adresse = `${CHEMIN}?famille=${cle}`;
    if (!famille) window.history.pushState({ rayon: true }, "", adresse);
    else window.history.replaceState(window.history.state?.rayon ? { rayon: true } : null, "", adresse);
  };
  /** « Tous » : le retour en arrière ; une famille ouverte par son adresse n'a rien derrière elle. */
  const voirTous = () => {
    if (window.history.state?.rayon) window.history.back();
    else window.history.replaceState(null, "", CHEMIN);
  };

  /** L'adresse de la liste, celle que laisse une fiche fermée. */
  const liste = famille ? `${CHEMIN}?famille=${famille}` : CHEMIN;
  /** Ouvrir une fiche ajoute un pas en arrière. */
  const voir = (f: FicheMarketplace) => {
    setOuverte(f);
    window.history.pushState({ fiche: true }, "", `${liste}${famille ? "&" : "?"}fiche=${f.id}`);
  };
  /** La fermer y revient ; ouverte par son adresse, elle n'a pas la liste derrière elle. */
  const fermer = () => {
    setOuverte(null);
    if (window.history.state?.fiche) window.history.back();
    else window.history.replaceState(null, "", liste);
  };

  /** La ligne d'un métier, si la liste le montre. */
  const ligneDe = (id: string) => zone.current?.querySelector<HTMLElement>(`[data-voir="${CSS.escape(id)}"]`);

  const ajouter = (f: FicheMarketplace) => {
    if (!nomCommePrenom(f.nom)) {
      if (ouverte) {
        // « Nouvel agent » s'ouvre sous le voile de la fiche, qui se ferme, et rend le focus à ce qui l'avait : la ligne.
        (ligneDe(f.id) ?? champ.current)?.focus({ preventScroll: true });
        fermer();
      }
      ouvrirCreation(f.id);
      return;
    }
    setSouci(null);
    setDemande(f);
  };
  const confirmer = async () => {
    const d = demande;
    if (!d || envoi || douteux.has(d.id) || !lue || pris.has(d.id)) return;
    setEnvoi(true);
    setSouci(null);
    try {
      const image = (await imageDuMetier(d.id)) ?? { mascotte: "Zephi" };
      const r = await creer({ prenom: d.nom, specialite: { catalogue: d.id }, image });
      if (!r.ok) {
        setSouci(r.erreur);
        // Délai dépassé ou panne : l'agent a pu naître quand même. `creer` relit déjà la liste ; s'il est né, la demande tombe.
        if (r.douteux) setDouteux((x) => new Set(x).add(d.id));
        return;
      }
      setDemande(null);
    } finally {
      setEnvoi(false);
    }
  };

  // L'agent ajouté, « Ajouter » n'est plus là pour reprendre le focus : il va à « Ouvrir », dans la fiche si elle est ouverte.
  const demandeVue = useRef<string | null>(null);
  useEffect(() => {
    const id = demandeVue.current;
    demandeVue.current = demande?.id ?? null;
    if (id && !demande && pris.has(id)) [...document.querySelectorAll<HTMLElement>(`[data-ouvrir="${CSS.escape(id)}"]`)].at(-1)?.focus({ preventScroll: true });
  }, [demande, pris]);

  // Quitter l'écran oublie les trois de « Pour vous » et la fiche suivie : à son retour, ils se choisissent de nouveau, et la
  // fiche est celle de l'adresse.
  useLayoutEffect(
    () => () => {
      arrivee.current = true;
      setTrois(null);
      setSuivie(null);
    },
    [],
  );

  // Le retour du navigateur montre la fiche de son adresse, ou la ferme, et ferme la question.
  useEffect(() => {
    if (envoi) return;
    const retour = () => {
      setOuverte(ficheNommee(new URLSearchParams(window.location.search)));
      setDemande(null);
    };
    window.addEventListener("popstate", retour);
    return () => window.removeEventListener("popstate", retour);
  }, [envoi]);

  const equipe: Equipe = { pris, lue, douteux, ajouter };
  const metiers = metiersMontres(famille, motif);
  const lignes = (l: readonly FicheMarketplace[]) =>
    l.length > 0 && (
      <ul className={LIGNES}>
        {l.map((f) => (
          <Ligne key={f.id} f={f} choisi={ouverte === f} voir={voir} equipe={equipe} />
        ))}
      </ul>
    );
  const posee = useDerniere(demande);
  const question = (
    <Fenetre ouvert={!!demande} fermer={() => !envoi && setDemande(null)} titre={posee && <Question nom={posee.nom} />}>
      {posee && <Icone id={posee.id} className="order-first size-16" />}
      {souci && (
        <p role="status" className="m-0 text-[14px] leading-5 text-[var(--c-rouge-texte)]">
          {souci}
        </p>
      )}
      <ActionsFenetre>
        <button type="button" onClick={() => setDemande(null)} disabled={envoi} className={BOUTON2_FEN}>
          {T.annuler}
        </button>
        <button type="button" onClick={() => void confirmer()} disabled={envoi || (!!demande && douteux.has(demande.id))} className={BOUTON}>
          {T.ajouter}
        </button>
      </ActionsFenetre>
    </Fenetre>
  );

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[1080px] flex-1 flex-col gap-[18px] px-10 pt-8 @max-[700px]:gap-3 @max-[700px]:px-4 @max-[700px]:pt-1">
      <div className="flex flex-none items-center gap-4 @max-[700px]:flex-wrap @min-[700px]:mb-0.5">
        <h1 className="m-0 text-[28px] leading-[35px] font-medium tracking-[-0.84px] text-c-texte @max-[700px]:text-[24px] @max-[700px]:leading-[30px]">{T.titre}</h1>
        <label className="ml-auto flex h-11 w-[320px] items-center gap-2.5 rounded-full bg-c-carte px-4 text-c-texte-2 @min-[700px]:-my-[4.5px] @max-[700px]:m-0 @max-[700px]:w-full [html:not(.souris)_&:has(input:focus-visible)]:shadow-[inset_0_0_0_1px_var(--c-accent)]">
          <svg width="18" height="18" viewBox="-64 -64 640 640" aria-hidden="true" className="block flex-none">
            <path
              fill="currentColor"
              d="M416 208c0 45.9-14.9 88.3-40 122.7l126.6 126.7c12.5 12.5 12.5 32.8 0 45.3s-32.8 12.5-45.3 0L330.7 376c-34.4 25.2-76.8 40-122.7 40C93.1 416 0 322.9 0 208S93.1 0 208 0s208 93.1 208 208M208 352a144 144 0 1 0 0-288a144 144 0 1 0 0 288"
            />
          </svg>
          {/* 16 px au toucher : en dessous, un téléphone agrandit la page en entrant dans le champ. */}
          <input
            ref={champ}
            type="text"
            autoComplete="off"
            placeholder={T.chercher}
            aria-label={T.chercher}
            value={q}
            onChange={(e) => {
              if (!motif) hauteur.current = zone.current?.scrollTop ?? 0;
              setQ(e.target.value);
            }}
            className="min-w-0 flex-1 border-0 bg-transparent text-[14.5px] text-c-texte outline-none placeholder:text-c-texte-2 pointer-coarse:text-[16px]"
          />
        </label>
      </div>

      {famille && !motif && (
        <div ref={puces} role="group" aria-label={T.domaines} className="relative -mx-1 -mt-1 -mb-0.5 flex flex-none gap-1.5 overflow-x-auto p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {[null, ...FAMILLES.map((x) => x.cle)].map((cle) => (
            <button
              key={cle}
              type="button"
              aria-pressed={cle === famille}
              onClick={() => (cle ? ouvrirFamille(cle) : voirTous())}
              className={`h-9 flex-none rounded-[10px] border-0 px-3.5 text-[14px] font-medium whitespace-nowrap ${cle === famille ? "bg-c-choisi text-c-texte" : "bg-c-carte text-c-texte-2 hover:text-c-texte"}`}
            >
              {cle ? T.familles[cle] : T.tous}
            </button>
          ))}
        </div>
      )}

      <div
        ref={zone}
        className="@container/liste -mx-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-8 [scrollbar-color:var(--c-trait)_transparent] [scrollbar-gutter:stable] [scrollbar-width:thin]"
      >
        {metiers ? (
          lignes(metiers)
        ) : (
          <>
            {une.length > 0 && (
              <Rayon titre={T.pourVous}>
                <ul className={CARTES}>
                  {une.map((f) => (
                    <Carte key={f.id} f={f} choisi={ouverte === f} voir={voir} equipe={equipe} />
                  ))}
                </ul>
              </Rayon>
            )}
            {FAMILLES.map(({ cle }) => (
              <Rayon key={cle} titre={auSens(T.familles[cle] ?? "")} famille={cle} toutVoir={() => ouvrirFamille(cle)}>
                {lignes(rayonDe(cle, une))}
              </Rayon>
            ))}
          </>
        )}
        <p role="status" className="m-0 text-center text-c-texte-3 not-empty:my-[1em] not-empty:py-10">
          {metiers?.length === 0 && T.vide}
        </p>
      </div>

      {/* Démontées avec l'écran quitté : une fenêtre ne se referme pas tant qu'il est caché, elle reparaîtrait à son retour. */}
      {ici && (
        <>
          <Fiche f={ouverte} equipe={equipe} cachee={!!demande} fermer={fermer} partir={() => setOuverte(null)} retour={(id) => ligneDe(id) ?? champ.current}>
            {ouverte && question}
          </Fiche>
          {!ouverte && question}
        </>
      )}
    </div>
  );
}
