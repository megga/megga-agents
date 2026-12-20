import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auClone } from "@/lib/clone";
import { pret } from "@/lib/base";
import { neDUnFournisseur } from "@/lib/fournisseurs";
import { etapeClone } from "@/lib/clone-garde";
import { COOKIE_OFFRE, doitChoisir, lireCookieOffre, offreVoulue } from "@/lib/clone-paiement";
import { borne, paiementDuClone } from "@/lib/clone-profil";
import { GarderOffreVoulue } from "../inscription/offre-voulue";
import { EcranEssai } from "./offres";

// « Votre essai » (lot 3 de l'audit ; toile O7c-Essai-Offres et T-Essai) : après la première protection, avant l'onboarding,
// tant que le titulaire n'a ni essai ni abonnement et que le paiement est ouvert. Stripe y ramène le titulaire
// (?session=cs_…) : l'abonnement est relu tout de suite (une seconde fois si Stripe tarde), puis l'onboarding. Paiement
// coupé, porte injoignable, ou déjà un essai ou un abonnement : la suite (l'onboarding mène lui-même au logiciel quand il est
// fini). L'offre venue du site : dans l'adresse (un compte qui avait déjà son clone, gardée alors dans le cookie pour un
// retour de Stripe sans paiement) ou dans le cookie de l'inscription.
export default async function PageEssai({ searchParams }: PageProps<"/clone/essai">) {
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  const titulaire = e.lien.titulaire;
  const { session, offre, rythme } = await searchParams;
  if (typeof session === "string" && /^cs_\w{1,200}$/.test(session)) {
    // Dix secondes en tout (7, puis 1 de pause et 2). Rien encore chez Stripe (« sans ») : une seconde lecture, une seconde
    // plus tard ; une panne ou un refus, non. Si l'abonnement n'est toujours pas là, les offres reviennent, et le prochain
    // clic le reprend (la porte rend 409 et l'applique).
    const retour = (ms: number) => borne(ms, () => auClone<{ etat?: unknown }>(titulaire, "/paiement/retour", { session }, process.env, ms), null);
    const r = await retour(7_000);
    if (r?.etat === "sans") {
      await new Promise((ok) => setTimeout(ok, 1_000));
      await retour(2_000);
    }
    redirect("/clone/premiers-pas");
  }
  const p = await paiementDuClone(titulaire);
  const parAdresse = offreVoulue({ offre, rythme });
  // Venu d'un lien d'offre du site avec un clone déjà là, la porte muette : le logiciel, comme avant (jamais l'onboarding).
  if (!p && parAdresse) redirect("/clone");
  if (!p || !doitChoisir(p)) redirect("/clone/premiers-pas");
  const voulue = parAdresse ?? lireCookieOffre((await cookies()).get(COOKIE_OFFRE)?.value);
  // La liste des étapes : celle de K (un compte né de Google, Microsoft ou Apple), ou celle du repli par e-mail.
  const fournisseur = await neDUnFournisseur(await pret(), e.utilisateur);
  return (
    <>
      {parAdresse && <GarderOffreVoulue offre={parAdresse.offre} rythme={parAdresse.rythme} />}
      <EcranEssai key={e.utilisateur} utilisateur={e.utilisateur} prenom={e.prenom} paiement={p} voulue={voulue} repli={!fournisseur} />
    </>
  );
}

// Propre à chaque titulaire : rendue à la demande, après la vérification de la session.
export const instant = false;
