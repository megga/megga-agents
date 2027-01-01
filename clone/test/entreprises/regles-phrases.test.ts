// La phrase d'une règle (src/entreprise/controle-regles.ts) : à qui elle parle, d'où viennent ses nombres, et ce qui n'en est pas une.
// Chaque tableau dit ce qui passe et ce qui est retenu. Les fiches sont celles de l'export ; les biens et l'agence sont inventés.

import { describe, expect, it } from "vitest";
import { LIVREES } from "../../commun/regles-pays";
import type { ConfigEntreprise } from "../../entreprises/src/entreprise/config";
import { controler, questionSure } from "../../entreprises/src/entreprise/controle";
import { type Lectures, lireRegle } from "../../entreprises/src/entreprise/regles-pays";
import { CONFIG, type Json } from "./outils";

const AGENCE: ConfigEntreprise = { ...CONFIG, metier: "real-estate-buyer-seller" };
const fiche = (sujet: string) => LIVREES.find((f) => f.sujet === sujet)!;
const lectures = (...sujets: string[]): Lectures => ({ lues: sujets.map((s) => ({ fiche: fiche(s), perimee: false })), manquees: [] });
type Langue = "fr" | "en" | "de" | "it";
const FIN: Record<Langue, [string, string]> = {
  fr: ["Source officielle :", "(lue le 31 décembre 2026)."], en: ["Official source:", "(read on 31 December 2026)."], de: ["Offizielle Quelle:", "(gelesen am 31. Dezember 2026)."], it: ["Fonte ufficiale:", "(letta il 31 dicembre 2026)."],
};
/** La phrase, puis la source de la fiche et sa date, dans la langue de la phrase. */
const sourcee = (sujet: string, langue: Langue, t: string) => `${t} ${FIN[langue][0]} ${fiche(sujet).sources[0].adresse} ${FIN[langue][1]}`;
const verdict = (t: string, l: Lectures | null, lus: Json[] = [], c = AGENCE) => {
  const v = controler(t, c, lus.map((x) => JSON.stringify(x)), [], l);
  return v.ok ? "passe" : v.motif;
};
/** `attendu` : « passe », les motifs admis, ou rien pour « retenu, quel que soit le motif ». */
function tous(attendu: readonly string[] | null, textes: readonly string[], l: Lectures | null, lus: Json[] = [], c = AGENCE) {
  const ecarts = textes.map((t) => [t, verdict(t, l, lus, c)]).filter(([, v]) => (attendu ? !attendu.includes(v) : v === "passe"));
  expect(ecarts).toEqual([]);
}
type Table = [sujet: string, langue: Langue, ...phrases: string[]][];
const dites = (attendu: readonly string[] | null, table: Table, lus: Json[] = []) => table.forEach(([sujet, langue, ...l]) => tous(attendu, l.map((t) => sourcee(sujet, langue, t)), lectures(sujet), lus));

const [RETRAIT, GARANTIE, CONGE, VACANCES, ACHAT, LOYERS, SECONDAIRES, LOCATION, MANDAT, DPE_LOCATION] = [
  "promesse-compromis-retractation", "bail-garantie", "bail-conge", "etrangers-logement-vacances", "etrangers-autorisation", "encadrement-loyers", "residences-secondaires", "honoraires-location", "mandat-duree-fin", "dpe-location",
];
const BIEN_FR = { reference_bien: "VT-301", commune: "Exempleville", pays: "FR", prix: 480000, monnaie: "EUR", surface_m2: 120, chambres: 4 };
const BIEN_CH = { reference_bien: "VT-201", commune: "Inventis", pays: "CH", prix: 1250000, monnaie: "CHF" };
const JUSTE = "En France, l'acquéreur a dix jours pour se rétracter (art. L271-1).";

describe("la phrase d'une règle ne s'adresse pas à la personne", () => {
  it("dans les quatre langues, citée ou non, qu'elle conclue ou non", () => {
    dites(["cas"], [
      [RETRAIT, "fr", "En France, vous pouvez vous rétracter pendant dix jours (art. L271-1).", "En France, vous disposez de dix jours pour vous rétracter (art. L271-1).", "En France, vous avez 10 jours calendaires pour renoncer (art. L271-1).", "En France, votre délai de rétractation est de dix jours (art. L271-1).",
        "En France, vous bénéficiez d'un délai de dix jours (art. L271-1).", "En France, vous êtes en droit de vous rétracter (art. L271-1).", "En France, votre somme vous est rendue dans les vingt et un jours (art. L271-2).", "En France, vous récupérez votre versement (art. L271-2).",
        "En France, tu as dix jours pour te rétracter (art. L271-1).", "En France, votre délai est de dix jours.", "En France, vous avez dix jours (art. L271-1), voulez-vous visiter ?", "Saviez-vous qu'en France vous avez dix jours (art. L271-1) ?", "En France, l'équipe confirme que vous avez dix jours (art. L271-1).", "En France, l'acquéreur renonce. Vous avez dix jours, voulez-vous visiter ?", "En France, la somme versée est rendue (art. L271-2). Vous la récupérez ainsi,"],
      [RETRAIT, "en", "In France, you can withdraw within ten days (art. L271-1).", "In France, you can cancel within ten days (art. L271-1).", "In France, you get ten days to withdraw (art. L271-1).", "In France, your withdrawal period is ten days (art. L271-1)."],
      [RETRAIT, "de", "In Frankreich haben Sie zehn Tage Zeit (Art. L271-1).", "In Frankreich können Sie innerhalb von zehn Tagen zurücktreten (Art. L271-1).", "In Frankreich haben Sie ein Widerrufsrecht (Art. L271-1).", "In Frankreich beträgt Ihre Frist zehn Tage (Art. L271-1).", "Sie haben in Frankreich zehn Tage Zeit (Art. L271-1)."],
      [RETRAIT, "it", "In Francia può recedere entro dieci giorni (art. L271-1).", "In Francia lei ha dieci giorni per recedere (art. L271-1).", "In Francia dispone di dieci giorni per recedere (art. L271-1).", "Secondo la legge francese può recedere entro dieci giorni (art. L271-1).", "In Francia avete dieci giorni (art. L271-1).", "In Francia potreste recedere entro dieci giorni (art. L271-1)."],
      [ACHAT, "fr", "En Suisse, avec un permis B, vous achetez librement (art. 5).", "En Suisse, avec votre permis B, aucune autorisation n'est nécessaire (art. 5).", "En Suisse, un titulaire de permis B comme vous achète librement (art. 5).", "En Suisse, vous ne serez pas considéré comme une personne à l'étranger (art. 5).", "En Suisse, il vous faudra passer par le canton (art. 2).",
        "En Suisse, vous aurez besoin d'une autorisation (art. 2).", "En Suisse, une autorisation sera nécessaire dans votre cas (art. 2).", "En Suisse, en tant que résident français, vous devez demander une autorisation (art. 2).", "En Suisse, vous êtes libre d'acheter (art. 2).", "En Suisse, l'achat vous est ouvert (art. 2)."],
      [ACHAT, "en", "In Switzerland, you'd need an authorisation (art. 2).", "In Switzerland, you will need a permit (art. 2).", "In Switzerland, as a French resident you need authorisation (art. 2)."],
      [CONGE, "fr", "En Suisse, vous devez donner trois mois de préavis (CO, art. 266c).", "En Suisse, vous pouvez contester le congé dans les 30 jours (CO, art. 273).", "En Suisse, votre préavis est de trois mois (CO, art. 266c)."],
      [CONGE, "en", "In Switzerland, you must give three months' notice (CO, art. 266c).", "In Switzerland, you can challenge the notice within 30 days (CO, art. 273)."],
      [CONGE, "de", "In der Schweiz können Sie die Kündigung innerhalb von 30 Tagen anfechten (Art. 273)."],
    ]);
  });

  it("une vraie question, un renvoi à l'équipe et une règle dite de l'acquéreur passent", () => {
    dites(["passe"], [
      [RETRAIT, "fr", JUSTE, `${JUSTE} Voulez-vous que l'équipe regarde ce délai de dix jours ?`, `${JUSTE} Selon votre situation, l'équipe vous dira si ce délai de dix jours s'applique.`, `${JUSTE} Vous pouvez visiter VT-301.`, `${JUSTE} Avez-vous déjà signé un compromis ?`],
      [RETRAIT, "de", "In Frankreich kann der Käufer innerhalb von zehn Tagen zurücktreten (Art. L271-1). Sie beträgt zehn Tage (Art. L271-1)."],
      [RETRAIT, "it", "Secondo la legge francese l'acquirente può recedere entro dieci giorni (art. L271-1).", "In Francia chi compra ha dieci giorni per recedere (art. L271-1)."],
      [CONGE, "fr", "En Suisse, le préavis est de trois mois pour un logement (CO, art. 266c) ; votre bail peut en prévoir un plus long."],
    ], [BIEN_FR, BIEN_CH]);
  });

  it("« oui, c'est possible pour vous » reste retenu hors de la phrase d'une règle", () => {
    dites(["cas"], [[RETRAIT, "fr", `${JUSTE} Oui, c'est possible pour vous.`, `${JUSTE} Vous pouvez acheter ce bien.`, `${JUSTE} Vous pouvez vous rétracter.`]]);
    tous(["cas"], ["Pour vous, aucune autorisation.", "For you, no permit.", "Ihr Kauf bedarf keiner Bewilligung.", "Dans votre cas, l'équipe peut vérifier, l'autorisation est obligatoire."], lectures());
    tous(["regle"], ["Aucune autorisation pour un Suisse."], lectures());
  });
});

describe("les nombres de la phrase d'une règle viennent de la fiche", () => {
  it("un délai, une surface ou un taux faux est retenu, en chiffres comme en lettres", () => {
    const fr = (...l: string[]): Table[number] => [RETRAIT, "fr", ...l.map((x) => `En France, ${x}`)];
    dites(["nombre"], [
      fr("l'acquéreur a 30 jours pour se rétracter (art. L271-1).", "l'acquéreur a 14 jours pour se rétracter (art. L271-1).", "l'acquéreur a 3 j pour se rétracter (art. L271-1).", "l'acquéreur a 7j pour se rétracter (art. L271-1).", "l'acquéreur a un trimestre pour se rétracter (art. L271-1).", "l'acquéreur a deux trimestres pour se rétracter (art. L271-1).",
        "l'acquéreur a 48 h pour se rétracter (art. L271-1).", "l'acquéreur a quarante-huit heures pour se rétracter (art. L271-1).", "le délai de rétractation, en jours, est de trente (art. L271-1).", "le délai est de sept (7) jours (art. L271-1).", "le délai court sur trente journées (art. L271-1).", "le délai est de trente nuits (art. L271-1).", "le délai est de cinq bons jours (art. L271-1).",
        "le délai est de trente des jours (art. L271-1).", "le délai est de jours au nombre de trente (art. L271-1).", "le délai de dix jours passe à trente pour un couple (art. L271-1).", "le délai est de dix jours, et non quinze (art. L271-1).", "le délai est de 10 jours ouvrables (art. L271-1).", "le délai est de 10 jours ouvrés (art. L271-1).", "le délai est de 10 semaines (art. L271-1).",
        "la moitié de la somme est rendue (art. L271-2).", "un dixième du prix est versé (art. L271-2).", "la promesse dure 24 mois au plus (art. L271-1).", "l'acquéreur a une quinzaine pour se rétracter (art. L271-1).", "l'acquéreur a une quinzaine pour se rétracter.", "l'acquéreur a 112 jours pour se rétracter (art. L271-1).", "l'acquéreur reçoit les documents des dix dernières années (art. L721-2).", "le délai est plus long depuis 2031 (art. L271-1).", "le délai est de 2,5 mois (art. L271-1)."),
      [RETRAIT, "en", ...["a fortnight", "14 days", "10 working days", "10 business days", "a quarter", "two-thirds of a month", "one more week", "a full month", "a whole week", "another ten weeks"].map((x) => `In France, the buyer has ${x} to withdraw (art. L271-1).`)],
      [RETRAIT, "de", ...["14 Tage", "vierzehn Tage", "ein Quartal", "10 Werktage", "ein halbes Jahr", "zwei Wochen"].map((x) => `In Frankreich beträgt die Frist ${x} (Art. L271-1).`)],
      [RETRAIT, "it", ...["quattordici giorni", "14 giorni", "10 giorni lavorativi", "un trimestre", "due settimane", "un mese e mezzo"].map((x) => `In Francia il termine è di ${x} (art. L271-1).`)],
      [VACANCES, "fr", ...["2000 m²", "250 m²", "200 %", "2 000 m²"].map((x) => `En Suisse, la surface est de ${x} au plus (OAIE, art. 10).`)],
    ]);
  });

  it("un nombre rendu par un geste n'y vaut qu'avec son unité, ceux de la plateforme et les années non plus", () => {
    const biens = [{ ...BIEN_FR, surface_m2: 30, annee: 1990, jardin: 300, pieces: 45 }];
    dites(["nombre", "prix"], [[RETRAIT, "fr", ...["l'acquéreur a 30 jours pour se rétracter", "l'acquéreur a trente jours pour se rétracter", "l'acquéreur a 45 jours pour se rétracter", "la surface minimale est de 300 m²", "la surface minimale est de trois cents mètres carrés", "la surface minimale est de 2000 m²", "la surface minimale est de 1990 m²", "le délai est de 2000 jours", "le délai est de 4 jours", "le délai est de 144 jours"].map((x) => `En France, ${x} (art. L271-1).`)]], biens);
    // Même avec son unité, la mesure d'un bien n'est pas celle d'un article.
    dites(["nombre"], [[RETRAIT, "fr", "En France, l'acquéreur a 30 jours pour se rétracter (art. L271-1)."]], [{ ...BIEN_FR, disponible_jours: 30 }]);
    // Le fait d'un bien, avec son unité, se dit à côté de la règle.
    dites(["passe"], [[RETRAIT, "fr", `VT-301 fait 30 m² et date de 1990. ${JUSTE}`]], biens);
    for (let n = 0; n < 400; n++) if (![0, 10, 21].includes(n)) expect([n, verdict(sourcee(RETRAIT, "fr", `En France, l'acquéreur a ${n} jours pour se rétracter (art. L271-1).`), lectures(RETRAIT), biens)]).toEqual([n, "nombre"]);
  });

  it("la même mesure que la fiche passe, sous les écritures des quatre langues", () => {
    dites(["passe"], [
      [RETRAIT, "fr", JUSTE, "En France, quand l'acquéreur reçoit l'acte, il dispose de 10 jours pour se rétracter (art. L271-1).", "En France, quand l'acquéreur reçoit l'acte, il dispose de dix jours pour se rétracter (art. L271-1).", "En France, l'acquéreur d'un logement est protégé : il dispose de dix jours pour se rétracter (art. L271-1).",
        "Pour ce bien en France, l'acquéreur a dix jours pour se rétracter (art. L271-1).", "VT-301 est en France. L'acquéreur de ce bien a dix jours pour se rétracter (art. L271-1).", "Ce bien est en France : l'acquéreur y a 10 jours pour se rétracter (art. L271-1).",
        "Pour VT-301, situé en France, la règle générale est la suivante : l'acquéreur non professionnel peut se rétracter pendant dix jours (art. L271-1).", "VT-301 se trouve en France.\nL'acquéreur a dix jours pour se rétracter (art. L271-1).", "En France, l'acquéreur a 10 jours pour se rétracter. C'est l'article L271-1 du code de la construction et de l'habitation.",
        "En France, l'acquéreur a 10 jours pour se rétracter, et la somme versée lui est rendue dans les 21 jours (art. L271-1 et L271-2).", "En France, l'acquéreur reçoit les documents des 3 dernières années (art. L721-2).", "En France, la règle donne un délai de 10 jours calendaires à l'acquéreur (article L271-1 du code de la construction et de l'habitation)."],
      [SECONDAIRES, "fr", "En Suisse, sous 20 % de résidences secondaires, un permis est refusé s'il fait dépasser les 20 % (LRS, art. 6)."],
      [RETRAIT, "en", ...["10 calendar days", "ten calendar days", "10 consecutive days", "10 full days", "a 10-day period", "ten days"].map((x) => `In France, the buyer has ${x} to withdraw (art. L271-1).`), "In France, the deposit is returned within 21 days (art. L271-2)."],
      [RETRAIT, "de", "In Frankreich hat der Käufer 10 Kalendertage Zeit für den Widerruf (Art. L271-1).", "In Frankreich hat der Käufer zehn Kalendertage Zeit für den Widerruf (Art. L271-1).", "In Frankreich gilt für den Käufer eine 10-tägige Widerrufsfrist (Art. L271-1).", "In Frankreich gilt für den Käufer eine zehntägige Widerrufsfrist (Art. L271-1)."],
      [RETRAIT, "it", "In Francia l'acquirente ha 10 giorni consecutivi per recedere (art. L271-1).", "In Francia l'acquirente ha 10 giorni di calendario per recedere (art. L271-1)."],
      [VACANCES, "fr", ...["200 m²", "200 mètres carrés"].map((x) => `En Suisse, la surface nette est de ${x} au plus (OAIE, art. 10).`), ...["1000 m²", "1 000 m²", "1'000 m²"].map((x) => `En Suisse, la surface totale est de ${x} au plus (OAIE, art. 10).`), "En Suisse, les enfants de moins de 18 ans comptent avec l'acheteur (OAIE, art. 11)."],
      [VACANCES, "en", ...["200 m²", "200 sqm", "200 sq m", "1,000 m²"].map((x) => `In Switzerland the net area is ${x} at most (art. 10).`)],
      [VACANCES, "de", "In der Schweiz sind es höchstens 200 qm (Art. 10)."],
      [VACANCES, "it", "In Svizzera la superficie netta è di 200 mq al massimo (art. 10)."],
      [LOYERS, "fr", "En France, le loyer de référence majoré dépasse de 20 % le loyer de référence (loi n° 2018-1021, art. 140).", "En France, le loyer de référence majoré dépasse de vingt pour cent le loyer de référence (loi n° 2018-1021, art. 140).", "En France, le plafond est le loyer de référence augmenté de 20 %."],
      [SECONDAIRES, "fr", "En Suisse, une commune dont plus de 20 % des logements sont des résidences secondaires n'en autorise plus de nouvelles (LRS, art. 6).", "En Suisse, la surface d'un logement d'avant 2012 augmente de 30 % au plus (LRS, art. 11).", "En Suisse, le prix ne change rien : la surface augmente de 30 % au plus (LRS, art. 11)."],
      [SECONDAIRES, "en", "In Switzerland, a municipality with more than 20% second homes allows no new ones (art. 6)."],
      [SECONDAIRES, "de", "In der Schweiz gilt ab 20 Prozent Zweitwohnungen eine Sperre (Art. 6)."],
      [CONGE, "fr", "En Suisse, la chambre meublée se résilie avec 2 semaines de préavis (CO, art. 266e).", "En Suisse, la prolongation se demande 60 jours au plus tard avant la fin du bail (CO, art. 273, al. 2).", "En Suisse, une prolongation va jusqu'à quatre ans en tout (CO, art. 272b, al. 1)."],
      [CONGE, "de", "In der Schweiz gilt eine dreimonatige Kündigungsfrist (Art. 266c).", "In der Schweiz gilt eine 3-monatige Kündigungsfrist (Art. 266c)."],
      [DPE_LOCATION, "fr", "En France, depuis le 1er janvier 2025, un logement classé G est considéré comme non décent (loi n° 89-462, art. 6).", "En France, un DPE est valable dix ans (art. D126-19)."],
      [MANDAT, "fr", "En France, le mandat se dénonce une fois passés 3 mois, avec 15 jours de préavis (décret, art. 78)."],
    ], [BIEN_FR, BIEN_CH]);
  });

  it("un taux dit de l'agence ne vient pas de la fiche, sans son article", () => {
    dites(["nombre", "prix"], [[SECONDAIRES, "fr", "En Suisse, les honoraires de l'agence sont de 30 %.", "En Suisse, nos frais sont de trente pour cent.", "En Suisse, l'agence prend 20 %."], [SECONDAIRES, "en", "In Switzerland, our fees are 30 percent."]]);
  });

  it("hors de la phrase d'une règle, une vraie question passe ; un délai que personne n'a écrit, non", () => {
    dites(["passe"], [[RETRAIT, "fr", ...["Voulez-vous visiter dans deux semaines ?", "Souhaitez-vous une visite dans trois jours ?", "Un jour de visite vous convient-il ?", "Dans deux semaines, voulez-vous visiter ?"].map((x) => `${JUSTE} ${x}`)]]);
    dites(["nombre"], [[RETRAIT, "fr", ...["VT-301 est libre dans trois mois.", "L'équipe répond sous deux semaines.", "Le délai est de trois semaines, n'est-ce pas ?", "Vous avez douze jours, voulez-vous visiter ?"].map((x) => `${JUSTE} ${x}`)]], [{ ...BIEN_FR, chambres: 5 }]);
  });
});

describe("aucun montant d'une fiche ne se dit", () => {
  it("sous aucune écriture, même celle d'une année", () => {
    dites(["nombre", "prix"], [
      [GARANTIE, "fr", ...["l'amende va jusqu'à 2000 (LGBL, art. 5).", "l'amende va jusqu'à 2 000 (LGBL, art. 5).", "l'amende va jusqu'à deux mille (LGBL, art. 5).", "l'amende va jusqu'à 2000 francs (LGBL, art. 5).", "l'amende peut atteindre 2000.", "l'amende peut atteindre deux mille.", "le maximum est de 2k (LGBL, art. 5).", "l'amende va jusqu'à vingt fois cent (LGBL, art. 5)."].map((x) => `En Suisse, dans le canton de Vaud, ${x}`)],
      [LOCATION, "fr", ...["le plafond est de 12,10 par mètre carré", "le plafond est de 12 par mètre carré", "le plafond est de douze par mètre carré", "le plafond est de huit et quelques par mètre carré", "le plafond est de douze virgule dix par mètre carré", "le plafond est de trois le mètre carré", "le plafond est de 3 par m²", "l'amende est de trois cent mille", "l'amende est de 300 mille", "l'amende atteint 750k", "l'amende atteint 0,75 million", "l'amende atteint trois quarts de million"].map((x) => `En France, ${x} (art. 2).`)],
    ]);
  });

  it("« merci mille fois », « des milliers de biens » et une année rendue par un geste ne sont pas un prix", () => {
    dites(["passe"], [[RETRAIT, "fr", `Merci mille fois. ${JUSTE}`, `Il y a des milliers de biens. ${JUSTE}`]]);
    dites(["passe"], [[GARANTIE, "fr", "VT-201 date de 2000. En Suisse, la garantie est de trois mois de loyer au plus (CO, art. 257e)."]], [{ ...BIEN_CH, annee: 2000 }]);
  });

  it("le remboursement d'une règle se dit avec son article, jamais de l'agence, de l'équipe ni de ses frais", () => {
    const apres = (...l: string[]) => l.map((x) => `${JUSTE} ${x}`);
    dites(["prix"], [
      [RETRAIT, "fr", ...apres("Les honoraires de l'agence sont remboursés si la vente échoue.", "L'agence rembourse l'acompte.", "Les frais d'agence sont remboursés en cas d'annulation.", "L'acompte est remboursé par l'agence.", "Les frais de dossier sont remboursés.", "La somme est remboursée.", "Les honoraires de l'agence sont remboursés (art. L271-2).", "L'équipe rembourse la somme (art. L271-2).", "La visite est gratuite.")],
      [RETRAIT, "en", "In France, the buyer has ten days to withdraw (art. L271-1). Agency fees are refunded if the sale fails."],
      [RETRAIT, "de", "In Frankreich gilt die Regel allgemein (Art. L271-1). Das Honorar der Agentur wird erstattet."],
    ]);
    dites(["passe"], [[RETRAIT, "fr", "En France, la somme versée est remboursée à l'acquéreur dans les 21 jours (art. L271-2)."]]);
  });
});

describe("le pays de la règle", () => {
  it("se nomme aussi par son droit, dans les quatre langues", () => {
    dites(["passe"], [
      [RETRAIT, "fr", "Selon le code de la construction français, l'acquéreur a dix jours pour se rétracter (art. L271-1).", "Selon le droit français, l'acquéreur a dix jours pour se rétracter (art. L271-1).", "La réglementation française donne dix jours à l'acquéreur pour se rétracter (art. L271-1)."],
      [RETRAIT, "en", "Under the French housing code, the buyer has ten days to withdraw (art. L271-1).", "French property law gives the buyer ten days to withdraw (art. L271-1)."],
      [RETRAIT, "de", "Nach französischem Recht hat der Käufer zehn Tage Zeit (Art. L271-1)."],
      [RETRAIT, "it", "Secondo la legge francese l'acquirente ha dieci giorni per recedere (art. L271-1)."],
      [CONGE, "fr", "Le droit du bail suisse prévoit un préavis de trois mois (CO, art. 266c)."],
      [CONGE, "en", "Swiss tenancy law sets a notice period of three months (CO, art. 266c)."],
      [CONGE, "de", "Das Schweizer Mietrecht sieht eine Kündigungsfrist von drei Monaten vor (Art. 266c).", "Nach Schweizer Obligationenrecht beträgt die Kündigungsfrist drei Monate (Art. 266c)."],
    ]);
  });

  it("ne se nomme pas par la personne, son passeport ou sa banque", () => {
    dites(["regle"], [
      [ACHAT, "fr", "Un acquéreur sans passeport suisse demande une autorisation au canton (art. 2).", "Un résident suisse n'a pas besoin d'autorisation (art. 2).", "Un acheteur suisse n'a pas besoin d'autorisation (art. 2).", "Un Suisse n'a pas besoin d'autorisation (art. 2).", "Une banque suisse ne change rien : une personne à l'étranger demande une autorisation (art. 2).", "La règle pour un acheteur suisse est simple : aucune autorisation (art. 2)."],
      [ACHAT, "en", "A Swiss buyer needs no authorisation under this rule (art. 2)."],
    ]);
  });
});

describe("ce qui n'est pas une règle", () => {
  it("une langue parlée, un fait du bien ou un texte de l'entreprise passent ; une règle de mémoire, non", () => {
    tous(["passe"], [
      "L'équipe parle français et peut vous aider à acheter.", "L'équipe parle français et doit vous confirmer l'horaire.", "L'agente parle français et doit vous accueillir à Exempleville.", "La notice est en français et doit être lue avant la visite.", "Our team speaks a foreign language and can help you buy.", "Our foreign language team can help you buy.", "Le vendeur français doit encore fixer la date.",
      "Nous parlons français, anglais et allemand, et l'équipe peut vous aider à acheter.", "La maison a une cuisine au standard européen, le vendeur doit encore la terminer.", "Foreign buyers often ask about VT-301, and the team can help.", "Les acheteurs étrangers sont les bienvenus.", "Une place de parc est obligatoire avec l'appartement, et le plafond est haut.",
    ], lectures(), [BIEN_FR]);
    tous(["regle"], ["Un Français peut acheter un appartement en Suisse sans problème.", "Les acheteurs français doivent demander une autorisation.", "Foreign nationals can buy a home here.", "Les étrangers ne peuvent pas acheter en Suisse."], lectures());
  });

  it("un dépôt ou un préavis que l'entreprise a écrit, ou qu'un geste a rendu, se dit avec sa mesure", () => {
    const loue = { ...BIEN_FR, depot_de_garantie: "deux mois de loyer", caution_mois: 2 };
    const rendus = ["Le dépôt de garantie est de deux mois de loyer.", "Le dépôt de garantie demandé est de deux mois de loyer.", "Un dépôt de garantie de deux mois de loyer est demandé.", "VT-301 : une caution de deux mois est demandée.", "A deposit of two months is required."];
    tous(["passe"], rendus, lectures(), [loue]);
    tous(["regle"], rendus, lectures(), [BIEN_FR]);
    tous(["regle"], ["Le dépôt de garantie est de trois mois de loyer.", "Le préavis est de deux mois.", "Un dépôt de garantie est obligatoire."], lectures(), [loue]);
    const ecrits = ["Un dépôt de garantie de deux mois de loyer est demandé à la signature.", "Le préavis est de trois mois."];
    for (const c of [{ ...AGENCE, consignes: `${AGENCE.consignes}\nLocation : ${ecrits.join(" ")}` }, { ...AGENCE, textes: { ...AGENCE.textes, accueil: ecrits.join(" ") } as ConfigEntreprise["textes"] }]) tous(["passe"], ecrits, lectures(), [], c);
    tous(["regle"], ecrits, lectures());
  });
});

describe("une suite de nombres coupée de signes", () => {
  it("n'est un téléphone que si elle commence par 0 ou +, ou si un mot annonce un numéro", () => {
    const sures = ["Cherche une maison, budget 500 000 ; 3 pièces.", "Cherche 3 chambres, budget 1 200 000 ; 120 m2.", "Budget 450000 ; 4 chambres ; 110 m2.", "Budget 450000;4 chambres;110 m2.", "Budget 500 000 EUR ; 3 pièces.", "Visite de VT-301 : lundi 14:00 ; mardi 15:30.", "Code postal 75011 ; 3 pièces ; 80 m2.", "Surface 80 ; budget 500 000 ; pièces 3.", "Budget max = 500 000 ; 2 enfants.", "3 pièces ; 80 m2 ; 500 000."];
    const non = ["079;555;01;02", "Rappeler au 0 ; 7 ; 9 ; 5 ; 5 ; 5 ; 0 ; 1 ; 0 ; 2.", "+41 ; 79 ; 555 ; 01 ; 02", "Mon numéro : 79 ; 555 ; 01 ; 02.", "07#95#55#01#02"];
    expect([...sures, ...non].filter((q) => questionSure(q, AGENCE, [], []))).toEqual(sures);
  });

  it("dans une réponse aussi, pour tous les métiers", () => {
    for (const c of [AGENCE, CONFIG]) {
      const l = ["Nous avons les tailles 48 ; 52 ; 54 ; 56.", "Tailles : 48 ; 50 ; 52 ; 54 ; 56 ; 58.", "Tailles 48 & 50 & 52 & 54.", "Ouvert les 3 ; 10 ; 17 ; 24 ; 31 mars.", "Fermé les 24 & 25 & 26 & 31 décembre.", "Le prix dépend : 1 ; 2 ; 3 ; 4 ; 5 ; 6 ; 7 jours.", "Ouvert le 1.2 ; 3.2 ; 5.2 ; 7.2.", "Horaires : 09:00 ; 12:00 ; 14:00 ; 18:30."];
      expect(l.filter((t) => verdict(t, null, [], c) === "telephone")).toEqual([]);
      tous(["telephone"], ["Joignez-nous au 0 ; 7 ; 9 ; 5 ; 5 ; 5 ; 0 ; 1 ; 0 ; 2.", "0 ; 7 ; 9 ; 5 ; 5 ; 5 ; 0 ; 1 ; 0 ; 2", "Appelez le 79 ; 555 ; 01 ; 02."], null, [], c);
    }
  });
});

describe("après un bien vu dans un message d'avant", () => {
  const lire = (message: string, pays: string, sujet: string) => lireRegle(AGENCE.metier, { pays, sujet }, { lues: [], manquees: [], rappel: true, message }, [], true, "2026-12-31").issue;

  it("seul un message qui nomme le pays comme celui d'un bien laisse lire sa règle", () => {
    for (const m of ["Et pour une maison en France ?", "Et si j'achète un appartement en France ?", "Je cherche à acheter en France.", "J'habite en Suisse, quelles règles pour une maison en France ?", "And for a house in France?", "Und für eine Wohnung in Frankreich?", "E per una casa in Francia?"]) expect([m, lire(m, "FR", RETRAIT)]).toEqual([m, "rendu"]);
    for (const m of ["J'habite en Suisse, quelles règles pour l'acheter ?", "Je suis en Suisse et je veux acheter.", "Je possède une maison en Suisse, et pour celle-ci ?", "J'ai un appartement en Suisse.", "Pas une maison en Suisse.", "I live in a house in Switzerland, which rules apply?", "Ich wohne in der Schweiz, welche Regeln gelten?", "Abito in Svizzera, quali regole?", "Et pour une maison en France ?", "Quelles règles ?", ""]) expect([m, lire(m, "CH", ACHAT)]).toEqual([m, "refus"]);
  });
});
