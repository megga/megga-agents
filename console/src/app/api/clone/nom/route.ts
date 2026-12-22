import { origineAdmise } from "@/lib/admin/garde";
import { auth } from "@/lib/auth";
import { pret } from "@/lib/base";
import { changerPrenomALaPorte, cloneDe, garderPrenomAPart, prenomAPart } from "@/lib/clone";
import { contexteDe, noterActivite } from "@/lib/clone-activite";
import { sessionDuCompte } from "@/lib/clone-session";
import { recente } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

// Le prénom d'un clone (docs/clone-agent/24, étape 1) : celui du compte et celui que le clone emploie. Après la preuve
// d'identité de moins de 10 minutes (403 avec preuve: true sinon), la porte d'abord (l'instance), puis le compte ; si le
// compte refuse, la porte reprend l'ancien. Un prénom gardé à part (clone_compte.prenom, un compte qui sert aussi dans une
// entreprise) change là seulement : le nom du compte, celui de l'entreprise, reste. L'activité le note, et un courriel prévient (lib/clone-activite.ts).

const PRENOM = /^[\p{L}][\p{L}' -]{0,39}$/u;

const repondre = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });

type Session = { user: { id: string; name: string }; session: { preuveLe?: unknown; forteLe?: unknown } };

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = (await sessionDuCompte(requete)) as Session | null;
  const b = await pret();
  const lien = s ? await cloneDe(b, s.user.id) : undefined;
  if (!s || !lien) return refus(401, TC.erreurGenerale);
  const c = (await requete.json().catch(() => null)) as { prenom?: unknown } | null;
  const prenom = typeof c?.prenom === "string" ? c.prenom.trim().replace(/\s+/g, " ") : "";
  if (!PRENOM.test(prenom)) return refus(400, TC.nomInvalide);
  if (!recente(s.session.preuveLe) && !recente(s.session.forteLe)) return repondre(403, { erreur: T.preuveAttendue, preuve: true });
  const aPart = await prenomAPart(b, s.user.id);
  const ancien = aPart ?? s.user.name;
  if (prenom === ancien) return repondre(204);
  try {
    await changerPrenomALaPorte(lien.titulaire, prenom);
  } catch (e) {
    console.error("prénom à la porte :", e instanceof Error ? e.message : "panne");
    return refus(503, TC.erreurGenerale);
  }
  try {
    if (aPart === null) await (await auth().$context).internalAdapter.updateUser(s.user.id, { name: prenom });
    else await garderPrenomAPart(b, s.user.id, prenom);
  } catch {
    // Le compte refuse : la porte reprend l'ancien prénom. Si elle ne répond pas, le journal le dit.
    await changerPrenomALaPorte(lien.titulaire, ancien).catch(() => console.error("prénom à reprendre à la porte :", lien.titulaire));
    return refus(503, TC.erreurGenerale);
  }
  await noterActivite(b, s.user.id, "nom", contexteDe(requete.headers));
  return repondre(204);
}
