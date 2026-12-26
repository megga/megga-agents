import { Pastille, type Etat } from "@/components/admin/pastille";
import { accueil } from "@/lib/accueil";
import { ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { adresseFacture, attendPaiement, jourDe, resteAPayer, type FactureEntreprise, type StatutFacture } from "@/lib/admin/facturation";
import { TA } from "@/lib/admin/textes";
import { T } from "@/lib/textes";

// Les factures du client (25.12.2026) : lues en son nom, donc les siennes seulement. Une facture à payer ouvre sa page chez
// Stripe ; toutes ont leur PDF. Elles arrivent après le reste de l'écran (Suspense, page.tsx).

const ETAT: Record<StatutFacture, Etat> = {
  brouillon: "faint", a_payer: "warn", en_retard: "accent", refusee: "accent", payee: "ok", annulee: "faint", irrecouvrable: "accent",
};
const BOUTON = "inline-flex h-9 items-center rounded-full px-4 text-[14px] font-semibold ";

function Ligne({ f }: { f: FactureEntreprise }) {
  const attend = attendPaiement(f);
  const reste = resteAPayer(f);
  const montant = TA.montantEn(f.montant, f.devise);
  const nom = f.numero ? `${f.numero}, ${montant}` : montant;
  const page = adresseFacture(f.lien);
  const pdf = adresseFacture(f.pdf);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <span className="flex min-w-[200px] flex-1 flex-col">
        <b className="text-[14.5px] font-bold">{nom}</b>
        <span className="text-[13px] text-muted-ink">{T.factureDu(jourDe(f.quand), attend ? jourDe(f.echeance) : null, reste === null ? null : TA.montantEn(reste, f.devise))}</span>
      </span>
      <Pastille etat={ETAT[f.statut] ?? "faint"} texte={T.statutsFacture[f.statut] ?? f.statut} />
      {pdf && <a href={pdf} target="_blank" rel="noreferrer" aria-label={`${T.pdfFacture} ${nom}`} className={BOUTON + "trait text-ink hover:bg-hover"}>{T.pdfFacture}</a>}
      {page && (
        <a href={page} target="_blank" rel="noreferrer" aria-label={`${attend ? T.reglerFacture : T.voirFacture} ${nom}`}
          className={BOUTON + (attend ? "bg-marque text-on-marque" : "trait text-ink hover:bg-hover")}>
          {attend ? T.reglerFacture : T.voirFacture}
        </a>
      )}
    </li>
  );
}

export async function FacturesClient({ client }: { client: string }) {
  const lues = await ouRefus(accueil.factures(client));
  if (lues instanceof RefusChamps && lues.statut !== 404) return <p role="status" className="m-0 text-[14px] text-muted-ink">{T.facturesIndisponibles}</p>;
  const factures = lues instanceof RefusChamps ? [] : lues.factures;
  if (!factures.length) return <p className="m-0 text-[14px] text-muted-ink">{T.aucuneFacture}</p>;
  return (
    <ul className="trait m-0 flex list-none flex-col divide-y divide-line rounded-2xl bg-bg p-0">
      {factures.map((f) => <Ligne key={f.id} f={f} />)}
    </ul>
  );
}
