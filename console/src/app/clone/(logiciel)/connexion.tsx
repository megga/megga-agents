"use client";

import Link from "next/link";
import { type CSSProperties, useEffect, useState } from "react";
import { ActionsFenetre, BOUTON, BOUTON2_FEN } from "@/components/clone/fenetre";
import { VisageClone } from "@/components/clone/mascotte";
import { PASTILLE } from "@/components/clone/styles";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { CarteConnexion } from "@/lib/clone-outils";
import type { AvisCle } from "@/lib/clone-cle";
import { TC } from "@/lib/textes-clone";
import { avisRetour, FenetreCle } from "./fenetre-cle";
import { poster } from "./gestes";

// Une application à connecter, proposée par le clone dans la conversation (sa carte, gardée avec sa réponse), comme sur la
// maquette du logiciel (cx-carte, cx-fen) : son logo officiel, son nom, son état relu dans la liste des outils
// (/api/clone/outils/liste). « Connecter » ouvre la fenêtre « Se connecter à … », qui grandit depuis le bouton et y repart ;
// puis l'écran de l'éditeur ou du catalogue de connexions, et le retour sur cette carte.

/** La tuile d'une application : son logo officiel, ou son initiale quand il n'y en a pas (jamais une icône à la place). */
export function Tuile({ carte, grande = false }: { carte: CarteConnexion; grande?: boolean }) {
  const [casse, setCasse] = useState(false);
  const logo = !!carte.logo && !casse;
  // Toujours claire, pour les logos : la grande, sur le blanc de la fenêtre, d'un gris à peine marqué. Une initiale, aux couleurs
  // du thème (la toile, .cx-tuile.ini).
  const fond = !logo ? "bg-c-champ" : grande ? "bg-[color-mix(in_srgb,var(--c-texte)_5%,white)]" : "bg-white";
  return (
    <span className={`grid flex-none place-items-center overflow-hidden ${grande ? "size-16 rounded-2xl" : "size-10 rounded-[10px]"} ${fond}`}>
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element -- un logo copié sur notre domaine (public/logos/), petit, sans optimisation à faire
        <img src={carte.logo} alt="" referrerPolicy="no-referrer" className={grande ? "size-9" : "size-7"} onError={() => setCasse(true)} />
      ) : (
        <span aria-hidden="true" className={`font-semibold text-c-texte ${grande ? "text-[26px]" : "text-[17px]"}`}>
          {carte.nom.slice(0, 1).toUpperCase()}
        </span>
      )}
    </span>
  );
}

/** D'où la fenêtre grandit : le centre du bouton, par rapport au centre de l'écran. */
function depuis(el: HTMLElement | null): string {
  if (!el) return "";
  const r = el.getBoundingClientRect();
  return `translate(${Math.round(r.left + r.width / 2 - window.innerWidth / 2)}px, ${Math.round(r.top + r.height / 2 - window.innerHeight / 2)}px)`;
}

export function CarteApp({
  carte,
  etat,
  relire,
  retour = null,
}: {
  carte: CarteConnexion;
  etat: string | undefined;
  relire: () => Promise<void>;
  /** Le retour de l'écran de connexion de cette application : annulée, ou l'application n'a pas répondu. */
  retour?: "refuse" | "erreur" | null;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [attente, setAttente] = useState(false);
  const [depart, setDepart] = useState("");
  const [souci, setSouci] = useState<string | null>(null);
  // Le retour ne vaut que jusqu'au prochain essai.
  const [retourVu, setRetourVu] = useState(retour);
  // Une application à clé (sous-lot 26.8) : sa propre fenêtre, qui se rouvre au retour d'une page d'accord avec son avis, ou à
  // l'étape de l'adresse. Rouverte ainsi, elle ne reste pas sur une application déjà connectée (en pause comprise).
  const [avisCle, setAvisCle] = useState<AvisCle | null>(null);
  const [deRetour, setDeRetour] = useState(false);
  useEffect(() => {
    const a = carte.parCle ? avisRetour(carte.service, retour) : null;
    if (!a) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lu une fois monté : au rendu du serveur, aucun stockage
    setAvisCle(a.avis);
    setDeRetour(true);
    setOuvert(true);
  }, [carte.parCle, carte.service, retour]);
  const connectee = etat === "actif";
  const aRevoir = etat === "pause";
  const plusPropose = etat === "hors_catalogue";
  const aRefaire = etat === "a_rebrancher";
  // Ce que dit la carte, et son bouton : un souci en rouge, avec « Réessayer » (maquette : cx-sous .err).
  const rate = !connectee && !aRevoir && !plusPropose && !carte.parCle ? (souci ?? (retourVu === "refuse" ? TC.connexionAnnulee : retourVu === "erreur" ? TC.neRepondPas(carte.nom) : null)) : null;
  const sous = connectee ? (
    <b className="font-semibold text-c-vert">{TC.connectee}</b>
  ) : aRevoir ? (
    TC.outilAChange
  ) : plusPropose ? (
    TC.horsCatalogue
  ) : rate ? (
    <span className="text-marque">{rate}</span>
  ) : aRefaire ? (
    <span className="text-marque">{TC.accesExpire}</span>
  ) : (
    TC.laissezUtiliser(carte.nom)
  );
  const bouton = rate ? TC.reessayer : aRefaire ? TC.reconnecter : TC.connecter;

  async function continuer() {
    setAttente(true);
    const r = await poster("/api/clone/outils/geste", { geste: "brancher", id: carte.service, depuis: "conversation" });
    // L'écran de l'éditeur (ou du catalogue de connexions) : la fenêtre reste en attente jusqu'au départ.
    if (r.ok && typeof r.corps.url === "string") return window.location.assign(r.corps.url);
    setAttente(false);
    setOuvert(false);
    // Réussi sans écran (un serveur sans connexion), la carte relue le dit ; seul un souci s'écrit, sur la carte.
    if (!r.ok && r.corps.erreur !== "") setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
    await relire();
  }

  return (
    <>
      {/* La toile, `.cx-carte` : dans la bulle, sur la pastille, débordant de 10 px de chaque côté de son rembourrage ;
          10 px de plus sous le texte quand elle en suit un. */}
      <div
        className={`-mx-2.5 mt-1 -mb-1 box-border flex max-w-[calc(100%+20px)] min-w-[340px] flex-wrap items-center gap-x-3 gap-y-2.5 rounded-[16px] ${PASTILLE} py-2.5 pr-2.5 pl-3 text-c-texte [p+&]:mt-2.5 @max-[700px]:w-[calc(100%+20px)] @max-[700px]:min-w-0`}
        data-testid={`carte-${carte.service}`}
      >
        <Tuile carte={carte} />
        {/* La toile, `.cx-txt` : une base de 150 px, qui fait passer les actions à la ligne quand la place manque. */}
        <span className="flex min-w-0 flex-[1_1_150px] flex-col">
          <b className="truncate text-[14.5px] leading-[21px] font-medium">{carte.nom}</b>
          <span className="text-[13px] leading-[19px] text-c-texte-2">{sous}</span>
        </span>
        {/* La toile, `.cx-act` : à droite, et sous 700 px sur sa propre ligne, en retrait de la tuile et de l'écart (52 px). */}
        {(connectee || aRevoir || !plusPropose) && (
          <span className="ml-auto flex items-center gap-0.5 @max-[700px]:ml-[52px] @max-[700px]:basis-full">
            {(connectee || aRevoir) && (
              <Link href="/clone/reglages/applications" className="flex h-9 items-center rounded-full px-3 text-[14px] font-medium text-c-texte-2 no-underline hover:bg-c-champ hover:text-c-texte">
                {TC.gerer}
              </Link>
            )}
            {!connectee && !aRevoir && !plusPropose && (
              <button
                type="button"
                className={BOUTON}
                onClick={(e) => {
                  setDepart(depuis(e.currentTarget));
                  setSouci(null);
                  setRetourVu(null);
                  setAvisCle(null);
                  setDeRetour(false);
                  setOuvert(true);
                }}
              >
                {bouton}
              </button>
            )}
          </span>
        )}
      </div>
      {carte.parCle && (
        <FenetreCle
          ouvert={ouvert && !(deRetour && (connectee || aRevoir))}
          fermer={() => setOuvert(false)}
          service={carte.service}
          nom={carte.nom}
          tuile={<Tuile carte={carte} grande />}
          champs={carte.champs}
          accord={!!carte.accord}
          adresse={carte.adresse}
          depart={depart}
          depuis="conversation"
          avisInitial={avisCle}
          apres={relire}
        />
      )}
      <Dialog open={ouvert && !carte.parCle} onOpenChange={(o) => !o && !attente && setOuvert(false)}>
        <DialogContent showCloseButton={false} className="cx-fen flex w-[calc(100%-32px)] max-w-[400px] flex-col gap-5 rounded-[26px] p-7 sm:max-w-[400px]" style={depart ? ({ "--depart": depart } as CSSProperties) : undefined}>
          <div className="mx-auto mt-1.5 flex items-center gap-3" aria-hidden="true">
            <span className="grid size-16 flex-none place-items-center rounded-2xl bg-c-accent-doux">
              <VisageClone className="size-11" />
            </span>
            <span className={`cx-trait${attente ? " attend" : ""}`} />
            <Tuile carte={carte} grande />
          </div>
          <DialogTitle className="m-0 text-center text-[22px] leading-7 font-medium tracking-[-0.6px] text-c-texte">{TC.seConnecterA(carte.nom)}</DialogTitle>
          <div className="flex flex-col gap-0.5 rounded-[18px] bg-c-champ p-1.5">
            {TC.droitsConnexion(carte.nom, !!carte.chezApplication).map((d) => (
              <div key={d.k} className="flex justify-between gap-3 px-3 py-[9px] text-[14.5px] leading-[21px] whitespace-nowrap">
                <span>{d.k}</span>
                <span className="text-right text-c-texte-2">{d.v}</span>
              </div>
            ))}
          </div>
          <ActionsFenetre>
            <button type="button" className={BOUTON2_FEN} disabled={attente} onClick={() => setOuvert(false)}>
              {TC.annuler}
            </button>
            <button type="button" className={BOUTON} disabled={attente} onClick={() => void continuer()}>
              {attente ? TC.connexionEnCours : TC.continuer}
            </button>
          </ActionsFenetre>
        </DialogContent>
      </Dialog>
    </>
  );
}
