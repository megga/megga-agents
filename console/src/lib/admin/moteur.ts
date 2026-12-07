import "server-only";
import { voitClient, type Acces } from "./acces";
import { atelier, type FiltresMoteur, type JournalMoteur } from "./atelier";

// L'onglet Moteur du journal (toile Console MEGGA, Journal.dc.html) : les événements du moteur de tous les clients, lus dans
// l'atelier (atelier/moteur.py). Même périmètre que l'onglet Équipe (journal.ts, conditions) : un membre limité à une liste
// n'y lit que les événements de ses clients et ses propres gestes ; la base de l'atelier (« :atelier ») n'est pas pour lui.

/** Les filtres de l'écran ; le périmètre ne vient jamais de l'appelant, il se lit dans l'accès du membre. */
export type FiltresMoteurEcran = Omit<FiltresMoteur, "perimetre" | "membre">;

/** Ce que l'atelier reçoit pour ce membre : ses filtres, et son périmètre s'il est limité à une liste. */
export function filtresDe(a: Acces, f: FiltresMoteurEcran): FiltresMoteur {
  if (a.perimetre === "tous") return { ...f };
  // Une entreprise choisie hors du périmètre ne passe pas ; une liste vide ne laisse rien passer, comme dans l'onglet Équipe.
  return { ...f, ...(f.clients ? { clients: f.clients.filter((c) => voitClient(a, c)) } : {}), perimetre: [...a.perimetre], membre: a.utilisateur };
}

/** Le journal du moteur tel que ce membre le voit (le droit journal.voir est vérifié par l'appelant, comme pour l'onglet Équipe). */
export function lireMoteur(a: Acces, f: FiltresMoteurEcran = {}): Promise<JournalMoteur> {
  return atelier.moteur(filtresDe(a, f));
}
