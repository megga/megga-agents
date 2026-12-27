import "server-only";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { cloneDe, porte, RefusPorte, themeCourrielDuTitulaire } from "./clone";
import { envoyerCourriel, lienActivite, lienEspace, momentCourriel } from "./courriel-modele";
import type { Geste } from "./courriels-gabarit";
import type { Base } from "./donnees/base";
import { sansMotDePasse } from "./fournisseurs";
import { navigateurDe } from "./navigateur";
import { TC } from "./textes-clone";

// L'activité de sécurité d'un clone (docs/clone-agent/24, étape 3 ; décision de Thomas du 26.11.2026) : la console la voit
// (les connexions, l'appareil, la ville, chaque modification du compte) et l'écrit dans l'instance du titulaire, qui la garde
// dans sa zone et dans son export (POST /interne/activite). Si la porte ne répond pas, l'événement attend ici et repart au
// suivant, avec son heure : rien ne se perd, et rien ne bloque jamais le geste du titulaire. Jamais d'adresse IP.
//
// Et l'alerte de nouvel appareil (docs/clone-agent/07, C1) : chaque navigateur reçoit un témoin d'appareil, long et aléatoire,
// dont seule l'empreinte est gardée ici. Une connexion depuis un appareil inconnu d'un compte qui en connaît déjà un part en
// courriel à l'adresse du compte.

type Env = Record<string, string | undefined>;

export type GenreActivite =
  | "connexion"
  | "mot_de_passe"
  | "mot_de_passe_oublie"
  | "double_authentification"
  | "double_authentification_retiree"
  | "cle_ajoutee"
  | "cle_retiree"
  | "cle_renommee"
  | "codes_secours"
  | "codes_secours_vus"
  | "code_secours"
  | "nom"
  | "courriel"
  | "sessions_fermees"
  | "appareil_deconnecte"
  | "codes_faux"
  | "pas_moi"
  // Google, Microsoft, Apple (lib/fournisseurs.ts) : liés, déliés ; un mot de passe créé par un compte qui n'en avait pas.
  | "mot_de_passe_cree"
  | "google_lie"
  | "microsoft_lie"
  | "apple_lie"
  | "google_delie"
  | "microsoft_delie"
  | "apple_delie"
  // Le clone ouvert depuis le compte d'une entreprise (api/clone/inscription/compte) ; les autres sessions sont alors fermées.
  | "clone_ouvert";

/**
 * Les modifications qui partent aussi en courriel d'alerte à l'adresse du compte (docs/clone-agent/24 : chaque modification
 * s'écrit dans l'activité et part en alerte). Pas la connexion (l'alerte de nouvel appareil s'en charge), ni le courriel et le
 * mot de passe oublié, qui ont la leur.
 */
const SANS_ALERTE = ["connexion", "courriel", "mot_de_passe_oublie"] as const satisfies readonly GenreActivite[];

/** Le geste de « Compte modifié » (s-modif) de chaque modification ; « Ce n'était pas moi » a son e-mail (s-pasmoi). */
const GESTE: Record<Exclude<GenreActivite, (typeof SANS_ALERTE)[number] | "pas_moi">, Geste> = {
  mot_de_passe: "Mot de passe changé",
  double_authentification: "Double authentification activée",
  double_authentification_retiree: "Double authentification désactivée",
  cle_ajoutee: "Clé d'accès ajoutée",
  cle_retiree: "Clé d'accès supprimée",
  cle_renommee: "Clé d'accès renommée",
  codes_secours: "Nouveaux codes de secours",
  codes_secours_vus: "Codes de secours affichés",
  code_secours: "Code de secours utilisé",
  nom: "Prénom changé",
  sessions_fermees: "Autres appareils déconnectés",
  appareil_deconnecte: "Appareil déconnecté",
  codes_faux: "Cinq codes faux, session fermée",
  mot_de_passe_cree: "Mot de passe créé",
  google_lie: "Google lié",
  microsoft_lie: "Microsoft lié",
  apple_lie: "Apple lié",
  google_delie: "Google délié",
  microsoft_delie: "Microsoft délié",
  apple_delie: "Apple délié",
  clone_ouvert: "Clone ouvert",
};

/** Ce que la console sait de l'appareil d'une requête : son navigateur et la ville que Cloudflare a vue. */
export type Contexte = { appareil?: string; ville?: string };

/** « Mot de passe oublié » depuis une alerte : une session encore ouverte y est menée à Sécurité (app/connexion/oublie). */
const OUBLI_ALERTE = "/connexion/oublie?alerte=1";

/** Un événement rejoué au plus 7 jours après (la porte refuse au-delà) ; 200 en attente par compte au plus. */
const ATTENTE_MS = 7 * 24 * 3600_000;
const ATTENTE_MAX = 200;
/** Le témoin d'appareil : 390 jours, les 13 mois de la page Confidentialité (les treize mois les plus courts moins quelques nuits). */
export const TEMOIN_APPAREIL = "megga_appareil";
export const TEMOIN_APPAREIL_S = 390 * 24 * 3600;

export async function creerTablesActivite(b: Base): Promise<void> {
  await b.executer(`CREATE TABLE IF NOT EXISTS clone_activite_attente (
    id TEXT PRIMARY KEY,
    utilisateur TEXT NOT NULL,
    corps TEXT NOT NULL,
    cree_le TEXT NOT NULL
  )`);
  await b.executer("CREATE INDEX IF NOT EXISTS clone_activite_attente_utilisateur ON clone_activite_attente (utilisateur, cree_le)");
  await b.executer(`CREATE TABLE IF NOT EXISTS clone_appareil (
    utilisateur TEXT NOT NULL,
    empreinte TEXT NOT NULL,
    vu_le TEXT NOT NULL,
    PRIMARY KEY (utilisateur, empreinte)
  )`);
}

/** Le navigateur (lu dans l'agent utilisateur) et la ville (écrite par le Worker d'hébergement, x-megga-ville). */
export function contexteDe(entetes: Headers | undefined | null): Contexte {
  if (!entetes) return {};
  const agent = entetes.get("user-agent");
  let ville: string | undefined;
  try {
    ville = decodeURIComponent(entetes.get("x-megga-ville") ?? "").trim().slice(0, 80) || undefined;
  } catch {
    ville = undefined;
  }
  return { ...(agent ? { appareil: navigateurDe(agent).slice(0, 80) } : {}), ...(ville ? { ville } : {}) };
}

/**
 * Un événement de sécurité d'un compte de clone, à l'instance de son titulaire. Sans clone, rien. Ne lève jamais : une panne
 * est gardée ici et rejouée au prochain événement du même compte.
 */
export async function noterActivite(b: Base, utilisateur: string, genre: GenreActivite, contexte: Contexte = {}, env: Env = process.env, maintenant = new Date()): Promise<void> {
  try {
    const lien = await cloneDe(b, utilisateur);
    if (!lien) return;
    const corps = { titulaire: lien.titulaire, genre, le: maintenant.getTime(), ...contexte };
    // « Ce n'était pas moi » note l'appareil déconnecté, pas celui du geste : c'est lui que son e-mail nomme.
    if (!(SANS_ALERTE as readonly GenreActivite[]).includes(genre)) void alerter(b, utilisateur, lien.titulaire, genre, contexte, env, maintenant);
    if (!(await rejouer(b, utilisateur, env, maintenant))) return mettreEnAttente(b, utilisateur, corps, maintenant);
    await porte("/interne/activite", corps, env).catch(async (e) => {
      if (perdu(e)) return console.error("activité refusée par la porte :", e instanceof RefusPorte ? e.statut : "panne");
      await mettreEnAttente(b, utilisateur, corps, maintenant);
    });
  } catch (e) {
    console.error("activité du clone :", e instanceof Error ? e.message : "panne");
  }
}

/**
 * L'e-mail d'alerte d'une modification, à l'adresse du compte, dans son thème : « Compte modifié » (s-modif), ou « Appareil
 * déconnecté » (s-pasmoi) pour « Ce n'était pas moi ». Une panne se dit au journal, sans l'adresse.
 */
async function alerter(b: Base, utilisateur: string, titulaire: string, genre: GenreActivite, contexte: Contexte, env: Env, maintenant: Date): Promise<void> {
  try {
    const u = await b.un<{ email: string }>('SELECT email FROM "user" WHERE id = ?', utilisateur);
    if (!u) return;
    const theme = await themeCourrielDuTitulaire(titulaire, env);
    const quand = momentCourriel(maintenant);
    if (genre === "pas_moi") {
      await envoyerCourriel(u.email, { id: "s-pasmoi", appareil: contexte.appareil ?? TC.appareilInconnu, ...quand, sansMotDePasse: await sansMotDePasse(b, utilisateur, false), lien: lienEspace("/clone/securite", env) }, theme, env);
      return;
    }
    const geste = GESTE[genre as keyof typeof GESTE];
    if (!geste) return;
    // Mot de passe changé, ou cinq codes faux (la session est déjà fermée) : le bouton mène à « Mot de passe oublié ».
    const oublie = lienEspace(OUBLI_ALERTE, env);
    const lien = genre === "codes_faux" ? { sansMotDePasse: await sansMotDePasse(b, utilisateur), lien: oublie } : { lien: genre === "mot_de_passe" ? oublie : lienActivite(env) };
    await envoyerCourriel(u.email, { id: "s-modif", geste, appareil: contexte.appareil, ville: contexte.ville, ...quand, ...lien }, theme, env);
  } catch (e) {
    console.error("alerte de modification :", e instanceof Error ? e.message : "panne");
  }
}

/** Un refus qu'aucun rejeu ne changera (événement invalide, titulaire effacé) : l'événement est abandonné. */
const perdu = (e: unknown) => e instanceof RefusPorte && (e.statut === 400 || e.statut === 404);

async function mettreEnAttente(b: Base, utilisateur: string, corps: object, maintenant: Date): Promise<void> {
  await b.ecrire("INSERT INTO clone_activite_attente (id, utilisateur, corps, cree_le) VALUES (?, ?, ?, ?)", randomUUID(), utilisateur, JSON.stringify(corps), maintenant.toISOString());
  // Les plus anciens partent au-delà de 200 : une porte longtemps absente ne remplit pas la base.
  const trop = await b.tous<{ id: string }>("SELECT id FROM clone_activite_attente WHERE utilisateur = ? ORDER BY cree_le DESC", utilisateur);
  for (const l of trop.slice(ATTENTE_MAX)) await b.ecrire("DELETE FROM clone_activite_attente WHERE id = ?", l.id);
}

/** Les événements en attente de ce compte, dans l'ordre ; true quand il n'en reste plus. */
async function rejouer(b: Base, utilisateur: string, env: Env, maintenant: Date): Promise<boolean> {
  await b.ecrire("DELETE FROM clone_activite_attente WHERE cree_le < ?", new Date(maintenant.getTime() - ATTENTE_MS).toISOString());
  const attente = await b.tous<{ id: string; corps: string }>("SELECT id, corps FROM clone_activite_attente WHERE utilisateur = ? ORDER BY cree_le", utilisateur);
  for (const l of attente) {
    try {
      await porte("/interne/activite", JSON.parse(l.corps), env);
    } catch (e) {
      if (!perdu(e)) return false;
    }
    await b.ecrire("DELETE FROM clone_activite_attente WHERE id = ?", l.id);
  }
  return true;
}

const empreinteAppareil = (jeton: string, env: Env) => createHmac("sha256", `appareil:${env.BETTER_AUTH_SECRET ?? ""}`).update(jeton).digest("base64url");

/** Le témoin d'appareil lu dans les cookies de la requête, s'il a la bonne forme. */
export function temoinDe(entetes: Headers | undefined | null): string | null {
  const cookies = entetes?.get("cookie") ?? "";
  const v = cookies.split(/;\s*/).find((c) => c.startsWith(`${TEMOIN_APPAREIL}=`))?.slice(TEMOIN_APPAREIL.length + 1);
  return v && /^[A-Za-z0-9_-]{43}$/.test(v) ? v : null;
}

export const nouveauTemoin = () => randomBytes(32).toString("base64url");

/**
 * Les appareils connus qu'aucune connexion n'a revus depuis 390 jours, effacés (Julien, 22.12.2026) : la durée du témoin posé
 * dans le navigateur, qui a expiré lui aussi, et les 13 mois de la page Confidentialité.
 */
export async function purgerAppareils(b: Base, maintenant = new Date()): Promise<number> {
  return (await b.ecrire("DELETE FROM clone_appareil WHERE vu_le < ?", new Date(maintenant.getTime() - TEMOIN_APPAREIL_S * 1000).toISOString())).changements;
}

/**
 * Une connexion à un compte de clone depuis ce navigateur (son témoin, posé s'il manque) : l'appareil est noté connu. S'il
 * ne l'était pas et que le compte en connaissait déjà un, un courriel prévient l'adresse du compte ; de même quand il n'en
 * connaît plus aucun parce que la purge a passé (un clone né avant elle) : un compte endormi depuis 13 mois reste prévenu.
 * Ne lève jamais. Rend le témoin, que l'appelant pose s'il est neuf.
 */
export async function appareilALaConnexion(
  b: Base,
  u: { id: string; email: string },
  temoin: string | null,
  contexte: Contexte,
  env: Env = process.env,
  maintenant = new Date(),
): Promise<{ temoin: string; nouveau: boolean }> {
  const jeton = temoin ?? nouveauTemoin();
  try {
    const lien = await cloneDe(b, u.id);
    if (!lien) return { temoin: jeton, nouveau: false };
    const empreinte = empreinteAppareil(jeton, env);
    const vu = await b.ecrire("UPDATE clone_appareil SET vu_le = ? WHERE utilisateur = ? AND empreinte = ?", maintenant.toISOString(), u.id, empreinte);
    if (vu.changements) return { temoin: jeton, nouveau: false };
    const connus = Number((await b.un<{ n: number }>("SELECT COUNT(*) AS n FROM clone_appareil WHERE utilisateur = ?", u.id))?.n ?? 0);
    await b.ecrire("INSERT INTO clone_appareil (utilisateur, empreinte, vu_le) VALUES (?, ?, ?) ON CONFLICT (utilisateur, empreinte) DO NOTHING", u.id, empreinte, maintenant.toISOString());
    if (!connus) {
      // Les appareils ne partent qu'après 390 jours : un clone plus jeune n'en a jamais eu, c'est son premier.
      const ne = Date.parse((await b.un<{ cree_le: string }>("SELECT cree_le FROM clone_compte WHERE utilisateur = ?", u.id))?.cree_le ?? "");
      if (!(maintenant.getTime() - ne >= TEMOIN_APPAREIL_S * 1000)) return { temoin: jeton, nouveau: false };
    }
    // « Nouvelle connexion » (s-connexion), dans le thème du compte. L'envoi ne retarde pas la connexion ; une panne se dit au
    // journal, sans l'adresse.
    const donnees = { id: "s-connexion", appareil: contexte.appareil ?? TC.appareilInconnu, ville: contexte.ville, ...momentCourriel(maintenant), lien: lienActivite(env) } as const;
    void themeCourrielDuTitulaire(lien.titulaire, env)
      .then((theme) => envoyerCourriel(u.email, donnees, theme, env))
      .catch((e) => console.error("alerte de nouvel appareil :", e instanceof Error ? e.message : "panne"));
    return { temoin: jeton, nouveau: true };
  } catch (e) {
    console.error("appareil à la connexion :", e instanceof Error ? e.message : "panne");
    return { temoin: jeton, nouveau: false };
  }
}

