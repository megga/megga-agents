import { Refus } from "@/lib/agents";
import { accueil, DROIT_ACCUEIL, exigerEspace } from "@/lib/accueil";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { adresseStripe, retourAbonnement } from "@/lib/espace";
import { T } from "@/lib/textes";

// Le paiement de l'abonnement (lien) ou le portail du client (portail) chez Stripe (lot E4.3), au nom du client : au client
// seul, jamais à l'équipe de MEGGA (elle a ses gestes dans l'admin). Le navigateur ne part que vers une adresse de Stripe,
// et en revient sur l'écran Abonnement du client.
type P = { client: string; quoi: string };

export const POST = garde(
  { droit: DROIT_ACCUEIL, client: (p: P) => p.client, action: "accueil.stripe", detail: (_c, p) => ({ quoi: p.quoi }) },
  async ({ acces, params }) => {
    exigerEspace(acces);
    if (!acces.externe) throw new Refus(403, TA.sansDroit);
    if (params.quoi !== "lien" && params.quoi !== "portail") throw new Refus(404, TA.introuvable);
    const url = adresseStripe((await accueil.lienStripe(params.client, params.quoi, retourAbonnement(params.client))).url);
    if (!url) throw new Refus(502, T.serviceIndisponible);
    return { url };
  },
);
