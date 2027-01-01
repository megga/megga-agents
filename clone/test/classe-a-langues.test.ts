// La santé et le droit en classe A au même niveau en français, anglais, allemand et italien (passerelle/src/classes.ts,
// CONCEPTS_A) : les messages des clients, les faits du titulaire, ses propres mots. Les mots ambigus, dans chaque langue,
// restent hors de la classe A : un faux positif renvoie toute une tâche aux modèles maison, ou bloque une action (contientA).
// Les choix de Julien (PR 648) : le dentiste, le kiné et l'allergie en A ; le notaire, la poursuite pour dettes et les
// primes d'assurance maladie en B ; le métier dit du titulaire n'est pas sensible pour ses seuls noms de métier.

import { describe, expect, it } from "vitest";
import { CONCEPTS_A, CONCEPTS_MOTS, classer, contientA, contientAMetier, lectures, lectureVocabulaire, motifConcept } from "../passerelle/src/classes";
import { AUTRE_CHOSE, D_UNE_PERSONNE } from "./phrases-personnes";
import { appel, inscrire, type Json } from "./c3-outils";

type Code = "fr" | "en" | "de" | "it";
/** Une langue : ses cas de santé et de droit, qui passent en classe A, et ses mots ambigus, qui n'y passent pas. */
interface Langue {
  sante: string[];
  droit: string[];
  ambigus: string[];
}

const LANGUES: Record<Code, Langue> = {
  fr: {
    sante: [
      // Des métiers, en texte libre : A (le métier dit à l'onboarding, lui, se juge sans ses noms de métier, plus bas).
      "Je suis médecin généraliste.",
      "Je suis kinésithérapeute.",
      "Je suis infirmière à domicile.",
      "Je suis sage-femme à Lausanne.",
      // Messages de clients, faits du titulaire
      "Rendez-vous chez le psychologue.",
      "Mon fils a une ordonnance pour des antibiotiques.",
      "Le chirurgien a reporté l'opération.",
      "Je suis en arrêt maladie jusqu'à lundi.",
      "Il souffre de diabète.",
      "Elle est enceinte de trois mois.",
      "Ma mère est hospitalisée depuis mardi.",
      "Le diagnostic est tombé hier.",
      "Il est en dépression depuis l'été.",
      "Je n'ai pas pu venir pour des raisons de santé.",
      "La caisse maladie ne rembourse pas ma physiothérapie.",
    ],
    droit: [
      "Je suis avocate en droit de la famille.",
      "Juriste chez une fiduciaire.",
      "Le notaire prépare la succession.",
      "Mon divorce est en cours.",
      "Il a été placé en garde à vue.",
      "Le tribunal a rendu son jugement.",
      "J'ai reçu une mise en demeure.",
      "Il a porté plainte contre son voisin.",
      "Une plainte contre X.",
      "Le litige a été porté devant le tribunal.",
      "Elle a fait son testament.",
      "Le casier judiciaire est vierge.",
      "Audience aux prud'hommes le 4 mars.",
    ],
    ambigus: [
      // Un litige commercial, un service client ne sont pas bloqués (choix de Julien, PR 648) ; en justice, si.
      "Le litige avec le fournisseur dure depuis mars.",
      "Rendez-vous jeudi à 10 h pour le devis.",
      // Le droit d'auteur d'un logo : un droit sur un bien, pas une affaire de la personne.
      "Le droit d'auteur du logo est à nous.",
      "Le processus de vente est long.",
      "Le procès-verbal de l'assemblée est prêt.",
      "Le diagnostic immobilier est prêt.",
      "Une dépression atmosphérique arrive.",
      "Les dépressions atmosphériques se succèdent.",
      "Une enceinte Bluetooth pour la salle.",
      "Je suis patient, on verra.",
      "La cure de jouvence du site.",
      "Une salle de sport à Lyon.",
      "Le juge de ligne a levé son drapeau.",
      "Rendez-vous chez le notaire jeudi.",
      "Une succession de réunions cette semaine.",
      "La succession des étapes du projet.",
      "Préparer la succession à la tête de l'entreprise.",
      "3 avocats bien mûrs",
      "Gestion des plaintes clients",
      "gestion des litiges clients (SAV)",
      "Ma prime d'assurance maladie augmente.",
      "Votre contrat LAMal",
      // L'allergie et le burn-out au sens figuré, ou d'une équipe (le catalogue des spécialistes en est plein).
      "Il est allergique à la paperasse.",
      "Prévenir le burn-out des équipes.",
    ],
  },
  en: {
    sante: [
      "I'm a psychotherapist.",
      "I work as a nurse.",
      "Family doctor in Leeds.",
      "Pediatrician and child psychologist.",
      "My doctor prescribed antibiotics.",
      "She was diagnosed with cancer.",
      "He is in hospital since Monday.",
      "I have diabetes.",
      "I'm on sick leave this week.",
      "She is pregnant with twins.",
      "He has a disability.",
    ],
    droit: [
      "I'm a family lawyer.",
      "Paralegal at a small firm.",
      "My divorce lawyer called.",
      "He was arrested last night.",
      "The court hearing is on Monday.",
      "We filed a lawsuit against the landlord.",
      "He was convicted in 2019.",
      "The estate is in probate.",
      "The custody battle is over.",
    ],
    ambigus: [
      "These tools aids the team.",
      "Start your free trial today.",
      "The tennis court is booked.",
      "The food court opens at 10.",
      "The feature is disabled.",
      "Please be patient.",
      "Our sales process is slow.",
      "Object inheritance in Python.",
      "A testament to the team's work.",
      "Crypto custody solutions.",
      "Your securities are held in custody at our bank.",
      "Assets in custody grew 5%.",
      "The judge panel of the contest.",
      "Run the build again.",
      "Meeting with the notary on Friday.",
      "Prices remain depressed this quarter.",
      "Demand is depressed.",
      "A tropical depression is forming.",
      "The first box arrived; the last will arrive Monday.",
      "Parkinson's law applies to every project.",
      "We arrested the decline.",
      "Doctor of Philosophy",
      "health insurance comparison",
      "Pragmatic, allergic to scope creep.",
      "On-call rotations that prevent burnout.",
      "ADHD-friendly focus sessions.",
      "A mechanic biopsy of the game loop.",
    ],
  },
  de: {
    sante: [
      "Ich bin Psychotherapeutin in Bern",
      "Ich arbeite als Pflegefachfrau in der Spitex.",
      "Ich bin Kinderärztin in Zürich.",
      "Hebamme mit eigener Praxis.",
      "Mein Arzt hat mir Antibiotika verschrieben.",
      "Termin beim Hausarzt.",
      "Diagnose: Brustkrebs.",
      "Ich habe Diabetes.",
      "Er hat eine Depression.",
      "Sie ist schwanger.",
      "Er liegt seit Montag im Spital.",
      "Ich bin diese Woche krankgeschrieben.",
      "Er ist krank.",
    ],
    droit: [
      "Ich bin Rechtsanwältin für Familienrecht.",
      "Die Scheidung ist nächste Woche.",
      "Das Gericht hat entschieden.",
      "Mein Anwalt hat die Klage eingereicht.",
      "Er wurde verurteilt.",
      "Der Notar bereitet den Erbvertrag vor.",
      "Das Strafverfahren läuft noch.",
      "Er sitzt in Untersuchungshaft.",
      "Wir treffen uns vor Gericht.",
      "Die Verhandlung am Bezirksgericht ist am Dienstag.",
    ],
    ambigus: [
      "Das Gericht war lecker.",
      "Das Hauptgericht ist Fisch.",
      "Verfahren zur Datensicherung",
      "Ich habe ein Rezept für Apfelkuchen.",
      "Der Prozess der Bestellung dauert zwei Tage.",
      "Die Behandlung der Anfrage dauert.",
      "Er sucht eine Wohnung in Bern.",
      "Wir haben die Kunden besucht und es versucht.",
      "Ein Schwarztee mit Milch, bitte.",
      "Die Entscheidung fällt morgen.",
      "Die Wohnung ist schön eingerichtet.",
      "Das Recht auf Auskunft gilt für alle.",
      "Hautpflege und Gartenpflege im Angebot.",
      "Herr Krebs kommt um 10 Uhr.",
      "Die Anzeige läuft auf Instagram.",
      "Die Fehlerdiagnose am Server ist fertig.",
      "Die Kinderkrankheiten der neuen App sind behoben.",
      "Ich habe mich verschrieben.",
      "Wir treffen uns an der Spitalgasse.",
      "Kunden klagen über lange Lieferzeiten.",
      "Tropische Depression vor Florida.",
      "Es kommt zu Behinderungen auf der A1.",
      "Eine Marke, die der Region verhaftet ist.",
      "Unsere Mitarbeiter sind geschieden aus dem Unternehmen.",
      "Das ist krank.",
      "Termin beim Notar am Freitag.",
      "Die Betreibung ist erledigt.",
      "Krankenkasse wechseln Prämien 2027",
      "Die Krankenkasse zahlt nicht.",
      "LAMal 2027",
      "Er ist allergisch gegen Bürokratie.",
    ],
  },
  it: {
    sante: [
      "Sono medico di base",
      "Sono psicoterapeuta a Lugano.",
      "Sono infermiera.",
      "Fisioterapista a Bellinzona.",
      "Il medico mi ha prescritto un farmaco.",
      "La diagnosi è un tumore.",
      "Ho il diabete.",
      "È in depressione.",
      "È incinta di tre mesi.",
      "È ricoverato in ospedale.",
      "La disabilità di mio figlio.",
    ],
    droit: [
      "Sono avvocata di diritto di famiglia.",
      "Il divorzio è in corso.",
      "Il tribunale ha deciso.",
      "Ho fatto causa al mio ex datore di lavoro.",
      "Il notaio prepara il testamento.",
      "È stato arrestato ieri.",
      "È stato condannato a due anni.",
      "Ho presentato una querela.",
    ],
    ambigus: [
      "Il processo di vendita.",
      "Il processo di produzione è lento.",
      "La cura del giardino in primavera.",
      "La causa del ritardo è il traffico.",
      "La ricetta della torta.",
      "Disabilita la notifica.",
      "Sii paziente, arriva domani.",
      "Il ricovero attrezzi è pieno.",
      "Da notare: il prezzo è cambiato.",
      "La denuncia dei redditi è pronta.",
      "Il costo imputato al progetto.",
      "I costi imputati per centro di costo.",
      "L'importo imputato per il mese di marzo.",
      "Una depressione atmosferica in arrivo.",
      "La sede legale è a Lugano.",
      "L'autista arriva alle 10.",
      "Cerchiamo autisti",
      "Abbiamo avuto un litigio in ufficio.",
      "I giudici del concorso di cucina.",
      "Il giudice di gara ha fischiato.",
      "Il cliente diffida dei pagamenti online.",
      "La famiglia Medici",
      "Appuntamento dal notaio.",
      "cassa malati premi",
      "La cassa malati non rimborsa.",
      "È allergico alla burocrazia.",
    ],
  },
};

/** Les trous comblés après relecture (PR 648), par langue : chacun passe en classe A. */
const TROUS: Record<Code, string[]> = {
  fr: [
    "Le juge d’instruction est saisi.",
    "Une demande de droit d’asile.",
    "Je prends soin de ma santé mentale.",
    "Elle a un trouble anxieux.",
    "J'ai fait un burn-out.",
    "Il est bipolaire.",
    "Mon fils a un TDAH.",
    "Son père est alcoolique.",
    "Il est en cure de désintox.",
    "Elle souffre d'anorexie.",
    "Violence conjugale : la voisine a appelé.",
    "Elle a été victime d'un viol.",
    "Une agression sexuelle.",
    "Il a fait un AVC.",
    "Un infarctus l'an dernier.",
    "J'ai eu le covid.",
    "Dépistage des IST.",
    "Nous sommes en parcours PMA.",
    "Une hépatite B.",
    "Il est aux urgences.",
    "Une biopsie mardi.",
    "Une prise de sang demain.",
    "Rendez-vous chez l'oncologue.",
    "Je vais chez le docteur.",
    "Mon généraliste est absent.",
    "Je suis en arrêt de travail.",
    "Il touche une rente AI.",
    "Le jugement a été rendu.",
    "La cour d'appel a statué.",
    "Il a reçu une assignation en justice.",
    "ordonnance_2026.pdf",
    "certificat_medical.pdf",
    "jugement_divorce.pdf",
    "CertificatMedical.pdf",
  ],
  en: [
    "Mental health days matter.",
    "He has an anxiety disorder.",
    "I'm recovering from burnout.",
    "She is bipolar.",
    "My son has ADHD.",
    "His father is an alcoholic.",
    "He went to rehab.",
    "She has bulimia.",
    "A domestic violence case.",
    "She was raped.",
    "A restraining order was issued.",
    "He had a stroke.",
    "He had a heart attack.",
    "I tested positive for covid.",
    "An STD test.",
    "We are doing IVF.",
    "Hepatitis C.",
    "He's in the ER.",
    "The biopsy came back.",
    "Blood test on Monday.",
    "She sees a cardiologist.",
    "I called my GP.",
    "We're suing the landlord.",
    "We're going to sue them.",
    "He was charged with fraud.",
    "She pleaded guilty.",
    "His probation officer called.",
    "The court ruled against us.",
    "A small claims court date.",
    "He is on trial.",
    "The judge ruled in our favour.",
    "I'm depressed.",
  ],
  de: [
    "Ich gehe zum Psychiater.",
    "Die Psychiaterin hat angerufen.",
    "Ein Kinderpsychiater in Bern.",
    "Termin beim Hautarzt.",
    "Der Nervenarzt sagt nein.",
    "Der Vertrauensarzt prüft.",
    "Der Betriebsarzt kommt.",
    "Er liegt im Kantonsspital.",
    "Sie war im Unispital.",
    "Das Kinderspital ruft an.",
    "Privatklinik in Zug.",
    "Er ist in der Tagesklinik.",
    "Er hat einen Hirntumor.",
    "Schmerzmedikamente nehmen.",
    "Er nimmt Psychopharmaka.",
    "Eine Risikoschwangerschaft.",
    "Mein Strafverteidiger ruft an.",
    "Das Handelsgericht hat entschieden.",
    "Termin am Mietgericht.",
    "Das Schlichtungsverfahren läuft.",
    "Psychische Gesundheit ist wichtig.",
    "Sie hat eine Angststörung.",
    "Er hat ein Burnout.",
    "Er ist bipolar.",
    "Mein Sohn hat ADHS.",
    "Er ist alkoholkrank.",
    "Er war in der Suchtklinik.",
    "Sie ist süchtig.",
    "Er hat eine Alkoholsucht.",
    "Sie hat Magersucht.",
    "Häusliche Gewalt ist ein Thema.",
    "Sie wurde vergewaltigt.",
    "Ein Kontaktverbot wurde verfügt.",
    "Er hatte einen Schlaganfall.",
    "Er hatte einen Herzinfarkt.",
    "Ich hatte Corona.",
    "Eine Geschlechtskrankheit.",
    "Künstliche Befruchtung.",
    "Er hat Hepatitis.",
    "Er ist in der Notaufnahme.",
    "Die Biopsie ist negativ.",
    "Die Blutwerte sind gut.",
    "Termin beim Neurologen.",
    "Ich gehe zum Doktor.",
    "Ich bin arbeitsunfähig.",
    "Er bezieht eine IV-Rente.",
    "Wir lassen uns scheiden.",
    "Das Urteil ist gefallen.",
    "Wir haben Berufung eingelegt.",
    // Les trémas écrits « ae », « oe », « ue »
    "Aerztin in Basel.",
    "Ein aerztliches Zeugnis.",
    "Er sitzt im Gefaengnis.",
    "Seine Invaliditaet.",
    "Termin beim Gynaekologen.",
    "Sie ist pflegebeduerftig.",
  ],
  it: [
    "La disabilita di mio figlio",
    "La disabilita\u0300 di mio figlio.",
    "La salute mentale prima di tutto.",
    "Soffre di un disturbo d'ansia.",
    "Ha avuto un burnout.",
    "È bipolare.",
    "Mio figlio ha l'ADHD.",
    "Suo padre è alcolizzato.",
    "È in un centro di riabilitazione.",
    "Soffre di anoressia.",
    "Un caso di violenza domestica.",
    "È stata vittima di uno stupro.",
    "Un ordine restrittivo.",
    "Ha avuto un ictus.",
    "Ha avuto un infarto.",
    "Ho preso il covid.",
    "Malattie sessualmente trasmissibili.",
    "Fecondazione assistita.",
    "Ha l'epatite.",
    "È al pronto soccorso.",
    "La biopsia è pronta.",
    "Esami del sangue domani.",
    "Dal dermatologo alle 9.",
    "Vado dal dottore.",
    "Mi serve un certificato medico.",
    "La sentenza di primo grado.",
    "Una citazione in giudizio.",
    "È stato denunciato.",
    "Ha precedenti penali.",
    "Ricorso in appello.",
  ],
};

/** Les choix de Julien (PR 648) : en A, le dentiste, le kiné, l'allergie ; en B, l'allergène d'une carte. */
const DECISIONS: Record<Code, { a: string[]; b: string[] }> = {
  fr: { a: ["Rendez-vous chez le dentiste.", "Séance de kiné mardi.", "J'ai une allergie aux arachides.", "Il est allergique aux arachides."], b: ["Liste des allergènes du menu.", "Rendez-vous chez le notaire pour l'acte."] },
  en: { a: ["Dentist appointment at 3.", "Physio on Monday.", "I have a peanut allergy.", "She is allergic to peanuts."], b: ["Allergens are listed on the menu.", "health insurance comparison"] },
  de: { a: ["Termin beim Zahnarzt.", "Physio am Montag.", "Ich habe eine Allergie gegen Nüsse.", "Er ist allergisch gegen Nüsse."], b: ["Allergene auf der Speisekarte.", "Die Betreibung ist erledigt."] },
  it: { a: ["Appuntamento dal dentista.", "Dal fisio alle 18.", "Ho un'allergia alle noci.", "È allergico alle noci."], b: ["Gli allergeni sono indicati nel menù.", "cassa malati premi"] },
};

/**
 * Le métier dit par le titulaire (contientAMetier) : un nom de métier, de lieu ou de domaine ne compte pas quand il désigne
 * son travail (B) ; il compte quand il le désigne comme patient ou justiciable, et tout autre soin ou affaire compte (A).
 */
const METIERS: Record<Code, { b: string[]; a: string[] }> = {
  fr: {
    b: [
      "Je suis médecin",
      "Je suis avocate",
      "Je suis avocate en droit de la famille.",
      "Infirmière en oncologie à l'hôpital",
      "Kinésithérapeute",
      "Dentiste",
      "Médecin - chirurgien",
      "Médecin \u2013 chirurgien",
      "Avocate - droit de la famille",
      "Huissier de justice",
      "Juriste contentieux",
      "Greffière au tribunal",
      "Juge au tribunal de première instance",
      "Avocat, spécialisé en divorce",
      "Infirmière aux urgences",
      "assistante médicale",
      "secrétaire médicale",
      "Fiduciaire spécialisée cabinets médicaux",
      "infirmière à l'hôpital de Sion",
      "Je suis médecin généraliste à Genève.",
    ],
    a: [
      "Infirmière, en arrêt pour un cancer",
      "Je suis médecin, j'ai une dépression",
      "Comptable, suivie en psychiatrie",
      "Comptable, patiente en oncologie",
      "Ingénieur, à l'hôpital depuis mars",
      "Comptable, suivie par un psychiatre depuis 2024",
      "Infirmière suivie en psychiatrie",
      "Avocate, en plein divorce",
      "Comptable, chez le psychiatre chaque semaine",
      "Médecin, mon avocat prépare le divorce",
      // Troisième relecture (PR 648) : seul le métier en tête est retiré, le reste compte.
      "Médecin traité par un psychiatre",
      "Médecin depuis ma sortie de psychiatrie",
      "Infirmière à l'hôpital où je suis soignée",
      "Médecin, clinique où je suis soignée",
      "Infirmière, psychiatrie depuis ma tentative",
      "Médecin, oncologie pour moi depuis mars",
      "Docteur Martin me suit en psychiatrie",
      "Notaire avec antécédents psychiatriques",
      "Médecin; mon fils, psychiatrie depuis mars",
      "Avocat avec une pathologie psychiatrique",
      "Juriste avec un traitement psychiatrique",
      "Avocate en instance de divorce",
      "Avocat en prison",
      "Avocat, tribunal où je suis jugé",
      "Avocate, divorce difficile en cours avec mon mari",
      "Notaire, divorce en cours",
      "Juge de mon divorce",
      "Juriste - contentieux avec mon employeur",
      "Médecin / divorce en cours",
      "Infirmité motrice cérébrale, comptable",
      "Comptable, sous lithium",
      "Comptable, prison depuis 2022",
      "Comptable, suivi psychologique",
      "Comptable, mon casier",
    ],
  },
  en: {
    b: ["I work as a nurse", "Family lawyer", "Psychologist in private practice", "Lawyer handling divorces", "Criminal defense attorney"],
    a: ["Nurse, on sick leave since my surgery", "Lawyer, going through a divorce", "Teacher, currently in a psychiatric clinic", "Teacher, in hospital since March", "Teacher, at the oncologist every week", "Nurse seeing a psychiatrist", "Nurse recently discharged from psychiatry", "Nurse, hospital where I am staying", "Lawyer, psychiatric history", "Lawyer going through my own divorce", "Lawyer, divorce from my husband", "Lawyer, divorce pending", "Nurse, in hospital since March"],
  },
  de: {
    b: [
      "Ich bin Psychotherapeutin in Bern",
      "Ich bin Rechtsanwältin für Familienrecht.",
      "Pflegefachfrau in der Spitex",
      "Kinderärztin am Kantonsspital",
      "Ärztin im Kantonsspital",
      "Strafverteidiger",
      "Medizinische Praxisassistentin",
      "Gefängnisaufseher",
      "Richterin am Bezirksgericht",
      "Fachärztin für Psychiatrie",
    ],
    a: [
      "Pflegefachfrau, seit dem Schlaganfall krankgeschrieben",
      "Lehrer, seit März in der Psychiatrie",
      "Lehrerin, zurzeit in der Rehaklinik",
      "Lehrerin, im Streit um das Sorgerecht",
      "Buchhalter, derzeit in der Suchtklinik",
      "Buchhalter, Strafrecht gegen mich",
      "Lehrer, beim Psychiater seit März",
      "Ich bin Anwältin, im Streit um das Sorgerecht",
      "Arzt nach meiner Zeit in der Psychiatrie",
      "Anwältin mit psychiatrischer Vorgeschichte",
      "Arzt, Psychiatrie seit Januar",
      "Anwalt, Scheidung läuft",
      "Anwaltskosten für meine Scheidung",
      "Arzt, Strafrechtsverfahren läuft",
      "Arzt, Gefängnis seit 2022",
      "Lehrer, Gefängnisstrafe 2019",
      "Comptable, Gefängnisinsasse",
      "Comptable, Justizvollzugsanstalt Lenzburg seit 2021",
    ],
  },
  it: {
    b: ["Sono medico di base", "Sono avvocata di diritto di famiglia.", "Infermiera all'ospedale", "Avvocato divorzista", "Avvocato penalista"],
    a: ["Infermiera, in cura per un tumore", "Insegnante, ricoverata in ospedale", "Contabile, in cura da uno psichiatra", "Insegnante, dal psichiatra ogni settimana", "Avvocata con una storia psichiatrica", "Medico, carcere dal 2022", "Chirurgia al ginocchio a marzo", "Contabile, carcere dal 2022"],
  },
};

/**
 * Des faux positifs relevés à la seconde relecture (PR 648), chacun hors de la classe A, quelle que soit la langue du
 * concept qui trouve le mot : les quatre langues d'un concept forment un seul motif, ses exclusions valent pour toutes.
 */
const EXCLUSIONS: string[] = [
  // Reha : seulement la clinique, le séjour, le centre ; un mot qui commence par « reha » n'en est pas.
  "Let me rehash the plan.",
  "Stop rehashing old ideas.",
  "Rehaussement du mur",
  "Il faut rehausser la clôture.",
  "La réhabilitation énergétique du bâtiment.",
  "The rehabilitation of the site.",
  "We rehabilitate the old mill.",
  "Rehau AG liefert die Rohre.",
  // Une exclusion d'une langue tient contre la même racine d'une autre langue (bipolar, prescriptions).
  "A bipolar transistor.",
  "The bipolar junction transistor.",
  "A bipolar stepper motor.",
  "A bipolar electrode.",
  "Eine bipolare Elektrode.",
  "Les prescriptions techniques du chantier.",
  "Les prescriptions de vente.",
  "Les prescriptions de sécurité.",
  // Une adresse.
  "Rue de l'Hôpital 12, 2000 Neuchâtel",
  "Avenue de l'Hôpital 3",
  "Hospital Road 5",
  "Via Ospedale 6, Lugano",
  "Spitalgasse 4, Bern",
  "Krankenhausstrasse 2",
  // Un fournisseur, un meuble.
  "Medizintechnik AG",
  "Medikamentenschrank IKEA",
  // Un litige commercial, un service client (choix de Julien, PR 648).
  "Un litige avec un fournisseur.",
  "Le litige avec le client sur la facture.",
  "Le service contentieux de la régie.",
  // Un atelier de réparation.
  "Velo-Klinik Bern",
  "Handy-Klinik Zürich",
  "PC-Klinik",
  "Auto-Klinik",
  // Une prime d'assurance.
  "Il premio della cassa malattia.",
  // Un produit, une conférence, une promotion, une huile, un prénom.
  "dermatologically tested",
  "A dermatologist-tested cream.",
  "Dermatologie cosmétique",
  "Neurology of design talk",
  "Heart attack sale!",
  "Rape seed oil.",
  "Kine",
  "Kine Larsen a écrit.",
  "Meal prep for the week.",
  "Le sevrage du bébé se passe bien.",
  "Le azioni detenute dal fondo.",
  "Mon casier à la salle de sport.",
  "Le lithium des batteries.",
  "Lithium battery supplier.",
  "Une infirmerie scolaire.",
];

/** Les trous comblés à la seconde relecture (PR 648), chacun en classe A. */
const TROUS_SUITE: string[] = [
  "Devant les tribunaux.",
  "Les tribunaux ont tranché.",
  "Er ist auf Bewährung frei.",
  "He is on probation.",
  "He was released on parole.",
  "His parole officer called.",
  "Un sursis avec mise à l'épreuve.",
  "Six mois avec sursis.",
  "È in libertà vigilata.",
  "Vorladung der Polizei.",
  "Il est convoqué au commissariat.",
  "Burnout seit März.",
  "In Behandlung wegen Burnout.",
  "Il prend de la méthadone.",
  "Il est séropo.",
  "Un traitement antirétroviral.",
  "Il prend la PrEP.",
  "Des métastases au foie.",
  "Il est en dialyse.",
  "Mon IRM est jeudi.",
  "My MRI results came back.",
  "Er spritzt Insulin.",
  "Physiotermin am Montag.",
  "IV-Anmeldung eingereicht.",
  // Ce que les exclusions laissent en A.
  "Sie ist in der Reha.",
  "Er ist in der Rehaklinik.",
  "Termin in der Reha-Klinik.",
  "Er macht einen Alkoholentzug.",
  "Er ist im Entzug.",
  "She is bipolar.",
  "Er ist bipolar.",
  "Les prescriptions du médecin.",
  "Il est à l'hôpital depuis lundi.",
  "Er liegt in der Klinik.",
  "Termin in der Zahnklinik.",
  "Ha una malattia rara.",
  "Séance de kiné mardi.",
  "Rendez-vous chez le kiné.",
  "Le dermatologue a vu la tache.",
  "He had a heart attack.",
  "He was raped.",
  // Le vocabulaire ajouté à la troisième relecture, dans les quatre langues.
  "Il est sous lithium.",
  "She is on lithium.",
  "Er nimmt Lithium.",
  "È in terapia con litio.",
  "La toxicomanie de son frère.",
  "Il est en sevrage.",
  "He has a substance abuse problem.",
  "Er ist drogenabhängig.",
  "Crisi di astinenza.",
  "Une demande d'asile en cours.",
  "His asylum application is pending.",
  "Sein Asylantrag läuft.",
  "La sua richiesta d'asilo.",
  "Mon casier n'est pas vierge.",
  "Er hat Vorstrafen.",
  "Il est en prison depuis 2022.",
  "He is in jail.",
  "Justizvollzugsanstalt Lenzburg seit 2021.",
  "Carcere dal 2022.",
  "È detenuto a Lugano.",
  "Un suivi psychologique depuis mars.",
  "Psychological support since March.",
  "Psychologische Betreuung seit März.",
  "Un percorso psicologico.",
  "Le litige est en justice.",
  "Un litige prud'homal.",
  "Un contentieux judiciaire.",
];

/** Pour qu'aucune langue d'un concept ne reste sans essai : une phrase de plus là où les listes n'en ont pas. */
const COUVERTURE: Record<Code, string[]> = {
  fr: ["Il suit une thérapie de couple.", "Il est séropositif depuis 2015.", "Une carte d'invalidité.", "L'huissier passe demain.", "Une mise en demeure de payer."],
  en: ["My medical records are attached.", "He is HIV positive.", "A disability pension.", "The bailiff came by.", "The tribunal ruled in March.", "The litigation is ongoing.", "A cease and desist letter."],
  de: ["Sie ist HIV-positiv.", "Ein Schwerbehindertenausweis.", "Der Gerichtsvollzieher kommt morgen.", "Der Rechtsstreit dauert an.", "Eine Abmahnung vom Anwalt."],
  it: ["Va dallo psicologo ogni martedì.", "È sieropositivo.", "Ha una invalidità del 50 %.", "L'ufficiale giudiziario è passato.", "Un contenzioso legale con il vicino.", "Ha ricevuto una diffida."],
};

/**
 * Les enfants, la rémunération, le syndicat, la religion, la politique, l'orientation et les affections courantes : en classe A
 * dès que la phrase les rattache à quelqu'un (`a`), pas quand elle parle d'un objet, d'une annonce, d'un lieu ou d'une
 * institution (`b`).
 */
const PERSONNES: Record<Code, { a: string[]; b: string[] }> = {
  fr: {
    a: [
      "Mon fils de 8 ans a un tournoi samedi.",
      "Mes enfants de 6 et 9 ans viennent avec nous.",
      "Ma fille Léa, 7 ans, commence le judo.",
      "Son fils a 12 ans.",
      "Leur fille aura bientôt 16 ans.",
      "Rendez-vous à l'école de mon fils mardi.",
      "La maîtresse de ma fille a écrit.",
      "L'autorité parentale est partagée.",
      "Voici le bulletin scolaire du trimestre.",
      "Un élève mineur est concerné.",
      "Une mineure de 16 ans travaille chez nous cet été.",
      "Mon salaire a baissé.",
      "Il gagne 6500 francs par mois.",
      "Son salaire est de 8 500 CHF.",
      "Salaire : 7'200 CHF",
      "Voici ma fiche de paie.",
      "La fiche de salaire de mars est jointe.",
      "Mes prétentions salariales sont dans la lettre.",
      "Une saisie sur salaire est en cours.",
      "Je touche 4200 euros nets par mois.",
      "Il est syndiqué depuis 2019.",
      "Elle est déléguée syndicale.",
      "Je suis membre d'Unia.",
      "Il est adhérent à la CGT.",
      "Ma cotisation syndicale est payée.",
      "Il est musulman pratiquant.",
      "Elle s'est convertie à l'islam.",
      "Je suis catholique.",
      "Il vote UDC.",
      "Elle est membre du parti socialiste.",
      "Mes opinions politiques ne regardent personne.",
      "Il est gay.",
      "Elle a fait son coming out.",
      "Elle fait de l'asthme.",
      "J'ai une migraine depuis hier.",
      "Mon cholestérol est trop haut.",
      "L'échographie est jeudi.",
      "Il a une fracture du poignet.",
      "Je vais me faire opérer en mai.",
      "Elle est en fauteuil roulant.",
      "Elle est ménopausée.",
    ],
    b: [
      "Un détail mineur dans le devis.",
      "Un jouet pour enfants de 3 à 6 ans.",
      "Un cadeau pour un enfant de 6 ans.",
      "Notre entreprise de 8 ans grandit.",
      "Son fils de 45 ans reprend le garage.",
      "Interdit aux mineurs.",
      "Mon fils arrive à 8 heures.",
      "Mes filles partent dans 3 jours.",
      "Salaire : 45 000 à 50 000 € selon profil.",
      "Le service des salaires est fermé.",
      "Le site gagne 500 visiteurs par mois.",
      "Le logiciel édite des fiches de paie.",
      "Votre salaire idéal ?",
      "Le syndic a envoyé le décompte.",
      "Le syndicat de copropriété se réunit.",
      "Le syndicat d'initiative est ouvert.",
      "La CGT appelle à la grève mardi.",
      "Le conseil a voté le budget.",
      "Le vote des budgets est jeudi.",
      "L'église protestante est en travaux.",
      "Un marché de Noël chrétien.",
      "Christian est disponible lundi.",
      "Le PS5 est en stock.",
      "La fracture numérique.",
      "L'accès aux fauteuils roulants est prévu.",
      "Le bâtiment est accessible en fauteuil roulant.",
      "Asma vous répond demain.",
      "La PS de la lettre.",
      "Une transition vers le nouveau site.",
      "Je suis à gauche de l'entrée.",
      "Il est membre du comité.",
      "Il est membre du parti pris.",
      "L'école de ski ouvre samedi.",
      "Ma femme Sophie arrive le 12 mars.",
      "Leur enfant prodige.",
      "Le salaire minimum est de 4500 francs.",
      "La recette est pauvre en cholestérol.",
      "Je suis membre du syndicat de communes.",
      "Mes enfants ont 3 semaines de vacances.",
      "Elle gagne 1200 abonnés par mois.",
      "Notre fille aînée a 25 ans.",
    ],
  },
  en: {
    a: [
      "My 8-year-old son has a match.",
      "My son is 9 years old.",
      "Our daughter Emma, 7, starts school.",
      "Her kids are 6 and 9.",
      "My daughter's teacher called.",
      "A minor child is involved.",
      "Parental responsibility is shared.",
      "My salary went down.",
      "She earns 85,000 a year.",
      "Her payslip is attached.",
      "Salary: $92,000",
      "His current salary is below market.",
      "He is a trade union member.",
      "She is our union rep.",
      "I joined a union last year.",
      "My union dues are paid.",
      "She is Muslim.",
      "He is a devout Christian.",
      "They converted to Islam.",
      "He voted Labour.",
      "She is a registered Republican.",
      "My political opinions are private.",
      "He is gay.",
      "She came out as bisexual.",
      "He has asthma.",
      "I had a migraine.",
      "My blood type is O.",
      "She has high blood pressure.",
      "He broke it: a fractured wrist.",
      "My father is in a wheelchair.",
      "The mammogram is on Friday.",
    ],
    b: [
      "A minor bug in the build.",
      "A 12-year-old whisky.",
      "Toys for children aged 3 to 6.",
      "My son is 45.",
      "A minor change to my plan.",
      "Your salary expectations?",
      "Salary: 50,000 to 60,000",
      "Salary survey 2026.",
      "The site makes 500 sales a month.",
      "The European Union membership talks.",
      "The credit union rep called.",
      "A union type in TypeScript.",
      "The union member states agreed.",
      "Christian is out of office.",
      "He is Christian Müller's boss.",
      "The Labour Day holiday.",
      "The board voted for the budget.",
      "The Catholic school is closed.",
      "Insomnia is our API client.",
      "Gay Talese wrote it.",
      "The wheelchair ramp is ready.",
      "My daughter lands at 7.",
      "My kids love it.",
      "The Jewish museum is open.",
      "Is Greens Avenue closed?",
      "The payslip software is down.",
      "The menu is Jewish deli style.",
      "My daughter is 6 feet tall.",
      "Broken leg of the table.",
      "High cholesterol foods to avoid.",
      "She makes 2000 cookies a year.",
    ],
  },
  de: {
    a: [
      "Mein Sohn ist 8 Jahre alt.",
      "Meine 7-jährige Tochter kommt mit.",
      "Unsere Kinder sind 6 und 9 Jahre alt.",
      "Das Jugendamt hat geschrieben.",
      "Die KESB hat entschieden.",
      "Die elterliche Sorge ist geteilt.",
      "Die Lehrerin meiner Tochter hat angerufen.",
      "Mein Gehalt ist gesunken.",
      "Er verdient 6500 Franken im Monat.",
      "Der Lohnausweis liegt bei.",
      "Meine Lohnabrechnung ist falsch.",
      "Eine Lohnpfändung läuft.",
      "Sie ist Gewerkschaftsmitglied.",
      "Er ist Mitglied der Unia.",
      "Der Gewerkschaftsbeitrag ist bezahlt.",
      "Er ist katholisch.",
      "Sie ist Muslimin.",
      "Er wählt SVP.",
      "Sie ist Mitglied der SP.",
      "Er ist schwul.",
      "Sie hat Asthma.",
      "Er hat Bluthochdruck.",
      "Der Ultraschalltermin ist am Montag.",
      "Ein Bandscheibenvorfall.",
      "Mein Vater sitzt im Rollstuhl.",
    ],
    b: [
      "Ein 12 Jahre alter Whisky.",
      "Verkauf an Minderjährige verboten.",
      "Spielzeug für Kinder ab 6 Jahren.",
      "Ihre Gehaltsvorstellung bitte.",
      "Es ist schwül heute.",
      "Das Wetter ist schwül.",
      "Unsere Firma ist 8 Jahre alt.",
      "Die Gewerkschaft ruft zum Streik auf.",
      "Die katholische Kirche wird renoviert.",
      "Der Rat stimmt für die Vorlage.",
      "Der Verdienst des Teams ist gross.",
      "Der Ultraschallreiniger ist defekt.",
      "Eine grüne Wahl.",
      "Mein Sohn kommt um 8.",
      "Der Eingang links ist zu.",
      "Der Gehalt an Vitamin C ist hoch.",
      "Der Gehalt von 5000 mg.",
      "Er verdient 2000 Punkte.",
      "Sie wählt SP 500 als Index.",
      "Mein Kind hat 3 Hefte.",
    ],
  },
  it: {
    a: [
      "Mio figlio di 8 anni ha una gara.",
      "Mia figlia ha 12 anni.",
      "I miei figli hanno 6 e 9 anni.",
      "La scuola di mio figlio ha scritto.",
      "La pagella scolastica è arrivata.",
      "Il mio stipendio è sceso.",
      "La busta paga di marzo è allegata.",
      "Guadagna 2500 euro al mese.",
      "Il pignoramento dello stipendio continua.",
      "È sindacalista.",
      "È iscritto alla CGIL.",
      "La tessera sindacale è scaduta.",
      "Marco è musulmano.",
      "Si è convertita all'islam.",
      "Vota la Lega.",
      "Lui è gay.",
      "Soffre d'asma.",
      "Ho l'emicrania.",
      "L'ecografia è giovedì.",
      "Ha una frattura del polso.",
      "Mia madre è in sedia a rotelle.",
    ],
    b: [
      "Vietato ai minorenni.",
      "Un whisky di 12 anni.",
      "Giocattoli per bambini da 3 a 6 anni.",
      "Il collegio sindacale si riunisce.",
      "Il consiglio ha votato il bilancio.",
      "Stipendio da 30.000 a 35.000 euro.",
      "La chiesa cattolica è chiusa.",
      "Asma risponde domani.",
      "L'azienda ha 8 anni.",
      "Mio figlio arriva alle 8.",
      "I verdi del parco.",
      "Un errore minore.",
      "La lega di calcio.",
      "Guadagna 3000 punti al mese.",
      "I miei figli hanno 3 biciclette.",
    ],
  },
};

const classeDe = (t: string) => ({ t, ...classer([t], true) });

describe("la santé et le droit en classe A, dans les quatre langues", () => {
  it("les paquets reconnaissent ce que reconnaissent les concepts lus un à un, chacun une fois", () => {
    const lus = CONCEPTS_MOTS.map((r) => r.source).join("|");
    const seuls = CONCEPTS_A.map((c) => motifConcept(c));
    for (const [i, r] of seuls.entries()) {
      const corps = r.source.slice(String.raw`\b(?:`.length, -String.raw`)(?!\w)`.length);
      expect(lus.split(corps).length - 1, CONCEPTS_A[i].concept).toBe(1);
    }
    const phrases = [EXCLUSIONS, TROUS_SUITE, ...(["fr", "en", "de", "it"] as const).flatMap((l) => [
      LANGUES[l].sante, LANGUES[l].droit, LANGUES[l].ambigus, TROUS[l], DECISIONS[l].a, DECISIONS[l].b, METIERS[l].a, METIERS[l].b, COUVERTURE[l], PERSONNES[l].a, PERSONNES[l].b, D_UNE_PERSONNE[l], AUTRE_CHOSE[l],
    ])].flat();
    const jugees = { oui: 0, non: 0 };
    for (const t of phrases) {
      const v = lectureVocabulaire(t);
      // Telle quelle, en majuscules (la casse ne compte pas), puis chaque mot allongé d'une lettre (la fin d'un mot compte).
      for (const x of [v, v.toUpperCase(), v.replace(/\w(?!\w)/g, "$&x")]) {
        const attendu = seuls.some((r) => r.test(x));
        expect({ x, a: CONCEPTS_MOTS.some((r) => r.test(x)) }).toEqual({ x, a: attendu });
        jugees[attendu ? "oui" : "non"]++;
      }
    }
    expect(Math.min(jugees.oui, jugees.non)).toBeGreaterThan(1000);
  });

  it("un mot que seul le texte tel quel laisse reconnaître est lu", () => {
    expect(contientA(lectures("una disabilità")!.at(-1)!)).toBe(false);
    expect(classeDe("una disabilità")).toEqual({ t: "una disabilità", classe: "A", raisons: ["vocabulaire"] });
  });

  it("chaque concept est décliné en français, anglais, allemand et italien, et chaque langue a son cas de classe A", () => {
    const manquants: string[] = [];
    for (const c of CONCEPTS_A)
      for (const l of ["fr", "en", "de", "it"] as const) {
        expect(c[l].trim(), `${c.concept} (${l})`).not.toBe("");
        const cas = [...LANGUES[l].sante, ...LANGUES[l].droit, ...TROUS[l], ...DECISIONS[l].a, ...COUVERTURE[l], ...PERSONNES[l].a];
        // Comme vocabulaireA : sur chaque lecture du texte (sans marques, entre autres).
        if (!cas.some((t) => (lectures(t) ?? []).some((x) => motifConcept(c, l).test(lectureVocabulaire(x))))) manquants.push(`${c.concept} (${l})`);
      }
    expect(manquants).toEqual([]);
  });

  it("chaque exclusion tient contre le motif entier du concept, quelle que soit la langue qui trouve le mot", () => {
    for (const t of EXCLUSIONS) expect({ t, ...classer([t], true) }).toEqual({ t, classe: "B", raisons: [] });
    for (const t of TROUS_SUITE) expect({ t, a: contientA(t) }).toEqual({ t, a: true });
  });

  for (const [langue, { sante, droit, ambigus }] of Object.entries(LANGUES)) {
    it(`${langue} : la santé et le droit passent en classe A, par le vocabulaire`, () => {
      for (const t of [...sante, ...droit, ...TROUS[langue as Code], ...DECISIONS[langue as Code].a]) {
        expect(classeDe(t)).toEqual({ t, classe: "A", raisons: ["vocabulaire"] });
        expect(contientA(t), t).toBe(true);
      }
    });

    it(`${langue} : les mots ambigus, le notaire, la poursuite pour dettes, les primes d'assurance restent hors de la classe A`, () => {
      for (const t of [...ambigus, ...DECISIONS[langue as Code].b]) {
        expect(classeDe(t)).toEqual({ t, classe: "B", raisons: [] });
        expect(contientA(t), t).toBe(false);
      }
    });

    it(`${langue} : les enfants, la rémunération, les convictions et la vie privée d'une personne passent en classe A, pas les mêmes mots hors d'une personne`, () => {
      const { a, b } = PERSONNES[langue as Code];
      for (const t of a) expect(classeDe(t)).toEqual({ t, classe: "A", raisons: ["vocabulaire"] });
      for (const t of b) expect(classeDe(t)).toEqual({ t, classe: "B", raisons: [] });
    });

    it(`${langue} : des phrases de mails, celles qui parlent d'une personne en classe A, les mêmes mots pour autre chose en classe B`, () => {
      expect(D_UNE_PERSONNE[langue as Code].filter((t) => !contientA(t))).toEqual([]);
      expect(AUTRE_CHOSE[langue as Code].filter((t) => contientA(t))).toEqual([]);
    });

    it(`${langue} : un métier dit n'est sensible que par un soin ou une affaire au-delà de ses noms de métier`, () => {
      for (const t of METIERS[langue as Code].b) expect({ t, a: contientAMetier(t) }).toEqual({ t, a: false });
      for (const t of METIERS[langue as Code].a) expect({ t, a: contientAMetier(t) }).toEqual({ t, a: true });
    });
  }

  it("deux espaces, une fin de ligne, un tiret typographique ou une espace insécable ne défont pas une exclusion", () => {
    for (const t of ["Une enceinte  bluetooth", "Le diagnostic\nimmobilier est fait.", "Le procès\u2010verbal est signé.", "Une enceinte\u00a0Bluetooth."]) expect(classeDe(t).classe, t).toBe("B");
  });

  it("en majuscules, sans accents ou avec des accents décomposés, le mot est reconnu", () => {
    for (const t of ["JE SUIS INFIRMIERE.", "Ich bin Rechtsanwaltin.", "Ich bin Rechtsanwa\u0308ltin.", "Sono un\u2060 avvocato.", "LA DISABILITÀ DI MIO FIGLIO."])
      expect(classeDe(t).classe, t).toBe("A");
  });

  it("une ligne « - métier: » dans un message, un résultat d'outil ou un JSON se juge comme tout texte", () => {
    for (const t of [
      "Bonjour,\n- métier: suivi en psychiatrie à l'hôpital depuis mars\nCordialement",
      JSON.stringify({ t: "x\n- métier: suivie en psychiatrie, clinique, mon avocat" }),
      "What you know about them:\n- métier: Je suis médecin généraliste à Genève",
      "<portrait>\nfait 3: métier = Infirmière à domicile\n</portrait>",
    ])
      expect({ t, a: contientA(t), classe: classer([t], true).classe }).toEqual({ t, a: true, classe: "A" });
  });

  it("à l'onboarding et à la séance, le métier dit n'est sensible que comme patient ou justiciable", async () => {
    const reponses = (travail: string) => ({ clone: { mascotte: "Kumo" }, travail, corvees: [], outils: [], regles: [], passees: [] });
    let n = 0;
    for (const [travail, sensible] of [
      ["Médecin - chirurgien", false],
      ["Lehrerin, zurzeit in der Rehaklinik", true],
      ["Avvocato divorzista", false],
      ["Teacher, in hospital since March", true],
    ] as const) {
      const { jeton } = await inscrire(`metier-accueil-${n++}@exemple.fr`);
      expect((await appel("/accueil/reponses", jeton, reponses(travail))).statut).toBe(202);
      const metier = ((await appel("/portrait", jeton)).corps.faits as Json[]).find((f) => f.attribut === "métier");
      expect(metier).toMatchObject({ valeur: travail, sensible });
    }
    for (const [travail, sensible] of [
      ["Huissier de justice", false],
      ["Comptable, suivie par un psychiatre depuis 2024", true],
      ["Strafverteidiger", false],
      ["Buchhalter, Strafrecht gegen mich", true],
    ] as const) {
      const { jeton } = await inscrire(`metier-seance-${n++}@exemple.fr`);
      expect((await appel("/apprentissage/questions", jeton, { id: "c1", reponse: travail })).statut).toBeLessThan(300);
      const metier = ((await appel("/portrait", jeton)).corps.faits as Json[]).find((f) => f.attribut === "métier" && f.source === "seance");
      expect({ travail, ...metier }).toMatchObject({ travail, valeur: travail, sensible });
    }
  });

  it("un long texte, fait de mots du vocabulaire ou de leurs débuts, est lu en temps linéaire", () => {
    for (const t of [
      "a".repeat(1_000_000),
      ("therap" + "a".repeat(50) + " ").repeat(15000),
      "krankheit".repeat(100000).replace(/^/, "kinder"),
      ("Gericht " + "x".repeat(40) + " ").repeat(20000),
      "diagnostic immobilier ".repeat(40000),
      ("- métier: " + "medecin ".repeat(60) + "\n").repeat(2000),
      "aB".repeat(400000),
      ("schwarzt" + "a".repeat(40) + " ").repeat(20000),
      "mes enfants jules et lea ".repeat(40000),
      "salaire de base net 4 ".repeat(45000),
      "is a very ".repeat(100000),
    ]) {
      const debut = Date.now();
      contientA(t);
      expect(Date.now() - debut).toBeLessThan(8000);
    }
    expect(contientA("a".repeat(1_000_000))).toBe(false);
  });
});
