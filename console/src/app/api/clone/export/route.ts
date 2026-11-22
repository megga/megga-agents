import { origineAdmise } from "@/lib/admin/garde";
import { auth, sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe, exporterALaPorte, RefusPorte } from "@/lib/clone";
import { essaiPermis } from "@/lib/clone-code";
import { TC } from "@/lib/textes-clone";

// Mes données (lot C1.4c) : tout ce que le clone garde, téléchargé par son titulaire seul (session, double authentification
// posée, même origine, mot de passe redemandé, 5 essais par heure avec ceux de l'effacement). La console ne garde rien de
// ce qu'elle transmet.

const refus = (statut: number, erreur: string) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = await sessionDe(requete);
  const b = await pret();
  const lien = s ? await cloneDe(b, s.user.id) : undefined;
  if (!s || !lien || (s.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled !== true) return refus(401, TC.erreurGenerale);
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
    const donnees = await exporterALaPorte(lien.titulaire);
    return new Response(JSON.stringify(donnees, null, 2), {
      headers: { "content-type": "application/json; charset=utf-8", "content-disposition": 'attachment; filename="mon-clone.json"', "cache-control": "no-store" },
    });
  } catch (e) {
    console.error("export du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503, TC.erreurGenerale);
  }
}
