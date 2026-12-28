import { filtrerClients, type Acces } from "./acces";
import { DEVISE_LECTURE, prixDe, taux, tauxDeLaFacture, type Devise, type FactureAtelier, type Taux } from "./argent-devises";
import type { Forfait, LignePayant, StatutAbonnement, VuePayants } from "./atelier";
import { forfaitDuContrat } from "./facturation";
import type { Releves } from "./releves";
import type { Point } from "./vue";

// Argent en Dossiers (toile Console MEGGA, C-Argent, lot D3) : le dossier du mois en cours. L'atelier ne garde que ce mois-ci
// (GET /abonnements) : les mois passés viendront avec son historique. Le mois est le mois civil, du 1er à aujourd'hui (choix
// de Julien du 28.11.2026) : l'atelier compte chaque abonné de sa date anniversaire à la suivante, ce qui ne fait pas un mois
// commun. Le coût, par jour, par poste et par abonné, vient donc du relevé chiffré depuis le 1er (tous d'accord entre eux) ;
// le revenu reste celui de l'atelier (le prix du mois et les recharges) ; la marge en découle. Les conversations restent
// celles de l'enveloppe de chacun. Fonction pure : les payants arrivent bornés au périmètre (bornerPayants), le relevé l'est ici.
//
// Plusieurs devises (07.12.2026) : le revenu de chaque entreprise reste dans sa devise ; les totaux (revenu, coût des modèles
// compté en USD par l'atelier, marge) se lisent dans la devise de lecture, au taux de la facture du mois de chacun quand elle
// est payée, sinon au taux réglé le plus proche (argent-devises.ts). La marge se calcule toujours, sauf sans aucun taux.

const MOIS = new Intl.DateTimeFormat("fr-CH", { month: "long", year: "numeric", timeZone: "UTC" });
const MOIS_COURT = new Intl.DateTimeFormat("fr-CH", { month: "long", timeZone: "UTC" });
const majuscule = (t: string) => t.charAt(0).toLocaleUpperCase("fr") + t.slice(1);
const arrondi = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export type LigneArgent = {
  client: string;
  nom: string;
  forfait: Forfait | null;
  rythme: "mensuel" | "annuel";
  statut: StatutAbonnement;
  consommees: number;
  enveloppe: number;
  /** La devise de l'entreprise, celle de son revenu. */
  devise: string;
  /** Le revenu du mois, dans la devise de l'entreprise. */
  revenu: number;
  /** Le revenu dans la devise de lecture, recharges comprises ; null sans taux. */
  revenuLecture: number | null;
  /** Ses recharges du mois dans la devise de lecture (le revenu par offre les range à part) ; null sans taux. */
  rechargesLecture: number | null;
  /** La recharge de son forfait au prix de sa devise ; null sans recharge, ou sans prix dans sa devise. */
  recharge: { conversations: number; prix: number } | null;
  /** Aucun prix de son forfait dans sa devise : rien de compté. */
  prixManquant: boolean;
  /** Le coût, dans la devise de lecture ; null sans taux. */
  cout: number | null;
  /** Le coût tel que compté, dans la devise du coût des modèles (deviseCouts). */
  coutBrut: number;
  marge: number | null;
  /** Le revenu sur le coût ; null sans coût ou sans taux. */
  multiple: number | null;
  proche: boolean;
  sansStripe: boolean;
  /** Relié à Stripe : ses recharges passent par lui (sa carte ou une facture), jamais par une recharge ajoutée à la main. */
  stripeRelie: boolean;
  rechargeEnCours: boolean;
};

export type MoisArgent = {
  /** AAAA-MM-JJ, le premier jour du mois. */
  debut: string;
  nom: string;
  court: string;
  /** Le jour d'aujourd'hui dans le mois, et le nombre de jours du mois. */
  jour: number;
  jours: number;
  /** La devise de lecture des totaux. */
  devise: Devise;
  /** La devise du coût des modèles, avant conversion. */
  deviseCouts: string;
  /** Les totaux dans la devise de lecture ; null : une devise sans taux pour la lire. */
  revenu: number | null;
  cout: number | null;
  /** Le coût du mois tel que compté, dans deviseCouts : montré tel quel quand aucun taux ne le lit. */
  coutBrut: number;
  marge: number | null;
  multiple: number | null;
  vise: number;
  /** Le coût d'une conversation consommée ; null sans conversation. */
  parConversation: number | null;
  consommees: number;
  vendues: number;
  /** Chaque jour du mois jusqu'à aujourd'hui, à zéro sans relevé. */
  coutParJour: Point[];
  /** Le coût de chaque poste (un modèle, la voix, l'écoute), le plus cher d'abord. */
  postes: { poste: string; cout: number }[];
  /** Les postes sont dans la devise de lecture ; faux : dans deviseCouts (aucun taux pour les lire). */
  postesEnLecture: boolean;
  statuts: Record<StatutAbonnement, number>;
  /** Les abonnés près de l'enveloppe vide, les plus près d'abord. */
  courts: LigneArgent[];
  retards: LigneArgent[];
  lignes: LigneArgent[];
};

/** Le premier jour du mois d'aujourd'hui, à Zurich. */
function debutDuMois(aujourdhui: string): string {
  return `${aujourdhui.slice(0, 7)}-01`;
}

/** Le mois en cours, le mois civil d'aujourd'hui (AAAA-MM-JJ, à Zurich) : son premier jour, son nom, où l'on en est. */
export function moisCourant(aujourdhui: string) {
  const debut = debutDuMois(aujourdhui);
  const d = new Date(`${debut}T00:00:00Z`);
  const jours = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const jour = Math.min(jours, Math.max(1, Number(aujourdhui.slice(8, 10))));
  return { debut, d, jours, jour, nom: majuscule(MOIS.format(d)), court: majuscule(MOIS_COURT.format(d)) };
}

/** La somme de montants dont l'un peut manquer : null s'il en manque un. */
const somme = (l: readonly (number | null)[]) => (l.some((x) => x === null) ? null : l.reduce<number>((n, x) => n + (x ?? 0), 0));

export function moisArgent(
  v: VuePayants,
  r: Releves | null,
  a: Acces,
  noms: ReadonlyMap<string, string | null>,
  aujourdhui: string,
  lecture: Devise = DEVISE_LECTURE,
  factures: readonly FactureAtelier[] = [],
  connus: readonly Taux[] = [],
): MoisArgent {
  const { debut, d, jours, jour, nom, court } = moisCourant(aujourdhui);
  const forfaits = new Map(v.catalogue.forfaits.map((f) => [f.id, f]));
  const deviseCouts = v.devise_couts ?? v.devise;
  // L'instant de lecture : midi (UTC) d'aujourd'hui, en secondes ; un jour du relevé se lit à son propre midi.
  const midi = (jourIso: string) => Date.parse(`${jourIso}T12:00:00Z`) / 1000;
  const maintenant = midi(aujourdhui);
  const debutS = Date.parse(`${debut}T00:00:00Z`) / 1000;
  const versLecture = (montant: number, devise: string, quand = maintenant) => {
    const t = taux(devise, lecture, quand, connus);
    return t === null ? null : montant * t;
  };
  // Le taux du revenu d'un client dans une devise : celui de sa dernière facture payée du mois dans cette devise, sinon le
  // taux réglé le plus proche d'aujourd'hui.
  const factureDuMois = new Map<string, FactureAtelier>();
  for (const f of factures) {
    if (f.statut !== "payee" || f.quand < debutS) continue;
    const cle = `${f.client}|${f.devise}`;
    if (!factureDuMois.has(cle) || factureDuMois.get(cle)!.quand < f.quand) factureDuMois.set(cle, f);
  }
  const revenuEnLecture = (client: string, montant: number, devise: string) => {
    if (montant === 0) return 0;
    const f = factureDuMois.get(`${client}|${devise}`);
    const t = f ? tauxDeLaFacture(f, lecture, connus) : taux(devise, lecture, maintenant, connus);
    return t === null ? null : montant * t;
  };
  // Le relevé des abonnés, jour par jour depuis le 1er du mois : le coût par jour, par poste et par abonné, les personnes.
  const abonnes = new Set(v.clients.map((l) => l.client));
  const parJour = new Map<string, number>();
  for (let i = 0; i < jour; i++) parJour.set(new Date(d.getTime() + i * 86_400_000).toISOString().slice(0, 10), 0);
  const postes = new Map<string, number>();
  const parAbonne = new Map<string, number>();
  let personnes = 0;
  for (const c of r ? filtrerClients(a, r.clients) : []) {
    if (!abonnes.has(c.id)) continue;
    for (const [j, x] of Object.entries(c.jours)) {
      if (!parJour.has(j)) continue;
      parJour.set(j, parJour.get(j)! + (x.cout ?? 0));
      parAbonne.set(c.id, (parAbonne.get(c.id) ?? 0) + (x.cout ?? 0));
      personnes += x.personnes;
      for (const [p, montant] of Object.entries(x.postes ?? {})) postes.set(p, (postes.get(p) ?? 0) + montant);
    }
  }
  // Sans relevé lisible, le coût que l'atelier compte (depuis la date anniversaire de chacun) : mieux qu'un coût nul.
  const coutDe = (l: LignePayant) => (r ? arrondi(parAbonne.get(l.client) ?? 0, 4) : l.cout);
  const multipleDe = (revenu: number | null, cout: number | null) => (revenu !== null && cout !== null && cout > 0 ? arrondi(revenu / cout, 1) : null);
  const lignes: LigneArgent[] = v.clients.map((l: LignePayant) => {
    const devise = l.devise ?? v.devise;
    const parDevise = l.revenu_par_devise ?? (l.revenu ? { [devise]: l.revenu } : {});
    const revenuLecture = somme(Object.entries(parDevise).map(([dv, x]) => revenuEnLecture(l.client, x, dv)));
    const cout = versLecture(coutDe(l), deviseCouts);
    const forfait = l.contrat ? forfaitDuContrat(l.contrat) : (forfaits.get(l.abonnement.forfait) ?? null);
    const prixRecharge = forfait?.recharge ? prixDe(forfait.recharge, forfait.recharge.prix, v.catalogue.devise)[devise as Devise] : undefined;
    return {
      client: l.client,
      nom: l.entreprise || noms.get(l.client) || l.client,
      forfait,
      recharge: forfait?.recharge && prixRecharge !== undefined ? { conversations: forfait.recharge.conversations, prix: prixRecharge } : null,
      rythme: l.abonnement.rythme,
      statut: l.abonnement.statut,
      consommees: l.consommees,
      enveloppe: l.enveloppe,
      devise,
      revenu: l.revenu,
      revenuLecture: revenuLecture === null ? null : arrondi(revenuLecture),
      // Les recharges du mois, chacune dans sa devise (prix_par_devise ; un atelier d'avant : prix, dans celle du client).
      rechargesLecture: somme(Object.entries(l.recharges?.prix_par_devise ?? (l.recharges?.prix ? { [devise]: l.recharges.prix } : {}))
        .map(([dv, x]) => revenuEnLecture(l.client, x, dv))),
      prixManquant: !!l.prix_manquant,
      cout: cout === null ? null : arrondi(cout, 4),
      coutBrut: arrondi(coutDe(l), 4),
      marge: revenuLecture !== null && cout !== null ? arrondi(revenuLecture - cout) : null,
      multiple: multipleDe(revenuLecture, cout),
      proche: l.proche,
      sansStripe: !!l.stripe && !l.stripe.relie && l.abonnement.statut !== "parti",
      stripeRelie: !!l.stripe?.relie,
      rechargeEnCours: !!l.stripe?.recharge_en_cours,
    };
  });
  const t = v.totaux;
  // Le coût de chaque jour, au taux réglé le plus proche de ce jour.
  const coutParJour = [...parJour.entries()].map(([jourIso, valeur]) => ({ jour: jourIso, valeur: versLecture(valeur, deviseCouts, midi(jourIso)) }));
  const coutLu = r ? somme(coutParJour.map((x) => x.valeur)) : versLecture(t.cout, deviseCouts);
  const cout = coutLu === null ? null : arrondi(coutLu, 4);
  const coutBrut = arrondi(r ? somme([...parJour.values()]) ?? 0 : t.cout ?? 0, 4);
  const revenuLu = somme(lignes.map((l) => l.revenuLecture));
  const revenu = revenuLu === null ? null : arrondi(revenuLu);
  const consommees = lignes.reduce((n, l) => n + l.consommees, 0);
  // Le coût d'une conversation : le coût du mois sur les personnes servies depuis le 1er (sans relevé, sur l'enveloppe).
  const servies = r ? personnes : consommees;
  const part = (l: LigneArgent) => (l.enveloppe > 0 ? l.consommees / l.enveloppe : 0);
  return {
    debut,
    nom,
    court,
    jour,
    jours,
    devise: lecture,
    deviseCouts,
    revenu,
    cout,
    coutBrut,
    marge: revenu !== null && cout !== null ? arrondi(revenu - cout) : null,
    multiple: multipleDe(revenu, cout),
    vise: v.catalogue.multiplicateur,
    parConversation: servies > 0 && cout !== null ? arrondi(cout / servies, 4) : null,
    consommees,
    // Les conversations vendues : les enveloppes de tous les abonnés, sauf les partis (choix de Julien du 28.11.2026).
    vendues: lignes.reduce((n, l) => n + (l.statut === "parti" ? 0 : l.enveloppe), 0),
    coutParJour: coutParJour.map((x) => ({ jour: x.jour, valeur: x.valeur === null ? 0 : arrondi(x.valeur, 4) })),
    // Les postes du mois au taux d'aujourd'hui ; sans taux, dans la devise du coût (deviseCouts).
    postes: [...postes.entries()]
      .map(([poste, c]) => ({ poste, cout: arrondi(versLecture(c, deviseCouts) ?? c, 4) }))
      .sort((x, y) => y.cout - x.cout || x.poste.localeCompare(y.poste)),
    postesEnLecture: taux(deviseCouts, lecture, maintenant, connus) !== null,
    statuts: { actif: t.actif, essai: t.essai, retard: t.retard, parti: t.parti },
    courts: lignes.filter((l) => l.proche).sort((x, y) => part(y) - part(x) || x.nom.localeCompare(y.nom, "fr")),
    retards: lignes.filter((l) => l.statut === "retard"),
    lignes,
  };
}
