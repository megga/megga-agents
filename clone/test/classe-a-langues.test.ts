// La santé et le droit en classe A au même niveau en français, anglais, allemand et italien (passerelle/src/classes.ts,
// CONCEPTS_A) : le métier du titulaire (le Portrait de l'onboarding), les messages de ses clients et ses propres faits. Et
// les mots ambigus, dans chaque langue, qui restent hors de la classe A : un faux positif renvoie toute une tâche aux
// modèles maison, ou bloque une action (contientA).

import { describe, expect, it } from "vitest";
import { CONCEPTS_A, classer, contientA } from "../passerelle/src/classes";

/** Une langue : ses cas de santé et de droit, qui passent en classe A, et ses mots ambigus, qui n'y passent pas. */
interface Langue {
  sante: string[];
  droit: string[];
  ambigus: string[];
}

const LANGUES: Record<"fr" | "en" | "de" | "it", Langue> = {
  fr: {
    sante: [
      // Métiers
      "Je suis médecin généraliste.",
      "Je suis kinésithérapeute.",
      "Je suis infirmière à domicile.",
      "Je suis sage-femme à Lausanne.",
      "Psychologue en cabinet à Genève.",
      "Ostéopathe et naturopathe.",
      // Messages de clients
      "Rendez-vous chez le psychologue.",
      "Mon fils a une ordonnance pour des antibiotiques.",
      "Le chirurgien a reporté l'opération.",
      "Je suis en arrêt maladie jusqu'à lundi.",
      // Faits du titulaire
      "Il souffre de diabète.",
      "Elle est enceinte de trois mois.",
      "Ma mère est hospitalisée depuis mardi.",
      "Le diagnostic est tombé hier.",
      "Il est en dépression depuis l'été.",
      "Je n'ai pas pu venir pour des raisons de santé.",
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
      "Elle a fait son testament.",
      "Le casier judiciaire est vierge.",
      "Audience aux prud'hommes le 4 mars.",
    ],
    ambigus: [
      "Rendez-vous jeudi à 10 h pour le devis.",
      // Le droit d'auteur d'un logo : un droit sur un bien, pas une affaire de la personne.
      "Le droit d'auteur du logo est à nous.",
      "Le processus de vente est long.",
      "Le procès-verbal de l'assemblée est prêt.",
      "Le diagnostic immobilier est prêt.",
      "Une dépression atmosphérique arrive.",
      "Une enceinte Bluetooth pour la salle.",
      "Je suis patient, on verra.",
      "La cure de jouvence du site.",
      "Une salle de sport à Lyon.",
      // Un rendez-vous chez le notaire ou le dentiste : des démarches courantes, sans rien de sensible en soi.
      "Rendez-vous chez le notaire jeudi.",
      "Dentiste mardi à 9 h, puis le kiné.",
      "Une succession de réunions cette semaine.",
      "La succession des étapes du projet.",
      "Le juge de ligne a levé son drapeau.",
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
      "My diagnosis came back yesterday.",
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
      "The judge panel of the contest.",
      "Run the build again.",
      "Meeting with the notary on Friday.",
      "Can you diagnose why the build is slow?",
      "Root-cause diagnosis of the outage.",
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
      "Die Krankenkasse zahlt nicht.",
      "Diagnose: Brustkrebs.",
      "Die ärztliche Diagnose ist eindeutig.",
      "Ich habe Diabetes.",
      "Er hat eine Depression.",
      "Sie ist schwanger.",
      "Er liegt seit Montag im Spital.",
      "Ich bin diese Woche krankgeschrieben.",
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
      "Ein Schwarztee mit Milch, bitte.",
      "Die Entscheidung fällt morgen.",
      "Das Recht auf Auskunft gilt für alle.",
      "Hautpflege und Gartenpflege im Angebot.",
      "Herr Krebs kommt um 10 Uhr.",
      "Die Anzeige läuft auf Instagram.",
      "Die Fehlerdiagnose am Server ist fertig.",
      "Diagnose der Netzwerkfehler mit dem neuen Tool.",
      "Die Kinderkrankheiten der neuen App sind behoben.",
      "Ich habe mich verschrieben.",
      "Wir treffen uns an der Spitalgasse.",
      "Termin beim Notar und beim Zahnarzt.",
    ],
  },
  it: {
    sante: [
      "Sono medico di base",
      "Sono psicoterapeuta a Lugano.",
      "Sono infermiera.",
      "Fisioterapista a Bellinzona.",
      "Il medico mi ha prescritto un farmaco.",
      "La cassa malati non rimborsa.",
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
      "Una depressione atmosferica in arrivo.",
      "La sede legale è a Lugano.",
      "Appuntamento dal notaio e dal dentista.",
    ],
  },
};

describe("la santé et le droit en classe A, dans les quatre langues", () => {
  it("chaque concept est décliné en français, anglais, allemand et italien", () => {
    for (const c of CONCEPTS_A) for (const l of ["fr", "en", "de", "it"] as const) expect(c[l].trim(), `${c.concept} (${l})`).not.toBe("");
  });

  for (const [langue, { sante, droit, ambigus }] of Object.entries(LANGUES)) {
    it(`${langue} : la santé et le droit passent en classe A, par le vocabulaire`, () => {
      for (const t of [...sante, ...droit]) {
        expect({ t, ...classer([t], true) }).toEqual({ t, classe: "A", raisons: ["vocabulaire"] });
        expect(contientA(t), t).toBe(true);
      }
    });

    it(`${langue} : les mots ambigus restent hors de la classe A`, () => {
      for (const t of ambigus) {
        expect({ t, ...classer([t], true) }).toEqual({ t, classe: "B", raisons: [] });
        expect(contientA(t), t).toBe(false);
      }
    });
  }

  it("en majuscules, sans accents ou avec des accents décomposés, le mot est reconnu", () => {
    for (const t of ["JE SUIS INFIRMIERE.", "Ich bin Rechtsanwaltin.", "Ich bin Rechtsanwa\u0308ltin.", "Sono un\u2060 avvocato.", "LA DISABILITÀ DI MIO FIGLIO."])
      expect(classer([t], true).classe, t).toBe("A");
  });

  it("un long texte, fait de mots du vocabulaire ou de leurs débuts, est lu en temps linéaire", () => {
    for (const t of [
      "a".repeat(1_000_000),
      ("therap" + "a".repeat(50) + " ").repeat(15000),
      "krankheit".repeat(100000).replace(/^/, "kinder"),
      ("Gericht " + "x".repeat(40) + " ").repeat(20000),
      ("diagnostic immobilier ").repeat(40000),
    ]) {
      const debut = Date.now();
      contientA(t);
      expect(Date.now() - debut).toBeLessThan(2000);
    }
    expect(contientA("a".repeat(1_000_000))).toBe(false);
  });
});
