import { origineAdmise } from "@/lib/admin/garde";
import { pret } from "@/lib/base";
import { auClone, RefusPorte } from "@/lib/clone";
import { noterAccord } from "@/lib/clone-accord";
import { adresseSure, APPLICATIONS_ACCORD, avecHttps, ETAT_ACCORD, genreDuRefus, pageAccordAdmise } from "@/lib/clone-cle";
import { temoinOutils } from "@/lib/clone-outils";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";

// La page d'accord de WordPress ou de WooCommerce (sous-lot 26.8) : l'adresse saisie dans la fenêtre va au clone, qui rend
// l'adresse de la page d'accord de l'éditeur. La console ne mène que sur le site même que le titulaire a donné. Partie de la
// conversation, le retour y ramène (le témoin des applications à bouton). WooCommerce rappelle la console sans la session :
// l'état de la page est noté avec son titulaire (lib/clone-accord.ts).

const SANS_CACHE = { "cache-control": "no-store" };
const refus = (statut: number, code: string) => Response.json({ code }, { status: statut, headers: SANS_CACHE });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, "indispo");
  const t = await titulaireDe(requete);
  if (!t) return refus(401, "indispo");
  const c = (await jsonBorne(requete)) as { application?: unknown; adresse?: unknown; depuis?: unknown } | null;
  const application = typeof c?.application === "string" && APPLICATIONS_ACCORD.includes(c.application) ? c.application : null;
  if (!application) return refus(400, "invalide");
  const adresse = typeof c?.adresse === "string" && c.adresse.length <= 300 ? adresseSure(avecHttps(c.adresse.trim())) : null;
  if (!adresse) return refus(400, "adresse");
  let url: URL | null;
  let etat: unknown;
  try {
    const r = await auClone<{ url?: unknown; etat?: unknown }>(t.lien.titulaire, "/applications/accord", { application, adresse }, process.env, 30_000);
    url = pageAccordAdmise(r.url, adresse);
    etat = r.etat;
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    const genre = genreDuRefus(statut, e instanceof RefusPorte ? e.message : "");
    if (genre === "indispo") console.error("page d'accord :", statut);
    return refus(genre === "essais" ? 429 : genre === "secours" ? 409 : genre === "indispo" ? 503 : 400, genre);
  }
  if (!url) return refus(503, "indispo");
  // WooCommerce : l'état rendu par le clone (aussi dans user_id) ; la route de rappel retrouvera le titulaire par lui. L'état
  // ne va jamais au navigateur autrement que dans l'adresse de la page d'accord.
  if (application === "woocommerce") {
    if (typeof etat !== "string" || !ETAT_ACCORD.test(etat)) return refus(503, "indispo");
    await noterAccord(await pret(), etat, t.lien.titulaire);
  }
  const temoin = temoinOutils(c?.depuis === "conversation" ? `k-${application}` : null);
  return Response.json({ url: url.toString() }, { headers: { ...SANS_CACHE, "set-cookie": temoin } });
}
