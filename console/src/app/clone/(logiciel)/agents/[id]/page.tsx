import { notFound, redirect } from "next/navigation";
import { Panne } from "@/components/clone/etats";
import { idAgent, PREMIER } from "@/lib/clone-agents";
import { gardeClone } from "@/lib/clone-garde";
import { ADRESSE_PLACE, avisDe, placeDuTitulaire, termineDe } from "@/lib/clone-paiement";
import { etatDuClone, paiementDuClone, pauseDuClone, profilDuClone } from "@/lib/clone-profil";
import { TC } from "@/lib/textes-clone";
import { Bandeau } from "../../bandeau";
import { ConversationAgent, EnTeteDeLAgent } from "./ecran";

// La conversation avec un agent (docs/clones-et-agents.md, lot 2 ; lot F du multi-agents côté porte) : le même écran que
// celle du clone, sous la pastille de l'agent. La conversation du clone, le premier agent, a son adresse : /clone, où le
// premier rang renvoie. Les mêmes gardes que la conversation du clone : l'onboarding et « Votre essai » passent
// avant, et l'avis de l'argent retire la saisie quand le clone attend (un agent attend avec lui). Le même bandeau : la pause du
// clone, ou son arrêt par MEGGA, retient aussi les actions de ses agents.
export default async function EspaceAgent({ params }: PageProps<"/clone/agents/[id]">) {
  const e = await gardeClone();
  const id = idAgent((await params).id);
  if (!id) notFound();
  if (id === PREMIER) redirect("/clone");
  const [etat, paiement, profil, pause] = await Promise.all([etatDuClone(e.lien.titulaire), paiementDuClone(e.lien.titulaire), profilDuClone(e.lien.titulaire), pauseDuClone(e.lien.titulaire)]);
  const place = placeDuTitulaire(termineDe(etat), paiement);
  if (place && place !== "logiciel") redirect(ADRESSE_PLACE[place]);
  const avis = avisDe(paiement);
  return (
    <>
      <EnTeteDeLAgent id={id} />
      <Bandeau avis={etat ? avis : null} paiement={paiement} nom={profil.nom} pause={pause} />
      {!etat ? <Panne texte={TC.conversationIndisponible} /> : <ConversationAgent id={id} cloneAttend={!!avis?.attend} />}
    </>
  );
}

export const instant = false;
