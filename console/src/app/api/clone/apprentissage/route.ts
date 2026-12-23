import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { etatApprentissage } from "@/lib/clone-apprentissage";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// Apprendre (docs/clone-agent/20-learning.md) : l'état du mode Learning ; l'allumer, l'éteindre, choisir ce qu'il observe ;
// oublier ce que l'écran a appris. Un interrupteur s'applique dès le geste, sans confirmation (règle de Julien du 26.11.2026) :
// allumer l'écran est l'accord exprès que le clone date. Oublier est confirmé à l'écran avant cet appel.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });
const ok = (corps: unknown) => Response.json(corps, { headers: { "cache-control": "no-store" } });

async function lire(titulaire: string): Promise<Response> {
  const e = etatApprentissage(await auClone<unknown>(titulaire, "/apprentissage"));
  return e ? ok(e) : refus(503);
}

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return await lire(t.lien.titulaire);
  } catch (e) {
    console.error("apprentissage du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}

export async function PUT(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { actif?: unknown; canaux?: unknown } | null;
  const canaux = c?.canaux && typeof c.canaux === "object" && !Array.isArray(c.canaux) ? (c.canaux as Record<string, unknown>) : undefined;
  const bon = (v: unknown) => v === undefined || typeof v === "boolean";
  if (!c || !bon(c.actif) || (c.canaux !== undefined && !canaux) || (canaux && (!bon(canaux.comptes) || !bon(canaux.ecran) || Object.keys(canaux).some((k) => k !== "comptes" && k !== "ecran"))))
    return refus(400, TC.erreurChamps);
  const reglage = {
    ...(c.actif !== undefined ? { actif: c.actif } : {}),
    ...(canaux ? { canaux: { ...(canaux.comptes !== undefined ? { comptes: canaux.comptes } : {}), ...(canaux.ecran !== undefined ? { ecran: canaux.ecran } : {}) } } : {}),
    ...(canaux?.ecran === true ? { accordEcran: true } : {}),
  };
  try {
    const e = etatApprentissage(await auClone<unknown>(t.lien.titulaire, "/apprentissage", reglage, process.env, 20_000, "PUT"));
    return e ? ok(e) : refus(503);
  } catch (e) {
    return refus(e instanceof RefusPorte && e.statut === 400 ? 400 : 503, e instanceof RefusPorte && e.statut === 400 ? TC.erreurChamps : TC.erreurGenerale);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { geste?: unknown } | null;
  if (c?.geste !== "oublier-ecran") return refus(400, TC.erreurChamps);
  try {
    await auClone(t.lien.titulaire, "/apprentissage/ecran/oublier", {});
    return await lire(t.lien.titulaire);
  } catch {
    return refus(503);
  }
}
