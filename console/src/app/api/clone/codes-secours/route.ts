import { origineAdmise } from "@/lib/admin/garde";
import { auth, facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe } from "@/lib/clone";
import type { Base } from "@/lib/donnees/base";
import { confirmer } from "@/lib/donnees/recopie";
import { contexteDe, noterActivite } from "@/lib/clone-activite";
import { renouvellementPermis } from "@/lib/clone-code";
import { manqueAuClone } from "@/lib/clone-facteur";
import { chiffrerCodes, creerSecours, liberer, nouveauxCodes, prendre, rendre } from "@/lib/clone-secours";
import { sessionDuCompte } from "@/lib/clone-session";
import { lireJson } from "@/lib/corps-borne";
import { recente } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

// Les codes de secours d'un clone (docs/clone-agent/24, étape 1), avec la double authentification, ou avec une clé d'accès seule
// pour un clone ouvert depuis le compte d'une entreprise (lib/clone-secours.ts), après la preuve d'identité de moins de 10
// minutes (403 avec preuve: true sinon) :
// - « creer » : les dix premiers d'un compte à clé seule, une fois ; s'il les a déjà, les voir. Le seul geste ouvert avant
//   l'entrée dans le clone, à une session qui a donné la clé ;
// - sans geste : les voir, ceux encore valables ; Better Auth ne les lit que côté serveur (viewBackupCodes) ;
// - « renouveler » : dix nouveaux, les anciens ne valent plus (lot 4 de l'audit, B4). La preuve suffit, comme sur la toile
//   (« Remplacer vos codes de secours ? ») : plus de mot de passe, qu'un compte né de Google, Microsoft ou Apple n'a pas.
//   Better Auth le redemanderait à un compte qui en a un (/two-factor/generate-backup-codes) : la console fait donc les codes
//   comme lui (dix codes de dix lettres et chiffres, chiffrés avec son secret), puis les fait relire par lui avant de les
//   rendre ; s'il ne les relit pas, les anciens sont remis. Chaque écriture ne vaut que sur les codes lus juste avant : deux
//   renouvellements en même temps (deux onglets) ne s'écrasent jamais, le second est refusé.
// L'activité note chaque affichage et chaque renouvellement, et un e-mail prévient. La création ne note rien : « Clé d'accès
// ajoutée » vient de partir (décision de Julien du 22.12.2026).

const repondre = (statut: number, corps: unknown) => Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });

type Session = { user: { id: string }; session: { preuveLe?: unknown; forteLe?: unknown } };
type ApiCodes = { viewBackupCodes: (o: { body: { userId: string } }) => Promise<{ backupCodes: string[] }> };

const lire = async (utilisateur: string) => (await (auth().api as unknown as ApiCodes).viewBackupCodes({ body: { userId: utilisateur } })).backupCodes;

/**
 * Les codes à montrer, lus seuls sur leur compte (lib/clone-secours.ts) : pendant un geste, la ligne porte des codes qui ne
 * vaudront plus une fois qu'il aura fini.
 */
async function voir(b: Base, utilisateur: string): Promise<string[]> {
  const geste = prendre(utilisateur, "voir");
  try {
    await b.transaction((tx) => rendre(tx, utilisateur));
    return await lire(utilisateur);
  } finally {
    liberer(geste);
  }
}

/** Remplacer les codes chiffrés d'une ligne, seulement s'ils sont encore ceux qu'on a lus ; rend vrai si c'est fait. */
const remplacer = async (b: Base, id: string, avant: string, apres: string) =>
  (await b.ecrire('UPDATE "twoFactor" SET "backupCodes" = ? WHERE id = ? AND "backupCodes" = ?', apres, id, avant)).changements === 1;

/**
 * Les codes d'un compte remplacés par dix nouveaux, relus par Better Auth ; sinon les anciens remis, et une erreur. Un geste sur
 * les codes, seul sur son compte (lib/clone-secours.ts) : refusé pendant un autre.
 */
async function renouveler(b: Base, utilisateur: string): Promise<string[]> {
  const geste = prendre(utilisateur, "renouveler");
  try {
    await b.transaction((tx) => rendre(tx, utilisateur));
    return await remplacerTous(b, utilisateur);
  } finally {
    liberer(geste);
  }
}

async function remplacerTous(b: Base, utilisateur: string): Promise<string[]> {
  const ligne = await b.un<{ id: string; backupCodes: string }>('SELECT id, "backupCodes" FROM "twoFactor" WHERE "userId" = ?', utilisateur);
  if (!ligne) throw new Error("double authentification absente");
  const codes = nouveauxCodes();
  const chiffres = await chiffrerCodes((await auth().$context).secretConfig, codes);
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
  if (c?.geste !== undefined && c.geste !== "renouveler" && c.geste !== "creer") return repondre(400, { erreur: TC.erreurChamps });
  const manque = await manqueAuClone(b, s);
  if (manque && !(manque === "codes" && c?.geste === "creer")) return repondre(401, { erreur: TC.erreurGenerale });
  const f = await facteursDe(b, s.user.id);
  if (!manque && !f.code && !f.secours) return repondre(409, { erreur: TC.secoursSansDouble });
  if (!recente(s.session.preuveLe) && !recente(s.session.forteLe)) return repondre(403, { erreur: T.preuveAttendue, preuve: true });
  if (manque) {
    try {
      const codes = await creerSecours(b, s.user.id, (await auth().$context).secretConfig);
      if (codes) {
        // Montrés seulement une fois recopiés, comme au renouvellement.
        await confirmer();
        return repondre(200, { codes });
      }
      // Un autre onglet vient de les créer : les voir. Sinon l'application s'active en ce moment.
      if (!(await facteursDe(b, s.user.id)).secours) return repondre(503, { erreur: TC.erreurGenerale });
    } catch (e) {
      console.error("codes de secours créés :", e instanceof Error ? e.message : "panne");
      return repondre(503, { erreur: TC.erreurGenerale });
    }
  }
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
  let codes: string[];
  try {
    codes = await voir(b, s.user.id);
  } catch (e) {
    console.error("codes de secours lus :", e instanceof Error ? e.message : "panne");
    return repondre(503, { erreur: TC.erreurGenerale });
  }
  await noterActivite(b, s.user.id, "codes_secours_vus", contexteDe(requete.headers));
  return repondre(200, { codes });
}
