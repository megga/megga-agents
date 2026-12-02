import "server-only";
import { peut, voitReglesAlertes, type Acces } from "./acces";
import { atelier, atelierBranche, gardee } from "./atelier";

// Le préchauffage de l'atelier : quand la coquille de l'admin se rend (une ouverture, pas un clic), les lectures que les
// sections du membre feront à leur arrivée partent derrière, pour que le clic suivant les trouve gardées (lire, atelier.ts).
// Seulement celles de ses droits, et seulement des lectures qui ne réveillent aucun conteneur de client : la liste (annuaire et
// état des objets de la porte), le relevé chiffré, les abonnements (calculés sur le relevé), les alertes envoyées (base de
// l'atelier), le catalogue (fixe). Une lecture déjà gardée est laissée telle quelle : ni appel, ni relecture ; le clic qui la
// demandera la relira derrière s'il le faut (lire).

type Lecture = "clients" | "catalogue" | "releves1" | "releves30" | "releves31" | "abonnements" | "alertes";

/** Chaque lecture : son chemin dans l'atelier (celui de lire), et l'appel. */
const LIRE: Record<Lecture, [string, () => Promise<unknown>]> = {
  clients: ["/clients", () => atelier.clients()],
  catalogue: ["/catalogue", () => atelier.catalogue()], // le dossier d'un client
  releves1: ["/releves?jours=1", () => atelier.releves(1)], // la liste des Clients
  releves30: ["/releves?jours=30", () => atelier.releves(30)], // la Vue d'ensemble, sur 30 jours d'abord (page.tsx)
  releves31: ["/releves?jours=31", () => atelier.releves(31)], // le mois en cours d'Argent
  abonnements: ["/abonnements", () => atelier.payants()], // Argent
  alertes: ["/alertes", () => atelier.alertesEnvoyees()], // les Réglages
};

/** Les lectures que les sections ouvertes au membre font à leur arrivée, sans doublon. */
export function lecturesDe(a: Acces): Lecture[] {
  const l = new Set<Lecture>();
  if (peut(a, "clients.voir")) for (const x of ["clients", "releves30", "releves1", "catalogue"] as const) l.add(x);
  if (peut(a, "couts.voir")) for (const x of ["abonnements", "clients", "releves31"] as const) l.add(x);
  if (voitReglesAlertes(a)) l.add("alertes");
  return [...l];
}

/** Lance les lectures du membre qui manquent ; ne lève jamais (un refus n'est pas gardé, la page le dira à son tour). */
export async function prechauffer(a: Acces): Promise<void> {
  if (!atelierBranche()) return;
  const manquent = lecturesDe(a).filter((x) => !gardee(LIRE[x][0]));
  await Promise.allSettled(manquent.map((x) => LIRE[x][1]()));
}
