import { Refus } from "@/lib/agents";
import { accueil, DROIT_ACCUEIL, exigerEspace } from "@/lib/accueil";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";

// Le lien où le client branche lui-même un compte (lot E3) : seulement pour un outil que MEGGA propose (l'atelier le
// vérifie). Au retour, le catalogue de connexions ramène sur son accueil, ou sur l'écran Applications s'il en vient
// ({ ecran: "applications" }, le seul autre) : l'adresse publique de la console (BETTER_AUTH_URL), jamais celle que
// voit le serveur derrière la porte (http://0.0.0.0:3000) ; en https seulement.
type P = { client: string; outil: string };

const OUTIL = /^[a-z0-9][a-z0-9-]{1,30}$/;

function adresseDeRetour(client: string, env: Record<string, string | undefined> = process.env): string | null {
  try {
    const origine = new URL(env.BETTER_AUTH_URL ?? "").origin;
    return origine.startsWith("https://") ? `${origine}/accueil/${encodeURIComponent(client)}` : null;
  } catch {
    return null;
  }
}

export const POST = garde(
  { droit: DROIT_ACCUEIL, client: (p: P) => p.client, action: "accueil.brancher", detail: (_c, p: P) => ({ outil: p.outil }) },
  async ({ acces, params, corps }) => {
    exigerEspace(acces);
    if (!OUTIL.test(params.outil)) throw new Refus(404, TA.introuvable);
    const accueilDuClient = adresseDeRetour(params.client);
    const retour = accueilDuClient && estObjet(corps) && corps.ecran === "applications" ? `${accueilDuClient}/applications` : accueilDuClient;
    return accueil.lienOutil(params.client, params.outil, retour);
  },
);

// Débrancher son compte : au client seul, comme l'écran Applications.
export const DELETE = garde(
  { droit: DROIT_ACCUEIL, client: (p: P) => p.client, action: "accueil.debrancher", detail: (_c, p: P) => ({ outil: p.outil }) },
  async ({ acces, params }) => {
    exigerEspace(acces);
    if (!acces.externe) throw new Refus(403, TA.sansDroit);
    if (!OUTIL.test(params.outil)) throw new Refus(404, TA.introuvable);
    await accueil.debrancherOutil(params.client, params.outil);
    return { branche: false };
  },
);
