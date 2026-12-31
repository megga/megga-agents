import { estDevise } from "./admin/argent-devises";

// Les forfaits qu'une entreprise peut demander depuis son espace (atelier/routes_forfaits.py, /clients/{id}/offres), dans sa
// devise : jamais le prix visé, le coût ni la marge de MEGGA. Une demande ne change ni son abonnement ni son paiement.

export type Rythme = "mensuel" | "annuel";
export type DemandeForfait = { forfait: string; rythme: Rythme; /** Secondes. */ quand: number };
/** La sienne porte le nom du forfait, même s'il n'est plus proposé. */
export type MaDemande = DemandeForfait & { nom: string };
export type Offre = {
  id: string;
  nom: string;
  conversations: number;
  /** Le prix d'un mois, payé au mois ou à l'année. */
  prix: Record<Rythme, number>;
};
export type Offres = { devise: string; actuel: { forfait: string; rythme: Rythme } | null; demande: MaDemande | null; forfaits: Offre[] };

const objet = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : null);
const estRythme = (v: unknown): v is Rythme => v === "mensuel" || v === "annuel";
const positif = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const estForfait = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9][a-z0-9-]{1,39}$/.test(v);

/** Le forfait et le rythme demandés, seuls ; null : rien d'admis. */
export function demandeRecue(x: unknown): { forfait: string; rythme: Rythme } | null {
  const o = objet(x);
  return o && estForfait(o.forfait) && estRythme(o.rythme) ? { forfait: o.forfait, rythme: o.rythme } : null;
}

/** La réponse de l'atelier, champ par champ ; null : illisible (un atelier d'avant). */
export function offresLues(v: unknown): Offres | null {
  const o = objet(v);
  if (!o || !estDevise(o.devise) || !Array.isArray(o.forfaits)) return null;
  const forfaits = o.forfaits.flatMap((x): Offre[] => {
    const f = objet(x), prix = objet(f?.prix);
    if (!f || !estForfait(f.id) || typeof f.nom !== "string" || !positif(f.conversations) || !positif(prix?.mensuel) || !positif(prix?.annuel)) return [];
    return [{ id: f.id, nom: f.nom, conversations: f.conversations, prix: { mensuel: prix.mensuel, annuel: prix.annuel } }];
  });
  const d = demandeRecue(o.demande), quand = objet(o.demande)?.quand, nom = objet(o.demande)?.nom;
  return { devise: o.devise, actuel: demandeRecue(o.actuel), demande: d && positif(quand) ? { ...d, quand, nom: typeof nom === "string" ? nom : d.forfait } : null, forfaits };
}
