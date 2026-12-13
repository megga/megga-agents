"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { viser } from "@/lib/clone-cible";
import { PREMIER, specialiteDe } from "@/lib/clone-agents";
import { couleurDomaine, domaineDe, FICHES, nomDomaine } from "@/lib/clone-marketplace";
import {
  cleRecentes,
  garderRecente,
  lireRecentes,
  morceaux,
  motsDe,
  noter,
  ranger,
  retirerRecente,
  vueSection,
  type Morceau,
} from "@/lib/clone-recherche";
import { specialiste } from "@/lib/clone-specialistes";
import { TC } from "@/lib/textes-clone";
import { useAgents, VisageAgent } from "./agents";
import { IconeClone } from "./icones";
import { ICONES_SPECIALISTES } from "./icones-specialistes";
import { useProfilClone, VisageClone } from "./mascotte";

// La recherche du logiciel (toile « Logiciel du clone », planche Recherche) : une fenêtre au-dessus des écrans, ouverte par la
// loupe de la barre ou ⌘K / Ctrl+K. Le champ, puis les résultats par sorte, dans l'ordre du logiciel, quelques lignes chacune
// et « Voir les … » ; sans recherche, les dernières recherches, chacune retirable. Les flèches choisissent une ligne, Entrée
// l'ouvre, Échap vide le champ puis ferme. Sur un téléphone (sous 700 px), elle prend l'écran, « Annuler » à côté du champ.
//
// Cette première pièce porte les sortes dont la console a déjà la donnée : les conversations (le clone et ses agents ; un agent
// ouvre sa fiche, faute de conversation par agent) et la Marketplace (la fiche du spécialiste). Les messages et les documents
// (une route du clone à écrire), À valider, le Journal, les Réglages et les Applications viendront chacun avec sa pièce. Le
// résultat choisi ne ressort pas encore à l'écran où il mène : aucune des deux sortes ne le demande dans la planche.

const T = TC.recherche;

type Ligne = {
  cle: string;
  note: number;
  titre: Morceau[];
  sous: Morceau[];
  vis: React.ReactNode;
  /** Une recherche récente : la ligne est simple et se retire. */
  recente?: string;
  aller: Aller;
};
/** Où mène une ligne : lu au clic seulement. */
type Aller = { vers: "clone" } | { vers: "agent"; id: number } | { vers: "marche"; id: string } | { vers: "recente"; r: string };
type Section = { cle: string; titre: string; lignes: Ligne[]; max: number; plafond: number };

const brut = (t: string): Morceau[] => [{ t, m: false }];

/** L'icône 3D d'un spécialiste, par son identifiant de catalogue. */
const icone = (id: string) => {
  const s = specialiste(id);
  return s ? ICONES_SPECIALISTES[s.icone] : undefined;
};

function Texte({ morceaux: l, gras }: { morceaux: Morceau[]; gras: string }) {
  return (
    <>
      {l.map((p, i) =>
        p.m ? (
          <span key={i} className={gras}>
            {p.t}
          </span>
        ) : (
          <span key={i}>{p.t}</span>
        ),
      )}
    </>
  );
}

export default function Recherche({ ouverte, fermer, appel, compte }: {
  ouverte: boolean;
  /** Le compte du titulaire : ses recherches gardées sont rangées sous lui. */
  compte: string;
  fermer: () => void;
  /** Change à chaque demande d'ouverture (⌘K une seconde fois) : le champ reprend le focus et sa recherche est choisie. */
  appel: number;
}) {
  const router = useRouter();
  const { agents, relire, ouvrirFiche, versions } = useAgents();
  const profil = useProfilClone();
  const [q, setQ] = useState("");
  const [actif, setActif] = useState(0);
  const [voir, setVoir] = useState("");
  // Les recherches récentes, relues à chaque ouverture et après chaque retrait.
  const [recentes, setRecentes] = useState<string[]>([]);
  const champ = useRef<HTMLInputElement>(null);
  const liste = useRef<HTMLDivElement>(null);
  // Partir vers un résultat : le focus ne revient pas à la loupe (la planche, fermer(false)).
  const versResultat = useRef(false);
  // Ce qui avait le focus avant l'ouverture (la loupe) : la fiche d'un agent ouverte depuis la recherche y rendra le focus en
  // se fermant, le champ ayant disparu.
  const avant = useRef<HTMLElement | null>(null);
  const defiler = useRef(false);

  // Chaque ouverture repart d'un champ vide, avec les recherches récentes de l'appareil ; la liste des agents est relue si elle
  // manque encore.
  const [ouverteVue, setOuverteVue] = useState(false);
  if (ouverte !== ouverteVue) {
    setOuverteVue(ouverte);
    if (ouverte) {
      setQ("");
      setActif(0);
      setVoir("");
      setRecentes(lireRecentes(stockage(), cleRecentes(compte)));
    }
  }
  useEffect(() => {
    if (ouverte) versResultat.current = false;
  }, [ouverte]);

  useEffect(() => {
    if (ouverte && agents === null) void relire();
  }, [ouverte, agents, relire]);
  // ⌘K une seconde fois, la fenêtre ouverte : le champ reprend le focus, sa recherche choisie.
  useEffect(() => {
    if (!appel) return;
    const el = champ.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.select();
  }, [appel]);

  const mots = useMemo(() => motsDe(q), [q]);

  const sections = useMemo<Section[]>(() => {
    const out: Section[] = [];
    const ajouter = (cle: string, titre: string, items: Ligne[], max: number, plafond = 200) => {
      const lignes = ranger(items);
      if (lignes.length) out.push({ cle, titre, lignes, max, plafond });
    };
    if (mots.length) {
      // Conversations : le clone, puis ses agents (la planche y met aussi les conversations à plusieurs, que le clone n'a pas).
      const nomClone = profil.nom;
      ajouter(
        "convs",
        TC.conversations,
        [
          {
            cle: "clone",
            note: noter(mots, nomClone, TC.votreClone),
            titre: morceaux(mots, nomClone),
            sous: brut(TC.votreClone),
            vis: <VisageClone className="size-9" />,
            aller: { vers: "clone" },
          },
          ...(agents ?? [])
            .filter((a) => a.id !== PREMIER)
            .map((a) => {
              const role = specialiteDe(a);
              return {
                cle: `agent-${a.id}`,
                note: noter(mots, a.prenom, role),
                titre: morceaux(mots, a.prenom),
                sous: brut(role),
                vis: <VisageAgent agent={a} className="size-9" version={versions[a.id]} />,
                aller: { vers: "agent" as const, id: a.id },
              };
            }),
        ],
        4,
      );
      // Marketplace : les spécialistes qu'on peut ajouter ; « Voir plus » s'arrête à 60.
      ajouter(
        "marche",
        TC.marketplace.titre,
        FICHES.map((f) => {
          const k = domaineDe(f.id);
          const src = icone(f.id);
          return {
            cle: `marche-${f.id}`,
            note: noter(mots, f.nom, `${f.phrase} ${nomDomaine(k)}`),
            titre: morceaux(mots, f.nom),
            sous: morceaux(mots, f.phrase),
            vis: (
              <span className="grid size-9 flex-none place-items-center rounded-[10px]" style={{ background: `color-mix(in srgb, ${couleurDomaine(k)} 22%, var(--c-fenetre))` }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- une image fixe, petite, déjà à sa taille */}
                {src && <img src={src} alt="" loading="lazy" decoding="async" draggable={false} className="block size-6 object-contain" />}
              </span>
            ),
            aller: { vers: "marche" as const, id: f.id },
          };
        }),
        3,
        60,
      );
    } else if (recentes.length) {
      out.push({
        cle: "recentes",
        titre: T.recentes,
        max: 5,
        plafond: 5,
        lignes: recentes.map((r) => ({
          cle: `recente-${r}`,
          note: 0,
          titre: brut(r),
          sous: [],
          recente: r,
          vis: (
            <span className="mx-0.5 grid size-8 flex-none place-items-center rounded-[9px] bg-c-champ-5 text-c-texte-2 group-data-[actif]/ligne:bg-c-trait">
              <IconeClone nom="journal" className="size-[18px]" />
            </span>
          ),
          aller: { vers: "recente", r },
        })),
      });
    }
    return out;
  }, [mots, agents, versions, profil.nom, recentes]);

  // Les lignes montrées, numérotées dans l'ordre de l'écran (les flèches les parcourent toutes, d'une section à l'autre).
  const vues = sections.map((s) => {
    const v = vueSection(s.lignes.length, s.max, s.plafond, voir === s.cle);
    return { ...s, vus: s.lignes.slice(0, v.vus), voirN: v.voir };
  });
  const toutes = vues.flatMap((s) => s.vus);
  const n = toutes.length;
  const a = Math.min(actif, Math.max(0, n - 1));
  const aucun = mots.length > 0 && n === 0;

  useEffect(() => {
    if (!defiler.current) return;
    defiler.current = false;
    liste.current?.querySelector(`#rc-o-${a}`)?.scrollIntoView({ block: "nearest" });
  });

  const ecrire = (v: string) => {
    setQ(v);
    setActif(0);
    setVoir("");
  };
  const reprendre = () => champ.current?.focus({ preventScroll: true });

  /** Ouvrir une ligne : une recherche récente revient dans le champ ; un résultat ferme la fenêtre et mène à son écran. */
  const choisir = (x: Aller) => {
    if (x.vers === "recente") {
      ecrire(x.r);
      reprendre();
      return;
    }
    garderRecente(stockage(), cleRecentes(compte), q);
    versResultat.current = true;
    fermer();
    if (x.vers === "clone") router.push("/clone");
    else if (x.vers === "agent") {
      // Sans focus retenu (un clic ne le donne pas à un bouton dans Safari), la loupe le reprend.
      (avant.current ?? document.querySelector<HTMLElement>("[data-loupe]"))?.focus({ preventScroll: true });
      ouvrirFiche(x.id);
    }
    else {
      viser({ ecran: "marketplace", id: x.id });
      router.push("/clone/marketplace");
    }
  };

  const touche = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!n) return;
      defiler.current = true;
      setActif(e.key === "ArrowDown" ? (a + 1) % n : (a - 1 + n) % n);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (!n || e.nativeEvent.isComposing) return;
      const l = toutes[a];
      if (l) choisir(l.aller);
    }
  };

  let k = 0;
  return (
    <Dialog.Root
      open={ouverte}
      onOpenChange={(o, d) => {
        if (o) return;
        // Échap vide d'abord le champ ; une seconde fois, il ferme (la planche).
        if (d.reason === "escape-key" && q) {
          d.cancel();
          ecrire("");
          reprendre();
          return;
        }
        fermer();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[60] bg-[var(--c-voile)] transition-opacity duration-200 ease-[ease] data-ending-style:opacity-0 data-ending-style:duration-160 data-starting-style:opacity-0 max-[700px]:bg-c-fond motion-reduce:transition-none" />
        <Dialog.Popup
          aria-label={T.chercher}
          data-recherche=""
          initialFocus={() => {
            // Le focus est encore hors de la fenêtre : il est lu avant que le champ le prenne.
            const el = document.activeElement;
            avant.current = el instanceof HTMLElement && el !== document.body ? el : null;
            return champ.current;
          }}
          finalFocus={() => !versResultat.current}
          className="logiciel-clone fixed top-[max(48px,11vh)] left-1/2 z-[60] flex max-h-[calc(100%-max(48px,11vh)-32px)] w-[min(640px,calc(100%-32px))] -translate-x-1/2 flex-col overflow-hidden rounded-[22px] bg-c-fenetre text-[15px] leading-6 text-c-texte-2 antialiased shadow-[0_32px_90px_var(--c-ombre),0_2px_10px_var(--c-ombre-2)] outline-none transition-[opacity,translate,scale] duration-240 ease-[cubic-bezier(.22,1,.36,1)] data-ending-style:-translate-y-1 data-ending-style:scale-[.99] data-ending-style:opacity-0 data-ending-style:duration-160 data-ending-style:ease-[ease] data-starting-style:-translate-y-2 data-starting-style:scale-[.985] data-starting-style:opacity-0 max-[700px]:top-0 max-[700px]:left-0 max-[700px]:h-full max-[700px]:max-h-none max-[700px]:w-full max-[700px]:translate-x-0 max-[700px]:rounded-none max-[700px]:bg-c-fond max-[700px]:shadow-none max-[700px]:data-ending-style:translate-y-1.5 max-[700px]:data-ending-style:scale-100 max-[700px]:data-starting-style:translate-y-2.5 max-[700px]:data-starting-style:scale-100 motion-reduce:transition-none"
        >
          <div className="flex flex-none items-center gap-2.5 px-3 pt-3 pb-1.5 max-[700px]:pt-3 max-[700px]:pr-3 max-[700px]:pb-2 max-[700px]:pl-4">
            <div className="relative min-w-0 flex-1">
              <IconeClone nom="chercher" className="pointer-events-none absolute top-1/2 left-4 -mt-2.5 size-5 text-c-texte-3 max-[700px]:left-3.5" />
              <label className="sr-only" htmlFor="rc-q">
                {T.champ}
              </label>
              <input
                ref={champ}
                id="rc-q"
                type="text"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="search"
                placeholder={T.chercher}
                role="combobox"
                aria-autocomplete="list"
                aria-controls="rc-liste"
                aria-expanded={n > 0}
                aria-activedescendant={n > 0 ? `rc-o-${a}` : undefined}
                value={q}
                onChange={(e) => ecrire(e.target.value)}
                onKeyDown={touche}
                className="h-[52px] w-full appearance-none rounded-[26px] border-0 bg-c-champ-5 px-12 font-[inherit] text-[16px] text-c-texte outline-none placeholder:text-c-texte-3 max-[700px]:h-[46px] max-[700px]:rounded-[23px] max-[700px]:px-11"
              />
              {q && (
                <button
                  type="button"
                  aria-label={T.effacer}
                  onClick={() => {
                    ecrire("");
                    reprendre();
                  }}
                  className="absolute top-1/2 right-2.5 -mt-4 grid size-8 place-items-center rounded-full border-0 bg-transparent p-0 text-c-texte-3 hover:bg-c-trait hover:text-c-texte focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-c-texte focus-visible:outline-solid"
                >
                  <IconeClone nom="retirer" className="size-4" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={fermer}
              className="hidden h-11 flex-none border-0 bg-transparent px-1.5 text-[15px] font-medium text-c-texte focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-c-texte focus-visible:outline-solid max-[700px]:block"
            >
              {T.annuler}
            </button>
          </div>
          {n > 0 && (
            <div
              ref={liste}
              id="rc-liste"
              role="listbox"
              aria-label={T.resultats}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pt-1 pb-2.5 [scrollbar-width:none] max-[700px]:px-1.5 max-[700px]:pt-0 max-[700px]:pb-4 [&::-webkit-scrollbar]:hidden"
            >
              {vues.map((s) => (
                <div key={s.cle} role="group" aria-label={s.titre} className="flex flex-col gap-0.5 pt-1.5 [&+&]:pt-2.5">
                  <p aria-hidden="true" className="m-0 px-3 py-1 text-[12.5px] leading-[18px] font-medium text-c-texte-3">
                    {s.titre}
                  </p>
                  {s.vus.map((l) => {
                    const i = k++;
                    const on = i === a;
                    return (
                      <div key={l.cle} className="group/el relative">
                        <div
                          id={`rc-o-${i}`}
                          role="option"
                          aria-selected={on}
                          data-actif={on || undefined}
                          onClick={() => choisir(l.aller)}
                          onPointerMove={() => {
                            if (actif !== i) setActif(i);
                          }}
                          className={`group/ligne flex cursor-pointer items-center gap-3 rounded-[14px] px-3 text-c-texte [-webkit-tap-highlight-color:transparent] pr-12 data-actif:bg-c-champ-5 max-[700px]:min-h-[60px] ${l.recente ? "min-h-11 py-1.5" : "min-h-14 py-2"}`}
                        >
                          {l.vis}
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className={`truncate text-[14.5px] leading-5 text-c-texte ${l.recente ? "font-normal" : "font-medium"}`}>
                              <Texte morceaux={l.titre} gras="rounded-[4px] bg-[color-mix(in_srgb,var(--c-accent)_12%,transparent)] font-[600] text-c-texte [box-decoration-break:clone]" />
                            </span>
                            {l.sous.some((p) => p.t) && (
                              <span className="truncate text-[12.5px] leading-[18px] text-c-texte-2">
                                <Texte morceaux={l.sous} gras="font-[600] text-c-texte" />
                              </span>
                            )}
                          </span>
                        </div>
                        {l.recente !== undefined && (
                          <button
                            type="button"
                            aria-label={T.retirer(l.recente)}
                            onClick={(e) => {
                              e.stopPropagation();
                              retirerRecente(stockage(), cleRecentes(compte), l.recente!);
                              setRecentes(lireRecentes(stockage(), cleRecentes(compte)));
                              setActif(0);
                              reprendre();
                            }}
                            className="absolute top-1/2 right-3 -mt-[15px] grid size-[30px] place-items-center rounded-full border-0 bg-transparent p-0 text-c-texte-3 opacity-0 transition-opacity duration-150 ease-[ease] group-hover/el:opacity-100 hover:bg-c-trait [@media(hover:none)]:opacity-100 hover:text-c-texte focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-c-texte focus-visible:outline-solid"
                          >
                            <IconeClone nom="retirer" className="size-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {s.voirN !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setVoir(s.cle);
                        reprendre();
                      }}
                      className="mb-0.5 ml-1.5 inline-flex h-[34px] items-center gap-0.5 self-start rounded-[40px] border-0 bg-transparent pr-2 pl-2.5 text-[13px] font-medium text-c-texte-2 hover:bg-c-champ-5 hover:text-c-texte focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-c-texte focus-visible:outline-solid"
                    >
                      {s.voirN === "plus" ? T.voirPlus : T.voirLes(s.voirN)}
                      <IconeClone nom="chevronDroite" className="size-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {aucun && (
            <p role="status" className="m-0 px-4 pt-3.5 pb-[22px] text-center text-[14px] leading-5 text-c-texte-3">
              {T.aucun}
            </p>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Le stockage de l'appareil, ou rien s'il est refusé. */
function stockage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}
