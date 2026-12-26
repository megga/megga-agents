// Les outils du clone et de l'agent d'accueil : leur description pour le modèle, leur domaine et leur genre pour la
// décision d'autonomie. Leur exécution est dans l'instance (instance.ts), qui seule touche aux données.

import type { OutilDef } from "../../commun/modele";
import { SERVICES as TOUS } from "../../commun/relais";
import type { Domaine, DOMAINES_CURSEUR, Genre, NiveauAutonomie } from "./autonomie";
import type { Frequence } from "./routines";
import type { ChampVu } from "./tiers";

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
    description: "Send an email from the user's mailbox, written as the user. May wait for the user's approval. With attachments, it always waits for it.",
    // Les pièces jointes (sous-lot W4) : des documents déjà gardés par l'agent qui envoie, par leur numéro (documents.ts).
    schema: objet(
      {
        a: texte("Recipient email address"),
        sujet: texte("Subject"),
        corps: texte("Body"),
        en_reponse_a: { type: "integer" },
        pieces: { type: "array", items: { type: "integer" }, maxItems: 3, description: "Numbers of the user's stored documents to attach (pdf, png, jpeg or csv; at most 3)" },
      },
      ["a", "sujet", "corps"],
    ),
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
  // C4.2c : étiqueter un mail, modifier un événement, répondre à une invitation.
  {
    nom: "etiqueter_mail",
    description: "Add a label to an email (the label is created if it does not exist).",
    schema: objet({ id: { type: "integer" }, etiquette: texte("Label name, short") }, ["id", "etiquette"]),
    domaine: "mails",
    genre: "agir",
  },
  {
    nom: "modifier_evenement",
    description: "Change the title or the time of a calendar event listed by voir_agenda. Its guests are told by the calendar. May wait for the user's approval.",
    schema: objet({ id: { type: "integer" }, titre: texte("New title"), debut: texte("New ISO date-time"), fin: texte("New ISO date-time") }, ["id"]),
    domaine: "agenda",
    // Un événement peut avoir des invités, que Google prévient : toujours un envoi, jamais une action sans tiers.
    genre: "envoyer",
  },
  {
    nom: "repondre_invitation",
    description: "Answer an invitation listed by voir_agenda: accepted, declined or tentative. The organizer is told by the calendar. May wait for the user's approval.",
    schema: objet({ id: { type: "integer" }, reponse: { type: "string", enum: ["accepted", "declined", "tentative"] } }, ["id", "reponse"]),
    domaine: "agenda",
    genre: "envoyer",
  },
  {
    nom: "retenir",
    description: "Remember a lasting fact about the user that they told or confirmed. Never call it for a request to forget someone.",
    schema: objet(
      {
        fait: texte("One clear sentence"),
        personne: texte("Full name, if the user names someone; never for someone they want forgotten, or say is no longer something to them. If they no longer want to write to someone, save that sentence without it"),
        courriel: texte("Their email, if the user wrote it"),
        lien: texte("Who they are to the user now, if said: only the few words for it, copied exactly from the message, never translated; leave out what they no longer are"),
      },
      ["fait"],
    ),
    domaine: "memoire",
    genre: "agir",
  },
];

/** Le tri d'un mail reçu : chercher, lire, archiver. Jamais écrire, ni dans la mémoire ni à quelqu'un. */
export const OUTILS_TRI: DefOutil[] = OUTILS_CLONE.filter((o) => ["chercher_mails", "lire_mail", "archiver_mail"].includes(o.nom));

/** Les comptes que l'agent d'accueil peut proposer de brancher : le titulaire les branche lui-même (comptes.ts). */
export const SERVICES = TOUS;
export const ETAPES = ["connaissance", "comptes", "portrait", "autonomie"] as const;
const NIVEAU = { type: "string", enum: ["observer", "proposer", "agir"] };
const DOMAINE = { type: "string", enum: ["mails", "agenda", "administratif"] };
const GENRE_PORTRAIT = { type: "string", enum: ["fait", "personne", "regle", "mission"] };

/**
 * Ce que l'agent d'accueil fait apparaître dans la conversation, avec sa réponse : des genres et des identifiants
 * seulement. L'app lit le reste (le portrait, les comptes, le curseur) au moment de l'afficher.
 */
export type Carte =
  | { genre: "compte"; service: (typeof SERVICES)[number] }
  | { genre: "mission"; id: number }
  | { genre: "portrait" }
  | { genre: "autonomie"; domaine: (typeof DOMAINES_CURSEUR)[number]; suggestion: NiveauAutonomie }
  /**
   * Une application à connecter, proposée par le clone dans la conversation (tiers.ts) : l'app lit son état dans /outils. Une
   * application à clé (26.8) : ses champs et sa page d'accord, ajoutés à la lecture ; `adresse_c`, l'adresse du site gardée
   * chiffrée, lue en `adresse` (sans « https:// »), jamais rendue chiffrée.
   */
  | { genre: "connexion"; service: string; nom: string; logo?: string; chezApplication?: true; parCle?: true; accord?: true; champs?: ChampVu[]; adresse?: string; adresse_c?: string }
  /** Une demande arrêtée par le titulaire (lot G, arret.ts) : des nombres, jamais un texte. */
  | { genre: "arret"; tache: string; faites: number; attente: number; incertaines: number; annules: number }
  /**
   * Une question à choix posée par le modèle (lot G, question.ts). Gardée avec son rang dans la demande et `choix_c` seulement
   * (la question et ses options, chiffrées) ; lue (lectures.ts) avec la question, ses options, son état et l'option choisie.
   */
  | { genre: "choix"; tache: string; rang?: number; choix_c?: string; question?: string; options?: string[]; etat?: "attend" | "choisie" | "close"; choisie?: number }
  /**
   * Une routine proposée dans la conversation (routines-proposees.ts). Gardée avec son identifiant seulement ; lue (lectures.ts)
   * avec son titre, son agent, sa fréquence, le fuseau du titulaire, sa prochaine occurrence (ISO), son état et sa borne.
   */
  | { genre: "routine"; id: number; titre?: string; agent?: number; frequence?: Frequence; fuseau?: string; prochaine?: string | null; etat?: "attente" | "acceptee" | "refusee" | "close"; borne?: "jour" | "mois" }
  /**
   * Une tâche que le clone a confiée à un agent (confiee.ts). Gardée avec son agent, son état et `confiee_c` seulement (l'objet,
   * la demande et la réponse, chiffrés) ; lue (lectures.ts) avec ces trois textes, jamais son chiffré.
   */
  | { genre: "confiee"; agent: number; etat: "finie" | "arretee" | "interrompue"; confiee_c?: string; objet?: string; demande?: string; reponse?: string }
  /** Le plafond des routines atteint quand le modèle en proposait une : aucune carte de routine, celle-ci à la place. */
  | { genre: "routines_pleines" };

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
    description: "Record a chore the user dislikes. Returns its number, for proposer_mission.",
    schema: objet({ description: texte("The chore, in the user's words"), domaine: DOMAINE, frequence: texte("How often, if said: daily, weekly, monthly...") }, ["description", "domaine"]),
    domaine: "memoire",
    genre: "agir",
  },
  {
    nom: "noter_regle",
    description: "Record a firm rule the user states (something never or always to do).",
    schema: objet({ texte: texte("The rule, as the user said it"), domaine: DOMAINE }, ["texte"]),
    domaine: "memoire",
    genre: "agir",
  },
  {
    nom: "proposer_compte",
    description: "Show the user a button to connect one of their accounts. Propose only accounts that serve a chore they named.",
    schema: objet({ service: { type: "string", enum: [...SERVICES] } }, ["service"]),
    domaine: "memoire",
    genre: "agir",
  },
  {
    nom: "proposer_mission",
    description: "Turn a recorded chore into a mission the clone will take over, shown as a card the user accepts or declines.",
    schema: objet(
      { corvee: { type: "integer", description: "The chore number from noter_corvee" }, mission: texte("What the clone will do, in one short sentence"), autonomie: NIVEAU },
      ["corvee", "mission", "autonomie"],
    ),
    domaine: "memoire",
    genre: "agir",
  },
  {
    nom: "montrer_portrait",
    description: "Show the user their portrait (what you recorded) so they can correct it. Returns its lines with their numbers.",
    schema: objet({}, []),
    domaine: "memoire",
    genre: "lire",
  },
  {
    nom: "corriger_portrait",
    description: "Correct or delete one line of the portrait, as the user asked.",
    schema: objet({ genre: GENRE_PORTRAIT, id: { type: "integer" }, valeur: texte("The corrected value"), supprimer: { type: "boolean" } }, ["genre", "id"]),
    domaine: "memoire",
    genre: "agir",
  },
  {
    nom: "proposer_autonomie",
    description: "Show the autonomy slider of a domain (observe, propose, act and report), with your suggestion.",
    schema: objet({ domaine: DOMAINE, suggestion: NIVEAU }, ["domaine", "suggestion"]),
    domaine: "memoire",
    genre: "agir",
  },
  {
    nom: "passer_etape",
    description: "Move the onboarding to its next step.",
    schema: objet({ etape: { type: "string", enum: [...ETAPES] } }, ["etape"]),
    domaine: "memoire",
    genre: "agir",
  },
  {
    nom: "terminer_accueil",
    description: "End the onboarding when the user has seen their portrait, or wants to stop.",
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
