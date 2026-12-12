import { origineAdmise } from "@/lib/admin/garde";
import { pret } from "@/lib/base";
import { auClone, RefusPorte } from "@/lib/clone";
import { prendreAccord } from "@/lib/clone-accord";
import { APPLICATIONS_ACCORD, type AvisCle, ETAT_ACCORD, genreDuRefus } from "@/lib/clone-cle";
import { carteDuRetour, temoinOutils } from "@/lib/clone-outils";
import { titulaireDe } from "@/lib/clone-session";

// Le retour d'une page d'accord (sous-lot 26.8), posté par la page de retour (/clone/accord) au nom du titulaire de
// la session. WordPress revient avec l'adresse du site, l'identifiant et un mot de passe d'application : au clone, qui
// connecte. WooCommerce a déjà envoyé sa clé à la route de rappel : seule la ligne relue dit si c'est fait. Un refus chez
// l'éditeur clôt l'état. Puis la conversation (la carte d'où l'on est parti) ou les Applications des Réglages ; la fenêtre de
// l'application s'y rouvre avec l'avis. Rien du mot de passe n'est gardé ni journalisé.

const SANS_CACHE = { "cache-control": "no-store" };
const texte = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : null);

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return Response.json({}, { status: 403, headers: SANS_CACHE });
  const t = await titulaireDe(requete);
  if (!t) return Response.json({}, { status: 401, headers: SANS_CACHE });
  const effacer = temoinOutils(null);
  const carte = carteDuRetour(requete.headers.get("cookie"));
  const c = (await requete.json().catch(() => null)) as Record<string, unknown> | null;
  const application = typeof c?.application === "string" && APPLICATIONS_ACCORD.includes(c.application) ? c.application : null;
  const service = application ? `k-${application}` : null;
  /** Où revenir, et l'avis à montrer dans la fenêtre rouverte de cette application. */
  const vers = (avis: AvisCle | null) => {
    const q = new URLSearchParams({ outils: avis === null ? "branche" : avis === "refus" ? "refuse" : "erreur" });
    if (carte) q.set("service", carte);
    return Response.json(
      { vers: `${carte ? "/clone" : "/clone/reglages/applications"}?${q}`, ...(avis && service ? { service, avis } : {}) },
      { headers: { ...SANS_CACHE, "set-cookie": effacer } },
    );
  };
  const etat = texte(c?.etat, 200);
  // Sans application ni état lisibles, rien à clore chez le clone : l'essai s'arrête là.
  if (!application || !etat || !ETAT_ACCORD.test(etat)) return vers("refus");
  try {
    if (c?.refus === true) {
      // L'état de WooCommerce n'attend plus de rappel.
      if (application === "woocommerce") await prendreAccord(await pret(), etat);
      // Refusée chez l'éditeur : l'avis le dit, que le clone ait clos l'état ou non (déjà échu).
      await auClone(t.lien.titulaire, "/applications/accord/retour", { etat, refus: true }, process.env, 30_000).catch(() => undefined);
      return vers("refus");
    }
    if (application === "wordpress") {
      const site_url = texte(c?.site_url, 300);
      const user_login = texte(c?.user_login, 254);
      const password = texte(c?.password, 200);
      if (!site_url || !user_login || !password) return vers("indispo");
      const r = await auClone<{ refus?: unknown }>(t.lien.titulaire, "/applications/accord/retour", { etat, site_url, user_login, password }, process.env, 30_000);
      return vers(r?.refus === true ? "refus" : null);
    }
    // WooCommerce : la clé est arrivée par le rappel, ou non ; la ligne relue le dit.
    const l = await auClone<unknown[]>(t.lien.titulaire, "/outils");
    const w = (Array.isArray(l) ? l : []).find((x) => (x as { id?: unknown })?.id === "k-woocommerce") as { etat?: unknown } | undefined;
    return vers(w?.etat === "actif" ? null : "indispo");
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    const genre = genreDuRefus(statut, e instanceof RefusPorte ? e.message : "");
    if (genre === "deja") return vers(null);
    if (genre === "indispo") console.error("retour d'une page d'accord :", statut);
    return vers(genre === "refusee" || genre === "essais" ? genre : genre === "invalide" || genre === "adresse" ? "refus" : "indispo");
  }
}
