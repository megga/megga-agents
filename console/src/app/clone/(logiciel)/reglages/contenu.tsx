import { notFound } from "next/navigation";
import { BentoReglages } from "@/components/clone/reglages";
import { sectionDe } from "@/components/clone/sections-reglages";
import { gardeClone } from "@/lib/clone-garde";
import { type Recherche, sectionReglages } from "./sections";

/**
 * Les Réglages d'une adresse (/clone/reglages/<section>/<page>) : sans section, Général (et le menu seul sur un téléphone).
 * pleinePage : ouverts par leur adresse (un lien, un retour de Google), et non par-dessus un écran du logiciel.
 */
export async function ContenuReglages({ chemin, recherche, pleinePage }: { chemin: string[]; recherche: Recherche; pleinePage: boolean }) {
  const e = await gardeClone();
  const section = sectionDe(chemin);
  if ((chemin.length && !section) || chemin.length > 2) notFound();
  const { contenu, sousPage } = await sectionReglages(e, section ?? "general", chemin[1], recherche);
  return (
    <BentoReglages section={section ?? "general"} ouverte={!!section} sousPage={sousPage} pleinePage={pleinePage}>
      {contenu}
    </BentoReglages>
  );
}
