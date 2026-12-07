import { abonnement, date, nombre, type AbonnementClone } from "./argent-clones-vue";
import type { EtatClone } from "./clones";
import { nomPays } from "./pays";
import { TAC } from "./textes-argent-clones";
import { TCA } from "./textes-clones";
import { TKE } from "./textes-clones-ecran";

// L'écran Clones à l'habit de la toile (Clones.dc.html) : ce qui se calcule sans la porte ni la base, pour le serveur, le
// navigateur et les essais. Rien ici ne lit ni n'écrit.

const JOUR = 86_400_000;
/** Actif : venu dans les 7 derniers jours, comptés depuis le début du jour (UTC), comme la porte (clone/src/porte/admin.ts). */
const JOURS_ACTIF = 7;

/**
 * L'état d'un clone pour le badge de sa fiche : coupé par MEGGA, sinon actif s'il est venu dans les 7 derniers jours, inactif
 * sinon (jamais venu compris). vu_le : le jour AAAA-MM-JJ de sa dernière visite, ou null. La même règle que la grille.
 */
export function etatDuClone(coupe: boolean, vuLe: string | null, maintenant = new Date()): EtatClone {
  if (coupe) return "coupe";
  const t = maintenant.getTime();
  const seuil = t - (t % JOUR) - (JOURS_ACTIF - 1) * JOUR;
  const vu = vuLe ? Date.parse(vuLe) : NaN;
  return Number.isFinite(vu) && vu >= seuil ? "actif" : "inactif";
}

/** Les deux lettres d'une adresse (toile, iniDe) : le début de ses deux premiers mots avant l'arobase, en capitales. */
export function initiales(courriel: string): string {
  const mots = courriel.split("@")[0].split(/[._-]+/).filter(Boolean);
  const a = mots[0] ?? "";
  return ((a[0] ?? "?") + (mots[1] ? mots[1][0] : a.slice(1, 2))).toUpperCase();
}

const ZURICH = new Intl.DateTimeFormat("fr-CH", { timeZone: "Europe/Zurich", day: "2-digit", month: "2-digit", year: "numeric" });
/** Un jour de la toile, « 24.11.2026 », à Zurich ; une valeur illisible reste telle quelle. */
export function jour(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : ZURICH.format(d);
}

/** Le nom d'un forfait (plus, pro…) ; un forfait inconnu garde son nom. */
export const nomForfait = (offre: string) => (offre === "autres" ? TKE.autres : (TCA.offres[offre] ?? offre));
/** Le nom d'un pays (code ISO), « Autres » pour les pays fondus par la porte. */
export const nomDuPays = (code: string) => (code === "autres" ? TKE.autres : nomPays(code.toUpperCase()));

export type LigneRepartition = { cle: string; nom: string; n: string; part: number };

/**
 * Une répartition du résumé (Forfaits, Pays) : du plus grand au plus petit, « autres » en dernier, et la part de chacun en
 * pour cent de la somme (la largeur de sa barre).
 */
export function repartition(valeurs: Record<string, number>, nom: (cle: string) => string): LigneRepartition[] {
  const l = Object.entries(valeurs).filter(([, n]) => Number.isFinite(n) && n > 0);
  const somme = l.reduce((s, [, n]) => s + n, 0);
  return l
    .sort((a, b) => (a[0] === "autres" ? 1 : b[0] === "autres" ? -1 : b[1] - a[1]))
    .map(([cle, n]) => ({ cle, nom: nom(cle), n: nombre(n), part: somme ? Math.round((n / somme) * 100) : 0 }));
}

/** Les forfaits du filtre : ceux que les titulaires ont (les totaux), connus de la console ; Plus et Pro s'il n'y en a pas. */
export function forfaitsDuFiltre(parOffre: Record<string, number> | null): { cle: string; nom: string }[] {
  const connus = Object.keys(parOffre ?? {}).filter((o) => o in TCA.offres);
  const cles = connus.length ? connus : ["plus", "pro"];
  return cles.map((cle) => ({ cle, nom: TCA.offres[cle] })).sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}

/**
 * Les mesures du panneau Activité, dans l'ordre de la toile : Tâches, À valider, Personnes connues, Faits retenus, Plafonds
 * atteints, Coût total, Instance prête. Les crédits sont dans l'onglet Forfait ; une mesure absente du relevé ne paraît pas.
 */
const ACTIVITE = ["taches", "a_valider", "personnes", "faits", "plafond_atteint", "cout_micro", "initialise"] as const;

/** Le coût, en dollars, à deux décimales (toile : « 38,20 $ »). */
const DOLLARS = new Intl.NumberFormat("fr-CH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function lignesActivite(releve: Record<string, number | string>): { nom: string; val: string }[] {
  return ACTIVITE.filter((k) => releve[k] !== undefined).map((k) => {
    const v = releve[k];
    const val =
      typeof v !== "number" ? String(v) : k === "cout_micro" ? `${DOLLARS.format(v / 1_000_000)} $` : k === "initialise" ? (v ? TCA.oui : TCA.non) : nombre(v);
    return { nom: TCA.mesures[k], val };
  });
}

/**
 * Le panneau Forfait de l'onglet du même nom (toile : « Paiement Au mois », « Renouvellement 24.12 ») : le rythme d'un abonnement
 * payant, sinon son nom (essai, accès offert, aucun abonnement) ; la date du renouvellement d'un abonnement qui court ; et sinon
 * ce que l'abonnement dit de lui (fin de l'essai, résiliation, paiement refusé), souci pour un paiement refusé.
 */
export function panneauForfait(ab: AbonnementClone, maintenant = Date.now()): { paiement: string; renouvellement: string | null; sous: string | null; souci: boolean } {
  const vue = abonnement(ab, maintenant);
  const payant = !!ab.offre && (ab.etat === "actif" || ab.etat === "impaye" || ab.etat === "pause");
  const paiement = payant ? (ab.rythme === "an" ? TAC.aLAnneeCourt : TAC.auMoisCourt) : vue.nom;
  const renouvellement = ab.etat === "actif" && !ab.arret && ab.fin ? date(ab.fin, maintenant) : null;
  return { paiement, renouvellement, sous: renouvellement ? null : vue.sous, souci: vue.souci };
}
