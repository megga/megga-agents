import { generateRandomString, symmetricEncrypt } from "better-auth/crypto";
import { origineAdmise } from "@/lib/admin/garde";
import { auth, facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe } from "@/lib/clone";
import type { Base } from "@/lib/donnees/base";
import { confirmer } from "@/lib/donnees/recopie";
import { contexteDe, noterActivite } from "@/lib/clone-activite";
import { renouvellementPermis } from "@/lib/clone-code";
import { sessionDuCompte } from "@/lib/clone-session";
import { lireJson } from "@/lib/corps-borne";
import { recente } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

// Les codes de secours d'un clone (docs/clone-agent/24, étape 1), avec la double authentification, après la preuve d'identité
// de moins de 10 minutes (403 avec preuve: true sinon) :
// - sans geste : les voir, ceux encore valables ; Better Auth ne les lit que côté serveur (viewBackupCodes) ;
// - « renouveler » : dix nouveaux, les anciens ne valent plus (lot 4 de l'audit, B4). La preuve suffit, comme sur la toile
//   (« Remplacer vos codes de secours ? ») : plus de mot de passe, qu'un compte né de Google, Microsoft ou Apple n'a pas.
//   Better Auth le redemanderait à un compte qui en a un (/two-factor/generate-backup-codes) : la console fait donc les codes
//   comme lui (dix codes de dix lettres et chiffres, chiffrés avec son secret), puis les fait relire par lui avant de les
//   rendre ; s'il ne les relit pas, les anciens sont remis. Chaque écriture ne vaut que sur les codes lus juste avant : deux
//   renouvellements en même temps (deux onglets) ne s'écrasent jamais, le second est refusé.
// L'activité note chacun des deux, et un courriel prévient.

const repondre = (statut: number, corps: unknown) => Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });

type Session = { user: { id: string }; session: { preuveLe?: unknown; forteLe?: unknown } };
type ApiCodes = { viewBackupCodes: (o: { body: { userId: string } }) => Promise<{ backupCodes: string[] }> };

const lire = async (utilisateur: string) => (await (auth().api as unknown as ApiCodes).viewBackupCodes({ body: { userId: utilisateur } })).backupCodes;

/** Dix codes comme ceux de Better Auth (backupCode2fa) : dix lettres et chiffres, un tiret au milieu. */
const nouveauxCodes = (): string[] =>
  Array.from({ length: 10 }, () => generateRandomString(10, "a-z", "0-9", "A-Z")).map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);

/** Remplacer les codes chiffrés d'une ligne, seulement s'ils sont encore ceux qu'on a lus ; rend vrai si c'est fait. */
const remplacer = async (b: Base, id: string, avant: string, apres: string) =>
  (await b.ecrire('UPDATE "twoFactor" SET "backupCodes" = ? WHERE id = ? AND "backupCodes" = ?', apres, id, avant)).changements === 1;

/** Les codes d'un compte remplacés par dix nouveaux, relus par Better Auth ; sinon les anciens remis, et une erreur. */
async function renouveler(b: Base, utilisateur: string): Promise<string[]> {
  const ligne = await b.un<{ id: string; backupCodes: string }>('SELECT id, "backupCodes" FROM "twoFactor" WHERE "userId" = ?', utilisateur);
  if (!ligne) throw new Error("double authentification absente");
  const codes = nouveauxCodes();
  const chiffres = await symmetricEncrypt({ key: (await auth().$context).secretConfig, data: JSON.stringify(codes) });
  if (!(await remplacer(b, ligne.id, ligne.backupCodes, chiffres))) throw new Error("codes de secours changés entre-temps");
  const relus = await lire(utilisateur).catch(() => null);
  if (relus?.join("\n") !== codes.join("\n")) {
    // Les anciens remis, seulement si personne n'a écrit depuis.
    await remplacer(b, ligne.id, chiffres, ligne.backupCodes);
    throw new Error("codes de secours non relus");
  }
  return codes;
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return repondre(403, { erreur: TC.erreurGenerale });
  const s = (await sessionDuCompte(requete)) as Session | null;
  const b = await pret();
  if (!s || !(await cloneDe(b, s.user.id))) return repondre(401, { erreur: TC.erreurGenerale });
  const lu = await lireJson(requete);
  if (lu === "trop") return repondre(400, { erreur: TC.erreurChamps }); // jamais pris pour « sans geste »
  const c = (lu?.corps ?? null) as { geste?: unknown } | null;
  if (c?.geste !== undefined && c.geste !== "renouveler") return repondre(400, { erreur: TC.erreurChamps });
  if (!(await facteursDe(b, s.user.id)).code) return repondre(409, { erreur: TC.secoursSansDouble });
  if (!recente(s.session.preuveLe) && !recente(s.session.forteLe)) return repondre(403, { erreur: T.preuveAttendue, preuve: true });
  if (c?.geste === "renouveler") {
    // 5 par heure : chaque renouvellement part en alerte par e-mail.
    if (!(await renouvellementPermis(b, s.user.id))) return repondre(429, { erreur: TC.erreurTropDeDemandes });
    try {
      const codes = await renouveler(b, s.user.id);
      await noterActivite(b, s.user.id, "codes_secours", contexteDe(requete.headers));
      // D3 (phase 6 de la base, lot 4) : les anciens codes ne valent plus ; les nouveaux ne sont montrés que recopiés.
      await confirmer();
      return repondre(200, { codes });
    } catch (e) {
      console.error("codes de secours renouvelés :", e instanceof Error ? e.message : "panne");
      return repondre(503, { erreur: TC.erreurGenerale });
    }
  }
  const codes = await lire(s.user.id);
  await noterActivite(b, s.user.id, "codes_secours_vus", contexteDe(requete.headers));
  return repondre(200, { codes });
}
