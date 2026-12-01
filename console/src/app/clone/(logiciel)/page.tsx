import { redirect } from "next/navigation";
import { Panne } from "@/components/clone/etats";
import { EnTeteConversation } from "@/components/clone/fil";
import { gardeClone } from "@/lib/clone-garde";
import { facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { avisDe, doitChoisir } from "@/lib/clone-paiement";
import { etatDuClone, paiementDuClone, profilDuClone } from "@/lib/clone-profil";
import { ID_OUTIL } from "@/lib/clone-outils";
import { TC } from "@/lib/textes-clone";
import { AvisArgent } from "./avis-argent";
import { Conversation } from "./conversation";

// L'espace du clone : la conversation avec le clone (lot C1.5b), sous la pastille du clone (toile, Main). L'onboarding passe
// avant (lot 6 de l'audit) : l'entrée du logiciel, où mène la connexion, y reprend tant qu'il n'est pas fini, à sa dernière
// question (la mise en page le décide à l'arrivée ; cette page, pour une navigation dans l'app) ; la première protection
// mène droit à l'onboarding ; les autres écrans restent ouverts (Q18 : jamais imposé). L'accueil conversationnel n'est plus
// (Q12).
// ?outils= et ?service= : le retour de la connexion d'une application, partie de sa carte dans la conversation. L'avis de
// l'argent (lot 3 de l'audit, 3.5) en tête : le clone qui attend n'a plus de saisie.
export default async function EspaceClone({ searchParams }: PageProps<"/clone">) {
  const e = await gardeClone();
  const { outils, service } = await searchParams;
  // La porte injoignable : un souci, jamais une conversation qui ne répondrait pas.
  const [etat, paiement, profil, facteurs] = await Promise.all([
    etatDuClone(e.lien.titulaire),
    paiementDuClone(e.lien.titulaire),
    profilDuClone(e.lien.titulaire),
    pret().then((b) => facteursDe(b, e.utilisateur)),
  ]);
  if (doitChoisir(paiement)) redirect("/clone/essai");
  if (etat && etat.termine !== true) redirect("/clone/premiers-pas");
  const retourOutils = outils === "branche" || outils === "refuse" || outils === "erreur" ? outils : null;
  const serviceRetour = typeof service === "string" && ID_OUTIL.test(service) ? service : null;
  const avis = avisDe(paiement);
  return (
    <>
      <EnTeteConversation />
      {etat && avis && paiement && <AvisArgent key={`${avis.genre}-${paiement.etat}`} avis={avis} paiement={paiement} nom={profil.nom} facteurs={facteurs} />}
      {!etat ? <Panne texte={TC.conversationIndisponible} /> : <Conversation retour={retourOutils} service={serviceRetour} cloneAttend={!!avis?.attend} />}
    </>
  );
}

/** Le nom du clone dans l'onglet : celui choisi à l'onboarding. */
export async function generateMetadata() {
  const e = await gardeClone();
  return { title: (await profilDuClone(e.lien.titulaire)).nom };
}

export const instant = false;
