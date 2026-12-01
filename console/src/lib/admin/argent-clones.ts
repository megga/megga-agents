import "server-only";
import { Refus } from "@/lib/agents";
import { prix, type Devise } from "@/lib/clone-paiement";
import type { Base } from "@/lib/donnees/base";
import type { Acces } from "./acces";
import { lireArgent, lireMontant, SEUIL_ACCORD, type ArgentClone, type Demande } from "./argent-clones-vue";
import { clonesBranches } from "./clones";
import { TAC } from "./textes-argent-clones";
import { TCA } from "./textes-clones";

// L'argent des clones dans la console de l'équipe (lot 3 de l'audit, 3.6 ; toile v282) : lire l'argent d'un titulaire,
// rembourser une facture, offrir des crédits, le lien de son portail. La porte du clone fait chaque geste chez Stripe et dans
// l'instance (routes /interne/admin/…, docs/clone-agent/26-paiement.md), à la clé d'administration ; la console décide qui peut
// le faire et garde ici les remboursements (admin_clone_remboursement) : leur motif, qui l'a fait, et, au-delà de 50, la
// demande qui attend l'accord de Thomas (Q2), qu'une autre personne, superadmin, accorde ou refuse.

type Env = Record<string, string | undefined>;

/** Les refus de la porte qui se disent à l'écran (409 et 400) ; le reste est une panne. */
const REFUS_PORTE: Record<string, string> = {
  "paiement fermé": TAC.paiementFerme,
  "facture non payée": TAC.factureNonPayee,
  "aucun abonnement": TAC.sansAbonnement,
};

/** Un appel à la porte : 404 rend null ; un refus connu, sa phrase ; « montant au-delà du payé », le reste dit ; sinon 502. */
async function aLaPorte<T>(chemin: string, corps?: unknown, env: Env = process.env, devise?: Devise): Promise<T | null> {
  if (!clonesBranches(env)) throw new Refus(503, TCA.porteAbsente);
  const r = await fetch(`${env.CLONE_URL!.replace(/\/+$/, "")}${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${env.CLONE_ADMIN_JETON}`, ...(corps === undefined ? {} : { "content-type": "application/json" }) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (r?.status === 404) return null;
  if (r && (r.status === 409 || r.status === 400)) {
    const c = (await r.json().catch(() => null)) as { erreur?: unknown; reste?: unknown } | null;
    const e = typeof c?.erreur === "string" ? c.erreur : "";
    if (e === "montant au-delà du payé" && typeof c?.reste === "number" && devise) throw new Refus(409, TAC.auDelaDuPaye(prix(c.reste, devise)));
    if (REFUS_PORTE[e]) throw new Refus(409, REFUS_PORTE[e]);
  }
  if (r?.status === 502) throw new Refus(502, TAC.paiementIndisponible);
  if (!r?.ok) throw new Refus(502, TCA.porteMuette);
  return (await r.json()) as T;
}

/** L'argent d'un titulaire, relu ; null s'il est introuvable. */
export async function argentClone(titulaire: string, env: Env = process.env): Promise<ArgentClone | null> {
  const v = await aLaPorte<unknown>(`/interne/admin/argent?id=${encodeURIComponent(titulaire)}`, undefined, env);
  return v ? lireArgent(v) : null;
}

/** La grille des clones (la source unique est clone/commun/offres.ts) : prix, crédits, essai, prix du crédit, paquets. */
export type Grille = {
  prix: Record<"plus" | "pro" | "ultra", { mois: number; an: number }>;
  credits: Record<"plus" | "pro" | "ultra", number>;
  essai: { jours: number; credits: number };
  prixCredit: Record<"plus" | "pro" | "ultra", number>;
  paquets: number[];
};

export async function grilleClones(env: Env = process.env): Promise<Grille> {
  const g = await aLaPorte<Grille>("/interne/admin/grille", undefined, env);
  if (!g) throw new Refus(502, TCA.porteMuette);
  return g;
}

/** Une clé de geste donnée par la fenêtre de la console (une par fenêtre) : un double clic retombe sur le même geste. */
export function lireCle(v: unknown): string | null {
  return typeof v === "string" && /^[\w-]{16,80}$/.test(v) ? v : null;
}

export async function creerTableRemboursements(b: Base): Promise<void> {
  await b.executer(`CREATE TABLE IF NOT EXISTS admin_clone_remboursement (
    id TEXT PRIMARY KEY,
    titulaire TEXT NOT NULL,
    facture TEXT NOT NULL,
    montant INTEGER NOT NULL,
    devise TEXT NOT NULL,
    motif TEXT NOT NULL,
    demande_par TEXT NOT NULL,
    demande_le TEXT NOT NULL,
    etat TEXT NOT NULL,
    accord_par TEXT,
    fait_le TEXT,
    avoir TEXT
  )`);
  await b.executer("CREATE INDEX IF NOT EXISTS admin_clone_remboursement_titulaire ON admin_clone_remboursement (titulaire)");
  await b.executer("CREATE INDEX IF NOT EXISTS admin_clone_remboursement_le ON admin_clone_remboursement (demande_le)");
}

type Ligne = { id: string; titulaire: string; facture: string; montant: number; devise: string; motif: string; demande_par: string; demande_le: string; etat: string; accord_par: string | null; fait_le: string | null };

const enDemande = (l: Ligne): Demande => ({ id: l.id, facture: l.facture, montant: Number(l.montant), devise: l.devise === "chf" ? "chf" : "eur", motif: l.motif, par: l.demande_par });

/** Les demandes d'un titulaire qui attendent l'accord de Thomas. */
export async function demandesEnAttente(b: Base, titulaire: string): Promise<Demande[]> {
  return (await b.tous<Ligne>("SELECT * FROM admin_clone_remboursement WHERE titulaire = ? AND etat = 'attente' ORDER BY demande_le", titulaire)).map(enDemande);
}

export type Remboursement = { id: string; titulaire: string; montant: number; devise: Devise; motif: string; etat: "fait" | "attente"; par: string; accord: string | null; le: string };

/** Les remboursements faits depuis `depuis` (ISO), et les demandes qui attendent encore, les plus récents d'abord. */
export async function remboursementsDepuis(b: Base, depuis: string): Promise<Remboursement[]> {
  const l = await b.tous<Ligne>(
    "SELECT * FROM admin_clone_remboursement WHERE (etat = 'fait' AND fait_le >= ?) OR etat = 'attente' ORDER BY COALESCE(fait_le, demande_le) DESC LIMIT 200",
    depuis,
  );
  return l.map((x) => ({
    id: x.id,
    titulaire: x.titulaire,
    montant: Number(x.montant),
    devise: x.devise === "chf" ? "chf" : "eur",
    motif: x.motif,
    etat: x.etat === "fait" ? "fait" : "attente",
    par: x.demande_par,
    accord: x.accord_par,
    le: x.fait_le ?? x.demande_le,
  }));
}

/**
 * Rembourser une facture (toile, la fenêtre Rembourser) : jusqu'à 50, tout de suite (un avoir de Stripe, par la porte, une fois
 * par clé) ; au-delà, une demande qui attend l'accord de Thomas. La facture est d'abord relue chez la porte : elle doit être
 * payée et le montant tenir dans ce qui reste payé ; une seule demande en attente par facture. Rend ce qui a été fait.
 */
export async function rembourserClone(
  b: Base,
  a: Acces,
  titulaire: string,
  c: { facture: unknown; montant: unknown; motif: string; cle: string },
  env: Env = process.env,
  maintenant = new Date(),
): Promise<{ fait: boolean; montant: number; devise: Devise }> {
  const facture = typeof c.facture === "string" && /^in_\w{1,200}$/.test(c.facture) ? c.facture : null;
  if (!facture) throw new Refus(404, TAC.factureIntrouvable);
  const montant = lireMontant(c.montant);
  if (!montant) throw new Refus(400, TAC.montantInvalide);
  // Une demande déjà notée sous cette clé (un double clic, une réponse perdue) : rien de plus.
  const deja = await b.un<Ligne>("SELECT * FROM admin_clone_remboursement WHERE id = ?", c.cle);
  if (deja) {
    if (deja.titulaire !== titulaire || deja.facture !== facture) throw new Refus(409, TAC.demandeIntrouvable);
    return { fait: deja.etat === "fait", montant: Number(deja.montant), devise: deja.devise === "chf" ? "chf" : "eur" };
  }
  const argent = await argentClone(titulaire, env);
  if (!argent) throw new Refus(404, TCA.introuvable);
  if (argent.factures === null) throw new Refus(502, TAC.paiementIndisponible);
  const f = argent.factures.find((x) => x.id === facture);
  if (!f) throw new Refus(404, TAC.factureIntrouvable);
  if (f.etat !== "payee") throw new Refus(409, TAC.factureNonPayee);
  const reste = f.montant - f.rembourse;
  if (montant > reste) throw new Refus(409, TAC.auDelaDuPaye(prix(Math.max(0, reste), f.devise)));
  if (montant > SEUIL_ACCORD) {
    if (await b.un("SELECT 1 AS n FROM admin_clone_remboursement WHERE facture = ? AND etat = 'attente'", facture)) throw new Refus(409, TAC.demandeDejaEnAttente);
    await b.ecrire(
      "INSERT INTO admin_clone_remboursement (id, titulaire, facture, montant, devise, motif, demande_par, demande_le, etat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'attente') ON CONFLICT (id) DO NOTHING",
      c.cle, titulaire, facture, montant, f.devise, c.motif, a.utilisateur, maintenant.toISOString(),
    );
    return { fait: false, montant, devise: f.devise };
  }
  const r = await aLaPorte<{ avoir: string }>("/interne/admin/rembourser", { titulaire, facture, montant, motif: c.motif, cle: c.cle }, env, f.devise);
  if (!r) throw new Refus(404, TAC.factureIntrouvable);
  await b.ecrire(
    "INSERT INTO admin_clone_remboursement (id, titulaire, facture, montant, devise, motif, demande_par, demande_le, etat, fait_le, avoir) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'fait', ?, ?) ON CONFLICT (id) DO NOTHING",
    c.cle, titulaire, facture, montant, f.devise, c.motif, a.utilisateur, maintenant.toISOString(), maintenant.toISOString(), r.avoir,
  );
  return { fait: true, montant, devise: f.devise };
}

/**
 * L'accord ou le refus d'une demande au-delà de 50 : un superadmin, autre que celui qui l'a demandée, l'accorde ; un superadmin,
 * ou la personne qui l'a demandée, la refuse. La demande est prise d'abord (deux accords ne remboursent qu'une fois), puis la
 * porte rembourse avec la clé de la demande ; si elle échoue, la demande est rendue.
 */
export async function deciderRemboursement(b: Base, a: Acces, titulaire: string, demande: string, geste: "accorder" | "refuser", env: Env = process.env, maintenant = new Date()): Promise<void> {
  const d = await b.un<Ligne>("SELECT * FROM admin_clone_remboursement WHERE id = ? AND titulaire = ? AND etat = 'attente'", demande, titulaire);
  if (!d) throw new Refus(409, TAC.demandeIntrouvable);
  if (geste === "refuser") {
    if (!a.superadmin && d.demande_par !== a.utilisateur) throw new Refus(403, TAC.accordReserve);
    const { changements } = await b.ecrire("UPDATE admin_clone_remboursement SET etat = 'refuse', accord_par = ?, fait_le = ? WHERE id = ? AND etat = 'attente'", a.utilisateur, maintenant.toISOString(), d.id);
    if (changements !== 1) throw new Refus(409, TAC.demandeIntrouvable);
    return;
  }
  if (!a.superadmin) throw new Refus(403, TAC.accordReserve);
  if (d.demande_par === a.utilisateur) throw new Refus(409, TAC.autrePersonne);
  const { changements } = await b.ecrire("UPDATE admin_clone_remboursement SET etat = 'en_cours', accord_par = ? WHERE id = ? AND etat = 'attente'", a.utilisateur, d.id);
  if (changements !== 1) throw new Refus(409, TAC.demandeIntrouvable);
  const devise = d.devise === "chf" ? "chf" : "eur";
  try {
    const r = await aLaPorte<{ avoir: string }>("/interne/admin/rembourser", { titulaire, facture: d.facture, montant: Number(d.montant), motif: d.motif, cle: d.id }, env, devise);
    if (!r) throw new Refus(404, TAC.factureIntrouvable);
    await b.ecrire("UPDATE admin_clone_remboursement SET etat = 'fait', fait_le = ?, avoir = ? WHERE id = ?", maintenant.toISOString(), r.avoir, d.id);
  } catch (e) {
    await b.ecrire("UPDATE admin_clone_remboursement SET etat = 'attente', accord_par = NULL WHERE id = ? AND etat = 'en_cours'", d.id);
    throw e;
  }
}

/** Offrir 50, 100 ou 500 crédits (le geste commercial), une fois par clé. Rend le nombre offert. */
export async function offrirCreditsClone(titulaire: string, credits: unknown, cle: string, env: Env = process.env): Promise<number> {
  if (credits !== 50 && credits !== 100 && credits !== 500) throw new Refus(400, TAC.creditsInvalides);
  if (!(await aLaPorte("/interne/admin/credits", { titulaire, credits, cle }, env))) throw new Refus(404, TCA.introuvable);
  return credits;
}

/** Le lien du portail de Stripe du titulaire, à lui envoyer. */
export async function portailClone(titulaire: string, env: Env = process.env): Promise<string> {
  const r = await aLaPorte<{ url?: unknown }>("/interne/admin/portail", { titulaire }, env);
  if (!r) throw new Refus(404, TCA.introuvable);
  if (typeof r.url !== "string" || !/^https:\/\/billing\.stripe\.com\//.test(r.url)) throw new Refus(502, TAC.paiementIndisponible);
  return r.url;
}

/** Le nom d'un titulaire pour l'écran : celui de son compte, sinon son identifiant. */
export async function nomDuTitulaire(b: Base, titulaire: string): Promise<string> {
  const u = await b.un<{ name: string | null }>('SELECT u.name AS name FROM clone_compte c JOIN "user" u ON u.id = c.utilisateur WHERE c.titulaire = ?', titulaire);
  return u?.name?.trim() || titulaire;
}

/** Les noms de plusieurs titulaires et membres, d'une seule lecture chacun. */
export async function noms(b: Base, titulaires: string[], membres: string[]): Promise<{ titulaires: Map<string, string>; membres: Map<string, string> }> {
  const t = new Map<string, string>();
  for (const id of new Set(titulaires)) t.set(id, await nomDuTitulaire(b, id));
  const m = new Map<string, string>();
  for (const id of new Set(membres)) {
    const u = await b.un<{ name: string | null; email: string }>('SELECT name, email FROM "user" WHERE id = ?', id);
    m.set(id, u?.name?.trim() || u?.email || id);
  }
  return { titulaires: t, membres: m };
}

export { prix };
