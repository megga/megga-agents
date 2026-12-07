import { ecrire, lire, RefusChamps, type Corps } from "./atelier";
import { estObjet } from "./champs";
import { TA } from "./textes";

// Les appels de l'atelier propres à l'écran Entreprises (toile Console MEGGA, 06.12.2026), qui existaient côté atelier sans
// être branchés dans la console : le parrainage d'un client (atelier/routes_parrainage.py) et ses applications
// (atelier/routes_propositions.py). Lus comme les autres (gardés 20 s), écrits sans garde.

const c = (id: string) => `/clients/${encodeURIComponent(id)}`;

/** Une application que MEGGA propose, et si le client l'a connectée. */
export type Application = { id: string; titre: string; description: string; connectee: boolean };

/** Les applications d'un client, lues telles que l'atelier les rend ; ce qui n'en a pas la forme est écarté. */
export function applicationsDe(v: unknown): Application[] {
  const l = estObjet(v) && Array.isArray(v.outils) ? v.outils : [];
  return l.flatMap((o: unknown) =>
    estObjet(o) && typeof o.id === "string" && typeof o.titre === "string"
      ? [{ id: o.id, titre: o.titre, description: typeof o.description === "string" ? o.description : "", connectee: o.branche === true }]
      : [],
  );
}

/**
 * Le refus d'un appel qui passe par le service des connecteurs : sa phrase le nomme ; à l'écran, la phrase générale. Les
 * autres refus (404 : outil inconnu) gardent la leur.
 */
export function sansNomDeService<T>(lecture: Promise<T>): Promise<T> {
  return lecture.catch((e: unknown) => {
    if (e instanceof RefusChamps && e.statut === 502) throw new RefusChamps(502, TA.erreurInterne);
    throw e;
  });
}

export const atelierEntreprises = {
  parrainage: (id: string) => lire<Corps>(`${c(id)}/parrainage`),
  changerCodeParrainage: (id: string) => ecrire<Corps>(`${c(id)}/parrainage/code`, "POST"),
  /** Rattacher le client à un parrain par son code (PUT /clients/{id}/parrain), tant qu'il n'a ni parrain ni paiement. */
  rattacherParrain: (id: string, code: string) => ecrire<Corps>(`${c(id)}/parrain`, "PUT", { code }),
  applications: (id: string) => sansNomDeService(lire<Corps>(`${c(id)}/outils`)).then(applicationsDe),
  lienApplication: (id: string, outil: string) =>
    sansNomDeService(ecrire<{ client: string; outil: string; lien: string; expire?: unknown }>(`${c(id)}/outils/${encodeURIComponent(outil)}/lien`, "POST", {})),
};
