import { Refus } from "@/lib/agents";
import { accueil, DROIT_ACCUEIL } from "@/lib/accueil";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";

// Essayer l'agent que l'accueil a préparé : { version, message, conversation } part à l'atelier au nom du client. Le journal
// ne garde que la version, jamais le message ni la réponse.
type P = { client: string };

export const POST = garde(
  {
    droit: DROIT_ACCUEIL,
    client: (p: P) => p.client,
    action: "accueil.essayer",
    detail: (corps) => ({ version: estObjet(corps) && Number.isInteger(corps.version) ? corps.version : null }),
  },
  async ({ params, corps }) => {
    if (!estObjet(corps) || !Number.isInteger(corps.version) || (corps.version as number) < 1) throw new Refus(400, TA.numeroInvalide);
    const message = typeof corps.message === "string" ? corps.message : "";
    const conversation = typeof corps.conversation === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(corps.conversation) ? corps.conversation : "accueil";
    return accueil.essai(params.client, corps.version as number, message, conversation);
  },
);
