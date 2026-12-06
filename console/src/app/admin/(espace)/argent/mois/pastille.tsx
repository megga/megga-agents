import { couleurPastille, initiales } from "@/lib/admin/argent-ecran";

/** La pastille d'une entreprise (toile, .aq-logo) : ses initiales sur sa couleur pleine, la même pour le même nom. */
export function Pastille({ nom, petite = false }: { nom: string; petite?: boolean }) {
  return (
    <span aria-hidden className={"ag-logo" + (petite ? " petite" : "")} style={{ background: couleurPastille(nom) }}>
      {initiales(nom)}
    </span>
  );
}
