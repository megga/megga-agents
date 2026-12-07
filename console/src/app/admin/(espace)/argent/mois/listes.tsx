"use client";

import { useState } from "react";
import { ChampRecherche, Filtres, type ChoixFiltres } from "@/components/admin/pieces";
import { ecrire, montantDevise, type Devise } from "@/lib/admin/argent-devises";
import type { ClientDuMois } from "@/lib/admin/argent-ecran";
import { TA } from "@/lib/admin/textes";
import { TAG } from "@/lib/admin/textes-argent";
import { BoutonToutVoir } from "../cadre";
import { Pastille } from "./pastille";
import { groupeDevise } from "./rentrees";

// Les parties du mois qui vivent dans le navigateur : la carte du panneau (Bientôt à court ou En retard, au choix des
// pilules) et la page « Tout voir » des meilleurs clients, avec sa recherche.

/** La carte du panneau : deux pilules, la liste choisie (rendue par le serveur), « Tout voir » vers la page des abonnements. */
export function CarteSuivre({ courts, retards }: { courts: React.ReactNode; retards: React.ReactNode }) {
  const [liste, setListe] = useState<"courts" | "retards">("courts");
  return (
    <section className="ag-carte ag-liste" aria-label={liste === "courts" ? TA.bientotACourt : TA.enRetard}>
      <div className="ag-th">
        <div className="ko-pils ag-lt" role="group" aria-label={TAG.liste}>
          <button type="button" className="ko-pil" aria-pressed={liste === "courts"} onClick={() => setListe("courts")}>
            {TA.bientotACourt}
          </button>
          <button type="button" className="ko-pil" aria-pressed={liste === "retards"} onClick={() => setListe("retards")}>
            {TA.enRetard}
          </button>
        </div>
        <BoutonToutVoir page="abonnements" />
      </div>
      <div className="ag-ls">{liste === "courts" ? courts : retards}</div>
    </section>
  );
}

/**
 * La page « Tout voir » des meilleurs clients : le total dans la devise de lecture, la recherche, le filtre Devise, puis le
 * rang, l'entreprise, l'offre, le revenu du mois dans sa devise, la part.
 */
export function TousLesClients({ clients, lecture, devises }: { clients: ClientDuMois[]; lecture: Devise; devises: readonly Devise[] }) {
  const [q, setQ] = useState("");
  const [choix, setChoix] = useState<ChoixFiltres>({});
  const filtre = choix.devise ?? [];
  const cherche = q.trim().toLocaleLowerCase("fr");
  const lignes = clients
    .map((c, i) => ({ ...c, rang: i + 1 }))
    .filter((c) => (!cherche || c.nom.toLocaleLowerCase("fr").includes(cherche)) && (!filtre.length || filtre.includes(c.devise)));
  const total = lignes.some((c) => c.lecture === null) ? null : lignes.reduce((n, c) => n + (c.lecture ?? 0), 0);
  return (
    <>
      <div className="ag-chips">
        <span><i>{TAG.total}</i><b>{total === null ? TA.inconnu : montantDevise(Math.round(total), lecture)}</b></span>
      </div>
      <div className="ag-pj-barre">
        <ChampRecherche valeur={q} onChange={setQ} etiquette={TA.chercher} indication={TA.chercher} />
        <div className="ag-filtres">
          <Filtres groupes={groupeDevise(devises)} choisis={choix} onAppliquer={setChoix} />
        </div>
      </div>
      <div className="ag-pj-liste" style={{ "--cols": "34px minmax(0,1fr) 150px 110px 72px" } as React.CSSProperties}>
        <div className="ag-lg t">
          <span>{TAG.rang}</span>
          <span>{TAG.entreprise}</span>
          <span className="ag-tel-cache">{TAG.offre}</span>
          <span className="d">{TAG.revenuDuMois}</span>
          <span className="d ag-tel-cache">{TAG.part}</span>
        </div>
        {lignes.map((c) => (
          <div key={c.client} className="ag-lg">
            <span className="ag-rang">{c.rang}</span>
            <span className="ag-cl">
              <Pastille nom={c.nom} />
              <b>{c.nom}</b>
            </span>
            <span className="o ag-tel-cache">{c.offre ?? TAG.sansOffre}</span>
            <span className="m">{montantDevise(Math.round(c.revenu), c.devise)}</span>
            <span className="m ag-tel-cache">{c.part === null ? TA.inconnu : `${ecrire(c.part, Number.isInteger(c.part) ? 0 : 1)} %`}</span>
          </div>
        ))}
        {!lignes.length && <p className="ag-pj-vide">{TAG.aucuneLigne}</p>}
      </div>
    </>
  );
}
