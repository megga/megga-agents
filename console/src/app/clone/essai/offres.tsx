"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { seDeconnecter } from "@/app/clone/(logiciel)/deconnexion";
import { Bouton, Coquille, Ecran, Fa, LienDiscret, Pied } from "@/components/clone/onboarding/coquille";
import { flechesRadio } from "@/components/clone/glisse";
import { appeler } from "@/components/clone/premiers-pas/garde";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { OFFRES, type Offre, type Paiement, parMoisDeLAnnee, prix, type Rythme } from "@/lib/clone-paiement";
import { TC } from "@/lib/textes-clone";

const E = TC.essai;
const RYTHMES = ["mois", "an"] as const;
export function EcranEssai({ utilisateur, prenom, paiement, voulue: v, repli = false }: { utilisateur: string; prenom: string; paiement: Paiement; voulue: { offre: Offre; rythme: Rythme } | null; repli?: boolean }) {
  const p = paiement;
  const essai = p.essaiPossible;
  // L'offre venue du site (page.tsx) : son bouton est le bouton plein, son rythme d'abord ; Plus, au mois, sinon.
  const voulue: Offre = v?.offre ?? "plus";
  const [rythme, setRythme] = useState<Rythme>(v?.rythme ?? "mois");
  const [toutDeSuite, setToutDeSuite] = useState(false);
  const [envoi, setEnvoi] = useState<Offre | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [deconnexion, setDeconnexion] = useState(false);
  const [sortie, setSortie] = useState(false);

  const offres = useRef<HTMLDivElement>(null);
  // Jusqu'à quand un appui sur une offre ne compte pas (voir le glissement de l'ouverture).
  const sourd = useRef(0);

  const pret = essai || !p.renonciation || toutDeSuite;

  // Au téléphone (toile T-Essai), les offres glissent de côté : l'offre venue du site arrive au premier plan, à 16 px du
  // bord. Sur un ordinateur la grille ne défile pas, et la ligne reste sans effet. La page du serveur s'est d'abord montrée
  // avec Plus devant : si la rangée a bougé, un appui parti vers l'ancienne place d'un bouton ne choisit rien pendant une
  // demi-seconde (le doigt tomberait sur l'offre d'à côté). La garde suppose un glissement immédiat (aucun `scroll-behavior`).
  useLayoutEffect(() => {
    const l = offres.current;
    const c = l?.querySelector<HTMLElement>("[data-choisie]");
    if (!l || !c) return;
    const avant = l.scrollLeft;
    l.scrollLeft += c.getBoundingClientRect().left - l.getBoundingClientRect().left - 16;
    if (l.scrollLeft !== avant) sourd.current = performance.now() + 500;
  }, []);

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

  const libelle = (o: Offre) => (essai ? E.essayer(E.noms[o]) : E.choisir(E.noms[o]));
  return (
    <Coquille liste={repli ? TC.onboarding.listeR : TC.onboarding.listeK} ici={7} panneau="eau">
      <Ecran
        titre={essai ? E.titre : E.titreSans}
        pied={
          <Pied gauche={<LienDiscret onClick={() => setDeconnexion(true)}>{TC.seDeconnecter}</LienDiscret>}/>
        }
      >
        {essai && <p className="ob-lib flex-none">{E.gratuit(prix(0, p.devise), p.essai.jours)}</p>}
        <div
          role="radiogroup"
          aria-label={E.rythme}
          onKeyDown={(e) => flechesRadio(e, RYTHMES, RYTHMES.indexOf(rythme), setRythme)}
          className="ob-puces flex-none"
        >
          {RYTHMES.map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={rythme === r}
              tabIndex={rythme === r ? 0 : -1}
              onClick={() => setRythme(r)}
              className="ob-puce"
            >
              {r === "mois" ? E.auMois : E.aLAnnee}
            </button>
          ))}
          <span className="ob-lib self-center">{E.deuxMois}</span>
        </div>

        {!essai && p.renonciation && (
          <button type="button" role="checkbox" aria-checked={toutDeSuite} onClick={() => setToutDeSuite(!toutDeSuite)} className="flex flex-none items-start gap-2.5 rounded-[6px] text-left text-[14px] leading-5 text-(--ob-encre)">
            <span className={`mt-px grid size-5 flex-none place-items-center rounded-[6px] ${toutDeSuite ? "bg-(--ob-encre) text-(--ob-carte)" : "shadow-[inset_0_0_0_1px_var(--ob-trait-case)]"}`}>
              {toutDeSuite && <Fa nom="coche" />}
            </span>
            <span>{E.toutDeSuite}</span>
          </button>
        )}

        <div ref={offres} className="flex flex-none flex-col gap-3">
          {OFFRES.map((o) => {
            const total = p.prix[o][rythme];
            const choisie = o === voulue;
            return (
              <section key={o} aria-label={E.noms[o]} data-choisie={choisie || undefined} className={`flex flex-col rounded-[14px] p-5 ${choisie ? "bg-(--ob-choisi)" : "bg-(--ob-fond)"}`}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[17px] leading-[22px] font-[600]">{E.noms[o]}</span>
                  <span className="text-right text-[20px] leading-[26px] font-[600] tabular-nums">
                    {prix(rythme === "an" ? parMoisDeLAnnee(total) : total, p.devise)}
                    <span className="block text-[12.5px] leading-4 font-normal text-(--ob-texte-2)">{rythme === "an" ? E.parAn(prix(total, p.devise)) : E.parMois}</span>
                  </span>
                </div>
                <ul className="m-0 mt-3 flex list-none flex-col gap-1.5 p-0">
                  {E.lignes[o].map(([texte, oui]) => (
                    <li key={texte} className={`flex items-start gap-2 text-[13.5px] leading-[19px] ${oui ? "text-(--ob-encre)" : "text-(--ob-texte-2)"}`}>
                      <span className="mt-[2.5px] flex-none">{oui ? <Fa nom="coche" /> : <Fa nom="moins" />}</span>
                      <span>
                        {!oui && <span className="sr-only">{E.sansCela}</span>}
                        {texte}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 flex justify-end">
                  <Bouton
                    occupe={envoi !== null}
                    eteint={!pret}
                    second={!choisie}
                    onClick={() => void (performance.now() >= sourd.current && choisir(o))}
                  >
                    {libelle(o)}
                  </Bouton>
                </div>
              </section>
            );
          })}
        </div>

        {erreur && (
          <p role="alert" className="ob-msg-err flex-none">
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
