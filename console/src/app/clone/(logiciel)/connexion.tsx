"use client";

import Link from "next/link";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import { ActionsFenetre, BOUTON, BOUTON2_FEN } from "@/components/clone/fenetre";
import { IconeClone } from "@/components/clone/icones";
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
export function Tuile({ carte, grande = false, moyenne = false, petite = false, blanche = false }: { carte: CarteConnexion; grande?: boolean; moyenne?: boolean; petite?: boolean; blanche?: boolean }) {
  const [casse, setCasse] = useState(false);
  const logo = !!carte.logo && !casse;
  // Toujours claire, pour les logos : la grande, sur le blanc de la fenêtre, d'un gris à peine marqué. Une initiale, aux couleurs
  // du thème (la toile, .cx-tuile.ini). blanche : la grande tuile de la page d'une application (la toile, .ap-tuile.xl), blanche.
  const fond = !logo ? "bg-c-champ" : grande && !blanche ? "bg-[color-mix(in_srgb,var(--c-texte)_5%,white)]" : "bg-white";
  // Les tailles de la toile (Applications, .ap-tuile) : 64, 48 (une ligne du catalogue), 40 (la carte), 30 (la pile).
  const cadre = grande ? "size-16 rounded-2xl" : moyenne ? "size-12 rounded-[13px]" : petite ? "size-[30px] rounded-[9px]" : "size-10 rounded-[10px]";
  const image = grande ? "size-9" : moyenne ? "size-8" : petite ? "size-[22px]" : "size-7";
  const lettre = grande ? "text-[26px]" : moyenne ? "text-[18px]" : petite ? "text-[13px]" : "text-[17px]";
  return (
    <span className={`grid flex-none place-items-center overflow-hidden ${cadre} ${fond}`}>
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element -- un logo copié sur notre domaine (public/logos/), petit, sans optimisation à faire
        <img src={carte.logo} alt="" referrerPolicy="no-referrer" className={image} onError={() => setCasse(true)} />
      ) : (
        <span aria-hidden="true" className={`font-semibold text-c-texte ${lettre}`}>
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
      <FenetreConnexion
        ouvert={ouvert && !carte.parCle}
        fermer={() => setOuvert(false)}
        carte={carte}
        attente={attente}
        depart={depart}
        continuer={() => void continuer()}
      />
    </>
  );
}

/**
 * La fenêtre « Se connecter à … » (la toile, cx-fen dans la conversation, ap-fiche.ap-cx dans Applications) : le clone et
 * l'application côte à côte, ce que l'accès permet, puis Annuler et Continuer. Une boîte mail porte l'accord exprès des données
 * sensibles (accord) : Continuer attend la case, qui se vide à la fermeture.
 */
export function FenetreConnexion({
  ouvert,
  fermer,
  carte,
  attente,
  depart = "",
  accord,
  continuer,
}: {
  ouvert: boolean;
  fermer: () => void;
  carte: CarteConnexion;
  attente: boolean;
  depart?: string;
  accord?: ReactNode;
  continuer: () => void;
}) {
  const [coche, setCoche] = useState(false);
  const clore = () => {
    setCoche(false);
    fermer();
  };
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && !attente && clore()}>
      <DialogContent showCloseButton={false} className="cx-fen flex w-[calc(100%-32px)] max-w-[400px] flex-col gap-5 rounded-[26px] p-7 max-sm:px-5 sm:max-w-[400px]" style={depart ? ({ "--depart": depart } as CSSProperties) : undefined}>
        <div className="mx-auto mt-1.5 flex items-center gap-3" aria-hidden="true">
          <span className="grid size-16 flex-none place-items-center rounded-2xl bg-c-accent-doux">
            <VisageClone className="size-11" />
          </span>
          <span className={`cx-trait${attente ? " attend" : ""}`} />
          <Tuile carte={carte} grande />
        </div>
        <DialogTitle className="m-0 text-center text-[22px] leading-7 font-medium tracking-[-0.6px] [text-wrap:balance] text-c-texte">{TC.seConnecterA(carte.nom)}</DialogTitle>
        <div className="flex flex-col gap-0.5 rounded-[18px] bg-c-champ p-1.5">
          {TC.droitsConnexion(carte.nom, !!carte.chezApplication).map((d) => (
            <div key={d.k} className="flex justify-between gap-3 px-3 py-[9px] text-[14.5px] leading-[21px] whitespace-nowrap max-sm:px-2.5">
              <span>{d.k}</span>
              <span className="text-right text-c-texte-2">{d.v}</span>
            </div>
          ))}
        </div>
        {accord && (
          <label className="flex cursor-pointer items-center gap-2.5 text-[14px] leading-5 text-c-texte">
            <input type="checkbox" checked={coche} disabled={attente} onChange={(e) => setCoche(e.target.checked)} className="peer sr-only" />
            <span className="grid size-5 flex-none place-items-center rounded-[6px] bg-c-champ text-transparent peer-checked:bg-c-accent peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-c-texte">
              <IconeClone nom="coche" className="size-3" />
            </span>
            <span>{accord}</span>
          </label>
        )}
        <ActionsFenetre>
          <button type="button" className={`${BOUTON2_FEN} max-sm:flex-1`} disabled={attente} onClick={clore}>
            {TC.annuler}
          </button>
          <button type="button" className={`${BOUTON} max-sm:flex-1`} disabled={attente || (!!accord && !coche)} onClick={continuer}>
            {attente ? TC.connexionEnCours : TC.continuer}
          </button>
        </ActionsFenetre>
      </DialogContent>
    </Dialog>
  );
}
