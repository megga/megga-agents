import type { Base } from "@/lib/donnees/base";
import { lister, Refus, type Agent } from "@/lib/agents";
import { auth, effacerCompteEnAttente } from "@/lib/auth";
import { peut, peutRetirerDoubleAuthentification, peutSuspendre, voitClient, type Acces } from "./acces";
import type { Jours } from "./atelier";
import { estObjet } from "./champs";
import { enCours, listerMembres, membreEnCours } from "./membres";
import { TA } from "./textes";
import { jourZurich, joursZurich, messagesDepuis, messagesParJour } from "./usage";
import { cloneDe, effacerALaPorte, RefusPorte, revoquerClone } from "@/lib/clone";
import { effacesFinisALaPorte } from "./clones";
import { refusDeLOptionB } from "@/lib/donnees/recopie";
import { exigerRecopie } from "./recopie";
import { TCA } from "./textes-clones";

// Les comptes de la console (la table user de Better Auth et leurs agents), leur fiche, les totaux de la vue d'ensemble ;
// suspendre, réactiver, déconnecter partout. Le bannissement est celui de l'extension admin de Better Auth (auth.ts), ses routes
// HTTP restent fermées : la suspension l'écrit dans une transaction de la console, réactiver et déconnecter par son adaptateur
// interne. Jamais une adresse IP ni un jeton de session hors d'ici.

export type CompteConsole = {
  id: string;
  entreprise: string;
  courriel: string;
  /** La photo du compte (le champ image de Better Auth), ou null. */
  image: string | null;
  inscritLe: string;
  derniereConnexion: string | null;
  agents: number;
  messages30j: number;
  suspendu: boolean;
  motif: string | null;
  membre: boolean;
};

/** Ce que les gestes écrivent par Better Auth : son adaptateur interne, remplaçable dans les essais. */
export type AdaptateurComptes = {
  updateUser(id: string, champs: Record<string, unknown>): Promise<unknown>;
  deleteUserSessions(id: string): Promise<unknown>;
};

const MOTIF_MAX = 200;

type Ligne = {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
  createdAt: string;
  banned: number | boolean | null; // un entier sous SQLite, un booléen sous Postgres
  banReason: string | null;
  derniere: string | null;
  role_membre: string | null;
  fin_acces: string | null;
  agents: number;
  messages: number;
};

/** Le premier des 30 derniers jours de Zurich (aujourd'hui compris) : la période des messages d'un compte. */
const depuis30j = (maintenant: Date) => joursZurich(30, maintenant)[0];

/** Les colonnes de Better Auth en casse mixte se citent : Postgres les lit ainsi. */
const CHOIX = `SELECT u.id, u.name, u.email, u.image, u."createdAt", u.banned, u."banReason", c.derniere, m.role AS role_membre, m.fin_acces,
  (SELECT COUNT(*) FROM agent a WHERE a.utilisateur = u.id) AS agents,
  (SELECT COALESCE(SUM(ua.messages), 0) FROM usage_agent ua JOIN agent a ON a.id = ua.agent WHERE a.utilisateur = u.id AND ua.jour >= ?) AS messages
  FROM "user" u LEFT JOIN compte_connexion c ON c.utilisateur = u.id LEFT JOIN admin_membre m ON m.utilisateur = u.id`;

function versCompte(l: Ligne, maintenant: Date): CompteConsole {
  return {
    id: l.id,
    entreprise: l.name ?? "",
    courriel: l.email,
    image: l.image ?? null,
    inscritLe: l.createdAt,
    derniereConnexion: l.derniere,
    agents: l.agents,
    messages30j: l.messages,
    suspendu: !!l.banned,
    motif: l.banned ? l.banReason : null,
    membre: l.role_membre !== null && enCours(l.fin_acces, maintenant),
  };
}

export const COMPTES_PAR_PAGE = 50;
const RECHERCHE_MAX = 100;

/** La recherche (dans l'entreprise ou le courriel) et la page de la liste des comptes. */
export type FiltresComptes = { q?: string; page: number };

/** Les filtres tels que l'adresse les donne (?q=, ?page=) ; une page mal formée retombe sur 1, une recherche vide n'en est pas une. */
export function filtresComptesDe(p: Record<string, string | string[] | undefined>): FiltresComptes {
  const lire = (cle: string) => {
    const v = p[cle];
    return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  };
  const page = Number(lire("page"));
  const q = lire("q")?.slice(0, RECHERCHE_MAX);
  return { page: Number.isSafeInteger(page) && page >= 1 ? page : 1, ...(q ? { q } : {}) };
}

/** Une recherche prise à la lettre dans un LIKE : \, % et _ échappés. */
const enLike = (q: string) => `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;

/**
 * Les comptes de la console, l'inscription la plus récente d'abord, par pages de COMPTES_PAR_PAGE ; la recherche (sans tenir
 * compte de la casse, sous les deux moteurs) et la page se font dans le SQL. Une page demandée trop loin est ramenée à la
 * dernière (page).
 */
export async function listerComptes(b: Base, f: FiltresComptes = { page: 1 }, maintenant = new Date()): Promise<{
  comptes: CompteConsole[];
  pages: number;
  page: number;
}> {
  const ou = f.q ? `WHERE (lower(u.name) LIKE lower(?) ESCAPE '\\' OR lower(u.email) LIKE lower(?) ESCAPE '\\')` : "";
  const valeurs = f.q ? [enLike(f.q), enLike(f.q)] : [];
  const total = (await b.un<{ n: number }>(`SELECT COUNT(*) AS n FROM "user" u ${ou}`, ...valeurs))!.n;
  const pages = Math.max(1, Math.ceil(total / COMPTES_PAR_PAGE));
  const page = Math.min(f.page, pages);
  const lignes = await b.tous<Ligne>(`${CHOIX} ${ou} ORDER BY u."createdAt" DESC, u.id DESC LIMIT ? OFFSET ?`,
    depuis30j(maintenant), ...valeurs, COMPTES_PAR_PAGE, (page - 1) * COMPTES_PAR_PAGE);
  return { comptes: lignes.map((l) => versCompte(l, maintenant)), pages, page };
}

/** La fiche d'un compte : ses agents et leurs messages sur 30 jours, ses sessions ouvertes (sans adresse IP ni jeton). */
export async function ficheCompte(b: Base, id: string, maintenant = new Date()): Promise<{
  compte: CompteConsole;
  agents: (Agent & { messages30j: number })[];
  sessions: { creeLe: string; expireLe: string; appareil: string | null }[];
} | undefined> {
  const l = await b.un<Ligne>(`${CHOIX} WHERE u.id = ?`, depuis30j(maintenant), id);
  if (!l) return undefined;
  const agents = await lister(b, id);
  const messages = await messagesDepuis(b, agents.map((a) => a.id), depuis30j(maintenant));
  const sessions = await b.tous<{ createdAt: string; expiresAt: string; userAgent: string | null }>(
    'SELECT "createdAt", "expiresAt", "userAgent" FROM session WHERE "userId" = ? AND "expiresAt" > ? ORDER BY "createdAt" DESC',
    id, maintenant.toISOString(),
  );
  return {
    compte: versCompte(l, maintenant),
    agents: agents.map((a) => ({ ...a, messages30j: messages[a.id] ?? 0 })),
    sessions: sessions.map((s) => ({ creeLe: s.createdAt, expireLe: s.expiresAt, appareil: s.userAgent || null })),
  };
}

/**
 * Le membre a-t-il la main sur ce compte (suspendre, réactiver, déconnecter) ? La seule écriture de la règle pour les gestes
 * et pour l'écran : peutSuspendre, d'après le membre en cours que ce compte est peut-être.
 */
export async function peutAgirSur(b: Base, a: Acces, id: string, maintenant = new Date()): Promise<boolean> {
  const m = await membreEnCours(b, id, maintenant);
  return peutSuspendre(a, { id, membre: m ? { role: m.role } : null });
}

/** Peut-il retirer la double authentification de ce compte (peutRetirerDoubleAuthentification) ? Pour le geste et l'écran. */
export async function peutRetirerDoubleSur(b: Base, a: Acces, id: string, maintenant = new Date()): Promise<boolean> {
  const m = await membreEnCours(b, id, maintenant);
  return peutRetirerDoubleAuthentification(a, { id, membre: m ? { role: m.role } : null });
}

/**
 * Un compte tel que le dossier qui le tient le montre (l'onglet Accès d'un client, le dossier d'un membre de l'équipe, lot D5) :
 * son état, sa double authentification, sa dernière connexion, et les gestes que le membre aura le droit de faire.
 */
export type CompteVu = {
  id: string;
  nom: string;
  courriel: string;
  image: string | null;
  suspendu: boolean;
  facteurs: { cle: boolean; code: boolean };
  derniereConnexion: string | null;
  sessions: number;
  /** Suspendre, réactiver, déconnecter partout (peutSuspendre). */
  main: boolean;
  /** Retirer sa double authentification : posée, et permise (peutRetirerDoubleAuthentification). */
  deuxFacteurs: boolean;
};

/** Un compte vu par un membre : la table user, ses clés d'accès, ses sessions ouvertes ; jamais un jeton ni une adresse IP. */
export async function compteVu(
  b: Base,
  a: Acces,
  m: { utilisateur: string; nom: string; courriel: string; image: string | null; role: string; derniereConnexion: string | null },
  maintenant = new Date(),
): Promise<CompteVu> {
  const u = await b.un<{ banned: unknown; twoFactorEnabled: unknown }>('SELECT banned, "twoFactorEnabled" FROM "user" WHERE id = ?', m.utilisateur);
  const cle = !!(await b.un('SELECT id FROM passkey WHERE "userId" = ?', m.utilisateur));
  const n = await b.un<{ n: unknown }>('SELECT COUNT(*) AS n FROM session WHERE "userId" = ? AND "expiresAt" > ?', m.utilisateur, maintenant.toISOString());
  const code = !!u?.twoFactorEnabled;
  const cible = { id: m.utilisateur, membre: { role: m.role } };
  return {
    id: m.utilisateur,
    nom: m.nom || m.courriel,
    courriel: m.courriel,
    image: m.image,
    suspendu: !!u?.banned,
    facteurs: { cle, code },
    derniereConnexion: m.derniereConnexion,
    sessions: Number(n?.n ?? 0),
    main: peutSuspendre(a, cible),
    deuxFacteurs: code && peutRetirerDoubleAuthentification(a, cible),
  };
}

/**
 * Les comptes d'un client (Comptes fondus dans son dossier, lot D5) : les membres externes en cours dont le périmètre le nomme,
 * ceux qui entrent dans son espace. Le plus récemment connecté d'abord.
 */
export async function comptesDuClient(b: Base, a: Acces, client: string, maintenant = new Date()): Promise<CompteVu[]> {
  const membres = (await listerMembres(b)).filter((m) => m.externe && enCours(m.finAcces, maintenant) && m.perimetre !== "tous" && m.perimetre.includes(client));
  const vus = await Promise.all(membres.map((m) => compteVu(b, a, m, maintenant)));
  return vus.sort((x, y) => (y.derniereConnexion ?? "").localeCompare(x.derniereConnexion ?? "") || x.nom.localeCompare(y.nom, "fr"));
}

/**
 * Où vit un compte depuis que l'écran Comptes est fondu (lot D5) : l'onglet Accès du premier de ses clients que le membre voit
 * (un externe), le dossier Équipe (un membre de l'équipe), la fiche de son clone ; sinon la liste des entreprises, ou la vue
 * d'ensemble à qui ne voit pas les clients (ni leur liste ni leurs dossiers ne lui sont ouverts).
 */
export async function maisonDuCompte(b: Base, a: Acces, id: string, maintenant = new Date()): Promise<string> {
  const clients = peut(a, "clients.voir");
  const repli = clients ? "/admin/entreprises" : "/admin";
  const m = await membreEnCours(b, id, maintenant);
  if (m && !m.externe) return peut(a, "equipe.gerer") ? `/admin/equipe/membres/${encodeURIComponent(id)}` : repli;
  const client = clients && m && m.perimetre !== "tous" ? m.perimetre.find((c) => voitClient(a, c)) : undefined;
  if (client) return `/admin/entreprises/${encodeURIComponent(client)}/acces`;
  const clone = await cloneDe(b, id);
  if (clone && peut(a, "clones.voir")) return `/admin/clones?id=${encodeURIComponent(clone.titulaire)}`;
  return repli;
}

/**
 * Les gestes sur le compte d'un titulaire de clone, pour sa fiche de l'écran Clones (lot D5 : les comptes y vivent jusqu'à ce que
 * les clones rejoignent la liste des clients) : son titulaire opaque pour nom, jamais son nom ni son e-mail. null : aucun compte
 * lié, ou aucun geste permis au membre.
 */
export async function gestesDuClone(b: Base, a: Acces, titulaire: string, maintenant = new Date()): Promise<{
  id: string;
  nom: string;
  suspendu: boolean;
  sessions: number;
  deuxFacteurs: boolean;
  main: boolean;
  /** Supprimer le compte (peutSupprimer). */
  supprimer: boolean;
} | null> {
  const l = await b.un<{ utilisateur: string }>("SELECT utilisateur FROM clone_compte WHERE titulaire = ?", titulaire);
  if (!l) return null;
  const id = l.utilisateur;
  const u = await b.un<{ banned: unknown; twoFactorEnabled: unknown }>('SELECT banned, "twoFactorEnabled" FROM "user" WHERE id = ?', id);
  if (!u) return null;
  const main = await peutAgirSur(b, a, id, maintenant);
  const deuxFacteurs = !!u.twoFactorEnabled && (await peutRetirerDoubleSur(b, a, id, maintenant));
  const supprimer = main && (await peutSupprimer(b, a, id, maintenant));
  if (!main && !deuxFacteurs && !supprimer) return null;
  const n = await b.un<{ n: unknown }>('SELECT COUNT(*) AS n FROM session WHERE "userId" = ? AND "expiresAt" > ?', id, maintenant.toISOString());
  return { id, nom: titulaire, suspendu: !!u.banned, sessions: Number(n?.n ?? 0), deuxFacteurs, main, supprimer };
}

/**
 * Peut-il supprimer ce compte ? La main du membre (peutAgirSur), et un compte de client seulement : jamais un compte qui a une
 * ligne dans l'équipe (admin_membre), même un accès échu. Pour le geste et l'écran.
 */
export async function peutSupprimer(b: Base, a: Acces, id: string, maintenant = new Date()): Promise<boolean> {
  if (await b.un("SELECT 1 AS n FROM admin_membre WHERE utilisateur = ?", id)) return false;
  return peutAgirSur(b, a, id, maintenant);
}

/**
 * Le compte sans clone d'une adresse (déjà en minuscules, courrielCherche de lib/clone-support.ts) : une inscription qui n'a
 * pas abouti, sans lien à un clone, sans ligne dans l'équipe ni agent (un agent marque le compte d'une entreprise). Sinon null.
 */
export async function compteSansClone(b: Base, courriel: string): Promise<string | null> {
  const l = await b.un<{ id: string }>(
    `SELECT u.id FROM "user" u WHERE u.email = ?
       AND NOT EXISTS (SELECT 1 FROM clone_compte c WHERE c.utilisateur = u.id)
       AND NOT EXISTS (SELECT 1 FROM admin_membre m WHERE m.utilisateur = u.id)
       AND NOT EXISTS (SELECT 1 FROM agent a WHERE a.utilisateur = u.id)`,
    courriel,
  );
  return l?.id ?? null;
}

/**
 * Supprimer le compte d'un client par l'équipe, pour qu'il se réinscrive avec la même adresse : la main d'abord (403), puis
 * son clone à la porte s'il en a un, puis tout le compte par la suppression partagée (effacerCompteEnAttente : l'accès chez
 * Apple coupé, le registre d'effacements, la transaction, la recopie confirmée). Comme la route du titulaire
 * (api/clone/effacer) : seule la porte qui ne connaît plus ce titulaire laisse continuer, toute autre panne rend 503 et rien
 * n'est supprimé ici ; une panne de l'option B, 503. Rejouable : après une panne à mi-chemin, le lien au clone est encore là,
 * la porte répond « titulaire introuvable », et le second appel finit le travail.
 */
async function supprimerLeCompte(b: Base, a: Acces, id: string, titulaire: string | null, maintenant: Date): Promise<void> {
  if (!(await peutSupprimer(b, a, id, maintenant))) throw new Refus(403, TA.suppressionInterdite);
  if (titulaire) {
    try {
      await effacerALaPorte(titulaire);
    } catch (e) {
      if (!(e instanceof RefusPorte && e.statut === 404 && e.message === "titulaire introuvable")) {
        console.error("suppression d'un compte par l'équipe, porte :", e instanceof RefusPorte ? e.statut : "panne");
        throw new Refus(503, TCA.porteMuette);
      }
    }
  }
  await effacerLeCompteIci(b, id, "suppression d'un compte par l'équipe");
}

/**
 * Le compte de la console, tout entier, par la suppression partagée (effacerCompteEnAttente) : la seule écriture de ce geste,
 * pour l'équipe comme pour la fermeture des comptes effacés. Une panne de l'option B : 503, rien n'est supprimé.
 */
async function effacerLeCompteIci(b: Base, id: string, qui: string): Promise<void> {
  try {
    await effacerCompteEnAttente(b, id);
  } catch (e) {
    if (!refusDeLOptionB(e)) throw e;
    console.error(`${qui} :`, e instanceof Error ? e.name : "panne");
    throw new Refus(503, TA.erreurInterne);
  }
}

/**
 * La fermeture des comptes effacés (E9, troisième pièce) : quand le clone a effacé un titulaire au bout de douze mois sans
 * retour (clone/src/porte/effacement-douze.ts), son compte de la console (l'adresse, la connexion, le lien au clone) reste ;
 * sans cette fermeture, « tout est effacé » (conditions, section 11) ne serait pas vrai.
 *
 * La console balaie (le clone ne la prévient pas) : elle lit à la porte la liste des effacements FINIS (effacesFinisALaPorte :
 * décidés, le client de Stripe retiré, l'empreinte remplacée ; un état dont aucune route ne revient), puis ferme chez elle le
 * compte lié à chacun. Jamais une ligne seulement fermée (« a-relire ») ni décidée sans être finie : la porte ne les rend pas.
 * La porte n'est jamais appelée pour effacer : le clone est déjà effacé, et un appel à /interne/effacer sur un titulaire
 * vivant l'effacerait. Rejouable : un compte déjà fermé n'a plus de lien, il est passé sans bruit.
 *
 * Laissés, jamais fermés : un compte qui a une ligne dans l'équipe (admin_membre, même échue) ou des agents (une entreprise),
 * comme pour la suppression par l'équipe. Fermé par défaut (FERMETURE_EFFACES) : « a-vide » ne fait que dire ce qu'il
 * fermerait, « ouverte » ferme.
 */
export type ModeFermeture = "fermee" | "a-vide" | "ouverte";
type EnvFermeture = Record<string, string | undefined>;
/** « fermee » sauf « a-vide » ou « ouverte » écrits tels quels. */
export const modeFermeture = (env: EnvFermeture = process.env): ModeFermeture =>
  env.FERMETURE_EFFACES === "a-vide" || env.FERMETURE_EFFACES === "ouverte" ? env.FERMETURE_EFFACES : "fermee";

/** Les comptes fermés au plus par passage : le reste attend le passage suivant. */
export const LOT_FERMETURE = 20;
/** Les pages lues au plus à la porte par passage (500 titulaires chacune, clone/src/porte/effacement-douze.ts). */
const PAGES_MAX = 200;

export type RapportFermeture = {
  mode: ModeFermeture;
  /** Les titulaires effacés dont le compte de la console serait fermé (à vide) ou l'a été (ouverte), dans ce passage. */
  aFermer: string[];
  /** Fermés par ce passage (ouverte seulement). */
  fermes: string[];
  /** Laissés, avec la raison : « equipe », « agents ». */
  laisses: { titulaire: string; raison: "equipe" | "agents" }[];
  /** La fermeture a échoué : le passage s'arrête là, le suivant reprend. */
  echecs: string[];
  /** Plus de LOT_FERMETURE comptes à fermer : le reste attend. */
  lotPlein: boolean;
};

/** Un passage de la fermeture, en `mode` (par défaut celui du drapeau). La porte muette lève Refus : rien n'est fermé. */
export async function fermerComptesEffaces(b: Base, mode: ModeFermeture = modeFermeture(), env: EnvFermeture = process.env): Promise<RapportFermeture> {
  const r: RapportFermeture = { mode, aFermer: [], fermes: [], laisses: [], echecs: [], lotPlein: false };
  if (mode === "fermee") return r;
  let apres = "";
  for (let n = 0; n < PAGES_MAX; n++) {
    const page = await effacesFinisALaPorte(apres, env);
    for (const titulaire of page.titulaires) {
      const lien = await b.un<{ utilisateur: string }>("SELECT utilisateur FROM clone_compte WHERE titulaire = ?", titulaire);
      if (!lien) continue; // déjà fermé
      const id = lien.utilisateur;
      if (await b.un("SELECT 1 AS n FROM admin_membre WHERE utilisateur = ?", id)) {
        r.laisses.push({ titulaire, raison: "equipe" });
        continue;
      }
      if (await b.un("SELECT 1 AS n FROM agent WHERE utilisateur = ?", id)) {
        r.laisses.push({ titulaire, raison: "agents" });
        continue;
      }
      if (r.aFermer.length >= LOT_FERMETURE) {
        r.lotPlein = true;
        return r;
      }
      r.aFermer.push(titulaire);
      if (mode !== "ouverte") continue;
      try {
        await effacerLeCompteIci(b, id, "fermeture d'un compte effacé");
      } catch (e) {
        console.error("fermeture d'un compte effacé :", e instanceof Error ? e.name : "panne");
        r.echecs.push(titulaire);
        return r;
      }
      r.fermes.push(titulaire);
    }
    if (!page.suite) return r;
    apres = page.suite;
  }
  return r;
}

/** Le dernier passage de ce serveur : une fois par heure au plus, quelle que soit la page qui le demande. */
let derniereFermeture = 0;
const FERMETURE_MS = 3_600_000;

/**
 * La fermeture des comptes effacés (fermerComptesEffaces) au passage par la page de connexion, une fois par heure au plus,
 * sans jamais faire attendre la page ni la faire échouer. Une ligne de journal : des nombres, et à vide les titulaires
 * (identifiants opaques) qu'elle fermerait, pour être lue avant toute ouverture.
 */
export function fermerEffacesAuPassage(b: Base, maintenant = Date.now(), env: EnvFermeture = process.env): Promise<void> {
  const mode = modeFermeture(env);
  if (mode === "fermee" || maintenant - derniereFermeture < FERMETURE_MS) return Promise.resolve();
  derniereFermeture = maintenant;
  return fermerComptesEffaces(b, mode, env).then(
    (r) =>
      console.log(JSON.stringify({
        console: "fermeture-effaces",
        mode,
        aFermer: mode === "a-vide" ? r.aFermer : r.aFermer.length,
        fermes: r.fermes.length,
        laisses: r.laisses.length,
        echecs: r.echecs.length,
        lotPlein: r.lotPlein,
      })),
    () => console.error("fermeture des comptes effacés : porte muette"),
  );
}

/** Le compte lié à ce titulaire (clone_compte) ; aucun, 404. */
export async function supprimerCompteDuClone(b: Base, a: Acces, titulaire: string, maintenant = new Date()): Promise<void> {
  const l = await b.un<{ utilisateur: string }>("SELECT utilisateur FROM clone_compte WHERE titulaire = ?", titulaire);
  if (!l || !(await b.un('SELECT 1 AS n FROM "user" WHERE id = ?', l.utilisateur))) throw new Refus(404, TA.compteInconnu);
  await supprimerLeCompte(b, a, l.utilisateur, titulaire, maintenant);
}

/**
 * Le compte sans clone de cette adresse (compteSansClone) : aucun compte, 404 ; un compte lié à un clone, de l'équipe ou d'une
 * entreprise, 403 (le premier se supprime depuis la fiche de son clone).
 */
export async function supprimerCompteSansClone(b: Base, a: Acces, courriel: string, maintenant = new Date()): Promise<void> {
  const u = await b.un<{ id: string }>('SELECT id FROM "user" WHERE email = ?', courriel);
  if (!u) throw new Refus(404, TA.compteInconnu);
  if ((await compteSansClone(b, courriel)) !== u.id) throw new Refus(403, TA.suppressionInterdite);
  await supprimerLeCompte(b, a, u.id, null, maintenant);
}

/** Le compte visé : inconnu, 404 ; hors de la main du membre, 403. */
async function exigerCompte(b: Base, a: Acces, id: string, permis: (b: Base, a: Acces, id: string) => Promise<boolean> = peutAgirSur): Promise<void> {
  if (!(await b.un('SELECT 1 AS n FROM "user" WHERE id = ?', id))) throw new Refus(404, TA.compteInconnu);
  if (!(await permis(b, a, id))) throw new Refus(403, TA.suspensionInterdite);
}

/** Le motif d'une suspension : un texte, sans les espaces autour, de 1 à 200 caractères. */
function lireMotif(corps: unknown): string {
  const m = estObjet(corps) && typeof corps.motif === "string" ? corps.motif.trim() : "";
  if (!m || [...m].length > MOTIF_MAX) throw new Refus(400, TA.motifManquant);
  return m;
}

/** Ce que le journal garde d'une suspension : son motif, coupé à 200 caractères ; rien d'autre du corps. */
export function detailSuspension(corps: unknown): { motif: string | null } {
  const m = estObjet(corps) && typeof corps.motif === "string" ? corps.motif.trim() : null;
  return { motif: m === null ? null : [...m].slice(0, MOTIF_MAX).join("") };
}

/** L'adaptateur interne de Better Auth (celui de la console). */
export async function adaptateurComptes(): Promise<AdaptateurComptes> {
  return (await auth().$context).internalAdapter;
}

/**
 * Corps : { motif }. Le compte ne se connecte plus (l'extension refuse toute nouvelle session) et perd ses sessions. La
 * vérification du compte, le bannissement (les colonnes que l'extension admin de Better Auth écrit) et l'effacement de ses
 * sessions passent dans une même transaction, par sa seule connexion : tout ou rien, et un compte qu'on vient de nommer
 * superadmin n'est pas suspendu d'après ce qu'il était avant. Pas d'appel à l'adaptateur de Better Auth ici : il prendrait
 * une autre connexion pendant que celle-ci tient le verrou des transactions.
 */
export async function suspendre(b: Base, a: Acces, id: string, corps: unknown, maintenant = new Date()): Promise<void> {
  await b.transaction(async (tx) => {
    await exigerCompte(tx, a, id);
    const motif = lireMotif(corps);
    await tx.ecrire('UPDATE "user" SET banned = ?, "banReason" = ?, "banExpires" = NULL, "updatedAt" = ? WHERE id = ?',
      true, motif, maintenant.toISOString(), id);
    await tx.ecrire('DELETE FROM session WHERE "userId" = ?', id);
  });
  await revoquerClone(b, id); // les sessions de la porte de son clone aussi, après la transaction
  // D3 (phase 6 de la base, lot 4) : une suspension n'est acquittée que recopiée.
  await exigerRecopie();
}

export async function reactiver(b: Base, a: Acces, id: string, ad: AdaptateurComptes): Promise<void> {
  await exigerCompte(b, a, id);
  await ad.updateUser(id, { banned: false, banReason: null, banExpires: null });
}

/** Ferme toutes ses sessions, tout de suite ; il peut se reconnecter. */
export async function deconnecter(b: Base, a: Acces, id: string, ad: AdaptateurComptes): Promise<void> {
  await exigerCompte(b, a, id);
  await ad.deleteUserSessions(id);
  await revoquerClone(b, id);
  // D3 (phase 6 de la base, lot 4) : des sessions fermées ne sont acquittées que recopiées.
  await exigerRecopie();
}

/**
 * Retirer sa double authentification (il a perdu son application et ses codes de secours) : sa clé et ses codes s'effacent,
 * ses sessions se ferment, en une transaction ; il se reconnecte par son mot de passe. Un compte de clone devra la reposer
 * avant d'entrer dans son espace (clone-garde.ts).
 */
export async function retirerDoubleAuthentification(b: Base, a: Acces, id: string, maintenant = new Date()): Promise<void> {
  await b.transaction(async (tx) => {
    await exigerCompte(tx, a, id, peutRetirerDoubleSur);
    await tx.ecrire('UPDATE "user" SET "twoFactorEnabled" = ?, "updatedAt" = ? WHERE id = ?', false, maintenant.toISOString(), id);
    await tx.ecrire('DELETE FROM "twoFactor" WHERE "userId" = ?', id);
    await tx.ecrire('DELETE FROM session WHERE "userId" = ?', id);
  });
  await revoquerClone(b, id);
  // D3 (phase 6 de la base, lot 4) : la double authentification retirée n'est acquittée que recopiée.
  await exigerRecopie();
}

/**
 * La console sur la vue d'ensemble : comptes et agents en tout ; messages et inscriptions jour par jour, en jours de Zurich
 * (une inscription à 0 h 30 de Zurich compte ce jour-là). Les comptes inscrits dès la veille UTC du premier jour sont lus,
 * puis rangés par leur jour de Zurich.
 */
export async function totauxConsole(b: Base, jours: Jours, maintenant = new Date()): Promise<{
  comptes: number;
  agents: number;
  messages: number;
  parJour: { jour: string; inscriptions: number; messages: number }[];
}> {
  const compter = async (sql: string) => (await b.un<{ n: number }>(sql))!.n;
  // Les deux compteurs partent en même temps que les messages : rien ne dépend d'eux.
  const nbComptes = compter('SELECT COUNT(*) AS n FROM "user"');
  const nbAgents = compter("SELECT COUNT(*) AS n FROM agent");
  nbComptes.catch(() => {}); // une erreur est relevée plus bas, à l'await
  nbAgents.catch(() => {});
  const messages = await messagesParJour(b, jours, maintenant);
  const veille = new Date(Date.parse(`${messages[0].jour}T00:00:00Z`) - 24 * 3600 * 1000).toISOString();
  const inscrits = await b.tous<{ createdAt: string }>('SELECT "createdAt" FROM "user" WHERE "createdAt" >= ?', veille);
  const parJour = new Map<string, number>();
  for (const i of inscrits) {
    const jour = jourZurich(new Date(i.createdAt));
    parJour.set(jour, (parJour.get(jour) ?? 0) + 1);
  }
  return {
    comptes: await nbComptes,
    agents: await nbAgents,
    messages: messages.reduce((s, j) => s + j.messages, 0),
    parJour: messages.map((j) => ({ jour: j.jour, inscriptions: parJour.get(j.jour) ?? 0, messages: j.messages })),
  };
}
