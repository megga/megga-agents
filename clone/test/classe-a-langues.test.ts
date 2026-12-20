// La santé et le droit en classe A au même niveau en français, anglais, allemand et italien (passerelle/src/classes.ts,
// CONCEPTS_A) : les messages des clients, les faits du titulaire, ses propres mots. Les mots ambigus, dans chaque langue,
// restent hors de la classe A : un faux positif renvoie toute une tâche aux modèles maison, ou bloque une action (contientA).
// Les choix de Julien (PR 648) : le dentiste, le kiné et l'allergie en A ; le notaire, la poursuite pour dettes et les
// primes d'assurance maladie en B ; le métier dit du titulaire n'est pas sensible pour ses seuls noms de métier.

import { describe, expect, it } from "vitest";
import { CONCEPTS_A, classer, contientA, contientAMetier } from "../passerelle/src/classes";
import { dossier } from "../src/titulaire/lectures";
import { appel, dans, inscrire, type Json } from "./c3-outils";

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
      "Le litige avec le fournisseur dure depuis mars.",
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

/** Le métier dit à l'onboarding : sans ses noms de métier, de lieu et de domaine, il n'est pas sensible ; avec un soin, si. */
const METIERS: Record<Code, { b: string[]; a: string[] }> = {
  fr: { b: ["Je suis médecin", "Je suis avocate", "Je suis avocate en droit de la famille.", "Infirmière en oncologie à l'hôpital", "Kinésithérapeute", "Dentiste"], a: ["Infirmière, en arrêt pour un cancer", "Je suis médecin, j'ai une dépression"] },
  en: { b: ["I work as a nurse", "Family lawyer", "Psychologist in private practice"], a: ["Nurse, on sick leave since my surgery", "Lawyer, going through a divorce"] },
  de: { b: ["Ich bin Psychotherapeutin in Bern", "Ich bin Rechtsanwältin für Familienrecht.", "Pflegefachfrau in der Spitex", "Kinderärztin am Kantonsspital"], a: ["Pflegefachfrau, seit dem Schlaganfall krankgeschrieben"] },
  it: { b: ["Sono medico di base", "Sono avvocata di diritto di famiglia.", "Infermiera all'ospedale"], a: ["Infermiera, in cura per un tumore"] },
};

const classeDe = (t: string) => ({ t, ...classer([t], true) });

describe("la santé et le droit en classe A, dans les quatre langues", () => {
  it("chaque concept est décliné en français, anglais, allemand et italien", () => {
    for (const c of CONCEPTS_A) for (const l of ["fr", "en", "de", "it"] as const) expect(c[l].trim(), `${c.concept} (${l})`).not.toBe("");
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

  it("une ligne « métier » des consignes ou du Portrait se juge sans ses noms de métier, même en JSON ; le reste des consignes, comme avant", () => {
    const consignes = "What you know about them:\n- métier: Je suis médecin généraliste à Genève\n- ville: Genève\nTheir firm rules (never break them):\n- Jamais après 20 heures";
    expect(classeDe(consignes).classe).toBe("B");
    expect(contientA(JSON.stringify({ s: consignes }))).toBe(false);
    expect(classeDe("<portrait>\nfait 3: métier = Infirmière à domicile\n</portrait>").classe).toBe("B");
    expect(classeDe("What you know about them:\n- métier: infirmière, en arrêt pour un cancer").classe).toBe("A");
    expect(classeDe("What you know about them:\n- ville: Genève\n- santé: Mon médecin m'a prescrit des antibiotiques").classe).toBe("A");
    expect(classeDe("Mon médecin m'a prescrit des antibiotiques.").classe).toBe("A");
  });

  it("à l'onboarding, le métier dit n'est pas un fait sensible, et entre dans les consignes sans les faire passer en classe A ; un cancer, si", async () => {
    const reponses = (travail: string) => ({ clone: { mascotte: "Kumo" }, travail, corvees: [], outils: [], regles: [], passees: [] });
    for (const [courriel, travail, sensible] of [
      ["metier-medecin@exemple.fr", "Je suis médecin généraliste à Genève.", false],
      ["metier-cancer@exemple.fr", "Infirmière, en arrêt pour un cancer.", true],
    ] as const) {
      const { jeton, titulaire } = await inscrire(courriel);
      expect((await appel("/accueil/reponses", jeton, reponses(travail))).statut).toBe(202);
      const metier = ((await appel("/portrait", jeton)).corps.faits as Json[]).find((f) => f.attribut === "métier");
      expect(metier).toMatchObject({ valeur: travail, sensible });
      expect((await appel("/accueil/terminer", jeton, {})).statut).toBe(200);
      const stable = await dans(titulaire, async (m) => (await dossier(m as never)).stable);
      if (sensible) expect(stable).not.toContain(travail);
      else {
        expect(stable).toContain(`- métier: ${travail}`);
        expect(classer([stable], true).classe).toBe("B");
      }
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
    ]) {
      const debut = Date.now();
      contientA(t);
      expect(Date.now() - debut).toBeLessThan(2000);
    }
    expect(contientA("a".repeat(1_000_000))).toBe(false);
  });
});
