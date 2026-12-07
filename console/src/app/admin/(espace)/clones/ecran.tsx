"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Icone } from "@/components/admin/icones";
import { NotesDossier } from "@/components/admin/note";
import { MarqueDossierOuvert, MarquePagePleine } from "@/components/admin/rail-dossiers";
import type { PageDeClones, Totaux } from "@/lib/admin/clones";
import { nombre } from "@/lib/admin/argent-clones-vue";
import { nomDuPays, nomForfait, repartition, type LigneRepartition } from "@/lib/admin/clones-ecran";
import { TA } from "@/lib/admin/textes";
import { TCA } from "@/lib/admin/textes-clones";
import { TKE } from "@/lib/admin/textes-clones-ecran";
import { GrilleClones } from "./grille";

// L'écran Clones à l'habit de la toile (Clones.dc.html, K-Suivi) : « 1 284 Clones » en tête, la grille au milieu, le résumé à
// droite (Activité, Forfaits, Pays ; repliable), et le dossier d'un clone ouvert par-dessus, au milieu de l'écran sur son voile
// (au téléphone, à la place de la grille). Le dossier s'ouvre par l'adresse (?id=t_…, lu par le serveur) ; il se ferme sans
// relire la page (l'adresse revient à /admin/clones, la grille reste où elle était). Échap ou le voile le ferment aussi.

/**
 * Rien à l'écran : page.tsx le rend avant la garde, pour que le préchargement de la barre connaisse ce module et en fasse venir le
 * code au repos. Ni propriété ni donnée : la garde et tout ce qui est propre au membre restent dans la partie rendue à la requête.
 */
export function PrechargeClones() {
  return null;
}

/** Le dossier fermé : l'adresse revient à la grille, sans relire la page (Next suit history.pushState). */
export const fermerDossier = () => window.history.pushState(null, "", "/admin/clones");

type Tuile = { nom: string; val: string; classe: string };

/** Les tuiles d'Activité (toile) : Actifs aujourd'hui en grand, Inscrits sur 7 jours, Coupés (orange s'il y en a). */
function tuiles(t: Totaux): Tuile[] {
  return [
    { nom: TCA.actifsJour, val: nombre(t.actifs_jour), classe: "large t-turquoise" },
    { nom: TCA.inscrits7j, val: nombre(t.inscrits_7j), classe: "t-violet" },
    { nom: TCA.coupes, val: nombre(t.coupes), classe: t.coupes > 0 ? "t-orange" : "" },
  ];
}

function Section({ titre, children }: { titre: string; children: React.ReactNode }) {
  const [ouvert, setOuvert] = useState(true);
  return (
    <div>
      <button type="button" className="kk-sec" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>
        <span>{titre}</span>
        <span className={"kk-ch" + (ouvert ? "" : " ferme")} aria-hidden>
          <Icone nom="flBas" className="ko-ic" />
        </span>
      </button>
      {ouvert && <div className="kk-sec-corps">{children}</div>}
    </div>
  );
}

function Barres({ lignes }: { lignes: LigneRepartition[] }) {
  return lignes.map((r) => (
    <div key={r.cle} className="kk-l">
      <span>{r.nom}</span>
      <b>{r.n}</b>
      <i>
        <u style={{ width: `${r.part}%` }} />
      </i>
    </div>
  ));
}

function Tuiles({ liste }: { liste: Tuile[] }) {
  return liste.map((t, i) => (
    <div key={t.nom} className={"ko-tuile2 " + t.classe} style={{ animationDelay: `${i * 40}ms` }}>
      <span>{t.nom}</span>
      <b>{t.val}</b>
    </div>
  ));
}

export function EcranClones({ totaux, souci, grille, erreurGrille, forfaits, gerer, ouvert, fiche }: {
  totaux: Totaux | null;
  /** La porte n'a pas rendu les totaux : sa phrase, à la place de la grille. */
  souci: string | null;
  grille: PageDeClones | null;
  erreurGrille: string | null;
  forfaits: { cle: string; nom: string }[];
  gerer: boolean;
  /** L'identifiant du dossier que le serveur a lu (?id=), null sans dossier. */
  ouvert: string | null;
  fiche: React.ReactNode;
}) {
  const router = useRouter();
  const id = useSearchParams().get("id");
  const [replie, setReplie] = useState(false);
  // Le dossier se montre tant que l'adresse est la sienne : fermé, il reste rendu (caché) jusqu'au prochain.
  const montre = !!ouvert && id === ouvert;
  const fermer = fermerDossier;
  const ouvrir = (titulaire: string) => router.push(`/admin/clones?id=${encodeURIComponent(titulaire)}`, { scroll: false });

  useEffect(() => {
    if (!montre) return;
    const echap = (e: KeyboardEvent) => {
      // Une fenêtre ou un menu ouvert par-dessus se ferme d'abord (Base UI le prend) ; ici, le dossier seul.
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("[data-slot=dialog-content],[role=menu]")) fermer();
    };
    document.addEventListener("keydown", echap);
    return () => document.removeEventListener("keydown", echap);
  }, [montre, fermer]);

  const liste = totaux ? tuiles(totaux) : [];
  return (
    <NotesDossier>
      <div className={"kk-ecran" + (montre ? " kk-ouvert" : "")}>
        <MarquePagePleine />
        <div className="kk-page">
          <header className="ko-tete">
            <h1>
              {totaux && <span className="ko-n">{nombre(totaux.titulaires)}</span>}
              <span>{TCA.clones}</span>
            </h1>
          </header>
          <div className="kk-corps-c">
            <button type="button" className="kk-voile" aria-label={TA.fermerDossier} tabIndex={-1} onClick={fermer} />
            <section className="kk-maitre" aria-label={TCA.clones}>
              {totaux && (
                <div className="kk-stats">
                  <Tuiles liste={liste} />
                </div>
              )}
              {souci ? (
                <div className="ko-vide" role="alert">{souci}</div>
              ) : (
                <GrilleClones initiale={grille} erreurInitiale={erreurGrille} forfaits={forfaits} gerer={gerer} onOuvrir={ouvrir} />
              )}
            </section>
            {ouvert && (
              <section className="kk-detail" aria-label={TKE.dossier} aria-hidden={!montre || undefined}>
                {montre && <MarqueDossierOuvert />}
                <button type="button" className="kk-retour" onClick={fermer}>
                  <Icone nom="gauche" className="ko-ic size-[18px]" />
                  {TCA.clones}
                </button>
                {fiche}
              </section>
            )}
          </div>
        </div>
        {totaux && (
          <aside className={"kk-cote" + (replie ? " replie" : "")} aria-label={TKE.resume}>
            <div className="kk-cote-tete">
              <button type="button" className="ko-replier" aria-label={replie ? TKE.deplierResume : TKE.replierResume} aria-expanded={!replie} onClick={() => setReplie((r) => !r)}>
                <Icone nom="panneau" className="ko-ic size-[18px]" />
              </button>
            </div>
            <div className="kk-cote-corps">
              <Section titre={TKE.activite}>
                <div className="ko-tuiles">
                  <Tuiles liste={liste} />
                </div>
              </Section>
              {Object.keys(totaux.par_offre).length > 0 && (
                <Section titre={TA.forfaits}>
                  <Barres lignes={repartition(totaux.par_offre, nomForfait)} />
                </Section>
              )}
              {Object.keys(totaux.par_pays).length > 0 && (
                <Section titre={TCA.pays}>
                  <Barres lignes={repartition(totaux.par_pays, nomDuPays)} />
                </Section>
              )}
            </div>
          </aside>
        )}
      </div>
    </NotesDossier>
  );
}
