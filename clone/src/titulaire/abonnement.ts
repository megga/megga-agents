// L'abonnement du titulaire, côté instance (lot 3 de l'audit) : ce que Stripe en dit (relu par la porte à chaque événement),
// la période des crédits qui suit la facture, l'attente du clone et les e-mails de l'abonnement.
//
// Paiement coupé (PAIEMENT absent ou « coupe ») : rien ne change par rapport à avant le lot 3 (« ancien ») : l'offre de
// l'annuaire, le mois calendaire, la seule jauge des crédits. Paiement ouvert : un titulaire sans essai ni abonnement attend,
// comme une instance née avant (en « free »), jusqu'à « Votre essai ».

import { ESSAI, IMPAYE_JOURS, type Offre, OFFRES, PRIX, estPayante, type Devise, type Payante, type Rythme } from "../../commun/offres";
import { type Abonnement, modePaiement, moisApres } from "../porte/stripe";
import { type Courriel, envoyerService } from "./courriels";
import type { Magasin } from "./magasin";

const JOUR = 86_400_000;

/** L'état vu par le titulaire et par la console : « pause » est un impayé de plus de 14 jours. */
export type Etat = "ancien" | "sans" | "essai" | "actif" | "impaye" | "pause" | "offert";

/** Ce qui fait attendre le clone : pas d'abonnement, la pause d'un impayé, les crédits de l'essai ou ceux du mois épuisés. */
export type Attente = "abonnement" | "pause" | "essai" | "credits";

/** Les réponses du clone qui attend, dans la conversation (les avis de la toile disent le reste). */
export const TEXTES_ATTENTE: Record<Attente, string> = {
  abonnement: "Votre clone attend un abonnement.",
  pause: "Votre clone est en pause : le dernier paiement n'a pas abouti.",
  essai: "Les 50 crédits de l'essai sont épuisés.",
  credits: "Crédits du mois épuisés.",
};

export const paiementOuvert = (m: Magasin) => modePaiement(m.env) !== "coupe";

export function etat(m: Magasin, maintenant = Date.now()): Etat {
  if (!paiementOuvert(m)) return "ancien";
  const e = m.reglage("abo_etat");
  if (e === "essai" || e === "actif" || e === "offert") return e;
  if (e === "impaye") {
    const le = Number(m.reglage("abo_impaye_le") ?? 0);
    return le && maintenant - le >= IMPAYE_JOURS * JOUR ? "pause" : "impaye";
  }
  return "sans";
}

/** Les crédits compris de la période : ceux de l'essai, ceux de l'offre, ou aucun sans abonnement. */
export function inclus(m: Magasin): number {
  const e = etat(m);
  const offre = (m.reglage("offre") ?? "free") as Offre;
  if (e === "ancien") return OFFRES[offre]?.credits ?? 0;
  if (e === "essai") return ESSAI.credits;
  if (e === "sans" || e === "pause") return 0;
  return OFFRES[offre]?.credits ?? 0;
}

/**
 * La clé de la période des crédits et son ancre (magasin.periode, utilisation.bornes). Ancien : le mois calendaire. Essai et
 * abonné : le mois qui court depuis l'ancre (le début de l'essai, ou celui de la facture), « AAAA-MM-JJ » de son début. Sans
 * abonnement ou en pause : la période ne change pas (rien ne se remet à zéro).
 */
export function periode(m: Magasin, maintenant = Date.now()): { cle: string; ancre: number } | null {
  const e = etat(m, maintenant);
  if (e === "ancien") return { cle: new Date(maintenant).toISOString().slice(0, 7), ancre: 0 };
  if (e === "sans" || e === "pause") return null;
  const ancre = Number(m.reglage("periode_ancre") ?? 0);
  if (!ancre || ancre > maintenant) return { cle: new Date(maintenant).toISOString().slice(0, 7), ancre: 0 };
  let n = 0;
  while (moisApres(ancre, n + 1) <= maintenant && n < 1200) n++;
  return { cle: new Date(moisApres(ancre, n)).toISOString().slice(0, 10), ancre };
}

/** Ce qui fait attendre le clone pour une tâche de `cout` crédits, ou null s'il peut la faire. */
export function attente(m: Magasin, cout = 0): Attente | null {
  const e = etat(m);
  if (e === "ancien") return null;
  if (e === "sans") return "abonnement";
  if (e === "pause") return "pause";
  if (cout > 0 && cout > m.jauge().reste) return e === "essai" ? "essai" : "credits";
  return null;
}

/**
 * Le clone ne lit plus et n'agit plus (toile, Main : « le clone qui attend ») : coupé par MEGGA, ou, paiement ouvert, incapable
 * de faire une tâche d'un crédit. Le tri, les échéances et les envois attendent ; rien n'est perdu.
 */
export function arrete(m: Magasin): boolean {
  return m.reglage("coupe_megga") === "1" || attente(m, 1) !== null;
}

/** L'abonnement tel que la porte le rend (GET /paiement), sans rien de Stripe que le titulaire n'ait à voir. */
export function lire(m: Magasin) {
  const e = etat(m);
  const num = (k: string) => {
    const v = Number(m.reglage(k) ?? 0);
    return v > 0 ? v : null;
  };
  const offre = m.reglage("offre");
  return {
    etat: e,
    offre: estPayante(offre) ? offre : null,
    rythme: (m.reglage("abo_rythme") as Rythme | null) ?? null,
    devise: (m.reglage("abo_devise") as Devise | null) ?? null,
    debut: num("abo_debut"),
    fin: num("abo_fin"),
    finEssai: e === "essai" ? num("abo_fin_essai") : null,
    arret: num("abo_arret"),
    impayeLe: e === "impaye" || e === "pause" ? num("abo_impaye_le") : null,
    essaiPris: m.reglage("abo_essai_pris") === "1",
    attente: attente(m, 1),
  };
}

/** Une facture refusée, dite par la porte (invoice.payment_failed) : son montant et sa date, pour les e-mails. */
export interface FactureRefusee {
  montant: number;
  devise: Devise;
  le: number;
}

/**
 * Appliquer l'abonnement relu chez Stripe. Rejouable : seul ce qui change fait quelque chose. L'ancienne période est d'abord
 * close (offerts reportés), puis l'état est écrit, puis la nouvelle période s'ouvre. Rend l'état vu par le titulaire.
 */
export async function synchroniser(m: Magasin, a: Abonnement, facture?: FactureRefusee): Promise<Etat> {
  m.titulaire;
  // Un objet plus ancien que celui déjà appliqué (deux relectures croisées) ne revient jamais en arrière.
  if (a.vu < Number(m.reglage("abo_vu") ?? 0)) return etat(m);
  m.periode();
  const maintenant = Date.now();
  m.poser("abo_vu", a.vu);
  m.poser("abo_id", a.id);
  m.poser("abo_client", a.client);
  m.poser("abo_etat", a.etat);
  if (a.etat !== "sans") {
    m.poser("offre", a.offre);
    m.poser("abo_rythme", a.rythme);
    m.poser("abo_devise", a.devise);
    m.poser("abo_debut", a.debut);
    m.poser("abo_fin", a.fin);
    m.poser("abo_fin_essai", a.finEssai ?? 0);
    m.poser("abo_arret", a.arret ?? 0);
    // La période des crédits suit la facture : le début de l'essai, puis celui de chaque période payée (l'annuel garde un mois
    // de crédits à la fois, à partir du début de son année).
    if (a.debut && Number(m.reglage("periode_ancre") ?? 0) !== a.debut) m.poser("periode_ancre", a.debut);
  } else m.poser("abo_arret", 0);
  if (a.etat === "essai") m.poser("abo_essai_pris", 1);

  // Un paiement refusé : le premier refus date l'impayé ; 14 jours plus tard, la pause. Un paiement passé efface tout.
  if (a.etat === "impaye") {
    if (!Number(m.reglage("abo_impaye_le") ?? 0)) {
      m.poser("abo_impaye_le", maintenant);
      // Le montant refusé, que l'e-mail de la pause redira.
      const o = offreEtPrix(m);
      if (facture) m.poser("abo_refus", somme(facture.montant, facture.devise));
      else m.poser("abo_refus", o.prix);
      await planifierUneFois(m, maintenant + IMPAYE_JOURS * JOUR, { quoi: "pause", le: maintenant });
      await envoyerService(m, await courrielRefus(m, facture, maintenant));
    }
  } else m.poser("abo_impaye_le", 0);

  // Les rappels : la fin de l'essai, 3 jours avant ; le renouvellement de l'annuel, 30 jours avant.
  if (a.etat === "essai" && a.finEssai && a.finEssai - 3 * JOUR > maintenant) await planifierUneFois(m, a.finEssai - 3 * JOUR, { quoi: "essai", fin: a.finEssai });
  if (a.etat === "actif" && a.rythme === "an" && !a.arret && a.fin - 30 * JOUR > maintenant) await planifierUneFois(m, a.fin - 30 * JOUR, { quoi: "renouvellement", fin: a.fin });

  m.periode();
  // Plus d'attente : les échéances mises de côté (le point du jour, l'ingestion…) reprennent tout de suite.
  if (!arrete(m)) await reprendreEcheances(m);
  return etat(m);
}

/** L'accès offert par MEGGA (l'équipe, décision D du lot 3) : une offre sans paiement, ou null pour le retirer. */
export async function offrir(m: Magasin, offre: Payante | null): Promise<Etat> {
  m.titulaire;
  m.periode();
  if (offre) {
    m.poser("offre", offre);
    m.poser("abo_etat", "offert");
    if (!Number(m.reglage("periode_ancre") ?? 0)) m.poser("periode_ancre", Date.now());
  } else if (m.reglage("abo_etat") === "offert") m.poser("abo_etat", "sans");
  m.periode();
  if (!arrete(m)) await reprendreEcheances(m);
  return etat(m);
}

async function planifierUneFois(m: Magasin, quand: number, donnees: Record<string, unknown>): Promise<void> {
  const d = JSON.stringify(donnees);
  if (m.sql("SELECT 1 FROM echeances WHERE genre = 'abonnement' AND donnees = ?", d).length) return;
  await m.planifier("abonnement", quand, donnees);
}

async function reprendreEcheances(m: Magasin): Promise<void> {
  const maintenant = Date.now();
  m.sql("UPDATE echeances SET quand = ?, donnees = json_remove(donnees, '$.attente') WHERE json_extract(donnees, '$.attente') = 1", maintenant);
  const prochaine = m.sql<{ q: number | null }>("SELECT MIN(quand) AS q FROM echeances")[0]?.q;
  const actuelle = await m.ctx.storage.getAlarm();
  if (prochaine && (!actuelle || prochaine < actuelle)) await m.ctx.storage.setAlarm(prochaine);
}

// ---------- Les e-mails de l'abonnement (toile, page « E-mails ») ----------

const FORFAIT = "/clone/reglages/forfait";

function quand(m: Magasin, t: number, annee = false): string {
  const fuseau = m.config().fuseau;
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", ...(annee ? { year: "numeric" } : {}), timeZone: fuseau }).format(t);
}

export function somme(centimes: number, devise: Devise): string {
  const n = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: centimes % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(centimes / 100);
  return devise === "chf" ? `${n} CHF` : `${n} €`;
}

const NOM_OFFRE: Record<Payante, string> = { plus: "Plus", pro: "Pro", ultra: "Ultra" };

function offreEtPrix(m: Magasin): { libelle: string; prix: string } {
  const offre = m.reglage("offre");
  const rythme = (m.reglage("abo_rythme") as Rythme | null) ?? "mois";
  const devise = (m.reglage("abo_devise") as Devise | null) ?? "chf";
  if (!estPayante(offre)) return { libelle: "", prix: "" };
  return { libelle: `${NOM_OFFRE[offre]}, ${rythme === "an" ? "à l'année" : "au mois"}`, prix: somme(PRIX[offre][rythme], devise) };
}

async function courrielRefus(m: Magasin, f: FactureRefusee | undefined, maintenant: number): Promise<Courriel> {
  const o = offreEtPrix(m);
  const montant = f ? somme(f.montant, f.devise) : o.prix;
  const nom = m.config().nom_agent;
  return {
    sujet: `Paiement de ${montant} refusé`,
    titre: `Le paiement de ${montant} du ${quand(m, f?.le ?? maintenant)} a été refusé`,
    phrase: `Sans paiement, ${nom} se met en pause le ${quand(m, maintenant + IMPAYE_JOURS * JOUR)}.`,
    bouton: { texte: "Payer", chemin: FORFAIT },
  };
}

/** Une échéance « abonnement » : chaque rappel vérifie qu'il vaut encore (un paiement, une résiliation, une autre date). */
export async function echeance(m: Magasin, d: Record<string, unknown>): Promise<void> {
  const e = etat(m);
  const nom = m.config().nom_agent;
  if (d.quoi === "pause") {
    if (e !== "pause" || Number(m.reglage("abo_impaye_le") ?? 0) !== Number(d.le)) return;
    const montant = m.reglage("abo_refus") || offreEtPrix(m).prix;
    await envoyerService(m, { sujet: `${nom} est en pause`, titre: `${nom} est en pause`, phrase: `Le paiement de ${montant} du ${quand(m, Number(d.le))} n'a pas abouti.`, bouton: { texte: "Payer", chemin: FORFAIT } });
  } else if (d.quoi === "essai") {
    const fin = Number(d.fin);
    if (e !== "essai" || Number(m.reglage("abo_fin_essai") ?? 0) !== fin) return;
    const o = offreEtPrix(m);
    await envoyerService(m, { sujet: `Votre essai se termine le ${quand(m, fin)}`, titre: "Votre essai se termine dans 3 jours", recap: [["Offre", o.libelle], [`Le ${quand(m, fin)}`, o.prix]], bouton: { texte: "Gérer mon abonnement", chemin: FORFAIT } });
  } else if (d.quoi === "renouvellement") {
    const fin = Number(d.fin);
    if (e !== "actif" || m.reglage("abo_rythme") !== "an" || Number(m.reglage("abo_fin") ?? 0) !== fin || Number(m.reglage("abo_arret") ?? 0)) return;
    const o = offreEtPrix(m);
    await envoyerService(m, {
      sujet: `Votre abonnement se renouvelle le ${quand(m, fin, true)}`,
      titre: "Votre abonnement se renouvelle dans 30 jours",
      phrase: "Vous pouvez résilier avant cette date.",
      recap: [["Offre", o.libelle], [`Le ${quand(m, fin, true)}`, o.prix]],
      bouton: { texte: "Gérer mon abonnement", chemin: FORFAIT },
    });
  }
}
