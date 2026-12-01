import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auClone } from "@/lib/clone";
import { etapeClone } from "@/lib/clone-garde";
import { COOKIE_OFFRE, doitChoisir, lireCookieOffre, offreVoulue } from "@/lib/clone-paiement";
import { borne, paiementDuClone } from "@/lib/clone-profil";
import { EcranEssai } from "./offres";

// « Votre essai » (lot 3 de l'audit ; toile O7c-Essai-Offres et T-Essai) : après la première protection, avant l'onboarding,
// tant que le titulaire n'a ni essai ni abonnement et que le paiement est ouvert. Stripe y ramène le titulaire
// (?session=cs_…) : l'abonnement est relu tout de suite (une seconde fois si Stripe tarde), puis l'onboarding. Paiement
// coupé, porte injoignable, ou déjà un essai ou un abonnement : la suite (l'onboarding mène lui-même au logiciel quand il est
// fini). L'offre venue du site : dans l'adresse (un compte qui avait déjà son clone) ou dans le cookie de l'inscription.
export default async function PageEssai({ searchParams }: PageProps<"/clone/essai">) {
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  const titulaire = e.lien.titulaire;
  const { session, offre, rythme } = await searchParams;
  if (typeof session === "string" && /^cs_\w{1,200}$/.test(session)) {
    const retour = () => borne(8_000, () => auClone<{ etat?: unknown }>(titulaire, "/paiement/retour", { session }, process.env, 8_000), null);
    // Sans réponse, ou rien encore chez Stripe : une seconde lecture. Si l'abonnement n'est toujours pas là, les offres
    // reviennent, et le prochain clic le reprend (la porte rend 409 et l'applique).
    const r = await retour();
    if (!r || r.etat === "sans") await retour();
    redirect("/clone/premiers-pas");
  }
  const p = await paiementDuClone(titulaire);
  if (!p || !doitChoisir(p)) redirect("/clone/premiers-pas");
  const voulue = offreVoulue({ offre, rythme }) ?? lireCookieOffre((await cookies()).get(COOKIE_OFFRE)?.value);
  return <EcranEssai key={e.utilisateur} utilisateur={e.utilisateur} paiement={p} voulue={voulue} />;
}

// Propre à chaque titulaire : rendue à la demande, après la vérification de la session.
export const instant = false;
