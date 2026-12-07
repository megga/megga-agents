import { Refus } from "@/lib/agents";
import { atelierEntreprises } from "@/lib/admin/atelier-entreprises";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TP } from "@/lib/admin/textes-parrainage";
import { LONGUEUR_CODE, normaliserCode } from "@/lib/parrainage";

// Le code de parrainage saisi dans l'onglet Identité ({ code }) : le client est rattaché à son parrain, tant qu'il n'en a pas
// et n'a rien payé (l'atelier le vérifie, docs/parrainage.md). tarifs.regler, comme les autres gestes du parrainage ; le
// journal garde le geste, pas le code.
export const PUT = garde(
  { droit: "tarifs.regler", client: (p: { id: string }) => p.id, action: "parrainage.rattacher", detail: () => null },
  async ({ params, corps }) => {
    const code = estObjet(corps) ? normaliserCode(corps.code) : "";
    if (code.length !== LONGUEUR_CODE) throw new Refus(400, TP.codeInvalide);
    return atelierEntreprises.rattacherParrain(params.id, code);
  },
);
