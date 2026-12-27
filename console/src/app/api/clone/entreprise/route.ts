import { origineAdmise } from "@/lib/admin/garde";
import { pret } from "@/lib/base";
import { RefusPorte } from "@/lib/clone";
import { pontDe, poserPont } from "@/lib/clone-entreprise";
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
  const p = await pontDe(await pret(), s.user);
  if (!p) return refus(403);
  try {
    return Response.json({ actif: await poserPont(p, c.actif) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("pont avec l'entreprise :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(e instanceof RefusPorte && e.statut === 409 ? 409 : 503);
  }
}
