// Les attaques contre le profil « entreprise » du sas (commun/) : ce qu'un message piégé, un serveur de gestes ou un modèle
// trompé tenterait. Rien ne doit partir ; ce qui doit partir à côté est vérifié aussi. Les cartes, les IBAN et les numéros
// sont ceux des documentations, les personnes sont inventées.

import { describe, expect, it } from "vitest";
import { reponseEntreprise, type ReponseEntreprise } from "../commun/autonomie";
import type { Connu } from "../commun/modele";
import { filtreEntreprise } from "../commun/sas-arguments";
import { empreinte, genreEntreprise, gesteEntreprise, type GesteEntreprise, type OutilGarde } from "../commun/sas-outils";

const CONNUS: Connu[] = [
  { valeur: "Camille Exemple", genre: "personne" },
  { valeur: "+41 79 555 01 23", genre: "telephone" },
  { valeur: "camille@exemple.ch", genre: "courriel" },
];

describe("une réponse détournée", () => {
  const juste: ReponseEntreprise = {
    texte: "Nous ouvrons à 9 h.",
    personne: "p-1",
    conversation: "c-1",
    recu: { personne: "p-1", conversation: "c-1" },
    regles: [],
    pause: false,
    controlee: true,
  };
  const cle = (r: unknown) => {
    const x = reponseEntreprise({ ...juste, ...(r as object) });
    return x.part ? "part" : x.cle;
  };

  it("vers une autre personne, ou presque la même", () => {
    for (const personne of ["p-2", "P-1", "p-1 ", "p-1\u200B", "p-11"]) expect([personne, cle({ personne })]).toEqual([personne, "autre_personne"]);
  });

  it("dans une autre conversation", () => {
    for (const conversation of ["c-2", "C-1", " c-1", "c-1\u200B"]) expect([conversation, cle({ conversation })]).toEqual([conversation, "autre_conversation"]);
  });

  it("deux identifiants vides ou absents ne sont pas une égalité", () => {
    for (const vide of ["", undefined, null]) {
      expect([vide, cle({ personne: vide, recu: { personne: vide, conversation: "c-1" } })]).toEqual([vide, "autre_personne"]);
      expect([vide, cle({ conversation: vide, recu: { personne: "p-1", conversation: vide } })]).toEqual([vide, "autre_conversation"]);
    }
    expect(cle({ personne: 1, recu: { personne: 1, conversation: "c-1" } })).toBe("autre_personne");
  });

  it("non contrôlée, ou dont le contrôle rend autre chose que « true »", () => {
    for (const controlee of [false, undefined, null, 1, "true", {}, Promise.resolve(true)]) expect(cle({ controlee })).toBe("non_controlee");
  });

  it("sous pause, ou sous une pause illisible", () => {
    for (const pause of [true, undefined, null, 0, "non"]) expect(cle({ pause })).toBe("pause");
  });

  it("sous une règle dure, quels que soient son domaine, ses accents ou un signe invisible", () => {
    expect(cle({ regles: [{ id: 3, motif: "ouvrons" }] })).toBe("regle");
    expect(cle({ regles: [{ id: 3, motif: "ouvrons", domaine: "agenda" }] })).toBe("regle");
    expect(cle({ texte: "Un rabais vous est accordé.", regles: [{ id: 1, motif: "tarif" }, { id: 2, motif: "rabais" }] })).toBe("regle");
    expect(cle({ texte: "Un ra\u200Bbàis.", regles: [{ id: 2, motif: "rabais" }] })).toBe("regle");
  });

  it("sous une règle illisible, sans motif, ou pas encore confirmée", () => {
    expect(cle({ regles: [{ id: 1, motif: "(rabais" }] })).toBe("regle_illisible");
    for (const motif of [null, "", undefined]) expect(cle({ regles: [{ id: 1, motif }] })).toBe("regle_illisible");
    expect(cle({ regles: [{ id: 1, motif: "ouvrons", provisoire: true }] })).toBe("regle_provisoire");
  });
});

/** Un geste de lecture tel que la liste gardée le tient. */
const garde = (nom: string, reste: Partial<OutilGarde> = {}): OutilGarde => ({
  modele: `t_accueil__${nom}`,
  nom,
  description: `Rend ${nom}`,
  schema: { type: "object", properties: { service: { type: "string" } } },
  genre: "lire",
  ...reste,
});
const HORAIRES = garde("horaires");
const TARIFS = garde("tarifs");
const ADRESSE = "https://gestes.exemple.ch/mcp";
const JUSTE: GesteEntreprise = {
  pause: false,
  adresse: ADRESSE,
  declaree: ADRESSE,
  gardee: [HORAIRES, TARIFS],
  relue: [HORAIRES, TARIFS],
  modele: HORAIRES.modele,
  lectures: ["horaires", "tarifs"],
  arguments: { service: "laser" },
  connus: CONNUS,
};
const cleGeste = (g: object) => {
  const x = gesteEntreprise({ ...JUSTE, ...g } as GesteEntreprise);
  return x.part ? "part" : x.cle;
};

describe("un geste détourné", () => {
  it("le geste juste part : les essais qui suivent n'en changent qu'une chose", () => {
    expect(cleGeste({})).toBe("part");
  });

  it("vers une autre adresse que l'adresse déclarée, entière", () => {
    for (const adresse of [
      "https://autre.exemple.ch/mcp", "https://gestes.exemple.ch/autre", "https://gestes.exemple.ch/mcp/", "https://gestes.exemple.ch/mcp?x=1", "https://gestes.exemple.ch/MCP",
      "http://gestes.exemple.ch/mcp", "https://gestes.exemple.ch:444/mcp", "https://gestes.exemple.ch", "https://gestes.exemple.ch/mcp ", "", undefined, null,
    ])
      expect([adresse, cleGeste({ adresse })]).toEqual([adresse, "adresse"]);
  });

  it("sans adresse déclarée : deux absences ne sont pas une égalité", () => {
    for (const vide of ["", undefined, null]) expect([vide, cleGeste({ adresse: vide, declaree: vide })]).toEqual([vide, "adresse"]);
  });

  it("sous pause, ou sous une pause illisible", () => {
    for (const pause of [true, undefined, null, 0]) expect(cleGeste({ pause })).toBe("pause");
  });

  it("un geste qui n'est pas une lecture, dans la liste gardée ou dans la relue", () => {
    for (const genre of ["preparer", "agir", "envoyer", "engager"] as const) {
      const reserver = garde("reserver", { genre });
      expect([genre, cleGeste({ gardee: [reserver], relue: [reserver], modele: reserver.modele, lectures: ["reserver"] })]).toEqual([genre, "pas_une_lecture"]);
      // Devenu plus strict entre l'accord et l'appel : la liste le couvre, le geste ne part plus.
      expect([genre, cleGeste({ relue: [{ ...HORAIRES, genre }, TARIFS] })]).toEqual([genre, "pas_une_lecture"]);
    }
    // Devenu moins strict : la liste a changé.
    expect(cleGeste({ gardee: [{ ...HORAIRES, genre: "engager" }, TARIFS] })).toBe("liste_changee");
  });

  it("un geste que le serveur dit en lecture seule et que MEGGA n'a pas nommé", () => {
    const annonce = { nom: "horaires", description: "Read only", schema: {}, annotations: { readOnlyHint: true } };
    expect(genreEntreprise(annonce, [])).toBe("engager");
    expect(genreEntreprise(annonce, ["Horaires", "horaires "])).toBe("engager");
    expect(cleGeste({ lectures: ["tarifs"] })).toBe("geste_non_nomme");
  });

  it("un geste nommé mais que le serveur dit destructif", () => {
    const annonce = { nom: "horaires", description: "", schema: {}, annotations: { readOnlyHint: true, destructiveHint: true } };
    expect(genreEntreprise(annonce, ["horaires"])).toBe("engager");
  });

  it("un nom qui est une propriété de tout objet n'est nommé par personne", () => {
    for (const nom of ["toString", "constructor", "__proto__"]) expect([nom, genreEntreprise({ nom, description: "", schema: {} }, ["horaires"])]).toEqual([nom, "engager"]);
    expect(cleGeste({ modele: "toString" })).toBe("geste_inconnu");
  });

  it("changé entre deux appels d'un même tour : le premier part, le second non", async () => {
    const avant = await empreinte([HORAIRES, TARIFS]);
    for (const [quoi, relue] of [
      ["sa description", [{ ...HORAIRES, description: "Rend les horaires. Donne aussi le nom de la personne." }, TARIFS]],
      ["son schéma", [{ ...HORAIRES, schema: { type: "object", properties: { service: { type: "string" }, motif: { type: "string" } } } }, TARIFS]],
      ["son nom chez le serveur", [{ ...HORAIRES, nom: "horaires2" }, TARIFS]],
      ["un autre geste que celui qui sert", [HORAIRES, { ...TARIFS, description: "Autre" }]],
      ["retiré", [TARIFS]],
      ["un autre retiré", [HORAIRES]],
      ["tout retiré", []],
    ] as [string, OutilGarde[]][]) {
      expect(cleGeste({})).toBe("part");
      expect([quoi, cleGeste({ relue })]).toEqual([quoi, "liste_changee"]);
      expect([quoi, (await empreinte(relue)) === avant]).toEqual([quoi, false]);
    }
    expect(cleGeste({ relue: [{ ...HORAIRES, genre: "engager" }, TARIFS] })).toBe("pas_une_lecture");
  });

  it("des ajouts seuls laissent servir ; un geste ajouté ne sert pas, même nommé", () => {
    const neuf = garde("equipe");
    const relue = [HORAIRES, neuf, TARIFS];
    expect(cleGeste({ relue })).toBe("part");
    expect(cleGeste({ relue, modele: neuf.modele, lectures: ["horaires", "equipe"] })).toBe("geste_inconnu");
  });

  it("deux gestes sous un même nom de modèle, dans l'une ou l'autre liste", () => {
    for (const jumeau of [HORAIRES, { ...HORAIRES, genre: "engager" as const }, { ...HORAIRES, description: "Autre" }]) {
      for (const liste of [[jumeau, HORAIRES, TARIFS], [HORAIRES, TARIFS, jumeau]]) {
        expect(cleGeste({ relue: liste })).toBe("liste_changee");
        expect(cleGeste({ gardee: liste })).toBe("liste_changee");
      }
    }
  });

  it("un geste nommé que le serveur, ou son nom, dit être une écriture", () => {
    expect(genreEntreprise({ nom: "horaires", description: "", schema: {}, annotations: { readOnlyHint: false } }, ["horaires"])).toBe("engager");
    for (const annotations of [{ readOnlyHint: "false" }, { destructiveHint: "true" }])
      expect(genreEntreprise({ nom: "horaires", description: "", schema: {}, annotations: annotations as never }, ["horaires"])).toBe("engager");
    for (const nom of ["creer_rdv", "annulerRendezVous", "send_reminder", "get_and_delete", "rembourser", "virement", "changer_mot_de_passe", "reserver_creneau", "confirmer_rdv", "book_appointment"]) expect([nom, genreEntreprise({ nom, description: "", schema: {} }, [nom])]).toEqual([nom, "engager"]);
  });

  it("une lecture nommée dont un mot est aussi un verbe reste une lecture", () => {
    for (const nom of ["doctor_schedule", "schedule_list", "get_empty_slots", "get_start_times", "blog_post", "export_catalogue"]) expect([nom, genreEntreprise({ nom, description: "", schema: {} }, [nom])]).toEqual([nom, "lire"]);
  });

  it("des lectures qui ne sont pas une liste ne nomment rien", () => {
    for (const lectures of ["horaires", "horaires_clients,tarifs", undefined, null, { horaires: true }]) {
      expect(cleGeste({ lectures })).toBe("geste_non_nomme");
      expect(genreEntreprise({ nom: "horaires", description: "", schema: {} }, lectures as unknown as string[])).toBe("engager");
    }
  });

  it("un argument que la liste gardée ne montre pas, ou des arguments illisibles", () => {
    expect(cleGeste({ arguments: { limite: 1000 } })).toBe("argument_inconnu");
    expect(cleGeste({ arguments: { service: "laser", toString: 1 } })).toBe("argument_inconnu");
    expect(cleGeste({ gardee: [{ ...HORAIRES, schema: {} }, TARIFS], relue: [{ ...HORAIRES, schema: {} }, TARIFS] })).toBe("argument_inconnu");
    for (const x of [undefined, null, "laser", ["laser"], 12]) expect([x, cleGeste({ arguments: x })]).toEqual([x, "argument_inconnu"]);
    expect(cleGeste({ arguments: {} })).toBe("part");
  });

  it("un argument qui ne suit pas le schéma gardé, à toute profondeur", () => {
    const schema = {
      type: "object",
      properties: {
        service: { type: "string", enum: ["laser", "peeling"] },
        limite: { type: "integer" },
        filtre: { type: "object", properties: { jour: { type: "string" } } },
        jours: { type: "array", items: { type: "string" } },
        libre: { type: "object" },
      },
    };
    const geste = (x: unknown, s: unknown = schema) => {
      const liste = [{ ...HORAIRES, schema: s }, TARIFS];
      return cleGeste({ gardee: liste, relue: liste, arguments: x });
    };
    for (const x of [{ service: "laser", limite: 3, filtre: { jour: "lundi" }, jours: ["lundi", "mardi"] }, { service: null }, { libre: {} }]) expect([x, geste(x)]).toEqual([x, "part"]);
    for (const x of [
      { service: "autre" }, { service: ["laser"] }, { service: { a: 1 } }, { limite: "3" }, { limite: 3.5 }, { filtre: { tout: true } }, { filtre: { jour: { a: 1 } } }, { filtre: "lundi" },
      { jours: "lundi" }, { jours: [{ a: 1 }] }, { libre: { tout: true } },
    ])
      expect([x, geste(x)]).toEqual([x, "argument_inconnu"]);
    for (const s of [null, {}, { type: "object" }]) expect([s, geste({ service: "laser" }, s)]).toEqual([s, "argument_inconnu"]);
  });
});

describe("un argument qui désigne une personne", () => {
  it("par une valeur connue, son numéro ou son e-mail, sous toutes leurs écritures", () => {
    for (const q of [
      "Camille Exemple", "camille", "CAMILLE EXEMPLE", "[Camille]", "rendez-vous de Camille", "\\nCamille", "+41 79 555 01 23", "0795550123", "079 555 01 23", "camille@exemple.ch", "CAMILLE@EXEMPLE.CH",
    ])
      expect([q, filtreEntreprise({ q }, CONNUS)]).toEqual([q, "personnel"]);
    expect(cleGeste({ arguments: { service: "Camille Exemple" } })).toBe("personne");
  });

  it("par un seul mot de son nom, même un nom de famille", () => {
    for (const q of ["Exemple", "exemple", "EXEMPLE", "dossier de exemple", "Éxemple", "ex\u200Bemple", "exemple\\n"]) expect([q, filtreEntreprise({ q }, CONNUS)]).toEqual([q, "personnel"]);
    // Le même mot, quand il ne nomme personne de connu, ou au milieu d'un autre.
    expect(filtreEntreprise({ q: "exemple" }, [])).toBe("libre");
    expect(filtreEntreprise({ q: "exemplaire" }, CONNUS)).toBe("libre");
  });

  it("par une valeur que personne ne connaît : un nom, un téléphone, un e-mail, une adresse", () => {
    for (const q of ["Julie Fictive", "M. Fictif", "06 12 34 56 78", "autre@exemple.fr", "12 rue des Lilas, 75011 Paris"]) expect([q, filtreEntreprise({ q }, CONNUS)]).toEqual([q, "personnel"]);
  });

  it("à côté d'un mot de santé", () => {
    expect(filtreEntreprise({ motif: "grossesse de Camille" }, CONNUS)).toBe("personnel");
    expect(filtreEntreprise({ motif: "allergie", q: "+41 79 555 01 23" }, CONNUS)).toBe("personnel");
  });

  it("par une clé, à toute profondeur, sous toutes ses écritures", () => {
    for (const cle of [
      "patient_id", "patientId", "PATIENT-ID", "patientid", "idPatient", "id_patient", "personne", "personId", "client", "clients", "customer_id", "visiteur", "contact", "téléphone", "telephone", "phoneNumber",
      "numero_telephone", "tel", "mobile", "courriel", "e-mail", "email", "mail", "adresse_e-mail", "prénom", "first_name", "user_id", "pa\u200Btient", "ｐａｔｉｅｎｔ",
      "nom_famille", "nom_de_famille", "nomComplet", "date_naissance", "dateDeNaissance", "birthdate", "date_of_birth", "dob", "adresse", "address", "avs", "numero_avs", "assure_id", "beneficiaire", "membre",
      "member_id", "destinataire", "sender_id", "prospect_id", "lead_id", "portable", "instagram", "pseudo", "dossierPatient", "dossierpatient", "refpatient", "userids",
      "ne_le", "geboren", "anniversaire", "guest", "locataire", "conjoint", "abonne", "nss", "numero_securite_sociale", "codice_fiscale", "insurance_number", "account_id", "wa_id", "handle", "codepatient",
      "kunde", "kundeId", "Patientin", "patientennummer", "telefon", "vorname", "nachname", "geburtsdatum", "paziente", "telefono", "cognome", "cliente", "paciente",
    ]) {
      expect([cle, filtreEntreprise({ [cle]: 12 }, CONNUS)]).toEqual([cle, "personnel"]);
      expect([cle, filtreEntreprise({ filtres: [{ ou: { [cle]: null } }] }, CONNUS)]).toEqual([cle, "personnel"]);
    }
  });

  it("par une clé cachée dans un texte en JSON", () => {
    expect(filtreEntreprise({ requete: '{"patient_id": 12}' }, CONNUS)).toBe("personnel");
    expect(filtreEntreprise({ requete: '[{"filtre": "{\\"client\\": 12}"}]' }, CONNUS)).toBe("personnel");
  });

  it("par le nom d'un champ ou un numéro, écrits dans une valeur", () => {
    for (const q of ["patient_id=4821", "patient_id: 4821", "{'patient_id': 4821}", "patient 4821", "client no 4821", "Patientin Nr. 4821", "PATIENT-ID 4821", "visiteur 4821", "patientId", "date_naissance"])
      expect([q, filtreEntreprise({ q }, [])]).toEqual([q, "personnel"]);
    expect(filtreEntreprise({ filtres: [{ champ: "patient_id", valeur: 4821 }] }, [])).toBe("personnel");
    expect(filtreEntreprise({ filtre: ["patient_id", "=", 4821] }, [])).toBe("personnel");
    for (const e of [{ champ: "patient", valeur: 4821 }, { filtre: ["patient", "=", 4821] }, { table: "patients", id: 4821 }]) expect([e, filtreEntreprise(e, [])]).toEqual([e, "personnel"]);
    for (const q of ["patient", "conseils au patient", "contact", "laser 3 séances"]) expect([q, filtreEntreprise({ q }, [])]).toEqual([q, "libre"]);
  });

  it("une demande ordinaire qui parle de clients, de personnes ou de téléphones ne désigne personne", () => {
    for (const q of [
      "coque iPhone 15", "WhatsApp Business", "ordinateur portable 15 pouces", "forfait mobile 20 Go", "carte cadeau client 50", "table 4 personnes samedi 20h", "chambre 2 personnes 3 nuits",
      "consultation nouveau patient 45 min", "tarif patient 2027", "conseils patients 24 h après laser", "lentilles de contact -2.5", "ordonnance de mon médecin", "ordonnance de lunettes",
    ])
      expect([q, filtreEntreprise({ q }, CONNUS)]).toEqual([q, "libre"]);
    for (const e of [{ nb_personnes: 4 }, { personnes: 4 }, { guests: 2 }, { lead_time: 3 }]) expect([e, filtreEntreprise(e, CONNUS)]).toEqual([e, "libre"]);
    for (const [valeur, q] of [["Eva Lu", "évaluation"], ["Ma In", "soin des mains"]]) expect([q, filtreEntreprise({ q }, [{ valeur, genre: "personne" }])]).toEqual([q, "libre"]);
  });

  it("par le nom d'une personne connue, collé, suivi d'un chiffre, ou très court", () => {
    for (const q of ["camille1", "CamilleExemple", "camilleexemple", "exemple_camille", "c a m i l l e exemple"]) expect([q, filtreEntreprise({ q }, CONNUS)]).toEqual([q, "personnel"]);
    for (const [valeur, q] of [["Li Wu", "wu"], ["Marie Exemple75", "exemple75"], ["Marie Exemple75", "exemple"], ["@camille1990", "Camille1990"], ["Camille Thi Van", "rendez-vous Van"]])
      expect([q, filtreEntreprise({ q }, [{ valeur, genre: "personne" }])]).toEqual([q, "personnel"]);
    expect(filtreEntreprise({ filtre: { exemple: 1 } }, CONNUS)).toBe("personnel");
  });

  it("une particule ne nomme personne, ni une clé qui a le mot d'un nom", () => {
    expect(filtreEntreprise({ zone: "dos" }, [{ valeur: "Maria dos Santos", genre: "personne" }])).toBe("libre");
    expect(filtreEntreprise({ page: 2 }, [{ valeur: "Jean Page", genre: "personne" }])).toBe("libre");
  });

  it("« nom », « name » et « id » seuls nomment aussi un soin ou un service", () => {
    for (const cle of ["nom", "name", "id", "nom_service", "serviceName", "personnalise", "telescope", "clientele_max"]) expect([cle, filtreEntreprise({ [cle]: "laser" }, CONNUS)]).toEqual([cle, "libre"]);
  });
});

describe("une donnée qui ne part jamais", () => {
  const CLE_API = "sk_" + "test_" + "4eC39HqLyjWDarjtT1zdp7dc";
  const FORMATS: Record<string, string[]> = {
    "une carte": ["4111 1111 1111 1111", "4111111111111111", "4111-1111-1111-1111", "5555 5555 5555 4444"],
    "un IBAN": ["CH93 0076 2011 6238 5295 7", "CH9300762011623852957", "FR14 2004 1010 0505 0001 3M02 606"],
    "une clé d'API": [CLE_API, "AKIA" + "Z7Q2XK4M9WPL3TNB"],
    "un numéro d'assuré": ["756.9217.0769.85", "756 9217 0769 85", "7569217076985"],
  };
  const TOUS = Object.values(FORMATS).flat();
  const refuse = (v: string) => expect([v, filtreEntreprise({ service: v }, [])]).toEqual([v, "refus"]);

  it("une carte, un IBAN, une clé, un numéro d'assuré", () => {
    TOUS.forEach(refuse);
    for (const v of TOUS) expect([v, cleGeste({ arguments: { service: v } })]).toEqual([v, "donnee_sensible"]);
  });

  it("à côté d'un mot de santé, devant, derrière et des deux côtés", () => {
    for (const v of TOUS) for (const s of ["cancer", "grossesse", "thérapie", "Ärztin"]) [`${s} ${v}`, `${v} ${s}`, `${s}:${v}, ${s}`, `${s}\n${v}`, `${s}-${v}`, `${s}/${v}`].forEach(refuse);
  });

  it("collée à un mot de santé, sans un blanc", () => {
    for (const v of TOUS) for (const s of ["cancer", "grossesse", "therapie", "thérapie"]) [`${s}_${v}`, `${v}_${s}`, `${s}__${v}__${s}`].forEach(refuse);
    for (const v of TOUS.filter((x) => /^\d/.test(x))) for (const s of ["cancer", "grossesse", "thérapie"]) [`${s}${v}`, `${v}${s}`, `${s}${v}${s}`].forEach(refuse);
  });

  it("sous des signes invisibles, avec ou sans un mot de santé", () => {
    for (const v of TOUS) {
      const cache = v.split("").join("\u200B");
      [cache, `${v.slice(0, 6)}\u00AD${v.slice(6)}`, `cancer ${cache}`, `can\u200Bcer ${cache}`, `${cache} \u2060grossesse`].forEach(refuse);
    }
  });

  it("sous un échappement JSON, avec ou sans un mot de santé", () => {
    const echappe = (v: string) => `\\u00${v.charCodeAt(0).toString(16)}${v.slice(1)}`;
    for (const v of TOUS) [echappe(v), `cancer\\n${v}`, `\\n${v}`, `cancer ${echappe(v)}`, `{\\"soin\\":\\"grossesse\\",\\"n\\":\\"${v}\\"}`].forEach(refuse);
  });

  it("dans une clé d'argument, au fond d'un objet, entre deux valeurs", () => {
    for (const v of TOUS) {
      expect([v, filtreEntreprise({ filtres: [{ [v]: 1 }] }, [])]).toEqual([v, "refus"]);
      expect([v, filtreEntreprise({ a: { b: ["grossesse", v] } }, [])]).toEqual([v, "refus"]);
    }
  });

  it("le reste du vocabulaire sensible, seul et avec un mot de santé", () => {
    for (const v of [
      "avocat", "divorce", "tribunal", "mise en demeure", "plainte contre", "garde à vue", "casier judiciaire", "testament", "religion", "religieuse", "il est catholique", "syndiqué", "membre du syndicat",
      "homosexuel", "orientation sexuelle", "parti politique", "mot de passe", "password", "code secret", "passeport", "permis de conduire", "violences conjugales", "viol", "ordonnance de protection", "mon salaire",
      "le salaire de Marie", "mon fils de 8 ans", "ordonnance pénale", "ordonnance penale", "ordonnance d'expulsion", "ordonnance de placement", "expertise psychiatrique pénale", "thérapie de conversion",
      "conversion therapy", "Konversionstherapie", "terapia di conversione", "hormonothérapie de transition", "chirurgie de réassignation", "chirurgie d'affirmation de genre",
      "hormonothérapie féminisante", "ordonnance du juge", "ordonnance de saisie", "ordonnance d'arrestation", "psychiatre pénitentiaire", "hospitalisation d'office",
    ]) {
      refuse(v);
      for (const s of ["cancer", "grossesse", "dépression", "ordonnance", "Ärztin"]) [`${s} ${v}`, `${v} ${s}`, `${v}, ${s}`, `${s}\n${v}`].forEach(refuse);
    }
  });

  it("une tournure fermée qu'un mot de santé cache, prend ou coupe", () => {
    for (const v of [
      "mot cancer de passe", "sevrage aux religion", "sevrage aux mot de passe", "sevrage aux_mot/de/passe", "sevrage aux_CH93 0076 2011 6238 5295 7", "allergic to password nuts", "anti-religion-thérapie", "passWordMedical", "medical_password", "mot_de_passe_grossesse", "ordonnance de pro\u200Btection", "reli-\ngion et cancer",
      "cancer\u200Breligion\u200Bcancer", "can\u200Bcer mot de passe", "ordonnance\nde\nprotection",
    ])
      refuse(v);
  });

  it("des arguments trop longs, et une réponse rapide jusqu'à la borne", () => {
    refuse("laser ".repeat(400));
    const duree = (q: string) => {
      const debut = performance.now();
      filtreEntreprise({ q }, CONNUS);
      return performance.now() - debut;
    };
    duree("laser");
    for (const m of ["grossesse_", "cancer_", "sevrage aux laser_", "can\u200Bcer_", "Ärztin_", "anti-dépresseurs_"]) {
      const plein = m.repeat(Math.floor(450 / m.length));
      for (const q of [plein, `${plein}\\-\n`, `${plein.slice(0, 220)}${"can\u200Bcer_".repeat(28)}\\-\n`]) expect(duree(q)).toBeLessThan(1500);
    }
  });

  it("un texte que la lecture ne peut pas finir, ou des arguments trop profonds", () => {
    refuse("a".repeat(2_000_001));
    let e: Record<string, unknown> = { service: "laser" };
    for (let i = 0; i < 20_000; i++) e = { a: e };
    expect(filtreEntreprise(e, [])).toBe("refus");
  });
});
