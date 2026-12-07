"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Icone } from "@/components/admin/icones";
import { MarquePagePleine } from "@/components/admin/rail-dossiers";
import type { Devise } from "@/lib/admin/argent-devises";
import { adresseArgent, type Qui, type VueArgent } from "@/lib/admin/argent-ecran";
import { TA } from "@/lib/admin/textes";
import { TAG } from "@/lib/admin/textes-argent";

// L'écran Argent (toile Console MEGGA, Argent.dc.html assemblé dans Console.dc.html, 06.12.2026) : la tête (« Argent » et
// la bascule Entreprises / Clones), la colonne de la vue, et le panneau de droite (la navigation Mois, Forfaits, Tarifs,
// Parrainage, puis les cartes de la vue), qui se replie. « Tout voir » ouvre une page à part, à la place de l'écran, avec
// « Retour à Argent ». Sous 1100 de large, la toile cache le panneau : ici la navigation passe en pilules sous la tête et
// les cartes du panneau sous la vue. Chaque page de la vue rend l'écran entier (page.tsx, forfaits, tarifs, parrainage),
// lu par le serveur ; seuls le panneau replié et la page « Tout voir » ouverte vivent dans le navigateur.

const NOMS_VUES: Record<VueArgent, string> = { mois: TA.mois, forfaits: TA.forfaits, tarifs: TA.tarifs, parrainage: TAG.parrainage };

/** Une page « Tout voir » : son titre, le nombre de ses lignes devant (s'il y en a un), son contenu rendu par le serveur. */
export type PageToutVoir = {
  titre: string;
  nombre?: number;
  contenu: React.ReactNode;
  /** Le contenu pose lui-même sa carte (les rentrées, avec le dossier d'une facture à côté). */
  nu?: boolean;
};

const ToutVoir = createContext<(cle: string) => void>(() => {});

/** « Tout voir » d'une carte (ou un autre mot, comme « Coût par poste ») : ouvre sa page (pages de EcranArgent). */
export function BoutonToutVoir({ page, texte = TAG.toutVoir, classe = "ag-voir" }: { page: string; texte?: string; classe?: string }) {
  const ouvrir = useContext(ToutVoir);
  return (
    <button type="button" className={"ko-lien " + classe} onClick={() => ouvrir(page)}>
      {texte}
    </button>
  );
}

/** La devise de lecture des totaux du mois (toile : en haut d'Argent, une liste dessinée) : chaque choix est une adresse (?devise=). */
export type ChoixLecture = { code: Devise; choix: { code: Devise; href: string }[] };

function DeviseDeLecture({ code, choix }: ChoixLecture) {
  const [ouvert, setOuvert] = useState(false);
  useEffect(() => {
    if (!ouvert) return;
    const echap = (e: KeyboardEvent) => e.key === "Escape" && setOuvert(false);
    document.addEventListener("keydown", echap);
    return () => document.removeEventListener("keydown", echap);
  }, [ouvert]);
  return (
    <div className="ko-plus ag-dl">
      <button type="button" className="ko-btn2 ag-dl-choix" aria-label={TAG.deviseDeLecture} aria-haspopup="listbox" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>
        <span>{code}</span>
        <Icone nom="droite" className="size-[14px]" />
      </button>
      {ouvert && (
        <>
          <button type="button" className="ko-fond" aria-label={TAG.fermerLaListe} tabIndex={-1} onClick={() => setOuvert(false)} />
          <div className="ko-menu ag-dl-menu" role="listbox" aria-label={TAG.deviseDeLecture}>
            {choix.map((c) => (
              <Link key={c.code} href={c.href} prefetch={false} role="option" aria-selected={c.code === code} className="ko-menu-geste"
                data-choisi={c.code === code ? "" : undefined} onClick={() => setOuvert(false)}>
                {c.code}
                {c.code === code && <Icone nom="ok" className="ag-coche size-[14px]" />}
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function EcranArgent({ qui, vue, bascule, vues, devise, panneau, pages = {}, lecture, children }: {
  qui: Qui;
  vue: VueArgent;
  /** La bascule Entreprises / Clones (bascule() d'argent-ecran.ts) ; vide avec un seul côté ouvert. */
  bascule: { qui: Qui; href: string }[];
  /** Les vues ouvertes du côté montré, dans l'ordre de la navigation. */
  vues: VueArgent[];
  /** La devise de lecture de l'adresse (?devise=), gardée par chaque lien de la navigation. */
  devise?: Devise | null;
  /** Les cartes du panneau, sous la navigation. */
  panneau?: React.ReactNode;
  pages?: Record<string, PageToutVoir>;
  /** La devise de lecture, sur le mois des entreprises seulement (ses totaux). */
  lecture?: ChoixLecture;
  children: React.ReactNode;
}) {
  const [replie, setReplie] = useState(false);
  const [ouverte, setOuverte] = useState<string | null>(null);
  const page = ouverte ? pages[ouverte] : undefined;
  const fermer = useCallback(() => setOuverte(null), []);
  // Changer de côté referme la page ouverte : chaque page rend l'écran avec key={qui} (une autre vue est une autre page).
  useEffect(() => {
    if (!page) return;
    const echap = (e: KeyboardEvent) => e.key === "Escape" && fermer();
    document.addEventListener("keydown", echap);
    return () => document.removeEventListener("keydown", echap);
  }, [page, fermer]);

  const navigation = (classe: string) => (
    <nav className={classe} aria-label={TA.argent}>
      {vues.map((v) => (
        <Link key={v} href={adresseArgent(v, qui, devise)} prefetch={false} aria-current={v === vue ? "page" : undefined} data-actif={v === vue ? "" : undefined}>
          {NOMS_VUES[v]}
        </Link>
      ))}
    </nav>
  );

  return (
    <ToutVoir.Provider value={setOuverte}>
      <MarquePagePleine />
      {page ? (
        <section className="ag-pj" aria-label={page.titre}>
          <header className="ko-tete ag-pj-tete">
            <h1>
              {page.nombre !== undefined && <span className="ko-n">{TA.nombre(page.nombre)}</span>}
              <span>{page.titre}</span>
            </h1>
            <button type="button" className="ko-btn2 ml-auto" onClick={fermer}>
              {TAG.retourArgent}
            </button>
          </header>
          <div className="ag-pj-corps">
            {page.nu ? page.contenu : <div className="ag-pj-pan">{page.contenu}</div>}
          </div>
        </section>
      ) : (
        <div className="ag-ecran">
          <div className="ag-page">
            <header className="ko-tete">
              <h1>{TA.argent}</h1>
              {lecture && <div className="ml-auto"><DeviseDeLecture {...lecture} /></div>}
              {bascule.length > 1 && (
                <nav className={"ko-glisse" + (lecture ? "" : " ml-auto")} aria-label={TAG.qui}>
                  {bascule.map((c) => (
                    <Link key={c.qui} href={c.href} prefetch={false} aria-current={c.qui === qui ? "page" : undefined} data-actif={c.qui === qui ? "" : undefined}>
                      {c.qui === "entreprises" ? TA.entreprises : TA.clones}
                    </Link>
                  ))}
                </nav>
              )}
            </header>
            {vues.length > 1 && navigation("ko-glisse ag-nav-tel")}
            <div className="ag-corps">{children}</div>
          </div>
          <aside className="ag-cote" data-replie={replie ? "" : undefined} aria-label={TA.argent}>
            <div className="ag-tete">
              <button type="button" className="ko-replier" aria-label={replie ? TAG.deplierPanneau : TAG.replierPanneau} aria-expanded={!replie} onClick={() => setReplie((r) => !r)}>
                <Icone nom="panneau" />
              </button>
            </div>
            <div className="ag-cote-corps">
              {vues.length > 1 && navigation("ag-nav")}
              {panneau}
            </div>
          </aside>
        </div>
      )}
    </ToutVoir.Provider>
  );
}
