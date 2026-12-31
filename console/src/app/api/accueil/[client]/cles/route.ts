import { Refus } from "@/lib/agents";
import { accueil, DROIT_ACCUEIL, exigerClientSeul } from "@/lib/accueil";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { LOGICIEL } from "@/lib/cles-client";
import { T } from "@/lib/textes";

// Une clé pour un logiciel du client ({ logiciel }), créée en son nom et à lui seul : l'atelier la tire, borne leur nombre et
// leur débit, et la rend une fois ; l'écran la montre une fois. Au journal, le nom du logiciel, jamais la clé.
type P = { client: string };

const logicielDe = (corps: unknown) => (estObjet(corps) && typeof corps.logiciel === "string" && LOGICIEL.test(corps.logiciel) ? corps.logiciel : null);

export const POST = garde(
  { droit: DROIT_ACCUEIL, client: (p: P) => p.client, action: "accueil.cle_creee", detail: (corps) => ({ logiciel: logicielDe(corps) }) },
  async ({ acces, params, corps }) => {
    exigerClientSeul(acces);
    const logiciel = logicielDe(corps);
    if (!logiciel) throw new Refus(400, T.nomLogicielRegle);
    const { cle } = await accueil.creerCle(params.client, logiciel);
    return Response.json({ cle }, { status: 201 });
  },
);
