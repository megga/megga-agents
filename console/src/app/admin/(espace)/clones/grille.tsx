"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { Icone } from "@/components/admin/icones";
import { useNote } from "@/components/admin/note";
import { BOUTON2, ChampRecherche, Filtres, MenuLigne, type ChoixFiltres, type GesteLigne, type GroupeFiltres } from "@/components/admin/pieces";
import type { CarteClone, PageDeClones } from "@/lib/admin/clones";
import { initiales, jour, nomDuPays, nomForfait } from "@/lib/admin/clones-ecran";
import { TA } from "@/lib/admin/textes";
import { TCA } from "@/lib/admin/textes-clones";
import { TKE } from "@/lib/admin/textes-clones-ecran";
import { FenetreQuestion, type Question } from "./question";

// La grille des clones (toile, K-Suivi) : la recherche par un morceau d'e-mail, envoyée à la validation (Entrée) et jamais à
// chaque frappe ; les Filtres (État, Forfait, Inscription) ; 9 cartes par page (e-mail, inscription, forfait, pays) et leur
// « … » (Suivi, puis Couper un clone actif ou Relancer un clone coupé, derrière leur question) ; la barre de pages. La page
// part en POST (/api/admin/clones/liste) : un morceau d'adresse ne s'écrit jamais dans l'adresse de la page. Une réponse
// arrivée après une plus récente est ignorée.

type Demande = { q: string; page: number; filtres: ChoixFiltres };
const DEPART: Demande = { q: "", page: 1, filtres: {} };

const lirePage = (d: Demande) =>
  envoyer<PageDeClones>("/api/admin/clones/liste", "POST", {
    q: d.q,
    page: d.page,
    etats: d.filtres.etat ?? [],
    forfaits: d.filtres.forfait ?? [],
    inscription: d.filtres.inscription ?? [],
  });

/** Le visage d'une carte ou d'un dossier : les initiales de l'adresse, l'icône d'une personne sans adresse connue ici. */
export function Visage({ courriel, etat }: { courriel: string | null; etat?: string }) {
  return (
    <span className="kk-ava" title={etat}>
      <span className="kk-ini" aria-hidden>
        {courriel ? initiales(courriel) : <Icone nom="utilisateur" className="ko-ic" />}
      </span>
    </span>
  );
}

const NOM_ETAT = { actif: TCA.actif, inactif: TKE.inactif, coupe: TKE.coupe } as const;

export function GrilleClones({ initiale, erreurInitiale, forfaits, gerer, onOuvrir }: {
  /** La première page, lue par le serveur ; null : à lire ici (le dossier était ouvert à l'arrivée). */
  initiale: PageDeClones | null;
  erreurInitiale: string | null;
  forfaits: { cle: string; nom: string }[];
  /** clones.gerer : le « … » des cartes (couper, relancer). */
  gerer: boolean;
  onOuvrir: (titulaire: string) => void;
}) {
  const router = useRouter();
  const dire = useNote();
  const [grille, setGrille] = useState<PageDeClones | null>(initiale);
  const [erreur, setErreur] = useState<string | null>(erreurInitiale);
  const [saisie, setSaisie] = useState("");
  const [demande, setDemande] = useState<Demande>(DEPART);
  const [question, setQuestion] = useState<Question | null>(null);
  const numero = useRef(0);

  /** La page demandée ; seule la réponse à la dernière demande s'affiche. */
  function lire(d: Demande) {
    const n = ++numero.current;
    lirePage(d).then(
      (g) => {
        if (n !== numero.current) return;
        setGrille(g);
        setErreur(null);
      },
      (e: unknown) => {
        if (n !== numero.current) return;
        setGrille(null);
        setErreur(refusDe(e).erreur);
      },
    );
  }
  function aller(d: Demande) {
    setReprendre(false); // une autre page demandée : la page 1 rendue au serveur ne la remplace pas
    setDemande(d);
    lire(d);
  }

  // Le dossier ouvert à l'arrivée : la grille derrière lui se lit ici, une fois.
  const aLire = !initiale && !erreurInitiale;
  useEffect(() => {
    if (aLire) lire(DEPART);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une seule fois, à l'arrivée
  }, []);

  const groupes: GroupeFiltres[] = [
    { cle: "etat", nom: TCA.etat, choix: [{ cle: "actif", nom: TCA.actif }, { cle: "inactif", nom: TKE.inactif }, { cle: "coupe", nom: TKE.coupe }] },
    { cle: "forfait", nom: TA.forfait, choix: forfaits },
    { cle: "inscription", nom: TKE.inscription, choix: [{ cle: "semaine", nom: TKE.cetteSemaine }, { cle: "mois", nom: TKE.ceMois }] },
  ];

  // Après un geste sur la première page sans filtre, router.refresh() rend déjà cette page au serveur (une lecture comptée) :
  // la grille la reprend de là, sans la relire ici une seconde fois.
  const [reprendre, setReprendre] = useState(false);
  const [rendue, setRendue] = useState(initiale);
  if (rendue !== initiale) {
    setRendue(initiale);
    if (reprendre) {
      setReprendre(false);
      setGrille(initiale);
      setErreur(erreurInitiale);
    }
  }

  /** Un geste fait sur une carte : la page relue (sa carte change d'état), les totaux du résumé aussi, puis le toast. */
  const apres = (texte: string | null) => {
    // Le serveur ne rend la grille que sans dossier ouvert (initiale) ; sinon, elle se relit ici.
    const auDepart = initiale !== null && !demande.q && demande.page === 1 && !Object.values(demande.filtres).some((l) => l.length > 0);
    if (auDepart) setReprendre(true);
    else lire(demande);
    router.refresh();
    if (texte) dire(texte);
  };
  const adresse = (c: CarteClone) => `/api/admin/clones/${encodeURIComponent(c.titulaire)}`;
  function gestes(c: CarteClone): GesteLigne[] {
    const l: GesteLigne[] = [{ texte: TA.suivi, icone: "travail", faire: () => onOuvrir(c.titulaire) }];
    if (c.etat === "coupe")
      l.push("separation", {
        texte: TCA.relancer,
        icone: "relancer",
        faire: () =>
          setQuestion({
            titre: TCA.relancerTitre,
            apercu: TCA.relancerEffet,
            oui: TCA.relancer,
            faire: async () => {
              await envoyer(`${adresse(c)}/relancer`, "POST", { geste: "demander" });
              apres(TKE.relanceDemandee);
            },
          }),
      });
    else
      l.push("separation", {
        texte: TCA.couper,
        icone: "alimentation",
        rouge: true,
        faire: () =>
          setQuestion({
            titre: TCA.couperTitre,
            apercu: TCA.couperEffet,
            oui: TCA.couper,
            faire: async () => {
              await envoyer(`${adresse(c)}/couper`, "POST", {});
              apres(TCA.coupe);
            },
          }),
      });
    return l;
  }

  const pages = grille?.pages ?? 1;
  const page = grille?.page ?? demande.page;
  const premier = Math.max(1, Math.min(page - 1, pages - 3));
  return (
    <>
      <div className="ke-barre">
        <div className="ke-actions">
          <form
            role="search"
            className="kk-form"
            onSubmit={(e) => {
              e.preventDefault();
              aller({ ...demande, q: saisie.trim(), page: 1 });
            }}
          >
            <ChampRecherche
              valeur={saisie}
              etiquette={TKE.chercherEmail}
              indication={TKE.indicationEmail}
              onChange={(v) => {
                setSaisie(v);
                // Le champ vidé (sa croix) rend toute la grille ; un morceau ne part qu'à la validation.
                if (!v && demande.q) aller({ ...demande, q: "", page: 1 });
              }}
            />
          </form>
          <Filtres groupes={groupes} choisis={demande.filtres} aGauche onAppliquer={(filtres) => aller({ ...demande, filtres, page: 1 })} />
        </div>
      </div>
      <div className="ke-grille" role="list" aria-label={TCA.clones}>
        {erreur ? (
          <div className="ko-vide" role="alert">{erreur}</div>
        ) : grille && grille.cartes.length === 0 ? (
          <div className="ko-vide">{TKE.aucunResultat}</div>
        ) : (
          grille?.cartes.map((c, i) => {
            const nom = c.courriel ?? c.titulaire;
            return (
              <div key={c.titulaire} className="ke-carte" role="listitem" style={{ animationDelay: `${i * 30}ms` }}>
                {gerer && (
                  <div className="ke-gestes">
                    <MenuLigne nom={TKE.gestesPour(nom)} gestes={gestes(c)} />
                  </div>
                )}
                <button type="button" className="ke-choisir" onClick={() => onOuvrir(c.titulaire)}>
                  <Visage courriel={c.courriel} etat={NOM_ETAT[c.etat]} />
                  <span className="ke-cnom">
                    {nom}
                    <span className="sr-only">, {NOM_ETAT[c.etat]}</span>
                  </span>
                  <span className="ke-agent">{TKE.inscritLe(jour(c.inscrit_le))}</span>
                </button>
                <div className="ke-badges">
                  <span className="ko-badge">{nomForfait(c.offre)}</span>
                </div>
                <div className="ke-pied">
                  <span className="ke-pays">{nomDuPays(c.pays)}</span>
                </div>
              </div>
            );
          })
        )}
      </div>
      {grille && pages > 1 && (
        <nav className="ke-pages kk-pages" aria-label={TA.pages}>
          {page > 1 && (
            <button type="button" className={BOUTON2 + " ke-prec"} onClick={() => aller({ ...demande, page: page - 1 })}>
              {TA.precedente}
            </button>
          )}
          <span className="ke-page-n">{TA.pageSur(page, pages)}</span>
          <span className="kk-nums">
            {Array.from({ length: Math.min(4, pages) }, (_, i) => premier + i).map((n) => (
              <button key={n} type="button" aria-current={n === page ? "page" : undefined} onClick={() => aller({ ...demande, page: n })}>
                {n}
              </button>
            ))}
          </span>
          {page < pages && (
            <button type="button" className={BOUTON2 + " ke-suiv"} onClick={() => aller({ ...demande, page: page + 1 })}>
              {TA.suivante}
            </button>
          )}
        </nav>
      )}
      <FenetreQuestion question={question} onFermer={() => setQuestion(null)} />
    </>
  );
}
