// Après chaque essai : les bases qu'il a ouvertes se ferment (une base Postgres d'essai est supprimée).
// connection() (next/server) n'a de sens que dans une requête servie par Next : les routes et les gardes l'appellent en premier
// pour n'être jamais pré-rendues à la construction. Les essais les appellent hors de Next : connection() n'y attend rien.
import { afterEach, vi } from "vitest";
import { fermerBasesOuvertes } from "./moteurs";

vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));

afterEach(fermerBasesOuvertes);
