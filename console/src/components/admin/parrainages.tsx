import { Pastille, type Etat } from "@/components/admin/pastille";
import { Tableau } from "@/components/admin/tableau";
import { Tuile } from "@/components/admin/tuile";
import { TA } from "@/lib/admin/textes";
import { TP } from "@/lib/admin/textes-parrainage";
import type { EtatParrainage, LigneParrainage } from "@/lib/parrainage";

// Le parrainage vu de MEGGA (docs/parrainage.md), commun aux entreprises (Payants) et aux clones : les totaux en tuiles, la
// liste des parrainages avec leur état ; les gestes de chaque ligne viennent de la page (gestes), selon ses droits.

const COULEUR: Record<EtatParrainage, Etat> = { inscrit: "faint", recompense: "ok", plafond: "warn", refuse: "accent" };
/** L'ordre des tuiles ; un total inconnu de la console se montre après, sous son nom. */
const ORDRE = ["codes", "inscrits", "recompenses", "plafond", "refuses", "credits_donnes", "conversations_donnees"];

export function TotauxParrainage({ totaux }: { totaux: Record<string, number> }) {
  const cles = [...ORDRE.filter((k) => k in totaux), ...Object.keys(totaux).filter((k) => !ORDRE.includes(k))];
  if (!cles.length) return null;
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
      {cles.map((k) => (
        <Tuile key={k} titre={TP.totaux[k] ?? k.replaceAll("_", " ")} valeur={TA.nombre(totaux[k])} etat={k === "refuses" && totaux[k] > 0 ? "accent" : undefined} />
      ))}
    </div>
  );
}

function EtatLigne({ l }: { l: LigneParrainage }) {
  if (!l.etat) return <Pastille etat="faint" texte={TP.etatInconnu} />;
  const motif = l.etat === "refuse" && l.motif ? TP.motifs[l.motif] : null;
  return <Pastille etat={COULEUR[l.etat]} texte={motif ? `${TP.etats[l.etat]}, ${motif}` : TP.etats[l.etat]} />;
}

/** nom : le nom d'un client ou d'un titulaire à montrer (son identifiant sinon) ; gestes : ceux d'une ligne, ou rien. */
export function ListeParrainages({ lignes, nom = (id) => id, gestes }: {
  lignes: LigneParrainage[];
  nom?: (id: string) => string;
  gestes?: (l: LigneParrainage) => React.ReactNode;
}) {
  const avecCode = lignes.some((l) => l.code);
  const colonnes = [TP.filleul, TP.parrain, ...(avecCode ? [TP.code] : []), TP.etat, TP.inscritLe, TP.payeLe, ...(gestes ? [TP.geste] : [])];
  return (
    <Tableau
      colonnes={colonnes}
      vide={TP.vide}
      replier={avecCode ? [2, 4, 5] : [3, 4]}
      lignes={lignes.map((l) => [
        <b key="filleul" className="font-bold break-all">{nom(l.filleul)}</b>,
        <span key="parrain" className="break-all">{l.parrain ? nom(l.parrain) : <span className="text-faint">{TP.sansParrain}</span>}</span>,
        ...(avecCode ? [<span key="code" className="tracking-[0.08em] whitespace-nowrap">{l.code ?? TA.inconnu}</span>] : []),
        <EtatLigne key="etat" l={l} />,
        <span key="cree" className="whitespace-nowrap">{l.cree_le ? TA.instant(l.cree_le) : TA.inconnu}</span>,
        <span key="paye" className="whitespace-nowrap">{l.paye_le ? TA.instant(l.paye_le) : TA.inconnu}</span>,
        ...(gestes ? [<span key="gestes">{gestes(l)}</span>] : []),
      ])}
    />
  );
}
