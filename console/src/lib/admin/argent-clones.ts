import "server-only";
import { Refus } from "@/lib/agents";
import { prix, type Devise } from "@/lib/clone-paiement";
import type { Base } from "@/lib/donnees/base";
import { peut, peutReglerForfaits, type Acces } from "./acces";
import { lireArgent, lireMontant, SEUIL_ACCORD, type ArgentClone, type Demande } from "./argent-clones-vue";
import { clonesBranches } from "./clones";
import { TAC } from "./textes-argent-clones";
import { TCA } from "./textes-clones";

// L'argent des clones dans la console de l'équipe (lot 3 de l'audit, 3.6 ; toile v282) : lire l'argent d'un titulaire,
// rembourser une facture, offrir des crédits, ouvrir son portail. La porte du clone fait chaque geste chez Stripe et dans
// l'instance (routes /interne/admin/…, docs/clone-agent/26-paiement.md), à la clé d'administration ; la console décide qui peut
// le faire et garde ici chaque remboursement (admin_clone_remboursement), sous la clé qu'elle donne à la porte :
//  - attente : au-delà de 50 sur la facture (Q2), la demande attend l'accord d'un superadmin autre que celui qui l'a faite ;
//  - en_cours : écrit avant d'appeler la porte ; une réponse perdue le laisse là, et le geste se reprend avec la même clé (la
//    porte rend alors l'avoir déjà fait, jamais un second) ; un refus net de la porte le retire (ou rend l'attente) ;
//  - fait, refuse ; clos : une ligne en cours qu'un superadmin ferme, après avoir regardé chez Stripe.
// Une facture n'a qu'une ligne ouverte (attente ou en_cours) à la fois : un index unique le garantit.

type Env = Record<string, string | undefined>;

/** Les gestes de l'argent d'un titulaire : tarifs.regler sur un périmètre complet (comme le catalogue), pour qui voit les clones. */
export const peutGererArgent = (a: Acces) => peutReglerForfaits(a) && peut(a, "clones.voir");

export function exigerArgent(a: Acces): void {
  if (!peutGererArgent(a)) throw new Refus(403, TAC.sansDroit);
}

/** Les refus de la porte qui se disent à l'écran (409 et 400) ; le reste est une panne. */
const REFUS_PORTE: Record<string, string> = {
  "paiement fermé": TAC.paiementFerme,
  "facture non payée": TAC.factureNonPayee,
  "facture introuvable": TAC.factureIntrouvable,
  "aucun abonnement": TAC.sansAbonnement,
  "remboursement refusé par Stripe": TAC.refuseParStripe,
};

/** Un refus de la porte, avec sa raison telle qu'elle l'écrit. */
class RefusPorte extends Refus {
  readonly raison: string;
  constructor(statut: number, message: string, raison: string) {
    super(statut, message);
    this.raison = raison;
  }
}

/**
 * Les refus que la porte rend après avoir cherché l'avoir déjà fait sous la clé : rien n'a été rendu sous cette clé. Les autres
 * (titulaire ou facture introuvable, paiement fermé) viennent avant cette recherche : sur une reprise, l'avoir peut exister.
 */
const APRES_LA_CLE = new Set(["facture non payée", "montant au-delà du payé", "remboursement refusé par Stripe"]);

/**
 * Un refus net de la porte : rien n'a été fait. Au premier essai d'une clé, tout refus de la porte l'est (aucun avoir ne peut
 * encore porter cette clé) ; sur une reprise, seulement ceux qu'elle rend après sa recherche par la clé. Le reste (502, 503,
 * porte muette) laisse l'issue inconnue.
 */
const net = (e: unknown, reprise: boolean) =>
  reprise ? e instanceof RefusPorte && APRES_LA_CLE.has(e.raison) : e instanceof Refus && [400, 404, 409].includes(e.statut);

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
    if (e === "montant au-delà du payé" && typeof c?.reste === "number" && devise) throw new RefusPorte(409, TAC.auDelaDuPaye(prix(c.reste, devise)), e);
    if (REFUS_PORTE[e]) throw new RefusPorte(409, REFUS_PORTE[e], e);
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

const OFFRES_GRILLE = ["plus", "pro", "ultra"] as const;
const entierPositif = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** La grille relue : mal formée, elle ne s'affiche pas (502), jamais une page en erreur. */
export async function grilleClones(env: Env = process.env): Promise<Grille> {
  const g = (await aLaPorte<Record<string, unknown>>("/interne/admin/grille", undefined, env)) ?? {};
  const o = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
  const bonne =
    OFFRES_GRILLE.every((x) => entierPositif(o(o(g.prix)[x]).mois) && entierPositif(o(o(g.prix)[x]).an) && entierPositif(o(g.credits)[x]) && entierPositif(o(g.prixCredit)[x])) &&
    entierPositif(o(g.essai).jours) && entierPositif(o(g.essai).credits) && Array.isArray(g.paquets) && g.paquets.every(entierPositif);
  if (!bonne) throw new Refus(502, TCA.porteMuette);
  return g as unknown as Grille;
}

/** Une clé de geste donnée par la fenêtre de la console : la même tant que le geste n'a ni réussi ni été refusé net. */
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
  // Une seule ligne ouverte par facture : deux demandes au même instant, l'une passe, l'autre est refusée.
  await b.executer("CREATE UNIQUE INDEX IF NOT EXISTS admin_clone_remboursement_ouverte ON admin_clone_remboursement (facture) WHERE etat IN ('attente', 'en_cours')");
}

type Ligne = { id: string; titulaire: string; facture: string; montant: number; devise: string; motif: string; demande_par: string; demande_le: string; etat: string; accord_par: string | null; fait_le: string | null };

const devise = (d: string): Devise => (d === "chf" || d === "usd" ? d : "eur");
const enDemande = (l: Ligne): Demande => ({
  id: l.id,
  facture: l.facture,
  montant: Number(l.montant),
  devise: devise(l.devise),
  motif: l.motif,
  par: l.demande_par,
  etat: l.etat === "en_cours" ? "en_cours" : "attente",
  accord: l.accord_par,
  le: Date.parse(l.demande_le) || 0,
});

/** Les remboursements ouverts d'un titulaire : en attente de l'accord, ou en cours (une réponse perdue, à reprendre). */
export async function demandesOuvertes(b: Base, titulaire: string): Promise<Demande[]> {
  return (await b.tous<Ligne>("SELECT * FROM admin_clone_remboursement WHERE titulaire = ? AND etat IN ('attente', 'en_cours') ORDER BY demande_le", titulaire)).map(enDemande);
}

export type Remboursement = { id: string; titulaire: string; facture: string; montant: number; devise: Devise; motif: string; etat: "fait" | "attente" | "en_cours"; par: string; accord: string | null; le: string };

/** Les remboursements faits depuis `depuis` (ISO), et ceux encore ouverts, les plus récents d'abord. */
export async function remboursementsDepuis(b: Base, depuis: string): Promise<Remboursement[]> {
  const l = await b.tous<Ligne>(
    "SELECT * FROM admin_clone_remboursement WHERE (etat = 'fait' AND fait_le >= ?) OR etat IN ('attente', 'en_cours') ORDER BY COALESCE(fait_le, demande_le) DESC LIMIT 200",
    depuis,
  );
  return l.map((x) => ({
    id: x.id,
    titulaire: x.titulaire,
    facture: x.facture,
    montant: Number(x.montant),
    devise: devise(x.devise),
    motif: x.motif,
    etat: x.etat === "fait" ? "fait" : x.etat === "en_cours" ? "en_cours" : "attente",
    par: x.demande_par,
    accord: x.accord_par,
    le: x.fait_le ?? x.demande_le,
  }));
}

/** Un refus net de la porte sur une ligne en cours : une demande accordée revient en attente, une ligne sans accord part. */
const annulerLigne = (b: Base, l: Ligne) => () =>
  l.accord_par
    ? b.ecrire("UPDATE admin_clone_remboursement SET etat = 'attente', accord_par = NULL WHERE id = ? AND etat = 'en_cours'", l.id)
    : b.ecrire("DELETE FROM admin_clone_remboursement WHERE id = ? AND etat = 'en_cours'", l.id);

/**
 * Faire le remboursement d'une ligne en_cours par la porte, avec la clé de la ligne : fait, avec l'avoir et le montant que la
 * porte rend. Un refus net de la porte (rien n'a été fait, voir `net`) appelle `annuler` ; une issue inconnue laisse la ligne
 * en_cours. reprise : la ligne était déjà en cours (un essai d'avant a pu faire l'avoir).
 */
async function executer(b: Base, l: Ligne, env: Env, maintenant: Date, annuler: () => Promise<unknown>, reprise: boolean): Promise<void> {
  try {
    const r = await aLaPorte<{ avoir?: unknown; montant?: unknown }>(
      "/interne/admin/rembourser",
      { titulaire: l.titulaire, facture: l.facture, montant: Number(l.montant), motif: l.motif, cle: l.id },
      env,
      devise(l.devise),
    );
    if (!r) throw new Refus(404, TAC.factureIntrouvable);
    const montant = typeof r.montant === "number" ? r.montant : Number(l.montant);
    const fait = [maintenant.toISOString(), String(r.avoir ?? ""), montant, l.id] as const;
    const { changements } = await b.ecrire("UPDATE admin_clone_remboursement SET etat = 'fait', fait_le = ?, avoir = ?, montant = ? WHERE id = ? AND etat = 'en_cours'", ...fait);
    // Close pendant que la porte remboursait : l'argent est parti, la ligne le dit.
    if (!changements) await b.ecrire("UPDATE admin_clone_remboursement SET etat = 'fait', fait_le = ?, avoir = ?, montant = ? WHERE id = ? AND etat = 'clos'", ...fait);
  } catch (e) {
    if (net(e, reprise)) await annuler();
    // Une reprise refusée avant la recherche par la clé : la ligne reste en cours ; la fenêtre garde sa clé (pas un 4xx).
    else if (reprise && e instanceof Refus && e.statut < 500) throw new Refus(503, e.message);
    throw e;
  }
}

/**
 * Rembourser une facture (toile, la fenêtre Rembourser). Ce qui a déjà été rendu sur la facture plus ce montant : jusqu'à 50,
 * tout de suite ; au-delà, une demande qui attend l'accord de Thomas (le seuil vaut pour la facture, pas pour chaque geste).
 * La même clé rejouée (un double clic, une réponse perdue) reprend la même ligne, jamais une seconde ; avec un autre montant,
 * elle est refusée. Rend ce qui a été fait.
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
  const deja = await b.un<Ligne>("SELECT * FROM admin_clone_remboursement WHERE id = ?", c.cle);
  if (deja) {
    if (deja.titulaire !== titulaire || deja.facture !== facture || Number(deja.montant) !== montant) throw new Refus(409, TAC.montantChange);
    if (deja.etat === "refuse" || deja.etat === "clos") throw new Refus(409, TAC.demandeIntrouvable);
    // Une reprise : la porte rend l'avoir déjà fait sous cette clé, ou le fait.
    if (deja.etat === "en_cours") await executer(b, deja, env, maintenant, annulerLigne(b, deja), true);
    return { fait: deja.etat !== "attente", montant, devise: devise(deja.devise) };
  }
  const argent = await argentClone(titulaire, env);
  if (!argent) throw new Refus(404, TCA.introuvable);
  if (argent.factures === null) throw new Refus(502, TAC.paiementIndisponible);
  const f = argent.factures.find((x) => x.id === facture);
  if (!f) throw new Refus(404, TAC.factureIntrouvable);
  if (f.etat !== "payee") throw new Refus(409, TAC.factureNonPayee);
  const reste = f.montant - f.rembourse;
  if (montant > reste) throw new Refus(409, TAC.auDelaDuPaye(prix(Math.max(0, reste), f.devise)));
  const demande = f.rembourse + montant > SEUIL_ACCORD;
  const { changements } = await b.ecrire(
    "INSERT INTO admin_clone_remboursement (id, titulaire, facture, montant, devise, motif, demande_par, demande_le, etat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
    c.cle, titulaire, facture, montant, f.devise, c.motif, a.utilisateur, maintenant.toISOString(), demande ? "attente" : "en_cours",
  );
  if (changements !== 1) {
    // La même clé écrite à l'instant par un double envoi : celui-là s'en occupe ; sinon, une autre ligne ouverte sur la facture.
    const meme = await b.un<Ligne>("SELECT * FROM admin_clone_remboursement WHERE id = ?", c.cle);
    // Encore en cours chez l'autre envoi : l'issue n'est pas connue ici (la fenêtre garde sa clé).
    if (meme?.etat === "en_cours") throw new Refus(503, TAC.paiementIndisponible);
    if (meme) return { fait: meme.etat === "fait", montant, devise: f.devise };
    throw new Refus(409, TAC.demandeDejaEnAttente);
  }
  if (demande) return { fait: false, montant, devise: f.devise };
  const l = (await b.un<Ligne>("SELECT * FROM admin_clone_remboursement WHERE id = ?", c.cle))!;
  await executer(b, l, env, maintenant, annulerLigne(b, l), false);
  return { fait: true, montant, devise: f.devise };
}

/**
 * Une ligne ouverte : « accorder » une demande en attente (un superadmin autre que celui qui l'a demandée) ; « reprendre » une
 * ligne en cours dont la réponse s'est perdue (la même règle si elle a eu besoin d'un accord, sinon qui peut rembourser) ;
 * « refuser » une demande en attente (un superadmin, ou la personne qui l'a demandée). La ligne est prise d'abord (deux
 * accords ne remboursent qu'une fois) ; un refus net de la porte rend l'attente, une issue inconnue laisse la ligne en cours.
 */
export async function deciderRemboursement(b: Base, a: Acces, titulaire: string, id: string, geste: "accorder" | "reprendre" | "refuser" | "clore", env: Env = process.env, maintenant = new Date()): Promise<void> {
  const d = await b.un<Ligne>("SELECT * FROM admin_clone_remboursement WHERE id = ? AND titulaire = ?", id, titulaire);
  if (!d || (geste === "reprendre" || geste === "clore" ? d.etat !== "en_cours" : d.etat !== "attente")) throw new Refus(409, TAC.demandeIntrouvable);
  // Une ligne en cours qui ne se reprendra plus (le titulaire effacé, la facture disparue) : un superadmin la clôt, après avoir
  // regardé chez Stripe ; la facture peut de nouveau être remboursée.
  if (geste === "clore") {
    if (!a.superadmin) throw new Refus(403, TAC.accordReserve);
    const { changements } = await b.ecrire("UPDATE admin_clone_remboursement SET etat = 'clos', accord_par = COALESCE(accord_par, ?), fait_le = ? WHERE id = ? AND etat = 'en_cours'", a.utilisateur, maintenant.toISOString(), d.id);
    if (changements !== 1) throw new Refus(409, TAC.demandeIntrouvable);
    return;
  }
  const accordNecessaire = geste === "accorder" || d.accord_par !== null;
  if (geste === "refuser") {
    if (!a.superadmin && d.demande_par !== a.utilisateur) throw new Refus(403, TAC.accordReserve);
    const { changements } = await b.ecrire("UPDATE admin_clone_remboursement SET etat = 'refuse', accord_par = ?, fait_le = ? WHERE id = ? AND etat = 'attente'", a.utilisateur, maintenant.toISOString(), d.id);
    if (changements !== 1) throw new Refus(409, TAC.demandeIntrouvable);
    return;
  }
  if (accordNecessaire) {
    if (!a.superadmin) throw new Refus(403, TAC.accordReserve);
    if (d.demande_par === a.utilisateur) throw new Refus(409, TAC.autrePersonne);
  }
  if (geste === "accorder") {
    const { changements } = await b.ecrire("UPDATE admin_clone_remboursement SET etat = 'en_cours', accord_par = ? WHERE id = ? AND etat = 'attente'", a.utilisateur, d.id);
    if (changements !== 1) throw new Refus(409, TAC.demandeIntrouvable);
  }
  const l = (await b.un<Ligne>("SELECT * FROM admin_clone_remboursement WHERE id = ?", d.id))!;
  // Un accord est le premier essai de sa clé ; une reprise, non.
  await executer(b, l, env, maintenant, annulerLigne(b, l), geste === "reprendre");
}

/** Offrir 50, 100 ou 500 crédits (le geste commercial), une fois par clé. Rend le nombre offert. */
export async function offrirCreditsClone(titulaire: string, credits: unknown, cle: string, env: Env = process.env): Promise<number> {
  if (credits !== 50 && credits !== 100 && credits !== 500) throw new Refus(400, TAC.creditsInvalides);
  if (!(await aLaPorte("/interne/admin/credits", { titulaire, credits, cle }, env))) throw new Refus(404, TCA.introuvable);
  return credits;
}

/** Une session du portail de Stripe du titulaire, que le membre ouvre tout de suite (elle est courte : elle ne s'envoie pas). */
export async function portailClone(titulaire: string, env: Env = process.env): Promise<string> {
  const r = await aLaPorte<{ url?: unknown }>("/interne/admin/portail", { titulaire }, env);
  if (!r) throw new Refus(404, TCA.introuvable);
  if (typeof r.url !== "string" || !/^https:\/\/billing\.stripe\.com\//.test(r.url)) throw new Refus(502, TAC.paiementIndisponible);
  return r.url;
}

/** Les noms des membres de l'équipe (qui a remboursé, qui a accordé), d'une lecture chacun. Un titulaire garde son identifiant. */
export async function nomsDesMembres(b: Base, membres: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  for (const id of new Set(membres)) {
    const u = await b.un<{ name: string | null; email: string }>('SELECT name, email FROM "user" WHERE id = ?', id);
    m.set(id, u?.name?.trim() || u?.email || id);
  }
  return m;
}
