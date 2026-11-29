import { retirerDoubleAuthentification } from "@/lib/admin/comptes";
import { garde } from "@/lib/admin/garde";

// Retirer la double authentification d'un compte (lot C1.4c), pour qui a perdu son application et ses codes de secours. Mêmes
// règles que la suspension (peutAgirSur) ; rien du corps au journal.
export const DELETE = garde(
  { droit: "comptes.gerer", action: "comptes.sansDoubleAuthentification", cible: (p: { id: string }) => `compte:${p.id}`, detail: () => null },
  async ({ acces, params, db }) => {
    await retirerDoubleAuthentification(db, acces, params.id);
    return { ok: true };
  },
);
