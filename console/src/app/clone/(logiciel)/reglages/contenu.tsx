import { notFound } from "next/navigation";
import { BentoReglages } from "@/components/clone/reglages";
import { sectionDe } from "@/components/clone/sections-reglages";
import { gardeClone } from "@/lib/clone-garde";
import { sansForfait } from "@/lib/clone-paiement";
import { paiementDuClone } from "@/lib/clone-profil";
import { type Recherche, sectionReglages } from "./sections";

/**
 * Les Réglages d'une adresse (/clone/reglages/<section>/<page>) : sans section, Général (et le menu seul sur un téléphone).
 * pleinePage : ouverts par leur adresse (un lien, un retour de Google), et non par-dessus un écran du logiciel. Forfait et
 * crédits quitte le menu paiement coupé (lot 3 de l'audit) : l'abonnement se lit en même temps que la section, une seule
 * fois par requête ; une porte qui ne répond pas le laisse au menu (la section dit alors la panne).
 */
export async function ContenuReglages({ chemin, recherche, pleinePage }: { chemin: string[]; recherche: Recherche; pleinePage: boolean }) {
  const e = await gardeClone();
  const section = sectionDe(chemin);
  if ((chemin.length && !section) || chemin.length > 2) notFound();
  const [{ contenu, sousPage }, paiement] = await Promise.all([sectionReglages(e, section ?? "general", chemin[1], recherche), paiementDuClone(e.lien.titulaire)]);
  return (
    <BentoReglages section={section ?? "general"} ouverte={!!section} sousPage={sousPage} pleinePage={pleinePage} cachees={sansForfait(paiement) ? ["forfait"] : []}>
      {contenu}
    </BentoReglages>
  );
}
