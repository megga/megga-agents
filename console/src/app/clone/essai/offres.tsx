"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { poppins } from "@/app/admin/police";
import { seDeconnecter } from "@/app/clone/(logiciel)/deconnexion";
import { LogoMegga } from "@/components/admin/logo-megga";
import { ActiverEntree } from "@/components/clone/entree-activer";
import { Actions, BOUTON, BOUTON2, BOUTON2_FEN, BOUTON_ETEINT, CONTOUR, Erreur, LIEN, TITRE } from "@/components/clone/entree-styles";
import { flechesRadio } from "@/components/clone/glisse";
import { appeler } from "@/components/clone/premiers-pas/garde";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { OFFRES, type Offre, type Paiement, parMoisDeLAnnee, prix, type Rythme } from "@/lib/clone-paiement";
import { TC } from "@/lib/textes-clone";

const E = TC.essai;
const RYTHMES = ["mois", "an"] as const;
// La toile (O7c-Essai-Offres) écrit le nom, le prix d'une offre et « 2 mois offerts » en Poppins 600 ; les classes grasses
// des écrans d'entrée rendent toutes 500 (globals.css, .entree-clone), d'où la valeur écrite.
const GRAS = "font-[600]";
// Le bouton d'une offre (.btn, .btn2) : l'interligne de la toile, le contour clair au clavier.
const BOUTON_OFFRE = `w-full leading-[17.5px] ${CONTOUR}`;

export function EcranEssai({ utilisateur, prenom, paiement, voulue: v }: { utilisateur: string; prenom: string; paiement: Paiement; voulue: { offre: Offre; rythme: Rythme } | null }) {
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
    <div className={`entree-clone ${poppins.variable} relative flex min-h-dvh flex-col overflow-x-clip bg-bg text-ink`}>
      <ActiverEntree classes={poppins.variable} />
      <header className="flex h-[88px] flex-none items-center px-10 max-[700px]:h-[78px] max-[700px]:px-6">
        <LogoMegga className="h-[26px] w-auto text-ink max-[700px]:h-[22px]" />
      </header>
      <main className="flex flex-1 flex-col items-center justify-center gap-[22px] px-10 pb-[84px] max-[700px]:justify-start max-[700px]:gap-[18px] max-[700px]:px-4 max-[700px]:pt-2 max-[700px]:pb-[calc(64px+env(safe-area-inset-bottom,0px))]">
        <div className="flex flex-col items-center gap-1.5 text-center">
          <h1 className={TITRE}>{essai ? E.titre : E.titreSans}</h1>
          {essai && <p className="m-0 text-[15px] leading-[22px] text-muted-ink">{E.gratuit(prix(0, p.devise), p.essai.jours)}</p>}
        </div>

        <div
          role="radiogroup"
          aria-label={E.rythme}
          onKeyDown={(e) => flechesRadio(e, RYTHMES, RYTHMES.indexOf(rythme), setRythme)}
          className="relative grid w-[360px] max-w-full grid-cols-[2fr_3fr] rounded-full bg-champ p-1 max-[700px]:w-full"
        >
          <span
            aria-hidden
            className={`absolute top-1 bottom-1 rounded-full bg-ink transition-[left,width] duration-[350ms] ease-[cubic-bezier(.34,1.3,.64,1)] motion-reduce:transition-none ${rythme === "an" ? "left-[calc(4px+(100%-8px)*.4)] w-[calc((100%-8px)*.6)]" : "left-1 w-[calc((100%-8px)*.4)]"}`}
          />
          {RYTHMES.map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={rythme === r}
              tabIndex={rythme === r ? 0 : -1}
              onClick={() => setRythme(r)}
              className={`relative z-[1] inline-flex h-9 items-center justify-center gap-2 rounded-full px-4 text-[14px] font-medium whitespace-nowrap transition-colors duration-[250ms] ease-[ease] ${CONTOUR} ${rythme === r ? "text-bg" : "text-muted-ink"}`}
            >
              {r === "mois" ? E.auMois : E.aLAnnee}
              {r === "an" && <span className={`rounded-[20px] bg-[#1F945D] px-[7px] py-0.5 text-[11.5px] leading-4 ${GRAS} text-white`}>{E.deuxMois}</span>}
            </button>
          ))}
        </div>

        {!essai && p.renonciation && (
          <button type="button" role="checkbox" aria-checked={toutDeSuite} onClick={() => setToutDeSuite(!toutDeSuite)} className={`flex items-start gap-2.5 rounded-[6px] text-left text-[14px] leading-5 text-ink focus-visible:outline-offset-4 ${CONTOUR}`}>
            <span className={`mt-px grid size-[18px] flex-none place-items-center rounded-[6px] ${toutDeSuite ? "bg-bleu" : "bg-champ"}`}>
              {toutDeSuite && (
                <svg viewBox="0 0 24 24" aria-hidden className="size-[11px] text-white">
                  <path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </span>
            <span>{E.toutDeSuite}</span>
          </button>
        )}

        <div ref={offres} className="grid w-full max-w-[960px] grid-cols-3 gap-3 max-[700px]:-mx-4 max-[700px]:flex max-[700px]:w-[calc(100%+32px)] max-[700px]:snap-x max-[700px]:snap-mandatory max-[700px]:scroll-px-4 max-[700px]:gap-2.5 max-[700px]:overflow-x-auto max-[700px]:px-4 max-[700px]:pb-1 max-[700px]:[scrollbar-width:none] max-[700px]:[&::-webkit-scrollbar]:hidden">
          {OFFRES.map((o) => {
            const total = p.prix[o][rythme];
            const choisie = o === voulue;
            return (
              <section key={o} aria-label={E.noms[o]} data-choisie={choisie || undefined} className={`flex flex-col rounded-[18px] p-[22px] pb-6 max-[700px]:w-[calc(100%-40px)] max-[700px]:flex-none max-[700px]:snap-start ${choisie ? "bg-[#26282C]" : "bg-carte"}`}>
                <span className={`text-[17px] leading-[22px] ${GRAS}`}>{E.noms[o]}</span>
                <span className={`mt-2 mb-[18px] text-[26px] leading-[30px] ${GRAS} tracking-[-0.5px] tabular-nums`}>
                  {prix(rythme === "an" ? parMoisDeLAnnee(total) : total, p.devise)}
                  <span className="mt-[3px] block text-[12.5px] leading-4 font-normal tracking-normal text-muted-ink">{rythme === "an" ? E.parAn(prix(total, p.devise)) : E.parMois}</span>
                </span>
                <button
                  type="button"
                  disabled={envoi !== null}
                  aria-disabled={!pret}
                  onClick={() => void (performance.now() >= sourd.current && choisir(o))}
                  className={`${BOUTON_OFFRE} ${!pret ? BOUTON_ETEINT : choisie ? BOUTON : BOUTON2}`}
                >
                  {libelle(o)}
                </button>
                <ul className="m-0 mt-[18px] flex list-none flex-col gap-2 p-0 pt-[18px] shadow-[inset_0_var(--fin)_0_#3A3C41]">
                  {E.lignes[o].map(([texte, oui]) => (
                    <li key={texte} className={`flex items-start gap-2 text-[13.5px] leading-[19px] ${oui ? "text-ink" : "text-[#6B6E75]"}`}>
                      {oui ? (
                        <svg viewBox="0 0 256 256" fill="currentColor" aria-hidden className="mt-[2.5px] size-3.5 flex-none text-muted-ink">
                          <path d="M205.66,85.66l-96,96a8,8,0,0,1-11.32,0l-40-40a8,8,0,0,1,11.32-11.32L104,164.69l90.34-90.35a8,8,0,0,1,11.32,11.32Z" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" aria-hidden className="mt-[2.5px] size-3.5 flex-none text-[#4A4C52]">
                          <path d="M7 12h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                        </svg>
                      )}
                      <span>
                        {!oui && <span className="sr-only">{E.sansCela}</span>}
                        {texte}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>

        <Erreur texte={erreur} />
        <p className="m-0 mt-0.5 text-center text-[14px] leading-[26px] max-[700px]:mt-0">
          <button type="button" className={`${LIEN} leading-5 hover:no-underline! ${CONTOUR}`} onClick={() => setDeconnexion(true)}>
            {TC.seDeconnecter}
          </button>
        </p>
      </main>
      {/* Aux styles des écrans d'entrée (comme la première protection) : les couleurs du logiciel ne valent pas ici. */}
      <Dialog open={deconnexion} onOpenChange={setDeconnexion}>
        <DialogContent className="max-w-[420px] rounded-2xl border-0 p-8">
          <DialogTitle className="text-[22px] leading-[27.5px] font-medium tracking-[-0.66px]">{TC.seDeconnecterConfirmer}</DialogTitle>
          <Actions>
            <button type="button" className={BOUTON2_FEN} onClick={() => setDeconnexion(false)}>{TC.annuler}</button>
            <button
              type="button"
              className={BOUTON}
              disabled={sortie}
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
            </button>
          </Actions>
        </DialogContent>
      </Dialog>
    </div>
  );
}
