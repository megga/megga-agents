// L'argent d'un titulaire tel que la console de l'équipe le montre (lot 3 de l'audit, 3.6 ; toile v282, C-Clients, onglet
// Argent) : ce que la porte rend (GET /interne/admin/argent, docs/clone-agent/26-paiement.md), relu champ par champ, puis mis
// en mots. Rien ici ne parle à la porte ni à la base : le serveur et les essais s'en servent.

import { prix, type Devise, type EtatAbonnement, type Offre, type Rythme } from "@/lib/clone-paiement";
import { TAC } from "./textes-argent-clones";

export type Jauge = { inclus: number; recharges: number; offerts: number; achetes: number; usage: number; utilises: number; reste: number };
export type Avoir = { id: string; montant: number; le: number; motif: string | null };
export type FactureClone = {
  id: string;
  /** En centimes : payé, ou dû pour une facture refusée. */
  montant: number;
  devise: Devise;
  etat: "payee" | "refusee";
  le: number;
  credits: number | null;
  rembourse: number;
  avoirs: Avoir[];
};
export type AbonnementClone = {
  etat: EtatAbonnement;
  offre: Offre | null;
  rythme: Rythme | null;
  devise: Devise | null;
  fin: number | null;
  finEssai: number | null;
  arret: number | null;
  impayeLe: number | null;
  credits: Jauge;
};
export type ArgentClone = {
  titulaire: string;
  pays: string;
  paiement: "coupe" | "test" | "reel";
  /** Un client de Stripe dans le mode du titulaire : le portail existe. */
  stripe: boolean;
  abonnement: AbonnementClone;
  /** null : Stripe ne répond pas. */
  factures: FactureClone[] | null;
};

/**
 * Un remboursement ouvert (table admin_clone_remboursement) : au-delà de 50, en attente de l'accord ; ou en cours, dont la
 * réponse de la porte s'est perdue (à reprendre avec la même clé). accord : qui l'a accordé, s'il en a eu besoin.
 */
export type Demande = { id: string; facture: string; montant: number; devise: Devise; motif: string; par: string; etat: "attente" | "en_cours"; accord: string | null; le: number };

/** Le seuil de l'accord de Thomas (Q2) : au-delà de 50, dans la devise de la facture, en centimes. */
export const SEUIL_ACCORD = 5_000;

const OFFRES = new Set(["plus", "pro", "ultra"]);
const ETATS = new Set(["ancien", "sans", "essai", "actif", "impaye", "pause", "offert"]);
const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const entier = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
const instant = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const devise = (v: unknown): Devise | null => (v === "chf" || v === "eur" || v === "usd" ? v : null);
const texte = (v: unknown, max = 200) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

function lireFacture(v: unknown): FactureClone | null {
  const f = objet(v);
  const d = devise(f.devise);
  if (typeof f.id !== "string" || !/^in_\w{1,200}$/.test(f.id) || !d || (f.etat !== "payee" && f.etat !== "refusee")) return null;
  const credits = entier(f.credits);
  return {
    id: f.id,
    montant: entier(f.montant),
    devise: d,
    etat: f.etat,
    le: instant(f.le) ?? 0,
    credits: credits > 0 ? credits : null,
    rembourse: entier(f.rembourse),
    avoirs: (Array.isArray(f.avoirs) ? f.avoirs : []).map(objet).map((a) => ({ id: String(a.id ?? ""), montant: entier(a.montant), le: instant(a.le) ?? 0, motif: texte(a.motif) })),
  };
}

/** La réponse de la porte, relue : un champ absent ou faux prend sa valeur la plus sûre. */
export function lireArgent(v: unknown): ArgentClone {
  const a = objet(v);
  const ab = objet(a.abonnement);
  const j = objet(ab.credits);
  const paiement = a.paiement === "test" || a.paiement === "reel" ? a.paiement : "coupe";
  return {
    titulaire: String(a.titulaire ?? ""),
    pays: String(a.pays ?? ""),
    paiement,
    stripe: a.stripe === true,
    abonnement: {
      etat: ETATS.has(String(ab.etat)) ? (ab.etat as EtatAbonnement) : "ancien",
      offre: OFFRES.has(String(ab.offre)) ? (ab.offre as Offre) : null,
      rythme: ab.rythme === "mois" || ab.rythme === "an" ? ab.rythme : null,
      devise: devise(ab.devise),
      fin: instant(ab.fin),
      finEssai: instant(ab.finEssai),
      arret: instant(ab.arret),
      impayeLe: instant(ab.impayeLe),
      credits: { inclus: entier(j.inclus), recharges: entier(j.recharges), offerts: entier(j.offerts), achetes: entier(j.achetes), usage: entier(j.usage), utilises: entier(j.utilises), reste: entier(j.reste) },
    },
    factures: a.factures === null ? null : (Array.isArray(a.factures) ? a.factures : []).map(lireFacture).filter((f): f is FactureClone => !!f),
  };
}

const ZURICH = new Intl.DateTimeFormat("fr-CH", { timeZone: "Europe/Zurich", day: "2-digit", month: "2-digit", year: "numeric" });
/** Une date de la toile : « 24.11 » dans l'année en cours, « 24.11.2027 » sinon (à Zurich). */
export function date(t: number, maintenant = Date.now()): string {
  const [x, y] = [ZURICH.format(new Date(t)), ZURICH.format(new Date(maintenant))];
  return x.slice(-4) === y.slice(-4) ? x.slice(0, 5) : x;
}

/** Un nombre à la française, l'espace fine insécable pour les milliers, comme les prix (« 2 000 », « 1 990 CHF »). */
export const nombre = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, "\u202F");
const minuscule = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Les crédits du mois (ceux de l'offre et les recharges) et ce qui reste des crédits en plus (offerts, achetés, usage). */
export function credits(j: Jauge): { utilises: number; total: number; limite: boolean; part: number; enPlus: number } {
  const total = j.inclus + j.recharges;
  const utilises = Math.min(j.utilises, total);
  const enPlus = Math.max(0, j.offerts + j.achetes + j.usage - Math.max(0, j.utilises - total));
  return { utilises, total, limite: total > 0 && utilises / total >= 0.9, part: total > 0 ? Math.min(100, Math.round((utilises / total) * 100)) : 0, enPlus };
}

/** Le nom et l'état de l'abonnement (toile : « Plus, au mois », « Renouvellement le 24.12 »). souci : en rouge. */
export function abonnement(ab: AbonnementClone, maintenant = Date.now()): { nom: string; sous: string | null; souci: boolean } {
  const offre = ab.offre ? TAC.offres[ab.offre] : "";
  const d = (t: number | null) => (t ? date(t, maintenant) : "");
  if (ab.etat === "offert" && offre) return { nom: offre, sous: TAC.accesOffert, souci: false };
  if (!offre || (ab.etat !== "essai" && ab.etat !== "actif" && ab.etat !== "impaye" && ab.etat !== "pause")) return { nom: TAC.aucunAbonnement, sous: null, souci: false };
  if (ab.etat === "essai") return { nom: TAC.essaiDe(offre), sous: ab.finEssai ? TAC.finEssaiLe(d(ab.finEssai)) : null, souci: false };
  const nom = ab.rythme === "an" ? TAC.aLAnnee(offre) : TAC.auMois(offre);
  if (ab.etat === "impaye" || ab.etat === "pause") {
    // Le clone continue 14 jours après le refus, puis se met en pause (docs/clone-agent/26) ; déjà en pause avant ces 14 jours
    // (un abonnement jamais payé, la fin d'un essai refusée), la pause date du refus.
    const pause = ab.impayeLe ? (ab.etat === "pause" && ab.impayeLe + 14 * 86_400_000 > maintenant ? ab.impayeLe : ab.impayeLe + 14 * 86_400_000) : 0;
    return { nom, sous: ab.impayeLe ? TAC.paiementRefuseLe(d(ab.impayeLe), d(pause)) : null, souci: true };
  }
  if (ab.arret) return { nom, sous: TAC.resilie(d(ab.arret)), souci: false };
  return { nom, sous: ab.fin ? TAC.renouvellementLe(d(ab.fin)) : null, souci: false };
}

export type LigneFacture = {
  id: string;
  /** Ce qui a déjà été rendu, en centimes : le seuil de l'accord vaut pour la facture. */
  rembourse: number;
  date: string;
  montant: string;
  sous: string;
  classe: "souci" | "ecart" | "";
  url: string | null;
  /** Ce qui reste à rendre, en centimes ; 0 : rien. */
  reste: number;
  devise: Devise;
  demande: Demande | null;
};

/**
 * Une facture en mots (toile) : « Payée le 24.11 », « Payée le 26.11, 500 crédits », « Remboursée le 24.11, double
 * prélèvement », « Remboursé 5 CHF, erreur de notre part », « Refusée le 25.11 », ou la demande qui attend Thomas.
 */
/**
 * « Voir la facture » : sa page dans le tableau de bord de Stripe, qui demande la connexion de l'équipe (jamais la page
 * publique du titulaire, qui montre son adresse à qui tient le lien).
 */
export const factureStripe = (id: string, paiement: ArgentClone["paiement"]) =>
  paiement === "coupe" ? null : `https://dashboard.stripe.com/${paiement === "test" ? "test/" : ""}invoices/${encodeURIComponent(id)}`;

export function ligneFacture(f: FactureClone, demande: Demande | null, paiement: ArgentClone["paiement"], maintenant = Date.now()): LigneFacture {
  const somme = (c: number) => prix(c, f.devise);
  const reste = f.etat === "payee" ? Math.max(0, f.montant - f.rembourse) : 0;
  const dernier = f.avoirs.at(-1);
  const motif = dernier?.motif ? minuscule(dernier.motif) : null;
  let sous: string;
  if (demande) sous = demande.etat === "en_cours" ? TAC.enCours(prix(demande.montant, demande.devise)) : TAC.enAttenteDeThomas(prix(demande.montant, demande.devise));
  else if (f.etat === "refusee") sous = TAC.refuseeLe(date(f.le, maintenant));
  else if (f.rembourse >= f.montant && dernier) sous = motif ? TAC.avec(TAC.rembourseeLe(date(dernier.le, maintenant)), motif) : TAC.rembourseeLe(date(dernier.le, maintenant));
  else if (f.rembourse > 0) sous = motif ? TAC.avec(TAC.rembourse(somme(f.rembourse)), motif) : TAC.rembourse(somme(f.rembourse));
  else sous = f.credits ? TAC.avec(TAC.payeeLe(date(f.le, maintenant)), TAC.nCredits(nombre(f.credits))) : TAC.payeeLe(date(f.le, maintenant));
  return {
    id: f.id,
    rembourse: f.rembourse,
    date: date(f.le, maintenant),
    montant: somme(f.montant),
    sous,
    classe: f.etat === "refusee" ? "souci" : demande ? "ecart" : "",
    url: factureStripe(f.id, paiement),
    reste,
    devise: f.devise,
    demande,
  };
}

/**
 * Un remboursement ouvert dont la facture n'est pas dans la liste lue (sortie des dernières, Stripe muet) : sa ligne à lui, pour
 * l'accorder, le reprendre ou le refuser quand même.
 */
export function ligneDemande(d: Demande, paiement: ArgentClone["paiement"], maintenant = Date.now()): LigneFacture {
  return {
    id: d.facture,
    rembourse: 0,
    date: date(d.le, maintenant),
    montant: prix(d.montant, d.devise),
    sous: d.etat === "en_cours" ? TAC.enCours(prix(d.montant, d.devise)) : TAC.enAttente(d.motif),
    classe: "ecart",
    url: factureStripe(d.facture, paiement),
    reste: 0,
    devise: d.devise,
    demande: d,
  };
}

/**
 * Un montant tapé dans la fenêtre du remboursement (« 20 », « 20,50 », « 1 990 », « 12.5 »), en centimes ; null s'il ne se
 * lit pas ou n'a pas plus de deux décimales.
 */
export function lireMontant(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\s  '’]/g, "").replace(",", ".");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t)) return null;
  const c = Math.round(Number(t) * 100);
  return c > 0 ? c : null;
}

/** Un montant en centimes, tel que la fenêtre le propose : « 20 », « 20,50 ». */
export const montantTape = (c: number) => (c % 100 ? (c / 100).toFixed(2).replace(".", ",") : String(c / 100));

/** Les motifs de la toile : un choix, ou « Autre » et son texte. Rend le motif à garder, ou null. */
export function lireMotif(choix: unknown, texte: unknown): string | null {
  if (typeof choix !== "string" || !(TAC.motifs as readonly string[]).includes(choix)) return null;
  if (choix !== TAC.autre) return choix;
  const t = typeof texte === "string" ? texte.trim() : "";
  // Compté comme la porte le compte (en unités UTF-16) : jamais un motif que la console prend et que la porte refuse.
  return t && t.length <= 200 ? t : null;
}
