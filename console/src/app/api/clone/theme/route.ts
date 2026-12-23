import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { titulaireDe } from "@/lib/clone-session";
import { estTheme, type Theme } from "@/lib/clone-theme";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// Le thème choisi dans Réglages, Général, gardé au compte (dans le clone) pour que les e-mails le suivent. Un choix
// d'apparence, réglé au clic comme les autres réglages du logiciel : la session du titulaire suffit, sans preuve d'identité.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });
const rendre = (theme: Theme) => Response.json({ theme }, { headers: { "cache-control": "no-store" } });

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    const c = await auClone<{ theme?: unknown }>(t.lien.titulaire, "/reglages/theme", undefined, process.env, 10_000);
    return rendre(estTheme(c.theme) ? c.theme : "clair");
  } catch (e) {
    console.error("thème du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { theme?: unknown } | null;
  if (!estTheme(c?.theme)) return refus(400, TC.erreurChamps);
  try {
    const r = await auClone<{ theme?: unknown }>(t.lien.titulaire, "/reglages/theme", { theme: c.theme }, process.env, 10_000, "PUT");
    return rendre(estTheme(r.theme) ? r.theme : c.theme);
  } catch (e) {
    return refus(e instanceof RefusPorte && e.statut === 400 ? 400 : 503);
  }
}
