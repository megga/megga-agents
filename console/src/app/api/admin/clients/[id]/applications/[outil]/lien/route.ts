import { atelierEntreprises } from "@/lib/admin/atelier-entreprises";
import { garde } from "@/lib/admin/garde";

// Le lien où le client connecte lui-même une application que MEGGA propose (toile Entreprises, onglet Applications, « Copier
// le lien de connexion ») : rien ne se connecte sans lui. Pour un client du périmètre, avec acces.gerer ; noté au journal.
export const POST = garde(
  { droit: "acces.gerer", client: (p: { id: string; outil: string }) => p.id, action: "applications.lien", detail: (_c, p) => ({ application: p.outil }) },
  async ({ params }) => {
    const r = await atelierEntreprises.lienApplication(params.id, params.outil);
    return { lien: r.lien };
  },
);
