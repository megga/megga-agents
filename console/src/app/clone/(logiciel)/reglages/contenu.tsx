import { notFound } from "next/navigation";
import { BentoReglages } from "@/components/clone/reglages";
import { sectionDe } from "@/components/clone/sections-reglages";
import { gardeClone } from "@/lib/clone-garde";
import { sansForfait } from "@/lib/clone-paiement";
import { borne, paiementDuClone } from "@/lib/clone-profil";
import { type Recherche, sectionReglages } from "./sections";

/**
 * Les Réglages d'une adresse (/clone/reglages/<section>/<page>) : sans section, Général (et le menu seul sur un téléphone).
 * pleinePage : ouverts par leur adresse (un lien, un retour de Google), et non par-dessus un écran du logiciel. Forfait et
 * crédits quitte le menu paiement coupé (lot 3 de l'audit) : l'abonnement se lit en même temps que la section, une seule
 * fois par requête, et le menu ne l'attend pas plus d'une seconde et demie. Sans réponse, la section n'est au menu que si
 * c'est elle qu'on ouvre (elle dit alors la panne) : paiement coupé, la production d'aujourd'hui, rien n'apparaît.
 */
export async function ContenuReglages({ chemin, recherche, pleinePage }: { chemin: string[]; recherche: Recherche; pleinePage: boolean }) {
  const e = await gardeClone();
  const section = sectionDe(chemin);
  if ((chemin.length && !section) || chemin.length > 2) notFound();
  const [{ contenu, sousPage }, paiement] = await Promise.all([
    sectionReglages(e, section ?? "general", chemin[1], recherche),
    borne(1_500, () => paiementDuClone(e.lien.titulaire), null),
  ]);
  const cacher = paiement ? sansForfait(paiement) : section !== "forfait";
  return (
    <BentoReglages section={section ?? "general"} ouverte={!!section} sousPage={sousPage} pleinePage={pleinePage} cachees={cacher ? ["forfait"] : []}>
      {contenu}
    </BentoReglages>
  );
}
