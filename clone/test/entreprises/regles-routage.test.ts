// Les règles que la base de routage tient (plan 26.E, section 6, « Les règles tenues par la base ») : une ligne du tableau, un
// essai. Les écritures sous condition sont celles du tableau des index.

import { env } from "cloudflare:test";
import { beforeEach, describe, it } from "vitest";
import { duTableau, empreinte, jouer, ligne, refus, RIEN, type Ecriture, type Regle, type Resultat } from "./cas";

const t = duTableau("routage");
const MINUIT = 20_000 * 86_400_000;
const CHECK = "CHECK constraint failed";
const FK = "FOREIGN KEY constraint failed";

const entreprise = ligne("entreprises", { id: "acme", zone: "europe", cree_le: 1 });
const canal = ligne("canaux", { canal: "whatsapp", identifiant: "1001", entreprise: "acme", cree_le: 1 });
const cle = ligne("cles", { empreinte: empreinte("a"), entreprise: "acme", portee: "site", version: 1, cree_le: 1 });
const mesure = ligne("mesures", { jour: MINUIT, entreprise: "acme", issue: "repondu", n: 1 });
const acte = ligne("actes", { entreprise: "acme", acte: "creer", operateur: "op-1", le: 1 });
const coupee = { etat: "coupe", avant: "ouvert" };

const etat = (id = "acme"): Ecriture => ["SELECT etat, avant FROM entreprises WHERE id = ?", id];
/** L'état, l'heure et l'étape de l'effacement, puis le nombre de canaux, de clés et d'actes. */
const bilan = (id: string): Ecriture => [
  `SELECT etat, efface_le, efface_etape, (SELECT COUNT(*) FROM canaux WHERE entreprise = e.id), (SELECT COUNT(*) FROM cles WHERE entreprise = e.id) AS k,
   (SELECT COUNT(*) FROM actes WHERE entreprise = e.id) AS a FROM entreprises e WHERE id = ?`,
  id,
];
const effacer = (id: string, le: number): Ecriture[] => [
  t("L'acte d'une étape de l'effacement", id, "effacer", "op-1", le, "coupe", null),
  t("DELETE FROM canaux WHERE entreprise", id),
  t("DELETE FROM cles WHERE entreprise", id),
  t("L'effacement d'une entreprise coupée, dernière écriture du lot", le, id),
];
const etapeInstance = (maintenant: number) => t("L'étape `instance`", "acme", maintenant);
const etapeListes = t("L'étape `listes`", "acme");
const finir: Ecriture[] = [t("L'acte d'une étape de l'effacement", "acme", "effacer_fin", "op-1", 9, "efface", "listes"), t("La fin de l'effacement", "acme")];
const emettre = (c: string, portee: string, version: number) => t("L'émission d'une version", empreinte(c), "acme", portee, version, 1);

const REGLES: Regle[] = [
  ["L'identifiant d'une entreprise a la forme de celui de l'atelier",
    [entreprise({ id: "Acme SA" }), refus(CHECK)],
    [entreprise({ id: "-ab" }), refus(CHECK)],
    [entreprise({ id: "a" }), refus(CHECK)],
    [entreprise({ id: "ab\0CD" }), refus(CHECK)],
    [entreprise({ id: "ab" }), "passe"]],
  ["L'état d'une entreprise est d'une liste fermée",
    [entreprise({ etat: "suspendu" }), refus("etat IN ('essai', 'ouvert', 'coupe', 'efface')")]],
  ["Une entreprise coupée garde l'état où elle reviendra, et elle seule",
    [entreprise({ etat: "coupe" }), refus("(etat = 'coupe') = (avant IS NOT NULL)")],
    [entreprise({ etat: "ouvert", avant: "essai" }), refus("(etat = 'coupe') = (avant IS NOT NULL)")],
    [entreprise({ etat: "coupe", avant: "coupe" }), refus("avant IN ('essai', 'ouvert')")]],
  ["Une création rejouée ne touche pas l'entreprise qui existe, et une entreprise naît à l'état essai",
    [entreprise({ etat: "ouvert" }), "passe"],
    [t("Créer une entreprise", "acme", "etats-unis", 2), "passe"],
    [t("Créer une entreprise", "neuve", "europe", 3), "passe"],
    [t("Créer une entreprise", "neuve", "europe", 4), "passe"],
    [["SELECT id, zone, etat, cree_le FROM entreprises ORDER BY id"], [["acme", "europe", "ouvert", 1], ["neuve", "europe", "essai", 3]]]],
  ["Ouvrir se rejoue sans effet, et n'ouvre ni une entreprise coupée ni une entreprise effacée",
    [entreprise(), "passe"],
    [entreprise({ id: "coupee", ...coupee }), "passe"],
    [entreprise({ id: "effacee", etat: "efface", efface_le: 5 }), "passe"],
    [["acme", "acme", "coupee", "effacee"].map((id) => t("Ouvrir, rejouable", id)), "passe"],
    [["SELECT id, etat FROM entreprises ORDER BY id"], [["acme", "ouvert"], ["coupee", "coupe"], ["effacee", "efface"]]]],
  ["Couper puis relancer rend l'état d'avant, et se rejoue sans effet",
    [entreprise(), "passe"],
    [t("Couper, rejouable", "acme"), "passe"],
    [t("Couper, rejouable", "acme"), "passe"],
    [etat(), [["coupe", "essai"]]],
    [t("Relancer, rejouable", "acme"), "passe"],
    [t("Relancer, rejouable", "acme"), "passe"],
    [etat(), [["essai", null]]]],
  ["Une entreprise effacée porte l'heure de son effacement, et elle seule",
    [entreprise({ etat: "efface" }), refus("(etat = 'efface') = (efface_le IS NOT NULL)")],
    [entreprise({ etat: "ouvert", efface_le: 5 }), refus("(etat = 'efface') = (efface_le IS NOT NULL)")]],
  ["Une étape d'effacement n'existe que sur une entreprise effacée",
    [entreprise({ etat: "ouvert", efface_etape: "garde" }), refus("efface_etape IS NULL OR etat = 'efface'")]],
  ["Un effacement ne part que d'une entreprise coupée ; demandé sur une autre, il ne retire ni canal ni clé ; rejoué, il n'écrit rien",
    [[entreprise({ id: "ouverte", etat: "ouvert" }), entreprise({ id: "essai" }), entreprise(coupee)], "passe"],
    [[canal({ entreprise: "ouverte" }), canal({ entreprise: "essai", identifiant: "1002" }), canal({ identifiant: "1003" })], "passe"],
    [[cle({ entreprise: "ouverte" }), cle({ entreprise: "essai", empreinte: empreinte("b") }), cle({ empreinte: empreinte("c") })], "passe"],
    [[acte({ entreprise: "ouverte" }), acte({ entreprise: "essai" }), acte()], "passe"],
    [effacer("ouverte", 10), "passe"],
    [bilan("ouverte"), [["ouvert", null, null, 1, 1, 1]]],
    [effacer("essai", 10), "passe"],
    [bilan("essai"), [["essai", null, null, 1, 1, 1]]],
    [effacer("acme", 10), "passe"],
    [bilan("acme"), [["efface", 10, "garde", 0, 0, 2]]],
    [effacer("acme", 20), "passe"],
    [bilan("acme"), [["efface", 10, "garde", 0, 0, 2]]]],
  ["L'instance n'est vidée qu'une durée de garde après l'effacement",
    [entreprise({ etat: "efface", efface_le: 100_000, efface_etape: "garde" }), "passe"],
    [etapeInstance(160_000 - 1 - 60_000), "passe"],
    [bilan("acme"), [["efface", 100_000, "garde", 0, 0, 0]]],
    [etapeInstance(160_000 - 60_000), "passe"],
    [bilan("acme"), [["efface", 100_000, "instance", 0, 0, 0]]]],
  ["Les étapes d'un effacement se suivent, et la dernière ne tombe qu'avec son acte",
    [entreprise({ etat: "efface", efface_le: 1, efface_etape: "garde" }), "passe"],
    [etapeListes, "passe"],
    [finir, "passe"],
    [bilan("acme"), [["efface", 1, "garde", 0, 0, 0]]],
    [etapeInstance(1), "passe"],
    [finir, "passe"],
    [bilan("acme"), [["efface", 1, "instance", 0, 0, 0]]],
    [etapeListes, "passe"],
    [bilan("acme"), [["efface", 1, "listes", 0, 0, 0]]],
    [finir, "passe"],
    [finir, "passe"],
    [bilan("acme"), [["efface", 1, null, 0, 0, 1]]]],
  ["L'époque des rangs ne descend pas sous 1",
    [entreprise({ epoque: 0 }), refus("epoque >= 1")]],
  ["Un identifiant de canal mène à une seule entreprise",
    [[entreprise(), entreprise({ id: "autre" }), canal()], "passe"],
    [canal({ entreprise: "autre" }), refus("UNIQUE constraint failed: canaux.canal, canaux.identifiant")],
    [t("Ajouter un canal", "whatsapp", "1001", "autre", 2), "passe"],
    [["SELECT entreprise, cree_le FROM canaux"], [["acme", 1]]]],
  ["Un canal, une clé, une mesure, un acte désignent une entreprise qui existe",
    [canal(), refus(FK)],
    [cle(), refus(FK)],
    [mesure(), refus(FK)],
    [acte(), refus(FK)],
    [[entreprise(), canal()], "passe"],
    [["DELETE FROM entreprises WHERE id = 'acme'"], refus(FK)]],
  ["Le canal a une forme, sa liste est dans le code",
    [entreprise(), "passe"],
    [canal({ canal: "Messenger" }), refus(CHECK)],
    [canal({ canal: "messenger" }), "passe"]],
  ["Retirer un canal ne touche que celui de l'entreprise nommée",
    [[entreprise(), entreprise({ id: "autre" }), canal()], "passe"],
    [t("Retirer un canal", "whatsapp", "1001", "autre"), "passe"],
    [t("Les canaux d'une entreprise", "acme"), [["whatsapp", "1001"]]],
    [t("Retirer un canal", "whatsapp", "1001", "acme"), "passe"],
    [t("Les canaux d'une entreprise", "acme"), RIEN]],
  ["La clé d'entrée n'est gardée que par son empreinte",
    [entreprise(), "passe"],
    [cle({ empreinte: "megga_une-cle-en-clair" }), refus(CHECK)],
    [cle({ empreinte: `${empreinte("a")}\0+41790000000` }), refus(CHECK)]],
  ["Une clé d'entrée dit ce qu'elle ouvre : sa portée a une forme, sa liste est dans le code",
    [entreprise(), "passe"],
    [cle({ portee: undefined }), refus("NOT NULL constraint failed: cles.portee")],
    [cle({ portee: "tout ce qui existe" }), refus(CHECK)],
    [cle({ portee: "" }), refus(CHECK)],
    [cle({ portee: "export" }), "passe"]],
  ["Une seule clé par version et par portée",
    [[entreprise(), cle()], "passe"],
    [cle({ empreinte: empreinte("b") }), refus("UNIQUE constraint failed: cles.entreprise, cles.portee, cles.version")],
    [cle({ empreinte: empreinte("b"), portee: "export" }), "passe"]],
  ["Deux clés actives au plus par entreprise et par portée",
    [entreprise(), "passe"],
    [[emettre("a", "site", 1), emettre("a", "site", 1), emettre("b", "site", 2), emettre("c", "site", 3)], "passe"],
    [emettre("d", "export", 1), "passe"],
    [["SELECT portee, version FROM cles ORDER BY portee, version"], [["export", 1], ["site", 1], ["site", 2]]],
    [t("Le retrait d'une version d'une portée", 5, "acme", "site", 1), "passe"],
    [emettre("c", "site", 3), "passe"],
    [t("Les versions actives d'une entreprise", "acme"), [["export", 1, 1], ["site", 2, 1], ["site", 3, 1]]]],
  ["La porte ne charge ni une clé retirée, ni un canal ou une clé d'une entreprise effacée",
    [[entreprise(coupee), canal(), cle({ retiree_le: 5 }), cle({ empreinte: empreinte("b"), portee: "export" })], "passe"],
    [t("Le routage des appels"), [[empreinte("b"), "export", "acme", "europe", "coupe"]]],
    [t("Le routage des webhooks"), [["whatsapp", "1001", "acme", "europe", "coupe"]]],
    [effacer("acme", 10), "passe"],
    [t("Le routage des appels"), RIEN],
    [t("Le routage des webhooks"), RIEN]],
  ["Un jour de mesure est un minuit UTC",
    [entreprise(), "passe"],
    [mesure({ jour: "2026-12-25" }), refus("cannot store TEXT value in INTEGER column mesures.jour")],
    [mesure({ jour: MINUIT + 1 }), refus("jour % 86400000 = 0")]],
  ["Une mesure ne porte aucun texte",
    [entreprise(), "passe"],
    [mesure({ issue: "Jean Dupont" }), refus(CHECK)],
    [mesure({ n: -1 }), refus("n >= 0")]],
  ["Une poussée rejouée ne compte pas deux fois, et un compteur revenu en arrière ne fait pas baisser la mesure",
    [entreprise(), "passe"],
    [[9, 9, 4].map((n) => t("La poussée de nuit", MINUIT, "acme", "", "repondu", n)), "passe"],
    [t("Le relevé d'un jour", MINUIT), [["acme", "", "repondu", 9]]]],
  ["Un refus de la porte se compte sans entreprise",
    [[2, 3].map((n) => t("Le compte des refus", MINUIT, "signature", n)), "passe"],
    [t("SELECT motif, n FROM refus_porte", MINUIT), [["signature", 5]]],
    [t("Le compte des refus", MINUIT, "une signature fausse", 1), refus(CHECK)]],
  ["Un acte d'administration est d'une forme, sans texte",
    [entreprise(), "passe"],
    [acte({ acte: "a créé une entreprise" }), refus(CHECK)]],
  ["Un acte nomme son opérateur, par un identifiant opaque",
    [entreprise(), "passe"],
    [acte({ operateur: undefined }), refus("NOT NULL constraint failed: actes.operateur")],
    [acte({ operateur: "prenom@exemple.fr" }), refus(CHECK)],
    [acte({ operateur: "Jean Dupont" }), refus(CHECK)],
    [acte({ operateur: "op-2" }), "passe"]],
  ["La portée d'un acte a la forme de celle d'une clé",
    [entreprise(), "passe"],
    [acte({ portee: "la portée d'export" }), refus(CHECK)],
    [acte({ portee: "export" }), "passe"],
    [acte(), "passe"]],
];

const ecrire = async (lot: Ecriture[]): Promise<Resultat> => {
  try {
    const r = await env.ROUTAGE_ESSAI.batch<Record<string, unknown>>(lot.map(([q, ...p]) => env.ROUTAGE_ESSAI.prepare(q).bind(...p)));
    return { lignes: r[r.length - 1].results };
  } catch (e) {
    return { erreur: String((e as Error).message ?? e) };
  }
};

beforeEach(async () => {
  await env.ROUTAGE_ESSAI.batch(["mesures", "refus_porte", "actes", "cles", "canaux", "entreprises"].map((x) => env.ROUTAGE_ESSAI.prepare(`DELETE FROM ${x}`)));
});

describe("les règles de la base de routage", () => {
  it.each(REGLES)("%s", async (...regle) => jouer(regle as unknown as Regle, ecrire));
});
