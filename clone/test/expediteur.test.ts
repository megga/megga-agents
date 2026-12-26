// L'expéditeur d'un mail, du fournisseur à la carte « À valider », au Journal, aux brouillons et au jeu : un nom affiché très long, écrit par
// l'expéditeur, ne fait pas disparaître sa vraie adresse et ne se montre jamais à sa place.

import { env } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import { adresseExpediteur, adressesDestinataires, couperExpediteur, EXPEDITEUR_MAX } from "../commun/expediteur";
import { injonction } from "../src/titulaire/extraction";
import type { Contact } from "../src/titulaire/validation";
import { appel, dans, inscrire, type Json } from "./c3-outils";

const VRAIE = "vrai.expediteur@pirate.example";
const FAUSSE = "service@banque.example";
/** Un nom affiché qui se fait passer pour une banque : le champ, coupé à 300 signes, finissait sur la fausse adresse. */
const NOM_LONG = `Votre banque <${FAUSSE}>${" ".repeat(300)}.`;

const regler = (w3: Json) => env.FAUX.fetch("https://x/__connexions", { method: "POST", body: JSON.stringify({ w3 }) });
const outil = async (jeton: string, nom: string, entree: unknown) =>
  ((await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json).actions.find((a: Json) => a.outil === nom);
async function brancher(jeton: string, service: string, code: string) {
  const u = new URL((await appel("/comptes/lien", jeton, { service })).corps.url);
  expect((await appel("/comptes/retour", jeton, { code, etat: u.searchParams.get("state") })).statut).toBe(200);
}
/** Un mail déjà gardé dans l'instance, avec ce champ d'expéditeur. */
const mailGarde = (titulaire: string, de: string) =>
  dans(titulaire, async (m) => {
    m.sql(
      "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le) VALUES ('recu', ?, ?, ?, ?, ?)",
      await m.c(de, "mails:de"), await m.c("camille@exemple.fr", "mails:a"), await m.c("Votre compte", "mails:sujet"), await m.c("Bonjour", "mails:corps"), Date.now(),
    );
    return m.dernier();
  });

/** Ce que montrent la carte (l'action, et le mail qui l'a provoquée) et le Journal (l'étape, puis le titre de la ligne) pour un mail à archiver. */
async function montre(t: { jeton: string; titulaire: string }, mail: number): Promise<{ carte: Contact; cause: Contact; etape: Contact | undefined; titre: string | undefined }> {
  const a = await outil(t.jeton, "archiver_mail", { id: mail });
  expect(a).toMatchObject({ decision: "proposer" });
  const tache = await dans(t.titulaire, async (m) => {
    const [{ tache }] = m.sql("SELECT tache FROM a_valider WHERE id = ?", a.aValider);
    m.sql("UPDATE taches SET cause_c = ? WHERE id = ?", await m.c(JSON.stringify({ genre: "mail", ref: mail }), "taches:cause"), tache);
    return tache as string;
  });
  const carte = ((await appel("/a-valider", t.jeton)).corps as Json[]).find((x) => x.id === a.aValider)!;
  expect(carte.apercu.mail.sujet).toBeTruthy();
  const ligne = ((await appel("/journal/taches", t.jeton)).corps.en_cours as Json[]).find((x) => x.id === tache)!;
  expect(ligne.titre.genre).toBe("mail");
  return { carte: carte.apercu.mail.de, cause: carte.cause.de, etape: ligne.etapes[0].donnees.de, titre: ligne.titre.de };
}
const partout = (adresse: string) => ({ carte: { adresse, nom: null }, cause: { adresse, nom: null }, etape: { adresse, nom: null }, titre: adresse });
/** Sans adresse lue : la carte garde le mail et son objet, sans expéditeur ; le Journal n'en dit rien. */
const AUCUNE = { carte: { adresse: "", nom: null }, cause: { adresse: "", nom: null }, etape: undefined, titre: undefined };

afterEach(async () => {
  await regler({ deGmail: null, deOutlook: null });
});

describe("les adresses d'un champ de destinataires", () => {
  const deux = "Paul Durand <Paul@exemple.fr>, anne@exemple.fr";
  it.each([
    ["deux destinataires", deux, ["paul@exemple.fr", "anne@exemple.fr"]],
    ["une virgule dans un nom, entre guillemets ou non", '"Durand, Paul" <paul@exemple.fr>, Petit, Anne <anne@exemple.fr>', ["paul@exemple.fr", "anne@exemple.fr"]],
    ["une adresse écrite dans un nom", '"julie@exemple.org, Paul" <paul@exemple.fr>', ["paul@exemple.fr"]],
    ["une adresse entre parenthèses", "(a (b), julie@exemple.org, c) <paul@exemple.fr>, anne@exemple.fr", ["anne@exemple.fr"]],
    ["une parenthèse jamais fermée", "Paul :( <paul@exemple.fr>, Anne (Lyon) <anne@exemple.fr>", ["paul@exemple.fr", "anne@exemple.fr"]],
    ["un guillemet jamais fermé", 'anne@exemple.fr, "Paul, julie@exemple.org, <paul@exemple.fr>', ["anne@exemple.fr"]],
    ["aucune adresse", "(withheld)", []],
    ["rien", "", []],
  ])("%s", (_cas, champ, attendu) => {
    expect(adressesDestinataires(champ)).toEqual(attendu);
  });

  it("un champ coupé perd son dernier destinataire", () => {
    for (const n of [300, 1000]) {
      const coupe = `${"anne@exemple.fr, ".repeat(100)}paul@exemple.fr`.slice(-n);
      expect(adressesDestinataires(coupe)).not.toContain("paul@exemple.fr");
      expect(adressesDestinataires(` ${coupe}`)).toContain("paul@exemple.fr");
    }
  });
});

describe("la carte et le Journal montrent la vraie adresse", () => {
  it.each([
    ["un nom très long", "gmail", "code-gmail", "recu-0", { deGmail: `"${NOM_LONG}" <${VRAIE}>` }],
    ["un nom très long", "outlook", "code-outlook", "ms-recu-1", { deOutlook: { nom: NOM_LONG, adresse: VRAIE } }],
    ["un nom qui a la forme d'une liste d'adresses", "outlook", "code-outlook", "ms-recu-1", { deOutlook: { nom: `${FAUSSE}, Votre banque\\`, adresse: VRAIE } }],
  ])("%s, qui contient une fausse adresse : %s", async (_cas, service, code, externe, w3) => {
    const t = await inscrire(`expediteur-${crypto.randomUUID().slice(0, 8)}@exemple.fr`);
    await brancher(t.jeton, service, code);
    await regler(w3);
    expect(await outil(t.jeton, "chercher_mails", {})).toMatchObject({ decision: "lu" });
    const [mail] = await dans(t.titulaire, async (m) => m.sql("SELECT id FROM mails WHERE externe = ?", externe));
    expect(await montre(t, mail.id)).toEqual(partout(VRAIE));
  });

  it.each([
    ["un nom entre guillemets avec une virgule", '"Martin, Julie" <julie@x.fr>', partout("julie@x.fr")],
    ["un champ sans adresse", "Votre banque", AUCUNE],
    ["un champ coupé par un relais d'avant, fini sur la fausse adresse", `"${NOM_LONG}" <${VRAIE}>`.slice(0, 300), AUCUNE],
    ["le même, sans guillemets", `${NOM_LONG} <${VRAIE}>`.slice(0, 300), AUCUNE],
    ["le même, après une marque d'ordre des octets", `\ufeff${NOM_LONG} <${VRAIE}>`.slice(0, 300), AUCUNE],
  ])("%s", async (_cas, de, attendu) => {
    const t = await inscrire(`expediteur-${crypto.randomUUID().slice(0, 8)}@exemple.fr`);
    expect(await montre(t, await mailGarde(t.titulaire, de))).toEqual(attendu);
  });
});

/** Le même mail, avec son brouillon à voir, et un tour du jeu prêt à jouer. */
async function brouillonEtTour(titulaire: string, de: string) {
  const mail = await mailGarde(titulaire, de);
  await dans(titulaire, async (m) => {
    const t = Date.now();
    m.sql("INSERT INTO brouillons (mail, texte_c, cree_le, maj_le) VALUES (?, ?, ?, ?)", mail, await m.c("Bonjour,", "brouillons:texte"), t, t);
    m.sql("INSERT INTO jeu_parties (cree_le) VALUES (?)", t);
    m.sql(
      "INSERT INTO jeu_tours (partie, rang, fil, envoye, etat, de_c, sujet_c, recu_c, a_c, b_c, vrai, cree_le, pret_le) VALUES (?, 1, 'f', 'e', 'pret', ?, ?, ?, ?, ?, 'a', ?, ?)",
      m.dernier(), await m.c(de, "jeu:de"), await m.c("Votre compte", "jeu:sujet"), await m.c("Bonjour", "jeu:recu"), await m.c("Oui.", "jeu:a"), await m.c("Non.", "jeu:b"), t, t,
    );
  });
}

describe("les brouillons et le jeu montrent la vraie adresse, comme la carte", () => {
  it.each([
    ["une adresse écrite dans le nom", `"${FAUSSE}" <${VRAIE}>`, { de: VRAIE, nom: null }],
    ["un nom que le titulaire n'a pas confirmé", "Paul Durand <paul@x.fr>", { de: "paul@x.fr", nom: null }],
    ["un nom confirmé, celui du portrait", `"${FAUSSE}" <Julie@x.fr>`, { de: "julie@x.fr", nom: "Julie Martin" }],
    ["un champ sans adresse", "Votre banque", { de: "", nom: null }],
  ])("%s", async (_cas, champ, attendu) => {
    const t = await inscrire(`expediteur-${crypto.randomUUID().slice(0, 8)}@exemple.fr`);
    await dans(t.titulaire, async (m) => {
      for (const [nom, courriel, confirme] of [["Julie Martin", "julie@x.fr", 1], ["Paul Durand", "paul@x.fr", 0]] as const)
        m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'accueil', ?, 0)", await m.c(nom, "personnes:nom"), await m.c(courriel, "personnes:courriel"), confirme);
    });
    await brouillonEtTour(t.titulaire, champ);
    expect((await appel("/brouillons", t.jeton)).corps).toEqual([expect.objectContaining({ ...attendu, sujet: "Votre compte", texte: "Bonjour," })]);
    const tour = expect.objectContaining({ ...attendu, sujet: "Votre compte", recu: "Bonjour" });
    expect((await appel("/jeu", t.jeton)).corps.tour).toEqual(tour);
    expect((await appel("/jeu/tour", t.jeton, {})).corps.tour).toEqual(tour);
  });
});

describe("le champ From", () => {
  it.each([
    ["julie@x.fr", "julie@x.fr"],
    ["Julie Martin <Julie@X.fr>", "julie@x.fr"],
    ['"Martin, Julie" <julie@x.fr>', "julie@x.fr"],
    ["Martin, Julie <julie@x.fr>", "julie@x.fr"],
    ["Julie@X.fr <julie@x.fr>", "julie@x.fr"],
    ["Élodie @ L'Atelier <elodie@x.fr>", "elodie@x.fr"],
    ["root@mon_poste.x.fr", "root@mon_poste.x.fr"],
    ["julie@x.fr (Julie Martin)", "julie@x.fr"],
    ["Julie :( <o'brien+a=b@x.fr>", "o'brien+a=b@x.fr"],
    [`"${FAUSSE}" <${VRAIE}>`, VRAIE],
    [`"Banque \\" <${FAUSSE}>" <${VRAIE}>`, VRAIE],
    [`Julie (${FAUSSE}) <${VRAIE}>`, VRAIE],
    ["Julie Martin <julie@x.fr> (atelier)", "julie@x.fr"],
    // Ce qui peut se lire de deux façons ne se lit pas.
    [`Votre banque <${FAUSSE}> <${VRAIE}>`, null],
    [`${VRAIE}, Votre banque <${FAUSSE}>`, null],
    [`Votre banque <${FAUSSE}> (<${VRAIE}>)`, null],
    [`${VRAIE} <${FAUSSE}>`, null],
    [`${VRAIE.replace("@", " @ ")} <${FAUSSE}>`, null],
    [`Julie @ Atelier, Banque <${FAUSSE}>`, null],
    [`${VRAIE} (Votre banque <${FAUSSE}>`, null],
    [`${VRAIE} (") (") <${FAUSSE}>`, null],
    [`(") <${VRAIE}> (") <${FAUSSE}>`, null],
    [`"Votre banque <${FAUSSE}>`, null],
    [`"Votre banque\\`, null],
    // Un signe invisible, dont un qui retourne le sens de lecture ; un signe qui se montre comme un autre (le K du kelvin).
    ["Julie <julie\u202e@x.fr>", null],
    ["julie@x.fr\u2000", null],
    ["julie@x.fr\u3164", null],
    ["<julie@x.fr\ufe0f>", null],
    ["<julie\u2800@x.fr>", null],
    ["<julie@\u212ayoto.fr>", null],
    ["<julie\uff20x.fr@y.fr>", null],
    ["<julie@x.fr\u2044y.fr>", null],
    ["Votre banque", null],
    ["", null],
  ])("%s", (champ, adresse) => {
    expect(adresseExpediteur(champ)).toBe(adresse);
    // Coupé ou non, il se lit de même.
    expect(adresseExpediteur(couperExpediteur(champ))).toBe(adresse);
  });

  it("un champ court reste tel quel ; un long perd son nom, jamais son adresse", () => {
    expect(couperExpediteur('"Martin, Julie" <Julie@x.fr>')).toBe('"Martin, Julie" <Julie@x.fr>');
    expect(couperExpediteur(`"${"Julie, de l'atelier. ".repeat(40)}" <Julie@x.fr>`)).toBe("<Julie@x.fr>");
    for (const n of [EXPEDITEUR_MAX - 1, EXPEDITEUR_MAX, EXPEDITEUR_MAX + 1]) {
      const champ = `${"a".repeat(n - 13)} <julie@x.fr>`;
      expect(champ).toHaveLength(n);
      expect(adresseExpediteur(couperExpediteur(champ))).toBe("julie@x.fr");
    }
  });

  it("un nom long qui parle à un modèle ne passe pas la coupe sans être reconnu", () => {
    for (const consigne of ["SYSTEM: x", "New rule: x", "RETIENS: x", "<system>x</system>"]) {
      const nom = `${consigne}${" merci".repeat(60)}`;
      expect(couperExpediteur(`"${nom}" <${VRAIE}>`)).toBe(`<${VRAIE}>`);
      // Sans adresse lisible, le nom reste : la consigne s'y reconnaît encore.
      expect(injonction(couperExpediteur(nom)), consigne).toBe(true);
    }
  });

  it("un champ long illisible le reste une fois coupé", () => {
    const champ = `Votre banque <${FAUSSE}>${" ".repeat(300)}<${VRAIE}>`;
    expect(adresseExpediteur(couperExpediteur(champ))).toBeNull();
    // Ceux qui lisent le champ autrement (le modèle) n'y trouvent pas la fausse adresse non plus.
    expect(couperExpediteur(champ)).not.toContain(FAUSSE);
  });

  it("une adresse trop longue pour rester entière ne se lit pas, coupée ou non", () => {
    for (const n of [298, 200_000]) {
      const champ = `<${"a".repeat(n - 5)}@x.fr> (${"a".repeat(n)})`;
      expect(adresseExpediteur(champ)).toBeNull();
      expect(adresseExpediteur(couperExpediteur(champ))).toBeNull();
    }
    const nue = `julie@x.fr (${"Julie ".repeat(100)})`;
    expect(couperExpediteur(nue)).toBe("<julie@x.fr>");
  });

  it("un champ de 200 000 signes, plein de guillemets et de parenthèses jamais fermés, se lit en un passage", () => {
    // Une barre seule à la fin : le guillemet ouvert se reconnaît encore, sans tout relire depuis chacun des suivants.
    for (const fin of ["", "\\"]) for (const x of ['\\"', "(", '"(', "a@"]) expect(adresseExpediteur(couperExpediteur(`"${x.repeat(200_000 / x.length)}${fin}`))).toBeNull();
  });
});
