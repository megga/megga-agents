import { origineAdmise } from "@/lib/admin/garde";
import { sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe, exporterALaPorte, RefusPorte } from "@/lib/clone";
import { TC } from "@/lib/textes-clone";

// Mes données (lot C1.4c) : tout ce que le clone garde, téléchargé par son titulaire seul (session, double authentification
// posée, même origine). La console ne garde rien de ce qu'elle transmet.

const refus = (statut: number, erreur: string) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = await sessionDe(requete);
  const lien = s ? await cloneDe(await pret(), s.user.id) : undefined;
  if (!s || !lien || (s.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled !== true) return refus(401, TC.erreurGenerale);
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
