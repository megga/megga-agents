import { Bandeau } from "@/components/admin/erreurs";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { adresseFacture, attendPaiement, jourDe, resteAPayer, type FactureEntreprise, type StatutFacture } from "@/lib/admin/facturation";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";
import { PaiementRecu } from "./facturation";

// Les factures d'une entreprise, lues chez Stripe à chaque visite (l'atelier). Elles arrivent après le reste de l'onglet
// (Suspense, page.tsx) : Stripe lent ou en panne ne retient pas les chiffres du mois.

const ETAT: Record<StatutFacture, string> = {
  brouillon: "silence", a_payer: "ecart", en_retard: "panne", refusee: "panne", payee: "forme", annulee: "silence", irrecouvrable: "souci",
};

function Ligne({ id, f, regler }: { id: string; f: FactureEntreprise; regler: boolean }) {
  const nom = TE.factureNumero(f.numero, TA.montantEn(f.montant, f.devise));
  const attend = attendPaiement(f);
  const reste = resteAPayer(f);
  const page = adresseFacture(f.lien);
  const pdf = adresseFacture(f.pdf);
  return (
    <div className="ken-l flex-wrap">
      <span className="ken-l-txt min-w-[180px]">
        <b>{nom}</b>
        <span>{TE.factureDates(jourDe(f.quand), attend ? jourDe(f.echeance) : null, reste === null ? null : TA.montantEn(reste, f.devise))}</span>
      </span>
      <span className="ken-etat" data-etat={ETAT[f.statut] ?? "silence"}>{TE.statutsFacture[f.statut] ?? f.statut}</span>
      {page && <a href={page} target="_blank" rel="noreferrer" className="ko-btn2" aria-label={`${TE.voirFacture} ${nom}`}>{TE.voirFacture}</a>}
      {pdf && <a href={pdf} target="_blank" rel="noreferrer" className="ko-btn2" aria-label={`${TE.pdf} ${nom}`}>{TE.pdf}</a>}
      {regler && attend && <PaiementRecu id={id} facture={f.id} nom={nom} />}
    </div>
  );
}

export async function Factures({ id, regler }: { id: string; regler: boolean }) {
  const lues = await ouRefus(atelier.facturesDe(id));
  // Un atelier d'avant le 25.12.2026 ne connaît pas cette lecture : comme sans facture.
  if (lues instanceof RefusChamps && lues.statut !== 404) return <Bandeau etat="warn">{lues.message}</Bandeau>;
  const factures = lues instanceof RefusChamps ? [] : lues.factures;
  if (!factures.length) return <p className="ken-vide">{TE.aucuneFacture}</p>;
  return factures.map((f) => <Ligne key={f.id} id={id} f={f} regler={regler} />);
}
