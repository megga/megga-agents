import { exigerPerimetreComplet } from "@/lib/admin/acces";
import { identifiant } from "@/lib/admin/clones";
import { supprimerCompteDuClone } from "@/lib/admin/comptes";
import { garde } from "@/lib/admin/garde";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";

// Supprimer le compte d'un titulaire depuis la fiche de son clone, pour qu'il se réinscrive avec la même adresse : son clone à
// la porte, puis tout son compte, par la suppression partagée (supprimerCompteDuClone, lib/admin/comptes.ts). Un compte de
// client seulement, jamais celui d'un membre de l'équipe ; la main du membre comme pour suspendre, sur un périmètre complet.
// Noté au journal, sans l'adresse. Rejouable après une panne à mi-chemin.
export const POST = garde(
  { droit: "comptes.gerer", action: "comptes.supprime", cible: (p: { id: string }) => `clone:${p.id}`, detail: () => null },
  async ({ acces, params, db }) => {
    exigerPerimetreComplet(acces);
    const id = identifiant(params.id);
    if (!id) throw new Refus(400, TCA.identifiantInvalide);
    await supprimerCompteDuClone(db, acces, id);
    return { supprime: true };
  },
);
