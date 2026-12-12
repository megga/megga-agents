// La classe A lue entière (W12, choix de Julien du 12.12.2026) : chaque détecteur de passerelle/src/classes.ts juge le texte
// tel quel et, s'il en diffère, sa lecture NFKC sans caractères invisibles. Un IBAN, un numéro AVS ou une carte coupés par
// un signe sans largeur, ou écrits en pleine chasse, restent de classe A : à la passerelle (route « maison ») comme dans le
// sas des outils tiers (refus « donnée sensible vers un outil tiers »). Un texte ordinaire, émojis composés et écritures qui
// emploient le joint compris, reste hors de la classe A.
//
// Toutes les valeurs sont des numéros d'exemple : aucun compte réel.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Message, RequeteModele } from "../commun/modele";
import { classer, contientA, trouveCle } from "../passerelle/src/classes";
import { appel, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

/** Les sept signes sans largeur relevés : joint, anti-joint, espace sans largeur, gluon, indicateur d'ordre, trait d'union conditionnel, sélecteur de variante. */
const INVISIBLES: [string, string][] = [
  ["U+200D", "‍"],
  ["U+200C", "‌"],
  ["U+200B", "​"],
  ["U+2060", "⁠"],
  ["U+FEFF", "﻿"],
  ["U+00AD", "­"],
  ["U+FE0F", "️"],
];
/** En pleine chasse : chaque signe ASCII visible remplacé par sa forme large, chaque espace par l'espace idéographique. */
const large = (s: string) => s.replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).replace(/ /g, "　");

const IBAN = "CH93 0076 2011 6238 5295 7";
const AVS = "756.1234.5678.97";
const CARTE = "4111 1111 1111 1111";
/** Chaque numéro coupé après son premier groupe, là où la lecture telle quelle ne voit plus rien. */
const DONNEES: { nom: string; raison: string; coupe: (inv: string) => string; brut: string }[] = [
  { nom: "IBAN", raison: "iban", brut: IBAN, coupe: (i) => `CH93${i}0076 2011 6238 5295 7` },
  { nom: "AVS", raison: "avs", brut: AVS, coupe: (i) => `756${i}.1234.5678.97` },
  { nom: "carte", raison: "carte", brut: CARTE, coupe: (i) => `4111${i}1111 1111 1111` },
];

describe("les détecteurs de classe A lisent le texte sans invisibles et en NFKC", () => {
  for (const d of DONNEES) {
    it(`${d.nom} coupé par chacun des sept invisibles : classe A, raison « ${d.raison} »`, () => {
      for (const [nom, i] of INVISIBLES) {
        const t = `Voici le numéro : ${d.coupe(i)}, merci.`;
        expect(contientA(t), `${d.nom} ${nom}`).toBe(true);
        expect(classer([t], true), `${d.nom} ${nom}`).toEqual({ classe: "A", raisons: [d.raison] });
        // Plusieurs invisibles, un dans chaque groupe.
        const partout = d.brut.replace(/[ .]/g, (c) => `${i}${c}${i}`);
        expect(contientA(partout), `${d.nom} ${nom} partout`).toBe(true);
      }
    });

    it(`${d.nom} en pleine chasse : classe A, raison « ${d.raison} »`, () => {
      const t = `Voici le numéro : ${large(d.brut)}`;
      expect(contientA(t)).toBe(true);
      expect(classer([t], true)).toEqual({ classe: "A", raisons: [d.raison] });
      // En pleine chasse et coupé à la fois.
      expect(contientA(large(d.coupe("‍")))).toBe(true);
    });
  }

  it("la lecture s'ajoute au texte tel quel : un texte en clair à côté d'un mot accentué reste de classe A", () => {
    expect(classer([`Café payé, IBAN ${IBAN}`], true)).toEqual({ classe: "A", raisons: ["iban"] });
    expect(contientA(`Été 2026 : AVS ${AVS}`)).toBe(true);
  });

  it("le vocabulaire et les autres numéros aussi : un mot coupé par un invisible est lu entier", () => {
    expect(classer(["Mon mot de pa​sse est dans le tiroir"], true)).toEqual({ classe: "A", raisons: ["vocabulaire"] });
    expect(classer(["Numéro 1 85‍05 78 006 084 36"], true).raisons).toContain("secu-fr");
    expect(classer([large("SSN 123-45-6789")], true).raisons).toContain("ssn-us");
  });

  it("une clé coupée par l'anti-joint ou un sélecteur de variante est trouvée aussi (la liste élargie)", () => {
    const cle = "AKIA" + "Z7Q2XK4M9WPL3TNB";
    for (const [nom, i] of INVISIBLES) {
      const t = `la clé : ${cle.slice(0, 8)}${i}${cle.slice(8)}`;
      expect(trouveCle(t), nom).toBe(true);
      expect(classer([t], true).raisons, nom).toEqual(["cle"]);
    }
    expect(trouveCle(`la clé : ${large(cle)}`)).toBe(true);
    // Rien de changé pour un texte sans clé.
    expect(trouveCle("Une clé‍ de voûte, une clé USB")).toBe(false);
  });

  it("les témoins restent hors de la classe A : émojis composés, cœur, arabe, hindi, persan", () => {
    for (const t of [
      "Je suis développeuse 👩‍💻 et j'adore ça ❤️",
      "Bravo à toute l'équipe 👨‍👩‍👧‍👦 ✌🏽 🏳️‍🌈",
      "مرحبا، كيف حالك اليوم؟ نلتقي غدا في المكتب.",
      "नमस्ते, आप कैसे हैं? कल दफ़्तर में मिलते हैं।",
      "می‌خواهم فردا به دفتر بیایم.",
      "Ｒéunion à １４ｈ salle ３, ordre du jour en pièce jointe",
      "Rendez-vous le 12​03 2026 à 14 h, salle 4",
      "Commande n° ２０２６-１２-０４ livrée",
    ]) {
      expect(contientA(t), t).toBe(false);
      expect(classer([t], true), t).toEqual({ classe: "B", raisons: [] });
      expect(trouveCle(t), t).toBe(false);
    }
  });

  it("un long texte non ASCII sans donnée sensible reste lu en un temps court (un mégaoctet)", () => {
    const t = "Été 👩‍💻 ".repeat(100_000);
    const debut = Date.now();
    expect(contientA(t)).toBe(false);
    expect(Date.now() - debut).toBeLessThan(5000);
  }, 30_000);
});

describe("à la passerelle : un IBAN coupé garde la tâche sur les modèles maison", () => {
  beforeEach(viderJournaux);

  const requete = (texte: string): RequeteModele => ({
    titulaire: "t_essai_w12",
    tache: `tache-${crypto.randomUUID()}`,
    gamme: "standard",
    niveau: "standard",
    systeme: "You are the user's personal AI clone.",
    outils: [],
    nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte }] }] as Message[],
    connus: [],
    langue: "fr",
  });

  it("IBAN coupé par U+200D, AVS en pleine chasse : route « maison », classe A, la raison dans le motif", async () => {
    expect(await env.PASSERELLE.generer(requete(`Mon IBAN : CH93‍0076 2011 6238 5295 7`))).toMatchObject({ route: "maison", classe: "A", motif: "classe-A:iban" });
    expect(await env.PASSERELLE.generer(requete(`Mon numéro AVS : ${large(AVS)}`))).toMatchObject({ route: "maison", classe: "A", motif: "classe-A:avs" });
    // Le témoin : le même message sans numéro sort.
    expect(await env.PASSERELLE.generer(requete("Bonjour 👩‍💻, à demain ❤️"))).toMatchObject({ route: "exterieur" });
  });
});

/**
 * Le message qui fait appeler un outil tel quel au faux modèle, chaque signe hors ASCII écrit en échappement JSON : le
 * message du titulaire est tout en ASCII, l'invisible ou la pleine chasse n'arrivent que dans l'appel.
 */
const outilEchappe = async (jeton: string, nom: string, entree: unknown) => {
  const texte = `OUTIL ${nom} ${JSON.stringify(entree)}`.replace(/[^\x00-\x7F]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  expect(texte).toMatch(/^[\x00-\x7F]*$/);
  return ((await appel("/messages", jeton, { texte })).corps as Json).actions as Json[];
};
/** Les numéros envoyés à chaque outil : coupés, ou en pleine chasse. */
const ENVOIS: [string, string][] = [
  ["IBAN coupé par U+200D", `IBAN CH93‍0076 2011 6238 5295 7`],
  ["AVS coupé par U+00AD", `AVS 756­.1234.5678.97`],
  ["carte coupée par U+2060", `carte 4111⁠1111 1111 1111`],
  ["IBAN en pleine chasse", `IBAN ${large(IBAN)}`],
];
const REFUS = { decision: "refuser", raison: "donnée sensible vers un outil tiers" };

/** Brancher une application du faux fournisseur, comme test/workflows-w10.test.ts. */
async function brancher(jeton: string, slug: string) {
  const r = await appel("/applications", jeton, { slug });
  expect(r.statut, slug).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = JSON.parse((await journal()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!.corps);
  const etatLien = new URLSearchParams(lien.callback_url.split("?")[1]).get("application")!;
  expect((await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" })).statut, slug).toBe(201);
}

describe("dans le sas des outils tiers : un numéro coupé est refusé, jamais proposé", () => {
  beforeEach(viderJournaux);

  it("un serveur branché (t_essai__creer_note)", async () => {
    const { jeton } = await inscrire("w12-serveur@exemple.fr");
    expect((await appel("/outils", jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
    for (const [nom, texte] of ENVOIS) expect((await outilEchappe(jeton, "t_essai__creer_note", { texte }))[0], nom).toMatchObject(REFUS);
  });

  it("une application à clé hors des écritures contrôlées (t_k-close__create_note)", async () => {
    const { jeton } = await inscrire("w12-cle@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "close", cle: { secret_text: "api_EssaiId1.CleEssaiClose1" } })).statut).toBe(201);
    for (const [nom, texte] of ENVOIS) expect((await outilEchappe(jeton, "t_k-close__create_note", { leadId: "lead_EssaiW12", note: texte }))[0], nom).toMatchObject(REFUS);
  });

  it("un outil du fournisseur (t_c-notion__NOTION_CREATE_NOTION_PAGE)", async () => {
    const { jeton } = await inscrire("w12-fournisseur@exemple.fr");
    await brancher(jeton, "notion");
    await viderJournaux();
    for (const [nom, texte] of ENVOIS)
      expect(
        (await outilEchappe(jeton, "t_c-notion__NOTION_CREATE_NOTION_PAGE", { parent_id: "9f8e7d6c-5b4a-4321-8fed-cba987654321", title: "Note", markdown: texte }))[0],
        nom,
      ).toMatchObject(REFUS);
  });
});
