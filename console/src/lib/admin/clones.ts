import "server-only";
import { Refus } from "@/lib/agents";
import {
  courrielCherche,
  courrielsDesTitulaires,
  empreinteCourriel,
  identifiantSupport,
  lecturePermise,
  morceauCherche,
  recherchePermise,
  titulaireParCourriel,
  titulaireParSupport,
  titulairesParMorceau,
} from "@/lib/clone-support";
import type { Base } from "@/lib/donnees/base";
import { peut, type Acces } from "./acces";
import { noter } from "./journal";
import { accesDe } from "./membres";
import { TCA } from "./textes-clones";

// Les clones vus de la console de MEGGA (lot C1.6, docs/clone-agent/10-console.md) : des nombres, jamais de contenu. La
// porte du clone répond à la clé d'administration (CLONE_ADMIN_JETON, son CLE_ADMIN), jamais au navigateur :
//  - les totaux, et la fiche d'un titulaire par son identifiant opaque (son état, les nombres de son relevé), retrouvé aussi
//    par son identifiant de support ou son adresse e-mail (chercherTitulaire, lot 4 de l'audit) ;
//  - la grille de tous les titulaires, 9 par page, avec leur e-mail (pageClones, décision de Julien du 06.12.2026) ;
//  - couper un clone : une seule personne, tout de suite (décision de Julien du 21.11.2026) ;
//  - le relancer : deux personnes, l'une demande, une autre confirme, dans les 24 heures.

type Env = Record<string, string | undefined>;

export function clonesBranches(env: Env = process.env): boolean {
  return !!env.CLONE_URL && !!env.CLONE_ADMIN_JETON;
}

/**
 * conflit : la phrase d'un refus 409 de la porte (un parrainage qui n'est plus inscrit) ; sans elle, un 409 est une panne.
 * attente : le délai de la réponse, 15 s d'ordinaire ; une page qui lit la porte en passant (Santé) en prend moins.
 */
export async function aLaPorte<T>(chemin: string, corps?: unknown, env: Env = process.env, conflit?: string, attente = 15_000): Promise<T | null> {
  if (!clonesBranches(env)) throw new Refus(503, TCA.porteAbsente);
  const r = await fetch(`${env.CLONE_URL!.replace(/\/+$/, "")}${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${env.CLONE_ADMIN_JETON}`, ...(corps === undefined ? {} : { "content-type": "application/json" }) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
    signal: AbortSignal.timeout(attente),
  }).catch(() => null);
  if (r?.status === 404) return null;
  if (r?.status === 409 && conflit) throw new Refus(409, conflit);
  if (!r?.ok) throw new Refus(502, TCA.porteMuette);
  return (await r.json()) as T;
}

export type Totaux = {
  titulaires: number;
  actifs_jour: number;
  actifs_7j: number;
  inscrits_jour: number;
  inscrits_7j: number;
  coupes: number;
  places_gratuites: number;
  par_zone: Record<string, number>;
  par_pays: Record<string, number>;
  par_offre: Record<string, number>;
};

export type Fiche = {
  titulaire: string;
  zone: string;
  pays: string;
  offre: string;
  inscrit_le: string;
  vu_le: string | null;
  coupe: boolean;
  releve: Record<string, number | string>;
};

export async function totauxClones(env: Env = process.env): Promise<Totaux> {
  const t = await aLaPorte<Totaux>("/interne/admin/totaux", undefined, env);
  if (!t) throw new Refus(502, TCA.porteMuette);
  return t;
}

/** Un identifiant opaque bien formé (t_ suivi de lettres et de chiffres), sinon null : rien d'autre ne part à la porte. */
export function identifiant(x: unknown): string | null {
  return typeof x === "string" && /^t_[A-Za-z0-9_-]{4,60}$/.test(x.trim()) ? x.trim() : null;
}

/**
 * Ce qu'une recherche du support a trouvé : la voie (l'identifiant opaque, l'identifiant de support, l'adresse e-mail),
 * l'empreinte d'une adresse (pour le journal, jamais l'adresse) et le titulaire, ou null.
 */
export type Recherche = { par: "identifiant" | "support" | "courriel"; empreinte?: string; titulaire: string | null };

/**
 * Retrouver un titulaire pour le support (lot 4 de l'audit, B7) : son identifiant opaque (t_…), son identifiant de support
 * (MG-…, lu dans son logiciel, Réglages › Aide) ou son adresse e-mail, toujours entiers, jamais par morceaux, et jamais une
 * liste. Ni l'un ni l'autre : 400. Un identifiant opaque ne vaut que s'il est lié à un compte de la console.
 */
export async function chercherTitulaire(b: Base, q: unknown, env: Env = process.env): Promise<Recherche> {
  const texte = typeof q === "string" ? q.trim() : "";
  const id = identifiant(texte);
  if (id) return { par: "identifiant", titulaire: (await b.un("SELECT titulaire FROM clone_compte WHERE titulaire = ?", id)) ? id : null };
  const support = identifiantSupport(texte);
  if (support) return { par: "support", titulaire: await titulaireParSupport(b, support) };
  const courriel = courrielCherche(texte);
  if (courriel) return { par: "courriel", empreinte: empreinteCourriel(courriel, env), titulaire: await titulaireParCourriel(b, courriel) };
  throw new Refus(400, TCA.rechercheInvalide);
}

export type EtatClone = "actif" | "inactif" | "coupe";
export type Inscription = "semaine" | "mois";

/** Une carte de la grille : ce que la toile montre (e-mail, inscription, forfait, pays) et l'état, rien de plus. */
export type CarteClone = {
  titulaire: string;
  /** null : un titulaire sans compte lié ici (né hors de la console, ou dont le compte a été effacé). */
  courriel: string | null;
  pays: string;
  offre: string;
  inscrit_le: string;
  vu_le: string | null;
  etat: EtatClone;
};
export type PageDeClones = { total: number; page: number; pages: number; par_page: number; cartes: CarteClone[] };

type LigneDePorte = Omit<CarteClone, "courriel">;

const ETATS: readonly EtatClone[] = ["actif", "inactif", "coupe"];
const INSCRIPTIONS: readonly Inscription[] = ["semaine", "mois"];
const JOUR = 86_400_000;

/** Les valeurs connues d'une liste demandée, sans doublon ; le reste est ignoré (l'écran n'envoie que des valeurs connues). */
const connues = <T extends string>(v: unknown, valeurs: readonly T[]): T[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is T => typeof x === "string" && valeurs.includes(x as T)))] : [];

/**
 * Le début de la période d'inscription, en millisecondes, comme la porte compte ses jours (UTC) : « semaine », les 7 derniers
 * jours (comme Inscrits sur 7 jours) ; « mois », depuis le 1er du mois. Les deux ensemble : la plus large.
 */
export function debutInscription(periodes: Inscription[], maintenant = new Date()): number | null {
  if (!periodes.length) return null;
  const t = maintenant.getTime();
  const jour = t - (t % JOUR);
  const debuts = periodes.map((p) => (p === "semaine" ? jour - 6 * JOUR : Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), 1)));
  return Math.min(...debuts);
}

/**
 * La grille des clones (décision de Julien du 06.12.2026, docs/clone-agent/10-console.md, qui remplace la règle C1.6) :
 * 9 titulaires par page, du plus récent au plus ancien, filtrés par état, forfait et inscription, et par un morceau d'e-mail.
 * demande : { q, page, etats, forfaits, inscription }.
 *  - Chaque page lue compte, recherches comprises : 120 dans l'heure par membre (lecturePermise), puis 429.
 *  - L'e-mail vit ici, jamais à la porte : le morceau est cherché dans la base de la console, puis la porte reçoit les
 *    identifiants opaques trouvés (au plus 1 000 ; au-delà, 400). Les adresses de la page sont lues ici.
 *  - Chaque page lue est notée au journal (clones.liste, décision de Julien du 06.12.2026) : les filtres, la page et le
 *    total ; pour une recherche, l'empreinte du morceau et sa longueur, jamais le morceau ni un e-mail. Un refus aussi.
 */
export async function pageClones(b: Base, a: Acces, demande: unknown, env: Env = process.env, maintenant = new Date()): Promise<PageDeClones> {
  const d = (demande && typeof demande === "object" ? demande : {}) as Record<string, unknown>;
  const morceau = morceauCherche(d.q);
  const page = typeof d.page === "number" && Number.isInteger(d.page) && d.page >= 1 && d.page <= 100_000 ? d.page : 1;
  const etats = connues(d.etats, ETATS);
  const forfaits = connues(d.forfaits, Object.keys(TCA.offres));
  const inscription = connues(d.inscription, INSCRIPTIONS);
  const filtres = { page, etats, forfaits, inscription };
  const noterIssue = (resultat: string, total?: number) =>
    noter(b, {
      qui: a.utilisateur,
      courriel: a.courriel,
      action: "clones.liste",
      cible: null,
      resultat,
      detail: { ...(morceau ? { empreinte: empreinteCourriel(morceau, env), longueur: morceau.length } : {}), ...filtres, ...(total === undefined ? {} : { total }) },
    }, maintenant).catch((e) => console.error("journal de l'admin :", e));

  // Une recherche par morceau compte aussi dans les 30 recherches de l'heure (recherchePermise) : un morceau presque entier
  // (une lettre ôtée) ramène la carte et son adresse, la grille ne doit pas vérifier des adresses plus vite que la recherche exacte.
  if (!(await lecturePermise(b, a.utilisateur, env, maintenant)) || (morceau && !(await recherchePermise(b, a.utilisateur, env, maintenant)))) {
    await noterIssue("refuse 429");
    throw new Refus(429, TCA.tropDeRecherches);
  }
  const lire = async () => {
    const ids = morceau ? await titulairesParMorceau(b, morceau) : undefined;
    if (ids === null) throw new Refus(400, TCA.rechercheTropLarge);
    if (ids?.length === 0) return { total: 0, page, par_page: PAR_PAGE, lignes: [] as LigneDePorte[] };
    const corps = { page, etats, offres: forfaits, depuis: debutInscription(inscription, maintenant), ...(ids ? { ids } : {}) };
    const g = await aLaPorte<{ total: number; page: number; par_page: number; lignes: LigneDePorte[] }>("/interne/admin/titulaires", corps, env);
    if (!g) throw new Refus(502, TCA.porteMuette);
    return g;
  };
  let g: Awaited<ReturnType<typeof lire>>;
  try {
    g = await lire();
  } catch (e) {
    await noterIssue(e instanceof Refus ? `refuse ${e.statut}` : "erreur");
    throw e;
  }
  const courriels = await courrielsDesTitulaires(b, g.lignes.map((l) => l.titulaire));
  await noterIssue("ok", g.total);
  return {
    total: g.total,
    page: g.page,
    par_page: g.par_page,
    pages: Math.max(1, Math.ceil(g.total / g.par_page)),
    cartes: g.lignes.map((l) => ({ ...l, courriel: courriels.get(l.titulaire) ?? null })),
  };
}

/** La grille compte 9 cartes par page (la porte fait foi : clone/src/porte/admin.ts, PAR_PAGE). */
const PAR_PAGE = 9;

/**
 * Une page des titulaires dont l'effacement à douze mois est fini (GET /interne/admin/effaces de la porte, E9), décidé à
 * `depuis` (ms) ou après : leur identifiant opaque et l'instant de la décision, par ordre, après `apres` ; `suite` pour la page
 * suivante, null à la dernière. Une réponse mal formée, une porte qui ne connaît pas la route (404) ou une suite qui ne
 * progresse pas : une panne (Refus 502), jamais une page vide.
 */
export async function effacesFinisALaPorte(apres: string, depuis: number, env: Env = process.env): Promise<{ effaces: { titulaire: string; le: number }[]; suite: string | null }> {
  const p = await aLaPorte<{ effaces?: unknown; suite?: unknown }>(`/interne/admin/effaces?apres=${encodeURIComponent(apres)}&depuis=${depuis}`, undefined, env);
  const effaces = p?.effaces;
  const bien = (e: unknown): e is { titulaire: string; le: number } =>
    typeof e === "object" && e !== null && identifiant((e as { titulaire?: unknown }).titulaire) === (e as { titulaire?: unknown }).titulaire &&
    Number.isSafeInteger((e as { le?: unknown }).le) && (e as { le: number }).le >= depuis;
  if (!Array.isArray(effaces) || !effaces.every(bien)) throw new Refus(502, TCA.porteMuette);
  const suite = p!.suite ?? null;
  if (suite !== null && (identifiant(suite) !== suite || suite <= apres || suite !== effaces[effaces.length - 1].titulaire)) throw new Refus(502, TCA.porteMuette);
  return { effaces: effaces.map((e) => ({ titulaire: e.titulaire, le: e.le })), suite: suite as string | null };
}

/** L'adresse d'un titulaire, le titre de sa fiche dans la toile ; null sans compte lié ici. */
export async function courrielDuTitulaire(b: Base, titulaire: string): Promise<string | null> {
  return (await courrielsDesTitulaires(b, [titulaire])).get(titulaire) ?? null;
}

export async function ficheClone(id: string, env: Env = process.env): Promise<Fiche | null> {
  return aLaPorte<Fiche>(`/interne/admin/titulaire?id=${encodeURIComponent(id)}`, undefined, env);
}

export async function creerTableRelances(b: Base): Promise<void> {
  await b.executer(`CREATE TABLE IF NOT EXISTS admin_clone_relance (
    titulaire TEXT PRIMARY KEY,
    demande_par TEXT NOT NULL,
    demande_le TEXT NOT NULL
  )`);
}

const VALIDITE_DEMANDE_MS = 24 * 3600_000;

/**
 * La demande de relance en cours d'un clone : dans les 24 heures, et faite par un membre qui l'est encore, avec clones.gerer,
 * et dont le compte n'est pas suspendu ; sinon null (une demande d'un membre retiré ne vaut plus).
 */
export async function demandeDeRelance(b: Base, titulaire: string, maintenant = new Date()): Promise<{ par: string; le: string } | null> {
  return valable(b, await ligneDeRelance(b, titulaire), maintenant);
}

type LigneRelance = { demande_par: string; demande_le: string };
const ligneDeRelance = (b: Base, titulaire: string) =>
  b.un<LigneRelance>("SELECT demande_par, demande_le FROM admin_clone_relance WHERE titulaire = ?", titulaire);

/** La demande d'une ligne lue, si elle vaut encore (voir demandeDeRelance). */
async function valable(b: Base, d: LigneRelance | undefined, maintenant: Date): Promise<{ par: string; le: string } | null> {
  if (!d || Date.parse(d.demande_le) < maintenant.getTime() - VALIDITE_DEMANDE_MS) return null;
  const u = await b.un<{ email: string; name: string | null; banned: unknown }>('SELECT email, name, banned FROM "user" WHERE id = ?', d.demande_par);
  if (!u || u.banned) return null;
  const acces = await accesDe(b, { id: d.demande_par, email: u.email, name: u.name ?? "" }, maintenant);
  if (!acces || !peut(acces, "clones.gerer")) return null;
  return { par: d.demande_par, le: d.demande_le };
}

/**
 * Le parrainage des clones vu de MEGGA (docs/parrainage.md) : les totaux et les 200 derniers parrainages, des identifiants
 * opaques seulement (lus avec vueAdmin, lib/parrainage.ts) ; refuser un parrainage encore inscrit ; suspendre ou rétablir le
 * code d'un titulaire. Chaque geste est noté au journal par sa route.
 */
export async function parrainagesClones(env: Env = process.env): Promise<unknown> {
  const v = await aLaPorte<unknown>("/interne/admin/parrainages", undefined, env);
  if (!v) throw new Refus(502, TCA.porteMuette);
  return v;
}

export async function refuserParrainageClone(filleul: string, env: Env = process.env): Promise<void> {
  if (!(await aLaPorte("/interne/admin/parrainages/refuser", { filleul }, env, TCA.parrainageDejaPaye))) throw new Refus(404, TCA.parrainageIntrouvable);
}

export async function codeParrainageClone(titulaire: string, suspendu: boolean, env: Env = process.env): Promise<void> {
  if (!(await aLaPorte("/interne/admin/parrainages/code", { titulaire, suspendu }, env))) throw new Refus(404, TCA.codeIntrouvable);
}

/** Couper un clone : une seule personne. Une demande de relance en cours ne vaut plus. */
export async function couperClone(b: Base, titulaire: string, env: Env = process.env): Promise<void> {
  if (!(await aLaPorte("/interne/admin/couper", { titulaire }, env))) throw new Refus(404, TCA.introuvable);
  await b.ecrire("DELETE FROM admin_clone_relance WHERE titulaire = ?", titulaire);
}

export type GesteRelance = "demander" | "confirmer";

/**
 * Relancer un clone coupé, à deux. « demander » : la première personne, s'il n'y a pas de demande en cours. « confirmer » :
 * une autre personne, s'il y en a une ; la demande est prise en une transaction (deux confirmations ne relancent qu'une
 * fois), puis la porte relance ; si la porte échoue, la demande est rendue. Un geste qui ne correspond plus à l'état (une
 * demande faite entre-temps, ou retirée) est refusé : 409.
 */
export async function relancerClone(b: Base, a: Acces, titulaire: string, geste: GesteRelance, env: Env = process.env, maintenant = new Date()): Promise<void> {
  const f = await ficheClone(titulaire, env);
  if (!f) throw new Refus(404, TCA.introuvable);
  if (!f.coupe) throw new Refus(409, TCA.pasCoupe);
  // La ligne est lue une seule fois : jugée sur cette lecture, et seule elle peut être effacée.
  const ligne = await ligneDeRelance(b, titulaire);
  const d = await valable(b, ligne, maintenant);
  if (geste === "demander") {
    if (d) throw new Refus(409, TCA.dejaDemandee);
    // La demande périmée lue (expirée, d'un membre retiré) laisse la place, elle seule ; deux demandes simultanées : la
    // première seule s'écrit, l'autre reçoit 409.
    if (ligne)
      await b.ecrire("DELETE FROM admin_clone_relance WHERE titulaire = ? AND demande_par = ? AND demande_le = ?", titulaire, ligne.demande_par, ligne.demande_le);
    const { changements } = await b.ecrire(
      "INSERT INTO admin_clone_relance (titulaire, demande_par, demande_le) VALUES (?, ?, ?) ON CONFLICT (titulaire) DO NOTHING",
      titulaire, a.utilisateur, maintenant.toISOString(),
    );
    if (changements !== 1) throw new Refus(409, TCA.dejaDemandee);
    return;
  }
  if (!d) throw new Refus(409, TCA.plusDeDemande);
  if (d.par === a.utilisateur) throw new Refus(409, TCA.secondePersonne);
  const pris = await b.transaction(async (tx) =>
    (await tx.ecrire("DELETE FROM admin_clone_relance WHERE titulaire = ? AND demande_par = ? AND demande_le = ?", titulaire, d.par, d.le)).changements === 1,
  );
  if (!pris) throw new Refus(409, TCA.plusDeDemande);
  try {
    if (!(await aLaPorte("/interne/admin/relancer", { titulaire }, env))) throw new Refus(404, TCA.introuvable);
  } catch (e) {
    await b.ecrire("INSERT INTO admin_clone_relance (titulaire, demande_par, demande_le) VALUES (?, ?, ?) ON CONFLICT (titulaire) DO NOTHING", titulaire, d.par, d.le);
    throw e;
  }
}
