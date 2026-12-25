import { Refus } from "@/lib/agents";
import { peutReglerPropositions } from "@/lib/admin/acces";
import { atelier, RefusChamps } from "@/lib/admin/atelier";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { champsClairs, resumePropositions } from "@/lib/admin/propositions";
import { TA } from "@/lib/admin/textes";

// Régler les voix et les applications proposées à tous les clients : les deux listes entières partent à l'atelier, qui les
// valide et les garde. Réservé à un périmètre complet, comme les alertes : elles valent pour tous les clients. Le journal
// garde le nombre de voix et l'identifiant des applications, rien d'autre. L'empreinte de la lecture part avec elles : un changement
// fait entre-temps par quelqu'un d'autre n'est pas effacé (409).
export const PUT = garde(
  { droit: "clients.piloter", action: "propositions.regler", detail: resumePropositions, corpsMax: { octets: 64 * 1024, refus: TA.propositionsInvalides } },
  async ({ acces, corps }) => {
    if (!peutReglerPropositions(acces)) throw new Refus(403, TA.sansDroit);
    if (!estObjet(corps) || !Array.isArray(corps.voix) || !Array.isArray(corps.outils)) throw new Refus(400, TA.propositionsInvalides);
    try {
      const empreinte = corps.empreinte === undefined ? {} : { empreinte: corps.empreinte };
      return await atelier.reglerPropositions({ voix: corps.voix, outils: corps.outils, ...empreinte });
    } catch (e) {
      if (e instanceof RefusChamps && e.statut === 409) throw new Refus(409, TA.propositionsChangees);
      if (e instanceof RefusChamps && e.champs.length) throw new RefusChamps(e.statut, TA.propositionsRefusees, champsClairs(e.champs));
      throw e;
    }
  },
);
