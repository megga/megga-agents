import { origineAdmise } from "@/lib/admin/garde";
import { auth, facteursDe, sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe } from "@/lib/clone";
import { contexteDe, noterActivite } from "@/lib/clone-activite";
import { recente } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

// Voir les codes de secours encore valables d'un clone (docs/clone-agent/24, étape 1) : avec la double authentification, et
// après la preuve d'identité de moins de 10 minutes (403 avec preuve: true sinon). Better Auth ne les lit que côté serveur
// (viewBackupCodes). L'activité le note, et un courriel prévient. Les renouveler passe par Better Auth
// (/two-factor/generate-backup-codes : le mot de passe et la preuve).

const repondre = (statut: number, corps: unknown) => Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });

type Session = { user: { id: string }; session: { preuveLe?: unknown; forteLe?: unknown } };

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return repondre(403, { erreur: TC.erreurGenerale });
  const s = (await sessionDe(requete)) as Session | null;
  const b = await pret();
  if (!s || !(await cloneDe(b, s.user.id))) return repondre(401, { erreur: TC.erreurGenerale });
  if (!(await facteursDe(b, s.user.id)).code) return repondre(409, { erreur: TC.secoursSansDouble });
  if (!recente(s.session.preuveLe) && !recente(s.session.forteLe)) return repondre(403, { erreur: T.preuveAttendue, preuve: true });
  const api = auth().api as unknown as { viewBackupCodes: (o: { body: { userId: string } }) => Promise<{ backupCodes: string[] }> };
  const r = await api.viewBackupCodes({ body: { userId: s.user.id } });
  await noterActivite(b, s.user.id, "codes_secours_vus", contexteDe(requete.headers));
  return repondre(200, { codes: r.backupCodes });
}
