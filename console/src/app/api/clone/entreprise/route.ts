import { origineAdmise } from "@/lib/admin/garde";
import { pret } from "@/lib/base";
import { RefusPorte } from "@/lib/clone";
import { allumerPont, eteindrePonts, interrupteurDe } from "@/lib/clone-entreprise";
import { sessionDuClone } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";

// L'interrupteur « Recevoir les questions de l'agent de mon entreprise » (Réglages, Général ; docs/pont-agent-clone.md). La
// requête ne dit que « allumé » ou « éteint » : l'entreprise, le titulaire et l'adresse sont relus du compte à chaque appel.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const s = await sessionDuClone(requete);
  if (!s) return refus(401);
  const c = (await jsonBorne(requete)) as { actif?: unknown } | null;
  if (typeof c?.actif !== "boolean") return refus(400, TC.erreurChamps);
  const i = await interrupteurDe(await pret(), s.user);
  // Éteindre reste ouvert à qui n'a plus l'espace de l'entreprise ; allumer, non.
  if (!i || (c.actif && !i.pont)) return refus(403);
  try {
    return Response.json({ actif: c.actif && i.pont ? await allumerPont(i.pont) : await eteindrePonts(i.titulaire) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("pont avec l'entreprise :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(e instanceof RefusPorte && e.statut === 409 ? 409 : 503);
  }
}
