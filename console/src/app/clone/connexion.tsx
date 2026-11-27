"use client";

import Link from "next/link";
import { useState } from "react";
import { Tete } from "@/components/console/tete";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { CarteConnexion } from "@/lib/clone-outils";
import { TC } from "@/lib/textes-clone";
import { poster } from "./gestes";

// Une application à connecter, proposée par le clone dans la conversation (sa carte, gardée avec sa réponse) : son logo
// officiel, son nom, son état lu dans la liste des outils (/api/clone/outils/liste) au moment de l'afficher. « Connecter »
// ouvre la fenêtre « Se connecter à … », puis l'écran de l'éditeur ou de Composio ; le retour ramène ici.

/** La tuile d'une application : son logo officiel, ou son initiale quand il n'y en a pas (jamais une icône à la place). */
function Tuile({ carte, grande = false }: { carte: CarteConnexion; grande?: boolean }) {
  const [casse, setCasse] = useState(false);
  return (
    // Toujours claire, pour les logos : la grande, sur le blanc de la fenêtre, d'un gris à peine marqué.
    <span
      className={`grid flex-none place-items-center overflow-hidden ${grande ? "size-16 rounded-2xl bg-[color-mix(in_srgb,var(--ink)_5%,white)]" : "size-10 rounded-[10px] bg-white"}`}
    >
      {carte.logo && !casse ? (
        // eslint-disable-next-line @next/next/no-img-element -- un logo d'ailleurs, petit, sans optimisation à faire
        <img src={carte.logo} alt="" referrerPolicy="no-referrer" className={grande ? "size-9" : "size-7"} onError={() => setCasse(true)} />
      ) : (
        <span aria-hidden="true" className={`font-extrabold text-[#1A1B1E] ${grande ? "text-[26px]" : "text-[17px]"}`}>
          {carte.nom.slice(0, 1).toUpperCase()}
        </span>
      )}
    </span>
  );
}

export function CarteApp({ carte, etat, relire }: { carte: CarteConnexion; etat: string | undefined; relire: () => Promise<void> }) {
  const [ouvert, setOuvert] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const connectee = etat === "actif";
  const aRevoir = etat === "pause";
  const plusPropose = etat === "hors_catalogue";
  const aRefaire = etat === "a_rebrancher";
  const sous = connectee ? (
    <b className="font-semibold text-ok">{TC.connectee}</b>
  ) : aRefaire ? (
    TC.outilARebrancher
  ) : aRevoir ? (
    TC.outilAChange
  ) : plusPropose ? (
    TC.horsCatalogue
  ) : (
    TC.laissezUtiliser(carte.nom)
  );

  async function continuer() {
    setOccupe(true);
    const r = await poster("/api/clone/outils/geste", { geste: "brancher", id: carte.service, depuis: "conversation" });
    // L'écran de l'éditeur (ou de Composio) : la fenêtre reste occupée jusqu'au départ.
    if (r.ok && typeof r.corps.url === "string") return window.location.assign(r.corps.url);
    setOccupe(false);
    setOuvert(false);
    // Réussi sans écran (un serveur sans connexion), la carte relue le dit ; seul un souci s'écrit.
    if (!r.ok && r.corps.erreur !== "") setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
    await relire();
  }

  return (
    <>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-hover py-2.5 pr-2.5 pl-3" data-testid={`carte-${carte.service}`}>
        <Tuile carte={carte} />
        <span className="flex min-w-0 flex-1 flex-col">
          <b className="truncate text-[14.5px] font-semibold">{carte.nom}</b>
          <span className="text-[13px] text-muted-ink">{sous}</span>
        </span>
        {(connectee || aRevoir) && (
          <Link href="/clone/comptes" className="flex h-[34px] items-center rounded-full px-3.5 text-[14px] font-semibold text-muted-ink hover:bg-bg hover:text-ink">
            {TC.gerer}
          </Link>
        )}
        {!connectee && !aRevoir && !plusPropose && (
          <button
            type="button"
            className="h-[34px] rounded-full bg-marque px-4 text-[14px] font-bold whitespace-nowrap text-on-marque"
            onClick={() => {
              setSouci(null);
              setOuvert(true);
            }}
          >
            {aRefaire ? TC.reconnecter : TC.connecter}
          </button>
        )}
        {souci && (
          <p role="status" className="m-0 basis-full text-[13px] text-muted-ink">
            {souci}
          </p>
        )}
      </div>
      <Dialog open={ouvert} onOpenChange={(o) => !o && !occupe && setOuvert(false)}>
        <DialogContent className="max-w-[360px] rounded-[24px]">
          <div className="mx-auto mt-2 flex items-center gap-3" aria-hidden="true">
            <Tete couleur={0} yeux={0} className="w-14 flex-none" />
            <span className="h-px w-8 bg-line" />
            <Tuile carte={carte} grande />
          </div>
          <DialogTitle className="mt-1 text-center text-[17px] font-bold">{TC.seConnecterA(carte.nom)}</DialogTitle>
          <div className="mt-2 flex gap-2">
            <Button type="button" variant="outline" className="h-10 flex-1 rounded-full" disabled={occupe} onClick={() => setOuvert(false)}>
              {TC.annuler}
            </Button>
            <Button type="button" className="h-10 flex-1 rounded-full font-bold" disabled={occupe} onClick={() => void continuer()}>
              {TC.continuer}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
