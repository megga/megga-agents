import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { genreDuRefus } from "@/lib/clone-cle";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";

// Connecter une application à clé (sous-lot 26.8) : les champs saisis dans la fenêtre, au clone, qui les vérifie chez
// l'application, les chiffre et n'en rend jamais rien. La console les passe sans les garder ni les journaliser : sans espaces
// au début ni à la fin, rien d'autre. Un refus rend son genre (lib/clone-cle.ts), que la fenêtre dit sous les champs.

const SANS_CACHE = { "cache-control": "no-store" };
const refus = (statut: number, code: string) => Response.json({ code }, { status: statut, headers: SANS_CACHE });

/** La clé telle qu'elle part : au plus dix champs nommés, chacun un texte de 2 000 caractères au plus. */
function cleRecue(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const e = Object.entries(v as Record<string, unknown>);
  if (!e.length || e.length > 10) return null;
  const c: Record<string, string> = {};
  for (const [k, x] of e) {
    if (!/^[A-Za-z0-9_]{1,40}$/.test(k) || typeof x !== "string" || x.length > 2000) return null;
    c[k] = x.trim();
  }
  return c;
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, "indispo");
  const t = await titulaireDe(requete);
  if (!t) return refus(401, "indispo");
  const c = (await jsonBorne(requete)) as { application?: unknown; cle?: unknown } | null;
  const application = typeof c?.application === "string" && /^[a-z0-9_]{1,40}$/.test(c.application) ? c.application : null;
  const cle = cleRecue(c?.cle);
  if (!application || !cle) return refus(400, "invalide");
  try {
    const r = await auClone<{ outils?: unknown }>(t.lien.titulaire, "/applications/cle", { application, cle }, process.env, 30_000);
    return Response.json({ outils: Number(r.outils) || 0 }, { status: 201, headers: SANS_CACHE });
  } catch (e) {
    // Le genre du refus seulement : ni la clé, ni le texte de la porte.
    const statut = e instanceof RefusPorte ? e.statut : 503;
    const genre = genreDuRefus(statut, e instanceof RefusPorte ? e.message : "");
    if (genre === "indispo") console.error("clé d'une application :", statut);
    return refus(genre === "essais" ? 429 : genre === "indispo" ? 503 : genre === "deja" ? 409 : 400, genre);
  }
}
