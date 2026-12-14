"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAgents } from "@/components/clone/agents";
import { useCible } from "@/lib/clone-cible";
import { ActionsFenetre, BOUTON, BOUTON2, BOUTON2_FEN, Fenetre } from "@/components/clone/fenetre";
import { ICONES_FICHE } from "@/components/clone/icones-fiche";
import { ICONES_SPECIALISTES } from "@/components/clone/icones-specialistes";
import {
  couleurDomaine,
  DOMAINES,
  domaineDe,
  FICHES,
  type FicheMarketplace,
  ficheDe,
  fichesVisibles,
  nomCommePrenom,
  nomDomaine,
  POUR_VOUS,
  questionAjout,
} from "@/lib/clone-marketplace";
import { specialiste } from "@/lib/clone-specialistes";
import { TC } from "@/lib/textes-clone";

// La Marketplace (toile « Logiciel du clone », planche Marketplace) : l'en-tête (titre, compte, « Chercher un métier »), les
// puces des domaines, « Pour vous » en grand puis « Tous les spécialistes » en grille, la fiche d'un spécialiste à droite et
// la confirmation de l'ajout. « Ajouter » crée l'agent par la route des agents (POST /api/clone/agents) : son prénom est le
// nom du métier, sa spécialité le spécialiste du catalogue, son image l'icône du métier, comme la planche. Un spécialiste
// déjà dans l'équipe (un agent qui porte son identifiant de catalogue) montre « Ouvrir » : la conversation, sa fiche
// ouverte (il n'y a pas encore de conversation par agent). La liste des agents est celle de la coquille, relue par la route.
//
// Écarts voulus. La planche n'a pas d'anglais à servir : la console est en français. Au téléphone, la planche ne dessine pas
// la fiche ; elle couvre l'écran (sous 700 px, le cadre). Un nom de métier qui ne peut pas être un prénom (trois sur 283)
// ouvre « Nouvel agent », la spécialité déjà choisie. Un refus de la route se dit dans la fenêtre (la planche n'en a pas).

const T = TC.marketplace;

/** L'icône 3D d'un spécialiste, par son identifiant de catalogue. */
const icone = (id: string) => {
  const s = specialiste(id);
  return s ? ICONES_SPECIALISTES[s.icone] : undefined;
};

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

function Tuile({ id, grande = false, fiche = false }: { id: string; grande?: boolean; fiche?: boolean }) {
  const src = icone(id);
  const c = couleurDomaine(domaineDe(id));
  const taille = fiche
    ? "mb-2.5 size-20 rounded-[22px]"
    : grande
      ? `size-[72px] rounded-2xl @min-[1100px]:group-data-[avec-fiche]/page:size-14 @max-[700px]:size-14 @max-[700px]:rounded-[14px]`
      : `size-14 rounded-2xl @max-[700px]:size-12 @max-[700px]:rounded-[14px]`;
  return (
    <span
      className={`relative grid flex-none place-items-center ${taille}`}
      // Grande, la tuile est pleine : son encre mêlée à la teinte de sa carte (celle de « Pour vous », plus bas).
      style={{ background: grande ? `color-mix(in srgb, var(--c-tuile-grande) var(--c-mix-tuile-grande), color-mix(in srgb, ${c} var(--c-mix-fort), var(--c-carte)))` : `color-mix(in srgb, ${c} 22%, var(--c-eleve))` }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- une image fixe, petite, déjà à sa taille */}
      {src && <img src={src} alt="" loading="lazy" decoding="async" draggable={false} className="h-[74%] w-[74%] object-contain select-none" />}
    </span>
  );
}

/** « Ajouter » ou « Ouvrir », sur une carte, une grande carte ou au pied de la fiche. */
function Geste({ f, pris, lue, douteux = false, ajouter, ouvrir, pied = false, grande = false }: { f: FicheMarketplace; pris: number | undefined; /** La liste des agents est-elle lue ? Sans elle, rien ne dit qui est déjà dans l'équipe. */ lue: boolean; /** Un ajout de ce spécialiste est parti sans réponse claire. */ douteux?: boolean; ajouter: (f: FicheMarketplace) => void; ouvrir: (id: number) => void; pied?: boolean; grande?: boolean }) {
  const place = pied ? "w-full" : `pointer-events-auto relative ${grande ? "mt-1.5 self-start" : ""}`;
  if (pris !== undefined)
    return (
      <Link
        href="/clone"
        aria-label={`${T.ouvrir} ${f.nom}`}
        onClick={(e) => {
          // Un nouvel onglet (Ctrl, Cmd, Maj, bouton du milieu) : la fiche ne s'ouvre pas dans celui-ci.
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          ouvrir(pris);
        }}
        className={pied ? `${BOUTON2} ${place}` : `inline-flex h-9 flex-none items-center rounded-full bg-c-champ px-3 text-[14px] font-medium whitespace-nowrap text-c-texte no-underline transition-colors ${grande ? "" : "group-hover/carte:bg-c-trait group-data-[on]/carte:bg-c-trait"} ${place}`}
      >
        {T.ouvrir}
      </Link>
    );
  return (
    <button type="button" onClick={() => ajouter(f)} disabled={!lue || douteux} aria-label={`${T.ajouter} ${f.nom}`} className={`${BOUTON} ${place}`}>
      {T.ajouter}
    </button>
  );
}

export function EcranMarketplace() {
  const { agents, relire, creer, ouvrirFiche, ouvrirCreation } = useAgents();
  const [domaine, setDomaine] = useState("tous");
  const [q, setQ] = useState("");
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [demande, setDemande] = useState<FicheMarketplace | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const fiche = useRef<HTMLElement>(null);
  // La fiche couvre-t-elle l'écran (téléphone, cadre étroit) ? La page derrière devient alors inerte.
  const [couvre, setCouvre] = useState(false);
  // La dernière demande, gardée pour que la fenêtre ne se vide pas pendant qu'elle se referme.
  const [montree, setMontree] = useState<FicheMarketplace | null>(null);
  // Les spécialistes dont l'ajout est parti sans réponse claire (l'agent a pu naître) : pas de second envoi tant que la page
  // n'est pas rechargée ; dès que la liste relue le montre, il n'est plus douteux.
  const [douteux, setDouteux] = useState<ReadonlySet<string>>(() => new Set());
  const recherche = useRef<HTMLInputElement>(null);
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

  const visibles = useMemo(() => fichesVisibles(domaine, q), [domaine, q]);
  const aUne = domaine === "tous" && !q.trim();
  // « Pour vous » au-dessus : ses spécialistes ne se répètent pas en tête de la grille.
  const cartes = aUne ? visibles.filter((f) => !POUR_VOUS.includes(f.id)) : visibles;
  const une = POUR_VOUS.map(ficheDe).filter((f): f is FicheMarketplace => !!f);
  const X = ouverte ? ficheDe(ouverte) : undefined;

  useEffect(() => {
    if (!X) return;
    const el = fiche.current;
    el?.focus({ preventScroll: true });
    // Seule la fiche qui couvre toute la largeur (téléphone) rend la page inerte ; en surimpression à droite, la page reste
    // utilisable (une autre carte change la fiche).
    const mesurer = () => setCouvre(!!el && !!el.parentElement && el.offsetWidth >= el.parentElement.clientWidth - 1);
    mesurer();
    window.addEventListener("resize", mesurer);
    return () => window.removeEventListener("resize", mesurer);
  }, [X]);

  // Le spécialiste demandé est entré dans l'équipe (la liste relue après un délai dépassé le montre) : la demande tombe, et la
  // fenêtre ne se rouvre pas si l'agent est supprimé plus tard (un état ajusté pendant le rendu, sans effet).
  if (demande && pris.has(demande.id)) {
    setDemande(null);
    setSouci(null);
  }
  // Un ajout douteux qui a abouti (la liste relue le montre) n'est plus douteux : s'il est supprimé plus tard, il se rajoute.
  if ([...douteux].some((id) => pris.has(id))) setDouteux(new Set([...douteux].filter((id) => !pris.has(id))));

  /** Fermer la fiche et rendre le focus au bouton qui l'a ouverte. */
  const fermerFiche = () => {
    const id = ouverte;
    setOuverte(null);
    setCouvre(false);
    // La carte d'origine a pu disparaître (recherche, puce) : le focus va alors au champ de recherche.
    if (id) requestAnimationFrame(() => (document.querySelector<HTMLElement>(`[data-voir="${CSS.escape(id)}"]`) ?? recherche.current)?.focus({ preventScroll: true }));
  };

  const ajouter = (f: FicheMarketplace) => {
    if (!nomCommePrenom(f.nom)) {
      ouvrirCreation(f.id);
      return;
    }
    setSouci(null);
    setMontree(f);
    setDemande(f);
  };
  const ouvrir = (id: number) => ouvrirFiche(id);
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

  const voir = (f: FicheMarketplace) => setOuverte(f.id);
  // Un spécialiste choisi dans la recherche : sa fiche s'ouvre (la planche Recherche, versEcran('Marketplace')).
  useCible("marketplace", (id) => {
    if (ficheDe(id)) setOuverte(id);
  });

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <div
        data-avec-fiche={X ? "" : undefined}
        inert={couvre || undefined}
        className={`group/page mx-auto flex min-h-0 w-full max-w-[1080px] min-w-0 flex-1 flex-col gap-[18px] px-10 pt-8 @max-[700px]:gap-3 @max-[700px]:px-4 @max-[700px]:pt-1`}
      >
        <div className={`flex flex-none items-center gap-4 @min-[1100px]:group-data-[avec-fiche]/page:flex-wrap @max-[700px]:flex-wrap @min-[700px]:mb-0.5`}>
          <h1 className={`m-0 text-[28px] leading-[35px] font-medium tracking-[-0.84px] text-c-texte @max-[700px]:text-[24px] @max-[700px]:leading-[30px]`}>{T.titre}</h1>
          <span className="text-[14px] text-c-texte-3">{T.compte(FICHES.length)}</span>
          <label
            className={`ml-auto flex h-11 w-[320px] items-center gap-2.5 rounded-full bg-c-carte px-4 text-c-texte-2 [html:not(.souris)_&:has(input:focus-visible)]:shadow-[inset_0_0_0_var(--fin)_var(--c-texte-3)] @min-[1100px]:group-data-[avec-fiche]/page:ml-0 @min-[1100px]:group-data-[avec-fiche]/page:w-full @min-[700px]:-my-[4.5px] @max-[700px]:m-0 @max-[700px]:w-full`}
          >
            <svg width="18" height="18" viewBox="-64 -64 640 640" aria-hidden="true" className="block flex-none">
              <path
                fill="currentColor"
                d="M416 208c0 45.9-14.9 88.3-40 122.7l126.6 126.7c12.5 12.5 12.5 32.8 0 45.3s-32.8 12.5-45.3 0L330.7 376c-34.4 25.2-76.8 40-122.7 40C93.1 416 0 322.9 0 208S93.1 0 208 0s208 93.1 208 208M208 352a144 144 0 1 0 0-288a144 144 0 1 0 0 288"
              />
            </svg>
            <input
              type="text"
              autoComplete="off"
              placeholder={T.chercher}
              aria-label={T.chercher}
              ref={recherche}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="min-w-0 flex-1 border-0 bg-transparent text-[14.5px] text-c-texte outline-none placeholder:text-c-texte-3"
            />
          </label>
        </div>

        <div role="group" aria-label={T.domaines} className="flex flex-none gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {["tous", ...DOMAINES].map((k) => {
            const on = domaine === k;
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() => setDomaine(k)}
                className={`h-9 flex-none cursor-pointer rounded-full border-0 px-3.5 text-[14px] font-medium whitespace-nowrap ${on ? "bg-c-accent text-white" : "bg-c-carte text-c-texte-2 hover:text-c-texte"}`}
              >
                {k === "tous" ? T.tous : nomDomaine(k)}
              </button>
            );
          })}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pb-8 [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin]">
          {aUne && (
            <>
              <section className="mb-6 flex flex-col gap-3">
                <h2 className="m-0 text-[18px] leading-6 font-[600] text-c-texte">{T.pourVous}</h2>
                <div className={`grid grid-cols-3 gap-3 @max-[700px]:grid-cols-1 @max-[700px]:gap-2`}>
                  {une.map((f) => {
                    const on = ouverte === f.id;
                    return (
                      <div
                        key={f.id}
                        data-on={on ? "" : undefined}
                        className={`group/carte relative flex min-w-0 gap-4 rounded-[20px] p-5 transition-[filter] duration-200 hover:brightness-[1.07] data-[on]:brightness-[1.14] @min-[1100px]:group-data-[avec-fiche]/page:flex-col @max-[700px]:gap-3 @max-[700px]:p-3.5`}
                        style={{ background: `color-mix(in srgb, ${couleurDomaine(domaineDe(f.id))} var(--c-mix-fort), var(--c-carte))` }}
                      >
                        <button type="button" data-voir={f.id} aria-label={T.voir(f.nom)} onClick={() => voir(f)} className="absolute inset-0 cursor-pointer rounded-[inherit] border-0 bg-transparent p-0" />
                        <span className="pointer-events-none relative">
                          <Tuile id={f.id} grande />
                        </span>
                        <div className="pointer-events-none relative flex min-w-0 flex-col gap-1.5">
                          <b className="text-[17px] leading-[22px] font-[600] text-c-texte">{f.nom}</b>
                          <span className="text-[13.5px] leading-[19px] text-[var(--c-texte-15)]">{f.phrase}</span>
                          <Geste f={f} pris={pris.get(f.id)} lue={lue} douteux={douteux.has(f.id)} ajouter={ajouter} ouvrir={ouvrir} grande />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
              <h2 className="m-0 mb-3 text-[18px] leading-6 font-[600] text-c-texte">{T.tousSpecialistes}</h2>
            </>
          )}
          <div className={`grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3 @max-[700px]:grid-cols-2 @max-[700px]:gap-2`}>
            {cartes.map((f) => {
              const on = ouverte === f.id;
              return (
                <div
                  key={f.id}
                  data-on={on ? "" : undefined}
                  className={`group/carte relative flex min-w-0 flex-col gap-2.5 rounded-[18px] bg-c-carte p-[18px] transition-colors duration-200 hover:bg-c-eleve data-[on]:bg-[var(--c-champ-2)] @max-[700px]:gap-2 @max-[700px]:p-3.5`}
                >
                  <button type="button" data-voir={f.id} aria-label={T.voir(f.nom)} onClick={() => voir(f)} className="absolute inset-0 cursor-pointer rounded-[inherit] border-0 bg-transparent p-0" />
                  <span className="pointer-events-none relative">
                    <Tuile id={f.id} />
                  </span>
                  <b className="pointer-events-none relative text-[15.5px] leading-[21px] font-[600] text-c-texte">{f.nom}</b>
                  <span className="pointer-events-none relative flex-1 text-[13px] leading-[19px] text-c-texte-2">{f.phrase}</span>
                  <div className="pointer-events-none relative flex items-center justify-between gap-2">
                    <span className="truncate text-[12px] text-c-texte-3">{nomDomaine(domaineDe(f.id))}</span>
                    <Geste f={f} pris={pris.get(f.id)} lue={lue} douteux={douteux.has(f.id)} ajouter={ajouter} ouvrir={ouvrir} />
                  </div>
                </div>
              );
            })}
          </div>
          {visibles.length === 0 && <p className="my-[1em] py-10 text-center text-c-texte-3">{T.vide}</p>}
        </div>
      </div>

      {X && (
        <aside
          ref={fiche}
          tabIndex={-1}
          aria-label={X.nom}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              fermerFiche();
            }
          }}
          className={`relative flex w-[380px] flex-none flex-col overflow-hidden rounded-3xl bg-c-carte outline-none @max-[1100px]:absolute @max-[1100px]:inset-y-0 @max-[1100px]:right-0 @max-[1100px]:z-10 @max-[1100px]:shadow-[0_18px_36px_var(--c-ombre-2)] @max-[700px]:left-0 @max-[700px]:w-auto @max-[700px]:rounded-none @max-[700px]:shadow-none`}
        >
          <button
            type="button"
            aria-label={T.fermer}
            onClick={fermerFiche}
            className="absolute top-1 right-2 z-[1] grid size-10 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-c-texte-2 hover:bg-c-champ hover:text-c-texte"
          >
            <svg width="18" height="18" viewBox="-128 -64 640 640" aria-hidden="true" className="block flex-none">
              <path
                fill="currentColor"
                d="M342.6 150.6c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L192 210.7L86.6 105.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3L146.7 256L41.4 361.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L192 301.3l105.4 105.3c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L237.3 256z"
              />
            </svg>
          </button>
          <div className={`flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto px-6 pt-12 pb-6 [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] @max-[700px]:px-4 @max-[700px]:pt-14 @max-[700px]:pb-4`}>
            <div className="flex flex-col items-center gap-1 text-center">
              <Tuile id={X.id} fiche />
              <h2 className="m-0 text-[20px] leading-[26px] font-medium tracking-[-0.4px] text-c-texte">{X.nom}</h2>
              <span className="text-[13px] leading-[18px] text-c-texte-3">{nomDomaine(domaineDe(X.id))}</span>
              {X.accroche && <p className="m-0 mt-2.5 max-w-[300px] text-[14.5px] leading-[22px] text-[var(--c-texte-15)]">{X.accroche}</p>}
            </div>
            {X.fait.length > 0 && (
              <section>
                <h3 className="m-0 mb-3 text-[13px] leading-[18px] font-medium text-c-texte-3">{T.fait}</h3>
                <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                  {X.fait.map((a) => {
                    const ico = a.icone ? ICONES_FICHE[a.icone] : undefined;
                    return (
                      <li key={a.texte} className="flex items-center gap-3 text-[14px] leading-5 text-c-texte">
                        {ico && (
                          <span className="grid size-8 flex-none place-items-center rounded-[10px]" style={{ background: couleurDomaine(domaineDe(X.id)) }}>
                            <svg viewBox={ico.vb} aria-hidden="true" className="block size-[18px] flex-none">
                              <path fill="#FFFFFF" d={ico.d} />
                            </svg>
                          </span>
                        )}
                        <span>{a.texte}</span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            {X.methode.length > 0 && (
              <section>
                <h3 className="m-0 mb-3 text-[13px] leading-[18px] font-medium text-c-texte-3">{T.methode}</h3>
                <ol className="m-0 flex list-none flex-col gap-3 p-0">
                  {X.methode.map((t, i) => (
                    <li key={t} className="flex items-start gap-3 text-[14px] leading-5 text-c-texte">
                      <span className="grid size-5 flex-none place-items-center rounded-full bg-c-champ text-[11px] leading-none font-[600] text-c-texte-2">{i + 1}</span>
                      <span>{t}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {X.quand.length > 0 && (
              <section>
                <h3 className="m-0 mb-3 text-[13px] leading-[18px] font-medium text-c-texte-3">{T.quand}</h3>
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {X.quand.map((t) => (
                    <li key={t} className="rounded-xl bg-c-eleve px-3.5 py-2.5 text-[14px] leading-5 text-c-texte">
                      {t}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
          <div className={`flex flex-none px-6 pt-4 pb-5 @max-[700px]:px-4 @max-[700px]:pt-3 @max-[700px]:pb-4`}>
            <Geste f={X} pris={pris.get(X.id)} lue={lue} douteux={douteux.has(X.id)} ajouter={ajouter} ouvrir={ouvrir} pied />
          </div>
        </aside>
      )}

      <Fenetre ouvert={!!demande} fermer={() => !envoi && setDemande(null)} titre={montree ? questionAjout(montree.nom) : ""}>
        {montree && icone(montree.id) && (
          // eslint-disable-next-line @next/next/no-img-element -- une image fixe, petite, déjà à sa taille
          <img src={icone(montree.id)} alt="" width={64} height={64} className="order-first size-16 object-contain" />
        )}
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
    </div>
  );
}
