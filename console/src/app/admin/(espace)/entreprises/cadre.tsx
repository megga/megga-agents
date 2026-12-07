"use client";

import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { use, useState } from "react";
import { Bandeau } from "@/components/admin/erreurs";
import { Icone, IconeEntreprises } from "@/components/admin/icones";
import { actifSi, EnRoute, FournirBarre, useActif } from "@/components/admin/lien-en-route";
import { BOUTON, BOUTON2, ChampRecherche, TetePage } from "@/components/admin/pieces";
import { NotesDossier } from "@/components/admin/note";
import { MarqueDossierOuvert, MarquePagePleine } from "@/components/admin/rail-dossiers";
import { filtrerCartes, pageDe, tuilesEtat, type CarteEntreprise, type EtatCarte } from "@/lib/admin/entreprises-liste";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";
import { Drapeau, type PaysVu } from "./choix-pays";
import { FiltresEntreprises, type ChoixEntreprises } from "./filtres";

export type { PaysVu } from "./choix-pays";

// La liste des entreprises (toile, Entreprises.dc.html) : la tête « 38 Entreprises », la recherche, les Filtres (état, pays),
// « Nouvelle entreprise » ; les cartes, dix par page ; le résumé des états à droite (au-dessus de la liste au téléphone). Le
// dossier choisi s'ouvre au-dessus d'elle, sur un voile qui le ferme ; au téléphone, il prend tout l'écran. La recherche et
// les filtres se font ici, dans le navigateur, sur une liste déjà bornée au périmètre. La liste arrive en promesse
// (layout.tsx) : lue en même temps que le dossier, et non avant lui. Rien n'est préchargé.

/** La liste lue dans l'atelier (layout.tsx) ; erreur : l'atelier n'a pas répondu ; porteMuette : la porte non plus. */
export type ListeLue = { cartes: CarteEntreprise[]; erreur: string | null; porteMuette: boolean };

/**
 * Rien à l'écran : layout.tsx le rend avant la garde, pour que le préchargement de la barre connaisse ce module et en fasse venir le
 * code au repos. Ni propriété ni donnée : la garde et tout ce qui est propre au membre restent dans la partie rendue à la requête.
 */
export function PrechargeEntreprises() {
  return null;
}

/** Le badge d'état d'une carte, le mot à la couleur de l'état ; plein dans l'en-tête du dossier. */
export function BadgeEtat({ carte, plein = false }: { carte: Pick<CarteEntreprise, "etat" | "badge" | "icone">; plein?: boolean }) {
  return (
    <span className="ken-etat" data-etat={carte.etat} data-plein={plein ? "" : undefined}>
      {carte.icone && <IconeEntreprises nom={carte.icone} className="size-[13px]" />}
      <span>{carte.badge}</span>
    </span>
  );
}

/**
 * Le badge d'un souci qui a une cause (toile, .ken-vers) : un lien vers le Suivi, l'alerte la plus grave ouverte. Dans l'en-tête,
 * « +N » dit combien d'autres alertes attendent ; sur la carte, le badge seul.
 */
export function BadgeCause({ id, carte, plein = false, enPlus = 0 }: { id: string; carte: Pick<CarteEntreprise, "etat" | "badge" | "icone">; plein?: boolean; enPlus?: number }) {
  return (
    <Link
      href={`/admin/entreprises/${encodeURIComponent(id)}?alerte=haut`}
      scroll={false}
      prefetch={false}
      className="ken-etat ken-vers"
      data-etat={carte.etat}
      data-plein={plein ? "" : undefined}
      aria-label={enPlus > 0 ? TA.voirCauseEtAutres(carte.badge, enPlus) : TA.voirCauseDe(carte.badge)}
    >
      {carte.icone && <IconeEntreprises nom={carte.icone} className="size-[13px]" />}
      <span>{carte.badge}</span>
      {enPlus > 0 && (
        <span className="ken-enplus" aria-hidden>
          +{enPlus}
        </span>
      )}
      <Icone nom="droite" className="ken-vers-ch" />
    </Link>
  );
}

function Tuiles({ tuiles }: { tuiles: { etat: EtatCarte; nom: string; n: number }[] }) {
  return tuiles.map((t, i) => (
    <div key={t.etat} className="ken-tuile" data-etat={t.etat} style={{ animationDelay: `${i * 40}ms` }}>
      <span>{t.nom}</span>
      <b>{t.n.toLocaleString("fr-CH")}</b>
    </div>
  ));
}

export function CadreEntreprises({ liste, pays, peutCreer, children }: { liste: Promise<ListeLue>; pays: PaysVu[]; peutCreer: boolean; children: React.ReactNode }) {
  const { cartes, erreur, porteMuette } = use(liste);
  const segment = useSelectedLayoutSegment();
  const choisi = segment ? decodeURIComponent(segment) : null;
  const [recherche, setRecherche] = useState("");
  const [filtres, setFiltres] = useState<ChoixEntreprises>({ etats: [], pays: [] });
  const [demandee, setDemandee] = useState(1);
  const [replie, setReplie] = useState(false);
  const [etatOuvert, setEtatOuvert] = useState(true);
  const [montre, signaler] = useActif<string>(choisi);
  const drapeaux = new Map(pays.map((p) => [p.code, p]));
  const vues = filtrerCartes(cartes, recherche, filtres.etats, filtres.pays);
  const { page, pages, lignes, numeros } = pageDe(vues, demandee);
  const tuiles = tuilesEtat(cartes);
  const aller = (p: number) => setDemandee(p);
  return (
    <NotesDossier>
    <div className="ken">
      <div className="ken-gauche">
        <TetePage titre={TA.entreprises} nombre={cartes.length} />
        <section className="ken-maitre" aria-label={TA.entreprises}>
          <div className="ken-stats">
            <Tuiles tuiles={tuiles} />
          </div>
          <div className="ke-barre">
            <div className="ke-actions">
              <ChampRecherche
                valeur={recherche}
                etiquette={TE.chercherEntreprise}
                indication={TE.chercherEntreprise}
                onChange={(v) => {
                  setRecherche(v);
                  setDemandee(1);
                }}
              />
              <FiltresEntreprises
                pays={pays}
                choisis={filtres}
                onAppliquer={(c) => {
                  setFiltres(c);
                  setDemandee(1);
                }}
              />
              {peutCreer && (
                <Link href="/admin/entreprises?nouveau=1" scroll={false} className={BOUTON}>
                  <Icone nom="plus" className="size-[15px]" />
                  {TE.nouvelleEntreprise}
                </Link>
              )}
            </div>
          </div>
          {(erreur || porteMuette) && (
            <div className="flex flex-none flex-col gap-2 px-7 pb-3">
              {erreur && <Bandeau>{erreur}</Bandeau>}
              {porteMuette && <Bandeau etat="warn">{TA.porteMuette}</Bandeau>}
            </div>
          )}
          <FournirBarre value={signaler}>
            <div className="ken-grille" aria-label={TA.entreprises}>
              {!erreur && lignes.length === 0 && <div className="ko-vide col-span-full">{cartes.length ? TA.aucunClientTrouve : TA.videClients}</div>}
              {lignes.map((c, i) => {
                const p = c.pays ? drapeaux.get(c.pays) : undefined;
                return (
                  <div
                    key={c.id}
                    className="ken-carte"
                    style={{ animationDelay: `${i * 30}ms` }}
                    data-actif={actifSi(c.id === montre)}
                  >
                    <Link
                      href={`/admin/entreprises/${encodeURIComponent(c.id)}`}
                      prefetch={false}
                      scroll={false}
                      className="ken-carte-lien"
                      aria-label={c.nom}
                      aria-current={c.id === choisi ? "page" : undefined}
                    >
                      <EnRoute cle={c.id} />
                    </Link>
                    <span className="ken-ava" aria-hidden>
                      {c.ini}
                    </span>
                    <span className="ken-cnom">{c.nom}</span>
                    {c.agent && <span className="ken-agent">{c.agent}</span>}
                    {c.etat !== "forme" && (
                      <span className="ken-badges">{c.cause ? <BadgeCause id={c.id} carte={c} /> : <BadgeEtat carte={c} />}</span>
                    )}
                    {p && (
                      <span className="ken-pied">
                        <span className="ken-pays">
                          <Drapeau src={p.drap} />
                          <span>{p.nom}</span>
                        </span>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </FournirBarre>
          {pages > 1 && (
            <nav className="ken-pages" aria-label={TA.pages}>
              <button type="button" className={BOUTON2} disabled={page <= 1} onClick={() => aller(page - 1)}>
                {TA.precedente}
              </button>
              <span className="ken-nums">
                {numeros.map((n) => (
                  <button key={n} type="button" aria-current={n === page ? "page" : undefined} onClick={() => aller(n)}>
                    {n}
                  </button>
                ))}
              </span>
              <span className="ken-page-n">{TE.pageSur(page, pages)}</span>
              <button type="button" className={BOUTON2} disabled={page >= pages} onClick={() => aller(page + 1)}>
                {TA.suivante}
              </button>
            </nav>
          )}
        </section>
      </div>
      <aside className="ken-cote" aria-label={TE.resume} data-replie={replie ? "" : undefined}>
        <div className="ken-cote-tete">
          <button type="button" className="ko-replier" aria-label={replie ? TE.deplierResume : TE.replierResume} aria-expanded={!replie} onClick={() => setReplie((r) => !r)}>
            <Icone nom="panneau" className="size-[18px]" />
          </button>
        </div>
        <div className="ken-cote-corps">
          <button type="button" className="ken-sec" aria-expanded={etatOuvert} onClick={() => setEtatOuvert((o) => !o)}>
            <span>{TE.etat}</span>
            <span className="ken-ch" data-ferme={etatOuvert ? undefined : ""} aria-hidden>
              <IconeEntreprises nom="flBas" className="size-4" />
            </span>
          </button>
          {etatOuvert && (
            <div className="ken-sec-corps">
              <div className="ken-tuiles">
                <Tuiles tuiles={tuiles} />
              </div>
            </div>
          )}
        </div>
      </aside>
      {choisi && (
        <>
          <MarqueDossierOuvert />
          <Link href="/admin/entreprises" scroll={false} className="ken-voile" aria-label={TA.fermerDossier} tabIndex={-1} />
        </>
      )}
      {children}
      <MarquePagePleine />
    </div>
    </NotesDossier>
  );
}
