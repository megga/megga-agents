import { Refus } from "@/lib/agents";
import { accueil, DROIT_ACCUEIL, exigerEspace } from "@/lib/accueil";
import { exiger } from "@/lib/admin/acces";
import { oublier } from "@/lib/admin/atelier";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { numeroVersion } from "@/lib/admin/versions";
import { revenirPossible } from "@/lib/espace";
import { T } from "@/lib/textes";

// Revenir à une version d'avant, depuis l'espace du client (lot E4.1) : seulement une version publiée, autre que celle en
// service ; ni un brouillon (sa mise en service passe par la conversation de l'Accueil), ni forcer. L'appel part au nom du
// client (X-Megga-Client) : l'atelier y tient ses règles, et son refus dit sa raison (MEGGA a repris la main, une version qui
// change un réglage de MEGGA ou une voix hors de l'offre : sa mise en service passe par MEGGA). Les droits de l'espace (voir ce
// client et préparer ses versions, comme pour la mise en service de l'Accueil) ; un membre de MEGGA, avec clients.piloter.
// Au navigateur, seulement la version en service, et hors Cloudflare : un ordre est parti à l'installation (ordre), qui
// attend l'accord du client (PILOTAGE_ACCORD, oui par défaut ; inconnu, on le suppose) ou d'être branchée (accord).
type P = { client: string; numero: string };

export const POST = garde(
  {
    droit: DROIT_ACCUEIL,
    client: (p: P) => p.client,
    action: "accueil.revenir",
    detail: (_corps, p) => ({ version: numeroVersion(p.numero) }),
  },
  async ({ acces, params }) => {
    exigerEspace(acces);
    if (!acces.externe) exiger(acces, "clients.piloter");
    const n = numeroVersion(params.numero);
    if (n === null) throw new Refus(400, TA.numeroInvalide);
    const [c, v] = await Promise.all([accueil.client(params.client), accueil.version(params.client, n)]);
    if (!revenirPossible(v, c.version_en_service)) throw new Refus(409, T.revenirImpossible);
    try {
      const r = await accueil.activer(params.client, n);
      const ordre = typeof r.pilotage?.ordre === "number";
      const accord = ordre && (c.installation?.accord !== false || r.pilotage?.installation !== true);
      return { version_en_service: r.version_en_service, ordre, accord };
    } finally {
      oublier(); // les lectures gardées de l'admin relisent l'atelier
    }
  },
);
