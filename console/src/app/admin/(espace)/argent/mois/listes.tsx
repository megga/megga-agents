"use client";

import { useState } from "react";
import { ChampRecherche } from "@/components/admin/pieces";
import type { ClientDuMois } from "@/lib/admin/argent-ecran";
import { TA } from "@/lib/admin/textes";
import { TAG } from "@/lib/admin/textes-argent";
import { BoutonToutVoir } from "../cadre";
import { Pastille } from "./pastille";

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

/** La page « Tout voir » des meilleurs clients : le rang, l'entreprise, l'offre, le revenu du mois, la part. */
export function TousLesClients({ clients, devise }: { clients: ClientDuMois[]; devise: string }) {
  const [q, setQ] = useState("");
  const cherche = q.trim().toLocaleLowerCase("fr");
  const lignes = clients.map((c, i) => ({ ...c, rang: i + 1 })).filter((c) => !cherche || c.nom.toLocaleLowerCase("fr").includes(cherche));
  return (
    <>
      <div className="ag-pj-barre">
        <ChampRecherche valeur={q} onChange={setQ} etiquette={TA.chercher} indication={TA.chercher} />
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
            <span className="m">{`${TA.nombre(Math.round(c.revenu))} ${devise}`}</span>
            <span className="m ag-tel-cache">{`${TA.nombre(c.part)} %`}</span>
          </div>
        ))}
        {!lignes.length && <p className="ag-pj-vide">{TAG.aucuneLigne}</p>}
      </div>
    </>
  );
}
