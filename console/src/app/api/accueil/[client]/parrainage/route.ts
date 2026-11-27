import { Refus } from "@/lib/agents";
import { accueil, DROIT_ACCUEIL, exigerEspace } from "@/lib/accueil";
import type { Acces } from "@/lib/admin/acces";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { codeValable, normaliserCode, vueAtelier } from "@/lib/parrainage";
import { T } from "@/lib/textes";

// Le parrainage du client (docs/parrainage.md), au nom du client et à lui seul, comme l'abonnement : le relire (GET), un
// nouveau code ({ geste: "code" }, POST), le code de l'entreprise qui lui a recommandé MEGGA ({ code }, PUT). L'atelier tient
// les règles (déjà payé, déjà un parrain, code inconnu ou suspendu) et rend la vue du client après chaque geste. Au journal,
// le geste et le code saisi.
type P = { client: string };

function auClient(acces: Acces): void {
  exigerEspace(acces);
  if (!acces.externe) throw new Refus(403, TA.sansDroit);
}

export const GET = garde({ droit: DROIT_ACCUEIL, client: (p: P) => p.client }, async ({ acces, params }) => {
  auClient(acces);
  return vueAtelier(await accueil.parrainage(params.client));
});

export const POST = garde(
  { droit: DROIT_ACCUEIL, client: (p: P) => p.client, action: "accueil.parrainage_code", detail: () => null },
  async ({ acces, params, corps }) => {
    auClient(acces);
    if (!estObjet(corps) || corps.geste !== "code") throw new Refus(400, TA.corpsObjet);
    return vueAtelier(await accueil.nouveauCodeParrainage(params.client));
  },
);

export const PUT = garde(
  {
    droit: DROIT_ACCUEIL,
    client: (p: P) => p.client,
    action: "accueil.parrain",
    detail: (c) => ({ code: estObjet(c) && codeValable(normaliserCode(c.code)) ? normaliserCode(c.code) : null }),
  },
  async ({ acces, params, corps }) => {
    auClient(acces);
    const code = estObjet(corps) ? normaliserCode(corps.code) : "";
    if (!codeValable(code)) throw new Refus(400, T.codeIncomplet);
    return vueAtelier(await accueil.saisirParrain(params.client, code));
  },
);
