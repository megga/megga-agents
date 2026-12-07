import { voitClient, type Acces } from "./acces";
import type { LignePayant, StatutAbonnement, TotauxPayants, VuePayants } from "./atelier";
import { totauxDe as totauxParrainages, type VueAdminParrainage } from "@/lib/parrainage";
import { TA } from "./textes";
import { TP } from "./textes-parrainage";

// Les clients payants, bornés au périmètre du membre (20.11.2026) : l'atelier les rend tous, la console retire ceux que le
// membre ne voit pas et refait les totaux sur ceux qui restent. Fonctions pures.

const STATUTS: readonly StatutAbonnement[] = ["essai", "actif", "retard", "parti"];
const arrondi = (n: number) => Math.round(n * 100) / 100;

/**
 * Les totaux, comme l'atelier (atelier/forfaits.py, vue) : le revenu par devise, jamais deux devises additionnées ; le revenu
 * d'une seule devise, celle du catalogue, se donne aussi en un nombre (sinon null), et la marge seulement si les coûts sont
 * dans cette devise.
 */
export function totauxDe(lignes: readonly LignePayant[], devise: string, deviseCouts: string | null): TotauxPayants {
  const compte = Object.fromEntries(STATUTS.map((s) => [s, lignes.filter((l) => l.abonnement.statut === s).length])) as Record<StatutAbonnement, number>;
  const parDevise: Record<string, number> = {};
  for (const l of lignes) {
    // Un atelier d'avant le 07.12.2026 : le revenu seul, dans la devise du client (sinon celle du catalogue).
    const siens = l.revenu_par_devise ?? (l.revenu ? { [l.devise ?? devise]: l.revenu } : {});
    for (const [d, x] of Object.entries(siens)) parDevise[d] = arrondi((parDevise[d] ?? 0) + x);
  }
  const revenu = Object.keys(parDevise).every((d) => d === devise) ? (parDevise[devise] ?? 0) : null;
  // Le coût de tous les abonnés, essais compris, comme l'atelier : un essai coûte sans rapporter.
  const cout = arrondi(lignes.reduce((n, l) => n + l.cout, 0));
  return {
    ...compte,
    revenu,
    revenu_par_devise: parDevise,
    cout,
    marge: revenu !== null && devise === deviseCouts ? arrondi(revenu - cout) : null,
    proches: lignes.filter((l) => l.proche).length,
  };
}

/** La vue du membre : ses clients seulement, les plus proches de l'enveloppe vide d'abord, puis par revenu. */
export function bornerPayants(a: Acces, v: VuePayants): VuePayants {
  const clients = v.clients
    .filter((l) => voitClient(a, l.client))
    .sort((x, y) => Number(y.proche) - Number(x.proche) || y.revenu - x.revenu || x.client.localeCompare(y.client));
  return { ...v, clients, totaux: totauxDe(clients, v.devise, v.devise_couts) };
}

/** La part consommée de l'enveloppe, en % arrondi ; null sans enveloppe. */
export const partConsommee = (l: LignePayant) => (l.enveloppe > 0 ? Math.round((l.consommees / l.enveloppe) * 100) : null);

export const ONGLETS_PAYANTS = [
  { href: "/admin/payants", texte: TA.clientsPayants },
  { href: "/admin/payants/forfaits", texte: TA.forfaits },
  { href: "/admin/payants/parrainage", texte: TP.parrainage },
];

/**
 * Le parrainage des entreprises borné au périmètre du membre : un périmètre complet voit tout, avec les totaux de l'atelier ;
 * une liste ne voit que les parrainages dont il voit le filleul et le parrain, et les totaux sont refaits sur eux.
 */
export function bornerParrainages(a: Acces, v: VueAdminParrainage): VueAdminParrainage {
  if (a.perimetre === "tous") return v;
  const lignes = v.lignes.filter((l) => voitClient(a, l.filleul) && (l.parrain === null || voitClient(a, l.parrain)));
  return { ...v, lignes, totaux: totauxParrainages(lignes), suspendus: v.suspendus?.filter((c) => voitClient(a, c)) ?? null };
}
