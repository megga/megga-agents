import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auClone } from "@/lib/clone";
import { pret } from "@/lib/base";
import { neDUnFournisseur } from "@/lib/fournisseurs";
import { etapeClone } from "@/lib/clone-garde";
import { ADRESSE_PLACE, COOKIE_OFFRE, doitChoisir, lireCookieOffre, offreVoulue, placeDuTitulaire, termineDe } from "@/lib/clone-paiement";
import { borne, etatDuClone, paiementDuClone } from "@/lib/clone-profil";
import { GarderOffreVoulue } from "../inscription/offre-voulue";
import { EcranEssai } from "./offres";

// « Votre essai » (lot 3 de l'audit ; toile O7c-Essai-Offres et T-Essai) : l'écran 8, à la fin de l'onboarding (lot O6), tant
// que le titulaire n'a ni essai ni abonnement et que le paiement est ouvert. Stripe y ramène le titulaire (?session=cs_…) :
// l'abonnement est relu tout de suite (une seconde fois si Stripe tarde), puis le logiciel, qui renvoie ici si l'abonnement
// n'est toujours pas là. L'onboarding pas fini passe avant (l'offre de l'adresse le suit) ; paiement coupé, porte muette, ou
// déjà un essai ou un abonnement : le logiciel. L'offre venue du site : dans l'adresse (un compte qui avait déjà son clone,
// gardée alors dans le cookie pour un retour de Stripe sans paiement) ou dans le cookie de l'inscription.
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
    redirect(ADRESSE_PLACE.logiciel);
  }
  const [etat, p] = await Promise.all([etatDuClone(titulaire), paiementDuClone(titulaire)]);
  const parAdresse = offreVoulue({ offre, rythme });
  const place = placeDuTitulaire(termineDe(etat), p);
  // L'onboarding pas fini : il reprend, l'offre de l'adresse avec lui (sa page la garde pour l'écran 8).
  if (place === "premiers-pas")
    redirect(parAdresse ? `${ADRESSE_PLACE["premiers-pas"]}?offre=${parAdresse.offre}&rythme=${parAdresse.rythme}` : ADRESSE_PLACE["premiers-pas"]);
  // Rien à choisir, ou rien de lisible (la porte muette, même sur l'onboarding) : le logiciel, qui dit la panne sans renvoyer.
  if (place === "logiciel" || !p || !doitChoisir(p)) redirect(ADRESSE_PLACE.logiciel);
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
