"use client";

import { useEffect, useState } from "react";
import { Icone } from "@/components/admin/icones";
import { ChampRecherche, Filtres, type ChoixFiltres } from "@/components/admin/pieces";
import { montantDevise, totalRecu, type Devise, type Rentree } from "@/lib/admin/argent-devises";
import { TA } from "@/lib/admin/textes";
import { TAG } from "@/lib/admin/textes-argent";
import { Pastille } from "./pastille";

// La page « Rentrées » du mois (toile Console MEGGA, Argent.dc.html, « Facture en euros » et « Mois, filtre Devise ») : la
// recherche, Tout / Reçus / Refusés, le filtre Devise, le total reçu dans la devise de lecture, puis chaque facture dans sa
// devise. Une ligne ouvre son dossier à côté : le montant dans sa devise, une fois sa conversion et son taux, puis Type,
// Forfait, Le, Numéro. Les lignes arrivent écrites par le serveur (argent-devises.ts, rentrees).

const COLS = "110px minmax(0,1fr) 250px 110px";
const COLS_OUVERT = "80px minmax(0,1fr) 120px";

/** Le filtre Devise, commun aux pages « Tout voir » du mois. */
export function groupeDevise(devises: readonly Devise[]) {
  return [{ cle: "devise", nom: TAG.devise, choix: devises.map((d) => ({ cle: d, nom: d })) }];
}

export function Rentrees({ lignes, lecture, devises }: { lignes: Rentree[]; lecture: Devise; devises: readonly Devise[] }) {
  const [q, setQ] = useState("");
  const [f, setF] = useState(0);
  const [choix, setChoix] = useState<ChoixFiltres>({});
  const [ouverte, setOuverte] = useState<string | null>(null);
  const filtre = choix.devise ?? [];
  const cherche = q.trim().toLocaleLowerCase("fr");
  const vues = lignes.filter(
    (l) =>
      (!cherche || l.nom.toLocaleLowerCase("fr").includes(cherche)) &&
      (!filtre.length || filtre.includes(l.devise)) &&
      (f === 0 || (f === 1 ? l.genre !== "refusee" : l.genre === "refusee")),
  );
  const total = totalRecu(vues);
  const facture = ouverte ? lignes.find((l) => l.id === ouverte) ?? null : null;
  useEffect(() => {
    if (!facture) return;
    const echap = (e: KeyboardEvent) => e.key === "Escape" && setOuverte(null);
    document.addEventListener("keydown", echap);
    return () => document.removeEventListener("keydown", echap);
  }, [facture]);
  const cols = facture ? COLS_OUVERT : COLS;
  return (
    <>
      <div className="ag-pj-pan">
        <div className="ag-chips">
          <span><i>{TAG.total}</i><b>{total === null ? TA.inconnu : montantDevise(Math.round(total), lecture)}</b></span>
        </div>
        <div className="ag-pj-barre">
          <ChampRecherche valeur={q} onChange={setQ} etiquette={TA.chercher} indication={TA.chercher} />
          <div className="ko-pils" role="group" aria-label={TAG.liste}>
            {TAG.pilsRentrees.map((nom, i) => (
              <button key={nom} type="button" className="ko-pil" aria-pressed={f === i} onClick={() => setF(i)}>
                {nom}
              </button>
            ))}
          </div>
          <div className="ag-filtres">
            <Filtres groupes={groupeDevise(devises)} choisis={choix} onAppliquer={(c) => { setChoix(c); setOuverte(null); }} />
          </div>
        </div>
        <div className="ag-pj-liste" style={{ "--cols": cols } as React.CSSProperties}>
          <div className="ag-lg t">
            <span>{TAG.date}</span>
            <span>{TAG.entreprise}</span>
            {!facture && <span>{TAG.type}</span>}
            <span className="d">{TAG.montant}</span>
          </div>
          {vues.map((l) => {
            const sel = l.id === ouverte;
            return (
              <div key={l.id} className={"ag-lg ag-ouv" + (sel ? " ag-sel" : "")}>
                <button type="button" className="ag-ouvre" aria-label={TAG.ouvrirLaFacture(l.nom, l.date)} aria-expanded={sel}
                  onClick={() => setOuverte(sel ? null : l.id)} />
                <span className="dt">{l.date}</span>
                <span className="ag-cl"><Pastille nom={l.nom} /><b>{l.nom}</b></span>
                {!facture && <span className="o">{TAG.genres[l.genre]}</span>}
                <span className={"m" + (l.genre === "refusee" ? " souci" : "")}>{l.texte}</span>
              </div>
            );
          })}
          {!vues.length && <p className="ag-pj-vide">{TAG.aucuneLigne}</p>}
        </div>
      </div>
      {facture && (
        <aside className="ag-fd" aria-label={TAG.facture}>
          <div className="ag-fd-t">
            <Pastille nom={facture.nom} />
            <b>{facture.nom}</b>
            <button type="button" className="ag-fd-x" aria-label={TAG.fermerLaFacture} onClick={() => setOuverte(null)}>
              <Icone nom="fermer" className="size-[14px]" />
            </button>
          </div>
          <div className="ag-fd-m">
            <b className={facture.genre === "refusee" ? "souci" : undefined}>{facture.texte}</b>
            {facture.conversion && <span className="ag-fd-c">{facture.conversion.montant}<i>{facture.conversion.taux}</i></span>}
          </div>
          <div className="ag-kv">
            <span>{TAG.type}</span><b>{TAG.genres[facture.genre]}</b>
            <span>{TAG.forfait}</span><b>{facture.forfait ?? TAG.sansOffre}</b>
            <span>{TAG.le}</span><b>{facture.le}</b>
            <span>{TAG.numero}</span><b>{facture.id}</b>
          </div>
        </aside>
      )}
    </>
  );
}
