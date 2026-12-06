import { atelierEntreprises } from "@/lib/admin/atelier-entreprises";
import { garde } from "@/lib/admin/garde";
import { Refus } from "@/lib/agents";
import { TA } from "@/lib/admin/textes";

// Le nom d'une application proposée, au format de l'atelier (OutilPropose.id), jamais un chemin (« .. ») vers une autre route de l'atelier.
const OUTIL = /^[a-z0-9][a-z0-9-]{1,30}$/;

// Le lien où le client connecte lui-même une application que MEGGA propose (toile Entreprises, onglet Applications, « Copier
// le lien de connexion ») : rien ne se connecte sans lui. Pour un client du périmètre, avec acces.gerer ; noté au journal.
export const POST = garde(
  { droit: "acces.gerer", client: (p: { id: string; outil: string }) => p.id, action: "applications.lien", detail: (_c, p) => ({ application: OUTIL.test(p.outil) ? p.outil : null }) },
  async ({ params }) => {
    if (!OUTIL.test(params.outil)) throw new Refus(404, TA.introuvable);
    const r = await atelierEntreprises.lienApplication(params.id, params.outil);
    return { lien: r.lien };
  },
);
