import { origineAdmise } from "@/lib/admin/garde";
import { auth, sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe, effacerALaPorte, effacerCompte, RefusPorte } from "@/lib/clone";
import { essaiPermis } from "@/lib/clone-code";
import { TC } from "@/lib/textes-clone";

// Effacer mon clone (lot C1.4c), mot de passe à l'appui : d'abord le clone à la porte (son instance, sa clé, sa ligne de
// l'annuaire), puis le compte ici. Si la porte ne répond pas, rien n'est effacé. Un clone déjà effacé à la porte (404) laisse
// effacer le compte. La réponse ferme la session de ce navigateur. 5 essais de mot de passe par heure.

const refus = (statut: number, erreur: string) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = await sessionDe(requete);
  const b = await pret();
  const lien = s ? await cloneDe(b, s.user.id) : undefined;
  if (!s || !lien) return refus(401, TC.erreurGenerale);
  const c = (await requete.json().catch(() => null)) as { motDePasse?: unknown } | null;
  const motDePasse = typeof c?.motDePasse === "string" ? c.motDePasse : "";
  if (!(await essaiPermis(b, s.user.id))) return refus(429, TC.erreurTropDeDemandes);
  const bon = motDePasse
    ? await auth()
        .api.verifyPassword({ body: { password: motDePasse }, headers: requete.headers })
        .then(() => true, () => false)
    : false;
  if (!bon) return refus(400, TC.erreurMotDePasse);

  try {
    await effacerALaPorte(lien.titulaire);
  } catch (e) {
    // Seule la porte qui dit ne plus connaître ce titulaire laisse effacer le compte : un autre 404 (une adresse mal posée)
    // laisserait le clone orphelin.
    if (!(e instanceof RefusPorte && e.statut === 404 && e.message === "titulaire introuvable")) {
      console.error("effacement du clone :", e instanceof RefusPorte ? e.statut : "panne");
      return refus(503, TC.erreurGenerale);
    }
  }
  // Tout le compte, lien compris, en une transaction : une panne laisse le compte entier, et un nouvel essai le retrouve.
  await effacerCompte(b, s.user.id);
  // Puis les cookies de ce navigateur : la session n'existe déjà plus (rien à révoquer à la porte).
  const sortie = await auth().api.signOut({ headers: requete.headers, asResponse: true }).catch(() => null);
  const r = new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  for (const cookie of sortie?.headers.getSetCookie() ?? []) r.headers.append("set-cookie", cookie);
  return r;
}
