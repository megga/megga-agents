"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { seDeconnecter } from "@/app/clone/(logiciel)/deconnexion";
import { Bouton, Coquille, Ecran, Fa, LienDiscret, type NomFa, Pied } from "@/components/clone/onboarding/coquille";
import { flechesRadio } from "@/components/clone/glisse";
import { appeler } from "@/components/clone/premiers-pas/garde";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { OFFRES, type Offre, type Paiement, parMoisDeLAnnee, prix, type Rythme } from "@/lib/clone-paiement";
import type { Mascotte } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";

const E = TC.essai;
const RYTHMES = ["mois", "an"] as const;

const deux = (n: number) => String(n).padStart(2, "0");
/** JJ.MM.AAAA, ou JJ.MM, à l'heure de l'appareil. */
const date = (t: number, annee = true) => {
  const d = new Date(t);
  return `${deux(d.getDate())}.${deux(d.getMonth() + 1)}${annee ? `.${d.getFullYear()}` : ""}`;
};
/**
 * Les instants viennent de la porte (GET /paiement) ; ils s'écrivent dans le fuseau de l'appareil, donc dans le navigateur
 * seulement (celui du serveur n'est pas celui du titulaire) : faux au serveur et à l'hydratation. Les lignes des dates
 * gardent leur hauteur en attendant (rien ne bouge autour).
 */
const AUCUN = () => () => {};
const useNavigateur = () => useSyncExternalStore(AUCUN, () => true, () => false);

export function EcranEssai({ utilisateur, prenom, paiement, voulue: v, mascotte }: {
  utilisateur: string;
  prenom: string;
  paiement: Paiement;
  voulue: { offre: Offre; rythme: Rythme } | null;
  /** Le visage du clone, qui accompagne encore cet écran ; null : Nilo. */
  mascotte: Mascotte | null;
}) {
  const p = paiement;
  const essai = p.essaiPossible;
  // L'offre venue du site (page.tsx) cochée d'abord, avec son rythme ; Pro au mois sinon (la pré-production).
  const [offre, setOffre] = useState<Offre>(v?.offre ?? "pro");
  const [rythme, setRythme] = useState<Rythme>(v?.rythme ?? "mois");
  const [toutDeSuite, setToutDeSuite] = useState(false);
  const [envoi, setEnvoi] = useState<Offre | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [deconnexion, setDeconnexion] = useState(false);
  const [sortie, setSortie] = useState(false);
  const navigateur = useNavigateur();
  const id = useId();
  // L'erreur s'écrit au bas de la zone qui défile : à son arrivée, elle vient sous les yeux, sans glisser (WCAG 3.3.1).
  const message = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (erreur) message.current?.scrollIntoView({ block: "nearest" });
  }, [erreur]);

  // La case n'est demandée que sans essai, hors de Suisse (la porte, paiement.ts : sans elle, le paiement est refusé).
  const demande = !essai && p.renonciation;
  const pret = !demande || toutDeSuite;

  // Revenu de Stripe par « Retour », la page reprise du cache du navigateur : les boutons se rallument.
  useEffect(() => {
    const reprise = (e: PageTransitionEvent) => e.persisted && setEnvoi(null);
    window.addEventListener("pageshow", reprise);
    return () => window.removeEventListener("pageshow", reprise);
  }, []);

  async function choisir(offre: Offre): Promise<void> {
    if (!pret || envoi) return;
    setErreur(null);
    setEnvoi(offre);
    // Au nom du compte que montre cet onglet (un autre compte connecté ailleurs est refusé, et l'écran sort).
    const r = await appeler(utilisateur, "/api/clone/paiement/commencer", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ offre, rythme, tout_de_suite: toutDeSuite, depuis: "essai" }),
    });
    if (r?.status === 401) return;
    const c = (await r?.json().catch(() => null)) as { url?: string; essai?: boolean; champ?: string } | null;
    // L'essai promis n'est plus là (la dernière place du mois, une carte déjà servie ailleurs), ou déjà payé dans un autre
    // onglet : la page se relit, « Votre offre » ou plus loin, sans aller chez Stripe sur une promesse fausse.
    if ((r?.ok && c?.url && c.essai !== essai) || r?.status === 409 || c?.champ === "tout_de_suite") return window.location.reload();
    if (r?.ok && c?.url) return window.location.assign(c.url);
    setEnvoi(null);
    setErreur(TC.erreurGenerale);
  }

  // Les informations : le premier prélèvement à la fin de l'essai, le rappel qui la précède (calculés par la porte), la
  // résiliation. Sans essai, le prélèvement est immédiat et aucun rappel ne part ; une porte qui ne dit pas les dates, ni
  // l'une ni l'autre ligne : seule la résiliation reste.
  const { fin, rappel } = p.essai;
  const infos: { ic: NomFa; texte: string; note?: string }[] = [
    ...(essai && fin !== null ? [{ ic: "calendrier" as const, texte: navigateur ? date(fin) : "", note: E.prelevement }] : []),
    ...(essai && rappel !== null ? [{ ic: "cloche" as const, texte: navigateur ? E.rappel(date(rappel, false)) : "" }] : []),
    { ic: "sortie", texte: E.resilier },
  ];

  return (
    <Coquille liste={TC.onboarding.listeK} ici={7} panneau="eau" scene="essai" mascotte={mascotte}>
      <Ecran
        titre={essai ? E.titre : E.titreSans}
        pied={
          <Pied
            gauche={
              // La case, quand elle est demandée, prend sa ligne ; « Se déconnecter » reste à gauche du bouton (un ordinateur
              // partagé : l'écran 8 n'a pas d'autre sortie).
              <>
                {demande && (
                  <label className="ob-case">
                    <input type="checkbox" checked={toutDeSuite} onChange={(e) => setToutDeSuite(e.target.checked)} />
                    <b>
                      <Fa nom="coche" className="size-[11px] fill-current" />
                    </b>
                    <span id={`${id}case`}>{E.toutDeSuite}</span>
                  </label>
                )}
                <LienDiscret onClick={() => setDeconnexion(true)}>{TC.seDeconnecter}</LienDiscret>
              </>
            }
          >
            <Bouton occupe={envoi !== null} eteint={!pret} aria-describedby={demande ? `${id}case` : undefined} onClick={() => void choisir(offre)}>
              {essai ? E.essayer(E.noms[offre]) : E.choisir(E.noms[offre])}
            </Bouton>
          </Pied>
        }
      >
        <div className="ob-essai-tete">
          <Bascule valeur={rythme} choisir={setRythme} />
          <span className="ob-offert">{E.deuxMois}</span>
        </div>

        <div
          role="radiogroup"
          aria-label={E.offres}
          onKeyDown={(e) => flechesRadio(e, OFFRES, OFFRES.indexOf(offre), setOffre)}
          className="ob-offres"
        >
          {OFFRES.map((o) => {
            const [premiere, ...lignes] = E.lignes[o];
            const cochee = o === offre;
            return (
              <button
                key={o}
                type="button"
                role="radio"
                aria-checked={cochee}
                tabIndex={cochee ? 0 : -1}
                aria-labelledby={`${id}n${o} ${id}p${o}`}
                aria-describedby={`${id}s${o} ${id}l${o}`}
                onClick={() => setOffre(o)}
                className="ob-of"
              >
                <span className="ob-of-haut">
                  <span className="ob-of-nom" id={`${id}n${o}`}>
                    {E.noms[o]}
                  </span>
                  {/* Le prix par mois, et à l'année le total dessous (le format de Réglages › Forfait). */}
                  <span className="ob-of-prix" id={`${id}p${o}`}>
                    {prix(rythme === "an" ? parMoisDeLAnnee(p.prix[o].an) : p.prix[o].mois, p.devise)}
                    <span className="ob-of-rythme">{rythme === "an" ? E.parAn(prix(p.prix[o].an, p.devise)) : E.parMois}</span>
                  </span>
                  <small id={`${id}s${o}`}>{premiere[0]}</small>
                </span>
                {/* Dans un radio, la liste n'est pas exposée : une virgule cachée sépare les lignes lues à la suite. */}
                <span className="ob-of-liste" id={`${id}l${o}`}>
                  {lignes.map(([texte, oui]) => (
                    <span key={texte}>
                      <Fa nom={oui ? "coche" : "croix"} />
                      {!oui && <span className="ob-cache">{E.sansCela}</span>}
                      {texte}
                      <span className="ob-cache">, </span>
                    </span>
                  ))}
                </span>
              </button>
            );
          })}
        </div>

        <div className="ob-lignes ob-infos">
          {infos.map((l) => (
            <div key={l.ic} className="ob-rang">
              <Fa nom={l.ic} />
              <span>{l.texte || "\u00A0"}</span>
              {l.note && <small>{l.note}</small>}
            </div>
          ))}
        </div>

        {erreur && (
          <p ref={message} role="alert" className="ob-msg-err flex-none">
            {erreur}
          </p>
        )}
      </Ecran>
      {/* Aux couleurs de l'onboarding (la coquille les déclare aussi à la racine, pour les fenêtres portées hors d'elle). */}
      <Dialog open={deconnexion} onOpenChange={setDeconnexion}>
        <DialogContent className="max-w-[420px] rounded-[14px] border-0 bg-(--ob-carte) p-8 text-(--ob-encre)">
          <DialogTitle className="text-[22px] leading-[27.5px] font-medium tracking-[-0.66px]">{TC.seDeconnecterConfirmer}</DialogTitle>
          <div className="mt-6 flex items-center justify-end gap-4">
            <LienDiscret onClick={() => setDeconnexion(false)}>{TC.annuler}</LienDiscret>
            <Bouton
              occupe={sortie}
              onClick={async () => {
                setSortie(true);
                // La session pas fermée : la fenêtre se ferme et l'erreur se dit sous les offres.
                if (!(await seDeconnecter(prenom))) {
                  setSortie(false);
                  setDeconnexion(false);
                  setErreur(TC.erreurGenerale);
                }
              }}
            >
              {TC.seDeconnecter}
            </Bouton>
          </div>
        </DialogContent>
      </Dialog>
    </Coquille>
  );
}

/**
 * La bascule « Au mois » / « À l'année » (la pré-production, .bascule) : la pastille blanche glisse sous le choix. Tant qu'elle
 * n'est pas mesurée (le rendu du serveur), le bouton pressé porte lui-même le fond blanc ; la largeur du texte en 500 est
 * réservée, le choix ne fait pas bouger l'autre bouton. La transition de la pastille repart d'où elle est, au premier choix
 * seulement (rien ne glisse à l'arrivée).
 */
function Bascule({ valeur, choisir }: { valeur: Rythme; choisir: (r: Rythme) => void }) {
  const boite = useRef<HTMLDivElement>(null);
  const anime = useRef(false);
  useLayoutEffect(() => {
    const b = boite.current;
    if (!b) return;
    const poser = () => {
      const on = b.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!on) return;
      b.style.setProperty("--ob-px", `${on.offsetLeft}px`);
      b.style.setProperty("--ob-pw", `${on.offsetWidth}px`);
      b.classList.add("ob-mesuree");
      if (anime.current) b.classList.add("ob-pret");
    };
    poser();
    let vivant = true;
    void document.fonts?.ready.then(() => vivant && poser());
    return () => {
      vivant = false;
    };
  }, [valeur]);
  return (
    <div ref={boite} className="ob-bascule" role="group" aria-label={E.rythme}>
      <span className="ob-bascule-pastille" aria-hidden="true" />
      {RYTHMES.map((r) => {
        const t = r === "mois" ? E.auMois : E.aLAnnee;
        return (
          <button
            key={r}
            type="button"
            aria-pressed={valeur === r}
            data-t={t}
            onClick={() => {
              anime.current = true;
              choisir(r);
            }}
            onKeyDown={(e) => {
              // Les flèches passent d'un rythme à l'autre, comme dans les offres.
              if (!["ArrowLeft", "ArrowRight"].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
              e.preventDefault();
              document.documentElement.classList.remove("souris");
              const autre = r === "mois" ? "an" : "mois";
              anime.current = true;
              choisir(autre);
              boite.current?.querySelectorAll<HTMLButtonElement>("button")[RYTHMES.indexOf(autre)]?.focus();
            }}
          >
            <span>{t}</span>
          </button>
        );
      })}
    </div>
  );
}
