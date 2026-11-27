import { filtrerClients, type Acces } from "./acces";
import type { Forfait, LignePayant, StatutAbonnement, VuePayants } from "./atelier";
import type { Releves } from "./releves";
import type { Point } from "./vue";

// Argent en Dossiers (toile Console MEGGA, C-Argent, lot D3) : le dossier du mois en cours. L'atelier ne garde que ce mois-ci
// (GET /abonnements) : les mois passés viendront avec son historique. Le revenu, le coût et la marge sont ceux des abonnés,
// comme l'atelier les compte ; le coût par jour et par poste vient du relevé chiffré, pour ces mêmes abonnés et ces mêmes
// jours. Fonction pure : les payants arrivent bornés au périmètre (bornerPayants), le relevé l'est ici.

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
  revenu: number;
  cout: number;
  marge: number | null;
  /** Le revenu sur le coût ; null sans coût ou sans la même devise. */
  multiple: number | null;
  proche: boolean;
  sansStripe: boolean;
  /** Relié à Stripe : ses recharges passent par sa carte, jamais par une recharge ajoutée à la main. */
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
  devise: string;
  deviseCouts: string;
  revenu: number;
  cout: number;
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

/** Le mois en cours : son premier jour (celui de l'atelier, sinon celui d'aujourd'hui), son nom, où l'on en est. */
export function moisCourant(v: Pick<VuePayants, "clients">, aujourdhui: string) {
  const debut = v.clients[0]?.mois.debut ?? debutDuMois(aujourdhui);
  const d = new Date(`${debut}T00:00:00Z`);
  const jours = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const jour = Math.min(jours, Math.max(1, Math.round((Date.parse(`${aujourdhui}T00:00:00Z`) - d.getTime()) / 86_400_000) + 1));
  return { debut, d, jours, jour, nom: majuscule(MOIS.format(d)), court: majuscule(MOIS_COURT.format(d)) };
}

export function moisArgent(v: VuePayants, r: Releves | null, a: Acces, noms: ReadonlyMap<string, string | null>, aujourdhui: string): MoisArgent {
  const { debut, d, jours, jour, nom, court } = moisCourant(v, aujourdhui);
  const forfaits = new Map(v.catalogue.forfaits.map((f) => [f.id, f]));
  const memeDevise = v.devise_couts === null || v.devise_couts === v.devise;
  const lignes: LigneArgent[] = v.clients.map((l: LignePayant) => ({
    client: l.client,
    nom: l.entreprise || noms.get(l.client) || l.client,
    forfait: forfaits.get(l.abonnement.forfait) ?? null,
    rythme: l.abonnement.rythme,
    statut: l.abonnement.statut,
    consommees: l.consommees,
    enveloppe: l.enveloppe,
    revenu: l.revenu,
    cout: l.cout,
    marge: l.marge,
    multiple: memeDevise && l.cout > 0 && l.marge !== null ? arrondi(l.revenu / l.cout, 1) : null,
    proche: l.proche,
    sansStripe: !!l.stripe && !l.stripe.relie && l.abonnement.statut !== "parti",
    stripeRelie: !!l.stripe?.relie,
    rechargeEnCours: !!l.stripe?.recharge_en_cours,
  }));
  // Le relevé des abonnés, jour par jour depuis le début du mois.
  const abonnes = new Set(v.clients.map((l) => l.client));
  const parJour = new Map<string, number>();
  for (let i = 0; i < jour; i++) parJour.set(new Date(d.getTime() + i * 86_400_000).toISOString().slice(0, 10), 0);
  const postes = new Map<string, number>();
  for (const c of r ? filtrerClients(a, r.clients) : []) {
    if (!abonnes.has(c.id)) continue;
    for (const [j, x] of Object.entries(c.jours)) {
      if (!parJour.has(j)) continue;
      parJour.set(j, parJour.get(j)! + (x.cout ?? 0));
      for (const [p, montant] of Object.entries(x.postes ?? {})) postes.set(p, (postes.get(p) ?? 0) + montant);
    }
  }
  const t = v.totaux;
  const consommees = lignes.reduce((n, l) => n + l.consommees, 0);
  const part = (l: LigneArgent) => (l.enveloppe > 0 ? l.consommees / l.enveloppe : 0);
  return {
    debut,
    nom,
    court,
    jour,
    jours,
    devise: v.devise,
    deviseCouts: v.devise_couts ?? v.devise,
    revenu: t.revenu,
    cout: t.cout,
    marge: t.marge,
    multiple: t.marge !== null && t.cout > 0 ? arrondi(t.revenu / t.cout, 1) : null,
    vise: v.catalogue.multiplicateur,
    parConversation: consommees > 0 ? arrondi(t.cout / consommees, 4) : null,
    consommees,
    vendues: lignes.reduce((n, l) => n + l.enveloppe, 0),
    coutParJour: [...parJour.entries()].map(([jourIso, valeur]) => ({ jour: jourIso, valeur: arrondi(valeur, 4) })),
    postes: [...postes.entries()].map(([poste, cout]) => ({ poste, cout: arrondi(cout, 4) })).sort((x, y) => y.cout - x.cout || x.poste.localeCompare(y.poste)),
    statuts: { actif: t.actif, essai: t.essai, retard: t.retard, parti: t.parti },
    courts: lignes.filter((l) => l.proche).sort((x, y) => part(y) - part(x) || x.nom.localeCompare(y.nom, "fr")),
    retards: lignes.filter((l) => l.statut === "retard"),
    lignes,
  };
}
