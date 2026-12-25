import "server-only";
import { randomUUID } from "node:crypto";
import type { Base } from "./donnees/base";

export type Agent = {
  id: string;
  prenom: string;
  metier: string;
  couleur: number;
  yeux: number;
  epingle: boolean;
  creeLe: string;
};

// Des champs écrits à part, jamais `constructor(public statut…)` : Node ne lit que du TypeScript dont il peut effacer les
// types (npm run admin:inviter importe ce fichier), et tsconfig.json le garde par erasableSyntaxOnly.
export class Refus extends Error {
  statut: number;
  constructor(statut: number, message: string) {
    super(message);
    this.statut = statut;
  }
}

type Ligne = { id: string; prenom: string; metier: string; couleur: number; yeux: number; epingle: number; cree_le: string };

function versAgent(l: Ligne): Agent {
  return { id: l.id, prenom: l.prenom, metier: l.metier, couleur: l.couleur, yeux: l.yeux, epingle: !!l.epingle, creeLe: l.cree_le };
}

/** Les agents d'un compte, le plus récent d'abord (sa fiche dans l'admin, lib/admin/comptes.ts). */
export async function lister(b: Base, utilisateur: string): Promise<Agent[]> {
  const lignes = await b.tous<Ligne>("SELECT * FROM agent WHERE utilisateur = ? ORDER BY cree_le DESC, id DESC", utilisateur);
  return lignes.map(versAgent);
}

/** Range un agent dans un compte. Aucun écran ne s'en sert plus : seulement les essais de la route des agents (api/copilotkit). */
export async function creer(b: Base, utilisateur: string, { prenom, metier }: { prenom: string; metier: string }, maintenant = new Date()): Promise<Agent> {
  const agent: Agent = { id: "ag_" + randomUUID().replace(/-/g, "").slice(0, 20), prenom, metier, couleur: 0, yeux: 0, epingle: false, creeLe: maintenant.toISOString() };
  await b.ecrire("INSERT INTO agent (id, utilisateur, prenom, metier, cree_le) VALUES (?, ?, ?, ?, ?)", agent.id, utilisateur, prenom, metier, agent.creeLe);
  return agent;
}
