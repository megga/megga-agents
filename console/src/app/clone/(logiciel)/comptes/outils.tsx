"use client";

import { useEffect, useState } from "react";
import { type AvisCle, applicationDe } from "@/lib/clone-cle";
import { logoAdmis, type OutilVu, type ServeurOutils } from "@/lib/clone-outils";
import { TC } from "@/lib/textes-clone";
import { Tuile } from "../connexion";
import { avisRetour, FenetreCle } from "../fenetre-cle";
import { cadre, Confirmer, CONTOUR, lireJson, PLEIN, PLEIN_BLEU, poster } from "../gestes";

// Les outils tiers dans Mes comptes (lots C4.6a et C4.6b du clone) : les serveurs du catalogue de MEGGA, à brancher en se
// connectant chez l'éditeur ; une liste qui a changé, montrée outil par outil avant d'être acceptée ; retirer. Chaque geste
// passe par une confirmation (règle de Julien).

type Geste = { g: "brancher" | "rebrancher" | "accepter" | "retirer"; s: ServeurOutils };

const QUESTIONS: Record<Geste["g"], (nom: string) => string> = {
  brancher: TC.brancherConfirmer,
  rebrancher: TC.rebrancherConfirmer,
  accepter: TC.accepterListeConfirmer,
  retirer: TC.retirerServeurConfirmer,
};
const ACTIONS: Record<Geste["g"], (nom: string) => string> = {
  brancher: () => TC.connecter,
  rebrancher: () => TC.reconnecter,
  accepter: () => TC.accepter,
  retirer: () => TC.retirer,
};

/**
 * Ce que l'état d'un serveur ajoute à son nom : rien quand un bouton ou la liste des changements le dit déjà (Brancher,
 * Rebrancher, Accepter).
 */
function etat(s: ServeurOutils): string | null {
  // Une application à clé (sous-lot 26.8) : « Connectée », jamais rien de sa clé ; après un refus de la clé, « Accès expiré ».
  if (s.champs && s.etat === "actif" && !s.changements) return TC.connectee;
  if (s.champs && s.etat === "a_rebrancher") return TC.accesExpire;
  if (s.etat === "actif") return TC.nOutils(s.outils);
  if (s.etat === "pause" && !s.changements) return TC.outilAChange;
  if (s.etat === "hors_catalogue") return TC.horsCatalogue;
  return null;
}

/** Des outils nouveaux ou changés : leur nom, et ce qu'ils disent faire. */
export function Outils({ titre, outils }: { titre: string; outils: OutilVu[] }) {
  if (!outils.length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-muted-ink">{titre}</span>
      {outils.map((o, i) => (
        <div key={`${i}-${o.nom}`} className="flex min-w-0 flex-col text-[14.5px]">
          {/* Ce que l'outil peut faire : un outil qui passe de lire à agir se voit, même sans autre changement. */}
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <b className="break-words">{o.nom}</b>
            {TC.genresOutil[o.genre] && <span className="text-[13px] font-semibold text-muted-ink">{TC.genresOutil[o.genre]}</span>}
          </span>
          {o.description && <span className="break-words text-[14px] text-muted-ink">{o.description}</span>}
        </div>
      ))}
    </div>
  );
}

export function SectionOutils({
  initial,
  retour,
  service = null,
}: {
  initial: ServeurOutils[];
  retour: "branche" | "refuse" | "erreur" | null;
  /** L'application du retour, quand l'adresse la nomme. */
  service?: string | null;
}) {
  const [liste, setListe] = useState(initial);
  const [geste, setGeste] = useState<Geste | null>(null);
  // La fenêtre garde son texte le temps de se fermer.
  const [dernier, setDernier] = useState<Geste | null>(null);
  // Branché : la ligne le dit déjà ; seul un souci s'écrit. Le retour d'une application à clé se dit dans sa fenêtre, rouverte :
  // aucune note, même le temps d'un rendu.
  const [note, setNote] = useState<string | null>(() =>
    initial.some((x) => x.id === service && x.champs) ? null : retour === "refuse" ? TC.outilRefuse : retour === "erreur" ? TC.erreurGenerale : null,
  );
  // Le retour de l'éditeur lu une fois : l'adresse redevient celle de l'écran.
  useEffect(() => {
    if (retour) window.history.replaceState(null, "", "/clone/reglages/applications");
  }, [retour]);
  const relire = async () => {
    const l = await lireJson<ServeurOutils[]>("/api/clone/outils/liste");
    if (l) setListe(l);
  };
  // Une application à clé : sa fenêtre (sous-lot 26.8), la même que dans la conversation, qui vaut confirmation. Elle garde son
  // serveur le temps de se fermer ; au retour d'une page d'accord, elle se rouvre avec son avis.
  const [cle, setCle] = useState<{ s: ServeurOutils; avis: AvisCle | null } | null>(null);
  const [cleOuverte, setCleOuverte] = useState(false);
  useEffect(() => {
    // Une application déjà connectée (en pause comprise) ne rouvre pas sa fenêtre.
    const s = initial.find((x) => x.id === service && x.champs && x.etat !== "actif" && x.etat !== "pause");
    const a = s ? avisRetour(s.id, retour === "branche" ? null : retour) : null;
    if (!a || !s) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lu une fois monté : au rendu du serveur, aucun stockage
    setCle({ s, avis: a.avis });
    setCleOuverte(true);
  }, [initial, retour, service]);
  const ouvrir = (g: Geste) => {
    setNote(null);
    // Connecter ou reconnecter une application à clé : sa fenêtre, pas la confirmation.
    if (g.s.champs && (g.g === "brancher" || g.g === "rebrancher")) {
      setCle({ s: g.s, avis: null });
      setCleOuverte(true);
      return;
    }
    setDernier(g);
    setGeste(g);
  };
  if (!liste.length) return null;
  return (
    <section className="flex flex-col gap-3" data-testid="outils">
      <h2 className="mt-3 text-[13px] font-semibold text-muted-ink">{TC.outilsTitre}</h2>
      {liste.map((s) => {
        const mot = etat(s);
        const branche = s.etat !== "non_branche";
        return (
          <div key={s.id} className={`group ${cadre}`} data-testid={`outil-${s.id}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                <b>{s.nom}</b>
                {mot && <span className="text-[14px] text-muted-ink">{mot}</span>}
              </div>
              <div className="flex items-center gap-3">
                {branche && (
                  // Retirer : une action secondaire, au survol (au toucher, toujours là).
                  <button
                    type="button"
                    className="text-[13.5px] font-semibold text-muted-ink opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100"
                    onClick={() => ouvrir({ g: "retirer", s })}
                  >
                    {TC.retirer}
                  </button>
                )}
                {s.etat === "non_branche" && (
                  <button type="button" className={CONTOUR} onClick={() => ouvrir({ g: "brancher", s })}>
                    {TC.connecter}
                  </button>
                )}
                {s.etat === "a_rebrancher" && (
                  <button type="button" className={PLEIN_BLEU} onClick={() => ouvrir({ g: "rebrancher", s })}>
                    {TC.reconnecter}
                  </button>
                )}
                {(s.etat === "pause" || s.etat === "actif") && s.changements && (
                  <button type="button" className={PLEIN} onClick={() => ouvrir({ g: "accepter", s })}>
                    {TC.accepter}
                  </button>
                )}
              </div>
            </div>
            {/* En pause, ou actif avec des outils ajoutés qui attendent l'accord (sous-lot 26.2). Écran fixe : la liste a sa
                hauteur et défile dedans, jusqu'aux 1 000 outils d'un service. */}
            {(s.etat === "pause" || s.etat === "actif") && s.changements && (
              <div className="flex max-h-[420px] flex-col gap-3 overflow-y-auto [scrollbar-width:thin]" data-testid={`changements-${s.id}`}>
                <Outils titre={TC.outilsAjoutes} outils={s.changements.ajoutes} />
                <Outils titre={TC.outilsModifies} outils={s.changements.modifies} />
                {s.changements.retires.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-semibold text-muted-ink">{TC.outilsRetires}</span>
                    <span className="break-words text-[14.5px]">{s.changements.retires.join(", ")}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      {note && (
        <p role="status" className="text-[14px] text-muted-ink">
          {note}
        </p>
      )}
      {cle && (
        <FenetreCle
          ouvert={cleOuverte}
          fermer={() => setCleOuverte(false)}
          service={cle.s.id}
          nom={cle.s.nom}
          tuile={<Tuile carte={{ service: cle.s.id, nom: cle.s.nom, ...(logoAdmis(`/logos/${applicationDe(cle.s.id)}.svg`) ? { logo: `/logos/${applicationDe(cle.s.id)}.svg` } : {}) }} grande />}
          champs={cle.s.champs}
          accord={!!cle.s.accord}
          depuis="reglages"
          avisInitial={cle.avis}
          apres={relire}
        />
      )}
      <Confirmer
        question={dernier ? QUESTIONS[dernier.g](dernier.s.nom) : ""}
        action={dernier ? ACTIONS[dernier.g](dernier.s.nom) : ""}
        bleu={dernier?.g === "brancher" || dernier?.g === "rebrancher"}
        ouvert={geste !== null}
        fermer={() => setGeste(null)}
        faire={async () => {
          if (!dernier) return;
          const { g, s } = dernier;
          const r = await poster("/api/clone/outils/geste", {
            geste: g === "rebrancher" ? "brancher" : g,
            id: s.id,
            ...(g === "accepter" ? { empreinte: s.changements?.empreinte } : {}),
          });
          // Un serveur où l'on se connecte : l'écran de l'éditeur, puis le retour ici.
          if (r.ok && typeof r.corps.url === "string") {
            window.location.assign(r.corps.url);
            return;
          }
          // Réussi, la ligne relue le dit ; seul un souci s'écrit (un refus que la ligne relue dit aussi arrive sans texte).
          if (!r.ok && r.corps.erreur !== "") setNote(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
          await relire();
        }}
      />
    </section>
  );
}
