import { notFound } from "next/navigation";
import { Bandeau } from "@/components/admin/erreurs";
import { Pastille, type Etat } from "@/components/admin/pastille";
import { Tuile } from "@/components/admin/tuile";
import { accueil, gardeEspace } from "@/lib/accueil";
import { atelierBranche, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { TA } from "@/lib/admin/textes";
import { T } from "@/lib/textes";
import { GesteStripe } from "./stripe";

// L'abonnement du client (lot E4.3) : son forfait, son statut, ses conversations du mois et le prix, en tuiles de l'admin ;
// puis payer par carte, ou gérer son paiement chez Stripe, selon ce que l'atelier permet (peut_payer, peut_gerer). Au client seul : l'équipe de MEGGA a ses gestes dans l'admin.
// Lu au nom du client : jamais le revenu, le coût ni la marge de MEGGA.

const ETAT: Record<string, Etat> = { essai: "faint", actif: "ok", retard: "accent", parti: "faint" };

export default async function AbonnementEspace({ params }: PageProps<"/accueil/[client]/abonnement">) {
  const { client } = await params;
  const a = await gardeEspace(client);
  if (!a.externe) notFound();
  if (!atelierBranche()) notFound();
  const titre = <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{T.menuAbonnement}</h1>;
  const r = await ouRefus(accueil.abonnement(client));
  if (r instanceof RefusChamps) {
    return (
      <>
        {titre}
        <Bandeau etat={r.statut === 404 ? "faint" : "accent"}>{r.statut === 404 ? T.sansAbonnement : T.serviceIndisponible}</Bandeau>
      </>
    );
  }
  const forfait = r.forfait ? `${r.forfait}, ${T.rythmes[r.rythme] ?? r.rythme}` : TA.inconnu;
  const conversations = r.consommees === null ? TA.inconnu : T.conversationsSur(TA.nombre(r.consommees), TA.nombre(r.enveloppe));
  return (
    <>
      {titre}
      <span><Pastille etat={ETAT[r.statut] ?? "faint"} texte={T.statuts[r.statut] ?? r.statut} /></span>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
        <Tuile titre={T.forfait} valeur={forfait} />
        <Tuile titre={T.conversationsDuMois} valeur={conversations} />
        <Tuile titre={r.rythme === "annuel" ? T.prixParMoisAnnuel : T.prixParMois} valeur={r.prix_du_mois === null ? TA.inconnu : TA.montantEn(r.prix_du_mois, r.devise)} />
      </div>
      {r.peut_gerer ? <GesteStripe client={client} quoi="portail" /> : r.peut_payer && <GesteStripe client={client} quoi="lien" />}
    </>
  );
}

export const instant = false;
