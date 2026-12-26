// La page interne de référence du design système MEGGA (/interne/design-systeme) : fondations, règles, composants dans
// tous leurs états, mouvement, pièces du logiciel et les huit écrans de l'onboarding. Hors d'Internet : le Worker refuse /interne/.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import "@/design/variables.css";
import "./ds.css";
import { poppins } from "@/app/admin/police";
import { BasculeMode } from "./bascule-mode";
import { Article, K } from "./ecrans";
import { Fondations, Regles } from "./fondations";
import { Gestes } from "./gestes";
import { Logiciel } from "./logiciel";
import { Mouvement } from "./mouvement";
import { MouvementGestes } from "./mouvement-gestes";
import { Planches } from "./planches";
import { DS } from "./textes-page";
import { Voir } from "./voir";

// Le mode vient de l'adresse (?mode=graphite) et se pose avant le premier affichage : rendu bloquant, comme l'accueil.
export const instant = false;

export const metadata: Metadata = { title: DS.titre, robots: { index: false, follow: false } };

export default async function Page({ searchParams }: PageProps<"/interne/design-systeme">) {
  // En production, la page n'existe que si MEGGA_PAGE_DESIGN_SYSTEME vaut 1 (design/README.md), en plus du refus du Worker.
  if (process.env.NODE_ENV === "production" && process.env.MEGGA_PAGE_DESIGN_SYSTEME !== "1") notFound();
  const { mode } = await searchParams;
  const graphite = mode === "graphite";
  const [fondations, regles, composants, mouvement, logiciel, onboarding] = DS.sections;
  return (
    <div className={`ds ${poppins.variable}`} data-ds={graphite ? "graphite" : "clair"}>
      <header className="ds-barre">
        <div className="ds-barre-in">
          <nav className="ds-nav" aria-label={DS.navigation}>
            {DS.sections.map(([id, t]) => <a key={id} href={`#${id}`} data-section={id}>{t}</a>)}
          </nav>
          <BasculeMode graphite={graphite} />
        </div>
      </header>
      <main className="ds-page">
        <h1 className="ds-titre-56">{DS.titre}</h1>
        <section id={fondations[0]} data-section-cible=""><h2 className="ds-titre-30">{fondations[1]}</h2><Fondations /></section>
        <section id={regles[0]} data-section-cible=""><h2 className="ds-titre-30">{regles[1]}</h2><Regles /></section>
        <section id={composants[0]} data-section-cible=""><h2 className="ds-titre-30">{composants[1]}</h2><Planches /></section>
        <section id={mouvement[0]} data-section-cible=""><h2 className="ds-titre-30">{mouvement[1]}</h2><Mouvement /></section>
        <section id={logiciel[0]} data-section-cible=""><h2 className="ds-titre-30">{logiciel[1]}</h2><Logiciel /></section>
        <section id={onboarding[0]} data-section-cible="">
          <h2 className="ds-titre-30">{onboarding[1]}</h2>
          <div className="ds-ecrans">{K.map((s) => <Article key={s.id} s={s} />)}</div>
        </section>
      </main>
      <Voir />
      <Gestes />
      <MouvementGestes />
    </div>
  );
}
