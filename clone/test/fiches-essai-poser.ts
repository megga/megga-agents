// Pose les fiches d'essai dans l'export, avant que la passerelle d'essai ne le lise (test/passerelle-essai.ts).

import livre from "../commun/regles.json";
import type { Fiche } from "../commun/regles-pays";
import { FICHES } from "./fiches-essai";

(livre.fiches as Fiche[]).push(...FICHES);
