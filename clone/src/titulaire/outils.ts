// Les outils du clone et de l'agent d'accueil : leur description pour le modèle, leur domaine et leur genre pour la
// décision d'autonomie. Leur exécution est dans l'instance (instance.ts), qui seule touche aux données.

import type { OutilDef } from "../../commun/modele";
import type { Domaine, Genre } from "./autonomie";

const objet = (proprietes: Record<string, unknown>, requis: string[]) => ({ type: "object", properties: proprietes, required: requis, additionalProperties: false });
const texte = (description: string) => ({ type: "string", description });

export interface DefOutil extends OutilDef {
  domaine: Domaine;
  /** Le genre de l'action ; une fonction quand il dépend de l'entrée (un événement avec des invités part vers des tiers). */
  genre: Genre | ((entree: Record<string, unknown>) => Genre);
}

export const OUTILS_CLONE: DefOutil[] = [
  {
    nom: "chercher_mails",
    description: "Search the user's mailbox. Returns id, from, to, subject, date and the first lines of each email.",
    schema: objet({ requete: texte("Words to look for"), de: texte("Sender name or email"), non_lus: { type: "boolean" } }, []),
    domaine: "mails",
    genre: "lire",
  },
  {
    nom: "lire_mail",
    description: "Read one email in full.",
    schema: objet({ id: { type: "integer" } }, ["id"]),
    domaine: "mails",
    genre: "lire",
  },
  {
    nom: "envoyer_mail",
    description: "Send an email from the user's mailbox, written as the user. May wait for the user's approval.",
    schema: objet({ a: texte("Recipient email address"), sujet: texte("Subject"), corps: texte("Body"), en_reponse_a: { type: "integer" } }, ["a", "sujet", "corps"]),
    domaine: "mails",
    genre: "envoyer",
  },
  {
    nom: "archiver_mail",
    description: "Archive an email.",
    schema: objet({ id: { type: "integer" } }, ["id"]),
    domaine: "mails",
    genre: "agir",
  },
  {
    nom: "voir_agenda",
    description: "List the user's calendar events between two ISO dates.",
    schema: objet({ du: texte("ISO date"), au: texte("ISO date") }, ["du", "au"]),
    domaine: "agenda",
    genre: "lire",
  },
  {
    nom: "creer_evenement",
    description: "Create a calendar event. With guests, an invitation is sent to them.",
    schema: objet({ titre: texte("Title"), debut: texte("ISO date-time"), fin: texte("ISO date-time"), avec: { type: "array", items: { type: "string" } } }, ["titre", "debut", "fin"]),
    domaine: "agenda",
    genre: (e) => (Array.isArray(e.avec) && e.avec.length ? "envoyer" : "agir"),
  },
  {
    nom: "retenir",
    description: "Remember a lasting fact about the user that they told or confirmed.",
    schema: objet({ fait: texte("One clear sentence") }, ["fait"]),
    domaine: "memoire",
    genre: "agir",
  },
];

/** Le tri d'un mail reçu : chercher, lire, archiver. Jamais écrire, ni dans la mémoire ni à quelqu'un. */
export const OUTILS_TRI: DefOutil[] = OUTILS_CLONE.filter((o) => ["chercher_mails", "lire_mail", "archiver_mail"].includes(o.nom));

export const OUTILS_ACCUEIL: DefOutil[] = [
  {
    nom: "noter_fait",
    description: "Record a fact about the user (work, city, family, languages...).",
    schema: objet({ attribut: texte("What it is about, in a few words"), valeur: texte("The fact"), sensible: { type: "boolean" } }, ["attribut", "valeur"]),
    domaine: "memoire",
    genre: "agir",
  },
  {
    nom: "noter_personne",
    description: "Record a person who matters to the user.",
    schema: objet({ nom: texte("Full name"), courriel: texte("Email, if given"), lien: texte("Relation to the user"), tutoiement: { type: "boolean" } }, ["nom"]),
    domaine: "memoire",
    genre: "agir",
  },
  {
    nom: "noter_corvee",
    description: "Record a chore the user dislikes; it becomes a proposed mission.",
    schema: objet({ description: texte("The chore"), domaine: { type: "string", enum: ["mails", "agenda", "administratif"] } }, ["description", "domaine"]),
    domaine: "memoire",
    genre: "agir",
  },
  {
    nom: "noter_regle",
    description: "Record a firm rule the user states (something never or always to do).",
    schema: objet({ texte: texte("The rule, as the user said it"), domaine: { type: "string", enum: ["mails", "agenda", "administratif"] } }, ["texte"]),
    domaine: "memoire",
    genre: "agir",
  },
  {
    nom: "terminer_accueil",
    description: "End the onboarding interview when you know enough.",
    schema: objet({}, []),
    domaine: "memoire",
    genre: "agir",
  },
];

export function genreDe(o: DefOutil, entree: Record<string, unknown>): Genre {
  return typeof o.genre === "function" ? o.genre(entree) : o.genre;
}

/** La forme envoyée à la passerelle : sans domaine ni genre. */
export const pourModele = (l: DefOutil[]): OutilDef[] => l.map(({ nom, description, schema }) => ({ nom, description, schema }));
