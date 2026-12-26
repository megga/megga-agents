// Les adresses dont le numéro suit la rue (passerelle/src/pseudonymes.ts, « La rue et son numéro ») : l'ordre courant en Suisse, en
// Allemagne, en Autriche et en Italie. Les règles seules, sans le détecteur. Un essai par écriture lue, puis ce qui leur ressemble
// et doit rester lisible : une date, une quantité, une place dans un classement.
//
// Les adresses et les noms sont inventés.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Message, RequeteModele } from "../commun/modele";
import { contientA } from "../passerelle/src/classes";
import { fuite, nouvelleTable, pseudonymiser, pseudonymiserLu, reidentifier } from "../passerelle/src/pseudonymes";
import { journal, viderJournaux } from "./c3-outils";

/** Le texte masqué, contrôlé : rien ne fuit, et le retour le rend tel qu'il est écrit (`blancs` : à ses retours à la ligne près). */
function masque(brut: string, passer: typeof pseudonymiser | typeof pseudonymiserLu = pseudonymiser, blancs = false): { texte: string; valeurs: string[] } {
  const table = nouvelleTable();
  const { texte } = passer(brut, table, []);
  const lu = (x: string) => (blancs ? x.replace(/\s+/g, " ") : x);
  expect(lu(reidentifier(texte, table)), brut).toBe(lu(brut));
  expect(fuite(texte, table, []), brut).toBeNull();
  return { texte, valeurs: Object.values(table.jetons) };
}
/** Chaque adresse, seule et dans une phrase, devient un seul jeton. */
function entieres(adresses: string[]): void {
  for (const a of adresses) {
    expect(masque(a).texte, a).toBe("[ADRESSE_1]");
    for (const [avant, apres] of [["Le colis part au dépôt, ", ", merci."], ["adresse : ", "\nMerci"], ["(", ")"], ["", " est la bonne adresse."]])
      expect(masque(`${avant}${a}${apres}`).texte, `${avant}${a}${apres}`).toBe(`${avant}[ADRESSE_1]${apres}`);
  }
}
/** Ces textes sortent tels quels. */
function lisibles(textes: string[]): void {
  for (const t of textes) expect(masque(t).texte, t).toBe(t);
}

describe("la rue, puis son numéro", () => {
  it("en français de Suisse", () => {
    entieres([
      "rue du Marché 3", "chemin du Lac 18", "Avenue de la Gare 5", "Route de Berne 34", "Rue de l'Hôtel-de-Ville 7", "Rue de l’Industrie 9", "Quai du Mont-Blanc 21", "Place Centrale 2",
      "Impasse des Lilas 4", "Boulevard de Grancy 12", "bd de Grancy 12", "av. de la Gare 5", "Av. d'Ouchy 60", "Ch. des Vignes 8", "rte de Chancy 59", "Ruelle du Temple 1", "Allée des Tilleuls 6",
      "Rue Pierre et Marie Curie 5", "rue du général Dufour 24", "Rue du Dr. Roux 3", "Rue St-Jean 11", "Rue du 31-Décembre 8", "Rue du 1er Août 12", "Rue Neuve 3", "Sentier des Crêtes 14",
    ]);
  });

  it("en allemand", () => {
    entieres([
      "Bahnhofstrasse 12", "Bahnhofstraße 12", "Hauptstr. 5", "Hauptstr.5", "Bahnhofstr 12", "bahnhofstrasse 12", "Kirchweg 3", "Marktgasse 10", "Lindenplatz 4", "Limmatquai 12", "Hirschengraben 7", "Seeallee 9",
      "Albert-Einstein-Strasse 21", "Zürcher Strasse 45", "St. Galler Strasse 45", "Berliner Platz 6", "Lange Gasse 3",
    ]);
  });

  it("en allemand, derrière une préposition : seule dans son champ, dans une phrase, ou devant son code postal", () => {
    for (const [t, attendu] of [
      ["Am Bach 4a", "[ADRESSE_1]"],
      ["Adresse: Am Bach 4a", "Adresse: [ADRESSE_1]"],
      ["Paul Durand\nAn der Aare 5\n3000 Bern", "[PERSONNE_1]\n[ADRESSE_1]\n[ADRESSE_2]"],
      ["Ich wohne Im Grund 3.", "Ich wohne [ADRESSE_1]."],
      ["Danke. Zur Linde 3, 8001 Zürich", "Danke. [ADRESSE_1], [ADRESSE_2]"],
      ["Unter den Linden 5", "[ADRESSE_1]"],
    ])
      expect(masque(t).texte, t).toBe(attendu);
  });

  it("en italien", () => {
    entieres(["Via Nassa 7", "Piazza Grande 3", "Viale Stefano Franscini 12", "Via della Posta 4", "Vicolo dell'Orto 2", "Corso Elvezia 4", "Via S. Gottardo 15", "piazza Grande 3"]);
    for (const [t, attendu] of [
      ["abito in via Nassa 7", "abito in [ADRESSE_1]"],
      ["abito in via della posta 4", "abito in [ADRESSE_1]"],
      ["via Nassa 7, 6900 Lugano", "[ADRESSE_1], [ADRESSE_2]"],
      ["Via Nassa 7 (Lugano)", "[ADRESSE_1] (Lugano)"],
    ])
      expect(masque(t).texte, t).toBe(attendu);
  });

  it("avec une lettre, une plage ou « n° »", () => {
    entieres([
      "Rue du Marché 18b", "Rue du Marché 18B", "Rue du Marché 18 bis", "Rue du Marché 18ter", "Bahnhofstrasse 12a", "Via Nassa 7A", "Rue du Marché 12-14", "Rue du Marché 12 - 14", "Bahnhofstrasse 12/14", "Bahnhofstrasse 12\u201314",
      "Bahnhofstrasse 12a-14b", "Rue du Marché n° 3", "Rue du Marché no 3", "Bahnhofstrasse Nr. 12", "Via Nassa n. 7", "Rue\u00a0du\u00a0Marché\u00a03", "Rue du  Marché   3",
    ]);
    expect(masque("Rue du Marché 18 B, au fond").texte).toBe("[ADRESSE_1], au fond");
    expect(masque("Rue du Marché 18 a brûlé.").texte).toBe("[ADRESSE_1] a brûlé.");
    expect(masque("Rue du Marché, 3, 1204 Genève").texte).toBe("[ADRESSE_1], [ADRESSE_2]");
    expect(masque("Via Roma, 12\n6900 Lugano").texte).toBe("[ADRESSE_1]\n[ADRESSE_2]");
  });

  it("sans majuscule, quand rien d'autre qu'une adresse ne finit là", () => {
    for (const [t, attendu] of [
      ["j'habite rue du marché 3", "j'habite [ADRESSE_1]"],
      ["rdv chemin du lac 18 à 14h", "rdv [ADRESSE_1] à 14h"],
      ["avenue de la petite gare 5, merci", "[ADRESSE_1], merci"],
      ["AVENUE DE LA GARE 5\n1003 Lausanne", "[ADRESSE_1]\n[ADRESSE_2]"],
    ])
      expect(masque(t).texte, t).toBe(attendu);
  });

  it("avec le code postal et la ville, sur une ou deux lignes", () => {
    for (const [t, attendu] of [
      ["rue du Marché 3, 1204 Genève", "[ADRESSE_1], [ADRESSE_2]"],
      ["rue du Marché 3,1204 Genève", "[ADRESSE_1],[ADRESSE_2]"],
      ["rue du Marché 3 - 1204 Genève", "[ADRESSE_1] - [ADRESSE_2]"],
      ["Rue du Marché n° 3/1204 Genève", "[ADRESSE_1]/[ADRESSE_2]"],
      ["Rue du Marché 3-2000 Neuchâtel", "[ADRESSE_1]-[ADRESSE_2]"],
      ["69003 Rue du Lac 3", "[ADRESSE_2] [ADRESSE_1]"],
      ["8001 Bahnhofstrasse 12", "[ADRESSE_2] [ADRESSE_1]"],
      ["chemin du Lac 18\n1003 Lausanne", "[ADRESSE_1]\n[ADRESSE_2]"],
      ["chemin du Lac 18\r\n1003 Lausanne\r\nSuisse", "[ADRESSE_1]\r\n[ADRESSE_2]\r\nSuisse"],
      ["Bahnhofstrasse 12, 8001 Zürich", "[ADRESSE_1], [ADRESSE_2]"],
      ["Bahnhofstrasse 12, CH-8001 Zürich", "[ADRESSE_1], [ADRESSE_2]"],
      ["Bahnhofstrasse 12 8001 Zürich", "[ADRESSE_1] [ADRESSE_2]"],
      ["Bahnhofstrasse 12\t8001 Zürich", "[ADRESSE_1]\t[ADRESSE_2]"],
      // Un code postal suisse qui se lit comme une année : la rue et son numéro devant lui le disent.
      ["rue du Marché 3, 2000 Neuchâtel", "[ADRESSE_1], [ADRESSE_2]"],
      ["Rue du Marché 3\n1950 Sion", "[ADRESSE_1]\n[ADRESSE_2]"],
      // Sans numéro, le code postal n'en est pas un.
      ["Rue du Marché 1204 Genève", "[ADRESSE_1] [ADRESSE_2]"],
      ["Place du Marché, 1204 Genève", "[ADRESSE_1], [ADRESSE_2]"],
      ["Place du Marché\n1204 Genève", "[ADRESSE_1]\n[ADRESSE_2]"],
      ["Place du Marché, CH-1204 Genève", "[ADRESSE_1], [ADRESSE_2]"],
      ["rdv place du marché, 1204 Genève", "rdv [ADRESSE_1], [ADRESSE_2]"],
    ])
      expect(masque(t).texte, t).toBe(attendu);
  });

  it("avec sa case postale", () => {
    for (const [t, attendu] of [
      ["Rue du Marché 3, case postale 45, 1211 Genève", "[ADRESSE_1], [ADRESSE_2], [ADRESSE_3]"],
      ["Rue du Marché 3\nCase postale 1234\n1211 Genève", "[ADRESSE_1]\n[ADRESSE_2]\n[ADRESSE_3]"],
      ["Bahnhofstrasse 12, Postfach 45, 8021 Zürich", "[ADRESSE_1], [ADRESSE_2], [ADRESSE_3]"],
      ["Via Nassa 7, casella postale 12, 6901 Lugano", "[ADRESSE_1], [ADRESSE_2], [ADRESSE_3]"],
      ["Case postale 45", "[ADRESSE_1]"],
      ["P.O. Box 45, 8021 Zürich", "[ADRESSE_1], [ADRESSE_2]"],
    ])
      expect(masque(t).texte, t).toBe(attendu);
  });

  it("chaque adresse d'une liste a son jeton", () => {
    expect(masque("rue du Marché 3, rue du Lac 5").texte).toBe("[ADRESSE_1], [ADRESSE_2]");
    expect(masque("Rue du Marché 3\nRue du Lac 5\nBahnhofstrasse 12\nVia Nassa 7").texte).toBe("[ADRESSE_1]\n[ADRESSE_2]\n[ADRESSE_3]\n[ADRESSE_4]");
    // La ville de la seconde rue la suit aussi.
    expect(masque("Rue du Marché 3\nRue du Lac 5, 2000 Neuchâtel").texte).toBe("[ADRESSE_1]\n[ADRESSE_2], [ADRESSE_3]");
    expect(masque("Rue du Marché 3\nRue du Lac 5 1204 Genève").texte).toBe("[ADRESSE_1]\n[ADRESSE_2]");
    expect(masque("Rue du Marché 3\nAv. du Dr. Roux 76 69003 Lyon").texte).toBe("[ADRESSE_1]\n[ADRESSE_2] [ADRESSE_3]");
    expect(masque("Kirchweg 7, rue Neuve 40 av. de l'Hôtel-de-Ville 20").texte).toBe("[ADRESSE_1], [ADRESSE_2] [ADRESSE_3]");
    expect(masque("Rue Neuve 7\nplace St-Jean 51\nAvenue du Dr. Roux").texte).toBe("[ADRESSE_1]\n[ADRESSE_2]\nAvenue du Dr. [PERSONNE_1]");
    expect(masque("Av. du Dr. Roux 89 ch. du Dr. Roux 33").texte).toBe("[ADRESSE_1] [ADRESSE_2]");
    expect(masque("Rue du Marché 4\nroute de la Gare Nr. 16 rue du lac 36.50").texte).toBe("[ADRESSE_1]\n[ADRESSE_2] [ADRESSE_3].50");
    // Collées, elles ne se chevauchent pas.
    expect(masque("rue Neuve 15 bis-Platz 21").texte).toBe("[ADRESSE_1]-Platz 21");
    expect(masque("Rue du Marché 3/Bahnhofstrasse 12").texte).toBe("[ADRESSE_1]/[ADRESSE_2]");
    // La règle du numéro devant prenait la suite de la seconde rue : elle la prend encore.
    for (const t of ["rue du Marché 3, rue du Lac code 4471B", "rue du Marché 3, rue du Lac 5 code 4471B"]) expect(masque(t).texte, t).toBe("[ADRESSE_1], [ADRESSE_2]");
    expect(masque("rue du Marché 3, puis rue du Marché 3 encore").texte).toBe("[ADRESSE_1], puis [ADRESSE_1] encore");
  });

  it("le numéro devant la rue se lit comme avant", () => {
    for (const [t, attendu, valeur] of [
      ["12 rue du Marché, 1204 Genève", "[ADRESSE_1], [ADRESSE_2]", "12 rue du Marché"],
      ["12 rue de la Gare 5 code 44", "[ADRESSE_1]", "12 rue de la Gare 5 code 44"],
      ["12 bis, chemin du Lac 18", "[ADRESSE_1]", "12 bis, chemin du Lac 18"],
    ]) {
      const r = masque(t);
      expect(r.texte, t).toBe(attendu);
      expect(r.valeurs[0], t).toBe(valeur);
    }
  });
});

describe("la rue et ses voisins", () => {
  it("un nom au-dessus de la rue a son jeton, sans le premier mot de la rue", () => {
    const { texte, valeurs } = masque("Paul Durand\nRue du Marché 3\n1204 Genève\n079 555 01 23");
    expect(texte).toBe("[PERSONNE_1]\n[ADRESSE_1]\n[ADRESSE_2]\n[TELEPHONE_1]");
    expect(valeurs).toContain("Paul Durand");
    expect(masque("M. Durand, Bahnhofstrasse 12").texte).toBe("M. [PERSONNE_1], [ADRESSE_1]");
  });

  it("un mot à majuscule seul, contre la rue ou la ville, reste masqué : il l'était avec elle", () => {
    for (const [t, attendu] of [
      ["Durand\nRue du Marché 3", "[ADRESSE_1]"],
      ["Voir Durand Bahnhofstrasse 12", "[ADRESSE_1]"],
      ["Durand-rue Neuve 12", "[ADRESSE_1]"],
      ["Bahnhofstrasse 12 8001 Zürich\nDurand", "[ADRESSE_1] [ADRESSE_2]"],
      ["Rue du Marché 1204 Genève\nDurand", "[ADRESSE_1] [ADRESSE_2]"],
      ["Bonjour\nRue du Marché 3", "Bonjour\n[ADRESSE_1]"],
      ["Livraison rue du Marché 3", "Livraison [ADRESSE_1]"],
      ["Bahnhofstrasse 12 8001 Zürich\nBonjour", "[ADRESSE_1] [ADRESSE_2]\nBonjour"],
    ]) {
      const r = masque(t, pseudonymiser, true).texte;
      expect(r, t).not.toMatch(/Durand|Rue|strasse|Zürich|Genève/);
      if (!t.includes("Durand")) expect(r, t).toBe(attendu);
    }
    // Une ville emporte son code postal, pas une année.
    for (const t of ["Adresse : 69003 Lyon-chemin du Lac 17", "Adresse : 69003 Lyon Chemin du Lac 17"]) expect(masque(t, pseudonymiser, true).texte, t).toMatch(/^Adresse : \[ADRESSE_\d\]$/);
    expect(masque("Depuis 2026 Durand-chemin du Lac 17", pseudonymiser, true).texte).toMatch(/^Depuis 2026 \[ADRESSE_\d\]$/);
    // Il ne se masque pas ailleurs pour autant, et un JSON reste un JSON au retour.
    expect(masque("Livraison Rue du Marché 3. La livraison est payée.").texte).toMatch(/^\[ADRESSE_\d\]\. La livraison est payée\.$/);
    const table = nouvelleTable();
    const { texte } = pseudonymiserLu(JSON.stringify({ a: "Durand\nRue du Marché 3" }), table, []);
    expect(JSON.parse(reidentifier(texte, table))).toEqual({ a: "Durand Rue du Marché 3" });
    // Dans les consignes, un nom tient sur sa ligne : rien à garder.
    expect(pseudonymiser("Note\nRue du Marché 3", nouvelleTable(), [], true).texte).toBe("Note\n[ADRESSE_1]");
  });

  it("le nom de la rue, masqué ailleurs dans le texte, l'est comme une adresse", () => {
    const table = nouvelleTable();
    expect(pseudonymiser("Route de Berne 34. Berne et la via Nassa. Via Nassa 7. Merci Seeallee 9. Voir cette Seeallee. Rue du Dr. Roux 3. Voir ce Roux.", table, []).texte).not.toMatch(/Berne|Nassa|Seeallee|Roux/);
    // La voie, elle, n'est à personne.
    expect(masque("Bonjour\nRue du Marché 3. La rue est calme.").texte).toBe("Bonjour\n[ADRESSE_1]. La rue est calme.");
    expect(Object.keys(table.jetons).every((j) => j.startsWith("[ADRESSE_"))).toBe(true);
  });

  it("un téléphone, un numéro d'assuré, un lien ou un courriel à côté gardent leur jeton", () => {
    for (const [t, attendu] of [
      ["Rue du Marché 3 079 555 01 23", "[ADRESSE_1] [TELEPHONE_1]"],
      ["079 555 01 23 Rue du Marché 3", "[TELEPHONE_1] [ADRESSE_1]"],
      ["https://exemple.fr,rue du Marché 3", "[LIEN_1],[ADRESSE_1]"],
      ["https://exemple.fr;Bahnhofstrasse 12;8001 Zürich", "[LIEN_1];[ADRESSE_1];[ADRESSE_2]"],
      ["paul@exemple.fr, Via Nassa 7", "[COURRIEL_1], [ADRESSE_1]"],
      ["Rue du Marché 3, AVS 756.9217.0769.85", "[ADRESSE_1], AVS [NUMERO_1]"],
      ["Rue du Marché 3, dossier 48291", "[ADRESSE_1], dossier [NUMERO_1]"],
    ])
      expect(masque(t).texte, t).toBe(attendu);
    expect(masque("Keller AG-Lindenplatz 9").texte).toBe("[ORGANISATION_1]-[ADRESSE_1]");
    expect(masque("Rue du Marché 3 1003 Lausanne Dr. Weber").texte).toBe("[ADRESSE_1] [ADRESSE_2] Dr. [PERSONNE_1]");
    expect(masque("Rue du Marché 3 1752 Villars-sur-Glâne-n° 48291").texte).toBe("[ADRESSE_1] [ADRESSE_2]-n° [NUMERO_1]");
    expect(masque("Rue du Marché 3 1204 Genève-dossier 48291").texte).toBe("[ADRESSE_1] [ADRESSE_2]-dossier [NUMERO_1]");
    for (const ville of ["2300 La Chaux-de-Fonds", "59650 Villeneuve-d'Ascq", "84800 L'Isle"]) expect(masque(`Voir rue du Marché 3 ${ville}, merci`).texte, ville).toBe("Voir [ADRESSE_1] [ADRESSE_2], merci");
    // Une carte d'essai derrière le numéro reste entière : le contrôle de sortie la reconnaît.
    for (const t of ["Rue du Marché 41 - 4111 1111 1111 1111", "Rue du Marché 41/4111 1111 1111 1111", "Rue du Marché 41 4111 1111 1111 1111"]) expect(masque(t).texte, t).toContain("4111 1111 1111 1111");
    // Le numéro d'assuré qui commence là où finirait la rue n'est pas coupé.
    for (const t of ["Vu rue du Marché 1 85 05 78 990 094 49", "Vu rue du Marché 1 85 05 78 990 094", "Vu rue du Marché 1 850578 990094"]) expect(masque(t).texte, t).toBe("Vu rue du Marché [NUMERO_1]");
    // Un nombre devant un jeton n'est un code postal que devant une rue ; une ville collée à une rue garde le sien.
    expect(masque("4471 paul@exemple.fr").texte).toBe("4471 [COURRIEL_1]");
    expect(masque("1204 GenèveLindenplatz 27").texte).not.toContain("1204");
  });

  it("dans du JSON, entier, coupé ou recopié", () => {
    const corps = "Paul Durand\nRue du Marché 3\n1204 Genève";
    const attendu = "[PERSONNE_1]\n[ADRESSE_1]\n[ADRESSE_2]";
    for (const ecrit of [(x: string) => JSON.stringify({ a: x }), (x: string) => JSON.stringify({ d: JSON.stringify({ a: x }) }), (x: string) => `Résultat :\n${JSON.stringify([1, x])}`, (x: string) => JSON.stringify({ a: x, b: "suite" }).slice(0, -3)])
      expect(masque(ecrit(corps), pseudonymiserLu).texte, ecrit(corps)).toBe(ecrit(attendu));
    expect(masque('{"rue":"Bahnhofstrasse 12","npa":8001}', pseudonymiserLu).texte).toBe('{"rue":"[ADRESSE_1]","npa":8001}');
    expect(masque('{"a":"Am Bach 4a","b":"via Nassa 7\\n6900 Lugano"}', pseudonymiserLu).texte).toBe('{"a":"[ADRESSE_1]","b":"[ADRESSE_2]\\n[ADRESSE_3]"}');
    const table = nouvelleTable();
    expect(pseudonymiserLu('Range {"a":"Rue du Marché 3\\n1204 Genève\\tBureau"}', table, [], false, undefined, true).texte).toBe('Range {"a":"[ADRESSE_1]\\n[ADRESSE_2]\\tBureau"}');
  });
});

describe("ce qui ressemble à une adresse et reste lisible", () => {
  it("un mot de la rue sans nom de rue", () => {
    lisibles(["place 12 du classement", "via 3 étapes", "la route 66", "Platz 3", "auf Platz 3", "en route depuis 3 jours", "une place à 12 euros", "la rue compte 3 commerces", "rue fermée 3 jours", "mise en place du 3 au 5", "Rue 3", "rue barrée 12.", "place du classement 3", "le CP 12", "Postfach 3 ist voll"]);
  });

  it("un nom commun, puis un nombre", () => {
    lisibles([
      "chemin de fer 2026", "chemin de fer 12", "place de parc 12", "mise en place de la phase 3", "mise en place de la version 2 en mai", "la route du projet compte 3 étapes", "La route du clone a répondu 401.", "la place du chat est 3e", "place du marché 3 personnes",
      "Parkplatz 3", "Arbeitsplatz 12", "Tabellenplatz 3", "Listenplatz 3", "Flugsteig 3", "Heimweg 3", "In der Woche 12", "In der Version 3", "payé via le portail 3 fois", "via Stripe 12 paiements", "Registr. 12", "Abstr. 12",
      "la rue du village 12 maisons", "rue du Bourg, 12 commerces", "die Bahnhofstrasse, 12 Geschäfte", "unser schulweg 3 mal", "PLACE DES PRIX 12 GAGNANTS",
    ]);
  });

  it("les voies de Suisse sans nom ou moins courantes, et les numéros d'Autriche", () => {
    for (const [t, attendu] of [
      ["Grand-Rue 12, 1204 Genève", "[ADRESSE_1], [ADRESSE_2]"],
      ["vu Grand'Rue 12 hier", "vu [ADRESSE_1] hier"],
      ["Grande Rue 3", "[ADRESSE_1]"],
      ["elle habite grand-rue 12.", "elle habite [ADRESSE_1]."],
      ["Square du Mont-Blanc 3", "[ADRESSE_1]"],
      ["Montée du Château 5", "[ADRESSE_1]"],
      ["Rond-Point de Plainpalais 3", "[ADRESSE_1]"],
      ["Cours de Rive 2", "[ADRESSE_1]"],
      ["le cours de la gare 2, 1204 Genève", "le [ADRESSE_1], [ADRESSE_2]"],
      ["Taborstrasse 12/3/4", "[ADRESSE_1]"],
      ["Mariahilfer Straße 12/3/4, 1070 Wien", "[ADRESSE_1], [ADRESSE_2]"],
      ["rdv Passage du Marché 3 à 14 h", "rdv [ADRESSE_1] à 14 h"],
      ["route de la GARE 12", "[ADRESSE_1]"],
    ])
      expect(masque(t).texte, t).toBe(attendu);
  });

  it("les mots techniques et les composés allemands qui ne sont pas des rues", () => {
    for (const t of ["la route GET 200", "route API 404", "la route de l'API 404", "Lösungsweg 2", "Rechtsweg 3", "Liegeplatz 12", "Ausbildungsplatz 3", "Studienplatz 3", "Praktikumsplatz 3", "Bildungsweg 2", "DateStr 12", "QueryStr 5", "Place de la Fête 12/3/26", "la grand-rue 3 fois barrée", "la grand-rue compte", "la grand-rue 3 commerces", "le cours de la bourse 12.", "Cours de Français 2 commence"])
      expect(pseudonymiser(t, nouvelleTable(), [], false, undefined, false).texte, t).toBe(t);
    for (const t of ["passage de Windows 10 à Windows 11", "Passage de Windows 10 à 11", "montée de Windows 10 vers 11"]) expect(masque(t).texte, t).not.toContain("ADRESSE");
  });

  it("ce qui suit l'adresse garde sa règle : un titre, une autre rue, une référence, une cellule", () => {
    for (const [t, attendu] of [
      ["Bahnhofstrasse 12\t8001\tDr. Weber", "[ADRESSE_1]\t[ADRESSE_2]\tDr. [PERSONNE_1]"],
      ["Hauptstr. 5 10115 Prof. Klein", "[ADRESSE_1] [ADRESSE_2] Prof. [PERSONNE_1]"],
      ["Kirchweg 5-52/1204 Genève", "[ADRESSE_1]/[ADRESSE_2]"],
      ["Rue du Lac 3\t1204 Genève\tPaul Durand", "[ADRESSE_1]\t[ADRESSE_2]\t[PERSONNE_1]"],
      ["8001 Zürich Dr. Weber", "[ADRESSE_1] Dr. [PERSONNE_1]"],
      ["Rue du Lac 3 1204 Rue du Marché 5", "[ADRESSE_1] [ADRESSE_2]"],
      ["Rue du Lac 3 1204 Route de Berne 34", "[ADRESSE_1] [ADRESSE_2]"],
      ["Rue du Marché 3\t1204 Genève\tRue du Lac 5\t1003 Lausanne", "[ADRESSE_1]\t[ADRESSE_2]\t[ADRESSE_3]\t[ADRESSE_4]"],
      ["Rue du Marché 3 1204 Genève Bahnhofstrasse 12 8001 Zürich", "[ADRESSE_1] [ADRESSE_2] [ADRESSE_3] [ADRESSE_4]"],
      ["Rue du Marché 3 1204 Genève Via Nassa 7", "[ADRESSE_1] [ADRESSE_2] [ADRESSE_3]"],
      ["dossier de Lindenplatz 12-AB48291", "dossier de [ADRESSE_1]"],
      ["dossier de Lindenplatz 12-AB48291-7", "dossier de [PRENOM_1] [NUMERO_1]"],
      ["Rue du Lac 12/App3, 1204 Genève", "[ADRESSE_1], [ADRESSE_2]"],
      ["Bahnhofstrasse 12/A3 8001 Zürich", "[ADRESSE_1] [ADRESSE_2]"],
      ["Rue du Lac 3 CH-2000 Neuchâtel", "[ADRESSE_1] [ADRESSE_2]"],
      ["Passage des Lions 6 au 3e étage", "[ADRESSE_1] au 3e étage"],
      ["Rendez-vous au Cours de Rive 2, 1204 Genève", "Rendez-vous au [ADRESSE_1], [ADRESSE_2]"],
      ["Livraison en Place du Marché 3", "Livraison en [ADRESSE_1]"],
      ["Rue de l'Office 3, 1204 Genève", "[ADRESSE_1], [ADRESSE_2]"],
      ["chemin du plan 12, 1204 Genève", "[ADRESSE_1], [ADRESSE_2]"],
      ["Rue du Marché 3 1204 Genève Ruelle du Temple 1", "[ADRESSE_1] [ADRESSE_2] [ADRESSE_3]"],
      ["Rue du Marché 3 1204 Ruelle du Temple 1", "[ADRESSE_1] [ADRESSE_3] [ADRESSE_2]"],
      ["Rue du Marché 3 1204 Genève Grand-Rue 12", "[ADRESSE_1] [ADRESSE_2] [ADRESSE_3]"],
      ["Rue du Marché 3 1204 Genève Zürcher Strasse 45 8001 Zürich", "[ADRESSE_1] [ADRESSE_2] [ADRESSE_3] [ADRESSE_4]"],
      ["Rue du Marché 3 8001 Zürich Am Bach 4a", "[ADRESSE_1] [ADRESSE_2] [ADRESSE_3]"],
      ["Via Nassa 7 6826 Riva San Vitale", "[ADRESSE_1] [ADRESSE_2]"],
      ["Piazza Grande, 6826 Riva San Vitale", "[ADRESSE_1], [ADRESSE_2]"],
      ["Bahnhofstrasse 12-CH-8001 Zürich", "[ADRESSE_1]-[ADRESSE_2]"],
      ["Chemin du Dr. des Alpes 3 et des fleurs des champs", "[ADRESSE_1] et des fleurs des champs"],
    ])
      expect(masque(t).texte, t).toBe(attendu);
  });

  it("sans les règles des noms, un titre derrière un code postal est masqué comme avant", () => {
    const sans = (t: string) => pseudonymiser(t, nouvelleTable(), [], false, undefined, false).texte;
    expect(sans("8001 Zürich Frau Keller")).toBe("[ADRESSE_1]");
    expect(sans("Kirchweg 53\tCH-3000 Bern\tDurand")).toBe("[ADRESSE_1]\t[ADRESSE_2]");
  });

  it("un JSON avec des tabulations reste un JSON au retour", () => {
    for (const ligne of ["Bahnhofstrasse 12\t8001 Zürich\tSchweiz", "Rue du Lac 3\t1204 Genève\tSuisse", "Am Bach 4\t8001\tGenève", "Vu\n1204 Genève\tSuisse", "3 rue du Lac\t1204 Genève", "Rue du Lac,\n3", "Bonjour\n8001 Zürich Prof. Klein\nMario Rossi", "Bonjour\n8001 Zürich Frau Keller\nMario Rossi"]) {
      const table = nouvelleTable();
      const { texte } = pseudonymiserLu(JSON.stringify({ r: ligne }), table, []);
      expect(texte, ligne).not.toMatch(/Zürich|Schweiz|Genève|Suisse/);
      expect(JSON.parse(reidentifier(texte, table)).r.replace(/\s/g, " "), ligne).toBe(ligne.replace(/\s/g, " "));
    }
    // Hors d'un JSON, le texte revient tel quel, même à côté d'un JSON cité.
    for (const t of ["3 rue du Lac\t1204 Genève", 'Réponse : {"a":"x\\ny"}\nTableau :\n3 rue du Lac\t1204 Genève\tSuisse']) {
      const table = nouvelleTable();
      expect(reidentifier(pseudonymiserLu(t, table, []).texte, table), t).toBe(t);
    }
  });

  it("« mise en place », « au cours de » et les mots de travail ne sont pas des rues", () => {
    for (const t of ["Nous préparons la mise en place du sprint 12.", "Mise en place du Module 3 lundi", "la mise en place de la solution 2, puis tests", "la mise en place d'Office 365", "on a mis en place le Portail 2", "la mise en Place du Portail 2", "au cours du Trimestre 3", "en cours de Livraison 3", "Passage du Plan 2 au Plan 3", "en route de nuit 3.", "place de concert 2, rang 4", "quai de chargement 3", "la place du sprint 12.", "la route du plan 3.", "la route de la version 3.", "le chemin de la phase 3.", "la place du 3.", "Golfplatz 18", "Garagenplatz 12", "Zahlungsweg 2", "Vertriebsweg 2", "In der Tabelle 3"])
      expect(pseudonymiser(t, nouvelleTable(), [], false, undefined, false).texte, t).toBe(t);
  });

  it("deux mots allemands à majuscule, là où la règle des noms ne passe pas", () => {
    for (const t of ["Der Platz 3", "Erster Platz 3", "Mein Platz 3", "Am Ende 3 Punkte", "Am Montag 12"]) expect(pseudonymiser(t, nouvelleTable(), [], false, undefined, false).texte, t).toBe(t);
  });

  it("un titre suivi d'une date, d'une heure ou d'un montant", () => {
    for (const x of ["Place de la Fête", "Rue de la Paix", "Bahnhofstrasse"])
      for (const suite of ["2026", "24.12.2026", "24/12/2026", "24-12-2026", "12 décembre 2026", "12. Dezember 2026", "12 au 14 mai", "14h30", "14h", "14 h", "14:30", "12.50", "12,50", "12 500", "3 heures", "12 Uhr", "12 CHF", "12 %", "3 jours"]) {
        const r = masque(`${x} ${suite}`).texte;
        expect(r.endsWith(` ${suite}`), `${x} ${suite} : ${r}`).toBe(true);
      }
  });

  it("la classe d'un texte ne dépend pas de ses adresses", () => {
    for (const t of ["Rue du Marché 3, 1204 Genève", "Bahnhofstrasse 12, 8001 Zürich", "Via Nassa 7"]) expect(contientA(t), t).toBe(false);
  });
});

describe("à la passerelle", () => {
  beforeEach(viderJournaux);
  const requete = (texte: string): RequeteModele => ({
    titulaire: "t_essai_adresses",
    tache: `adresses-${crypto.randomUUID()}`,
    gamme: "standard",
    niveau: "standard",
    systeme: "You are the user's personal AI clone.",
    outils: [],
    nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte }] }] satisfies Message[],
    connus: [],
    langue: "fr",
  });
  const partis = async () => (await journal()).filter((x) => x.chemin === "/v1/messages");

  it("une adresse que le détecteur ne nomme pas part masquée", async () => {
    const r = await env.PASSERELLE.generer(requete("Livre au chemin du Lac 18\n1003 Lausanne, ou Bahnhofstrasse 12, 8001 Zürich."));
    expect(r.route).toBe("exterieur");
    const l = await partis();
    expect(l.length).toBeGreaterThan(0);
    for (const x of l) expect(x.corps).not.toMatch(/chemin du Lac|Lausanne|Bahnhofstrasse|Zürich/);
    expect(l[0].corps).toContain("[ADRESSE_1]");
  });

  it("le détecteur en panne, rien ne part", async () => {
    const r = await env.PASSERELLE.generer(requete("DETECTEUR-EN-PANNE : livre au chemin du Lac 18, 1003 Lausanne."));
    expect(r).toMatchObject({ route: "maison" });
    expect(await partis()).toEqual([]);
  });
});
