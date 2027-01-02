import "server-only";
import { Refus } from "@/lib/agents";
import { atelier, atelierBranche } from "./atelier";
import { aLaPorte, clonesBranches } from "./clones";
import { dateDe, FOURNISSEURS, type IdFournisseur, type Recharge, type Solde, type UniteSolde } from "./soldes-vue";
import { TCA } from "./textes-clones";
import { TV } from "./textes-vue";

// Les soldes des fournisseurs de la page Santé (toile Console MEGGA, Sante.dc.html, bloc Soldes), assemblés côté serveur de
// deux sources que le navigateur ne voit jamais : l'atelier (GET /fournisseurs/soldes, deux fournisseurs lus chez eux) et la
// porte du clone (le solde du troisième, estimé : les recharges saisies par l'équipe moins la dépense comptée par MEGGA).
// Une source muette, absente ou illisible ne fait jamais une page en erreur : ses fournisseurs sont « indisponibles ».

type Env = Record<string, string | undefined>;

/**
 * La part restante, en pour cent, sous laquelle un solde est bas. La toile dit que cette valeur viendra un jour des Règles des
 * alertes ; elle est écrite ici une fois.
 */
export const SEUIL_BAS_POUR_CENT = 10;

/** Les chemins de la porte : ses routes d'administration sont sous /interne/admin (clone/src/index.ts, routeAdmin). */
export const CHEMIN_SOLDE_ESTIME = "/interne/admin/soldes/google";
export const CHEMIN_RECHARGES = "/interne/admin/soldes/google/recharges";

/** La porte répond vite ou pas du tout : une page de santé n'attend pas une brique muette (atelier-sante.ts : 4 s). */
const ATTENTE_PORTE_MS = 4_000;

/**
 * L'état d'un solde, d'après ce qui reste et sa référence. indisponible : rien de lu. vide : plus rien (ou moins). bas : moins
 * de SEUIL_BAS_POUR_CENT de la référence (strictement) ; sans référence, rien ne dit que c'est peu. bon : le reste.
 */
export function etatSolde(restant: number | null, reference: number | null): "bon" | "bas" | "vide" | "indisponible" {
  if (restant === null) return "indisponible";
  if (restant <= 0) return "vide";
  // Sans division : « 10 sur 100 » reste bon, quelles que soient les décimales des flottants.
  if (reference !== null && reference > 0 && restant * 100 < SEUIL_BAS_POUR_CENT * reference) return "bas";
  return "bon";
}

/** Les fournisseurs à regarder : un solde bas, vide ou indisponible compte parmi les points de la page. */
export function compterAlertes(soldes: readonly Solde[]): number {
  return soldes.filter((s) => s.etat === "bas" || s.etat === "vide" || s.etat === "indisponible").length;
}

const UNITES: readonly UniteSolde[] = ["USD", "caracteres"];
/** Ce que chaque fournisseur compte, quand sa source ne le dit pas bien. */
const UNITE_PAR_DEFAUT: Record<IdFournisseur, UniteSolde> = { telnyx: "USD", elevenlabs: "caracteres", google: "USD" };

const nombre = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

const jour = (v: unknown): string | null => (typeof v === "string" && dateDe(v) ? v : null);

const objet = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Un solde vérifié champ par champ : un nombre fini ou null, un jour qui existe ou null, une unité connue ou celle du fournisseur. */
function solde(id: IdFournisseur, lu: Record<string, unknown> | null, estime: boolean): Solde {
  const restant = nombre(lu?.restant);
  const reference = restant === null ? null : nombre(lu?.reference);
  const unite = UNITES.find((u) => u === lu?.unite) ?? UNITE_PAR_DEFAUT[id];
  return {
    id,
    nom: TV.soldes.noms[id],
    unite,
    restant,
    reference,
    estime,
    remiseAZero: restant === null ? null : jour(lu?.remise_a_zero),
    etat: etatSolde(restant, reference),
  };
}

/**
 * Les trois soldes dans l'ordre de l'écran, d'après la réponse de l'atelier et celle de la porte (null : la source n'a pas
 * répondu). Un fournisseur que l'atelier ne nomme pas est indisponible.
 * Le solde estimé sans recharge saisie (la porte répond, restant null, aucune recharge) est « pas estimé » : un anneau vide et
 * le « + », sans mot d'état. Si la porte se tait, ou dit une recharge sans en donner le reste, il est indisponible.
 */
export function assembler(deLAtelier: unknown, deLaPorte: unknown): Solde[] {
  const liste = objet(deLAtelier)?.fournisseurs;
  const lus = Array.isArray(liste) ? liste.map(objet) : [];
  const deAtelier = (id: IdFournisseur) => lus.find((x) => x?.id === id) ?? null;
  const porte = objet(deLaPorte);
  return FOURNISSEURS.map((id) => {
    if (id !== "google") return solde(id, deAtelier(id), false);
    const s = solde(id, porte, true);
    const vierge = porte !== null && s.restant === null && porte.recharges === 0;
    return vierge ? { ...s, etat: "pas_estime" as const } : s;
  });
}

/** Une source qui ne répond pas laisse une trace (jamais son adresse ni sa clé) et se lit comme absente. */
const muette = (source: string) => () => {
  console.error(`soldes : ${source} ne répond pas`);
  return null;
};

/**
 * Les trois soldes, lus maintenant : jamais une exception. Une source non branchée est absente sans bruit, une source muette
 * ou qui refuse aussi ; leurs fournisseurs sont alors indisponibles.
 */
export async function lireSoldes(env: Env = process.env): Promise<Solde[]> {
  const [deLAtelier, deLaPorte] = await Promise.all([
    atelierBranche() ? atelier.soldes().catch(muette("l'atelier")) : null,
    clonesBranches(env) ? aLaPorte<unknown>(CHEMIN_SOLDE_ESTIME, undefined, env, undefined, ATTENTE_PORTE_MS).catch(muette("la porte")) : null,
  ]);
  return assembler(deLAtelier, deLaPorte);
}

/** Saisit une recharge à la porte : { montant, date AAAA-MM-JJ } ; la porte la valide aussi et rend le solde estimé (201). */
export async function saisirRecharge(r: Recharge, env: Env = process.env): Promise<void> {
  if (!(await aLaPorte<unknown>(CHEMIN_RECHARGES, { montant: r.montant, date: r.date }, env))) throw new Refus(502, TCA.porteMuette);
}
