import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Bandeau } from "@/components/admin/erreurs";
import { Pastille, type Etat } from "@/components/admin/pastille";
import { Tuile } from "@/components/admin/tuile";
import { accueil, gardeEspace } from "@/lib/accueil";
import { atelierBranche, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { jourDe } from "@/lib/admin/facturation";
import { TA } from "@/lib/admin/textes";
import { T } from "@/lib/textes";
import { offresLues } from "@/lib/offres";
import { ChoixDepassementClient } from "./depassement";
import { FacturesClient } from "./factures";
import { OffresClient } from "./offres";
import { GesteStripe } from "./stripe";

// L'abonnement du client (lot E4.3) : son forfait, son statut, ses conversations du mois et le prix, en tuiles de l'admin ;
// puis payer par carte, ou gérer son paiement chez Stripe, selon ce que l'atelier permet (peut_payer, peut_gerer) ; enfin ses
// factures. Un retard et une fin prévue se disent en tête. Au client seul : l'équipe de MEGGA a ses gestes dans l'admin.
// Lu au nom du client : jamais le revenu, le coût ni la marge de MEGGA.

const ETAT: Record<string, Etat> = { essai: "faint", actif: "ok", retard: "accent", parti: "faint" };

export default async function AbonnementEspace({ params }: PageProps<"/accueil/[client]/abonnement">) {
  const { client } = await params;
  const a = await gardeEspace(client);
  if (!a.externe) notFound();
  if (!atelierBranche()) notFound();
  const titre = <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{T.menuAbonnement}</h1>;
  const [r, lues] = await Promise.all([ouRefus(accueil.abonnement(client)), ouRefus(accueil.offres(client))]);
  // Sans catalogue, sous contrat ou avec un atelier d'avant : la partie n'y est pas.
  const offres = lues instanceof RefusChamps ? null : offresLues(lues);
  const prix = r instanceof RefusChamps ? null : r.prix_du_mois;
  const choix = offres && (offres.forfaits.length || offres.demande) ? <OffresClient client={client} offres={offres} prixActuel={prix} /> : null;
  if (r instanceof RefusChamps) {
    return (
      <>
        {titre}
        <Bandeau etat={r.statut === 404 ? "faint" : "accent"}>{r.statut === 404 ? T.sansAbonnement : T.serviceIndisponible}</Bandeau>
        {r.statut === 404 && choix}
      </>
    );
  }
  const forfait = r.forfait ? `${r.forfait}, ${T.rythmes[r.rythme] ?? r.rythme}` : TA.inconnu;
  const conversations = r.consommees === null ? TA.inconnu : T.conversationsSur(TA.nombre(r.consommees), TA.nombre(r.enveloppe));
  const retard = jourDe(r.retard_depuis);
  const fin = jourDe(r.stripe.fin_prevue);
  const d = r.depassement ?? null;
  const aChoisir = !!d?.disponible && d.choix === null;
  return (
    <>
      {titre}
      {d?.suspendu && <Bandeau>{d.plafond_atteint ? T.plafondAtteint : T.agentSuspendu}</Bandeau>}
      {retard && <Bandeau>{T.retardPaiement(retard)}</Bandeau>}
      {fin && <Bandeau etat="warn">{T.finAbonnement(fin)}</Bandeau>}
      <span><Pastille etat={ETAT[r.statut] ?? "faint"} texte={T.statuts[r.statut] ?? r.statut} /></span>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
        <Tuile titre={T.forfait} valeur={forfait} />
        <Tuile titre={T.conversationsDuMois} valeur={conversations} />
        <Tuile titre={r.rythme === "annuel" ? T.prixParMoisAnnuel : T.prixParMois} valeur={r.prix_du_mois === null ? TA.inconnu : TA.montantEn(r.prix_du_mois, r.devise)} />
      </div>
      {!!r.recharges_conversations && <p className="m-0 text-[13.5px] text-muted-ink">{T.rechargesDuMois(TA.nombre(r.recharges_conversations))}</p>}
      {r.stripe.encaissement === "facture" && <p className="m-0 text-[14px] text-muted-ink">{T.parFacture}</p>}
      {d && (d.disponible || d.choix) && <ChoixDepassementClient key={`${d.choix} ${d.plafond}`} client={client} depassement={d} devise={r.devise} prix={r.rythme === "mensuel" ? r.prix_du_mois : null} />}
      {r.peut_gerer ? <GesteStripe client={client} quoi="portail" surFacture={r.stripe.encaissement === "facture"} /> : r.peut_payer && !aChoisir && <GesteStripe client={client} quoi="lien" />}
      {choix}
      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-[18px] font-extrabold">{T.facturesTitre}</h2>
        <Suspense fallback={<p className="m-0 text-[14px] text-muted-ink">{T.lectureFactures}</p>}>
          <FacturesClient client={client} />
        </Suspense>
      </section>
    </>
  );
}

export const instant = false;
