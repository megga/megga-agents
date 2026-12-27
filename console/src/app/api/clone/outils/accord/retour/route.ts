import { origineAdmise } from "@/lib/admin/garde";
import { pret } from "@/lib/base";
import { auClone, RefusPorte } from "@/lib/clone";
import { abandonnerAccord } from "@/lib/clone-accord";
import { APPLICATIONS_ACCORD, type AvisCle, ETAT_ACCORD, genreDuRefus } from "@/lib/clone-cle";
import { carteDuRetour, temoinOutils } from "@/lib/clone-outils";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";

// Le retour d'une page d'accord (sous-lot 26.8), posté par la page de retour (/clone/accord) au nom du titulaire de
// la session. WordPress revient avec l'adresse du site, l'identifiant et un mot de passe d'application : au clone, qui
// connecte. WooCommerce a envoyé sa clé à la route de rappel, que le clone garde en attente : le titulaire la confirme ici,
// sous sa session, et le clone la vérifie chez la boutique avant de l'activer (contrat révisé, A). L'issue est celle que le
// clone rend. Un refus chez l'éditeur clôt l'état. Puis la conversation (la carte d'où l'on est parti) ou les Applications
// des Réglages ; la fenêtre de l'application s'y rouvre avec l'avis, ou à l'étape de l'adresse quand l'état n'est plus.
// Rien du mot de passe n'est gardé ni journalisé.

const SANS_CACHE = { "cache-control": "no-store" };
const texte = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : null);

/** Ce que la fenêtre rouverte montre : connectée (rien à rouvrir), un avis, ou l'étape de l'adresse sans avis. */
type Issue = { connectee: true } | { avis: AvisCle | null };
const CONNECTEE: Issue = { connectee: true };

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return Response.json({}, { status: 403, headers: SANS_CACHE });
  const t = await titulaireDe(requete);
  if (!t) return Response.json({}, { status: 401, headers: SANS_CACHE });
  const effacer = temoinOutils(null);
  const carte = carteDuRetour(requete.headers.get("cookie"));
  const c = (await jsonBorne(requete)) as Record<string, unknown> | null;
  const application = typeof c?.application === "string" && APPLICATIONS_ACCORD.includes(c.application) ? c.application : null;
  const service = application ? `k-${application}` : null;
  /** Où revenir, l'application nommée, et l'avis à montrer dans sa fenêtre rouverte. */
  const vers = (issue: Issue) => {
    const avis = "avis" in issue ? issue.avis : undefined;
    const q = new URLSearchParams({ outils: avis === undefined ? "branche" : avis === "refus" ? "refuse" : "erreur" });
    if (service) q.set("service", service);
    return Response.json(
      { vers: `${carte ? "/clone" : "/clone/reglages/applications"}?${q}`, ...(avis !== undefined && service ? { service, avis } : {}) },
      { headers: { ...SANS_CACHE, "set-cookie": effacer } },
    );
  };
  const etat = texte(c?.etat, 200);
  // Sans application ni état lisibles, rien à clore chez le clone : l'essai s'arrête là.
  if (!application || !etat || !ETAT_ACCORD.test(etat)) return vers({ avis: "refus" });
  try {
    if (c?.refus === true) {
      // L'état de WooCommerce n'attend plus de rappel : sa ligne part, seulement si elle est à ce titulaire.
      if (application === "woocommerce") await abandonnerAccord(await pret(), etat, t.lien.titulaire);
      // Refusée chez l'éditeur : l'avis le dit, que le clone ait clos l'état ou non (déjà échu). Une clé en attente part aussi.
      await auClone(t.lien.titulaire, "/applications/accord/retour", { etat, refus: true }, process.env, 30_000).catch(() => undefined);
      return vers({ avis: "refus" });
    }
    let corps: Record<string, unknown>;
    if (application === "wordpress") {
      const site_url = texte(c?.site_url, 300);
      const user_login = texte(c?.user_login, 254);
      const password = texte(c?.password, 200);
      if (!site_url || !user_login || !password) return vers({ avis: "indispo" });
      corps = { etat, site_url, user_login, password };
    } else {
      // WooCommerce : la confirmation du titulaire, rien d'autre ; la clé est déjà chez le clone, en attente.
      if (c?.confirme !== true) return vers({ avis: "indispo" });
      corps = { etat, confirme: true };
    }
    const r = await auClone<{ refus?: unknown }>(t.lien.titulaire, "/applications/accord/retour", corps, process.env, 30_000);
    return vers(r?.refus === true ? { avis: "refus" } : CONNECTEE);
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    const genre = genreDuRefus(statut, e instanceof RefusPorte ? e.message : "");
    if (genre === "deja") return vers(CONNECTEE);
    // L'état échu ou déjà pris : la fenêtre reprend à l'adresse, sans avis.
    if (genre === "inconnu") return vers({ avis: null });
    if (genre === "indispo") console.error("retour d'une page d'accord :", statut);
    // WooCommerce confirmé sans clé reçue par le rappel (« clé invalide », l'état pris) : la boutique n'a pas répondu.
    if (genre === "invalide" && application === "woocommerce") return vers({ avis: "indispo" });
    return vers({ avis: genre === "refusee" || genre === "essais" ? genre : genre === "invalide" || genre === "adresse" ? "refus" : "indispo" });
  }
}
