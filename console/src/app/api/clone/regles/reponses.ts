import { RefusPorte } from "@/lib/clone";
import { TC } from "@/lib/textes-clone";

// Ce que les routes des règles rendent au navigateur : un oui, ou un refus avec notre texte, jamais celui de la porte.

const SANS_CACHE = { "cache-control": "no-store" };
export const refus = (statut: number, erreur: string = TC.erreurGenerale): Response => Response.json({ erreur }, { status: statut, headers: SANS_CACHE });
export const oui = (statut = 200): Response => Response.json({ ok: true }, { status: statut, headers: SANS_CACHE });

/** Le refus de la porte en mots (clone/src/titulaire/regles.ts, instance.ts) : son texte sert à le reconnaître. */
export function refusDeLaPorte(e: unknown): Response {
  if (!(e instanceof RefusPorte)) return refus(503);
  const m = e.message;
  if (e.statut === 400) {
    if (/secret/.test(m)) return refus(400, TC.erreurSecret);
    if (/détail personnel/.test(m)) return refus(400, TC.regles.tropPersonnelle);
    if (m.startsWith("motif invalide")) return refus(400, TC.regles.motsRefuses);
    if (m.startsWith("traduction attendue")) return refus(409, TC.regles.pasPrete);
    if (m === "règle introuvable") return refus(404, TC.regles.introuvable);
    if (m === "règle déjà active") return refus(409, TC.regles.dejaConfirmee);
    return refus(400, TC.erreurChamps);
  }
  if (e.statut === 401) return refus(401);
  if (e.statut === 429) return refus(429, TC.erreurTropDeDemandes);
  return refus(503);
}
