import { poppins } from "@/app/admin/police";
import { HABITS_COMPTE } from "@/components/clone/styles";
import type { HabitsCompte } from "@/components/compte/habits";

// L'habit des gestes du compte dans l'espace d'une entreprise : celui du logiciel. Une fenêtre s'ouvre hors de la page : elle
// porte elle-même les couleurs et la police (espace.css, .esp-fenetre). Le titre d'une carte redirait celui de sa page : masqué.
const FENETRE = `esp esp-fenetre ${poppins.variable} `;

export const HABITS_ESPACE: HabitsCompte = {
  ...HABITS_COMPTE,
  titre: "hidden",
  fenetre: FENETRE + HABITS_COMPTE.fenetre,
  fenetrePreuve: FENETRE + HABITS_COMPTE.fenetrePreuve,
};
