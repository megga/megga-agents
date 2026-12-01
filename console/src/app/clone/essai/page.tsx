import { redirect } from "next/navigation";
import { auClone } from "@/lib/clone";
import { etapeClone } from "@/lib/clone-garde";
import { doitChoisir } from "@/lib/clone-paiement";
import { borne, paiementDuClone } from "@/lib/clone-profil";
import { EcranEssai } from "./offres";

// « Votre essai » (lot 3 de l'audit ; toile O7c-Essai-Offres et T-Essai) : après la première protection, avant l'onboarding,
// tant que le titulaire n'a ni essai ni abonnement et que le paiement est ouvert. Stripe y ramène le titulaire
// (?session=cs_…) : l'abonnement est relu tout de suite, puis l'onboarding. Paiement coupé, porte injoignable, ou déjà un
// essai ou un abonnement : la suite (l'onboarding mène lui-même au logiciel quand il est fini).
export default async function PageEssai({ searchParams }: PageProps<"/clone/essai">) {
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  const titulaire = e.lien.titulaire;
  const { session } = await searchParams;
  if (typeof session === "string" && /^cs_\w{1,200}$/.test(session)) {
    await borne(10_000, () => auClone<unknown>(titulaire, "/paiement/retour", { session }, process.env, 10_000), null);
    redirect("/clone/premiers-pas");
  }
  const p = await paiementDuClone(titulaire);
  if (!p || !doitChoisir(p)) redirect("/clone/premiers-pas");
  return <EcranEssai key={e.utilisateur} paiement={p} />;
}

// Propre à chaque titulaire : rendue à la demande, après la vérification de la session.
export const instant = false;
