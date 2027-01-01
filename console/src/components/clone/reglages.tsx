"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dialog } from "@base-ui/react/dialog";
import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import { TC } from "@/lib/textes-clone";
import { dansReglages, type Ouverture, ouvrirReglages, retirerReglages } from "./depart-reglages";
import { IconeClone } from "./icones";
import { SECTIONS, sectionDe } from "./sections-reglages";

// Les Réglages du logiciel en bento (toile, Logiciel et Reglages ; lot 5 de l'audit) : une grande fenêtre devant l'écran en
// cours, le menu des sections à gauche, la section à droite, qui défile dans sa hauteur. Sur un téléphone, elle prend l'écran :
// le menu d'abord, puis la section, avec son retour. Une route (/clone/reglages/…) : ouverte depuis le logiciel, elle passe
// devant l'écran (route interceptée) et se ferme en revenant en arrière ; ouverte par son adresse, elle se ferme vers la
// conversation. Base UI garde le focus dedans et la ferme à Échap. Chaque réglage n'a qu'une place ; Point du jour
// viendra avec son moteur (Q10). La fenêtre est portée dans un conteneur à elle, dans la page : quand
// Next garde une section quittée en arrière-plan (cacheComponents), il la cache avec elle, au lieu de la laisser devant.

/**
 * Ouverte par son adresse, la fenêtre est la page elle-même : aller d'une section à l'autre recharge alors la page (une
 * navigation douce l'ouvrirait une seconde fois, interceptée, par-dessus). Ouverte depuis le logiciel, on change de section
 * sans rien recharger, et sans ajouter de pas en arrière.
 */
const PleinePage = createContext(false);
export function LienReglages({ href, className, onClick, children, ...attributs }: { href: string; className?: string; onClick?: () => void; children: React.ReactNode } & React.AriaAttributes) {
  const plein = useContext(PleinePage);
  return plein ? (
    <a href={href} className={className} onClick={onClick} {...attributs}>
      {children}
    </a>
  ) : (
    <Link href={href} replace className={className} onClick={onClick} {...attributs}>
      {children}
    </Link>
  );
}

/** Aller ailleurs dans les Réglages depuis un geste (Annuler un changement d'e-mail), comme le ferait un de leurs liens. */
export function useAllerDansReglages() {
  const plein = useContext(PleinePage);
  const router = useRouter();
  return (href: string) => (plein ? window.location.assign(href) : router.replace(href));
}

export function BentoReglages({
  section,
  ouverte,
  sousPage,
  pleinePage,
  cachees = [],
  children,
}: {
  /** La section montrée. */
  section: string;
  /** Une section demandée (sur un téléphone, le menu laisse alors sa place à la section). */
  ouverte: boolean;
  /** Une page dans la section (une application, l'activité du compte) : son nom, et le retour vers la section. */
  sousPage?: string;
  /** Ouverte par son adresse : elle se ferme vers la conversation, pas en arrière. */
  pleinePage: boolean;
  /** Les sections qui n'ont rien à montrer à ce titulaire (Forfait et crédits, paiement coupé) : absentes du menu. */
  cachees?: readonly string[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  // Ils repartent comme ils sont venus (la toile, .lg-voile.sort) : la fenêtre se resserre vers le lien d'où elle est sortie,
  // puis la navigation part, une fois l'animation finie (Base UI l'attend avant onOpenChangeComplete).
  // L'adresse au moment de fermer : si une autre navigation est partie pendant la sortie, la fenêtre ne la défait pas.
  const [sortant, setSortant] = useState(false);
  const fermeeSur = useRef<string | null>(null);
  const fermer = () => {
    if (!sortant) fermeeSur.current = window.location.pathname;
    setSortant(true);
  };
  // Next garde la case des Réglages quand une navigation douce mène ailleurs : la fenêtre n'est ouverte que sur leur adresse,
  // et se rouvre quand l'adresse y revient sans la refaire.
  const ici = dansReglages(usePathname());
  const [iciVu, setIciVu] = useState(ici);
  if (ici !== iciVu) {
    setIciVu(ici);
    if (ici) setSortant(false);
  }
  const partir = () => {
    if (window.location.pathname !== fermeeSur.current) return;
    if (pleinePage) router.push("/clone");
    else router.back();
  };
  // À l'ouverture, avant le premier affichage de la fenêtre : le lien d'où elle grandit, et si elle reprend la section d'avant
  // sans rejouer son entrée. Next peut garder une fenêtre quittée, cachée, et la montrer de nouveau : elle repart alors ouverte.
  const [ouverture, setOuverture] = useState<Ouverture | null>(null);
  // Une fenêtre gardée par Next et rouverte par l'adresse repasse ici (ici redevient vrai) ; seule une fenêtre montrée, en se
  // retirant, fait une reprise de la suivante (une fenêtre déjà fermée, gardée, ne compte pas).
  const fenetre = useRef({});
  const montree = useRef(false);
  useLayoutEffect(() => {
    if (!ici) return;
    const f = fenetre.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lu une fois posée, après le retrait de l'ancienne fenêtre
    setSortant(false);
    setOuverture(ouvrirReglages(f, pleinePage));
    return () => {
      if (montree.current) retirerReglages(f);
    };
  }, [ici, pleinePage]);
  useLayoutEffect(() => {
    montree.current = !sortant && ici;
  });
  const { depart, reprise } = ouverture ?? { depart: null, reprise: false };
  const nom = TC.sectionsReglages[section] ?? "";
  const [conteneur, setConteneur] = useState<HTMLDivElement | null>(null);
  const popup = useRef<HTMLDivElement | null>(null);
  return (
    <PleinePage.Provider value={pleinePage}>
      <div ref={setConteneur} className="contents" />
      {ouverture && (
        <Dialog.Root open={!sortant && ici} onOpenChange={(o) => !o && fermer()} onOpenChangeComplete={(o) => !o && partir()}>
          <Dialog.Portal container={conteneur}>
            <Dialog.Backdrop data-slot="dialog-overlay" data-reglages-voile="" data-reprise={reprise ? "" : undefined} className="fixed inset-0 isolate z-50" />
            <Dialog.Popup
              ref={popup}
              // La fenêtre prend le focus elle-même à l'ouverture : la croix ne porte plus d'anneau, Tab y mène ensuite.
              initialFocus={popup}
              data-slot="dialog-content"
              data-reglages=""
              data-reprise={reprise ? "" : undefined}
              style={depart ? ({ "--depart": depart } as React.CSSProperties) : undefined}
              className="@container fixed top-1/2 left-1/2 z-50 flex h-[min(860px,calc(100dvh-64px))] w-[min(1240px,calc(100%-64px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[26px] bg-c-fond! text-c-texte-2 outline-none max-[700px]:h-dvh max-[700px]:w-full max-[700px]:rounded-none"
            >
            <button
              type="button"
              aria-label={TC.fermerReglages}
              onClick={fermer}
              className="absolute top-[34px] right-4 z-[5] grid size-10 place-items-center rounded-[12px] text-c-texte-3 hover:bg-c-eleve hover:text-c-texte @max-[700px]:top-2.5 @max-[700px]:right-2.5"
            >
              <IconeClone nom="retirer" className="size-[22px]" />
            </button>
            <div className="grid min-h-0 flex-1 grid-cols-[260px_minmax(0,1fr)] gap-8 pt-9 pr-[72px] pb-8 pl-8 @max-[700px]:flex @max-[700px]:flex-col @max-[700px]:gap-0 @max-[700px]:px-4 @max-[700px]:pt-9 @max-[700px]:pb-0">
              <nav aria-label={TC.reglages} className={`flex min-h-0 flex-col gap-0.5 overflow-y-auto [scrollbar-width:none] ${ouverte ? "@max-[700px]:hidden" : ""}`}>
                <Dialog.Title className="m-0 mb-4 ml-3 text-[28px] leading-[35px] font-medium tracking-[-0.84px] text-c-texte @max-[700px]:mt-1 @max-[700px]:mb-3 @max-[700px]:ml-1 @max-[700px]:text-[24px] @max-[700px]:leading-[30px]">
                  {TC.reglages}
                </Dialog.Title>
                {SECTIONS.filter((s) => !cachees.includes(s.id)).map((s) => {
                  const actif = s.id === section;
                  return (
                    <LienReglages
                      key={s.id}
                      href={`/clone/reglages/${s.id}`}
                      aria-current={actif && ouverte ? "page" : undefined}
                      className={`flex h-11 flex-none items-center gap-3 rounded-xl px-3 text-[14.5px] font-medium no-underline @max-[700px]:h-[52px] @max-[700px]:text-c-texte ${actif ? "bg-c-choisi text-c-texte @max-[700px]:bg-transparent" : "text-c-texte-2 hover:bg-c-carte hover:text-c-texte"}`}
                    >
                      <IconeClone nom={s.icone} />
                      {TC.sectionsReglages[s.id]}
                      <IconeClone nom="chevronDroite" className="ml-auto hidden size-4 text-c-texte-3 @max-[700px]:block" />
                    </LienReglages>
                  );
                })}
              </nav>
              <section aria-label={sousPage ?? nom} className={`flex min-h-0 flex-col ${ouverte ? "" : "@max-[700px]:hidden"} @max-[700px]:flex-1`}>
                <LienReglages
                  href={sousPage ? `/clone/reglages/${section}` : "/clone/reglages"}
                  className="-ml-1.5 mb-2 hidden h-10 items-center gap-1.5 self-start rounded-[10px] px-2 text-[15px] font-medium text-c-texte no-underline @max-[700px]:flex"
                >
                  <IconeClone nom="chevronGauche" className="size-[18px]" />
                  {nom}
                </LienReglages>
                <div className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto px-0.5 pt-1 pb-8 [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] @max-[700px]:gap-[22px] @max-[700px]:pb-4">
                  {sousPage && (
                    <div className="flex w-full max-w-[560px] flex-col items-start gap-1.5">
                      <LienReglages
                        href={`/clone/reglages/${section}`}
                        className="-ml-2 flex h-9 items-center gap-1.5 rounded-[10px] pr-2.5 pl-1.5 text-[14px] font-medium text-c-texte-2 no-underline hover:bg-c-carte hover:text-c-texte @max-[700px]:hidden"
                      >
                        <IconeClone nom="chevronGauche" className="size-[18px]" />
                        {nom}
                      </LienReglages>
                      <h2 className="m-0 ml-0.5 text-[22px] leading-7 font-medium tracking-[-0.5px] text-c-texte">{sousPage}</h2>
                    </div>
                )}
                {children}
              </div>
            </section>
          </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
      )}
    </PleinePage.Provider>
  );
}

/**
 * Où s'affiche un état du logiciel (chargement, panne, page introuvable) : Next le pose dans chaque case de la coquille. La
 * coquille dit laquelle : la case des Réglages ouverts par-dessus un écran (« case »), les Réglages ouverts par leur adresse,
 * à la place de l'écran (« page »), ou un écran (null).
 */
export const OuReglages = createContext<"case" | "page" | null>(null);
export const useOuReglages = () => useContext(OuReglages);

/**
 * Un état des Réglages (une panne, une page introuvable) : dans le bento de la section, qui se ferme comme les Réglages.
 * L'abonnement n'y est pas lu : Forfait et crédits n'est pas au menu (paiement coupé, son adresse est introuvable).
 */
export function EtatReglages({ chemin, ou, children }: { chemin: string; ou: "case" | "page"; children: React.ReactNode }) {
  const section = sectionDe(chemin.split("/").slice(3)) ?? "general";
  return (
    <BentoReglages section={section} ouverte pleinePage={ou === "page"} cachees={["forfait"]}>
      {children}
    </BentoReglages>
  );
}
