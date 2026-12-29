// Les adresses dont le numéro suit la rue (passerelle/src/pseudonymes.ts, « La rue et son numéro ») : l'ordre courant en Suisse, en
// Allemagne, en Autriche et en Italie. Les règles seules, sans le détecteur. Un essai par écriture lue, puis ce qui leur ressemble
// et doit rester lisible : une date, une quantité, une place dans un classement.
//
// Les adresses et les noms sont inventés.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Message, RequeteModele } from "../commun/modele";
import { contientA } from "../passerelle/src/classes";
import { ecrituresDeLocalite, estLocaliteEnAnnee } from "../passerelle/src/localites-annees";
import { fuite, jetonsDeValeurs, nouvelleTable, pseudonymiser, pseudonymiserLu, reidentifier } from "../passerelle/src/pseudonymes";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { filtre } from "../src/titulaire/tiers";
import { dans, inscrire, journal, viderJournaux } from "./c3-outils";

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
      ["Voir Durand Bahnhofstrasse 12", "[PERSONNE_n] [ADRESSE_n]"],
      ["Durand-rue Neuve 12", "[ADRESSE_1]"],
      ["Durand'rue Neuve 12", "[ADRESSE_1]"],
      ["Bahnhofstrasse 12 8001 Zürich\nGmbH", "[ADRESSE_1] [ADRESSE_2]"],
      ["Bahnhofstrasse 12 8001 Zürich\nDurand", "[ADRESSE_1] [ADRESSE_2]"],
      ["Rue du Marché 1204 Genève\nDurand", "[ADRESSE_1] [ADRESSE_2]"],
      ["Bonjour\nRue du Marché 3", "Bonjour\n[ADRESSE_1]"],
      ["Livraison rue du Marché 3", "Livraison [ADRESSE_1]"],
      ["Bahnhofstrasse 12 8001 Zürich\nBonjour", "[ADRESSE_1] [ADRESSE_2]\nBonjour"],
    ]) {
      const r = masque(t, pseudonymiser, true).texte;
      expect(r, t).not.toMatch(/Durand|Rue|strasse|Zürich|Genève/);
      expect(r.replace(/_\d+\]/g, "_n]"), t).toBe(attendu.replace(/_\d+\]/g, "_n]"));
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
      "la rue du village 12 maisons", "rue du Bourg, 12 commerces", "die Bahnhofstrasse, 12 Geschäfte", "unser schulweg 3 mal", "unser schulweg 3 Etappen", "PLACE DES PRIX 12 GAGNANTS",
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
    // Après un point, sans ville derrière : deux mots et un nombre ne font pas une adresse.
    expect(masque("Gut. Im Norden 3 und mehr").texte).toBe("Gut. [PERSONNE_1] 3 und mehr");
    for (const t of ["Der Platz 3", "Erster Platz 3", "Mein Platz 3", "Am Ende 3 Punkte", "Am Montag 12"]) expect(pseudonymiser(t, nouvelleTable(), [], false, undefined, false).texte, t).toBe(t);
  });

  it("un titre suivi d'une date, d'une heure ou d'un montant", () => {
    for (const x of ["Place de la Fête", "Rue de la Paix", "Bahnhofstrasse"])
      for (const suite of ["2026", "24.12.2026", "24/12/2026", "24-12-2026", "12 décembre 2026", "12. Dezember 2026", "12 au 14 mai", "14h30", "14h", "14 h", "14:30", "12.50", "12,50", "12 500", "3 heures", "12 Uhr", "12 CHF", "12 %", "3 jours"]) {
        const r = masque(`${x} ${suite}`).texte;
        expect(r.endsWith(` ${suite}`), `${x} ${suite} : ${r}`).toBe(true);
      }
  });

  it("le jour d'une date derrière une rue sans numéro, pour chaque mois, entier ou abrégé", () => {
    const mois = {
      fr: "janvier février mars avril mai juin juillet août septembre octobre novembre décembre janv. févr. fév. avr. juil. sept. oct. nov. déc.",
      de: "Januar Jänner Februar Feber März April Mai Juni Juli August September Oktober November Dezember Jan. Jän. Feb. Mär. Mrz. Apr. Jun. Jul. Aug. Sep. Sept. Okt. Nov. Dez.",
      it: "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre gen. feb. mar. apr. mag. giu. lug. ago. set. sett. ott. nov. dic.",
      en: "January February March April May June July August September October November December Jan Feb Mar Apr Jun Jul Aug Sep Sept Oct Nov Dec",
    };
    for (const m of Object.values(mois).join(" ").split(" "))
      for (const suite of [`12 ${m} à 14h`, `12. ${m} 2026, 14 Uhr`, `31 ${m}`, `12.-24. ${m}`, `5./6. ${m}`, `5. und 6. ${m}`, `12 au 14 ${m}`, `12-${m}-2026`, `12.${m} 2026`])
        for (const x of ["Visite rue du Lac", "Besuch Bahnhofstrasse", "Am Münsterplatz"]) {
          const r = masque(`${x} ${suite}`).texte;
          expect(r.endsWith(` ${suite}`), `${x} ${suite} : ${r}`).toBe(true);
        }
    lisibles(["Visite rue du Lac 12 sept. à 14h", "Visite rue du Lac 12/Dec/2026", "am Lindenplatz 12 et 13 mai", "am Lindenplatz 12 bis 14. Mai", "am Lindenplatz 12 al 14 maggio", "am Lindenplatz 12 e 13 maggio", "am Lindenplatz 12 to 14 May", "am Lindenplatz 12 and 13 May", ...["Gen", "Mag", "Giu", "Lug", "Ago", "Set", "Sett", "Ott"].map((m) => `am Lindenplatz 12 ${m} 2026`), "Loyer rue du Lac 1450 mars 2026"]);
    for (const m of ["January", "February", "July", "September", "October", "November", "December"]) expect(masque(`Visite rue du Lac ${m} 12`).texte, m).toMatch(/ 12$/);
  });

  it("derrière une adresse, un nom qui s'écrit comme un mois n'en fait pas une date", () => {
    for (const [t, attendu] of [
      ["Bahnhofstrasse 12 Jan Müller", "[ADRESSE_1] [PERSONNE_1]"],
      ["Bahnhofstrasse 12 May Keller", "[ADRESSE_1] [PERSONNE_1]"],
      ["Bahnhofstrasse 12 Mag. Huber", "[ADRESSE_1] Mag. Huber"],
      ["Via Nassa 12 Ott", "[ADRESSE_1] Ott"],
      // Un mois n'a que 31 jours.
      ["visite Bahnhofstrasse 45 September 2026", "visite [ADRESSE_1] September 2026"],
      ["Visite rue du Lac 132 mars 2026", "Visite [ADRESSE_1] mars 2026"],
      ["Visite rue du Lac 12b mars 2026", "Visite [ADRESSE_1] mars 2026"],
      ["Rue du Lac 1250", "[ADRESSE_1]"],
    ])
      expect(masque(t, pseudonymiser, true).texte.replace(/_\d/g, "_1"), t).toBe(attendu);
  });

  it("dans un tableau collé, un loyer ou une année suivis d'un état ne sont pas une ville", () => {
    for (const etat of ["Loué", "Louée", "Libre", "Vendu", "Vacant", "Occupé", "Disponible", "Réservé", "Payé", "Verkauft", "Vermietet", "Frei", "Leer", "Besetzt", "Bezahlt", "Offen", "Reserviert", "Affittato", "Venduto", "Libero", "Occupato", "Pagato", "Sold", "Rented", "Available", "Paid", "Oui", "Non", "Ja", "Nein", "Appartement", "Studio", "Wohnung", "Bureau", "Büro", "Garage", "Free", "Occupied", "Yes", "Janvier", "September", "Franken", "Personen", "Gäste", "Teilnehmer", "Plätze", "Meter"])
      for (const n of ["1450", "2019"]) {
        expect(masque(`Rue du Lac 3\t${n}\t${etat}`).texte, etat).toBe(`[ADRESSE_1]\t${n}\t${etat}`);
        expect(masque(`Bahnhofstrasse 12 ${n} ${etat}`).texte, etat).toBe(`[ADRESSE_1] ${n} ${etat}`);
      }
    for (const [t, attendu] of [
      ["Rue du Lac 3\t1204\tGenève", "[ADRESSE_1]\t[ADRESSE_2]"],
      ["Rue du Lac 3\t2000\tNeuchâtel", "[ADRESSE_1]\t[ADRESSE_2]"],
      // La ville de la ligne reste masquée derrière l'état.
      ["Rue du Lac 3\t1450\tLoué\t1204\tGenève", "[ADRESSE_1]\t1450\tLoué\t[ADRESSE_2]"],
      // « Loué » est aussi une ville, avec cinq chiffres ; un mot inconnu reste lu comme une ville.
      ["Rue du Lac 3\t72540\tLoué", "[ADRESSE_1]\t[ADRESSE_2]"],
      ["Rue du Lac 3\t3991\tBetten", "[ADRESSE_1]\t[ADRESSE_2]"],
      ["Rue du Lac 3\t8500\tFreienbach", "[ADRESSE_1]\t[ADRESSE_2]"],
      ["Rue du Lac 3\t1450\tInconnu", "[ADRESSE_1]\t[ADRESSE_2]"],
      ["Rue du Lac 3 - 1450 Loué", "[ADRESSE_1] - 1450 Loué"],
      // Au début d'une ligne ou d'un champ, la règle du code postal lit comme avant.
      ["Rue du Lac 3, 1450 Loué", "[ADRESSE_1], [ADRESSE_2]"],
      ["Rue du Lac 3\n1450 Loué", "[ADRESSE_1]\n[ADRESSE_2]"],
      ["1450 Loué", "[ADRESSE_1]"],
    ])
      expect(masque(t).texte, t).toBe(attendu);
  });

  it("une quantité, un prix ou une heure derrière une rue sans numéro", () => {
    const suites = [
      "1450.-", "1450.- par mois", "1450.\u2013", "1450,- CHF", "1450 par mois", "1450/mois", "850 pro Monat", "850 al mese", "850 per month", "1450 fr. net", "1450 SFr.", "1450 francs", "1450 Franken", "1450 franchi", "50 Rappen", "50 centimes", "12 £",
      "85 m²", "85m²", "85 m2", "85 m³", "85 qm", "85 mq", "85 mètres", "85 Meter", "85 metri", "12 cm", "3 kilomètres", "3 Kilometer", "3 litres",
      "4 Zimmer", "4-Zimmer-Wohnung", "4 Zi.", "3-pièces", "3 pièces", "3 ½ pièces", "3 1/2 pièces", "3 chambres", "3 camere", "3 locali", "3 rooms", "3 bedrooms", "3 appartements", "3 logements", "3 Wohnungen", "3 étages", "3 Etagen", "3 piani", "12 places", "12 Plätze", "12 posti", "12 seats", "2 lits", "2 Betten", "2 letti", "2 beds",
      "12 personnes", "12 Personen", "12 Pers.", "12 persone", "12 people", "12 invités", "12 Gäste", "12 guests", "12 ospiti", "12 participants", "12 Teilnehmer",
      "5 minutes", "5 Minuten", "5 minuti", "5 mins", "3 heures 30", "3 Stunden", "2 Std.", "3 ore", "3 hours", "2 nuits", "2 nuitées", "2 Nächte", "2 notti", "2 nights", "3 jours", "3 Tage", "3 giorni", "3 days", "2 semaines", "2 Wochen", "2 settimane", "2 weeks", "3 mois", "3 Monate", "3 mesi", "3 months", "5 ans", "5 années", "5 Jahre", "5 anni", "5 years",
      "3 fois", "3 mal", "3 Mal", "3 volte", "3 times", "2 pm", "2 PM", "2 p.m.", "9 AM", "9 AM demain", "9 am", "9 a.m.", "9 o'clock",
    ];
    for (const suite of suites) for (const x of ["Loyer rue du Lac", "loyer Rue du Lac", "am Lindenplatz"]) expect(masque(`${x} ${suite}`).texte, `${x} ${suite}`).toBe(`${x} ${suite}`);
    lisibles(["Loyer rue du Lac CHF 1450", "am Lindenplatz 1200 Personen", "loyer Rue du Lac EUR 1450", "Loyer rue du Lac USD 1450"]);
  });

  it("derrière une adresse entière, ce qui ressemble à une quantité lui laisse son numéro", () => {
    for (const [t, attendu] of [
      ["Bahnhofstrasse 4 Zimmer 12", "[ADRESSE_1] Zimmer 12"],
      ["abito in via Nassa 7 ore 14", "abito in [ADRESSE_1] ore 14"],
      ["Bahnhofstrasse 12 am Montag", "[ADRESSE_1] am Montag"],
      ["Bahnhofstrasse 12 am\nBahnhof", "[ADRESSE_1] am\nBahnhof"],
      ["BAHNHOFSTRASSE 12 AM SEE", "[ADRESSE_1] AM SEE"],
      ["Bahnhofstrasse 12 Fr. Abend", "[ADRESSE_1] Fr. Abend"],
      ["Bahnhofstrasse 12 Fr. 14 Uhr", "[ADRESSE_1] Fr. 14 Uhr"],
      ["Bahnhofstrasse 12 Anni Keller", "[ADRESSE_1] [PERSONNE_1]"],
      ["Bahnhofstrasse 5a Zimmer", "[ADRESSE_1] Zimmer"],
      ["Rue du Lac 24 bis-Zimmer", "[ADRESSE_1]-Zimmer"],
      ["Rue du Lac 3 chambre 12", "[ADRESSE_1] chambre 12"],
      ["Bahnhofstrasse 12 Woche 3", "[ADRESSE_1] Woche 3"],
      // « n° » annonce un numéro, pas une quantité.
      ["Rue du Lac n° 12 chambres à louer", "[ADRESSE_1] chambres à louer"],
      ["Rue du Lac no 12 chambres à louer", "[ADRESSE_1] chambres à louer"],
      ["Rue du Lac numéro 12 chambres à louer", "[ADRESSE_1] chambres à louer"],
      ["Bahnhofstrasse Nr. 12 Personen", "[ADRESSE_1] Personen"],
      ["Via della Posta n. 12 camere", "[ADRESSE_1] camere"],
      ["Rue du Piano 3 chambres", "Rue du Piano 3 chambres"],
      ["Rue du Lac n° 12 décembre 2026", "[ADRESSE_1] décembre 2026"],
      ["Rue du Lac n° 5 - 12. September", "[ADRESSE_1] - 12. September"],
      ["Rue du Lac n° 12 au 14.12", "[ADRESSE_1] au 14.12"],
      ["Rue du Lac n° 12-14, 12 mai 2026", "[ADRESSE_1], 12 mai 2026"],
      ["Rue du Lac n° 12-14 mai 2026", "[ADRESSE_1] mai 2026"],
      ...["Place du Marché 12, 13 et 14 décembre", "Hauptstrasse 12, 13 und 14. Mai", "Via della Posta 12, 13 e 14 maggio", "Rue du Lac 12, 13 and 14 May"].map((t): [string, string] => [t, t]),
      ["Bahnhofstrasse Nr. 26,- merci", "[ADRESSE_1],- merci"],
      ["Rue du Lac 9 - 2e étage", "[ADRESSE_1] - 2e étage"],
      ["Rue du Lac 9, 12 mai 2026", "[ADRESSE_1], 12 mai 2026"],
      ...["CHF", "SFr", "EUR", "USD", "€", "£", "$"].map((m): [string, string] => [`Rue du Lac 9 ${m} 1450`, `[ADRESSE_1] ${m} 1450`]),
      ["Rue du Lac n° 9/1er étage", "[ADRESSE_1]/1er étage"],
      ["Rue du Lac 9-3ème étage", "[ADRESSE_1]-3ème étage"],
      ["Bahnhofstrasse 39ter 4.7.2026", "[ADRESSE_1] 4.7.2026"],
      ["Rue du Lac 3 quater à louer", "[ADRESSE_1] à louer"],
      ["Bahnhofstrasse 39bis 4.7.2026", "[ADRESSE_1] 4.7.2026"],
      // Une annonce : l'adresse, un tiret, puis le logement, le prix ou la date.
      ["Am Bach 36 - 1450.-", "[ADRESSE_1] - 1450.-"],
      ["Seeallee 4 - 1450 fr.", "[ADRESSE_1] - 1450 fr."],
      ["Rue du Lac 12 - 1450.- par mois", "[ADRESSE_1] - 1450.- par mois"],
      ["Rue du Lac 12 - 1'450.-", "[ADRESSE_1] - 1'450.-"],
      ["Rue du Lac 12 - 4.5 pièces", "[ADRESSE_1] - 4.5 pièces"],
      ["Bahnhofstrasse 12 \u2013 4 Zimmer", "[ADRESSE_1] \u2013 4 Zimmer"],
      ["Bahnhofstrasse 12 / 85 m²", "[ADRESSE_1] / 85 m²"],
      ["visite Bahnhofstrasse 45 - 12. September", "visite [ADRESSE_1] - 12. September"],
      ["visite Bahnhofstrasse 5 - 12. September", "visite Bahnhofstrasse 5 - 12. September"],
      ["ouvert rue du Lac 12 - 14 h", "ouvert rue du Lac 12 - 14 h"],
      ["ouvert rue du Lac 12 - 14 Uhr", "ouvert rue du Lac 12 - 14 Uhr"],
      ["rue du Lac 2-3 chambres", "rue du Lac 2-3 chambres"],
      ["Bahnhofstrasse 12  Zimmer", "Bahnhofstrasse 12  Zimmer"],
      ["Rue du Lac 12.-1204 Genève", "[ADRESSE_1].-1204 Genève"],
      ["Rue du Lac 12.-Merci", "[ADRESSE_1].-Merci"],
    ])
      expect(masque(t, pseudonymiser, true).texte, t).toBe(attendu);
  });

  it("une place de parc, un siège ou un accès ; un pays ou un téléphone derrière l'adresse", () => {
    lisibles(["Fensterplatz 12", "Gangplatz 12", "Aussenparkplatz 5", "Besucherparkplatz 5", "chemin d'accès 2", "Route d'accès 2"]);
    for (const [t, attendu] of [
      ["Chemin d'accès 2, 1204 Genève", "[ADRESSE_1], [ADRESSE_2]"],
      ["Rue du Lac 29/Suisse-CH-3000 Bern", "[ADRESSE_1]/Suisse-[ADRESSE_2]"],
      ["Rue du Lac n° 29/Suisse-CH-3000 Bern", "[ADRESSE_1]/Suisse-[ADRESSE_2]"],
      ["Rue du Lac n° 29.CH-3000 Bern", "[ADRESSE_1].[ADRESSE_2]"],
      ["Case postale n° 1053-A-48291\tZürcher Strasse 28", "Case postale n° [NUMERO_1]\t[ADRESSE_1]"],
      ["Postfach 003\t109 34 84", "Postfach [TELEPHONE_1]"],
      ["Postfach 30\t8001\tZürich", "[ADRESSE_1]\t[ADRESSE_2]"],
    ])
      expect(masque(t).texte, t).toBe(attendu);
  });

  it("la classe d'un texte ne dépend pas de ses adresses", () => {
    for (const t of ["Rue du Marché 3, 1204 Genève", "Bahnhofstrasse 12, 8001 Zürich", "Via Nassa 7"]) expect(contientA(t), t).toBe(false);
  });
});

describe("la ville et la rue s'arrêtent là où commence autre chose", () => {
  /** La casse du retour est celle de la première écriture : seule la lecture est contrôlée ici, avec le contrôle de sortie. */
  const comme = (paires: string[][]) => {
    for (const [t, attendu] of paires) {
      const table = nouvelleTable();
      const { texte } = pseudonymiser(t, table, []);
      expect(texte, t).toBe(attendu);
      expect(fuite(texte, table, []), t).toBeNull();
      expect(reidentifier(texte, table).replace(/\s+/g, " ").toLowerCase(), t).toBe(t.replace(/\s+/g, " ").toLowerCase());
    }
  };

  it("un mot qui annonce une référence n'est pas de la ville, dans toutes ses écritures", () => {
    const annonces = ["Facture", "facture", "FACTURE", "Dossier", "Client", "Contrat", "Réf.", "Ref", "Référence", "Reference", "Commande", "Police", "Compte", "Ticket", "No", "No.", "Numéro", "Numero", "N°", "Facture n°"];
    for (const m of annonces)
      for (const [avant, attendu, entre] of [
        ["Rue du Marché 3 - 1204 Genève", "[ADRESSE_1] - [ADRESSE_2]", " - "],
        ["Rue du Marché 3 1204 Genève", "[ADRESSE_1] [ADRESSE_2]", " "],
        ["Rue du Marché 3, 1204 Genève", "[ADRESSE_1], [ADRESSE_2]", " "],
        ["Rue du Marché 3\t1204\tGenève", "[ADRESSE_1]\t[ADRESSE_2]", "\t"],
        ["Rue du Marché 3 1204 Genève", "[ADRESSE_1] [ADRESSE_2]", "-"],
        ["Rue du Marché 3, 1204 Genève", "[ADRESSE_1], [ADRESSE_2]", "-"],
        ["Rue du Marché 3 1204 Genève", "[ADRESSE_1] [ADRESSE_2]", "'"],
        ["Rue du Marché 3, 1204 Genève", "[ADRESSE_1], [ADRESSE_2]", "'"],
        ["1204 Genève", "[ADRESSE_1]", " - "],
        ["Rue du Marché 3 - 1470 Estavayer-le-Lac", "[ADRESSE_1] - [ADRESSE_2]", " / "],
        ["place Centrale 7462", "[ADRESSE_1]", "  "],
      ]) {
        const { texte } = masque(`${avant}${entre}${m} 48291`, pseudonymiser, true);
        expect(texte.replace(/\[NUMERO_\d\]$/, "[N]"), `${avant}${entre}${m}`).toBe(`${attendu}${entre}${m} [N]`);
      }
    comme([
      ["Rue du Marché 3 - 1204 Genève - Dossier FR-2026-00123", "[ADRESSE_1] - [ADRESSE_2] - Dossier [NUMERO_1]"],
      ["Rue du Marché 3 - 1204 Genève - Client : 48291", "[ADRESSE_1] - [ADRESSE_2] - Client : [NUMERO_1]"],
      ["Rue du Marché 3 - 1204 Genève - Contrat Client 48291", "[ADRESSE_1] - [ADRESSE_2] - [PERSONNE_1] [NUMERO_1]"],
      ["1204 Dossier 48291", "[ADRESSE_1] Dossier [NUMERO_1]"],
      ["Rue du Marché 3 - 1204 Genève-les-Dossier 48291", "[ADRESSE_1] - [ADRESSE_2]-les-Dossier [NUMERO_1]"],
      ["Rue du Marché 3 - 1204 Genève-dossier n° 48291", "[ADRESSE_1] - [ADRESSE_2]-dossier n° [NUMERO_1]"],
      ["Rue du Lac 3 - 1204 Genève-dossier Loyer 48291", "[ADRESSE_1] - [ADRESSE_2]-dossier Loyer 48291"],
      ["le colis va Riva San Vitale Dossier 5892/8274", "le colis va [PERSONNE_1] [NUMERO_1]"],
      ["Grand-Rue Facture 1798/8064", "[PERSONNE_1] [NUMERO_1]"],
      ["Grand-Rue Facture 179/806", "[PERSONNE_1] [NUMERO_1]"],
      ["Dossier Rue du Lac 3", "Dossier [ADRESSE_1]"],
      ["Rue de la Police 5", "[ADRESSE_1]"],
    ]);
    expect(JSON.parse(masque(JSON.stringify({ a: "Rue du Marché 3 - 1204 Genève - Facture 48291" }), pseudonymiserLu).texte)).toEqual({ a: "[ADRESSE_1] - [ADRESSE_2] - Facture [NUMERO_1]" });
  });

  it("un nom détaché par un tiret garde son jeton, partout dans le texte ; une ville composée reste entière", () => {
    comme([
      ["Rue du Marché 3 - 1204 Genève - Paul Durand. Vu paul durand hier.", "[ADRESSE_1] - [ADRESSE_2] - [PERSONNE_1]. Vu [PERSONNE_1] hier."],
      ["Rue du Marché 3 - 1204 Genève -Paul Durand. Vu paul durand hier.", "[ADRESSE_1] - [ADRESSE_2] -[PERSONNE_1]. Vu [PERSONNE_1] hier."],
      ["Rue du Marché 3 - 1204 Genève- Paul Durand. Vu paul durand hier.", "[ADRESSE_1] - [ADRESSE_2]- [PERSONNE_1]. Vu [PERSONNE_1] hier."],
      ["1204 Genève - Paul Durand. Vu paul durand hier.", "[ADRESSE_1] - [PERSONNE_1]. Vu [PERSONNE_1] hier."],
      ["Rue du Marché 3 - 1204 Genève - Durand SARL. Vu durand sarl hier.", "[ADRESSE_1] - [ADRESSE_2] - [ORGANISATION_1]. Vu [ORGANISATION_1] hier."],
      ["Rue du Marché 3 - 1204 Genève - Suisse", "[ADRESSE_1] - [ADRESSE_2]"],
      ["Rue du Marché 3 - 1227 Carouge - Genève", "[ADRESSE_1] - [ADRESSE_2]"],
      ["1227 Carouge - Genève", "[ADRESSE_1]"],
      ["Rue du Marché 3 - 2300 La Chaux-de-Fonds", "[ADRESSE_1] - [ADRESSE_2]"],
      ["Rue du Marché 3 - 1400 Yverdon-les-Bains", "[ADRESSE_1] - [ADRESSE_2]"],
      ["Rue du Marché 3 - 8640 Rapperswil-Jona", "[ADRESSE_1] - [ADRESSE_2]"],
      ["Rue du Marché 3 - 59650 Villeneuve-d'Ascq", "[ADRESSE_1] - [ADRESSE_2]"],
      // Un nom, puis un autre tiret : tout reste à la ville, et le nom se masque aussi plus loin.
      ["1204 Genève - Paul Durand - Keller. Vu paul durand hier.", "[ADRESSE_1]. Vu [ADRESSE_2] hier."],
      ["Rue du Marché 3 - 1204 Genève - Paul Durand - Keller. Vu paul durand hier.", "[ADRESSE_1] - [ADRESSE_2]. Vu [ADRESSE_3] hier."],
      // Un quartier en minuscules, puis un nom.
      ["Rue du Lac 3 1204 Genève-cornavin Durand", "[ADRESSE_1] [ADRESSE_2]"],
      ["Bahnhofstrasse 12 8001 Zürich-von Arx", "[ADRESSE_1] [ADRESSE_2]"],
      ["Rue du Lac 3 1204 Genève-cornavin Paul Durand. Vu paul durand hier.", "[ADRESSE_1] [ADRESSE_2] [PERSONNE_1]. Vu [PERSONNE_1] hier."],
      ["Rue du Lac 3 - 1204 Genève-cornavin\nJulie", "[ADRESSE_1] - [ADRESSE_3]"],
      ["Rue du Lac 3 1204 Yverdon-les-bains-Dr. Weber", "[ADRESSE_1] [ADRESSE_2]-les-bains-Dr. [PERSONNE_1]"],
      ["Rue du Lac 3 1204 Genève-chez Paul. Vu paul hier.", "[ADRESSE_1] [ADRESSE_2]-chez [PRENOM_1]. Vu [PRENOM_1] hier."],
      ["Rue du Lac 3 1204 Genève-l’eau Weber", "[ADRESSE_1] [ADRESSE_3]"],
      ["Rue du Lac 3 1204 Genève-cornavin est loin.", "[ADRESSE_1] [ADRESSE_2] est loin."],
      ["Rue du Lac 3 1204 Genève-client Paul Durand", "[ADRESSE_1] [ADRESSE_2]-client [PERSONNE_1]"],
      ["Rue du Lac 3 1204 Genève-chez Paul Durand", "[ADRESSE_1] [ADRESSE_2]-chez [PERSONNE_1]"],
      ["Rue du Lac 3 1204 Genève-cornavin Dr. Weber", "[ADRESSE_1] [ADRESSE_2] Dr. [PERSONNE_1]"],
      ["chez Paul'Hauptstrasse 7. Vu paul hier.", "chez [PRENOM_1]'[ADRESSE_1]. Vu [PRENOM_1] hier."],
    ]);
  });

  it("derrière un titre, chaque nom a son jeton", () => {
    comme([
      ["8001 Zürich Dr-Weber", "[ADRESSE_1]"],
      ["1204 Genève Mme Martin - Keller. Vu martin hier.", "[ADRESSE_1]. Vu [ADRESSE_2] hier."],
      ["1204 Genève - Mme Martin - Keller", "[ADRESSE_1]"],
      ["1204 Genève Mme Martin", "[ADRESSE_1] Mme [PERSONNE_1]"],
      ["Bahnhofstrasse 12 8001 Zürich\nDr-Weber", "[ADRESSE_1] [ADRESSE_3]"],
      ["1204 Genève Monsieur Paul Durand\nJulie Martin\nClaire Weber", "[ADRESSE_1] Monsieur [PERSONNE_1]"],
      ["Dr. Paul Durand\nJulie Martin\nClaire Weber", "Dr. [PERSONNE_1]"],
      ["1204 Genève Dr. Keller chez Nadia", "[ADRESSE_1] Dr. [PERSONNE_1] chez [PRENOM_2]"],
      ["Dr. Keller avec Nadia", "Dr. [PERSONNE_1] avec [PRENOM_2]"],
      ["Dr. paul durand Demain", "Dr. [PERSONNE_1] Demain"],
      ["Dr. Keller pour Nadia", "Dr. [PERSONNE_1] pour [PRENOM_2]"],
    ]);
  });

  it("un nom à la place de la ville se masque partout, en minuscules et en capitales, d'un message à l'autre", () => {
    for (const t of [
      "Adresse\tLoyer\tLocataire\nRue du Lac 3\t1450\tPaul Durand\n\nrelance paul durand stp",
      "Rue du Lac 3\t2019\tPaul Durand\n\nrelance paul durand stp",
      "Rue du Lac 3 1450 Paul Durand\nrelance PAUL DURAND",
      "Rue du Lac 3, 1450 Paul Durand\nrelance paul durand",
      "Rue du Lac 3\t1450\tPaul Durand - Keller Weber\nrelance paul durand",
    ])
      expect(pseudonymiser(t, nouvelleTable(), []).texte, t).not.toMatch(/durand/i);
    // Un mot seul, derrière son article, seulement là où le code postal ne se lit pas seul.
    expect(pseudonymiser("Bahnhofstrasse 12 / 2300 La Chaux-de-Fonds. avec CHAUX-DE-FONDS", nouvelleTable(), []).texte).toBe("[ADRESSE_1] / [ADRESSE_2]. avec [ADRESSE_3]");
    expect(pseudonymiser("Bahnhofstrasse 12 / 2400 Le Locle. avec LOCLE", nouvelleTable(), []).texte).toBe("[ADRESSE_1] / [ADRESSE_2]. avec [ADRESSE_3]");
    expect(pseudonymiser("Rue du Lac 3\t1450\tLe Goff\nrelance goff", nouvelleTable(), []).texte).toBe("[ADRESSE_1]\t[ADRESSE_2]\nrelance [ADRESSE_3]");
    expect(pseudonymiser("Rue du Lac 3\t1450\tLe Goff\nrelance goff\n1204 Genève", nouvelleTable(), []).texte).toContain("relance [ADRESSE_");
    for (const t of ["CH-1204 Genève- Le Goff - Mme Martin", "CH-1204 Genève -Le Goff - Mme Martin"]) expect(pseudonymiser(`${t}\nvu goff hier`, nouvelleTable(), []).texte, t).not.toContain("goff");
    for (const t of ["Rue du Lac 3, 1345 Le Lieu", "Rue du Lac 3\n1345 Le Lieu", "Rue du Lac 3 CH-1345 Le Lieu", "Rue du Lac 3, 2300 La Chaux-de-Fonds", "Rue du Lac 3, 1204 Genève"]) {
      const table = nouvelleTable();
      const suite = "Le lieu, à genève ou à la chaux-de-fonds";
      expect(pseudonymiser(`${t}. ${suite}`, table, []).texte.endsWith(`]. ${suite}`), t).toBe(true);
      expect(pseudonymiser(suite, table, []).texte, t).toBe(suite);
    }

    let graine = 742;
    const hasard = (n: number) => (graine = (graine * 48271) % 2147483647) % n;
    const un = <T,>(l: T[]) => l[hasard(l.length)];
    for (let i = 0; i < 400; i++) {
      const nom = `${un(["Paul", "Julie", "Jean-Pierre", "Zoé"])} ${un(["Durand", "Rochat", "Müller", "Bianchi"])}${un(["", "", " Favre"])}`;
      const rue = un(["Rue du Lac 3", "Bahnhofstrasse 12", "Via della Posta 4", "Case postale 45"]);
      const ligne = `${rue}${un(["\t", " ", ", ", "\n"])}${un(["1450", "2019", "2300", "CH-1204"])}${un(["\t", " "])}${nom}`;
      const redite = un([(x: string) => x.toLowerCase(), (x: string) => x.toUpperCase(), (x: string) => x])(nom);
      const [entre, suite] = [un(["\n", "\n\n", ". ", " ; "]), un(["relance", "vu", "appeler"])];
      const table = nouvelleTable();
      const lire = (t: string) => pseudonymiser(t, table, []).texte;
      const sortie = hasard(2) ? lire(`${ligne}${entre}${suite} ${redite} hier`) : `${lire(ligne)}\n${lire(`${suite} ${redite} hier`)}`;
      expect(sortie, `${ligne} : ${redite}`).not.toMatch(new RegExp(nom.split(" ").join("|"), "i"));
      expect(fuite(sortie, table, []), ligne).toBeNull();
    }
  });

  it("un nom à la place de la ville se masque partout, même réparti sur deux cellules ou composé", () => {
    for (const [nom, attendu] of [
      ["Paul\tDurand", "[ADRESSE_1]\t[ADRESSE_3]"],
      ["Paul\nDurand", "[ADRESSE_1]\t[ADRESSE_3]"],
      ["Paul\tDurand Favre", "[ADRESSE_1]\t[ADRESSE_2]\t[PERSONNE_1]"],
      ["Claire Schönweg", "[ADRESSE_1]\t[ADRESSE_3]"],
      ["Paul Rochat-dubois", "[ADRESSE_1]\t[ADRESSE_2]"],
      ["Paul Durand-client", "[ADRESSE_1]\t[ADRESSE_2]-client"],
      ["Jean-pierre Weber Durand", "[ADRESSE_1]\t[ADRESSE_2] [PERSONNE_1]"],
    ]) {
      const table = nouvelleTable();
      const texte = `Rue du Lac 3\t1450\t${nom}`;
      const sortie = pseudonymiser(texte, table, []).texte;
      expect(sortie, nom).toBe(attendu);
      expect(reidentifier(sortie, table), nom).toBe(texte);
      expect(pseudonymiser(`relance ${nom.toLowerCase().replace(/\s/g, " ")} demain`, table, []).texte, nom).toMatch(/^relance \[ADRESSE_\d\] demain$/);
    }
    // Un nom qui se lit comme une rue se retient entier : dans sa cellule, et avec le nombre qui le suit.
    const cellule = nouvelleTable();
    pseudonymiser("Rue du Lac 3\t1450\tClaire Schönweg\nMarco Bianchi", cellule, []);
    expect(pseudonymiser("relance claire schönweg demain", cellule, []).texte).toMatch(/^relance \[ADRESSE_\d\] demain$/);
    const lue = nouvelleTable();
    expect(pseudonymiser("Paul Schönweg 12", lue, []).texte).toMatch(/^\[ADRESSE_\d\]$/);
    expect(pseudonymiser("relance paul schönweg demain", lue, []).texte).toMatch(/^relance \[ADRESSE_\d\] demain$/);
    // Un titre ouvre la personne suivante : « Mme » n'est pas de ce nom.
    const table = nouvelleTable();
    pseudonymiser("Rue du Lac 3\t1204\tGenève\nMme Martin", table, []);
    expect(Object.values(table.jetons).join()).not.toMatch(/Mme/);
  });

  it("un prénom et un nom dans deux cellules, ou une entreprise et son contact, se masquent aussi dans la suite de la tâche", () => {
    for (const [texte, redits] of [
      ["Adresse\tLoyer\tPrénom\tNom\nRue du Lac 3\t1450\tPaul\tDurand", ["paul durand"]],
      ["Rue du Lac 3\t1450\tDurand\tPaul\t079 555 12 34", ["durand paul"]],
      ["Rue du Lac 3\t1450\tDurand\tPaul\t+41 79 555 12 34", ["durand paul"]],
      ["Rue du Lac 3\t1450\tPaul\u00a0Durand", ["paul durand", "paul\u00a0durand"]],
      ["Rue du Lac 3\t1450\tDurand\u00a0Paul\t079 555 12 34", ["durand paul"]],
      ["Rue du Lac 3\u00a01450\u00a0Paul\u00a0Durand", ["paul durand"]],
      ["Rue du Lac 3\t1450\tMüller Immobilien GmbH", ["müller immobilien gmbh"]],
      ["Rue du Lac 3\t1450\tKeller SA", ["keller sa"]],
      ["Rue du Lac 3 8001 Régie Müller Sàrl Petra Favre", ["petra favre", "régie müller sàrl"]],
      ["Tobias QuennozKeller Weg 12/3/4.", ["TOBIAS QUENNOZ", "tobias quennoz"]],
    ] as const) {
      const table = nouvelleTable();
      const sortie = pseudonymiser(texte, table, []).texte;
      expect(sortie, texte).not.toMatch(/Paul|Durand|Müller|Keller|Favre|Petra|Quennoz|079|555/);
      for (const redit of redits) {
        expect(pseudonymiser(`relance ${redit} demain`, table, []).texte, texte).toMatch(/^relance \[[A-Z]+_\d\] demain$/);
        expect(pseudonymiser(`${texte}\n\nrelance ${redit} demain`, nouvelleTable(), []).texte, texte).toMatch(/\n\nrelance \[[A-Z]+_\d\] demain$/);
      }
    }
  });

  it("dans un JSON coupé, une adresse déjà connue se lit avec ce qui la suit", () => {
    for (const [avant, coupe, attendu] of [
      ["Rue du Lac 3\t1450\tPaul Durand", "Paul Durand\\nMartin", /^\[PERSONNE_1\]\\n$/],
      ["Via Nassa 5", "Via Nassa 12", /^\[ADRESSE_3\]\\n$/],
      ["Rue du Lac 3\t1204 Genève", "1204 Genève\\nMartin", /^\[ADRESSE_2\]\\n/],
      ["1204\tDurand", "1204\\nDurand\\nKeller", /^\[ADRESSE_1\]\\n/],
    ] as const) {
      const table = nouvelleTable();
      pseudonymiser(avant, table, []);
      const debut = '{"note":"voir\\n';
      const { texte } = pseudonymiserLu(`${debut}${coupe}\\n`, table, []);
      expect(texte.startsWith(debut), coupe).toBe(true);
      expect(texte.slice(debut.length), coupe).toMatch(attendu);
    }
  });

  it("une entreprise à la place de la ville garde le jeton des organisations, et se masque partout", () => {
    for (const [ligne, nom, attendu] of [
      ["Rue du Lac 3\t1450\tDurand SA", "durand sa", "[ADRESSE_1]\t1450\t[ORGANISATION_1]"],
      ["Bahnhofstrasse 12\t1450\tMüller GmbH", "müller gmbh", "[ADRESSE_1]\t1450\t[ORGANISATION_1]"],
      ["Rue du Lac 3\t1450\tAtelier Weber Sàrl\tloué", "atelier weber sàrl", "[ADRESSE_1]\t1450\t[ORGANISATION_1]\tloué"],
      ["Rue du Lac 3\t1450\tWeber & Fils SA", "weber & fils sa", "[ADRESSE_1]\t1450\t[ORGANISATION_1]"],
      ["Rue du Lac 3\t1450\tWeber&Fils SA", "weber&fils sa", "[ADRESSE_1]\t1450\t[ORGANISATION_1]"],
      ["Rue du Lac 3\t1450\tDurand-MARTIN SA", "durand-martin sa", "[ADRESSE_1]\t1450\t[ORGANISATION_1]"],
      ["Rue du Lac 3\t1450\tSchönweg GmbH", "schönweg gmbh", "[ADRESSE_1]\t1450\t[ORGANISATION_1]"],
      ["Rue du Lac 3\t1450\tSchönweg & Fils SA", "schönweg & fils sa", "[ADRESSE_1]\t1450\t[ORGANISATION_1]"],
      ["Rue du Lac 3 / 1450 Durand SA", "durand sa", "[ADRESSE_1] / 1450 [ORGANISATION_1]"],
      ["Rue du Lac 3\tCH-2019 Durand SA", "durand sa", "[ADRESSE_1]\tCH-2019 [ORGANISATION_1]"],
      // La ville qui la laisse dehors reste une ville.
      ["Rue du Lac 3 1204 Genève ACME SA", "acme sa", "[ADRESSE_1] [ADRESSE_2] [ORGANISATION_1]"],
      ["Rue du Lac 3\t1204 Genève\tDurand SA", "durand sa", "[ADRESSE_1]\t[ADRESSE_2]\t[ORGANISATION_1]"],
      ["Rue du Lac 3 / 1204 Genève - Durand SA", "durand sa", "[ADRESSE_1] / [ADRESSE_2] - [ORGANISATION_1]"],
      ["Rue du Lac 3\t1450\tAtelier ACME & Fils SA", "atelier acme & fils sa", "[ADRESSE_1]\t[ADRESSE_2] [ORGANISATION_1]"],
      ["Rue du Lac 3\t1450\tAtelier ACME SA", "atelier acme sa", "[ADRESSE_1]\t[ADRESSE_2] [ORGANISATION_1]"],
      ["Rue du Lac 3\tCH-2019 Atelier ACME-Weber SA", "atelier acme-weber sa", "[ADRESSE_1]\t[ADRESSE_2] [ORGANISATION_1]"],
      ["Rue du Lac 3\t1450\tAtelier ACME-MARTIN SA", "atelier acme-martin sa", "[ADRESSE_1]\t[ADRESSE_2] [ORGANISATION_1]"],
    ]) {
      const table = nouvelleTable();
      const sortie = pseudonymiser(ligne, table, []).texte;
      expect(sortie, ligne).toBe(attendu);
      expect(reidentifier(sortie, table), ligne).toBe(ligne);
      expect(pseudonymiser(`relance ${nom} demain`, table, []).texte, ligne).toMatch(/^relance \[(?:ORGANISATION|ADRESSE)_\d\] demain$/);
    }
  });

  it("derrière une rue et sa ville, un loyer ou un numéro n'est pas un code postal : le nom et l'entreprise gardent leur règle", () => {
    for (const [ligne, nom, attendu] of [
      ["Rue du Lac 3\t1204 Genève\t48291\tPaul Durand", "paul durand", "[ADRESSE_1]\t[ADRESSE_2]\t48291\t[PERSONNE_1]"],
      ["Rue du Lac 3 1204 Genève 1450 Paul Durand", "PAUL DURAND", "[ADRESSE_1] [ADRESSE_2] 1450 [PERSONNE_1]"],
      ["Rue du Lac 3\t1204\tGenève\t1450\tPaul\tDurand", "paul durand", "[ADRESSE_1]\t[ADRESSE_2]\t1450\t[PERSONNE_1]"],
      ["Rue du Lac 3\t1204 Genève\t1450\tKeller SA", "keller sa", "[ADRESSE_1]\t[ADRESSE_2]\t1450\t[ORGANISATION_1]"],
      ["Rue du Lac 3\t1204 Genève\t1450\tKeller\tSA", "keller sa", "[ADRESSE_1]\t[ADRESSE_2]\t1450\t[ORGANISATION_1]"],
      ["Rue du Lac 3\t1204 Genève\t1450\tLoué", null, "[ADRESSE_1]\t[ADRESSE_2]\t1450\tLoué"],
      ["Rue du Lac 3\t1450\tDurand\tSA", "durand sa", "[ADRESSE_1]\t[ADRESSE_3]"],
      ["Rue du Lac 3\t1450\tMüller\tImmobilien GmbH", "müller immobilien gmbh", "[ADRESSE_1]\t[ADRESSE_2]\t[ORGANISATION_1]"],
      // Avec son pays, c'est un code postal.
      ["Hauptstr. 40\tCH-3000 Bern\tKeller AG", null, "[ADRESSE_1]\t[ADRESSE_2] AG"],
      // Une autre ville, une autre adresse.
      ["Rue du Lac 3\t1204 Genève\t8001 Zürich", null, "[ADRESSE_1]\t[ADRESSE_2]\t[ADRESSE_3]"],
      ["Rue du Lac 3\t1204 Genève\tRue du Midi 8\t1003 Lausanne", null, "[ADRESSE_1]\t[ADRESSE_2]\t[ADRESSE_3]\t[ADRESSE_4]"],
      // Derrière une virgule ou à la ligne, c'est un code postal et sa ville, même en deux mots.
      ["Rue du Lac 3, 1204 Genève, 1820 Montreux Territet", null, "[ADRESSE_1], [ADRESSE_2], [ADRESSE_3]"],
      ["Rue du Lac 3\n1204 Genève\n1820 Montreux Territet", null, "[ADRESSE_1]\n[ADRESSE_2]\n[ADRESSE_3]"],
      ["Rue du Lac 3, 3 pièces, 1820 Montreux Territet", null, "[ADRESSE_1], 3 pièces, [ADRESSE_2]"],
      // Juste derrière la rue, un nom à la place de la ville se masque et se retient.
      ["Rue du Lac 3, 48291 Paul Durand", "paul durand", "[ADRESSE_1], [ADRESSE_2]"],
      ["Rue du Lac 3\n48291 Paul Durand", "paul durand", "[ADRESSE_1]\n[ADRESSE_2]"],
      // La règle des noms le lit avec la ligne d'après : il se retient aussi seul.
      ["Rue du Lac 3\t1204 Genève\t1450\tPaul Durand\nVu hier", "paul durand", "[ADRESSE_1]\t[ADRESSE_2]\t1450\t[PERSONNE_1] hier"],
      // Devant une rue.
      ["7731 Paul Durand Avenue de la Gare 53", "paul durand", "[ADRESSE_2] [ADRESSE_1]"],
      ["7731\tPaul Durand\t29, rue du Lac", "paul durand", "[ADRESSE_2]\t[ADRESSE_1]"],
      ["7731 Atelier Durand SARL Rue du Lac 14", "atelier durand", "[ADRESSE_2] SARL [ADRESSE_1]"],
    ] as const) {
      const table = nouvelleTable();
      const sortie = pseudonymiser(ligne, table, []).texte;
      expect(sortie, ligne).toBe(attendu);
      // Un nom sur deux cellules ou deux lignes revient à ses blancs près.
      expect(reidentifier(sortie, table).replace(/\s/g, " "), ligne).toBe(ligne.replace(/\s/g, " "));
      if (nom) expect(pseudonymiser(`relance ${nom} demain`, table, []).texte, ligne).toMatch(/^relance \[(?:PERSONNE|ORGANISATION|ADRESSE)_\d\] demain$/);
      // Une entreprise retenue de deux cellules revient avec une espace.
      if (ligne === "Rue du Lac 3\t1450\tDurand\tSA") expect(reidentifier(pseudonymiser("relance durand sa demain", table, []).texte, table)).toBe("relance Durand SA demain");
      // Un seul jeton par valeur.
      expect(new Set(Object.values(table.jetons)).size, ligne).toBe(Object.keys(table.jetons).length);
    }
  });

  it("sans la règle des noms, un nom derrière un loyer reste dans l'adresse", () => {
    expect(pseudonymiser("Rue du Lac 3\t1204 Genève\t48291\tPaul Durand", nouvelleTable(), [], false, undefined, false).texte).toBe("[ADRESSE_1]\t[ADRESSE_2]\t[ADRESSE_3]");
    expect(pseudonymiser("Rue du Lac 3\t1204 Genève\t1003\tLausanne\nBonjour", nouvelleTable(), [], false, undefined, false).texte).toBe("[ADRESSE_1]\t[ADRESSE_2]\t[ADRESSE_3]\nBonjour");
  });

  it("dans les consignes, où un nom tient sur sa ligne, la ligne voisine ne laisse rien lire d'une ville ou d'une rue", () => {
    for (const [texte, attendu, nom] of [
      ["1204 Genève - Marie\nBonjour", "[ADRESSE_1]\nBonjour", null],
      ["Rue du Lac 3, 1204 Genève - Marie\nMerci de rappeler", "[ADRESSE_1], [ADRESSE_2]\nMerci de rappeler", null],
      ["1204 Genève - Paul Durand\nBonjour", "[ADRESSE_1] - [PERSONNE_1]\nBonjour", "paul durand"],
      ["Lyon\nPaul Schönweg 980", "Lyon\n[ADRESSE_2]", "paul schönweg"],
    ] as const) {
      const table = nouvelleTable();
      expect(pseudonymiser(texte, table, [], true).texte, texte).toBe(attendu);
      if (nom) expect(pseudonymiser(`relance ${nom} demain`, table, []).texte, texte).toMatch(/^relance \[(?:PERSONNE|ADRESSE)_\d\] demain$/);
    }
  });

  it("sans rue, quatre ou cinq chiffres et deux mots ne font rien masquer ailleurs", () => {
    for (const [t, suite] of [
      ["1500 Neue Kunden", "Wir haben neue Kunden gewonnen."],
      ["1500 Neue\nKunden", "wir haben neue Kunden gewonnen."],
      ["4512\tIn Progress\n4513\tTo Do", "What to do next? The rest is in progress."],
      ["Rue du Lac 3. Total\n1500 Neue Kunden", "Wir haben neue Kunden gewonnen."],
      ["Rue du Lac 3\n1204 Genève\nTotal\n1500 Neue Kunden", "Wir haben neue Kunden gewonnen."],
      ["1500 Neue Kunden\nRue du Lac 3", "Wir haben neue Kunden gewonnen."],
      ["Lyon\nBahnhofstrasse 3", "an der Bahnhofstrasse"],
      ["julie.martin@exemple.ch 1345 Le Lieu", "au lieu de cela"],
      ["Elle habite à 1345 Le Lieu", "au lieu de cela"],
    ]) {
      const table = nouvelleTable();
      expect(pseudonymiser(`${t}\n\n${suite}`, table, []).texte.endsWith(suite), t).toBe(true);
      expect(pseudonymiser(suite, table, []).texte, t).toBe(suite);
    }
  });

  it("dans des listes et des tableaux tirés au hasard, aucun nom ne reste lisible, ni redit en minuscules dans un message suivant", () => {
    let graine = 742;
    const hasard = (n: number) => (graine = (graine * 48271) % 2147483647) % n;
    const un = <T,>(l: T[]) => l[hasard(l.length)];
    const prenom = () => un(["Paul", "Zoé", "Marco", "Jean-Pierre", "Anne-Marie", "Karl-Heinz", "Jean-pierre"]);
    const famille = () => un(["Durand", "Rochat", "Müller", "Bianchi", "Favre-Bulle", "Dell’acqua"]);
    const personne = () => `${prenom()} ${un(["", "", "Le ", "Von "])}${famille()}${un(["", "", ` ${famille()}`])}`;
    const entreprise = () => `${un(["", "Atelier ", "Garage "])}${un([famille(), "ACME"])}${un(["", " & Fils"])} ${un(["SA", "Sàrl", "AG", "GmbH", "SAS", "Srl"])}`;
    const rue = () => un(["Rue du Lac 3", "Bahnhofstrasse 12", "Via della Posta 4", "Chemin des Lilas 7b", "Case postale 45"]);
    const ville = () => un(["1204 Genève", "2400 Le Locle", "8001 Zürich", "1752 Villars-sur-Glâne"]);
    // Les mots qui nomment la personne ou l'entreprise.
    const lisible = (texte: string, nom: string) => nom.split(/[\s-]/).filter((mot) => mot.length > 3 && !["Atelier", "Garage", "Fils", "Sàrl", "GmbH"].includes(mot) && new RegExp(`(?<!\\p{L})${mot}(?!\\p{L})`, "iu").test(texte));
    for (let i = 0; i < 400; i++) {
      const table = nouvelleTable();
      const lire = (t: string) => pseudonymiser(t, table, []).texte;
      const noms: string[] = [];
      const ajouter = (nom: string) => (noms.push(nom), nom);
      const tableau = hasard(4) > 0;
      const entre = un(["\t", "\t", " | "]);
      let reparti = false;
      const texte = tableau
        ? Array.from({ length: 1 + hasard(3) }, () => {
            // Une entreprise et son contact, ou une personne sur deux cellules, le nom parfois d'abord, et son téléphone.
            if (!hasard(6)) return `${rue()} ${un(["8001", "1204"])} ${ajouter(entreprise())} ${ajouter(`${prenom()} ${famille()}`)}`;
            if (!hasard(3)) {
              reparti = true;
              const mots = hasard(3) ? [prenom(), famille()] : [famille(), prenom()];
              const nom = ajouter(mots.join(entre === "\t" ? un(["\t", "\t", "\u00a0"]) : "\u00a0"));
              return [rue(), un(["1450", "2019", "24500", "1'450.-"]), nom, ...un([[], ["079 555 12 34"], ["+41 79 555 12 34"], ["loué"]])].join(entre);
            }
            const nom = ajouter(hasard(3) ? personne() : entreprise());
            return un([[rue(), un(["1450", "2019", "24500"]), nom], [rue(), "1'450.-", nom], [rue(), ville(), nom], [rue(), nom], [rue(), un(["1450", "2019"]), nom, un(["loué", "libre"])]]).join(entre);
          }).join("\n")
        : Array.from({ length: 1 + hasard(6) }, (_, k) => {
            const titre = k ? un(["", "", "Mme ", "M. "]) : "Dr. ";
            return titre + ajouter(titre && !hasard(4) ? famille().toUpperCase() : personne());
          }).join(un(["\n", "\t"]));
      const sortie = lire(texte);
      for (const nom of noms) {
        expect(lisible(sortie, nom), `${texte} : ${nom}`).toEqual([]);
        if (tableau) expect(lisible(lire(`relance ${nom.toLowerCase().replace(/\s/g, " ")} demain`), nom), `${texte} : ${nom}`).toEqual([]);
      }
      // « Jean-pierre » et « Jean-Pierre » ont le même jeton. Une longue liste, ou un nom sur deux cellules, revient à ses blancs près : la règle des noms les lit comme des espaces.
      const lu = (x: string) => (tableau && !reparti ? x : x.replace(/\s+/g, " ")).toLowerCase();
      expect(lu(reidentifier(sortie, table)), texte).toBe(lu(texte));
      expect(fuite(sortie, table, []), texte).toBeNull();
    }
  });

  it("le nom d'une rue se masque aussi sans son numéro, quoi qui la précède", () => {
    for (const [texte, redit, attendu] of [
      ["Rue Pestalozzi 5, 1204 Genève\nRue Voltaire 7, 1204 Genève", "Le bien de la rue voltaire est libre ?", "Le bien de la [ADRESSE_5] est libre ?"],
      ["Via Nassa 7, 6900 Lugano\nVia Pretorio 5, 6900 Lugano", "la via pretorio", "la [ADRESSE_5]"],
      ["Atelier Weber Sàrl\nRue Voltaire 7\n1204 Genève", "la rue voltaire", "la [ADRESSE_3]"],
      ["Claire Bernardot\nRue Voltaire 7\n1204 Genève", "la rue voltaire", "la [ADRESSE_3]"],
      ["1204 Genève\tRue Voltaire 7", "la rue voltaire", "la [ADRESSE_3]"],
      // Avec le mot seul qui touche la rue, et qui entre dans l'adresse.
      ["Zoé\tMüllerweg 9", "le bien de zoé müllerweg", "le bien de [ADRESSE_3]"],
      ["Régie Favre Sàrl Via Pretorio 5", "la via pretorio", "la [ADRESSE_2]"],
      // Un nom de famille lu comme une rue se retient avec son prénom.
      ["Mme Jean-Baptiste Hohlweg 28 route de Berne", "relance jean-baptiste hohlweg demain", "relance [ADRESSE_4] demain"],
      ["Mme Petra Steinweg 12", "petra steinweg", "[ADRESSE_3]"],
      ["Jean Pierre Steinweg 12", "jean pierre steinweg", "[ADRESSE_2]"],
      ["Mme Quennoz\nStefan Hohlweg 28 route de Berne", "relance stefan hohlweg demain", "relance [ADRESSE_3] demain"],
      ["Mme Quennoz\tStefan Hohlweg 28 route de Berne", "relance stefan hohlweg demain", "relance [ADRESSE_3] demain"],
      // Une voie seule dans sa cellule reste un mot courant, comme une voie au nom courant sous une autre ligne.
      ["Loyer\tHauptstrasse 12", "die hauptstrasse", "die hauptstrasse"],
      ["1204 Genève Rue du Lac 3", "genève rue par rue", "genève rue par rue"],
      ["Place Centrale 3\n1204 Genève", "la place centrale", "la [ADRESSE_3]"],
      ["Bureau\nPlace Centrale 3\n1204 Genève", "Rendez-vous à la place centrale.", "Rendez-vous à la place centrale."],
      ["Restaurant\nVia Principale 12", "sulla via principale", "sulla via principale"],
    ] as const) {
      const table = nouvelleTable();
      pseudonymiser(texte, table, []);
      expect(pseudonymiser(redit, table, []).texte, texte).toBe(attendu);
    }
  });

  it("derrière la ville et le loyer, le locataire se masque aussi redit seul", () => {
    for (const [texte, redit, attendu] of [
      ["Rue du Lac 3\t1204 Genève\t1450\tPaul Durand", "relance paul durand", "relance [PERSONNE_1]"],
      ["Rue du Lac 3\t1204\tGenève\t1450\tPaul\tDurand", "relance PAUL DURAND", "relance [PERSONNE_1]"],
      ["Rue du Lac 3 1204 Genève 1450 Paul Durand", "relance paul durand", "relance [PERSONNE_1]"],
      ["Rue du Lac 3\t1204 Genève\t1450\tDurand SA", "relance durand sa", "relance [ORGANISATION_1]"],
      ["Rue du Lac 3\t1204 Genève\t1450\tWeber & Fils SA", "relance weber & fils sa", "relance [ORGANISATION_1]"],
      ["Rue du Lac 3\t1204 Genève\t1450\tMüller Immobilien GmbH", "relance müller immobilien gmbh", "relance [ORGANISATION_1]"],
      // Un tiret entre deux espaces est dans le nom de l'entreprise, ou il la sépare de la ville : les deux se retiennent.
      ["Rue du Lac 3\t1450\tDurand - Weber SA", "durand - weber sa, weber sa", "[ADRESSE_3], [ORGANISATION_1]"],
      ["Rue du Lac 3\t1204 Genève\t1450\tDurand - Weber SA", "durand - weber sa, weber sa", "[ADRESSE_4], [ORGANISATION_1]"],
      ["Rue du Lac 3, 1204 Genève - Keller SA", "keller sa", "[ORGANISATION_1]"],
      // Un mot à deux majuscules à la place de la ville.
      ["Rue du Lac 3\t1450\tPostFinance\tNoël Marchand", "noël marchand, la finance", "[PERSONNE_2], la finance"],
    ] as const) {
      const table = nouvelleTable();
      pseudonymiser(texte, table, []);
      const sortie = pseudonymiser(redit, table, []).texte;
      expect(sortie, texte).toBe(attendu);
      expect(reidentifier(sortie, table).toLowerCase(), texte).toBe(redit.toLowerCase());
    }
    // De même dans un résultat d'outil.
    const lu = nouvelleTable();
    expect(pseudonymiserLu(JSON.stringify({ a: "Rue du Lac 3\t1204 Genève\t1450\tPaul Durand", b: "relance paul durand" }), lu, []).texte).toBe(
      JSON.stringify({ a: "[ADRESSE_1]\t[ADRESSE_2]\t1450\t[PERSONNE_1]", b: "relance [PERSONNE_1]" }),
    );
    // Rien de plus ne se retient : ni la ville avec l'entreprise qui la suit, sans rue devant elles ou à la ligne, ni chaque ligne d'un titre.
    for (const [texte, valeurs] of [
      ["1204 Genève - Keller SA", ["1204 Genève", "Keller SA"]],
      ["Rue du Lac 3\t1204 Genève\n48291 Zurich\nPaul Durand", ["Rue du Lac 3", "1204 Genève", "48291 Zurich", "Paul Durand"]],
      ["Loyer Net\nSolde Final", ["Loyer Net Solde Final"]],
    ] as const) {
      const table = nouvelleTable();
      pseudonymiser(texte, table, []);
      expect(Object.values(table.jetons), texte).toEqual(valeurs);
    }
  });

  it("dans un tableau société, adresse, contact, chaque nom se masque aussi redit seul", () => {
    for (const [texte, redit, attendu] of [
      ["Keller SA\tRue du Lac 3, 1204 Genève\tMme Martin\nBianchini SA\tRue du Port 5, 1204 Genève\tM. Rossi", "relance bianchini sa et martin", "relance [ORGANISATION_3] et [PERSONNE_2]"],
      ["Keller SA\tRue du Lac 3, 1204 Genève\tMme Claire Martin\nBianchini SA\tRue du Port 5, 1204 Genève\tM. Rossi", "claire martin, bianchini sa", "[PERSONNE_2], [ORGANISATION_3]"],
      ["Keller SA\t12 rue du Lac, 1204 Genève\tMme Martin\nPaulin Durandot\t5 rue du Port, 1204 Genève\tM. Rossi", "relance paulin durandot demain", "relance [PERSONNE_4] demain"],
      ["Rue du Lac 3, 1204 Genève\tM. Rossi\nBianchini SA\tRue du Port 5, 1204 Genève", "rossi, bianchini sa", "[PERSONNE_1], [ORGANISATION_2]"],
      ["Rue du Lac 3, 1204 Genève Mme Martin\nPaulin Durandot passera demain.", "Relance paulin durandot vendredi.", "Relance [PERSONNE_3] vendredi."],
      ["Mme Claire Martin\tDirection Générale\t079 555 12 34", "claire martin, la direction générale", "[PERSONNE_2], la direction générale"],
      ["Mme\tClaire Martin\tBianchini SA", "claire martin, bianchini sa", "[PERSONNE_1], [ORGANISATION_2]"],
      // Dans une liste, le nom qui ouvre la ligne d'après : il a son adresse, ou celui d'avant touche la ville.
      ["Paul Weber, Rue du Lac 3, 3000 Berne - Marc Rochat\nPaulin Durandot, Rue du Port 5, 1003 Lausanne", "marc rochat, paulin durandot", "[PERSONNE_3], [PERSONNE_4]"],
      ["Rue du Lac 3\t1204 Genève\t1450\tMarc Rochat\nPaulin Durandot\tRue du Port 5", "marc rochat, paulin durandot", "[PERSONNE_2], [PERSONNE_3]"],
      ["Rue du Lac 3\t1204 Genève\t1450\tMarc Rochat\nPaulin Durandot, 12 rue du Port", "paulin durandot", "[PERSONNE_3]"],
      ["Rue du Lac 3, 3000 Berne - Marc Rochat\nPaulin Durandot passera demain.", "paulin durandot", "[PERSONNE_3]"],
      ["Rue du Lac 3, 1204 Genève\tMme Martin\nPaulin Durandot passera demain.", "paulin durandot", "[PERSONNE_3]"],
      ["Rue du Lac 3, 1204 Genève - Marc Rochat\nPaulin Durandot passera demain.\nKeller SA\tRue du Port 5\t1003 Lausanne", "paulin durandot", "[PERSONNE_3]"],
      ["Rue du Lac 3\tPaul Durand\nKeller SA", "paul durand", "[PERSONNE_1]"],
      ["12 rue du Lac, Paul Durand\nKeller SA", "paul durand", "[PERSONNE_1]"],
      ["Rue du Lac 3\t1204 Genève\t1450\tPaul Durand Mme", "paul durand", "[PERSONNE_2]"],
      ["1450 PostFinance\tNoël Marchand", "noël marchand", "[PERSONNE_2]"],
      ["Contacts :\nMme Claire Martin\n- Bianchini SA", "bianchini sa", "[ORGANISATION_2]"],
      ["Mme Claire BERNARD\nBianchini SA", "claire bernard, une réponse claire", "[PERSONNE_1], une réponse claire"],
      ["Keller SA\tMme Claire BERNARD\nBianchini SA", "keller sa, claire bernard, bianchini sa", "[ORGANISATION_2], [PERSONNE_1], [ORGANISATION_3]"],
    ] as const) {
      const table = nouvelleTable();
      expect(reidentifier(pseudonymiser(texte, table, []).texte, table).replace(/\s+/g, " "), texte).toBe(texte.replace(/\s+/g, " "));
      const sortie = pseudonymiser(redit, table, []).texte;
      expect(sortie, texte).toBe(attendu);
      expect(reidentifier(sortie, table).toLowerCase(), texte).toBe(redit.toLowerCase());
    }
    // Une forme juridique seule dans sa cellule n'est pas une entreprise.
    const seule = nouvelleTable();
    pseudonymiser("Durand\tSA", seule, []);
    expect(Object.values(seule.jetons)).toEqual(["Durand\tSA"]);
    // Une valeur d'une seule cellule ne retient qu'elle.
    const une = nouvelleTable();
    pseudonymiser("Dr. paul durand", une, []);
    expect(Object.values(une.jetons)).toEqual(["paul durand"]);
    // Une valeur fixe d'une liste déclarée n'entre pas dans la table, ni sans la règle des noms le nom qui précède une entreprise.
    for (const texte of ["Mme Martin\nLast Month", "Rue du Lac 3\t1450\tLast Month", "Rue du Lac 3\t1204 Genève\t1450\tLast Month", "Rue du Lac 3\t1204 Genève\tLast Month\nKeller SA"]) {
      const table = nouvelleTable();
      pseudonymiser(texte, table, [], false, new Set(["Last Month"]));
      expect(Object.values(table.jetons), texte).not.toContain("Last Month");
    }
    const table = nouvelleTable();
    pseudonymiser("Rue du Lac 3\tClaire Martin\nBianchini SA", table, [], false, undefined, false);
    expect(Object.values(table.jetons)).toEqual(["Rue du Lac 3", "Claire Martin\nBianchini SA", "Bianchini SA"]);
  });

  it("un titre de colonne, une fonction ou un objet de courrier ne se retient pas : la question d'après reste intacte", () => {
    // La question d'après, et la même posée avant le document : rien ne s'y masque, et rien ne passe pour une fuite.
    const intacte = (texte: string, question: string) => {
      const table = nouvelleTable();
      const sortie = pseudonymiser(texte, table, []).texte;
      expect(pseudonymiser(question, table, []).texte, texte).toBe(question);
      const avant = nouvelleTable();
      const envois = [question, texte].map((x) => pseudonymiser(x, avant, []).texte);
      expect(fuite(envois.join("\n"), avant, [], envois), texte).toBeNull();
      return { table, sortie };
    };
    for (const [texte, question] of [
      ["Client\tMontant TTC\nKeller SA\t1200.-", "Quel est le montant TTC par client ?"],
      ["Facture pour Mme Martin\nMontant TTC : 1450.-", "Vérifie le montant TTC."],
      ["Mme Claire Martin\nResponsable RH\nKeller SA", "Écris à la responsable RH."],
      ["Cordialement,\nClaire Martin\nDirectrice Générale\nKeller SA\nRue du Lac 3\n1204 Genève", "Préviens la directrice générale."],
      ["Rendez-vous avec le Dr. Keller\nCabinet Médical\nRue du Lac 3", "Où est le cabinet médical ?"],
      ["Mme Martin\nSiège Social, Rue du Lac 3", "Où est le siège social ?"],
      ["Contact : Dr.\nMontant TTC\nKeller SA", "Vérifie le montant TTC."],
      ["Alexandr\tMontant TTC\nKeller SA", "Vérifie le montant TTC."],
      ["Taille M. Ensuite Montant Total\nSolde Final", "Quel est le montant total ?"],
      ["Demande de Devis\nKeller SA", "Prépare le devis."],
      ["Bulletin de Salaire\nKeller SA", "Vérifie le salaire."],
      ["Employeur\tSalaire Brut\nKeller SA\t5400", "Quel est le salaire brut ?"],
      ["Kunde\tBetrag CHF\nKeller AG\t1200", "Wie hoch ist der betrag CHF?"],
      ["Cliente\tImporto Totale\nBianchi Srl\t1200", "Qual è l'importo totale?"],
      ["Mme Martin\tÉquipe Ventes\nM. Durand\tÉquipe Support", "Combien dans l'équipe ventes et l'équipe support ?"],
      ["Keller SA\tRue du Lac 3\t1204 Genève\tMme Martin\tDirection Générale\nBianchini SA\tRue du Port 5", "Qui est à la direction générale ?"],
      ["Rue du Lac 3\t1204 Genève\tPaul Durand\tDirecteur Commercial\tRue du Port 5", "Qui est le directeur commercial ?"],
      // Sous une adresse, ou derrière elle avec un nombre.
      ["Loyers\nRue du Lac 3\t1204 Genève\t1450\tPaulin Durandot\nTotal Loyers\t1450", "Quel est le total loyers ?"],
      ["Rue du Lac 3\tPaulin Durandot\nTotal Loyers\t1450", "Quel est le total loyers ?"],
      ["Rue du Lac 3\t1204 Genève\tPaulin Durandot\nTotal Loyers\t1450", "Quel est le total loyers ?"],
      ["Rue du Lac 3 - 1204 Genève - Paulin Durandot\nTotal Loyers\t1450", "Quel est le total loyers ?"],
      ["Rue du Lac 3, 1204 Genève - Paulin Durandot\nTotal Loyers\nCharges Payées\t1450", "Quel est le total loyers, avec les charges payées ?"],
      ["Rue du Lac 3, 1204 Genève - Paulin Durandot\nMarc Weber\tDirection Générale", "Qui est à la direction générale ?"],
      ["Rue du Lac 3, 1204 Genève - suivi par Paulin Durandot\nTotal Loyers\t1450", "Quel est le total loyers ?"],
      ["Rue du Lac 3\t1204 Genève\t1450\tPaulin Durandot\nSiège Social\nRue du Port 5", "Où est le siège social ?"],
      ["Rue du Lac 3\n1204 Genève\nMontant TTC\nKeller SA\t1200.-", "Vérifie le montant TTC."],
      ["Rue du Lac 3\t1204 Genève, 1500 Nouveaux Clients", "Combien de nouveaux clients ?"],
      ["Rue du Lac 3\n1204 Genève\n1500 Nouveaux Clients", "Combien de nouveaux clients ?"],
      ["Adresse : Rue du Lac 3, 1204 Genève, 1500 Nouveaux Clients visés", "Combien de nouveaux clients ?"],
      ["12 rue du Lac, 1204 Genève, 1500 Pièces Livrées", "Combien de pièces livrées ?"],
      ["Rue du Lac 3, 3 pièces, 1500 Bons Cadeaux", "Combien de bons cadeaux ?"],
    ] as const)
      intacte(texte, question);

    let graine = 742;
    const hasard = (n: number) => (graine = (graine * 48271) % 2147483647) % n;
    const un = <T,>(l: T[]) => l[hasard(l.length)];
    const lisible = (texte: string, nom: string) => new RegExp(nom.replace(/\s+/g, "\\s+"), "iu").test(texte);
    for (let i = 0; i < 600; i++) {
      const mot = un(["Montant TTC", "Responsable RH", "Salaire Brut", "Plan Marketing", "Service Client", "Direction Générale", "Chiffre Affaires", "Rapport Annuel", "Conditions Générales", "Offener Betrag", "Netto Miete", "Importo Totale"]);
      const societe = `${un(["Keller", "Atelier Durand", "Régie Favre", "Müller Immobilien"])} ${un(["SA", "Sàrl", "AG", "GmbH"])}`;
      const nom = un(["Martin", "Claire Rochat", "Petra Müller", "Jean-Pierre Favre"]);
      const titre = un(["Mme", "M.", "Dr.", "Frau", "Monsieur"]);
      const entre = un(["\t", "\t", "\n"]);
      const [texte, noms] = un<[string, string[]]>([
        [`Client\t${mot}\n${societe}\t1200.-`, [societe]],
        [`Client\tContact\t${mot}\n${societe}\t${titre} ${nom}\t1200.-`, [societe, nom]],
        [`${mot}${entre}${societe}${entre}Rue du Lac 3`, [societe]],
        [`${titre} ${nom}${entre}${mot}${entre}${societe}`, [societe, nom]],
        [`${titre} ${nom}${entre}${mot}${entre}079 555 12 34`, [nom]],
        [`Facture pour ${titre} ${nom}\n${mot} : 1450.-`, [nom]],
        [`Rue du Lac 3\t1204 Genève\t1450\tPaul Weber\n${mot}\t1450\n${societe}`, ["Paul Weber", societe]],
        [`Rue du Lac 3\t1204 Genève\t${titre} ${nom}\t${mot}\n${societe}`, [nom, societe]],
        [`Rue du Lac 3${un([", ", "\n"])}1204 Genève${un([", ", "\n"])}${un(["1500", "24500"])} ${mot}`, []],
      ]);
      const { table, sortie } = intacte(texte, `Et ${mot.toLowerCase()}, c'est où ?`);
      for (const x of noms) {
        expect(lisible(sortie, x), `${texte} : ${x}`).toBe(false);
        expect(lisible(pseudonymiser(`relance ${x.toLowerCase()} demain`, table, []).texte, x), `${texte} : ${x}`).toBe(false);
      }
    }
  });

  it("dans des tableaux aux colonnes tirées au hasard, aucun nom ne reste lisible, ni redit en minuscules ou en capitales", () => {
    let graine = 742;
    const hasard = (n: number) => (graine = (graine * 48271) % 2147483647) % n;
    const un = <T,>(l: T[]) => l[hasard(l.length)];
    const nommer = () =>
      hasard(3) ? `${un(["Paul", "Zoé", "Marco", "Jean-Pierre", "Petra"])} ${un(["Durand", "Rochat", "Müller", "Bianchi", "Favre-Bulle"])}` : `${un(["Keller", "Atelier Durand", "Régie Favre", "Müller Immobilien"])} ${un(["SA", "Sàrl", "AG", "GmbH"])}`;
    const lisible = (texte: string, nom: string) => nom.split(/[\s-]/).filter((mot) => !["SA", "Sàrl", "AG", "GmbH"].includes(mot) && new RegExp(`(?<!\\p{L})${mot}(?!\\p{L})`, "iu").test(texte));
    const TITRES: Record<string, string> = { rue: "adresse", ville: "ville", loyer: "loyer", client: "client", pieces: "pièces", tel: "téléphone", nom: "nom", adresse: "adresse", contact: "contact" };
    for (let i = 0; i < 600; i++) {
      const colonnes = un([
        ["rue", "ville", "loyer", "nom"],
        ["rue", "ville", "client", "nom", "tel"],
        ["rue", "ville", "pieces", "loyer", "nom"],
        ["nom", "rue", "ville", "loyer"],
        ["nom", "adresse", "contact"],
        ["nom", "adresse", "tel", "contact"],
        ["contact", "adresse"],
      ]);
      const entre = un(["\t", "\t", ";", "; ", " | ", ", "]);
      const separes = !hasard(3);
      const noms: string[] = [];
      const cellule: Record<string, () => string> = {
        rue: () => un(["Rue du Lac 3", "Bahnhofstrasse 12", "Via della Posta 4", "Chemin des Lilas 7b", "Grand-Rue 86"]),
        ville: () => un(["1204 Genève", "2300 La Chaux-de-Fonds", "8001 Zürich", "69003 Lyon", "CH-1003 Lausanne"]).replace(" ", separes ? entre : " "),
        loyer: () => un(["1450", "24500", "980", "1'450.-"]),
        client: () => un(["48291", "4829", "2019"]),
        pieces: () => un(["3.5", "3 pièces"]),
        tel: () => "079 555 12 34",
        adresse: () => `${cellule.rue()}, ${un(["1204 Genève", "8001 Zürich", "CH-1003 Lausanne"])}`,
        contact: () => {
          noms.push(un(["Durand", "Rochat", "Paul Müller", "Zoé Bianchi", "Marco Favre-Bulle"]));
          return `${un(["Mme", "M.", "Dr", "Frau", "Monsieur"])} ${noms.at(-1)}`;
        },
        nom: () => (noms.push(nommer()), noms.at(-1)!),
      };
      const lignes = Array.from({ length: 1 + hasard(3) }, () => colonnes.map((c) => cellule[c]()).join(entre));
      if (!hasard(3)) lignes.unshift(colonnes.map((c) => (c === "ville" && separes ? `NPA${entre}ville` : TITRES[c])).join(entre));
      const texte = lignes.join("\n");
      const table = nouvelleTable();
      const sortie = pseudonymiser(texte, table, []).texte;
      for (const nom of noms) {
        expect(lisible(sortie, nom), `${texte} : ${nom}`).toEqual([]);
        for (const dit of [nom.toLowerCase(), nom.toUpperCase()]) expect(lisible(pseudonymiser(`relance ${dit} demain`, table, []).texte, nom), `${texte} : ${dit}`).toEqual([]);
      }
      expect(reidentifier(sortie, table).replace(/\s+/g, " "), texte).toBe(texte.replace(/\s+/g, " "));
      expect(fuite(sortie, table, []), texte).toBeNull();
    }
  });

  it("un prénom et un nom se masquent ensemble derrière une ville et un nombre, quel que soit le blanc qui les sépare", () => {
    const suite = (texte: string, dit: string, passer: typeof pseudonymiser | typeof pseudonymiserLu = pseudonymiser) => {
      const table = nouvelleTable();
      const sortie = passer(texte, table, []).texte;
      expect(reidentifier(sortie, table).replace(/\s+/g, " "), texte).toBe(texte.replace(/\s+/g, " "));
      expect(fuite(sortie, table, []), texte).toBeNull();
      return [sortie, pseudonymiser(`relance ${dit} demain`, table, []).texte];
    };
    const [insecable, fine] = ["\u00a0", "\u202f"];
    for (const blanc of [" ", "  ", "\t", "\n", " \n", "\r\n", insecable, fine, ` ${insecable}`, "\u2003"])
      for (const nombre of ["1450", "48291"])
        for (const apres of ["", "\tpayé", "\tpayé\nRue du Port 5"])
          for (const passer of [pseudonymiser, pseudonymiserLu]) {
            const debut = `[ADRESSE_1]\t[ADRESSE_2]\t${nombre}\t`;
            const fin = apres.replace("Rue du Port 5", "[ADRESSE_3]");
            for (const [nom, genre] of [[`Paulin${blanc}Durandot`, "PERSONNE"], [`Zoé${blanc}Müller-Rochat`, "PERSONNE"], [`Kellerin${blanc}SA`, "ORGANISATION"], [`Kellerin${blanc}Immobilier SA`, "ORGANISATION"]])
              for (const dit of [nom.toLowerCase(), nom.toUpperCase()]) {
                const [sortie, question] = suite(`Rue du Lac 3\t1204 Genève\t${nombre}\t${nom}${apres}`, dit.replace(/\s+/g, " "), passer);
                expect(sortie, JSON.stringify(nom)).toBe(`${debut}[${genre}_1]${fin}`);
                expect(question, JSON.stringify(nom)).toMatch(new RegExp(`^relance \\[${genre}_\\d\\] demain$`));
              }
          }
    // À la ligne, plusieurs mots sont un nom à eux seuls : ce qui les précède se masque comme une ville, et le nom entier se retient aussi.
    expect(suite("Rue du Lac 3\t1204 Genève\t1003\tLausanne\nPaulin Durandot\tpayé", "paulin durandot")).toEqual(["[ADRESSE_1]\t[ADRESSE_2]\t[ADRESSE_3]\n[PERSONNE_1]\tpayé", "relance [PERSONNE_1] demain"]);
    expect(suite("Rue du Lac 3\t1204 Genève\t1450\tPaulin\nDurandot Müller\tpayé", "paulin durandot müller")).toEqual(["[ADRESSE_1]\t[ADRESSE_2]\t[ADRESSE_3]\n[PERSONNE_1]\tpayé", "relance [PERSONNE_2] demain"]);
    // Sans ville, l'adresse prend le premier mot : l'entreprise se retient entière.
    for (const societe of ["Kellerin\nSA", "Kellerin\r\nImmobilien GmbH"])
      expect(suite(`Rue du Lac 3\t48291\t${societe}\tpayé`, societe.replace(/\s+/g, " ").toLowerCase())[1]).toMatch(/^relance \[ORGANISATION_\d\] demain$/);
    for (const texte of ["Rue du Lac 3\nKellerin SA", "12 rue du Lac\nKellerin SA"]) {
      const table = nouvelleTable();
      pseudonymiser(texte, table, []);
      expect(Object.values(table.jetons).filter((v) => v.includes("Kellerin")), texte).toEqual(["Kellerin SA"]);
    }
    for (const blanc of [" ", insecable, fine]) expect(suite(`48291\tKellerin${blanc}SA\tRue du Lac 3`, "kellerin sa")[1], JSON.stringify(blanc)).toBe("relance [ADRESSE_3] demain");
    // Sans ville non plus, la fin du nom ne se perd pas : à la ligne, dans sa cellule, et jamais plus loin que sa ligne.
    expect(suite("Rue du Lac 3\t1450\tPaulin\nDurandot\tpayé", "paulin durandot")[1]).toBe("relance [ADRESSE_4] demain");
    expect(suite("Rue du Lac 3\t1450\tPaulin\nDurandot Rochat\tpayé", "paulin durandot rochat")[1]).toBe("relance [ADRESSE_3] demain");
    expect(suite("Rue du Lac 3\t1450\tPaulin-dubois Rochatti\tDirection Générale", "paulin-dubois rochatti")[1]).toBe("relance [ADRESSE_3] demain");
    const parConsignes: typeof pseudonymiser = (texte, table, connus) => pseudonymiser(texte, table, connus, true);
    for (const passer of [pseudonymiser, parConsignes])
      expect(suite("Rue du Lac 3\t1450\tPaulin\tDurandot Rochat\nRue du Port 5\t1450\tZoé\tMüller", "paulin durandot rochat", passer)[1]).toMatch(/^relance \[ADRESSE_\d\] demain$/);
    // Trois mots sur une ligne sont un seul nom, sans le titre qui les suit.
    expect(suite(`Rue du Lac 3\t1204 Genève\t1450\tPaulin${insecable}Durandot Müller`, "paulin durandot müller")).toEqual(["[ADRESSE_1]\t[ADRESSE_2]\t1450\t[PERSONNE_1]", "relance [PERSONNE_1] demain"]);
    expect(suite(`Rue du Lac 3\t1204 Genève\t1450\tPaulin${insecable}Durandot Mme`, "paulin durandot")[1]).toBe("relance [PERSONNE_2] demain");
    // Avec son pays, c'est un code postal.
    expect(suite("Rue du Lac 3\t1204 Genève\tCH-1003 Lausanne\nPaulin\tpayé", "le bail")[0]).toBe("[ADRESSE_1]\t[ADRESSE_2]\t[ADRESSE_3]\nPaulin\tpayé");
    // Un titre ou une annonce à la ligne ouvre autre chose, et dans les consignes un nom tient sur une ligne.
    expect(suite("Rue du Lac 3\t1204 Genève\t1003\tLausanne\nMadame, voici le bail", "le bail")[0]).toBe("[ADRESSE_1]\t[ADRESSE_2]\t[ADRESSE_3]\nMadame, voici le bail");
    expect(suite("Rue du Lac 3\t1204 Genève\t1450\tPaulin\nMme Durandot", "durandot")).toEqual(["[ADRESSE_1]\t[ADRESSE_2]\t[ADRESSE_3]\nMme [PERSONNE_1]", "relance [PERSONNE_1] demain"]);
    expect(suite("Rue du Lac 3\t1204 Genève\t1450\tLausanne\nFacture à suivre", "la facture")).toEqual(["[ADRESSE_1]\t[ADRESSE_2]\t[ADRESSE_3]\nFacture à suivre", "relance la facture demain"]);
    expect(pseudonymiser("Rue du Lac 3\t1204 Genève\t1450\tLausanne\nRéponds en français.", nouvelleTable(), [], true).texte).toBe("[ADRESSE_1]\t[ADRESSE_2]\t[ADRESSE_3]\nRéponds en français.");
    expect(pseudonymiser(`Rue du Lac 3\t1204 Genève\t1450\tPaulin${insecable}Durandot`, nouvelleTable(), [], true).texte).toBe("[ADRESSE_1]\t[ADRESSE_2]\t1450\t[PERSONNE_1]");
  });

  it("dans un texte échappé hors d'un objet JSON, un nom derrière une adresse se masque entier, quel que soit le code qui le coupe", () => {
    const EMBALLAGES: ((x: string) => string)[] = [(x) => `"${x}"`, (x) => `level=info msg="${x}" code=3`, (x) => `INSERT INTO baux VALUES ('${x}', 3);`, (x) => `note: "${x}"\ntype: bail`, (x) => `Voici la note : ${x}`];
    for (const [k, emballer] of EMBALLAGES.entries())
      for (const code of ["\\n", "\\t", "\\f", "\\r\\n", " \\n", "\\n ", "\\\\n"])
        for (const [debut, attendu] of [
          ["Rue du Lac 3 1204 Genève 1450 ", "[ADRESSE_1] [ADRESSE_2] 1450 [PERSONNE_1]"],
          ["Rue du Lac 3 1450 ", "[ADRESSE_1] [ADRESSE_3]"],
          ["Rue du Lac 3\\t1450\\t", "[ADRESSE_1]\\t[ADRESSE_3]"],
          ["Rue du Lac 3\t1450\t", "[ADRESSE_1]\t[ADRESSE_3]"],
        ])
          for (const blanc of [code, " "]) {
            // Un nom d'un seul tenant sort de l'adresse quand sa cellule ou sa ligne finit par un code devant un autre mot à majuscule.
            const texte = emballer(blanc === " " ? `${debut}Paulin Durandot${code}Vu hier` : `${debut}Paulin${code}Durandot payé`);
            const table = nouvelleTable();
            const sortie = pseudonymiserLu(texte, table, []).texte;
            if (blanc !== " ") expect(sortie, `${k} ${texte}`).toBe(emballer(`${attendu} payé`));
            expect(sortie, `${k} ${texte}`).not.toMatch(/paulin|durandot/i);
            expect(fuite(JSON.stringify([sortie]), table, [], [sortie]), texte).toBeNull();
            for (const dit of ["paulin durandot", "PAULIN DURANDOT"]) expect(pseudonymiserLu(`relance ${dit} demain`, table, []).texte, `${k} ${texte}`).toMatch(/^relance \[(?:PERSONNE|ADRESSE)_\d\] demain$/);
          }
    // Il sort comme le même texte écrit avec ses vraies fins de ligne, ce mot fût-il aussi écrit seul plus haut.
    for (const brut of [
      "Rue du Lac 3 1450 Zoé, puis Rue du Port 5 1450 Zoé\nDurandot",
      "Rue du Lac 3\t8001 Zürich\tÉlodie Kowalinot",
      "Rue du Lac 3\n8001 Zürich\nÉlodie Kowalinot",
      "Rue du Lac 3\nCH-8001 Zürich\nÉlodie Kowalinot",
      "Rue du Lac 3, 1204 Genève\t1450\tPaulin Durandot\tpayé",
      "Rue du Lac 3\t1450\tPaulin\tpayé",
      "Rue du Lac 3\t1204 Genève\t1450\tPaulin Durandot\tpayé",
      "Rue du Lac 3 CH-1003 Lausanne 1450 Paulin\nDurandot payé",
      "Rue de la Poste 1204 bis\t1450\tPaulin\nDurandot payé",
      "Rue du Lac 3 1204 Genève\tKellerin",
    ]) {
      const [lu, attendu] = [JSON.parse(pseudonymiserLu(JSON.stringify(brut), nouvelleTable(), []).texte), pseudonymiser(brut, nouvelleTable(), []).texte].map((x: string) => x.replace(/_\d+/g, ""));
      expect(lu, brut).toBe(attendu);
    }
    // Une ville que suit autre chose qu'un nom se masque entière : un titre, une annonce, un mot en capitales.
    for (const suivant of ["Prof. Rochatti", "Facture à suivre", "PAYÉ", "McDONALD"])
      expect(pseudonymiserLu(`"Rue du Lac 3 1820 Montreux Territet\\n${suivant}"`, nouvelleTable(), []).texte, suivant).toBe(`"[ADRESSE_1] [ADRESSE_2]\\n${suivant.replace("Rochatti", "[PERSONNE_1]")}"`);
    expect(pseudonymiserLu('"Rue du Lac 3 CH-1003 Lausanne\\t\\tPaulin Durandot\\t\\tpayé"', nouvelleTable(), []).texte).toBe('"[ADRESSE_1] [ADRESSE_2]\\t\\t[PERSONNE_1]\\t\\tpayé"');
    expect(pseudonymiserLu('"Rue du Lac 3 1820 Montreux Territet\\nVu hier"', nouvelleTable(), []).texte).toBe('"[ADRESSE_1] [ADRESSE_2]\\nVu hier"');
    // Lu une seule fois, dans un message ou dans des consignes, le texte la garde masquée aussi.
    const texte = "Rue du Lac 3 1003 Lausanne \\nMerci de payer";
    for (const { texte: sortie } of [pseudonymiser(texte, nouvelleTable(), []), pseudonymiserLu(texte, nouvelleTable(), [], false, undefined, true)]) expect(sortie).toBe("[ADRESSE_1] [ADRESSE_2] \\nMerci de payer");
    expect(pseudonymiserLu("Rue du Lac 3 1003 Lausanne\\tMerci de payer", nouvelleTable(), [], true).texte).toBe("[ADRESSE_1] [ADRESSE_2]\\tMerci de payer");
    expect(pseudonymiserLu("Rue du Lac 3 1204 Genève 2350 Paulin\\tDurandot", nouvelleTable(), [], true).texte).toBe("[ADRESSE_1] [ADRESSE_2] 2350 [PERSONNE_1]");
    // Derrière autre chose qu'une adresse, un code postal reste un code postal.
    expect(pseudonymiser("079 555 01 02 1820 Montreux Territet", nouvelleTable(), []).texte).toBe("[TELEPHONE_1] [ADRESSE_1]");
  });

  it("derrière un nom à titre fini en capitales, la personne d'après se retient aussi", () => {
    const suite = (texte: string, dit: string, message = false) => {
      const table = nouvelleTable();
      const sortie = pseudonymiserLu(texte, table, [], false, undefined, message).texte;
      expect(fuite(sortie, table, []), texte).toBeNull();
      return pseudonymiser(dit, table, []).texte;
    };
    for (const titre of ["Mme", "M.", "Dr.", "Prof.", "Frau"])
      for (const nom of ["Petra ROCHATTI", "ROCHATTI", "Petra ROCHATTI-Dubuis"])
        for (const texte of [`Rue du Lac 3, 1204 Genève\t${titre} ${nom}\tPaulin Durandot`, `Rue du Lac 3\t1204 Genève\t${titre} ${nom} \tPaulin Durandot\tpayé`, `Rue du Lac 3\t1204 Genève\t${titre} ${nom}\tPaulin Durandot\tKellerin SA`, `Rue du Lac 3, 3000 Berne - ${titre} ${nom}\nPaulin Durandot`])
          for (const dit of ["paulin durandot", "PAULIN DURANDOT"]) expect(suite(texte, `relance ${dit} demain`), texte).toMatch(/^relance \[PERSONNE_\d\] demain$/);
    // À la ligne, contre la ville, un titre avec son point compte comme les autres, sans capitales aussi.
    for (const titre of ["Mme", "Dr.", "Prof."]) expect(suite(`Rue du Lac 3, 3000 Berne - ${titre} Petra Rochatti\nPaulin Durandot`, "relance paulin durandot demain"), titre).toMatch(/^relance \[PERSONNE_\d\] demain$/);
    // Sans adresse, sans titre ou sans un nom fini en capitales, la cellule d'après peut être une fonction.
    for (const texte of ["Mme Petra ROCHATTI\tDirection Générale", "Rue du Lac 3\t1204 Genève\tPetra ROCHATTI\tDirection Générale\tKellerin SA", "Rue du Lac 3\t1204 Genève\tMme Petra Rochatti\tDirection Générale", "Rue du Lac 3\t1204 Genève\tM. JP Rochatti\tDirection Générale"])
      expect(suite(texte, "la direction générale"), texte).toBe("la direction générale");
    // Dans un message, une fin de ligne échappée ferme aussi la ligne de l'adresse.
    expect(suite("Rue du Lac 3 \\nclaire@exemple.ch\tMontant Total \tPayé", "le montant total", true)).toBe("le montant total");
  });

  it("le nom qui suit un mot pris par l'adresse se retient, et la moitié d'un mot jamais", () => {
    const suite = (texte: string, dit: string) => {
      const table = nouvelleTable();
      const [sortie, question] = [texte, dit].map((x) => pseudonymiser(x, table, []).texte);
      expect(fuite(JSON.stringify([sortie, question]), table, [], [sortie, question]), texte).toBeNull();
      return { sortie, question, valeurs: Object.values(table.jetons) };
    };
    expect(suite("Rue du Lac 3\t1450\tPostFinance Noël Marchandet", "relance noël marchandet demain").question).toBe("relance [PERSONNE_2] demain");
    expect(suite("Rue du Lac 3\t1450\tPostFinance\tNoël Marchandet", "relance noël marchandet demain").question).toMatch(/^relance \[PERSONNE_\d\] demain$/);
    expect(suite("Rue du Lac 3\t1450\tPostFinance Noël Marchandet\tDirection Générale", "noël marchandet, direction générale").question).toBe("[PERSONNE_2], direction générale");
    // Retenue, cette moitié arrêterait la question au contrôle de sortie.
    for (const texte of ["Mme Martin\nFiduciaire O'Brianne Inc", "Rue du Lac 3, 3000 Berne - Marc Rochat\nFiduciaire O'Brianne Inc"])
      expect(suite(texte, "relance fiduciaire o'brianne inc demain").valeurs, texte).not.toContain("Fiduciaire O'");
  });

  it("une valeur accentuée se retrouve sous toutes ses casses, et ne se cherche pas là où un de ses mots manque", () => {
    const lire = (valeur: string, texte: string) => {
      const connus = [{ genre: "personne" as const, valeur }];
      const table = nouvelleTable();
      return [pseudonymiser(texte, table, connus).texte, fuite(texte, nouvelleTable(), connus)];
    };
    for (const [valeur, ...dits] of [
      ["Zoé Ruëdin", "zoé ruëdin", "ZOÉ RUËDIN", "zoe\u0301 rue\u0308din", "ZOÉ\nRUËDIN"],
      ["Jürg Weißhaupt", "JÜRG WEIẞHAUPT", "jürg weißhaupt"],
      ["Åsa Straſser", "åsa strasser", "\u212bSA STRASSER"],
      ["Əli İnönü", "əli İnönü"],
      ["Éas\u0345 Rochat", "éasι rochat"],
    ])
      for (const dit of dits) expect(lire(valeur, `voir ${dit} demain`), dit).toEqual(["voir [PERSONNE_1] demain", "personne"]);
    // D'une valeur très longue, seul le début se cherche.
    const longue = `${"Zoé Ruëdin ".repeat(400)}Fin`;
    expect(lire(longue, `voir ${longue.slice(0, -4)}`)[0]).toMatch(/^voir \[PERSONNE_1\]/);
    // Écrite avec ses accents à part, elle se retrouve dans la suite de la tâche comme écrite d'un bloc.
    for (const forme of ["NFC", "NFD"]) {
      const table = nouvelleTable();
      expect(pseudonymiser("Mme Jörg\u00a0Zbindenot a payé".normalize(forme), table, []).texte, forme).toBe("Mme [PERSONNE_1] a payé".normalize(forme));
      expect(pseudonymiser("relance jörg zbindenot demain", table, []).texte, forme).toBe("relance [PERSONNE_1] demain");
    }
  });

  it("une liste de noms derrière un titre revient telle quelle, sans nom laissé de côté", () => {
    comme([
      ["Participants :\nDr. Weber\nJulie Martin\nMme Claire Rochat\n", "Participants :\nDr. [PERSONNE_1]\nMme [PERSONNE_2]\n"],
      ["Dr. Weber\tJulie Martin\tMme Claire Rochat", "Dr. [PERSONNE_1]\tMme [PERSONNE_2]"],
      ["M. Paul Durand\nDirecteur\nMme Claire Rochat\nComptable", "M. [PERSONNE_1]\nMme [PERSONNE_2]"],
      ["Dr. Weber\nAnna Keller\nMarco Bianchi\nDurand", "Dr. [PERSONNE_1]"],
      ["Mme Weber\nAnna Keller\nMarco Bianchi\nDurand", "Mme [PERSONNE_1]"],
      ["Dr. Weber\nAnna Keller\nMarco Bianchi\nPaul Durand", "Dr. [PERSONNE_1]\n[PERSONNE_2]"],
      // Le sixième mot entier, ou pas du tout.
      ["Dr. Weber\nAnna Keller\nMarco Bianchi\nJean-Pierre Favre", "Dr. [PERSONNE_1]\n[PERSONNE_2]"],
      ["Dr. Weber\nAnna Keller\nMarco Bianchi\nDell’acqua Rossi", "Dr. [PERSONNE_1]\n[PERSONNE_2]"],
      ["Dr. Weber\nAnna Keller\nMarco Bianchi\nJean-Pierre", "Dr. [PERSONNE_1]"],
      ["Mme Julie Weber\nAnna Keller\nMarco Bianchi- Hauptstr. 5", "Mme [PERSONNE_1]- [ADRESSE_1]"],
      ["Mme Julie Weber\nAnna Keller\nMarco Bianchi’Hauptstr. 5", "Mme [PERSONNE_1][ADRESSE_1]"],
    ]);

    expect(pseudonymiser("Dr. Weber\nAnna\nKeller\nMarco\nBianchi\nPaul\nDurand", nouvelleTable(), []).texte).toBe("Dr. [PERSONNE_1]\n[PERSONNE_2]");
    // Le jeton s'arrête à un nom entier : il ne prend ni la moitié d'un prénom composé, ni le prénom de la personne suivante.
    for (const suivant of ["Anne-MARIE", "Zoé DURAND"]) {
      const table = nouvelleTable();
      pseudonymiser(`Dr. Weber\nAnna Keller\nMarco Bianchi\n${suivant}`, table, []);
      expect(table.jetons["[PERSONNE_1]"], suivant).toMatch(/^Weber\s+Anna Keller\s+Marco Bianchi$/);
    }

    const noms = ["Julie", "Paul", "Jean-Pierre", "Anne-marie", "Marco", "Anna", "Martin", "Durand", "Dell’acqua", "Bianchi", "Keller", "Weber"];
    let graine = 742;
    const hasard = (n: number) => (graine = (graine * 48271) % 2147483647) % n;
    const un = <T,>(l: T[]) => l[hasard(l.length)];
    for (let i = 0; i < 400; i++) {
      const entre = un(["\n", "\n", "\t", "\r\n"]);
      const personnes = Array.from({ length: 1 + hasard(4) }, () => {
        const mots = Array.from({ length: 1 + hasard(6) }, () => un(noms));
        return un(["Mme ", "M. ", "Dr. ", "Me ", "Monsieur ", "Frau "]) + mots.map((x, k) => (k ? un([" ", entre]) : "") + x).join("");
      });
      const liste = personnes.join(entre);
      expect(masque(liste).texte, liste).not.toMatch(new RegExp(noms.join("|")));
    }
  });

  it("un nom que porte la rue se masque aussi ailleurs, avec ou sans point à son titre", () => {
    for (const [t, nom] of [
      ["Rue du Dr Roux 3. Voir ce Roux.", "Roux"],
      ["Rue du Dr. Roux 3. Voir ce Roux.", "Roux"],
      ["Rue Madame Curie 5. Curie est venue.", "Curie"],
      ["Rue de Monsieur Favre 5. Favre est venu.", "Favre"],
      ["Rue Dr Martin 3\n1204 Genève\nLe client Martin a payé.", "Martin"],
      ["Livraison place du Marché Mme Nguyen, 1204 Genève. Nguyen sera là.", "Nguyen"],
    ])
      expect(masque(t).texte, t).not.toContain(nom);
    comme([["Livraison place du Marché Mme Anh Nguyen, 1204 Genève. Vu anh nguyen hier.", "Livraison [ADRESSE_1], [ADRESSE_2]. Vu [ADRESSE_4] hier."]]);
    // Un petit mot n'est pas un nom.
    expect(masque("Via Dr. Della torre 3. La porta della casa.").texte).toBe("[ADRESSE_1]. La porta della casa.");
    const table = nouvelleTable();
    pseudonymiser("Livraison rue du Dr Favre 12.", table, []);
    expect(pseudonymiser("Le client Favre a signé.", table, []).texte).toMatch(/^Le client \[ADRESSE_\d\] a signé\.$/);
  });

  it("une référence plus longue que le numéro garde son jeton", () => {
    for (const [t, attendu] of [
      ["Contrat pour la Route de Berne n° 45.AB.482913 signé", "[NUMERO_1] signé"],
      ["dossier de Bahnhofstrasse 12/A/34567", "[NUMERO_1]"],
      ["Rue du Lac n° 12--48291", "Rue du Lac n° [NUMERO_1]"],
      ["Case postale n° 1234-56789", "Case postale n° [NUMERO_1]"],
      ["P.O. Box no 12-3456789, 1204 Genève", "P.O. Box no [NUMERO_1], [ADRESSE_1]"],
      ["Rue du Lac, n° 4693/3517", "Rue du Lac, n° [NUMERO_1]"],
      ["Rue du Lac n° 101-103", "[ADRESSE_1]"],
      ["Rue du Lac n° 12-1204 Genève", "[ADRESSE_1]-[ADRESSE_2]"],
      ["Rue du Lac n° 12-CH-1204 Genève", "[ADRESSE_1]-[ADRESSE_2]"],
      ["Rue du Lac 12a/Moret-CH-1204 Sion", "[ADRESSE_1]/Moret-[ADRESSE_2]"],
      ["Case postale 4111 1111 1111 1111", "Case postale 4111 1111 1111 1111"],
      ["Case postale 45 210", "Case postale 45 210"],
      ["Case postale 12 1204 Genève", "[ADRESSE_1] [ADRESSE_2]"],
    ])
      expect(masque(t).texte.endsWith(attendu), `${t} : ${masque(t).texte}`).toBe(true);
  });

  it("« montée en », « place de travail » et « via le formulaire » ne sont pas des rues ; une liste de jours est une date", () => {
    lisibles([
      "Montée en charge 3", "montée en compétence 2, puis 3", "chemin de migration 2", "passage en production 3.", "place de travail 3,", "Via le formulaire 3.", "Via la plateforme 3", "Via les outils 3", ...["concert", "cinéma", "spectacle", "théâtre", "crèche"].map((x) => `une place de ${x} 3`), "Rue du Lac 12-AB48291-7", "quai de chargement 3", "quai de déchargement 3", ...["SMS", "API", "SSH", "VPN", "MCP", "USB", "PDF", "CSV", "HTTP", "HTTPS", "URL", "RSS"].map((x) => `Via ${x} 2`), ...["Webhook", "Api", "Admin", "Login", "Auth", "Proxy", "Callback"].map((x) => `Ajouter la route ${x} 2`),
      ...["formazione", "aggiornamento", "lingua", "laurea", "studi"].map((x) => `Corso di ${x} 3.`), "In der Regel 3,", "Rue du Lac 2e étage", "Place de la Fête 12, 13 et 14 décembre", ...["au", "al", "bis", "to"].map((x) => `Place de la Fête 12 ${x} 14.12`), "Hauptstrasse 12 bis 14/12", "Hauptstrasse 12. bis 14. Mai", "Place de la Fête 24/12/2026",
    ]);
    for (const t of ["Im Durchschnitt 3", "Im Moment 3", "Am Ende 3", "Am Anfang 3", "Im Mittel 3", "Im Schnitt 3", "Im Fall 3"]) expect(masque(t).texte, t).toBe("[PERSONNE_1] 3");
    for (const t of ["Corso della repubblica 3", "Corso di porta nuova 3"]) expect(masque(t).texte, t).toBe("[ADRESSE_1]");
    entieres(["Corso Italia 3", "Rue du Lac 2e", "Via Roma 3", "route Suisse 2", "Montée de la Côte 3", "Passage du Marché 3", "Place Centrale 3"]);
    expect(masque("Rue du Lac 12, 13 rue Neuve").texte).toBe("[ADRESSE_1], [ADRESSE_2]");
    expect(masque("Corso di porta nuova 3, 20123 Milano").texte).toBe("[ADRESSE_1], [ADRESSE_2]");
  });

  it("la même valeur garde son jeton d'un texte à l'autre, et le titulaire garde le sien", () => {
    const table = nouvelleTable();
    const lire = (t: string) => pseudonymiser(t, table, []).texte;
    expect(lire("Rue du Lac 3, dossier AB12345, https://exemple.fr/A")).toBe("[ADRESSE_1], dossier [NUMERO_1], [LIEN_1]");
    expect(lire("rue du lac 3, dossier ab12345, https://exemple.fr/a")).toBe("[ADRESSE_1], dossier [NUMERO_1], [LIEN_2]");
    // Un pseudo ou un domaine se distingue à la casse d'une lettre accentuée près.
    const noms = nouvelleTable();
    const connu = (v: string) => pseudonymiser(`voir ${v} demain`, noms, [{ genre: "personne", valeur: v }]).texte;
    expect(["ZOÉ92", "zoé92", "zoé92", "a\u0130.fr", "ai\u0307.fr"].map(connu)).toEqual([1, 2, 2, 3, 4].map((n) => `voir [PERSONNE_${n}] demain`));
    // Une valeur présente deux fois garde son premier jeton ; le titulaire se cherche parmi tous, sauf ceux d'une liste fermée.
    const deuxFois = nouvelleTable();
    Object.assign(deuxFois.jetons, { "[PERSONNE_1]": "Paul Durand", "[PERSONNE_2]": "paul durand", "[ORGANISATION_1]": "Paul Durand" });
    expect(pseudonymiser("voir Paul Durand", deuxFois, [{ genre: "titulaire", valeur: "Paul Durand" }]).texte).toBe("voir [PERSONNE_1]");
    const liste = nouvelleTable();
    jetonsDeValeurs(liste, ["Paul Durand"], 5);
    expect(pseudonymiser("voir Paul Durand", liste, [{ genre: "titulaire", valeur: "Paul Durand" }]).texte).toBe("voir [TITULAIRE]");
    // Une table reprise d'une version d'avant, ou changée entre deux textes, est relue.
    table.jetons["[ADRESSE_9]"] = "Rue Neuve 4";
    expect(lire("rue neuve 4, puis Rue Neuve 5")).toBe("[ADRESSE_9], puis [ADRESSE_2]");
    delete table.jetons["[ADRESSE_2]"];
    expect(reidentifier(lire("Rue Neuve 5"), table)).toBe("Rue Neuve 5");
    expect(pseudonymiser("Rue du Lac 3", table, [{ genre: "titulaire", valeur: "Rue du Lac 3" }]).texte).toBe("[ADRESSE_1]");
  });
});

it("la liste des localités en forme d'année ne tient que des villes entières, avec leur code", () => {
  for (const oui of ["2000 Neuchâtel", "CH-2000 Neuchâtel", "2000  NEUCHÂTEL", "1950 Sion", "2072 St-Blaise", "2072 Saint-Blaise", "2072 St Blaise", "1946 Bourg-Saint-Pierre", "1994 Aproz"]) expect(estLocaliteEnAnnee(oui), oui).toBe(true);
  for (const non of ["2000 Francs", "2000 Sion", "Neuchâtel", "2000", "2000 Neuchâtel Durand", "Rue du Lac 3, 2000 Neuchâtel", "1204 Genève", "1927 Chemin", "1926 Fully", "1978 Lens", "1976 Erde", "1984 La Tour", "2019 Rochefort"]) expect(estLocaliteEnAnnee(non), non).toBe(false);
  expect(ecrituresDeLocalite("CH-2072 St-Blaise")).toEqual(["CH-2072 St-Blaise", "2072 St-Blaise", "2072 Saint-Blaise", "2072 Saint Blaise", "2072 St Blaise"]);
  expect(ecrituresDeLocalite("2000 Francs")).toEqual([]);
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

  /** Le texte des consignes, du dossier et des messages, tel qu'il est parti. */
  const parti = async (r: RequeteModele) => {
    await viderJournaux();
    const { route, motif } = await env.PASSERELLE.generer(r);
    return { route, motif, corps: (await partis()).map((x) => x.corps).join("\n") };
  };

  it("une localité dont le code a la forme d'une année part masquée partout quand une rue la fait lire", async () => {
    for (const [ville, rue] of [["2000 Neuchâtel", "Rue du Lac 3, 2000 Neuchâtel"], ["1950 Sion", "Rue du Lac 3\n1950 Sion"], ["CH-2000 Neuchâtel", "Rue du Lac 3\tCH-2000 Neuchâtel"], ["2072 Saint-Blaise", "Rue du Lac 3, 2072 Saint-Blaise"]]) {
      const phrase = `Le titulaire vit à ${ville}.`;
      const cas: [string, Partial<RequeteModele>][] = [
        ["les consignes", { systeme: phrase }],
        ["le dossier du tour", { variable: phrase }],
        ["un message d'avant", { nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: phrase }, { type: "texte", texte: rue }] }] }],
      ];
      for (const [ou, r] of cas) {
        const { route, corps } = await parti({ ...requete(rue), ...r });
        expect(route, `${ville}, ${ou}`).toBe("exterieur");
        expect(corps, `${ville}, ${ou}`).toMatch(/Le titulaire vit à \[ADRESSE_\d+\]\./);
        expect(corps, `${ville}, ${ou}`).not.toMatch(/Neuchâtel|Sion\b|Blaise|rue du Lac/i);
      }
    }
  });

  it("les consignes gardent leurs nombres et leurs mots, quoi que dise un message", async () => {
    for (const [texte, systeme] of [
      ["Rue du Lac 3\t1204 Genève\tLoyer Mensuel\t1450", "Rappelle le loyer mensuel."],
      ["Place Centrale 2", "Décris la place centrale."],
      ["Rue du Lac 3, 5000 Francs", "Ne dépasse jamais 5000 francs sans accord."],
      ["Rue du Lac 3, 2000 Francs", "Ne dépasse jamais 2000 francs sans accord."],
      ["Rue du Lac 3, 1950 Personnes", "Prévois 1950 personnes."],
      ["Rue du Lac 3, 1926 Fully", "Since 1926 fully owned."],
      ["Rue du Lac 3, 2000 Neuchâtel", "Le titulaire vit à 2000 Neuchâtel-Serrières."],
      ...["\u2011", "\u2013", "\u2212", "/", " -", "- "].map((tiret) => ["Rue du Lac 3, 2000 Neuchâtel", `Le titulaire vit à 2000 Neuchâtel${tiret}Serrières.`]),
    ]) {
      const { route, corps } = await parti({ ...requete(texte), systeme });
      if (route === "exterieur") expect(corps, texte).toContain(systeme);
      else expect(corps, texte).toBe("");
    }
  });

  it("toutes les écritures d'une même localité se masquent, et un tiret qui sépare deux choses n'y change rien", async () => {
    for (const [texte, systeme, attendu] of [
      ["Rue du Lac 3, 2072 Saint-Blaise", "Entre 2072 St-Blaise et 2072 SAINT-BLAISE.", "Entre [ADRESSE_2] et [ADRESSE_2]."],
      ["Rue du Lac 3\tCH-2000 Neuchâtel", "Il vit à 2000 Neuchâtel.", "Il vit à [ADRESSE_2]."],
      ["Rue du Lac 3, 2000 Neuchâtel", "Il vit à 2000 Neuchâtel - Suisse.", "Il vit à [ADRESSE_2] - Suisse."],
      ["Rue du Lac 3, 2000 Neuchâtel", "Il vit à 2000 Neuchâtel\u2014Suisse.", "Il vit à [ADRESSE_2]\u2014Suisse."],
    ]) {
      const { route, corps } = await parti({ ...requete(texte), systeme });
      expect(route, systeme).toBe("exterieur");
      expect(corps, systeme).toContain(attendu);
    }
  });

  it("une autre valeur connue garde la tâche sur les modèles maison, même contre une localité", async () => {
    const ville = "Rue du Lac 3, 1950 Sion.";
    const cas = [
      [`${ville} N° client : 4512-1950.`, "Ouvre le 4512-1950 sion."],
      [`${ville} Monsieur Sion Tavernoux.`, "Ouvre le dossier 1950 sion tavernoux."],
      // La même valeur que la ville, seule, loin d'elle.
      [`${ville} Monsieur Sion Tavernoux.`, "À 1950 Sion, demande sion tavernoux."],
    ];
    for (const [texte, phrase] of cas)
      for (const r of [
        { ...requete(texte), systeme: phrase },
        { ...requete(texte), variable: phrase },
        { ...requete(texte), nouveaux: [{ role: "titulaire" as const, blocs: [{ type: "texte" as const, texte: phrase }, { type: "texte" as const, texte }] }] },
      ]) {
        const { route, corps } = await parti(r);
        expect(route, phrase).toBe("maison");
        expect(corps, phrase).toBe("");
      }
    // Une valeur connue de l'instance est masquée avant : la localité ne la découvre pas.
    for (const genre of ["personne", "organisation"] as const) {
      const { corps } = await parti({ ...requete(ville), systeme: "Demande 1950 sion tavernoux, puis sion.", connus: [{ valeur: "Sion Tavernoux", genre }] });
      expect(corps, genre).not.toMatch(/tavernoux/i);
    }
  });

  it("une localité et un UUID qui se touchent : l'un masqué, l'autre entier, et la tâche part", async () => {
    const id = "42292677-ed92-40ca-8d6b-dc4910ee64fd";
    for (const signe of [" ", ", ", "\n", "\t", " : ", " / ", " - "])
      for (const phrase of [`Fiche 2000 Neuchâtel${signe}${id}.`, `Voir ${id}${signe}2000 Neuchâtel.`]) {
        const attendu = phrase.replace("2000 Neuchâtel", "[ADRESSE_2]");
        const ville = requete("Rue du Lac 3, 2000 Neuchâtel");
        const resultat = { type: "resultat" as const, id: "toolu_1", contenu: JSON.stringify({ note: phrase }) };
        for (const r of [{ ...ville, variable: phrase }, { ...ville, nouveaux: [{ role: "titulaire" as const, blocs: [resultat] }, ...ville.nouveaux] }]) {
          const { route, corps } = await parti(r);
          // Un nom composé (« 2000 Neuchâtel / … ») garde la tâche en maison, UUID compris.
          if (/Neuchâtel (?:\/|-) /.test(phrase) && route === "maison") expect(corps, phrase).toBe("");
          else {
            expect(route, phrase).toBe("exterieur");
            expect(corps, phrase).not.toContain("Neuchâtel");
            expect(corps, phrase).toContain(id);
            if (!/[\n\t]/.test(signe)) expect(corps, phrase).toContain(attendu);
          }
        }
      }
  });

  it("un UUID que la liste d'un outil fait masquer l'est aussi dans un texte où une localité est posée", async () => {
    const id = "42292677-ed92-40ca-8d6b-dc4910ee64fd";
    const outils = [{ nom: "t_fiches__ouvrir", description: "Ouvre une fiche.", schema: { type: "object", properties: { code: { type: "string", enum: ["42292677", "ouvert"] } } } }];
    const phrase = `Fiche ${id}, 2000 Neuchâtel.`;
    const ville = { ...requete("Rue du Lac 3, 2000 Neuchâtel"), outils };
    // Une clé d'objet, que seule la pose des UUID lit : un second texte la porte.
    const cle = { type: "resultat" as const, id: "toolu_1", contenu: JSON.stringify({ [id]: phrase }) };
    for (const r of [{ ...ville, systeme: phrase }, { ...ville, variable: phrase }, { ...ville, nouveaux: [{ role: "titulaire" as const, blocs: [cle] }, ...ville.nouveaux] }]) {
      const { route, corps } = await parti(r);
      expect(route).toBe("exterieur");
      expect(corps).toMatch(/Fiche \[NUMERO_\d+\], \[ADRESSE_\d+\]\./);
      expect(corps).not.toMatch(/42292677|dc4910ee64fd|Neuchâtel/);
    }
  });

  it("une valeur qu'une localité coupe garde la tâche sur les modèles maison, à côté d'un UUID aussi", async () => {
    const id = "42292677-ed92-40ca-8d6b-dc4910ee64fd";
    const texte = "Rue du Lac 3, 1950 Sion. N° client : 4512-1950.";
    for (const phrase of [`Ouvre ${id} 4512-1950 sion.`, `Ouvre le 4512-1950 sion ${id}.`]) {
      const { route, corps } = await parti({ ...requete(texte), systeme: phrase });
      expect(route, phrase).toBe("maison");
      expect(corps, phrase).toBe("");
    }
  });

  it("les consignes se relisent d'un seul tenant, même quand un métier exempté les partage", async () => {
    const metier = "métier: Conseil à 1950 Sion";
    const { route, corps } = await parti({
      ...requete("Rue du Lac 3, 1950 Sion. Monsieur Sion Tavernoux."),
      systeme: `Faits :\n- ${metier}\ntavernoux est absent.`,
      exemptes: { metiers: [metier] },
    });
    expect(route).toBe("maison");
    expect(corps).toBe("");
  });

  /** Un outil tiers dont un champ a cette liste fermée. */
  const avecListe = (valeurs: string[]) => [{ nom: "t_fiches__ouvrir", description: "Ouvre une fiche.", schema: { type: "object", properties: { code: { type: "string", enum: valeurs } } } }];

  it("une localité ou une valeur de liste posée après coup compte dans les masques", async () => {
    // La rue et sa ville dans le message, puis la ville des consignes.
    expect(await env.PASSERELLE.generer({ ...requete("Rue du Lac 3, 2000 Neuchâtel"), systeme: "Il vit à 2000 Neuchâtel." })).toMatchObject({ route: "exterieur", masques: 3 });
    expect(await env.PASSERELLE.generer({ ...requete("Bonjour, puis 8001 Zürich."), outils: avecListe(["8001 Zürich", "ouvert"]) })).toMatchObject({ route: "exterieur", masques: 1 });
  });

  it("un résultat en JSON se relit valeur par valeur : une clé ou un nombre qu'on ne peut pas masquer garde la tâche en maison", async () => {
    const lu = (contenu: unknown, texte: string): Message[] => [{ role: "titulaire", blocs: [{ type: "resultat", id: "toolu_1", contenu: JSON.stringify(contenu) }, { type: "texte", texte }] }];
    for (const r of [
      { ...requete(""), nouveaux: lu({ "2000 Neuchâtel": "a" }, "Rue du Lac 3, 2000 Neuchâtel") },
      { ...requete(""), nouveaux: lu({ id: 42292677 }, "Bonjour"), outils: avecListe(["42292677", "ouvert"]) },
    ]) {
      const { route, corps } = await parti(r);
      expect(route).toBe("maison");
      expect(corps).toBe("");
    }
  });

  it("un long nombre à côté d'une adresse garde la tâche sur les modèles maison", async () => {
    // Des numéros d'essai publiés par les réseaux de cartes.
    for (const texte of [
      "Case postale 1204 5555-5555-5555-4444",
      "rue du Lac 1204 5555.5555.5555.4444",
      "rue du Lac 3782 822463 10005",
      "5555 5555 5555 4444 Durand Rue du Lac 3",
      "079 555 12 34-5555-5555-5555-4444\true du Lac 3",
      // Celui-ci ne se lit qu'une fois l'adresse remise : l'entrée ne le classe pas.
      "55555-5555 55.54\n444 rue du Lac, 1204 Genève",
    ])
      for (const r of [requete(texte), { ...requete("Range ce dossier."), systeme: texte }, { ...requete("Range ce dossier."), variable: texte }]) {
        const { route, corps } = await parti(r);
        expect(route, texte).toBe("maison");
        expect(corps, texte).toBe("");
      }
  });

  it("une adresse et des nombres courants partent, adresse masquée", async () => {
    for (const [texte, attendu] of [
      ["Case postale 1450\t2025\t2026\t12", "[ADRESSE_1]\t2025\t2026\t12"],
      ["Rue du Lac 3\t1450\t120000", "[ADRESSE_1]\t1450\t120000"],
      ["12\t1204 Genève\tBahnhofstrasse 12", "12\t[ADRESSE_2]"],
      ["1450 1300 1200 8001 Zürich Rue du Lac 3", "1450 1300 1200 [ADRESSE_2]"],
      // Des montants et des années, un par ligne, avec leurs échappements : jamais un seul long nombre.
      ["Rue du Lac 3\\n4500\\n2024\\n2025\\n1000", "[ADRESSE_1]\\n4500\\n2024\\n2025\\n1000"],
    ]) {
      const { route, corps } = await parti(requete(texte));
      expect(route, texte).toBe("exterieur");
      expect(corps, texte).toContain(JSON.stringify(attendu).slice(1, -1));
    }
  });

  it("une adresse à côté d'un métier exempté laisse partir la tâche", async () => {
    const systeme = "You are Kumo, the personal AI clone of Camille.\nToday is Monday.\nWhat you know about them:\n- métier: Médecin\n- adresse: Rue du Lac 3\nWhat you may do on your own: draft.";
    const { route, corps } = await parti({ ...requete("Prépare la semaine."), systeme, exemptes: { metiers: ["métier: Médecin"] } });
    expect(route).toBe("exterieur");
    expect(corps).toContain("métier: Médecin\\n- adresse: [ADRESSE_1]");
  });

  it("la description d'un outil tiers qui porte une adresse part, adresse masquée", async () => {
    for (const [description, attendu] of [
      ["Ouvre un dossier du bureau, Rue du Lac 3.", "Ouvre un dossier du bureau, [ADRESSE_1]."],
      ["Lit les colonnes d'une facture : Rue du Lac 3, 1450, 2025, 12.", "Lit les colonnes d'une facture : [ADRESSE_1], 1450, 2025, 12."],
    ]) {
      const outils = [{ nom: "t_dossiers__ouvrir", description, schema: { type: "object", properties: {} } }];
      const { route, corps } = await parti({ ...requete("Bonjour."), outils });
      expect(route, description).toBe("exterieur");
      expect(corps, description).toContain(attendu);
    }
  });

  it("un argument d'outil tiers qui porte une adresse compte comme personnel, quels que soient les nombres voisins", async () => {
    const { titulaire } = await inscrire("adresses-voisines@exemple.fr");
    const juger = (lieu: string) => dans(titulaire, (m) => filtre(m as unknown as VraiMagasin, JSON.stringify({ lieu })));
    for (const lieu of ["Case postale 1204 5555-5555-5555-4444", "rue du Zorbelin 12-3056 930902 5904", "Rue du Lac 7569\t2170\t7698\t5", "Case postale 1450\t2025\t2026\t12"])
      expect(await juger(lieu), lieu).not.toBe("libre");
    expect(await juger("1450 2025 2026 12")).toBe("libre");
  });

  it("le détecteur en panne, rien ne part", async () => {
    const r = await env.PASSERELLE.generer(requete("DETECTEUR-EN-PANNE : livre au chemin du Lac 18, 1003 Lausanne."));
    expect(r).toMatchObject({ route: "maison" });
    expect(await partis()).toEqual([]);
  });
});
