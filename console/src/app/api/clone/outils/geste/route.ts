import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { COMPTES_DIRECTS, connexionAdmise, slugComposio, temoinOutils } from "@/lib/clone-outils";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";

// Brancher, accepter la nouvelle liste, retirer un serveur d'outils (lots C4.6a et C4.6b du clone). Le titulaire confirme
// chaque geste à l'écran avant cet appel. Brancher un serveur où il se connecte rend le lien de l'écran de l'éditeur, et
// seulement s'il mène chez un éditeur du catalogue. Une application du catalogue de connexions (« c-<nom court> », lot C4.6c), proposée par
// le clone dans la conversation, rend le lien de l'écran du catalogue de connexions, et seulement lui. Parti de la conversation (sa carte),
// le retour y ramène (témoin posé ici) ; sinon, à Mes comptes.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });
const id = (v: unknown) => (typeof v === "string" && /^[a-z0-9_-]{1,100}$/.test(v) ? v : null);

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { geste?: unknown; id?: unknown; empreinte?: unknown; depuis?: unknown } | null;
  const serveur = id(c?.id);
  if (!c || !serveur || !["brancher", "accepter", "retirer"].includes(c.geste as string)) return refus(400, TC.erreurChamps);
  if (c.geste === "accepter" && !(typeof c.empreinte === "string" && /^[a-f0-9]{64}$/.test(c.empreinte))) return refus(400, TC.erreurChamps);
  // Une application du catalogue de connexions : seulement la brancher (retirer passe par le même geste que les autres).
  const slug = slugComposio(serveur);
  if (serveur.startsWith("c-") && c.geste === "brancher" && !slug) return refus(400, TC.erreurChamps);
  // Une boîte mail ou un agenda ne passe jamais par le catalogue de connexions : sa connexion directe demande l'accord exprès de la boîte.
  if (c.geste === "brancher" && slug && COMPTES_DIRECTS.includes(slug)) return refus(400, TC.erreurChamps);
  try {
    if (c.geste === "brancher") {
      const r = slug
        ? await auClone<{ url?: unknown; outils?: unknown }>(t.lien.titulaire, "/applications", { slug }, process.env, 30_000)
        : await auClone<{ url?: unknown; outils?: unknown }>(t.lien.titulaire, "/outils", { id: serveur }, process.env, 30_000);
      if (r.url !== undefined || slug) {
        const url = connexionAdmise(r.url, !!slug);
        const temoin = temoinOutils(c.depuis === "conversation" ? serveur : null);
        return url ? Response.json({ url }, { headers: { "cache-control": "no-store", "set-cookie": temoin } }) : refus(503);
      }
      return Response.json({ outils: Number(r.outils) || 0 }, { headers: { "cache-control": "no-store" } });
    }
    if (c.geste === "accepter") {
      const r = await auClone<{ outils?: unknown }>(t.lien.titulaire, "/outils/accepter", { id: serveur, empreinte: c.empreinte }, process.env, 30_000);
      return Response.json({ outils: Number(r.outils) || 0 }, { headers: { "cache-control": "no-store" } });
    }
    await auClone(t.lien.titulaire, "/outils/retirer", { id: serveur });
    return Response.json({ retire: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    const m = e instanceof RefusPorte ? e.message : "";
    if (statut === 400 && /niveau strict/.test(m)) return refus(409, TC.outilsStrict);
    if (statut === 400 && /a changé encore/.test(m)) return refus(409, TC.outilsAChange);
    if (statut === 400 && /déjà branché/.test(m)) return refus(409, TC.outilDejaBranche);
    // Une connexion à refaire, un serveur déjà retiré ou déjà accepté ailleurs : la ligne relue le dit, sans autre texte.
    if (statut === 400 && /à rebrancher|serveur inconnu|déjà actif/.test(m)) return refus(409, "");
    if (statut === 400) return refus(400, TC.erreurBranchement);
    return refus(503);
  }
}
