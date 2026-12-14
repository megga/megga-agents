import { Refus } from "../agents";
import { confirmer, RecopieNonConfirmee } from "../donnees/recopie";
import { TA } from "./textes";

/**
 * D3 (phase 6 de la base chez Cloudflare, lot 4) : un geste d'administration qui retire un accès (un rôle, une invitation,
 * une suspension, des sessions, la double authentification) n'est acquitté que recopié dans R2, après sa dernière écriture.
 * Sous l'option B seulement ; ailleurs, rien ne change. Sinon, un Refus 503 : la route le rend tel quel, le geste n'est pas
 * acquitté, la personne recommence.
 */
export async function exigerRecopie(): Promise<void> {
  try {
    await confirmer();
  } catch (e) {
    if (!(e instanceof RecopieNonConfirmee)) throw e;
    console.error(JSON.stringify({ evt: "recopie_non_confirmee", raison: e.message }));
    throw new Refus(503, TA.erreurInterne);
  }
}
