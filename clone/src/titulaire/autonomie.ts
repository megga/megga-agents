// Le curseur d'autonomie et la décision avant chaque action vivent dans commun/autonomie.ts : un agent d'entreprise s'en sert
// aussi. Ce fichier les rend sous leur ancien chemin, par une liste nommée : ce qu'un titulaire n'a pas à connaître n'y est pas.

export {
  autonomieDeDepart, CLES_DECISION, decider, distance, DOMAINES, DOMAINES_CURSEUR, GENRES, NIVEAUX, niveauxDuCurseur, normaliser, positionDuCurseur, termesDuMotif,
  type Action, type Autonomie, type CleDecision, type Decision, type Domaine, type Genre, type NiveauAutonomie, type RegleDure,
} from "../../commun/autonomie";
